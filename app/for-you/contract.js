// The one place the web client follows the server's For You contract
// (Six7 Files/Reports/pwa-parity-2026-12-16/for-you-web-contract.md): the
// switch, which media file to play, the media key handed to the service
// worker, and what counts as "For You is off". Everything else in for-you/
// codes against these helpers, so a contract change lands here.

export const FLAG = "enable_web_for_you";
const LOCAL_FLAG_KEY = "valid:forYou.localFlag";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The page's web build (`web-vNN`), sent on every For You call. */
export function clientVersion(doc = globalThis.document) {
    const version = doc?.querySelector?.('meta[name="valid-app-version"]')?.content || "";
    return /^web-v\d{1,6}$/.test(version) ? version : null;
}

/**
 * What each call that answers with posts carries. X-Valid-Online-Replies
 * (ClientDiagnostics.swift) also asks for videos that answer a post or a
 * comment. It is a promise about how they are shown and saved, which
 * reply-access.js and share.js canSaveVideo keep.
 */
export function clientHeaders() {
    const version = clientVersion();
    return { "X-Valid-Online-Replies": "1", ...(version ? { "X-Client-Version": version } : {}) };
}

/**
 * Shown only when the signed-in /config says so: `enable_web_for_you` and
 * `for_you_enabled` (For You itself on for the account; contract §1). On a local development host
 * only, `?foryou=1` (or the saved local flag) turns it on before the server
 * flag exists; production never reads the local flag.
 */
export function forYouEnabled(config, { location: loc = globalThis.location, storage = globalThis.localStorage } = {}) {
    if (config?.[FLAG] === true && config?.for_you_enabled === true) return true;
    if (!loc || !LOCAL_HOSTS.has(loc.hostname)) return false;
    const query = new URLSearchParams(loc.search || "").get("foryou");
    if (query === "0") return false;
    if (query && query !== "0") return true;
    try { return storage?.getItem(LOCAL_FLAG_KEY) === "1"; } catch (_) { return false; }
}

/**
 * The account's For You is off now, whatever the route (§1): the web switch
 * (404 `for_you_web_off`, a tab left open after the flag went off) or a
 * linked parent. A plain 404 from a profile or post read is that profile or
 * post being gone, not this.
 */
export function isWebOff(error) {
    const code = error?.detail?.code || error?.detail?.detail?.code;
    return code === "for_you_web_off" || code === "for_you_parent_off"
        || (code === "post_unavailable" && error?.detail?.reason === "for_you_parent_off");
}

/** One post read by itself is gone, or no longer this viewer's to see (made private). */
export const isGone = (error) => error?.status === 404 && !isWebOff(error)
    && ["post_unavailable", "post_private"].includes(error.detail?.code || error.detail?.detail?.code);

/** A like or public repost named a profile that is no longer the selected one (409); nothing was written. */
export function profileChanged(error) {
    return error?.status === 409 && (error.detail?.code || error.detail?.detail?.code) === "for_you_profile_changed";
}

/** A For You page read answered "off" for this account: hide For You (§1). */
export function isOffAnswer(error) {
    if (!error) return false;
    const code = error.detail?.code || error.detail?.detail?.code;
    if (code === "for_you_web_off" || code === "for_you_parent_off") return true;
    if (code === "post_unavailable" && error.detail?.reason === "for_you_parent_off") return true;
    if (error.status === 404 && (!code || code === "for_you_web_off")) return true;
    return error.status === 403 && code === "for_you_parent_off";
}

/** The connection the viewer is on: as the browser says (Chrome/Android only), and as playback found it. */
export function connectionHint(nav = globalThis.navigator) {
    const connection = nav?.connection;
    return {
        saveData: connection?.saveData === true,
        cellular: connection?.type === "cellular" || ["slow-2g", "2g", "3g"].includes(connection?.effectiveType),
        slow: linkIsSlow(),
    };
}

const SLOW_LINK_MS = 10 * 60 * 1000;
let slowUntil = 0;

/** A clip ran dry (player.js). iPhones don't say what link they are on, so this is how we find out. */
export function markSlowLink(at = Date.now()) { slowUntil = at + SLOW_LINK_MS; }
export const linkIsSlow = (at = Date.now()) => at < slowUntil;

/**
 * The video file to play (§2): 480p on cellular, Save-Data or a link that just ran dry, else 720p;
 * `media.url` (already the web's H.264 file) when there are no variants.
 * Never anything else, so never the phone's original.
 * @returns {{ url: string, rendition: string } | null}
 */
