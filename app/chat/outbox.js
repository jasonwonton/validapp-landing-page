import { forgetDrafts } from "./unsent.js";

const DATABASE_NAME = "six7-pwa";
const DATABASE_VERSION = 2;
const STORE_NAME = "chat-text-outbox";
const MEDIA_STORE_NAME = "chat-media-outbox";
const MAX_RECORDS_PER_USER = 50;
const MAX_RECORDS_GLOBAL = 200;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_AUTOMATIC_ATTEMPTS = 8;
export const MAX_MEDIA_AUTOMATIC_ATTEMPTS = 4;
// Saved media uploads this tab is delivering right now (chat room, Camera tab
// and Story queue alike), so no retry loop starts the same record twice.
export const deliveringMediaRecords = new Set();
// A Story and eleven chats from one Send To wait for a connection. A photo
// is about 1 MB with its preview, and a short video or a block of eight photos
// (one record) about 8 MB, so twelve stay near 100 MB. Longer videos (up to 50 MB) stop at the byte limit, since
// every sweep reads the saved files into memory; the newest three always stay.
const MAX_MEDIA_RECORDS_PER_USER = 12;
const MAX_MEDIA_RECORDS_GLOBAL = 20;
const MAX_MEDIA_BYTES_PER_USER = 120 * 1024 * 1024;
const MIN_MEDIA_RECORDS_PER_USER = 3;
const MAX_MEDIA_AGE_MS = 24 * 60 * 60 * 1000;
let latestCreatedAt = 0;
let latestMediaCreatedAt = 0;
let databasePromise = null;

function openDatabase() {
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    if (databasePromise) return databasePromise;
    const openingPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
        request.onupgradeneeded = () => {
            const database = request.result;
            if (!database.objectStoreNames.contains(STORE_NAME)) {
                const store = database.createObjectStore(STORE_NAME, { keyPath: "id" });
                store.createIndex("user_id", "user_id", { unique: false });
            }
            if (!database.objectStoreNames.contains(MEDIA_STORE_NAME)) {
                const mediaStore = database.createObjectStore(MEDIA_STORE_NAME, { keyPath: "id" });
                mediaStore.createIndex("user_id", "user_id", { unique: false });
            }
        };
        request.onblocked = () => {
            if (databasePromise === openingPromise) databasePromise = null;
            reject(new Error("The local outbox database is blocked by another app window."));
        };
        request.onsuccess = () => {
            const database = request.result;
            if (databasePromise !== openingPromise) {
                database.close();
                return;
            }
            database.onversionchange = () => {
                database.close();
                if (databasePromise === openingPromise) databasePromise = null;
            };
            database.onclose = () => {
                if (databasePromise === openingPromise) databasePromise = null;
            };
            resolve(database);
        };
        request.onerror = () => {
            if (databasePromise === openingPromise) databasePromise = null;
            reject(request.error);
        };
    });
    databasePromise = openingPromise;
    return databasePromise;
}

function requestResult(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function withStore(mode, callback) {
    return withNamedStore(STORE_NAME, mode, callback);
}

async function withNamedStore(storeName, mode, callback, options) {
    const database = await openDatabase();
    if (!database) return null;
    const transaction = database.transaction(storeName, mode, options);
    const completion = new Promise((resolve, reject) => {
        transaction.oncomplete = resolve;
        transaction.onabort = () => reject(transaction.error);
        transaction.onerror = () => reject(transaction.error);
    });
    // A failed request can also abort its transaction. Observe both promises
    // even when the first to settle is a rejection.
    const [result] = await Promise.all([callback(transaction.objectStore(storeName)), completion]);
    return result;
}

async function allMediaRecords() {
    return (await withNamedStore(MEDIA_STORE_NAME, "readonly", (store) => requestResult(store.getAll()))) || [];
}

async function serializeMediaValue(value) {
    if (!value) return null;
    if (typeof Blob !== "undefined" && value instanceof Blob) {
        return {
            bytes: await value.arrayBuffer(),
            type: String(value.type || "application/octet-stream"),
            name: typeof File !== "undefined" && value instanceof File ? String(value.name || "") : "",
            last_modified: typeof File !== "undefined" && value instanceof File ? Number(value.lastModified || 0) : 0,
        };
    }
    if (value instanceof ArrayBuffer) {
        return { bytes: value.slice(0), type: "application/octet-stream", name: "", last_modified: 0 };
    }
    if (ArrayBuffer.isView(value)) {
        return {
            bytes: value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength),
            type: "application/octet-stream",
            name: "",
            last_modified: 0,
        };
    }
    throw new TypeError("Media recovery requires a Blob, File, or byte buffer.");
}

