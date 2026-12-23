// Like InviteSendQueue on iOS, only completed shares are recoverable. One
// key per event keeps two tabs from overwriting each other's new receipts.
// No link, invite token, recipient or contact data is stored: a number an
// invite went to is sent with its receipt and kept in memory only until then.
const MAX_AGE = 7 * 86400_000;
const MAX_EVENTS = 100;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function inviteReceipts({ api, owner, current, prefix, keys }) {
    let storage;
    try { storage = globalThis.localStorage; } catch { /* Memory only. */ }
    const pending = new Map();
    const fresh = new Set();
    let running, timer, closed = false, retryAt = 0;
    const live = () => !closed && current();
    function discard(key) {
        pending.delete(key);
        fresh.delete(key);
        try { storage?.removeItem(key); } catch { /* A replay uses the same event id. */ }
    }

    function trim() {
        const now = Date.now();
        for (const [key, item] of pending) {
            if (item.at > now || now - item.at > MAX_AGE) discard(key);
        }
        const oldest = [...pending].sort((a, b) => a[1].at - b[1].at);
        for (const [key] of oldest.slice(0, -MAX_EVENTS)) discard(key);
    }

    function reconcile() {
        for (const key of keys(owner)) {
            if (pending.has(key)) continue;
            let item;
            try { item = JSON.parse(storage.getItem(key)); } catch { /* Discard corrupt entries. */ }
            if (!uuid.test(key.slice(prefix.length)) || typeof item?.id !== "string" || !uuid.test(item.id) || !Number.isSafeInteger(item?.at)) {
                discard(key);
            } else {
                pending.set(key, { id:item.id, at:item.at, stored:true, attempts:0 });
            }
        }
        trim();
    }

    // Already queued receipts get one sequential pass. If a service is
    // down, stop the backlog there, but do not strand a new share behind it.
    async function drain() {
        const backlog = new Set(pending.keys());
        while (live() && (fresh.size || backlog.size)) {
            const key = (fresh.size ? fresh : backlog).values().next().value;
            fresh.delete(key);
            backlog.delete(key);
            const item = pending.get(key);
            if (!item) continue;
            if (Date.now() - item.at > MAX_AGE) { discard(key); continue; }
            if (item.stored) {
                try {
                    if (!storage.getItem(key)) { pending.delete(key); continue; }
                } catch { /* Still try the idempotent endpoint. */ }
            }
            try {
                await api.recordInviteSent(owner, item.id, { sendEventId:key.slice(prefix.length), recipients:item.recipients });
                discard(key);
            } catch (error) {
                const status = Number(error?.status);
                if (status >= 400 && status < 500 && ![401,408,429].includes(status)) {
                    discard(key);
                    continue;
                }
                if (!live()) return;
                backlog.clear();
                if (status === 429) {
                    retryAt = Date.now() + Math.max(1, Number(error.retryAfterSeconds) || 60) * 1000;
                    clearTimeout(timer);
                    if (item.attempts++ < 2) timer = setTimeout(flush, retryAt - Date.now());
                    return;
                }
                if (item.attempts < 2 && !timer) {
                    timer = setTimeout(flush, [2000,8000][item.attempts++]);
                }
            }
        }
    }
    function flush() {
        if (!live() || running || retryAt > Date.now()) return running;
        reconcile();
        if (!pending.size) return;
        clearTimeout(timer);
        timer = null;
        running = drain().finally(() => {
            running = null;
            if (fresh.size && live() && retryAt <= Date.now()) void flush();
        });
        return running;
    }
    return {
        flush,
        record(id, recipients = []) {
            if (!live() || !id) return;
            const key = prefix + crypto.randomUUID();
            const entry = { id, at:Date.now() };
            let stored = false;
            try {
                if (storage && typeof id === "string" && uuid.test(id)) {
                    storage.setItem(key, JSON.stringify(entry));
                    stored = true;
                }
            } catch { /* Quota or storage policy: retain the in-page retries. */ }
            pending.set(key, { ...entry, recipients, stored, attempts:0 });
            fresh.add(key);
            trim();
            return flush();
        },
        close() {
            closed = true;
            clearTimeout(timer);
            pending.clear();
            fresh.clear();
        },
    };
}
