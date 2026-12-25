// What this browser keeps for a filter being made: the request (words and ids)
// in localStorage, its picture in a small database, both under the account's
// own key, both gone once the filter is on, stopped, or the account signs out.

const PREFIX = "valid:filters.making.", CONFIRMED = "valid:filters.confirmed.";
const DATABASE = "valid-filters", PICTURES = "pictures", WAIT_MS = 3_000;
const KEPT = ["requestId", "idea", "detail", "prompt", "hasPicture", "cutout", "look", "jobId", "startedAt", "status", "phase", "failure", "refusalKind", "refusalReason", "failureKind"];

const storage = (action) => { try { return action(localStorage); } catch (_) { return null; } };

/** Whether this account left a filter on its way: the one thing to check when a camera opens. */
export const hasMaking = (userId) => Boolean(storage((kept) => kept.getItem(PREFIX + userId)));

/** "Make your filter?" is asked once per account on this browser (CameraFilterCreateConsent). */
export const hasConfirmed = (userId) => storage((kept) => kept.getItem(CONFIRMED + userId)) === "1";
export const markConfirmed = (userId) => { storage((kept) => kept.setItem(CONFIRMED + userId, "1")); };

function openDatabase() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined") return void reject(new Error("No database"));
        const request = indexedDB.open(DATABASE, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(PICTURES);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error("Blocked"));
    });
}
/** One read or write. Never holds a start up: slower than WAIT_MS counts as nothing kept. */
async function pictures(mode, action) {
    const work = (async () => {
        const database = await openDatabase();
        try {
            return await new Promise((resolve, reject) => {
                const transaction = database.transaction(PICTURES, mode), request = action(transaction.objectStore(PICTURES));
                transaction.oncomplete = () => resolve(request.result ?? null);
                transaction.onabort = transaction.onerror = () => reject(transaction.error);
            });
        } finally { database.close(); }
    })();
    return Promise.race([work, new Promise((_, reject) => setTimeout(() => reject(new Error("Slow")), WAIT_MS))]);
}

/** Another account's leftovers (signed out while no camera had been open). */
function keepOnly(userId) {
    storage((kept) => { for (const key of Object.keys(kept)) if (key.startsWith(PREFIX) && key !== PREFIX + userId) kept.removeItem(key); });
    void pictures("readonly", (store) => store.getAllKeys()).then((keys) => {
        const others = (keys || []).filter((key) => key !== userId);
        if (others.length) return pictures("readwrite", (store) => { let last; for (const key of others) last = store.delete(key); return last; });
    }).catch(() => null);
}

export function filterStore(userId) {
    keepOnly(userId);
    const key = PREFIX + userId;
    return {
        read() {
            const job = storage((kept) => JSON.parse(kept.getItem(key) || "null"));
            return job && typeof job.requestId === "string" ? { ...job, filter: null, progress: null } : null;
        },
        write(job) { storage((kept) => kept.setItem(key, JSON.stringify(Object.fromEntries(KEPT.map((name) => [name, job[name] ?? null]))))); },
        clear() {
            storage((kept) => kept.removeItem(key));
            void pictures("readwrite", (store) => store.delete(userId)).catch(() => null);
        },
        async readPicture() {
            const kept = await pictures("readonly", (store) => store.get(userId));
            return kept?.bytes ? new Blob([kept.bytes], { type: kept.type }) : null;
        },
        async writePicture(picture) {
            const bytes = await picture.arrayBuffer();
            await pictures("readwrite", (store) => store.put({ bytes, type: picture.type }, userId));
        },
    };
}