function hydrateMediaRecord(record) {
    if (!record) return record;
    const {
        file: legacyFile,
        thumbnail: legacyThumbnail,
        secondary: legacySecondary,
        file_bytes: fileBytes,
        file_type: fileType,
        file_name: fileName,
        file_last_modified: fileLastModified,
        thumbnail_bytes: thumbnailBytes,
        thumbnail_type: thumbnailType,
        thumbnail_name: thumbnailName,
        thumbnail_last_modified: thumbnailLastModified,
        secondary_bytes: secondaryBytes,
        secondary_type: secondaryType,
        secondary_name: secondaryName,
        secondary_last_modified: secondaryLastModified,
        ...metadata
    } = record;
    const restore = (legacy, bytes, type, name, lastModified) => {
        if (legacy) return legacy;
        if (!(bytes instanceof ArrayBuffer) && !ArrayBuffer.isView(bytes)) return null;
        const parts = [bytes];
        if (name && typeof File !== "undefined") {
            return new File(parts, name, { type: type || "application/octet-stream", lastModified: Number(lastModified || 0) });
        }
        return new Blob(parts, { type: type || "application/octet-stream" });
    };
    return {
        ...metadata,
        file: restore(legacyFile, fileBytes, fileType, fileName, fileLastModified),
        thumbnail: restore(legacyThumbnail, thumbnailBytes, thumbnailType, thumbnailName, thumbnailLastModified),
        secondary: restore(legacySecondary, secondaryBytes, secondaryType, secondaryName, secondaryLastModified),
    };
}

const savedBytes = (record) => [record.file_bytes, record.thumbnail_bytes, record.secondary_bytes].reduce((total, bytes) => total + Number(bytes?.byteLength || 0), 0);

/** The saved uploads to let go of: expired ones, then the oldest over a limit. */
export function mediaToPrune(records, now = Date.now()) {
    const expired = records.filter((record) => now - Number(record.created_at || 0) > MAX_MEDIA_AGE_MS);
    const retained = records.filter((record) => !expired.includes(record));
    const overflow = [];
    const byUser = new Map();
    for (const record of retained) {
        const items = byUser.get(record.user_id) || [];
        items.push(record);
        byUser.set(record.user_id, items);
    }
    for (const items of byUser.values()) {
        items.sort((left, right) => Number(right.created_at) - Number(left.created_at));
        let bytes = 0;
        overflow.push(...items.filter((record, index) => {
            bytes += savedBytes(record);
            return index >= MAX_MEDIA_RECORDS_PER_USER || (index >= MIN_MEDIA_RECORDS_PER_USER && bytes > MAX_MEDIA_BYTES_PER_USER);
        }));
    }
    const globallyRetained = retained.filter((record) => !overflow.includes(record)).sort((left, right) => Number(right.created_at) - Number(left.created_at));
    overflow.push(...globallyRetained.slice(MAX_MEDIA_RECORDS_GLOBAL));
    return new Set([...expired, ...overflow].map((record) => record.id));
}

async function pruneMedia(now = Date.now()) {
    const ids = mediaToPrune(await allMediaRecords(), now);
    if (ids.size) await withNamedStore(MEDIA_STORE_NAME, "readwrite", (store) => Promise.all([...ids].map((id) => requestResult(store.delete(id)))));
}

function recordId(userId, clientRequestId) {
    return `${String(userId)}:${String(clientRequestId)}`;
}

async function allRecords() {
    return (await withStore("readonly", (store) => requestResult(store.getAll()))) || [];
}

