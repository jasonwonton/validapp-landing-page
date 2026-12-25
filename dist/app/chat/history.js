// The server owns retention, saves and deadlines. Never infer deletion from reads.
export const HISTORY_MODES = [
    { value: 'save', title: 'Keep history', subtitle: 'Keep messages for everyone', icon: 'chat-pair-filled' },
    { value: 'after24Hours', title: 'Clear after 24 hours', subtitle: '24 hours after everyone views', icon: 'clock-filled' },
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

// The chat list hides a preview only the viewer's own copy knows was cleared
// (ChatHistoryRetention.hidesPreview on iPhone): the list's answer leaves the
// cleared messages out and never says so, and only a room's history answer
// names them. Per account and chat, on this device: when the newest cleared
// message was sent, and [deadline, sent at] of those due to clear.
export function createClearedHistory(storage = availableStorage()) {
    const key = userId => `valid:chat-history-cleared:v1:${userId}`;
    let raw = null, parsed = {};
    function read(userId) {
        try {
            const value = storage.getItem(key(userId));
            if (value !== raw) { parsed = JSON.parse(value) || {}; raw = value; }
        } catch (_) { raw = null; parsed = {}; }
        return parsed;
    }
    // When the newest message cleared by now was sent; 0 when none was.
    function clearedAt(userId, chatId, now = Date.now()) {
        const room = userId && read(userId)[String(chatId)];
        if (!room) return 0;
        return Math.max(room.at, ...room.due.filter(([deadline]) => deadline <= now).map(([, sentAt]) => sentAt));
    }
    return {
        clearedAt,
        /** A page of the room's history; `first` when it starts a new read. True when the ledger changed. */
        note(userId, chatId, items, { first = true, now = Date.now() } = {}) {
            if (!userId || !chatId) return false;
            const all = read(userId), old = all[String(chatId)];
            let at = clearedAt(userId, chatId, now);
            // Saving a message or keeping history cancels a deadline: each read lists them anew.
            const due = first || !old ? [] : [...old.due];
            for (const item of items) {
                const sentAt = Date.parse(item.created_at) || now, deadline = Date.parse(item.history_expires_at);
                if (item.cleared) at = Math.max(at, sentAt);
                else if (Number.isFinite(deadline)) due.push([deadline, sentAt]);
            }
            // Only the newest message matters at any deadline.
            let newest = at;
            const kept = due.sort((a, b) => a[0] - b[0] || b[1] - a[1]).filter(([, sentAt]) => sentAt > newest && (newest = sentAt));
            const room = at || kept.length ? { at, due: kept } : undefined;
            if (JSON.stringify(room) === JSON.stringify(old)) return false;
            const next = { ...all, [String(chatId)]: room };
            try { storage.setItem(key(userId), JSON.stringify(next)); } catch (_) { return false; }
            return true;
        },
        /** The row's latest message is cleared, or older than one that was. */
        hidesPreview(userId, chat, now = Date.now()) {
            const boundary = clearedAt(userId, chat.id, now);
            if (!boundary) return false;
            const sentAt = Date.parse(chat.last_regular_message_kind !== undefined ? chat.last_regular_message_at : chat.last_message_at);
            return !(sentAt > boundary);
        },
    };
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

// How long to wait after the nth failure in a row that may pass by itself
// (offline, a timeout, a 5xx, a 404 while chats are switched off): 30 s, then
// doubling to at most 5 minutes (ChatHistoryReceiptRetry on iPhone).
export function historyReceiptRetryDelay(failures) {
    return Math.min(300_000, 30_000 * 2 ** Math.min(Math.max(failures - 1, 0), 4));
}

function availableStorage() { try { return globalThis.localStorage; } catch (_) { return null; } }
export function createHistoryReceipts({ api, userId, onChange = () => {}, storage = availableStorage(),
    now = () => Date.now(), sessionId = crypto.randomUUID() }) {
    const prefix = `valid:chat-history-views:v1:${userId}:`;
    const key = prefix + sessionId;
    const rooms = new Map();
    // Rooms the server refused for good (until the room is opened again),
    // rooms waiting for today's Memento (with the day they were locked on),
    // and a hold after a wrong-account answer. None of them is retried on the
    // 30 s timer: the answer would be the same.
    const refused = new Set(), locked = new Map();
    let running = null, closed = false, held = false;
    // Failures that may pass by themselves back off: how many in a row, and
    // when the timer or a new view may try again.
    let failures = 0, retryAt = 0;
    const day = () => new Date(now()).toDateString();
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
                            failures = 0; retryAt = 0;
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
                            if (answer === 'locked') { locked.set(chat, day()); continue room; }
                            if (answer === 'other_account') held = true;
                            else { failures += 1; retryAt = now() + historyReceiptRetryDelay(failures); }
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
        // While backing off, new rows wait for the retry with the rest.
        if (now() >= retryAt) void flush();
    }
    function leave(chat) {
        for (const [id, r] of rooms) if (!chat || id === chat) {
            for (const n of r.open) r.ended.add(n);
            r.open.clear(); r.sent.clear();
        }
        // A refusal stays until the room is opened again (`entered`): an answer
        // still in flight may only land after this.
        held = false;
        persist();
        return flush().then(flush); // Include exits queued during an open receipt.
    }
    // The room is opened: membership and the day's lock may have changed since
    // the server last refused it, so it may be asked again.
    function entered(chat) {
        refused.delete(chat); locked.delete(chat);
    }
    // The account left the room (or was told it is no longer in it): nothing
    // queued for it can be accepted any more, and nothing new is recorded.
    function forget(chat) {
        refused.add(chat); locked.delete(chat);
        if (rooms.delete(chat)) persist();
    }
    // The viewer posted today's Memento (or the room no longer asks for one):
    // the views of what is on screen, kept while it was locked, go out now.
    function unlocked(chat) {
        if (!locked.delete(chat)) return;
        void flush();
    }
    // The timer and reconnects resend what failed in transit, never what the
    // server answered for good, and not before the back-off is over. A
    // reconnect (`immediately`) is a reason to try at once. A lock from an
    // earlier day is over: the new day asks again.
    function retry({ immediately = false } = {}) {
        for (const [chat, lockedOn] of locked) if (lockedOn !== day()) locked.delete(chat);
        if (held || (!immediately && now() < retryAt)) return;
        return flush();
    }
    recover();
    if (rooms.size) void flush();
    const timer = setInterval(() => { if (api.user?.id === userId) { recover(); persist(); void retry(); } }, 30_000);
    return { viewed, leave, flush, retry, unlocked, entered, forget, close: async () => { closed = true; clearInterval(timer); await leave(); } };
}
