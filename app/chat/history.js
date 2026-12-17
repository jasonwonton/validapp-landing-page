// The server owns retention, saves and deadlines. Never infer deletion from reads.
export const HISTORY_MODES = [
    { value: 'save', title: 'Keep history', subtitle: 'Keep messages for everyone', icon: 'chat-pair' },
    { value: 'after24Hours', title: 'Clear after 24 hours', subtitle: '24 hours after everyone views', icon: 'clock' },
    { value: 'afterLeaving', title: 'Clear after leaving', subtitle: 'After everyone views and leaves', icon: 'leave' },
];
export function canSaveMessage(message) {
    return message.status === 'active' && message.delivery_state === 'sent' && !message.view_once
        && Number.isSafeInteger(message.room_sequence) && message.room_sequence > 0
        && ['text', 'photo', 'video', 'audio', 'sticker'].includes(message.kind);
}
export function historyVisible(message, now = Date.now()) {
    return message.kind === 'memento' || (!message.history_cleared_at && message.status !== 'history_cleared'
        && !(Date.parse(message.history_expires_at) <= now));
}

// What the server said about a batch of view receipts, when resending the
// same batch would only get the same answer (ChatHistoryReceiptPolicy on
// iPhone). Keyed on the status and the backend's own error code, never on
// wording; anything else (offline, a timeout, a 5xx, a proxy's bare 403) is
// null and the batch is kept for a retry.
//   'not_member'    403 chat_forbidden: this account is not (or no longer) an
//                   accepted member, or the room is gone or keeps no history.
//                   Its receipts can never be accepted: drop them.
//   'other_account' 403, the request named another account than the session's.
//                   The receipts stay; nothing is resent until the next trigger.
//   'rejected'      400 or 422: the request itself is wrong. Drop the batch.
//   'locked'        423 chat_memento_required: views are not taken until the
//                   viewer posts today's Memento (leaving receipts still are).
//                   The receipts stay and go out when the lock lifts.
export function historyReceiptAnswer(error) {
    const status = error?.status;
    if (status === 403 && error.detail?.code === 'chat_forbidden') return 'not_member';
    if (status === 403 && error.detail === 'Cannot access resources for another user.') return 'other_account';
    if (status === 400 || status === 422) return 'rejected';
    if (status === 423) return 'locked';
    return null;
}