async function prune(now = Date.now()) {
    const records = await allRecords();
    const expired = records.filter((record) => now - Number(record.created_at || 0) > MAX_AGE_MS);
    const retained = records.filter((record) => !expired.includes(record));
    const overflow = [];
    const byUser = new Map();
    for (const record of retained) {
        const items = byUser.get(record.user_id) || [];
        items.push(record);
        byUser.set(record.user_id, items);
    }
    for (const items of byUser.values()) {
        items.sort((left, right) => Number(right.created_at) - Number(left.created_at));
        overflow.push(...items.slice(MAX_RECORDS_PER_USER));
    }
    const globallyRetained = retained
        .filter((record) => !overflow.includes(record))
        .sort((left, right) => Number(right.created_at) - Number(left.created_at));
    overflow.push(...globallyRetained.slice(MAX_RECORDS_GLOBAL));
    const ids = new Set([...expired, ...overflow].map((record) => record.id));
    if (ids.size) await withStore("readwrite", (store) => Promise.all([...ids].map((id) => requestResult(store.delete(id)))));
}

function textRecord({ userId, chatId, clientRequestId, body, replyToMessageId, dailyEntryId, phoneNumberConfirmed }, previous, now) {
    const createdAt = Number(previous?.created_at || Math.max(now, latestCreatedAt + 1));
    latestCreatedAt = Math.max(latestCreatedAt, createdAt);
    return {
        id: recordId(userId, clientRequestId),
        user_id: String(userId),
        chat_id: String(chatId),
        client_request_id: String(clientRequestId),
        body,
        reply_to_message_id: replyToMessageId ? String(replyToMessageId) : null,
        daily_entry_id: dailyEntryId,
        phone_number_confirmed: typeof phoneNumberConfirmed === "boolean" ? phoneNumberConfirmed
            : typeof previous?.phone_number_confirmed === "boolean" ? previous.phone_number_confirmed : null,
        created_at: createdAt,
        attempts: Number(previous?.attempts || 0),
        next_attempt_at: Number(previous?.next_attempt_at || 0),
    };
}

// `phoneNumberConfirmed` (iOS PendingChatTextSend.phoneNumberConfirmed): false
// for a text typed in the room (the server may warn first, 409
// `phone_number_warning`), true once the person chose Send anyway, null for
// every other send (the server never asks). Kept so a retry asks the same.
export async function putChatTextOutbox({ userId, chatId, clientRequestId, body, replyToMessageId = null, dailyEntryId = null, phoneNumberConfirmed = null }) {
    const normalizedBody = String(body || "").trim().slice(0, 2000);
    const normalizedDailyEntryId = dailyEntryId ? String(dailyEntryId) : null;
    if (!userId || !chatId || !clientRequestId || (!normalizedBody && !normalizedDailyEntryId)) return null;
    const id = recordId(userId, clientRequestId);
    const previous = await withStore("readonly", (store) => requestResult(store.get(id))).catch(() => null);
    const now = Date.now();
    const record = textRecord({
        userId, chatId, clientRequestId, body: normalizedBody, replyToMessageId, dailyEntryId: normalizedDailyEntryId, phoneNumberConfirmed,
    }, previous, now);
    await withStore("readwrite", (store) => requestResult(store.put(record)));
    await prune(now);
    return record;
}

// New Chat has no room bubble to recover from. Only report success once
// IndexedDB commits. Count and reserve in one transaction across all tabs.
export async function queueSeparateText({ userId, chatId, clientRequestId, body, current }) {
    const text = typeof body === "string" && body.trim();
    if (!userId || !chatId || !clientRequestId || !text || text.length > 2000) return false;
    const allowed = () => {
        try { return current() === true; } catch { return false; }
    };
    if (!allowed()) return false;
    const owner = String(userId);
    const id = recordId(owner, clientRequestId);
    try {
        const saved = await withNamedStore(STORE_NAME, "readwrite", async store => {
            if (!allowed()) return false;
            const [prior, total, mine] = await Promise.all([
                requestResult(store.get(id)), requestResult(store.count()), requestResult(store.index("user_id").count(owner)),
            ]);
            if (!allowed()) return false;
            const now = Date.now();
            // Same request already queued: preserve its backoff. A different
            // payload or a text held for manual review must never be retried.
            if (prior) return prior.user_id === owner && prior.chat_id === String(chatId)
                && prior.client_request_id === String(clientRequestId) && prior.body === text
                && !prior.reply_to_message_id && !prior.daily_entry_id && prior.phone_number_confirmed == null
                && prior.attempts < MAX_AUTOMATIC_ATTEMPTS && now - prior.created_at <= MAX_AGE_MS;
            if (total >= MAX_RECORDS_GLOBAL || mine >= MAX_RECORDS_PER_USER) return false;

            // ChatCreationModel.textSend leaves phoneNumberConfirmed unset.
            const record = textRecord({ userId: owner, chatId, clientRequestId, body: text, dailyEntryId: null }, null, now);
            await requestResult(store.add(record));
            if (allowed()) return true;
            store.transaction.abort();
            return false;
        }, { durability: "strict" });
        return saved === true;
    } catch {
        return false;
    }
}

