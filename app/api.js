import { confirmsInvalidSession, fetchSessionRequest } from './session-recovery.js';
import { permitsAuthRouteRecovery, fetchAuthWithRecovery } from './auth-route-recovery.js';
import { reportAuthFailure } from './auth-reliability.js';
import { authStage, authRejectionCode } from './auth-diagnostics.js';
import { apiErrorMessage, validationMessage } from './user-message.js';
import { CLIENT_INSTANCE_HEADER, clientInstanceHash, readyClientInstanceHash } from './installation-id.js';
import { chatReportBody, reportQuery } from './safety/report-request.js';
import { measuringFetch } from './server-clock.js';

function apiBaseURL() {
    // Browser auth is first-party: production hosting must reverse-proxy this
    // path to the API just like the local HTTPS server does.
    return window.VALID_API_BASE_URL || `${window.location.origin}/api/v1`;
}

// After a block, report (the server blocks too) or unblock succeeds: lists that
// hide blocked people (the feed, Play) follow it, wherever it started.
// `detail.viewerId` is the account the request was made for (a late answer
// after a sign-out belongs to no one else); `detail.personId` is null when
// the client doesn't know who (a poll's hidden sender): read the list again.
export const BLOCK_CHANGE_EVENT = "valid:block-change";

export function announceBlockChange(viewerId, personId, blocked) {
    if (typeof globalThis.dispatchEvent !== "function" || typeof CustomEvent !== "function") return;
    globalThis.dispatchEvent(new CustomEvent(BLOCK_CHANGE_EVENT, { detail: { viewerId: viewerId == null ? null : String(viewerId), personId: personId == null ? null : String(personId), blocked } }));
}

export class APIError extends Error {
    constructor(message, status, detail, retryAfterSeconds = null) {
        super(message);
        this.name = "APIError";
        this.status = status;
        this.detail = detail;
        this.retryAfterSeconds = retryAfterSeconds;
    }
}

function retryAfterSeconds(value) {
    if (!value) return null;
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric >= 0) return Math.min(86_400, Math.max(1, Math.ceil(numeric)));
    const date = Date.parse(value);
    if (Number.isNaN(date)) return null;
    return Math.min(86_400, Math.max(1, Math.ceil((date - Date.now()) / 1000)));
}

