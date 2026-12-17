// When a browser may play a video's HEVC master (shared by the Vault, chats
// and Stories). The server sends a browser a video's H.264 rendition with
// video_state "ready", says "processing" while one is made, and says
// "unavailable" (with the master's URL) when none is coming: a rendition
// retired after its attempts, or a clip that could not be queued
// (docs/web-media-contract.md). The iPhone always plays the master; a browser
// that decodes HEVC (Safari; Chrome and Edge on hardware with an HEVC
// decoder) can play it too, so "unavailable" is only final where it cannot.
//
//   const source = await playableSourceFor({ video_state: item.video_state, url: item.media_url });
//   // { status: "ready", url } | { status: "processing" } | { status: "unavailable" }
//
// A source chosen from the master can still fail to decode (a profile the
// hardware lacks): `onPlaybackFailure(video, () => …)` reports that once, so
// the caller can show its unavailable state then.

// Main profile, level 4.0 (iPhone 1080p capture), as hvc1 (Apple's tag) and hev1.
const HEVC_TYPES = ['video/mp4; codecs="hvc1.1.6.L120.90"', 'video/mp4; codecs="hev1.1.6.L120.90"'];

let probe = null;

/**
 * Whether this browser decodes HEVC in MP4: MediaCapabilities.decodingInfo
 * first (it knows about hardware decoders), then HTMLMediaElement.canPlayType.
 * Asked once per page.
 * @returns {Promise<boolean>}
 */
export function canDecodeHEVC({ nav = globalThis.navigator, createVideo = () => globalThis.document?.createElement("video") } = {}) {
    probe ||= detect(nav, createVideo);
    return probe;
}

async function detect(nav, createVideo) {
    try {
        if (typeof nav?.mediaCapabilities?.decodingInfo === "function") {
            for (const contentType of HEVC_TYPES) {
                const info = await nav.mediaCapabilities.decodingInfo({
                    type: "file",
                    video: { contentType, width: 1080, height: 1920, bitrate: 10_000_000, framerate: 30 },
                });
                if (info?.supported) return true;
            }
        }
    } catch (_) { /* Some browsers reject unknown codec strings: fall through. */ }
    try {
        const video = createVideo();
        return HEVC_TYPES.some((type) => ["probably", "maybe"].includes(video?.canPlayType?.(type)));
    } catch (_) {
        return false;
    }
}

/** Forgets the probe (tests). */
export function resetHEVCProbe() { probe = null; }

/**
 * What to play for one video.
 * @param {{ video_state?: string | null, url?: string | null }} item the server's
 *   video_state and the URL it sent (the rendition when ready, else the master).
 * @param {{ canDecode?: () => Promise<boolean> }} [options]
 * @returns {Promise<{ status: "ready", url: string, master: boolean } | { status: "processing" } | { status: "unavailable" }>}
 */
export async function playableSourceFor(item, { canDecode = canDecodeHEVC } = {}) {
    const state = item?.video_state || "ready";
    const url = item?.url || null;
    if (state === "processing") return { status: "processing" };
    if (state === "unavailable") {
        if (url && await canDecode()) return { status: "ready", url, master: true };
        return { status: "unavailable" };
    }
    return url ? { status: "ready", url, master: false } : { status: "unavailable" };
}

/**
 * Calls `onFailed` once if the video element cannot decode its source.
 * @returns {() => void} stops listening.
 */
export function onPlaybackFailure(video, onFailed) {
    let done = false;
    const fail = () => {
        if (done) return;
        done = true;
        stop();
        onFailed();
    };
    // MEDIA_ERR_SRC_NOT_SUPPORTED / MEDIA_ERR_DECODE; a network error is not a codec verdict.
    const onError = () => { if ([3, 4].includes(video.error?.code)) fail(); };
    const stop = () => video.removeEventListener("error", onError);
    video.addEventListener("error", onError);
    return () => { done = true; stop(); };
}
