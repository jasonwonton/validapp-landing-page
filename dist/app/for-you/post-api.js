// Posting to For You: the iPhone's calls, from a browser
// (six7 ios Services/Stories/PostingIdentityMediaUpload.swift,
// Services/Networking/PostsAPI.swift createPost, PostingIdentitiesAPI.swift,
// ForYouProfileSearchAPI.swift, PostsAPI+Discover.swift). Each carries
// `X-Client-Version: web-vNN` through the app's ValidAPI.request (cookie
// session, timeouts, friendly errors). On the localhost demo every call,
// the byte upload included, goes to post-demo.js instead.
//
// Uploads follow docs/web-media-contract.md "Posting to For You from a
// browser": the PUT target and headers come from the server's session and
// go straight to storage, as chat media and Stories do.

import { clientVersion } from "./contract.js";
import { IngestFailedError, ingestBaseType, uploadIngest, waitForIngest } from "../media-ingest.js";

// The server's caps for a post's ingest, as its last create answered them
// for this account with the long-video switch as it is (they change only
// with it): a file over them is refused before it is sent. Gone at sign-out
// (app.js forgetForYouOutboxes).
const CAPS_PREFIX = "valid:forYou.postIngestCaps.";
const INGEST_WAIT_MS = 10 * 60_000;
const capsKey = (userId, long) => `${CAPS_PREFIX}${userId}.${long ? "long" : "short"}`;
export function ingestCaps(userId, long) {
    if (!userId) return null;
    try {
        const caps = JSON.parse(localStorage.getItem(capsKey(userId, long)) || "null");
        return Number(caps?.max_size_bytes) > 0 && Number(caps?.max_duration_ms) > 0 ? caps : null;
    } catch (_) { return null; }
}
function keepCaps(userId, long, answer) {
    if (!userId || !(Number(answer?.max_size_bytes) > 0 && Number(answer?.max_duration_ms) > 0)) return;
    try { localStorage.setItem(capsKey(userId, long), JSON.stringify({ max_size_bytes: Number(answer.max_size_bytes), max_duration_ms: Number(answer.max_duration_ms) })); } catch (_) { /* memory only */ }
}
let ingestRefused = false;

const enc = encodeURIComponent;
// The iPhone polls a photo 12 times (about 25 s); a video up to 2 minutes.
const POLL_TRIES = 12;
const VIDEO_POLL_TRIES = 60;
const POLL_MS = 2000;

const failure = (message, status, detail = null) => Object.assign(new Error(message), { status, detail });

