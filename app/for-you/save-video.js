// Save video on the Share sheet (six7 ios Services/Feed/ForYouVideoDownload.swift),
// loaded on the first tap. The iPhone draws the creator's badge on the video
// itself; a browser can't, so the server makes that copy
// (POST /users/{id}/posts/{id}/saved-video, polled until it answers `ready`)
// and this module fetches it and hands it over: to the system share sheet on a
// phone (Save Video lives there), else as a download.
//
// The file is one Blob the browser keeps on disk: nothing here reads or copies
// its bytes on the page's thread, so a long video can't freeze the feed.

import { readCards } from "./api.js";
import { accessUntil, replyNow } from "./reply-access.js";

export const SAVE_ERRORS = Object.freeze({
    unavailable: "This video is no longer available.",
    privatePost: "Only public videos can be downloaded by others.",
    transfer: "The video couldn't be downloaded. Please try again.",
    failed: "The video couldn't be saved. Please try again.",
    // The server's own words, already shown by Repost and Add friends; the iPhone never meets this limit.
    rateLimited: "Too many tries. Wait a moment and try again.",
});

const PREPARE_LIMIT_MS = 180_000;
const TRANSFER_LIMIT_MS = 300_000;
const MAX_MISSES = 3;
const FILE_URL_MS = 300_000;

const fail = (message) => Object.assign(new Error(message), { saveProblem: message });
const cancelled = () => new DOMException("Cancelled", "AbortError");

function wait(ms, signal) {
    return new Promise((resolve, reject) => {
        const stop = () => { clearTimeout(timer); reject(cancelled()); };
        const timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, ms);
        signal.addEventListener("abort", stop, { once: true });
    });
}

/** A refusal in the iPhone's words. */
function refusal(error) {
    if (error?.saveProblem) return error;
    const code = error?.detail?.code;
    if (code === "video_private") return fail(SAVE_ERRORS.privatePost);
    if (["video_unavailable", "post_unavailable", "post_private"].includes(code)) return fail(SAVE_ERRORS.unavailable);
    if (error?.status === 429) return fail(SAVE_ERRORS.rateLimited);
    return fail(SAVE_ERRORS.transfer);
}

/** Asks until the copy is ready. A dropped or failed ask is tried again, a refusal is not. */
async function readyCopy({ api, postId, signal }) {
    const deadline = Date.now() + PREPARE_LIMIT_MS;
    for (let misses = 0; ;) {
        let answer = null;
        try {
            answer = await api.savedVideo(postId, { signal });
            misses = 0;
        } catch (error) {
            const passing = !error?.staleAccount && (!error?.status || error.status === 408 || error.status >= 500);
            if (signal.aborted || !passing || ++misses >= MAX_MISSES) throw error;
        }
        if (signal.aborted) throw cancelled();
        if (answer?.state === "ready" && answer.url) return answer;
        if (answer?.state === "failed" || Date.now() >= deadline) throw fail(SAVE_ERRORS.transfer);
        await wait(Math.min(10_000, Math.max(500, Number(answer?.retry_after_ms) || 2000)), signal);
    }
}

async function transfer({ url, request_headers: headers }, signal) {
    const stop = new AbortController();
    const abort = () => stop.abort();
    signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, TRANSFER_LIMIT_MS);
    try {
        const response = await fetch(url, { headers: headers || {}, credentials: "omit", cache: "no-store", signal: stop.signal });
        if (!response.ok) throw fail(SAVE_ERRORS.transfer);
        const blob = await response.blob();
        if (!blob.size) throw fail(SAVE_ERRORS.transfer);
        return blob;
    } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
    }
}

/** The branded copy as a file, or throws the message to show. */
export async function fetchSavedVideo({ api, postId, signal }) {
    try {
        for (let attempt = 0; ; attempt++) {
            const copy = await readyCopy({ api, postId, signal });
            try {
                const blob = await transfer(copy, signal);
                const name = String(copy.filename || "").replace(/[\\/:]+/g, "") || "valid.mp4";
                return new File([blob], name, { type: "video/mp4" });
            } catch (error) {
                // The link is short-lived, and a locked phone drops the
                // transfer: ask for a new one once.
                if (signal.aborted || attempt) throw error;
            }
        }
    } catch (error) {
        if (signal.aborted) throw cancelled();
        throw refusal(error);
    }
}

/**
 * A video reply is asked about again once its file is here (ForYouVideoDownload):
 * what it answers can go private or be deleted during the download. Gives the
 * time until which the file may be handed over, or throws the message to show.
 */
export async function checkReplyAgain({ api, post, signal, allowed }) {
    try {
        const card = (await readCards(api, [post], signal)).get(post.id);
        const until = accessUntil(card);
        if (!card || card.owner?.user_id !== post.owner?.user_id || !(until > replyNow())
            || card.reply_to_comment?.comment_id !== post.reply_to_comment?.comment_id) throw fail(SAVE_ERRORS.unavailable);
        if (!allowed(card)) throw fail(SAVE_ERRORS.privatePost);
        return until;
    } catch (error) {
        if (signal.aborted) throw cancelled();
        throw refusal(error);
    }
}

const handheld = () => /iPhone|iPod|iPad|Android/i.test(navigator.userAgent || "")
    || (/Macintosh/.test(navigator.userAgent || "") && navigator.maxTouchPoints > 1);

/**
 * Hands the file over:
 * - "shared": the person finished the phone's share sheet;
 * - "closed": they closed it without choosing;
 * - "refused": the tap was too old for the browser to open the sheet, so the
 *   file waits for another (`fresh`: this tap is that one, or as good);
 * - "downloaded": given to the browser to download. It never says whether the
 *   person kept it, and on an iPhone it lands in Files, not Photos.
 */
export async function handOver(file, { fresh = false } = {}) {
    if (handheld() && navigator.canShare?.({ files: [file] })) {
        try {
            await navigator.share({ files: [file] });
            return "shared";
        } catch (error) {
            if (error?.name === "AbortError") return "closed";
            if (error?.name === "NotAllowedError" && !fresh) return "refused";
            // This browser won't share it at all: download it.
        }
    }
    try {
        const url = URL.createObjectURL(file);
        const link = Object.assign(document.createElement("a"), { href: url, download: file.name });
        document.body.append(link);
        link.click();
        link.remove();
        // The browser may still be asking where to put it.
        setTimeout(() => URL.revokeObjectURL(url), FILE_URL_MS);
        return "downloaded";
    } catch (_) {
        throw fail(SAVE_ERRORS.failed);
    }
}