function availableStorage() { try { return globalThis.localStorage; } catch (_) { return null; } }
export function createHistoryReceipts({ api, userId, onChange = () => {}, storage = availableStorage(),
    now = () => Date.now(), sessionId = crypto.randomUUID() }) {
    const prefix = `valid:chat-history-views:v1:${userId}:`;
    const key = prefix + sessionId;
    const rooms = new Map();
    // Rooms the server refused for good (until the next visit), rooms waiting
    // for today's Memento, and a hold after a wrong-account answer. None of
    // them is retried on the 30 s timer: the answer would be the same.
    const refused = new Set(), locked = new Set();
    let running = null, closed = false, held = false;
    // Separate keys prevent one tab from overwriting another's receipts. Open
    // rows survive crashes; reclaim only expired leases, never another live tab.
    function persist() {
        try {
            const data = [...rooms].map(([chat, room]) => ({ chat, open: [...room.open], ended: [...room.ended] }));
            if (data.some(r => r.open.length || r.ended.length)) storage.setItem(key, JSON.stringify({ at: now(), rooms: data }));
            else storage.removeItem(key);
        } catch (_) { /* In-memory receipts still work when storage is unavailable. */ }
    }
    function room(id) {
        if (!rooms.has(id)) rooms.set(id, { open: new Set(), ended: new Set(), sent: new Set() });
        return rooms.get(id);
    }
    function recover() {
        try {
            for (let i = storage.length - 1; i >= 0; i--) {
                const oldKey = storage.key(i);
                if (!oldKey?.startsWith(prefix) || oldKey === key) continue;
                const raw = storage.getItem(oldKey);
                if (!raw || raw.length > 2_000_000) continue;
                const old = JSON.parse(raw);
                if (!(old.at < now() - 120_000) || !Array.isArray(old.rooms)) continue;
                for (const row of old.rooms) {
                    if (typeof row.chat !== 'string' || !Array.isArray(row.open) || !Array.isArray(row.ended)) continue;
                    for (const n of [...row.open, ...row.ended]) if (Number.isSafeInteger(n) && n > 0) room(row.chat).ended.add(n);
                }
                // Keep source until the merged record has been durably written.
                persist();
                if (storage.getItem(key)) storage.removeItem(oldKey);
            }
        } catch (_) { /* Do not interrupt chat because of a damaged local queue. */ }
    }
    async function flush() {
        if (running) return running;
        if (api.user?.id !== userId) return;
        running = (async () => {
            for (const [chat, r] of rooms) {
                room: for (const ended of [false, true]) {
                    // A locked room takes no views yet; its leaving receipts still go.
                    if (!ended && locked.has(chat)) continue;
                    const numbers = [...(ended ? r.ended : r.open)].filter(n => ended || !r.sent.has(n));
                    for (let i = 0; i < numbers.length; i += 200) {
                        if (api.user?.id !== userId) return;
                        const batch = numbers.slice(i, i + 200);
                        try {
                            const result = await api.recordChatHistoryViews(userId, chat, batch, ended);
                            for (const n of batch) { if (ended) r.ended.delete(n); else r.sent.add(n); }
                            persist();
                            if (result.history_changed) onChange(chat);
                        } catch (error) {
                            const answer = historyReceiptAnswer(error);
                            if (answer === 'not_member') {
                                refused.add(chat);
                                r.open.clear(); r.ended.clear(); r.sent.clear();
                                persist();
                                break room;
                            }
                            if (answer === 'rejected') {
                                // Not asked again this visit (a row still on screen would re-queue it).
                                for (const n of batch) { if (ended) r.ended.delete(n); else r.sent.add(n); }
                                persist();
                                continue;
                            }
                            if (answer === 'locked') { locked.add(chat); continue room; }
                            if (answer === 'other_account') held = true;
                            return; // Retain exact receipts for reconnect/retry.
                        }
                    }
                }
                if (!r.open.size && !r.ended.size) rooms.delete(chat);
            }
        })().finally(() => { running = null; });
        return running;
    }
    function viewed(chat, sequences) {
        if (closed || !chat || api.user?.id !== userId || refused.has(chat)) return;
        const r = room(chat);
        const size = r.open.size;
        for (const n of sequences) if (Number.isSafeInteger(n) && n > 0 && !r.ended.has(n)) r.open.add(n);
        if (r.open.size === size) return;
        persist();
        held = false;
        void flush();
    }
    function leave(chat) {
        for (const [id, r] of rooms) if (!chat || id === chat) {
            for (const n of r.open) r.ended.add(n);
            r.open.clear(); r.sent.clear();
        }
        // The next visit asks again: membership and the day's lock can change.
        if (chat) { refused.delete(chat); locked.delete(chat); } else { refused.clear(); locked.clear(); }
        held = false;
        persist();
        return flush().then(flush); // Include exits queued during an open receipt.
    }
    // The viewer posted today's Memento (or the room no longer asks for one):
    // the views of what is on screen, kept while it was locked, go out now.
    function unlocked(chat) {
        if (!locked.delete(chat)) return;
        void flush();
    }
    // The timer and reconnects resend what failed in transit, never what the
    // server answered for good.
    function retry() {
        if (held) return;
        return flush();
    }
    recover();
    if (rooms.size) void flush();
    const timer = setInterval(() => { if (api.user?.id === userId) { recover(); persist(); void retry(); } }, 30_000);
    return { viewed, leave, flush, retry, unlocked, close: async () => { closed = true; clearInterval(timer); await leave(); } };
}