export async function listChatTextOutbox(userId) {
    if (!userId) return [];
    await prune();
    const records = await allRecords();
    return records
        .filter((record) => record.user_id === String(userId))
        .sort((left, right) => Number(left.created_at) - Number(right.created_at));
}

export async function removeChatTextOutbox(userId, clientRequestId) {
    if (!userId || !clientRequestId) return;
    await withStore("readwrite", (store) => requestResult(store.delete(recordId(userId, clientRequestId))));
}

export async function markChatTextOutboxAttempt(userId, clientRequestId, now = Date.now()) {
    const id = recordId(userId, clientRequestId);
    const record = await withStore("readonly", (store) => requestResult(store.get(id)));
    if (!record) return null;
    const attempts = Number(record.attempts || 0) + 1;
    const delay = Math.min(5 * 60_000, 1_000 * (2 ** Math.min(attempts, 8)));
    const updated = { ...record, attempts, next_attempt_at: now + delay };
    await withStore("readwrite", (store) => requestResult(store.put(updated)));
    return updated;
}

// A text the server asked about (phone-number warning) while its room was not
// open: kept for the person, but never retried automatically, so the question
// is asked when they retry it in the room.
export async function holdChatTextOutbox(userId, clientRequestId) {
    const id = recordId(userId, clientRequestId);
    const record = await withStore("readonly", (store) => requestResult(store.get(id)));
    if (!record) return null;
    const updated = { ...record, attempts: Math.max(MAX_AUTOMATIC_ATTEMPTS, Number(record.attempts || 0)) };
    await withStore("readwrite", (store) => requestResult(store.put(updated)));
    return updated;
}

export async function clearChatTextOutbox(userId) {
    if (!userId) return;
    const records = await allRecords();
    const ids = records.filter((record) => record.user_id === String(userId)).map((record) => record.id);
    if (ids.length) await withStore("readwrite", (store) => Promise.all(ids.map((id) => requestResult(store.delete(id)))));
}

export async function putChatMediaOutbox(record, { authorize } = {}) {
    if (!record?.id || !record?.user_id || !record?.file || !record?.kind) return null;
    const previous = await withNamedStore(MEDIA_STORE_NAME, "readonly", (store) => requestResult(store.get(record.id))).catch(() => null);
    const now = Date.now();
    const createdAt = Number(previous?.created_at || record.created_at || Math.max(now, latestMediaCreatedAt + 1));
    latestMediaCreatedAt = Math.max(latestMediaCreatedAt, createdAt);
    const { file, thumbnail, secondary, ...metadata } = record;
    const [serializedFile, serializedThumbnail, serializedSecondary] = await Promise.all([
        serializeMediaValue(file),
        serializeMediaValue(thumbnail),
        serializeMediaValue(secondary),
    ]);
    const saved = {
        ...metadata,
        id: String(record.id),
        user_id: String(record.user_id),
        file_bytes: serializedFile.bytes,
        file_type: serializedFile.type,
        file_name: serializedFile.name,
        file_last_modified: serializedFile.last_modified,
        thumbnail_bytes: serializedThumbnail?.bytes || null,
        thumbnail_type: serializedThumbnail?.type || null,
        thumbnail_name: serializedThumbnail?.name || null,
        thumbnail_last_modified: serializedThumbnail?.last_modified || 0,
        secondary_bytes: serializedSecondary?.bytes || null,
        secondary_type: serializedSecondary?.type || null,
        secondary_name: serializedSecondary?.name || null,
        secondary_last_modified: serializedSecondary?.last_modified || 0,
        created_at: createdAt,
        attempts: Number(record.attempts ?? previous?.attempts ?? 0),
        next_attempt_at: Number(record.next_attempt_at ?? previous?.next_attempt_at ?? 0),
    };
    // A paste still belongs to its room while storage is pending. Even
    // another tab recovering the outbox must ignore it until revalidated.
    if (authorize) {
        if (!authorize()) return null;
        await withNamedStore(MEDIA_STORE_NAME, "readwrite", (store) =>
            requestResult(store.put({ ...saved, kind: "pending_paste" })));
        // A housekeeping failure does not undo a successful storage commit.
        await pruneMedia().catch(() => null);
        return withNamedStore(MEDIA_STORE_NAME, "readwrite", async (store) => {
            if (!await requestResult(store.getKey(saved.id)) || !authorize()) return null;
            // Let the foreground send go first. A crashed tab still recovers.
            saved.next_attempt_at = Date.now() + 60_000;
            const queued = hydrateMediaRecord(saved);
            await requestResult(store.put(saved));
            if (authorize()) return queued;
            await requestResult(store.delete(saved.id));
            return null;
        });
    }
    const hydratedSaved = hydrateMediaRecord(saved);
    await withNamedStore(MEDIA_STORE_NAME, "readwrite", (store) => requestResult(store.put(saved)));
    await pruneMedia();
    return hydratedSaved;
}

