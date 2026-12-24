// A video that answers another post or a comment may be seen only while the
// server still says so, because what it answers can be deleted, blocked or made
// private at any time. The server hands each one out for a minute
// (`reply_access_expires_at`, and `e=` on its links). By asking for these posts
// (api.js, X-Valid-Online-Replies) this app promises that once the minute ends
// nothing of the post plays or shows, from memory or from a page the browser
// kept, until the server has been asked again. The iPhone keeps the same promise
// (ForYouReplyAccessView, ForYouReplyTileRenewals, ForYouPost.canKeepOffline).
//
// How it is kept: at the end the links leave the post itself, wherever the app
// holds it, so no player and no grid can load it again. Every place that draws
// posts listens here, empties what it drew, and asks for the ones on screen.

import { serverClock } from "../server-clock.js";
import { linkExpiry } from "./contract.js";

// A computer that slept runs its timers late, so the clock is read this often.
const CHECK_MS = 1000;
// The most posts one refresh takes.
const BATCH = 10;
// SendRetryPolicy.pauses.
const PAUSES_MS = [2, 5, 15, 30, 60, 120].map((seconds) => seconds * 1000);
// What the server decides again each time.
const GRANT = ["media", "audience", "reply_to", "reply_to_comment", "requires_online_access", "reply_source_allows_export", "reply_access_expires_at"];

const held = new Set();
const ended = new WeakSet();
const listeners = new Set();
let timer = null;
let left = false;

/** The server's time (a device clock set wrong would end the minute early or late). */
export const replyNow = () => serverClock.now();

/** ForYouPost.canKeepOffline, the other way round. */
export const needsAccess = (post) => Boolean(post && (post.requires_online_access || post.reply_to || post.reply_to_comment));

/** When the post's minute ends (ForYouMediaExpiry), in ms: the earliest of its date and its links'. 0 when it names none. */
export function accessUntil(post) {
    const dates = post?.reply_access_expires_at == null ? [] : [Number(post.reply_access_expires_at) * 1000];
    for (const media of post?.media || []) {
        for (const item of [media, ...(media?.variants || [])]) {
            dates.push(...[item?.url, item?.thumbnail_url].map(linkExpiry).filter(Boolean));
        }
    }
    return dates.length && dates.every(Number.isFinite) ? Math.min(...dates) : 0;
}

/** Nothing of this post may show now. Its links are gone by the time this says so. */
export function isCovered(post) {
    if (!needsAccess(post)) return false;
    if (!ended.has(post) && !(accessUntil(post) > replyNow())) end(post);
    return ended.has(post);
}

function end(post) {
    ended.add(post);
    // Its shape stays, so a page or a tile keeps its place.
    post.media = (post.media || []).map(({ content_type, width, height }) => ({ content_type, width, height }));
}

/** Every place that keeps or draws posts passes them here once, as they arrive. */
export function holdReply(post) {
    if (!needsAccess(post)) return;
    held.add(post);
    sweep();
}

/** The server's new answer, onto the copy the lists hold. The caller calls `announce` once it has them all. */
export function renewReply(post, card) {
    for (const field of GRANT) {
        if (card[field] === undefined) delete post[field];
        else post[field] = card[field];
    }
    if (card.owner?.avatar_url) post.owner = { ...post.owner, avatar_url: card.owner.avatar_url };
    ended.delete(post);
    holdReply(post);
}

function sweep() {
    clearTimeout(timer);
    timer = null;
    const now = replyNow();
    // Out of sight counts as the end: a page the browser brings back can show
    // its last picture before any code runs.
    const away = left || globalThis.document?.hidden === true;
    let soonest = Infinity;
    let some = false;
    for (const post of held) {
        const until = accessUntil(post);
        if (!away && !ended.has(post) && until > now) { soonest = Math.min(soonest, until); continue; }
        held.delete(post);
        if (!ended.has(post)) end(post);
        some = true;
    }
    if (held.size) timer = setTimeout(sweep, Math.min(CHECK_MS, soonest - now));
    if (some) announce();
}

/** Tells every place that draws posts to look again. `fresh`: the page or the connection is back, so ask at once. */
export function announce(fresh = false) {
    for (const listener of [...listeners]) listener(fresh);
}

export function onReplyAccess(listener, { signal } = {}) {
    if (signal?.aborted) return;
    listeners.add(listener);
    signal?.addEventListener("abort", () => listeners.delete(listener), { once: true });
}

/**
 * Asks the server for the covered posts on screen until it answers.
 * `wanted()` names them now; `ask(posts)` reads up to ten and updates or
 * removes them. A failure, or an answer already over by this clock, waits
 * before the next try. The returned call is safe to make at any time; `true`
 * drops the wait.
 */
export function keepAsking({ wanted, ask, signal }) {
    let busy = false, misses = 0, pause = null;
    const stop = () => { clearTimeout(pause); pause = null; };
    signal.addEventListener("abort", stop, { once: true });
    return async function run(fresh = false) {
        if (fresh) { stop(); misses = 0; }
        if (busy || pause || signal.aborted) return;
        const asked = wanted().slice(0, BATCH);
        if (!asked.length) return;
        busy = true;
        try { await ask(asked); } catch { /* Offline or refused: they stay covered. */ }
        busy = false;
        if (signal.aborted) return;
        const still = wanted();
        if (!asked.some((post) => still.includes(post))) { misses = 0; return void run(); }
        pause = setTimeout(() => { pause = null; void run(); }, PAUSES_MS[Math.min(misses++, PAUSES_MS.length - 1)]);
    };
}

function look(fresh) {
    sweep();
    announce(fresh);
}
if (globalThis.document?.addEventListener) {
    document.addEventListener("visibilitychange", () => look(!document.hidden));
    addEventListener("pagehide", () => { left = true; look(false); });
    addEventListener("pageshow", () => { left = false; look(true); });
    addEventListener("online", () => look(true));
}
