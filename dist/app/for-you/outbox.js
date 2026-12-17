// The post-events queue (six7 ios Services/Feed/PostEventOutbox.swift, and
// for-you-web-contract.md §4): batches of up to 50, the first event waits
// 60 s for company, a newer `playback` replaces a queued one for the same
// token, actions (like, Not interested, profile open) go at once, and the
// queue survives a reload (24 h). As the tab hides, what is queued goes with
// fetch keepalive and stays stored until the server answers, so a closed tab
// resends it next time (the server takes a batch twice safely).

const BATCH = 50;
const CAPACITY = 500;
const WAIT_MS = 60_000;
const LIFETIME_MS = 24 * 3600_000;
const RETRY_MIN_MS = 60_000;
const RETRY_MAX_MS = 15 * 60_000;
export const IMMEDIATE_TYPES = new Set(["like", "not_interested", "profile_open"]);

export function createOutbox({
    send, storageKey = null, storage = globalThis.localStorage, now = () => Date.now(),
    setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id), random = Math.random,
} = {}) {
    let queue = load();
    let dropped = {};
    let timer = null;
    let timerAt = Infinity;
    let sending = null;
    let backoffMs = 0;
    let blockedUntil = 0;

    function load() {
        if (!storageKey) return [];
        try {
            const saved = JSON.parse(storage?.getItem(storageKey) || "[]");
            const cutoff = now() - LIFETIME_MS;
            return Array.isArray(saved) ? saved.filter((item) => item?.event && item.at > cutoff).slice(-CAPACITY) : [];
        } catch (_) { return []; }
    }

    // Storage writes are synchronous: coalesce them off the frame that
    // recorded the event (the sampler), and write at once on hide.
    let saveQueued = false;
    function save({ now: immediate = false } = {}) {
        if (!storageKey) return;
        if (!immediate) {
            if (saveQueued) return;
            saveQueued = true;
            const idle = globalThis.requestIdleCallback || ((fn) => setTimeout(fn, 0));
            idle(() => { saveQueued = false; save({ now: true }); }, { timeout: 1000 });
            return;
        }
        try {
            if (queue.length) storage?.setItem(storageKey, JSON.stringify(queue));
            else storage?.removeItem(storageKey);
        } catch (_) { /* Private mode: the queue lives in memory only. */ }
    }

    function schedule(delay) {
        const at = Math.max(now() + delay, blockedUntil);
        if (timer !== null && timerAt <= at) return;
        if (timer !== null) clearTimer(timer);
        timerAt = at;
        timer = setTimer(() => { timer = null; timerAt = Infinity; void flush(); }, Math.max(0, at - now()));
    }

    function record(event, { immediate = IMMEDIATE_TYPES.has(event?.type) } = {}) {
        if (!event?.post_id || !event.type || !event.impression_token) return;
        if (event.type === "playback") {
            const index = queue.findIndex((item) => !item.inFlight && item.event.type === "playback" && item.event.impression_token === event.impression_token);
            if (index >= 0) queue.splice(index, 1);
        }
        queue.push({ event, at: now() });
        while (queue.length > CAPACITY) { queue.shift(); dropped.trimmed = (dropped.trimmed || 0) + 1; }
        save();
        if (immediate || queue.length >= BATCH) schedule(0);
        else schedule(WAIT_MS);
    }

    function body(items) {
        const out = { events: items.map((item) => item.event) };
        if (Object.values(dropped).some(Boolean)) out.dropped = { ...dropped };
        return out;
    }

    function remove(items) {
        const gone = new Set(items);
        queue = queue.filter((item) => !gone.has(item));
        save();
    }

    async function sendBatch(items) {
        const payload = body(items);
        try {
            await send(payload);
            if (payload.dropped) dropped = {};
            remove(items);
            backoffMs = 0;
            return true;
        } catch (error) {
            const status = error?.status;
            if ([400, 413, 422].includes(status)) {
                if (items.length === 1) {
                    dropped.invalid = (dropped.invalid || 0) + 1;
                    remove(items);
                    return true;
                }
                const half = Math.ceil(items.length / 2);
                const first = await sendBatch(items.slice(0, half));
                const second = await sendBatch(items.slice(half));
                return first && second;
            }
            if (status === 403 || status === 404) {
                dropped.refused = (dropped.refused || 0) + items.length;
                remove(items);
                return true;
            }
            if ((status === 429 || status === 503) && error.retryAfterSeconds) {
                blockedUntil = now() + Math.min(3600, error.retryAfterSeconds) * 1000;
            } else {
                backoffMs = Math.min(RETRY_MAX_MS, backoffMs ? backoffMs * 2 : RETRY_MIN_MS);
                blockedUntil = now() + backoffMs * (0.8 + random() * 0.4);
            }
            return false;
        }
    }

    async function flush() {
        if (sending) return sending;
        if (now() < blockedUntil) { if (queue.length) schedule(0); return; }
        sending = (async () => {
            while (queue.length) {
                const items = queue.filter((item) => !item.inFlight).slice(0, BATCH);
                if (!items.length) break;
                items.forEach((item) => { item.inFlight = true; });
                const ok = await sendBatch(items);
                items.forEach((item) => { delete item.inFlight; });
                if (!ok) { schedule(0); break; }
            }
        })().finally(() => { sending = null; });
        return sending;
    }

    return {
        record,
        flush,
        /** Before a page request: give queued events up to `ms` to arrive (iOS: 300 ms). */
        settle(ms = 300) {
            if (!queue.length) return Promise.resolve();
            return Promise.race([flush(), new Promise((resolve) => setTimer(resolve, ms))]);
        },
        /** The tab is hiding: send everything with keepalive; stored until answered. */
        flushOnHide(sendKeepalive) {
            save({ now: true });
            for (let start = 0; start < queue.length; start += BATCH) {
                const items = queue.slice(start, start + BATCH);
                Promise.resolve(sendKeepalive(body(items))).then((response) => {
                    if (response && response.ok === false) return;
                    remove(items);
                }).catch(() => null);
            }
        },
        pending: () => queue.map((item) => item.event),
        clear() { queue = []; dropped = {}; save({ now: true }); if (timer !== null) clearTimer(timer); timer = null; timerAt = Infinity; },
    };
}
