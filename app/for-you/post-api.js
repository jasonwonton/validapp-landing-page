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

const enc = encodeURIComponent;
// The iPhone polls a photo 12 times (about 25 s); a video up to 2 minutes.
const POLL_TRIES = 12;
const VIDEO_POLL_TRIES = 60;
const POLL_MS = 2000;

const failure = (message, status, detail = null) => Object.assign(new Error(message), { status, detail });

export function createPostAPI({ getAPI, getUserId }) {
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
        /** The server converts browser videos for posts (the ingest, slice 3): not used yet. */
        ingestUsable() { return false; },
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