function retryMessage(seconds) {
    if (!seconds) return "Too many requests. Please try again shortly.";
    if (seconds < 60) return `Too many requests. Try again in ${seconds} second${seconds === 1 ? "" : "s"}.`;
    const minutes = Math.ceil(seconds / 60);
    return `Too many requests. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

let cachedWebClientVersion;

function webClientVersion() {
    if (cachedWebClientVersion === undefined) {
        const version = globalThis.document?.querySelector('meta[name="valid-app-version"]')?.content || "";
        cachedWebClientVersion = /^web-v\d{1,6}$/.test(version) ? version : null;
    }
    return cachedWebClientVersion;
}

function reactorParams(offset, limit, cursor) {
    const params = new URLSearchParams();
    if (cursor?.reacted_at && cursor.user_id) {
        params.set("before_reacted_at", cursor.reacted_at);
        params.set("before_user_id", cursor.user_id);
    } else if (offset != null) params.set("offset", offset);
    if (limit != null) params.set("limit", limit);
    return params;
}

export class ValidAPI {
    constructor() {
        this.baseURL = apiBaseURL();
        // Native clients keep bearer auth. Web sessions use an HttpOnly cookie,
        // so no reusable browser credential is stored or exposed to JavaScript.
        this.token = null;
        this.user = null;
        this.sessionRevision = 0;
        this.sessionValidation = null;
    }

    hasSession() {
        return Boolean(this.user?.id);
    }

    saveSession(loginResponse) {
        this.sessionRevision++;
        this.token = loginResponse.access_token || null;
        this.user = loginResponse.user;
    }

    clearSession() {
        this.sessionRevision++;
        this.token = null;
        this.user = null;
        // Private chat/Story photos cached by the worker leave with the session.
        globalThis.navigator?.serviceWorker?.controller?.postMessage({ type: "VALID_CLEAR_MEDIA_CACHE" });
    }

    /** A request failed at or after `time` (performance.now()), and none has been answered since. */
    failingSince(time) {
        return this.lastFailureAt >= time && !(this.lastAnswerAt > this.lastFailureAt);
    }

    async request(path, options = {}) {
        // Which device this account is used on: the hashed installation id, as
        // iOS sends it. Detection only. Without it the request goes as before;
        // only the first request can wait, and at most 100 ms.
        let instance = readyClientInstanceHash();
        if (instance === undefined) instance = await clientInstanceHash();
        const requestRevision = this.sessionRevision;
        const includeResponseHeaders = options.includeResponseHeaders === true;
        const silentAuthFailure = options.silentAuthFailure === true;
        const fetchOptions = { ...options };
        delete fetchOptions.includeResponseHeaders;
        delete fetchOptions.retryAfterOnUnavailable;
        delete fetchOptions.silentAuthFailure;
        delete fetchOptions.validationOnly;
        delete fetchOptions.earlyAnswer;
        // An early challenge (fetched before the tap) is not the person's
        // attempt: its failure is not reported; the tap's own fetch reports.
        const reportFailure = options.quietDiagnostics !== true;
        delete fetchOptions.quietDiagnostics;
        const headers = new Headers(options.headers || {});
        headers.set("Accept", "application/json");
        // Every call says which web build it is (web-v<N>), as iOS sends its
        // version: the server then knows a browser for flag targeting, banners
        // and metrics. Version gates (version_at_least) still read web-v<N>
        // as below every iOS minimum, exactly as with no header.
        const version = webClientVersion();
        if (version) headers.set('X-Client-Version', version);
        if (instance) headers.set(CLIENT_INSTANCE_HEADER, instance);

        if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
            headers.set("Content-Type", "application/json");
        }
        if (options.auth !== false && this.token) {
            headers.set("Authorization", `Bearer ${this.token}`);
        }

        let response, payload;
        try {
            const recover = permitsAuthRouteRecovery(path, options, this.baseURL, window.location.origin);
            // Each response also measures the server's clock (server-clock.js).
            let fetcher = measuringFetch(recover
                ? (url, init) => fetchAuthWithRecovery(url, init, { signal: init.signal, timeoutMs: options.timeoutMs || 10000 })
                : fetch);
            if (options.earlyAnswer) {
                // First try: the request already on its way. It failed: this one asks itself.
                const ask = fetcher;
                let early = options.earlyAnswer;
                fetcher = (url, init) => {
                    const answer = early?.catch(() => ask(url, init)) || ask(url, init);
                    early = null;
                    return answer;
                };
            }
            // Only safe first-party reads retry. Consumed assertions, SMS, votes,
            // uploads and other writes are sent once, even if the response is lost.
            const retry = !recover && this.baseURL === `${window.location.origin}/api/v1`
                && ['GET', 'HEAD', 'OPTIONS'].includes((options.method || 'GET').toUpperCase());
            ({ response, payload } = await fetchSessionRequest(`${this.baseURL}${path}`, {
                ...fetchOptions, headers, credentials: "include",
            }, { fetcher, retry, signal: options.signal, timeoutMs: options.timeoutMs || 15000 }));
        } catch (error) {
            if (options.signal?.aborted) throw error;
            this.lastFailureAt = performance.now();
            const failure = ['AbortError', 'TimeoutError'].includes(error.name)
                ? new APIError('That request took too long. Check your connection and try again.', 408)
                : new APIError(navigator.onLine === false ? 'You’re offline. Reconnect, then try again.' : 'Could not reach Valid. Check your connection and try again.', 0);
            failure.routeRecoveryAttempted = error.routeRecoveryAttempted === true;
            failure.path = path;
            if (authStage(path)) {
                failure.stage = authStage(path);
                failure.code = navigator.onLine === false ? 'offline' : failure.status === 408 ? 'request_timeout' : 'network_failure';
                if (reportFailure) reportAuthFailure(failure);
            }
            throw failure;
        }

        // Any status below 500 is an answer (ConnectionIndicatorSource).
        this[response.status < 500 ? "lastAnswerAt" : "lastFailureAt"] = performance.now();
        const contentType = response.headers.get("content-type") || "";
        if (!response.ok) {
            let sessionInvalid = false;
            const sessionCheck = path === '/auth/session';
            if ((sessionCheck || options.auth !== false) && requestRevision === this.sessionRevision
                && confirmsInvalidSession(response, payload)) {
                if (sessionCheck) {
                    sessionInvalid = true;
                } else {
                    // A late 401 may belong to an old cookie (including another
                    // tab's sign-in). Confirm against the current first-party cookie.
                    let validation = this.sessionValidation;
                    if (!validation || validation.revision !== requestRevision) {
                        validation = { revision: requestRevision, promise: this.request('/auth/session', {
                            auth: false, silentAuthFailure: true, validationOnly: true,
                        }) };
                        this.sessionValidation = validation;
                    }
                    try { await validation.promise; }
                    catch (error) { sessionInvalid = error.confirmedSessionInvalid === true; }
                    finally { if (this.sessionValidation === validation) this.sessionValidation = null; }
                }
                sessionInvalid = sessionInvalid && requestRevision === this.sessionRevision;
                if (sessionInvalid && !options.validationOnly) {
                    this.clearSession();
                    if (!silentAuthFailure) window.dispatchEvent(new CustomEvent("valid:session-expired", { detail: payload.detail }));
                }
            }
            const detail = payload?.detail ?? payload;
            const waitSeconds = response.status === 429 || (response.status === 503 && options.retryAfterOnUnavailable)
                ? retryAfterSeconds(response.headers.get("retry-after"))
                : null;
            const detailIsHTML = typeof detail === "string" && /<!doctype|<html|<body|<head/i.test(detail);
            const message = !contentType.includes("application/json") && (response.status >= 500 || detailIsHTML)
                ? (response.status === 404 ? "That request is not available right now." : "Valid is temporarily unavailable. Please try again in a moment.")
                : response.status === 429
                ? retryMessage(waitSeconds)
                : typeof detail === "string"
                ? detail
                : Array.isArray(detail)
                ? validationMessage(detail) || "Some details aren’t valid. Check them and try again."
                : apiErrorMessage(response.status, detail?.message);
            const failure = new APIError(message, response.status, detail, waitSeconds);
            // Other 403s can contain handles or moderation details. Only the
            // dedicated header identifies a read-only account.
            failure.accountReadOnly = response.status === 403 && response.headers.get("X-Valid-Account-Suspension") === "read_only";
            // What a refusal's headers say (filters/api.js: today's tries are used).
            failure.header = (name) => response.headers.get(name);
            failure.fromJSON = contentType.includes("application/json");
            failure.confirmedSessionInvalid = sessionInvalid;
            failure.path = path;
            failure.requestId = response.headers.get('x-request-id');
            if (authStage(path) && !sessionInvalid) {
                failure.stage = authStage(path);
                failure.code = authRejectionCode(response.status, detail);
                failure.requestId = response.headers.get('x-request-id');
                if (reportFailure) reportAuthFailure(failure);
            }
            throw failure;
        }

        // SnapAuraAwards: a chat response that paid snap aura tells the app once (snap-aura.js shows it).
        if (Number(payload?.aura_awarded) > 0 && typeof dispatchEvent === "function") {
            const owner = /^\/users\/([^/]+)\/chats\//.exec(String(path))?.[1];
            if (owner) dispatchEvent(new CustomEvent("valid:snap-aura-awarded", { detail: { userId: decodeURIComponent(owner), amount: Number(payload.aura_awarded), total: Number.isFinite(Number(payload.total_aura_points)) && payload.total_aura_points !== null ? Number(payload.total_aura_points) : null } }));
        }
        return includeResponseHeaders ? { data: payload, headers: response.headers } : payload;
    }

    assetURL(path) {
        if (!path) return null;
        try {
            return new URL(path).href;
        } catch (_) {
            return new URL(path, new URL(this.baseURL).origin).href;
        }
    }

    getWeeklyGame({ cameraGames = true, ...options } = {}) {
        return this.request('/easter-egg/featured', {
            // Keep in sync with CAMERA_MODES in weekly-game/compat.js.
            ...options, headers: {
                'X-Easter-Egg-Camera-Modes': `hand-package-v1,hand-package-v2${cameraGames ? ',hand-package-v4' : ''}`,
                'X-Easter-Egg-Features': 'games-row-10-v1',
            },
        });
    }

    /** Explore's challenges somebody has played in a browser. Empty: this website plays the ones it came with. */
    getWebChallenges(options = {}) {
        return this.request('/easter-egg/web-challenges', options);
    }

    unlockWeeklyGame(options = {}) {
        return this.request('/easter-egg/unlock', { ...options, method: 'POST' });
    }

    startWeeklyGameRun(releaseId, options = {}) {
        return this.request(`/easter-egg/releases/${encodeURIComponent(releaseId)}/runs`, { ...options, method: 'POST' });
    }

    finishWeeklyGameRun(releaseId, runId, evidence, options = {}) {
        return this.request(`/easter-egg/releases/${encodeURIComponent(releaseId)}/results`, { ...options, method: 'POST', body: JSON.stringify({ run_id: runId, evidence }) });
    }

    /** `full`: the whole board, not only its top and this player. */
    getWeeklyGameLeaderboard(releaseId, { full = false, ...options } = {}) {
        return this.request(`/easter-egg/releases/${encodeURIComponent(releaseId)}/leaderboard${full ? '?full=true' : ''}`, options);
    }

    getPasskeyChallenge({ quietDiagnostics = false } = {}) {
        return this.request("/auth/passkey/authenticate/challenge", { auth: false, quietDiagnostics });
    }

    authenticatePasskey(assertion) {
        return this.request("/auth/passkey/authenticate", {
            method: "POST",
            auth: false,
            body: JSON.stringify(assertion),
        });
    }

    getWebSignupChallenge(username) {
        return this.request("/auth/passkey/signup/challenge", {
            method: "POST",
            auth: false,
            body: JSON.stringify({ username }),
        });
    }

    checkUsernameAvailability(username) {
        return this.request(`/users/username-available/${encodeURIComponent(username)}`, { auth: false });
    }

    checkPhoneRegistration(phoneNumber, deviceInstallationId) {
        return this.request("/users/phone-check", {
            method: "POST",
            auth: false,
            body: JSON.stringify({
                phone_number: phoneNumber,
                device_installation_id: deviceInstallationId,
            }),
        });
    }

    requestPhoneVerification(phoneNumber, turnstileToken) {
        return this.request("/auth/phone/request/web", {
            method: "POST",
            auth: false,
            body: JSON.stringify({
                phone_number: phoneNumber,
                channel: "sms",
                turnstile_token: turnstileToken,
            }),
        });
    }

    confirmPhoneVerification(phoneNumber, code) {
        return this.request("/auth/phone/confirm", {
            method: "POST",
            auth: false,
            // Ask for a phone proof: the approval then counts at sign-up
            // only for this browser (completeWebSignup's phoneProof).
            body: JSON.stringify({ phone_number: phoneNumber, code, want_signup_proof: true }),
        });
    }

    // Text-code sign-in for browsers. Shown only when config sets
    // enable_web_phone_login: the send needs Turnstile and the confirm must
    // answer with the HttpOnly session cookie, like passkey sign-in.
    requestLoginVerification(phoneNumber, turnstileToken) {
        return this.request("/auth/login/request/web", {
            method: "POST",
            auth: false,
            body: JSON.stringify({
                phone_number: phoneNumber,
                channel: "sms",
                turnstile_token: turnstileToken,
            }),
        });
    }

    confirmLoginVerification(phoneNumber, code) {
        return this.request("/auth/login/confirm/web", {
            method: "POST",
            auth: false,
            body: JSON.stringify({ phone_number: phoneNumber, code }),
        });
    }

    completeWebSignup(payload) {
        return this.request("/auth/passkey/signup/complete", {
            method: "POST",
            auth: false,
            body: JSON.stringify(payload),
        });
    }

    getPasskeyRegistrationChallenge(userId) {
        const params = new URLSearchParams({ userId });
        return this.request(`/auth/passkey/register/challenge?${params}`);
    }

    registerPasskey(payload) {
        return this.request("/auth/passkey/register", {
            method: "POST",
            body: JSON.stringify(payload),
        });
    }

    getPasskeyStatus() {
        return this.request("/auth/passkey/status");
    }

    resolveSchool(payload) {
        return this.request("/highschools/request", {
            method: "POST",
            auth: false,
            body: JSON.stringify(payload),
        });
    }

    searchSchools(query, limit = 20) {
        return this.request(`/highschools/search?${new URLSearchParams({ q: query, limit: String(limit) })}`, { auth: false });
    }

    getNearbySchools(zipCode, limit = 50) {
        const params = new URLSearchParams({ zip_code: zipCode, limit: String(Math.min(50, Math.max(1, limit))) });
        return this.request(`/highschools/nearby?${params}`, { auth: false });
    }

    logout() {
        return this.request("/auth/logout", { method: "POST" });
    }

    restoreSession() {
        // The answer preferences.js already asked for, once and only while fresh.
        const early = window.ValidEarlySession;
        window.ValidEarlySession = null;
        const usable = early && this.baseURL === `${window.location.origin}/api/v1` && performance.now() - early.at < 10_000;
        return this.request("/auth/session", { auth: false, silentAuthFailure: true, ...(usable ? { earlyAnswer: early.answer } : {}) });
    }

    getAppTheme(userId) {
        return this.request(`/users/${userId}/app-theme`, { silentAuthFailure: true });
    }

    saveAppTheme(userId, choice) {
        return this.request(`/users/${userId}/app-theme`, { method: "PUT", body: JSON.stringify({ app_theme: choice }) });
    }

    getProfile(userId) {
        return this.request(`/users/${userId}/profile`);
    }

    getUser(userId) {
        return this.request(`/users/${userId}`);
    }

    getTopQuestions(userId, period = "weekly", limit = 10) {
        const params = new URLSearchParams({ period, limit: String(limit) });
        return this.request(`/users/${userId}/top-questions?${params}`);
    }

    getPersonalFeed(userId, offset = 0, search = "") {
        const params = new URLSearchParams({ limit: "20", offset: String(offset) });
        if (search.trim()) params.set("search", search.trim());
        return this.request(`/users/${userId}/feed?${params}`);
    }

    getSchoolFeed(userId, cursor = null, search = "", sort = "recent", limit = 20, moved = null) {
        const params = new URLSearchParams({ limit: String(limit) });
        if (cursor?.timestamp) params.set("before_ts", cursor.timestamp);
        if (cursor?.id) params.set("before_id", String(cursor.id));
        if (search.trim()) params.set("search", search.trim());
        if (sort !== "recent") params.set("sort", sort);
        if (moved) params.set("include_memento_posts", "true");
        return this.request(`/users/${userId}/feed/school?${params}`, moved ? {
            headers: { "X-School-Moved-Hangouts": moved.join(",") || "none" },
        } : undefined);
    }

    getUserVotes(userId, cursor = null) {
        const params = new URLSearchParams({ limit: "20" });
        if (cursor?.timestamp) params.set("before_ts", cursor.timestamp);
        if (cursor?.id) params.set("before_id", String(cursor.id));
        return this.request(`/users/${userId}/votes?${params}`);
    }

    toggleUpvote(userId, questionAnswerId) {
        return this.request(`/users/${userId}/feed/upvote/${questionAnswerId}`, { method: "POST" });
    }

    setFeedReaction(userId, questionAnswerId, reactionType) {
        return this.request(`/users/${userId}/feed/reactions/${questionAnswerId}`, {
            method: "PUT",
            body: JSON.stringify({ reaction_type: reactionType }),
        });
    }

    removeFeedReaction(userId, questionAnswerId) {
        return this.request(`/users/${userId}/feed/reactions/${questionAnswerId}`, { method: "DELETE" });
    }

    getFeedReactors(userId, questionAnswerId, reactionType = "", offset, limit, cursor) {
        const params = reactorParams(offset, limit, cursor);
        if (reactionType) params.set("reaction_type", reactionType);
        const query = params.size ? `?${params}` : "";
        return this.request(`/users/${userId}/feed/reactions/${questionAnswerId}${query}`);
    }

    /** POST keeps search terms out of URLs (APIClient.searchUserContent). */
    searchContent(userId, body) {
        return this.request(`/users/${userId}/search`, { method: "POST", body: JSON.stringify(body) });
    }

    /** The account's own Creator program submissions (CreatorSubmissionsStore.load). */
    getCreatorSubmissions(userId) {
        return this.request(`/users/${userId}/creator-submissions`);
    }

    /** { platform, handle, post_url, track }: the account comes from the session. */
    submitCreatorPost(userId, submission) {
        return this.request(`/users/${userId}/creator-submissions`, { method: "POST", body: JSON.stringify(submission) });
    }

    getFeedItem(userId, questionAnswerId) {
        return this.request(`/users/${userId}/feed/item/${questionAnswerId}`);
    }

    /** A shared poll link's token → { question_answer_id } (RootModel.openSharedPoll). */
    resolveSharedPoll(token) {
        return this.request(`/polls/shared/${encodeURIComponent(token)}`);
    }

    /** A shared TBH link's token → { activity_id, tbh_response_id }. */
    resolveSharedTbh(token) {
        return this.request(`/tbhs/shared/${encodeURIComponent(token)}`);
    }

    /** ForYouShareOpens.report: a shared post link opened signed in, with its share's token. */
    reportPostShareOpen(shareToken, postId) {
        return this.request("/post-share-opens", { method: "POST", body: JSON.stringify({ share_token: shareToken, post_id: postId }) });
    }

    getCommentModerationState(userId) {
        return this.request(`/users/${userId}/comment-moderation/notice`);
    }

    /** A comment pause's one "Ask to check again" (409 not_paused / appeal_already_requested). */
    appealCommentModeration(userId) {
        return this.request(`/users/${userId}/comment-moderation/appeal`, { method: "POST", body: JSON.stringify({}) });
    }

    // Privacy: Appear in polls (GET answers {in_polls, available, locked_by_parent}).
    getPollParticipation(userId) {
        return this.request(`/users/${userId}/poll-participation`);
    }

    setPollParticipation(userId, inPolls) {
        return this.request(`/users/${userId}/poll-participation`, { method: "PUT", body: JSON.stringify({ in_polls: inPolls }) });
    }

    // Privacy: Texts (GET answers {available, pick_texts, texts_to_me} and, for Play's question, ask_pick_texts and
    // pick_text_example; PUT sends only the choices given, and from the question its source and copy).
    getTextSettings(userId) {
        return this.request(`/users/${userId}/text-settings`);
    }

    setTextSettings(userId, changes) {
        return this.request(`/users/${userId}/text-settings`, { method: "PUT", body: JSON.stringify(changes) });
    }

    // Privacy: Who can add me (school_contacts_only), message me, see my posts and stories, comment on my posts.
    getFriendReach(userId) { return this.request(`/users/${userId}/friend-reach`); }

    setFriendReach(userId, schoolContactsOnly) {
        return this.request(`/users/${userId}/friend-reach`, { method: "PUT", body: JSON.stringify({ school_contacts_only: schoolContactsOnly }) });
    }

    getMessageRequestSettings(userId) { return this.request(`/users/${userId}/message-requests`); }

    setMessageRequestAudience(userId, audience) {
        return this.request(`/users/${userId}/message-requests`, { method: "PUT", body: JSON.stringify({ audience }) });
    }

    getContentAudience(userId) { return this.request(`/users/${userId}/content-audience`); }

    setContentAudience(userId, audience) {
        return this.request(`/users/${userId}/content-audience`, { method: "PUT", body: JSON.stringify({ audience }) });
    }

    getCommentAudience(userId) { return this.request(`/users/${userId}/comment-audience`); }

    setCommentAudience(userId, audience) {
        return this.request(`/users/${userId}/comment-audience`, { method: "PUT", body: JSON.stringify({ audience }) });
    }

    acknowledgeCommentModerationNotice(userId, noticeId) {
        return this.request(`/users/${userId}/comment-moderation/notices/${noticeId}/acknowledge`, { method: "POST" });
    }

    listPollComments(userId, questionAnswerId, before = null, limit = 30) {
        const params = new URLSearchParams({ limit: String(limit) });
        if (before?.created_at) params.set("before_created_at", before.created_at);
        if (before?.id) params.set("before_id", String(before.id));
        return this.request(`/users/${userId}/feed/polls/${questionAnswerId}/comments?${params}`);
    }


    listPollCommentReplies(userId, questionAnswerId, rootCommentId, after = null, limit = 50) {
        const params = new URLSearchParams({ limit: String(limit) });
        if (after?.created_at) params.set("after_created_at", after.created_at);
        if (after?.id) params.set("after_id", String(after.id));
        return this.request(`/users/${userId}/feed/polls/${questionAnswerId}/comments/${rootCommentId}/replies?${params}`);
    }

    createPollComment(userId, questionAnswerId, body, clientRequestId, parentCommentId = null) {
        return this.request(`/users/${userId}/feed/polls/${questionAnswerId}/comments`, {
            method: "POST",
            body: JSON.stringify({ body, client_request_id: clientRequestId, ...(parentCommentId ? { parent_comment_id: parentCommentId } : {}) }),
        });
    }

    setPollCommentReaction(userId, questionAnswerId, commentId, reactionType) {
        return this.request(`/users/${userId}/feed/polls/${questionAnswerId}/comments/${commentId}/reaction`, {
            method: "PUT",
            body: JSON.stringify({ reaction_type: reactionType }),
        });
    }

    removePollCommentReaction(userId, questionAnswerId, commentId) {
        return this.request(`/users/${userId}/feed/polls/${questionAnswerId}/comments/${commentId}/reaction`, { method: "DELETE" });
    }

    getPollCommentReactors(userId, questionAnswerId, commentId, offset = 0, limit = 50, cursor) {
        const params = reactorParams(offset, limit, cursor);
        return this.request(`/users/${userId}/feed/polls/${questionAnswerId}/comments/${commentId}/reactors?${params}`);
    }

    reportPollComment(userId, questionAnswerId, commentId, reason = "inappropriate") {
        return this.request(`/users/${userId}/feed/polls/${questionAnswerId}/comments/${commentId}/report`, {
            method: "POST",
            body: JSON.stringify({ reason }),
        });
    }

    deletePollComment(userId, questionAnswerId, commentId) {
        return this.request(`/users/${userId}/feed/polls/${questionAnswerId}/comments/${commentId}`, { method: "DELETE" });
    }

    setFeedActivityReaction(userId, activityId, reactionType) {
        return this.request(`/users/${userId}/feed/activities/${activityId}/reaction`, {
            method: "PUT",
            body: JSON.stringify({ reaction_type: reactionType }),
        });
    }

    removeFeedActivityReaction(userId, activityId) {
        return this.request(`/users/${userId}/feed/activities/${activityId}/reaction`, { method: "DELETE" });
    }

    getFeedActivityReactors(userId, activityId, reactionType = "", offset, limit, cursor) {
        const params = reactorParams(offset, limit, cursor);
        if (reactionType) params.set("reaction_type", reactionType);
        const query = params.size ? `?${params}` : "";
        return this.request(`/users/${userId}/feed/activities/${activityId}/reactions${query}`);
    }

    listFeedActivityComments(userId, activityId, before = null, limit = 30) {
        const params = new URLSearchParams({ limit: String(limit) });
        if (before?.created_at) params.set("before_created_at", before.created_at);
        if (before?.id) params.set("before_id", String(before.id));
        return this.request(`/users/${userId}/feed/activities/${activityId}/comments?${params}`);
    }


    listFeedActivityCommentReplies(userId, activityId, rootCommentId, after = null, limit = 50) {
        const params = new URLSearchParams({ limit: String(limit) });
        if (after?.created_at) params.set("after_created_at", after.created_at);
        if (after?.id) params.set("after_id", String(after.id));
        return this.request(`/users/${userId}/feed/activities/${activityId}/comments/${rootCommentId}/replies?${params}`);
    }

    createFeedActivityComment(userId, activityId, body, clientRequestId, parentCommentId = null) {
        return this.request(`/users/${userId}/feed/activities/${activityId}/comments`, {
            method: "POST",
            body: JSON.stringify({ body, client_request_id: clientRequestId, ...(parentCommentId ? { parent_comment_id: parentCommentId } : {}) }),
        });
    }

    setFeedActivityCommentReaction(userId, activityId, commentId, reactionType) {
        return this.request(`/users/${userId}/feed/activities/${activityId}/comments/${commentId}/reaction`, {
            method: "PUT",
            body: JSON.stringify({ reaction_type: reactionType }),
        });
    }

    removeFeedActivityCommentReaction(userId, activityId, commentId) {
        return this.request(`/users/${userId}/feed/activities/${activityId}/comments/${commentId}/reaction`, { method: "DELETE" });
    }

    getFeedActivityCommentReactors(userId, activityId, commentId, offset = 0, limit = 50, cursor) {
        const params = reactorParams(offset, limit, cursor);
        return this.request(`/users/${userId}/feed/activities/${activityId}/comments/${commentId}/reactors?${params}`);
    }

    reportFeedActivityComment(userId, activityId, commentId, reason = "inappropriate") {
        return this.request(`/users/${userId}/feed/activities/${activityId}/comments/${commentId}/report`, {
            method: "POST",
            body: JSON.stringify({ reason }),
        });
    }

    deleteFeedActivityComment(userId, activityId, commentId) {
        return this.request(`/users/${userId}/feed/activities/${activityId}/comments/${commentId}`, { method: "DELETE" });
    }

    revealSender(userId, questionAnswerId) {
        return this.request(`/users/${userId}/reveals/${questionAnswerId}`, { method: "POST" });
    }

    purchaseGlobalBoost(userId) {
        return this.request(`/users/${userId}/visibility-boosts/global`, { method: "POST" });
    }

    purchaseTargetedBoost(userId, targetUserId) {
        return this.request(`/users/${userId}/visibility-boosts/targeted`, {
            method: "POST",
            body: JSON.stringify({ target_user_id: targetUserId }),
        });
    }

    createFeedShareLink(userId, type, id) {
        return this.request(`/users/${userId}/feed/${type === 'poll' ? 'polls' : 'activities'}/${id}/share-link`, {
            method: 'POST', ...(type === 'poll' ? {} : { body: JSON.stringify({ channel: 'native_share' }) }),
        });
    }

    revealQuestionSubmitter(userId, questionId) {
        return this.request(`/users/${userId}/question-submitter-reveals/${questionId}`, { method: 'POST' });
    }

    // Report categories (safety/report-model.js): `{ reason, category }`;
    // a bare string is the old reason-only call.
    // The details go in a JSON body, never the URL, once the server says it
    // reads them there (/config `report_details_in_body`, six7 #2408); until
    // then exactly the old query. No retry: a report is never filed twice.
    reportQuestion(userId, questionId, report = {}) {
        const details = typeof report === "string" ? { reason: report } : report;
        return this.sendReport(`/users/${userId}/questions/${questionId}/report-question`, details, ["reason", "category"]);
    }

    sendReport(path, details, fields) {
        if (this.config?.report_details_in_body !== true) {
            const query = reportQuery(details).toString();
            return this.request(`${path}${query ? `?${query}` : ""}`, { method: "POST" });
        }
        const body = Object.fromEntries(Object.entries({
            reason: String(details?.reason || "").trim() || undefined,
            category: details?.category || undefined,
            photo_id: details?.photoId || undefined,
        }).filter(([key, value]) => fields.includes(key) && value !== undefined));
        return this.request(path, { method: "POST", body: JSON.stringify(body) });
    }

    dismissFeedQuestion(userId, questionId) {
        return this.request(`/users/${userId}/feed/questions/${questionId}/dismiss`, { method: "POST" });
    }

    async blockQuestionSubmitter(userId, questionId) {
        const result = await this.request(`/users/${userId}/questions/${questionId}/block-submitter`, { method: "POST" });
        announceBlockChange(userId, null, true);
        return result;
    }

    // `{ reason, category, photoId }`: the server reports and blocks.
    async reportUser(userId, reportedUserId, report = {}) {
        const details = typeof report === "string" ? { reason: report } : report;
        const result = await this.sendReport(`/users/${userId}/reports/users/${reportedUserId}`, details, ["reason", "category", "photo_id"]);
        announceBlockChange(userId, reportedUserId, true);
        return result;
    }

    /** A report's optional photo (user and chat reports), uploaded first; resolves `{ photo_id }`. */
    uploadReportPhoto(userId, blob) {
        const form = new FormData();
        form.append("photo", blob, "report.jpg");
        return this.request(`/users/${userId}/report-photos`, { method: "POST", body: form, timeoutMs: 30000 });
    }

    async blockUser(userId, blockedUserId) {
        const result = await this.request(`/users/${userId}/blocks/${blockedUserId}`, { method: "POST" });
        announceBlockChange(userId, blockedUserId, true);
        return result;
    }

    getBlockedUsers(userId) {
        return this.request(`/users/${userId}/blocks/profiles`);
    }

    async unblockUser(userId, blockedUserId) {
        const result = await this.request(`/users/${userId}/blocks/${blockedUserId}`, { method: "DELETE" });
        announceBlockChange(userId, blockedUserId, false);
        return result;
    }

    getPlayQuestions(userId) {
        return this.request(`/users/${userId}/questions/unanswered`);
    }

    async getConfig() {
        // Media code reads the latest /config (photo quality, ingest flag) from here.
        this.config = await this.request("/config", { auth: false });
        return this.config;
    }

    // Public, optionally authenticated. The web client identifies itself so the
    // server never sends it an iOS force-update (min_app_version) banner.
    async getActiveBanner() {
        try {
            return await this.request("/banner-notifications/active", {
                silentAuthFailure: true,
            });
        } catch (error) {
            if (error.status === 404) return null;
            throw error;
        }
    }

    getWebPushConfig() {
        return this.request("/web-push/config", { auth: false });
    }

    registerWebPushSubscription(userId, subscription) {
        return this.request(`/users/${userId}/web-push-subscriptions`, {
            method: "POST",
            body: JSON.stringify(subscription),
        });
    }

    deleteWebPushSubscription(userId, endpoint) {
        return this.request(`/users/${userId}/web-push-subscriptions`, {
            method: "DELETE",
            body: JSON.stringify({ endpoint }),
        });
    }

    // Analytics for notification prompts (the iOS NotificationPreferences
    // actions). Callers fire and forget: an older API answers 422 for the
    // web sources, which must never surface.
    recordNotificationPreferencesAction(action, source = null) {
        return this.request("/notification-preferences", {
            method: "POST",
            body: JSON.stringify(source ? { action, source } : { action }),
            keepalive: true,
        });
    }

    // Settings → Notifications: the four switches iOS shows
    // (NotificationCategoriesStore). GET returns `categories`; a missing one
    // (older server) means everything is on.
    getNotificationPreferences() {
        return this.request("/notification-preferences");
    }

    // Sends only the switches that changed; the answer has all four as saved.
    updateNotificationCategories(changes, source = "web_settings") {
        return this.request("/notification-preferences/categories", {
            method: "PUT",
            body: JSON.stringify({ ...changes, source }),
        });
    }

    recordStreakWarningOpen(streakWarningId) {
        return this.request("/notification-preferences/streak-warning-open", {
            method: "POST",
            body: JSON.stringify({ streak_warning_id: streakWarningId }),
        });
    }

    getClassmates(userId, search = "", limit = 500) {
        const params = new URLSearchParams({ limit: String(limit) });
        if (search.trim()) params.set("search", search.trim());
        return this.request(`/users/${userId}/classmates?${params}`);
    }

    async getClassmatesWithMetadata(userId, search = "", limit = 500, { signal } = {}) {
        // The school picker explicitly requests the full roster. Profile previews stay bounded.
        const params = new URLSearchParams();
        if (limit !== null) params.set("limit", String(limit));
        if (search.trim()) params.set("search", search.trim());
        const path = `/users/${userId}/classmates` + (params.size ? `?${params}` : "");
        const response = await this.request(path, { includeResponseHeaders: true, signal });
        const activeHeader = response.headers.get("x-active-classmates-this-week");
        const activeThisWeekCount = activeHeader === null ? null : Number(activeHeader);
        return {
            classmates: response.data,
            headers: response.headers,
            activeThisWeekCount: Number.isFinite(activeThisWeekCount) ? activeThisWeekCount : null,
        };
    }

    getClassmatesStatus(userId) {
        return this.request(`/users/${userId}/classmates/status`);
    }

    getContacts(userId, { limit = 250, offset = 0 } = {}) {
        const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
        return this.request(`/users/${userId}/contacts?${params}`);
    }

    // APIClient+Contacts.swift getAllUserContacts: pages of 250, stops at 10,000.
    async getAllContacts(userId) {
        const contacts = [];
        for (let offset = 0; offset < 10_000; offset += 250) {
            const page = await this.getContacts(userId, { limit: 250, offset });
            if (!Array.isArray(page)) break;
            contacts.push(...page);
            if (page.length < 250) break;
        }
        return contacts;
    }

    addContacts(userId, contacts) {
        return this.request(`/users/${userId}/contacts`, {
            method: "POST",
            body: JSON.stringify(contacts),
        });
    }

    answerQuestion(userId, payload) {
        return this.request(`/users/${userId}/question-answers`, {
            method: "POST", retryAfterOnUnavailable: true,
            body: JSON.stringify(payload),
        });
    }

    skipQuestion(userId, questionId) {
        return this.request(`/users/${userId}/questions/${questionId}/skip`, { method: "POST" });
    }

    submitQuestion(userId, formData) {
        return this.request(`/users/${userId}/question-submissions`, {
            method: "POST",
            body: formData,
            timeoutMs: 45_000,
        });
    }

    getQuestionSubmissions(userId, limit = 100) {
        return this.request(`/users/${userId}/question-submissions?limit=${Math.min(100, Math.max(1, Number(limit) || 100))}`);
    }

    deleteQuestionSubmission(userId, submissionId) {
        return this.request(`/users/${userId}/question-submissions/${submissionId}`, { method: "DELETE" });
    }

    getInviteStatus(userId) {
        return this.request(`/users/${userId}/invites/status`);
    }

    createInvite(userId, shareChannel = "web", { surface = null, godMode = false } = {}) {
        return this.request(`/users/${userId}/invites`, {
            method: "POST",
            // Only god_mode_pitch links enter verified referral progress.
            // The screen name is separate and has no effect on eligibility.
            body: JSON.stringify({
                share_channel: shareChannel,
                ...(surface ? { invite_surface: surface } : {}),
                ...(godMode ? { invite_origin: "god_mode_pitch" } : {}),
            }),
        });
    }

    // A completed share (the share sheet resolved, or the link was copied).
    // The server credits a signup to an invite only once its send is
    // recorded; the same sendEventId makes a retry a no-op.
    recordInviteSent(userId, inviteId, { sendEventId = crypto.randomUUID(), recipients = [] } = {}) {
        return this.request(`/users/${userId}/invites/${inviteId}/sent`, {
            method: "POST", keepalive: true,
            body: JSON.stringify({ send_event_id: sendEventId, recipient_count: Math.max(1, recipients.length), recipient_phone_numbers: recipients }),
        });
    }

    updateBio(userId, bio) {
        return this.request(`/users/${userId}/bio`, {
            method: "PUT",
            body: JSON.stringify({ bio }),
        });
    }

    submitFeedback(feedbackText, photo = null) {
        const formData = new FormData();
        formData.set("feedback_text", feedbackText);
        if (photo) formData.set("photo", photo);
        return this.request("/feedback", {
            method: "POST",
            body: formData,
            timeoutMs: 45_000,
        });
    }

    getFeedbackHistory(feedbackId = null) {
        const query = feedbackId
            ? `?${new URLSearchParams({ feedback_id: String(feedbackId) })}`
            : "";
        return this.request(`/feedback${query}`);
    }

    updateInformation(userId, profile) {
        return this.request(`/users/${userId}/information`, {
            method: "PUT",
            body: JSON.stringify(profile),
        });
    }

    uploadProfilePicture(userId, file) {
        const formData = new FormData();
        formData.set("file", file);
        return this.request(`/users/${userId}/profile-picture`, {
            method: "POST",
            body: formData,
            timeoutMs: 45_000,
        });
    }

    getAskLink(userId) {
        return this.request(`/users/${userId}/ask-link`);
    }

    getProfileAskTarget(userId) {
        return this.request(`/users/${userId}/ask-target`);
    }

    setAskLinkActive(userId, isActive) {
        return this.request(`/users/${userId}/ask-link`, {
            method: "PATCH",
            body: JSON.stringify({ is_active: isActive }),
        });
    }

    rotateAskLink(userId) {
        return this.request(`/users/${userId}/ask-link/rotate`, { method: "POST" });
    }

    getAnonymousAskAccess(userId) {
        return this.request(`/users/${userId}/ask-sender-access`);
    }

    getAnonymousAskSafetyNotices(userId, includeAcknowledged = false) {
        const suffix = includeAcknowledged ? "?include_acknowledged=true" : "";
        return this.request(`/users/${userId}/ask-safety-notices${suffix}`);
    }

    acknowledgeAnonymousAskSafetyNotice(userId, noticeId) {
        return this.request(`/users/${userId}/ask-safety-notices/${noticeId}/acknowledge`, {
            method: "POST",
        });
    }

    createGodModeCheckout(userId, plan = null) {
        // No plan (the server offers no choice): exactly the request older builds sent.
        const options = plan ? { method: "POST", body: JSON.stringify({ plan }) } : { method: "POST" };
        return this.request(`/users/${userId}/stripe/checkout-session`, options);
    }

    confirmGodModeCheckout(userId, sessionId) {
        return this.request(`/users/${userId}/stripe/checkout-session/${encodeURIComponent(sessionId)}`);
    }

    getGodModeBilling(userId) {
        return this.request(`/users/${userId}/god-mode/billing`);
    }

    getGodModeRetentionOffer(userId) {
        return this.request(`/users/${userId}/god-mode/retention-offer`);
    }

    acceptGodModeRetentionOffer(userId) {
        return this.request(`/users/${userId}/god-mode/retention-offer`, { method: "POST" });
    }

    declineGodModeRetentionOffer(userId) {
        return this.request(`/users/${userId}/god-mode/retention-offer/decline`, { method: "POST" });
    }

    // Stripe's Customer Portal (a failed payment's card update).
    createGodModeBillingPortal(userId) {
        return this.request(`/users/${userId}/god-mode/billing-portal`, { method: "POST" });
    }

    unsubscribeFromGodMode(userId) {
        return this.request(`/users/${userId}/god-mode/unsubscribe`, { method: "POST" });
    }

    // The votes are in (six7 docs/votes-are-in.md): the recap, the share
    // mark (idempotent) and the one reveal (asking again returns the same voter).
    getVotesAreIn(userId) {
        return this.request(`/users/${userId}/votes-are-in`);
    }

    shareVotesAreIn(userId) {
        return this.request(`/users/${userId}/votes-are-in/share`, { method: "POST" });
    }

    revealVotesAreIn(userId) {
        return this.request(`/users/${userId}/votes-are-in/reveal`, { method: "POST" });
    }

    // The Memento camera's header: who posted today (memento/camera-prompt.js).
    getMementoWidgetFeed(userId) {
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
        return this.request(`/users/${userId}/memento-widget-feed?timezone=${encodeURIComponent(timezone)}`);
    }

    // The Memento share card's link (POST /memento-shares; MementoTimeAPI.swift).
    createMementoShare(userId, { destination, timezone, ledger_date = null, owner_user_id = null }) {
        const body = { destination, timezone };
        if (ledger_date) body.ledger_date = ledger_date;
        if (owner_user_id) body.owner_user_id = owner_user_id;
        return this.request(`/users/${userId}/memento-shares`, { method: "POST", body: JSON.stringify(body) });
    }

    // The share finished (idempotent): what credits sign-ups to it.
    markMementoShareSent(userId, shareId) {
        return this.request(`/users/${userId}/memento-shares/${encodeURIComponent(shareId)}/sent`, { method: "POST" });
    }

    // Contacts not on Valid for a Memento's Send To (hashed numbers; MementoContactInvitesLive).
    getMementoInviteContacts(userId) {
        return this.request(`/users/${userId}/memento-invite-contacts`);
    }

    // Waiting chats for up to five contacts; Valid texts each once the Memento is in it.
    prepareMementoContactInvites(userId, { recipient_phone_numbers, client_request_id, timezone }) {
        return this.request(`/users/${userId}/memento-contact-invites`, {
            method: "POST",
            body: JSON.stringify({ recipient_phone_numbers, client_request_id, timezone, delivery: "sms" }),
        });
    }

    // The day-one Memento step's picks (Day1MementoStep.swift).
    getFirstMementoFriends(userId) {
        return this.request(`/users/${userId}/first-memento-friends`);
    }

    // Client counts, as the iOS app sends them (always 204; unknown names dropped).
    sendOnboardingEvents(body) {
        return this.request("/onboarding-events", { method: "POST", body: JSON.stringify(body), silentAuthFailure: true });
    }

    trackAskShare(userId, platform) {
        return this.request(`/users/${userId}/ask-shares`, {
            method: "POST",
            body: JSON.stringify({ platform }),
        });
    }

    getAnonymousInbox(userId, limit = 30, offset = 0) {
        const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
        return this.request(`/users/${userId}/anonymous-inbox?${params}`);
    }

    getTbhRequestTargets(userId, search = "", cursor = null, { signal } = {}) {
        const params = new URLSearchParams();
        if (search.trim()) params.set("search", search.trim());
        if (cursor) params.set("cursor", cursor);
        const query = params.size ? `?${params}` : "";
        return this.request(`/users/${userId}/tbh-request-targets${query}`, { signal });
    }

    createTbhRequest(userId, recipientUserId, promptKey, idempotencyKey) {
        return this.request(`/users/${userId}/tbh-requests`, {
            method: "POST",
            body: JSON.stringify({
                recipient_user_id: recipientUserId,
                prompt_key: promptKey,
                idempotency_key: idempotencyKey,
            }),
        });
    }

    getPendingTbhRequests(userId, cursor = null) {
        const query = cursor ? "?" + new URLSearchParams({ limit: 20, cursor }) : "";
        return this.request(`/users/${userId}/tbh-requests/pending${query}`);
    }

    openTbhRequest(userId, requestId) {
        return this.request(`/users/${userId}/tbh-requests/${requestId}/open`, { method: "POST" });
    }

    dismissTbhRequest(userId, requestId) {
        return this.request(`/users/${userId}/tbh-requests/${requestId}/dismiss`, { method: "POST" });
    }

    suppressTbhRequester(userId, requesterUserId) {
        return this.request(`/users/${userId}/tbh-suppressions/${requesterUserId}`, { method: "POST" });
    }

    respondToTbhRequest(userId, requestId, body, idempotencyKey) {
        return this.request(`/users/${userId}/tbh-requests/${requestId}/respond`, {
            method: "POST",
            body: JSON.stringify({ body, idempotency_key: idempotencyKey }),
        });
    }

    getTbhInbox(userId, page = null) {
        const query = page ? "?" + new URLSearchParams(page) : "";
        return this.request(`/users/${userId}/tbh-inbox${query}`);
    }

    getSentTbhs(userId, page = null) {
        const query = page ? "?" + new URLSearchParams(page) : "";
        return this.request(`/users/${userId}/tbh-sent${query}`);
    }

    getTbhSchoolFeed(userId, sort = "recent") {
        const params = new URLSearchParams({ sort });
        return this.request(`/users/${userId}/tbh-school-feed?${params}`);
    }

    /** The Feed's four TBH surfaces in one read (FeedCoordinator.loadTbhResponses). */
    getTbhOverview(userId, sort = "recent") {
        const params = new URLSearchParams({ sort });
        return this.request(`/users/${userId}/tbh-overview?${params}`);
    }

    /** A TBH as this viewer sees it: { viewer_context: received|sent|school, received?, sent?, school? }. */
    getSharedTbhDetail(userId, responseId) {
        return this.request(`/users/${userId}/tbh-shared-detail/${encodeURIComponent(responseId)}`);
    }

    getTbhResponse(userId, responseId) {
        return this.request(`/users/${userId}/tbh-responses/${responseId}`);
    }

    openAnonymousQuestion(userId, questionId) {
        return this.request(`/users/${userId}/anonymous-questions/${questionId}/open`, { method: "POST" });
    }

    recordAnonymousReplyShare(userId, questionId, body) {
        return this.request(`/users/${userId}/anonymous-questions/${questionId}/reply-share-events`, { method: "POST", body: JSON.stringify(body) });
    }

    answerAnonymousQuestion(userId, questionId, answerText) {
        return this.request(`/users/${userId}/anonymous-questions/${questionId}/answer`, {
            method: "POST",
            body: JSON.stringify({ answer_text: answerText }),
        });
    }

    reportAnonymousQuestion(userId, questionId, reason = "other") {
        return this.request(`/users/${userId}/anonymous-questions/${questionId}/report`, {
            method: "POST",
            body: JSON.stringify({ reason }),
        });
    }

    blockAnonymousQuestion(userId, questionId) {
        return this.request(`/users/${userId}/anonymous-questions/${questionId}/block`, { method: "POST" });
    }

    deleteAnonymousQuestion(userId, questionId) {
        return this.request(`/users/${userId}/anonymous-questions/${questionId}`, { method: "DELETE" });
    }

    getStories(userId) {
        return this.request(`/users/${userId}/stories`);
    }

    createStoryUpload(userId, { contentType, sizeBytes, thumbnailSizeBytes = null, durationMs = null, clientRequestId = crypto.randomUUID() }) {
        return this.request(`/users/${userId}/story-uploads`, {
            method: "POST",
            body: JSON.stringify({
                content_type: contentType,
                size_bytes: sizeBytes,
                thumbnail_size_bytes: thumbnailSizeBytes,
                video_duration_ms: durationMs,
                client_request_id: clientRequestId,
            }),
        });
    }

    finalizeStoryUpload(userId, mediaAssetId) {
        return this.request(`/users/${userId}/story-uploads/${mediaAssetId}/finalize`, { method: "POST", timeoutMs: 60_000 });
    }

    publishStory(userId, mediaAssetId, { caption = null, overlay = null, clientRequestId = crypto.randomUUID(), captureId = null, taggedUserIds = null } = {}) {
        const overlayText = overlay?.text?.trim() || null;
        return this.request(`/users/${userId}/stories`, {
            method: "POST",
            body: JSON.stringify({
                media_asset_id: mediaAssetId,
                client_request_id: clientRequestId,
                caption: caption?.trim() || null,
                text_overlay: overlayText,
                text_overlay_x: overlayText ? Number(overlay.x ?? 0.5) : null,
                text_overlay_y: overlayText ? Number(overlay.y ?? 0.5) : null,
                ...(captureId ? { capture_id: captureId } : {}),
                // "Tag classmates" in Send To (StoryTags.limit = 5).
                ...(taggedUserIds?.length ? { tagged_user_ids: taggedUserIds.slice(0, 5) } : {}),
            }),
        });
    }

    recordStoryViews(userId, storyIds) {
        return this.request(`/users/${userId}/stories/views`, {
            method: "POST", body: JSON.stringify({ story_ids: storyIds }),
        });
    }

    recordStoryView(userId, storyId) {
        return this.request(`/users/${userId}/stories/${storyId}/views`, { method: "POST" });
    }

    getStoryViewers(userId, storyId, { cursor = null, limit = 50 } = {}) {
        const params = new URLSearchParams({ limit: String(Math.min(100, Math.max(1, Number(limit) || 50))) });
        if (cursor) params.set("cursor", cursor);
        return this.request(`/users/${userId}/stories/${storyId}/viewers?${params}`);
    }

    deleteStory(userId, storyId) {
        return this.request(`/users/${userId}/stories/${storyId}`, { method: "DELETE" });
    }

    reportStory(userId, storyId, reason) {
        return this.request(`/users/${userId}/stories/${storyId}/reports`, {
            method: "POST",
            body: JSON.stringify({ reason: String(reason || "").trim().slice(0, 500) }),
        });
    }

    getChats(userId, limit = 50, offset = 0) {
        const params = new URLSearchParams({
            limit: String(limit),
            offset: String(offset),
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        });
        return this.request(`/users/${userId}/chats?${params}`);
    }

    getChatUnreadCount(userId) {
        return this.request(`/users/${userId}/chats-unread-count`);
    }

    createChat(userId, memberUserIds, name = null, clientRequestId = crypto.randomUUID(), createdFrom = null) {
        return this.request(`/users/${userId}/chats`, {
            method: "POST",
            body: JSON.stringify({
                member_user_ids: memberUserIds,
                name: name?.trim() || null,
                client_request_id: clientRequestId,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
                ...(createdFrom ? { created_from: createdFrom } : {}),
            }),
        });
    }

    // Friends on Valid the viewer has never messaged (SayHiModel).
    getSayHiSuggestions(userId, limit = 5) {
        return this.request(`/users/${userId}/chats/say-hi-suggestions?limit=${Number(limit) || 5}`);
    }

    acknowledgeMissedCall(userId, callId) {
        return this.request(`/users/${userId}/calls/${callId}/acknowledge-missed`, { method: "POST" });
    }

    getChat(userId, chatId, { activeCall = false } = {}) {
        const params = new URLSearchParams({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" });
        if (activeCall) params.set("include", "active_call");
        return this.request(`/users/${userId}/chats/${chatId}?${params}`);
    }

    acceptChatInvitation(userId, membershipId) {
        const params = new URLSearchParams({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" });
        return this.request(`/users/${userId}/chat-invitations/${membershipId}/accept?${params}`, { method: "POST" });
    }

    declineChatInvitation(userId, membershipId) {
        return this.request(`/users/${userId}/chat-invitations/${membershipId}/decline`, { method: "POST" });
    }

    inviteChatMembers(userId, chatId, memberUserIds, name = null) {
        return this.request(`/users/${userId}/chats/${chatId}/invitations`, {
            method: "POST",
            body: JSON.stringify({
                member_user_ids: memberUserIds,
                name: name?.trim() || null,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            }),
        });
    }

    updateChatName(userId, chatId, name) {
        return this.request(`/users/${userId}/chats/${chatId}`, {
            method: "PATCH",
            body: JSON.stringify({ name: name.trim() }),
        });
    }

    updateChatNotificationLevel(userId, chatId, notificationLevel) {
        return this.request(`/users/${userId}/chats/${chatId}/notification-settings`, {
            method: "PUT",
            body: JSON.stringify({ notification_level: notificationLevel }),
        });
    }

    uploadChatPhoto(userId, chatId, file) {
        const form = new FormData();
        form.append("file", file, "chat.jpg");
        return this.request(`/users/${userId}/chats/${chatId}/photo`, {
            method: "POST",
            body: form,
            timeoutMs: 30_000,
        });
    }

    updateChatPresence(userId, payload, { signal, keepalive = false } = {}) {
        return this.request(`/users/${userId}/chat-presence`, {
            method: "POST", body: JSON.stringify(payload), signal, keepalive,
            timeoutMs: 10_000,
        });
    }

    getActivityStatus(userId) {
        return this.request(`/users/${userId}/activity-status`, {});
    }

    setActivityStatus(userId, enabled) {
        return this.request(`/users/${userId}/activity-status`, {
            method: "PUT", body: JSON.stringify({ enabled }),
        });
    }

    setChatTyping(userId, chatId, isTyping) {
        return this.request(`/users/${userId}/chats/${chatId}/typing`, {
            method: "POST",
            body: JSON.stringify({ is_typing: Boolean(isTyping) }),
        });
    }

    getChatHistory(userId, chatId, afterSequence = 0) {
        return this.request(`/users/${userId}/chats/${chatId}/history?after_sequence=${afterSequence}`);
    }

    setChatHistory(userId, chatId, mode) {
        return this.request(`/users/${userId}/chats/${chatId}/history`, { method: "PUT", body: JSON.stringify({ mode }) });
    }

    recordChatHistoryViews(userId, chatId, sequences, ended) {
        return this.request(`/users/${userId}/chats/${chatId}/history/viewed`, { method: "POST", keepalive: true,
            body: JSON.stringify({ sequences, ended, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" }) });
    }

    /** Tells the chat a photo or video was saved: { capture_kind, target_message_id, client_request_id }. */
    recordChatCapture(userId, chatId, body) {
        return this.request(`/users/${userId}/chats/${chatId}/captures`, { method: "POST", body: JSON.stringify(body) });
    }

    saveChatMessage(userId, chatId, messageId, saved) {
        return this.request(`/users/${userId}/chats/${chatId}/messages/${messageId}/saved`, { method: "PUT",
            body: JSON.stringify({ saved, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" }) });
    }

    getChatMessages(userId, chatId, { limit = 50, beforeSequence = null, afterSequence = null } = {}) {
        const params = new URLSearchParams({
            limit: String(limit),
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        });
        if (beforeSequence !== null) params.set("before_sequence", String(beforeSequence));
        if (afterSequence !== null) params.set("after_sequence", String(afterSequence));
        return this.request(`/users/${userId}/chats/${chatId}/messages?${params}`);
    }

    searchChats(userId, query, limitPerType = 8) {
        return this.request(`/users/${userId}/search`, {
            method: "POST",
            body: JSON.stringify({
                q: String(query || "").trim(),
                scope: "personal",
                types: ["chats", "messages"],
                limit_per_type: Math.min(25, Math.max(1, Number(limitPerType) || 8)),
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            }),
        });
    }

    sendChatMessage(userId, chatId, payload) {
        return this.request(`/users/${userId}/chats/${chatId}/messages`, {
            method: "POST",
            body: JSON.stringify({
                ...payload,
                client_request_id: payload.client_request_id || crypto.randomUUID(),
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            }),
        });
    }

    // 2 to 8 finalized photos as one block (chat_photo_groups_enabled).
    sendChatPhotos(userId, chatId, payload) {
        return this.request(`/users/${userId}/chats/${chatId}/photo-messages`, {
            method: "POST",
            body: JSON.stringify({ ...payload, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" }),
        });
    }

    createChatMediaUpload(userId, { contentType, sizeBytes, thumbnailSizeBytes = null, durationMs = null, previewHash = null, viewOnce = false, clientRequestId = crypto.randomUUID() }) {
        const payload = {
            content_type: contentType,
            size_bytes: sizeBytes,
            view_once: Boolean(viewOnce),
            client_request_id: clientRequestId,
        };
        if (thumbnailSizeBytes !== null) payload.thumbnail_size_bytes = thumbnailSizeBytes;
        if (durationMs !== null) payload.duration_ms = durationMs;
        if (previewHash && contentType === "image/jpeg") payload.preview_hash = previewHash;
        return this.request(`/users/${userId}/chat-media-uploads`, {
            method: "POST",
            body: JSON.stringify(payload),
        });
    }

    finalizeChatMediaUpload(userId, mediaAssetId) {
        return this.request(`/users/${userId}/chat-media-uploads/${mediaAssetId}/finalize`, {
            method: "POST",
            timeoutMs: 60_000,
        });
    }

    beginChatMediaViewSession(userId, chatId, { messageId = null, replayOfSessionId = null, clientRequestId = crypto.randomUUID() } = {}) {
        const payload = {
            client_request_id: clientRequestId,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        };
        if (messageId) payload.message_id = messageId;
        if (replayOfSessionId) payload.replay_of_session_id = replayOfSessionId;
        return this.request(`/users/${userId}/chats/${chatId}/view-once-sessions`, {
            method: "POST",
            body: JSON.stringify(payload),
        });
    }

    startChatMediaViewSession(userId, chatId, sessionId) {
        return this.request(`/users/${userId}/chats/${chatId}/view-once-sessions/${sessionId}/started`, { method: "POST" });
    }

    getChatViewOnceReceipts(userId, chatId, messageId) {
        return this.request(`/users/${userId}/chats/${chatId}/messages/${messageId}/view-once-receipts`);
    }

    getStickers() {
        return this.request("/stickers");
    }

    createSticker(file) {
        const form = new FormData();
        form.append("image", file, "sticker.png");
        return this.request("/stickers", {
            method: "POST",
            body: form,
            timeoutMs: 45_000,
        });
    }

    deleteSticker(stickerId) {
        return this.request(`/stickers/${encodeURIComponent(stickerId)}`, { method: "DELETE" });
    }

    getFeaturedCameraFilters() {
        return this.request("/camera-filters/featured");
    }

    setChatMessageReaction(userId, chatId, messageId, reactionType, stickerId) {
        return this.request(`/users/${userId}/chats/${chatId}/messages/${messageId}/reaction`, {
            method: "PUT", retryAfterOnUnavailable: true,
            body: JSON.stringify({
                reaction_type: reactionType || null,
                sticker_id: stickerId || undefined,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            }),
        });
    }

    getChatMessageReactors(userId, chatId, messageId) {
        return this.request(`/users/${userId}/chats/${chatId}/messages/${messageId}/reactors`);
    }

    unsendChatMessage(userId, chatId, messageId) {
        return this.request(`/users/${userId}/chats/${chatId}/messages/${messageId}`, { method: "DELETE" });
    }

    deleteChatMessageForMe(userId, chatId, messageId) {
        return this.request(`/users/${userId}/chats/${chatId}/messages/${messageId}/for-me`, { method: "DELETE" });
    }

    markChatRead(userId, chatId, throughSequence) {
        return this.request(`/users/${userId}/chats/${chatId}/read`, {
            method: "POST",
            body: JSON.stringify({
                through_sequence: throughSequence,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            }),
        });
    }

    leaveChat(userId, chatId) {
        return this.request(`/users/${userId}/chats/${chatId}/leave`, { method: "POST" });
    }

    removeChatMember(userId, chatId, memberUserId) {
        return this.request(`/users/${userId}/chats/${chatId}/members/${memberUserId}`, { method: "DELETE" });
    }

    startCall(userId, chatId, mediaType, clientRequestId = crypto.randomUUID()) {
        return this.request(`/users/${userId}/chats/${chatId}/calls`, {
            method: "POST",
            body: JSON.stringify({
                client_request_id: clientRequestId,
                media_type: mediaType,
            }),
        });
    }

    getActiveChatCall(userId, chatId) {
        return this.request(`/users/${userId}/chats/${chatId}/calls/active`);
    }

    getCall(userId, callId) {
        return this.request(`/users/${userId}/calls/${callId}`);
    }

    removeCallParticipant(userId, callId, participantUserId) {
        return this.request(`/users/${userId}/calls/${callId}/participants/${participantUserId}`, { method: "DELETE" });
    }

    acceptCall(userId, callId, clientJoinRequestId) {
        return this.request(`/users/${userId}/calls/${callId}/accept`, {
            method: "POST",
            ...(clientJoinRequestId ? { body: JSON.stringify({ client_join_request_id: clientJoinRequestId }) } : {}),
        });
    }

    declineCall(userId, callId, { keepalive = false } = {}) {
        return this.request(`/users/${userId}/calls/${callId}/decline`, { method: "POST", keepalive });
    }

    joinCall(userId, callId) {
        return this.request(`/users/${userId}/calls/${callId}/join`, {
            method: "POST",
            body: JSON.stringify({ camera_slot_protocol_version: 1 }),
        });
    }

    enableCallCamera(userId, callId, clientRequestId = crypto.randomUUID()) {
        return this.request(`/users/${userId}/calls/${callId}/camera/enable`, {
            method: "POST",
            body: JSON.stringify({ client_request_id: clientRequestId }),
        });
    }

    disableCallCamera(userId, callId, reservationId) {
        return this.request(`/users/${userId}/calls/${callId}/camera/disable`, {
            method: "POST",
            body: JSON.stringify({ reservation_id: reservationId }),
        });
    }

    endCall(userId, callId, { keepalive = false } = {}) {
        return this.request(`/users/${userId}/calls/${callId}/end`, { method: "POST", keepalive });
    }

    leaveCall(userId, callId, { keepalive = false } = {}) {
        return this.request(`/users/${userId}/calls/${callId}/leave`, { method: "POST", keepalive });
    }

    reportChat(userId, chatId, reason, { category, photoId } = {}) {
        return this.request(`/users/${userId}/chats/${chatId}/report`, {
            method: "POST",
            body: JSON.stringify(chatReportBody({ reason, category, photoId })),
        });
    }

    createDailyHighlightUpload(userId, sizeBytes, clientRequestId = crypto.randomUUID(), secondarySizeBytes = null, signal, frontIsPrimary = null) {
        const body = {
            content_type: "image/jpeg",
            size_bytes: sizeBytes,
            client_request_id: clientRequestId,
        };
        if (secondarySizeBytes !== null && secondarySizeBytes !== undefined) body.secondary_size_bytes = secondarySizeBytes;
        if (frontIsPrimary !== null) body.front_is_primary = frontIsPrimary;
        // Direct to storage; each part also gets a same-origin relay URL
        // (proxy_*) that putDirectUpload falls back to when R2 is unreachable.
        return this.request(`/users/${userId}/daily-highlight-uploads`, {
            method: "POST", signal,
            body: JSON.stringify(body),
        });
    }

    async putDirectUpload(file, session, { onProgress, signal } = {}) {
        if (session.already_finalized) return;
        try {
            await this.putUpload(file, session.upload_url, session.upload_method, session.required_headers, { onProgress, signal });
        } catch (error) {
            // A filtered network or missing CORS rule fails at the network
            // level (status 0) or with 403; the same object can go via the relay.
            const relay = session.proxy_upload_url;
            if (!relay || signal?.aborted || error.cancelled || (error.status !== 0 && error.status !== 403)) throw error;
            const headers = { "Content-Type": file.type || "image/jpeg" };
            if (this.token) headers.Authorization = `Bearer ${this.token}`;
            await this.putUpload(file, relay, "PUT", headers, { onProgress, signal });
        }
    }

    putUpload(file, url, method, headers, { onProgress, signal } = {}) {
        return new Promise((resolve, reject) => {
            const cancelled = () => Object.assign(new APIError("The media upload was cancelled.", 0), { cancelled: true });
            if (signal?.aborted) return reject(cancelled());
            const request = new XMLHttpRequest();
            const uploadURL = new URL(url, location.href);
            request.open(method || "PUT", uploadURL.href, true);
            // A minute plus a second per 100 KB, so large videos on slow
            // networks are not cut off while they are still moving.
            request.timeout = 60_000 + Math.floor(Number(file.size || 0) / 100_000) * 1000;
            request.withCredentials = uploadURL.origin === location.origin;
            for (const [name, value] of Object.entries(headers || {})) request.setRequestHeader(name, value);
            request.upload.addEventListener("progress", (event) => {
                if (event.lengthComputable) onProgress?.(event.loaded / event.total);
            });
            const abort = () => request.abort();
            signal?.addEventListener("abort", abort, { once: true });
            const settle = (callback) => () => { signal?.removeEventListener("abort", abort); callback(); };
            request.addEventListener("load", settle(() => {
                if (request.status >= 200 && request.status < 300) resolve();
                else reject(new APIError("The media could not be uploaded. Please try again.", request.status));
            }));
            request.addEventListener("error", settle(() => reject(new APIError("The media could not be uploaded. Check your connection.", 0))));
            request.addEventListener("abort", settle(() => reject(signal?.aborted ? cancelled() : new APIError("The media upload was cancelled.", 0))));
            request.addEventListener("timeout", settle(() => reject(new APIError("The upload timed out. Your saved media can be retried.", 0))));
            request.send(file);
        });
    }

    finalizeDailyHighlightUpload(userId, mediaAssetId, signal) {
        return this.request(`/users/${userId}/daily-highlight-uploads/${mediaAssetId}/finalize`, {
            method: "POST", signal,
            timeoutMs: 60_000,
        });
    }

    // One Memento can go to several chats at once (MementoAudiencePicker);
    // /config daily_entry_max_audience_chats is how many the app offers.
    publishDailyHighlight(userId, mediaAssetId, chatIds, caption = null, clientRequestId = crypto.randomUUID()) {
        const scopedChatIds = [...new Set((Array.isArray(chatIds) ? chatIds : []).filter(Boolean).map(String))];
        if (!scopedChatIds.length) {
            throw new APIError("Choose a chat for your Memento.", 400);
        }
        return this.request(`/users/${userId}/daily-entries`, {
            method: "POST",
            body: JSON.stringify({
                media_asset_id: mediaAssetId,
                caption: caption?.trim() || null,
                chat_ids: scopedChatIds,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
                client_request_id: clientRequestId,
            }),
        });
    }

    getChatDailyRow(userId, chatId, ledgerDate = null) {
        const params = new URLSearchParams({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" });
        if (ledgerDate) params.set("ledger_date", ledgerDate);
        return this.request(`/users/${userId}/chats/${chatId}/daily-row?${params}`);
    }

    skipChatMemento(userId, chatId) {
        return this.request(`/users/${userId}/chats/${chatId}/daily-row/skip`, {
            method: "POST",
            body: JSON.stringify({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" }),
        });
    }

    chatEventsURL(userId, activeChatId = null) {
        const url = new URL(`${this.baseURL}/users/${userId}/chat-events`);
        if (activeChatId) url.searchParams.set("active_chat_id", activeChatId);
        const c = this.config;
        if (c?.enable_web_for_you === true && c.for_you_enabled === true && c.for_you_chat_enabled === true) {
            url.searchParams.set("features", "for_you_chat,for_you_chat_v2,for_you_chat_v3");
        }
        return url.href;
    }

    // `hideFromPolls` also hides the number from polls in the same request
    // (DeleteAccountModal on iOS); older servers ignore the body.
    requestAccountDeletion(userId, { hideFromPolls = false } = {}) {
        return this.request(`/users/${userId}/delete`, {
            method: "POST",
            body: JSON.stringify({ hide_from_polls: hideFromPolls === true }),
        });
    }

    cancelAccountDeletion(userId) {
        return this.request(`/users/${userId}/delete/cancel`, { method: "POST" });
    }

}
