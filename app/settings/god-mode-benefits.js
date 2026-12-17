// Memify's line on the God Mode card (app.js godModeCardLines), loaded only
// when /config names this account.

// AIPhotoEditDataSource.refreshAvailability: Memify is offered only when
// /config names this account (`ai_photo_edits_enabled_for`, AppConfigValues
// .offersAIPhotoEdits) AND /ai-photo-edits/policy says yes. Unknown is
// hidden; an answer is reused for a minute; every answer is kept per account,
// so the next person on this browser never sees the last one's.
const REFRESH_AFTER_MS = 60_000;
let memify = { userId: null, available: false, checkedAt: 0, pending: null };

export function memifyOffered(userId) {
    return Boolean(userId) && memify.userId === userId && memify.available;
}

export function forgetMemifyAvailability() {
    memify = { userId: null, available: false, checkedAt: 0, pending: null };
}

// Resolves true when the answer changed what `memifyOffered(userId)` says.
export async function refreshMemifyAvailability(api, config, userId, now = Date.now()) {
    if (!userId) return false;
    const before = memifyOffered(userId);
    if (memify.userId !== userId) memify = { userId, available: false, checkedAt: 0, pending: null };
    if (!config || config.ai_photo_edits_enabled_for !== userId) {
        memify.available = false;
        memify.checkedAt = 0;
        return before !== memifyOffered(userId);
    }
    if (memify.pending) return memify.pending;
    if (memify.checkedAt && now - memify.checkedAt < REFRESH_AFTER_MS) return false;
    const entry = memify;
    entry.pending = (async () => {
        try {
            const policy = await api.request("/ai-photo-edits/policy");
            if (memify !== entry) return false;
            entry.available = policy?.available === true;
            entry.checkedAt = Date.now();
        } catch {
            // A failed check keeps nothing stale: hidden until a yes.
            if (memify === entry) entry.available = false;
        } finally {
            entry.pending = null;
        }
        return memify === entry && before !== memifyOffered(userId);
    })();
    return entry.pending;
}