export function pickVideo(media, hint = connectionHint()) {
    if (!media) return null;
    const variants = (media.variants || []).filter((variant) => variant?.url && /^(480p|720p)$/.test(variant.quality));
    const want = hint.saveData || hint.cellular || hint.slow ? "480p" : "720p";
    const chosen = variants.find((variant) => variant.quality === want) || variants[0];
    if (chosen) return { url: chosen.url, rendition: chosen.quality };
    if (!media.url) return null;
    return { url: media.url, rendition: "720p" };
}

// Firefox can send a cross-origin video or audio range directly to the edge
// in no-cors mode. Viewer-bound media needs the worker's keyed fetch.
// Pooled players must drop the attribute again for ordinary media.
export function setVideoSource(video, url, media) {
    if (hasHeaders(media?.request_headers)) {
        if (video.crossOrigin !== "anonymous") video.crossOrigin = "anonymous";
    } else if (video.hasAttribute("crossorigin")) video.removeAttribute("crossorigin");
    if (video.getAttribute("src") !== url) video.src = url;
}

/** The expiry (`e=` unix seconds) of a viewer-bound link, or null. */
export function linkExpiry(url) {
    try {
        const value = Number(new URL(url).searchParams.get("e"));
        return Number.isFinite(value) && value > 0 ? value * 1000 : null;
    } catch (_) { return null; }
}

export function needsMediaKey(post) {
    return Boolean((post?.media || []).some((item) => hasHeaders(item?.request_headers))
        || hasHeaders(post?.owner?.avatar_request_headers));
}

function hasHeaders(headers) {
    return Boolean(headers && typeof headers === "object" && Object.keys(headers).length);
}

// For You off the screen this long lets go of the clips kept for the way back.
const LEFT_MS = 60_000;

/**
 * Hands viewer-bound media keys to the service worker (§3), once per value.
 * Returns false when keyed media can't load (no worker controls the page).
 */
export function createMediaKeys({ serviceWorker = globalThis.navigator?.serviceWorker } = {}) {
    const sent = new Map(), known = new Map(), showing = new Set();
    let left = null;
    /** Settles once the worker has done it. */
    function told(controller, message) {
        const { port1, port2 } = new MessageChannel();
        return new Promise((resolve) => {
            const finish = () => {
                clearTimeout(timer);
                port1.close();
                resolve();
            };
            const timer = setTimeout(finish, 1500);
            port1.onmessage = finish;
            controller.postMessage(message, [port2]);
        });
    }
    async function forget(which) {
        // Only Chrome's worker keeps clips.
        const controller = globalThis.navigator?.userAgentData && serviceWorker?.controller;
        if (controller) await told(controller, { type: "VALID_FORGET_CLIPS", ...which });
    }
    function handHeaders(url, headers, recover = false) {
        if (!hasHeaders(headers) || !url) return true;
        let origin;
        try { origin = new URL(url).origin; } catch (_) { return true; }
        const controller = serviceWorker?.controller;
        if (!controller) return false;
        const value = JSON.stringify(headers);
        const prior = sent.get(origin);
        if (!recover && prior?.controller === controller && prior.value === value) return true;
        // A media fetch can overtake postMessage on a cold worker. Wait once
        // per key and controller, with a bound for older workers that never reply.
        sent.set(origin, { controller, value, ready: told(controller, { type: "VALID_MEDIA_KEY", origin, headers }) });
        return true;
    }
    return {
        /** False when the post's media can't be loaded in this browser. */
        hand(post, recover = false) {
            // An installed page can outlive the worker's stored key (eviction or
            // expiry). Re-hand fresh grants once on playback failure only.
            if (recover) sent.clear();
            let ok = true;
            for (const item of post?.media || []) ok = handHeaders(item?.url || item?.thumbnail_url, item?.request_headers) && ok;
            const owner = post?.owner;
            if (owner?.avatar_url) handHeaders(owner.avatar_url, owner.avatar_request_headers);
            return ok;
        },
        handHeaders,
        ready: () => Promise.all(Array.from(sent.values(), (entry) => entry.ready)),
        controlled: () => Boolean(serviceWorker?.controller),
        /** Clips loaded in any player, by post: when each was last known to be up (controller.js, recheck). */
        known,
        reset: () => { sent.clear(); known.clear(); },
        /** For You left the screen, in every player: a minute later the clips kept for the way back are let go. */
        onScreen(player, shown) {
            showing[shown ? "add" : "delete"](player);
            clearTimeout(left);
            if (!showing.size) left = setTimeout(() => forget({ unused: true }), LEFT_MS);
        },
        /** The worker keeps clips in memory for the way back (service-worker.js, keptClip): these are gone for good. With none, it only stays awake to keep the rest. */
        forgetClips: (urls = []) => forget({ urls: urls.filter(Boolean) }),
    };
}