export async function listChatMediaOutbox(userId) {
    if (!userId) return [];
    await pruneMedia();
    return (await allMediaRecords())
        .filter((record) => record.user_id === String(userId))
        .sort((left, right) => Number(left.created_at) - Number(right.created_at))
        .map(hydrateMediaRecord);
}

// One transaction, so a record removed meanwhile is never written back.
function updateMediaRecord(id, change) {
    return withNamedStore(MEDIA_STORE_NAME, "readwrite", async (store) => {
        const record = await requestResult(store.get(String(id)));
        if (!record) return null;
        const updated = change(record);
        await requestResult(store.put(updated));
        return updated;
    });
}

export async function markChatMediaOutboxAttempt(id, now = Date.now()) {
    const updated = await updateMediaRecord(id, (record) => {
        const attempts = Number(record.attempts || 0) + 1;
        return { ...record, attempts, next_attempt_at: now + Math.min(5 * 60_000, 2_000 * (2 ** Math.min(attempts, 7))) };
    });
    if (!updated) return null;
    requestMediaOutboxSync();
    return hydrateMediaRecord(updated);
}

// Records how far a saved upload got (asset ids, parts already PUT, segments
// sent) so a retry resumes instead of uploading everything again.
export async function patchChatMediaOutbox(id, patch) {
    if (!id || !patch) return null;
    const { file, thumbnail, secondary, id: _id, user_id: _user, ...metadata } = patch;
    return updateMediaRecord(id, (record) => ({ ...record, ...metadata }));
}

// Background Sync (Android Chrome): the service worker asks open pages to
// drain this outbox when connectivity returns.
export function requestMediaOutboxSync() {
    navigator.serviceWorker?.ready?.then((registration) => registration.sync?.register("valid-media-outbox")).catch(() => {});
}

export async function removeChatMediaOutbox(id) {
    if (!id) return;
    await withNamedStore(MEDIA_STORE_NAME, "readwrite", (store) => requestResult(store.delete(String(id))));
}

export async function clearChatMediaOutbox(userId) {
    if (!userId) return;
    const records = await allMediaRecords();
    const ids = records.filter((record) => record.user_id === String(userId)).map((record) => record.id);
    if (ids.length) await withNamedStore(MEDIA_STORE_NAME, "readwrite", (store) => Promise.all(ids.map((id) => requestResult(store.delete(id)))));
}

export async function clearChatOutboxes(userId) {
    forgetDrafts();
    await clearChatTextOutbox(userId);
    await clearChatMediaOutbox(userId);
}

export function chatTextSendIsRetryable(error) {
    const status = Number(error?.status || 0);
    return !status || status === 408 || status === 425 || status === 429 || status >= 500;
}

// The same text gets the same answer, so there is nothing to retry. Signing in
// again (401), a friendship that comes back (409) or today's Memento (423) can
// still let it through.
export function chatTextSendIsRefused(error) {
    return !chatTextSendIsRetryable(error) && ![401, 409, 423].includes(Number(error.status));
}