export function createPostAPI({ getAPI, getUserId, getConfig = null }) {
    const longVideo = () => getConfig?.()?.for_you_long_video_enabled === true;
    let demo = null;
    const isDemo = () => typeof getAPI()?.demoLogin === "function";
    const demoBackend = async () => (demo ||= await import("./post-demo.js").then(({ createPostDemo }) => createPostDemo({ getUserId })));

    async function call(path, { method = "GET", body, timeoutMs } = {}) {
        const owner = getUserId();
        const headers = {};
        const version = clientVersion();
        if (version) headers["X-Client-Version"] = version;
        const options = { method, headers };
        if (body !== undefined) options.body = JSON.stringify(body);
        if (timeoutMs) options.timeoutMs = timeoutMs;
        const answer = isDemo()
            ? await (await demoBackend()).request(path, { method, body, headers })
            : await getAPI().request(path, options);
        // An answer that lands after the account changed is never used.
        if (getUserId() !== owner) throw Object.assign(failure("The account changed", 0), { staleAccount: true });
        return answer;
    }

    const u = () => enc(getUserId());
    const identityPath = (identityId) => `/users/${u()}/posting-identities/${enc(identityId)}`;

    // The app's direct PUT to storage (the Story outbox's putDirectUpload):
    // the URL and headers are the server's; it falls back to a same-origin
    // relay only if the server ever sends one.
    async function put(blob, session, { onProgress, signal } = {}) {
        if (isDemo()) return (await demoBackend()).put(blob, session, { onProgress, signal });
        await getAPI().putDirectUpload(blob, { upload_method: "PUT", ...session }, { onProgress, signal });
    }

    const sleep = (ms, signal) => new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, isDemo() ? Math.min(ms, 40) : ms);
        signal?.addEventListener("abort", () => { clearTimeout(timer); reject(Object.assign(failure("cancelled", 0), { cancelled: true })); }, { once: true });
    });

    /** The session's state as a refusal, as PostingIdentityMediaSession.uploadSession reads it. */
    function refusal(session) {
        if (session.state === "cancelled") return failure("This upload expired. Please try again.", 410, { code: "media_expired" });
        return failure("This upload couldn't be processed. Choose the media again.", 422, { code: session.failure_code || "media_unavailable" });
    }

    return {
        isDemo,
        /** False once the server answered the post ingest 404 or 422 (not deployed, or off for the account). */
        ingestUsable() { return !ingestRefused; },

        /**
         * A browser video through the server's conversion (contract "Ingest
         * path"): create (idempotent per request id: a repeat resumes it and
         * renews an expired upload window), PUT, finalize, poll up to 10
         * minutes. Resolves the one ready profile media session to publish.
         */
        async uploadIngest(identityId, { blob, contentType, requestId, durationMs = null }, { signal } = {}) {
            const body = { purpose: "profile_post", identity_id: identityId, content_type: ingestBaseType(contentType || blob.type), size_bytes: blob.size, client_request_id: requestId };
            if (Number(durationMs) > 0) body.duration_ms = Math.round(Number(durationMs));
            let session;
            try {
                session = await call(`/users/${u()}/media-ingests`, { method: "POST", body });
            } catch (error) {
                const code = error?.detail?.code || null;
                if ((error?.status === 404 || error?.status === 422) && !String(code || "").startsWith("media_ingest_") && !String(code || "").startsWith("for_you_")) ingestRefused = true;
                throw error;
            }
            keepCaps(getUserId(), longVideo(), session);
            const adapter = {
                request: (path, options = {}) => call(path, { method: options.method || "GET", body: options.body ? JSON.parse(options.body) : undefined, timeoutMs: options.timeoutMs }),
                putDirectUpload: (file, target, options) => put(file, target, options),
            };
            const finalized = await uploadIngest(adapter, u(), session, blob, { signal });
            const ready = await waitForIngest(adapter, u(), session.ingest_id, { signal, initial: finalized?.state ? finalized : null, timeoutMs: isDemo() ? 20_000 : INGEST_WAIT_MS, sleep: isDemo() ? (() => sleep(40, signal)) : undefined });
            const assetId = ready.segments?.[0]?.media_asset_id;
            if (!assetId) throw new IngestFailedError({ failure_code: "processing_failed" });
            return String(assetId);
        },
        selection() { return call(`/users/${u()}/for-you-profile-selection`); },
        async identities() {
            const answer = await call(`/users/${u()}/posting-identities`);
            return Array.isArray(answer) ? answer : answer?.identities || answer?.profiles || [];
        },
        /** delete-impact: the profile's followers, for Followers' reach. */
        stats(identityId) { return call(`${identityPath(identityId)}/delete-impact`); },
        makePublic(identityId) { return call(identityPath(identityId), { method: "PUT", body: { is_private: false } }); },
        async avatar(identityId) {
            if (isDemo()) return (await demoBackend()).avatar(identityId);
            const account = getAPI();
            const response = await fetch(`${account.baseURL}${identityPath(identityId)}/avatar?variant=thumb`, {
                credentials: "include",
                headers: { ...(account.token ? { Authorization: `Bearer ${account.token}` } : {}), ...(clientVersion() ? { "X-Client-Version": clientVersion() } : {}) },
            });
            if (!response.ok) return null;
            return URL.createObjectURL(await response.blob());
        },
        hashtags(prefix) { return call(`/users/${u()}/hashtags?${new URLSearchParams({ q: prefix })}`).then((page) => page?.tags || []); },
        searchHandles(prefix, limit = 5) {
            return call(`/users/${u()}/for-you-profiles/search?${new URLSearchParams({ q: prefix, limit: String(limit) })}`).then((page) => page?.profiles || []);
        },
        /** Privacy's "Who can see my posts and stories"; null when it can't be read. */
        contentAudience() { return call(`/users/${u()}/content-audience`).catch(() => null); },
        discover() { return call(`/users/${u()}/discover`); },

        // ---- sounds (post-sound.js; six7 ios ForYouDiscoverAPI.swift, app/api/discover.py) ----
        /** The library from a random place, page by page; `tail`: one page of its long tail (the random sound). */
        soundCatalog({ cursor = null, tail = false } = {}) {
            const query = tail ? "?tail=true" : cursor ? `?cursor=${enc(cursor)}` : "";
            return call(`/users/${u()}/sound-catalog${query}`);
        },
        savedSounds() { return call(`/users/${u()}/saved-sounds`).then((answer) => answer?.sounds || []); },
        searchSounds(text) { return call(`/users/${u()}/sounds?${new URLSearchParams({ q: text })}`).then((answer) => answer?.sounds || []); },
        /** A sound's page: whether it can be used, and a short-lived link to its audio. */
        sound(soundId) { return call(`/users/${u()}/sounds/${enc(soundId)}`); },
        soundImpressions(requestId, sections) { return call(`/users/${u()}/sound-picker/impressions`, { method: "POST", body: { request_id: requestId, sections } }); },
        /**
         * The sound's bytes, to mix into a video. Needs the media host to
         * let this site read them (CORS); playing it doesn't.
         */
        async soundFile(detail) {
            const owner = getUserId();
            if (isDemo()) return (await demoBackend()).soundFile(detail.audio_url);
            const response = await fetch(detail.audio_url, { mode: "cors", credentials: "omit", headers: detail.audio_request_headers || {}, signal: AbortSignal.timeout(30_000) });
            if (!response.ok) throw failure("sound", response.status);
            const file = await response.blob();
            if (getUserId() !== owner) throw failure("The account changed", 0);
            return file;
        },

        /**
         * One photo (or a video with its poster) to the profile's media:
         * reserve, PUT, finalize, then wait for it to be ready. The same
         * `requestId` returns the same session, so a retry resumes it and an
         * upload already staged is never sent again. Resolves the asset id.
         */
        async uploadMedia(identityId, { blob, contentType, requestId, durationMs = null, poster = null }, { onProgress, signal } = {}) {
            const body = { content_type: contentType, size_bytes: blob.size, client_request_id: requestId };
            if (poster) body.thumbnail_size_bytes = poster.size;
            if (durationMs !== null) body.duration_ms = durationMs;
            const base = `${identityPath(identityId)}/media-uploads`;
            const session = await call(base, { method: "POST", body });
            if (!session?.id) throw failure("The For You profile upload session was invalid.", 400);
            if (session.state === "pending") {
                if (!session.upload_url) throw failure("The For You profile upload session was invalid.", 400);
                await put(blob, session, { onProgress, signal });
                if (poster && session.thumbnail_upload_url) {
                    await put(poster, { upload_url: session.thumbnail_upload_url, upload_method: "PUT", required_headers: session.thumbnail_required_headers }, { signal });
                }
            } else if (["cancelled", "failed"].includes(session.state)) {
                throw refusal(session);
            }
            onProgress?.(1);
            let state = await call(`${base}/${enc(session.id)}/finalize`, { method: "POST", timeoutMs: 60_000 });
            const tries = contentType.startsWith("video/") ? VIDEO_POLL_TRIES : POLL_TRIES;
            for (let attempt = 0; attempt < tries; attempt += 1) {
                if (["ready", "published"].includes(state?.state)) return String(session.id);
                if (["cancelled", "failed"].includes(state?.state)) throw refusal(state);
                if (!["queued", "processing"].includes(state?.state)) throw failure("The For You profile upload is unavailable.", 422);
                await sleep(POLL_MS, signal);
                state = await call(`${base}/${enc(session.id)}`);
            }
            throw failure("Your video is still processing.", 503, { code: "media_processing" });
        },

        /** POST posting-identities/{i}/posts; the post id is the client's, so a resend returns the same post. */
        createPost(identityId, body) {
            return call(`${identityPath(identityId)}/posts`, { method: "POST", body, timeoutMs: 30_000 });
        },
    };
}
