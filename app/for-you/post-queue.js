// Posts to For You that survive a reload, as the iPhone's queue keeps them
// (six7 ios Services/Feed/ForYouPostQueue.swift, ForYouPostQueue+Job.swift,
// ForYouPostPublisher.swift) and the pill over every tab that shows them
// (Views/Feed/ForYou/ForYouPostStatusBanner.swift). Your own profile's grid
// shows them too (waiting-tiles.js), until the server's list has them.
//
// A job is written to this browser's storage (IndexedDB, keyed by the
// account) before anything is uploaded, and removed once the post is made.
// Each photo's upload has its own client_request_id and its asset id is
// written as it arrives, so a retry or a reload resumes where it stopped and
// never sends finished bytes again. The job's id is the post_id, which the
// server dedupes on, so a create sent again returns the same post.
//
// A lost network, a timeout, 408, 429 and 5xx are retried with growing
// pauses ("Posting…" stays up); then "Couldn't post", tried again when the
// app is next shown or back online, or with Retry. Another refusal waits for
// Retry or Discard. The daily limit (429 posts_rate_limited) holds the post
// until its reset or Retry. A refusal the server will never take back drops
// the post with the iPhone's note. Posts of an account run one at a time;
// sign-out discards them, on disk too. A browser can't upload once the tab
// is closed: the post resumes the next time Valid is open.

import { POST_COPY, bannerDetail, bannerTitle, closeLabel, errorCode, isDailyLimit, isTerminal, isWorthRetrying, offersRetry, postedNote, terminalNote } from "./post-model.js";
import { actionSheet } from "./post-sheets.js";
import { POST_ICONS as ICONS } from "./post-icons.js";
import { esc } from "./view.js";

const DB_NAME = "valid-for-you-posts";
const STORE = "jobs";
const DRAFTS = "drafts";
const PAUSES_MS = [2000, 5000, 10_000, 20_000, 40_000];
const POSTED_VISIBLE_MS = 4000;
// A post that went out and still isn't listed after both is given up on
// (ForYouPostQueue+Tiles.swift): it was taken down before any list had it.
const UNLISTED_READS = 5;
const UNLISTED_MS = 60_000;

// ---- storage -------------------------------------------------------------------
let dbPromise = null;
// Closed from sign-out until the next account starts the queue: nothing can
// reopen the database (and write a post back) after sign-out deleted it.
let closed = true;
function db() {
    if (closed) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
        try {
            // v2 adds Drafts (post-drafts.js), kept beside the queue so sign-out deletes both.
            const request = indexedDB.open(DB_NAME, 2);
            request.onupgradeneeded = () => {
                const database = request.result;
                if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE, { keyPath: "id" });
                if (!database.objectStoreNames.contains(DRAFTS)) {
                    database.createObjectStore(DRAFTS, { keyPath: "id" }).createIndex("byOwner", ["userId", "updatedAt"]);
                }
            };
            request.onsuccess = () => {
                // Sign-out deletes the database (app.js): let it go at once.
                request.result.onversionchange = () => { closed = true; request.result.close(); dbPromise = null; };
                resolve(request.result);
            };
            request.onerror = () => resolve(null);
            request.onblocked = () => resolve(null);
        } catch (_) { resolve(null); }
    });
    return dbPromise;
}

async function store(mode, run, name = STORE) {
    const database = await db();
    if (!database) return null;
    return new Promise((resolve, reject) => {
        let transaction;
        try {
            transaction = database.transaction(name, mode);
            const result = run(transaction.objectStore(Array.isArray(name) ? name[0] : name), transaction);
            transaction.oncomplete = () => resolve(result?.result ?? null);
            transaction.onerror = event => reject(event.target.error || transaction.error);
            transaction.onabort = () => reject(transaction.error || new Error("aborted"));
        } catch (error) {
            // A synchronous exception on the second write must not commit the first.
            transaction?.abort();
            reject(error);
        }
    });
}

// In some WebKit sessions IndexedDB accepts ArrayBuffers but rejects
// Blob/File backing storage. Retry only that failure, never quota, denial
// or a failed draft deletion. Bound the extra working set on small phones.
const blobStorageError = error => error?.name === "UnknownError" && /preparing Blob\/File data/i.test(error.message);
async function portableRecord(record) {
    let budget = 32 * 1024 * 1024;
    const converted = new Map();
    async function bytes(blob) {
        if (!(blob instanceof Blob)) return blob;
        if (!converted.has(blob)) {
            budget -= blob.size;
            if (budget < 0) throw new Error("Media too large for in-memory conversion");
            converted.set(blob, { bytes: await blob.arrayBuffer(), type: blob.type });
        }
        return converted.get(blob);
    }
    const result = { ...record };
    if (record.media) {
        result.media = [];
        for (const item of record.media) result.media.push({ ...item, blob: await bytes(item.blob), poster: await bytes(item.poster) });
    } else {
        result.cover = await bytes(record.cover);
        result.photos = [];
        for (const photo of record.photos || []) result.photos.push({ ...photo, data: await bytes(photo.data) });
        if (record.video) result.video = { ...record.video, file: await bytes(record.video.file), poster: await bytes(record.video.poster) };
        if (record.sound) result.sound = { ...record.sound, file: await bytes(record.sound.file) };
        if (record.project) {
            const sources = [];
            for (const source of record.project.sources) sources.push({ ...source, blob: await bytes(source.blob) });
            const { sound } = record.project;
            result.project = { ...record.project, sources, sound: sound && { ...sound, file: await bytes(sound.file) } };
        }
    }
    return result;
}

const asBlob = value => value?.bytes instanceof ArrayBuffer ? new Blob([value.bytes], { type: value.type }) : value;

// Moving a draft into the outbox must either commit both writes or keep the draft.
const saveJob = (job, draftId = null) => store("readwrite", (jobs, transaction) => {
    const saved = jobs.put(serializable(job));
    if (draftId) transaction.objectStore(DRAFTS).delete(draftId);
    return saved;
}, draftId ? [STORE, DRAFTS] : STORE);
const removeJob = (id) => store("readwrite", (jobs) => jobs.delete(id)).catch(() => null);
const loadJobs = () => store("readonly", (jobs) => jobs.getAll()).catch(() => []);
const clearJobs = () => Promise.all([
    store("readwrite", (jobs) => jobs.clear()).catch(() => null),
    store("readwrite", (drafts) => drafts.clear(), DRAFTS).catch(() => null),
]);

/**
 * Drafts (ForYouDrafts): the signed-in account's own, on this browser only.
 * A write that can't be kept rejects (the iPhone says so); with no browser
 * storage at all, nothing is kept.
 */
export const drafts = {
    async list(userId) {
        if (!userId || host?.getUserId() !== userId) return [];
        // Read only this account. Keep the media blobs in IndexedDB until the draft opens.
        const result = [];
        await store("readonly", (items) => {
            const range = IDBKeyRange.bound([userId, 0], [userId, Number.MAX_SAFE_INTEGER]);
            const read = items.index("byOwner").openCursor(range, "prev");
            read.onsuccess = () => {
                const cursor = read.result;
                if (!cursor) return;
                const { id, kind, updatedAt, photos, video, project, cover } = cursor.value;
                result.push({ id, kind, updatedAt, photoCount: photos?.length, durationMs: video?.durationMs ?? (project ? project.seconds * 1000 : undefined), cover: asBlob(cover) });
                cursor.continue();
            };
        }, DRAFTS);
        return host?.getUserId() === userId ? result : [];
    },
    async get(userId, id) {
        const draft = await store("readonly", (items) => items.get(id), DRAFTS).catch(() => null);
        if (!draft || draft.userId !== userId || host?.getUserId() !== userId) return null;
        for (const photo of draft.photos || []) photo.data = asBlob(photo.data);
        if (draft.video) {
            draft.video.file = asBlob(draft.video.file);
            draft.video.poster = asBlob(draft.video.poster);
        }
        draft.cover = asBlob(draft.cover);
        for (const sound of [draft.sound, draft.project?.sound]) if (sound) sound.file = asBlob(sound.file);
        for (const source of draft.project?.sources || []) source.blob = asBlob(source.blob);
        return draft;
    },
    async save(draft) {
        if (!host || host.getUserId() !== draft.userId) throw new Error("account changed");
        if (!(await db())) throw new Error("no storage");
        const put = value => store("readwrite", items => items.put(value), DRAFTS);
        const mark = generation;
        const saved = await put(draft).catch(async error => {
            if (!blobStorageError(error)) throw error;
            const record = await portableRecord(draft);
            if (mark !== generation || host?.getUserId() !== draft.userId) throw new Error("account changed");
            return put(record);
        });
        if (!saved) throw new Error("draft not stored");
    },
    async remove(ids) {
        if (!(await db())) throw new Error("no storage");
        await store("readwrite", (items) => { for (const id of ids) items.delete(id); }, DRAFTS);
    },
};

function serializable(job) {
    const { running, controller, ...kept } = job;
    return kept;
}

// ---- the queue ---------------------------------------------------------------------
let host = null;
let jobs = [];
let posted = null;
let postedTimer = 0;
let generation = 0;
let banner = null;
let turn = null;
let limitTimer = 0;
/** Posts the server took whose own list hasn't been read with them in it yet. */
let sent = [];
/** When Post was tapped for each that went out from here: where the next one goes in the grid. */
const tappedAt = new Map();
const watchers = new Set();
/** The waiting tiles on screen now, by grid. */
const shownTiles = new Map();

const mine = () => jobs.filter((job) => job.userId === host?.getUserId());

/**
 * Starts the queue for the signed-in account (For You's start): the pill,
 * and the account's kept posts resumed.
 */
export async function connectPostQueue(next) {
    host = next;
    closed = false;
    mountBanner();
    const owner = host.getUserId();
    const saved = (await loadJobs()) || [];
    if (host?.getUserId() !== owner) return;
    for (const job of saved) {
        // Another account's post on this browser is never shown, sent or kept.
        if (job.userId !== owner) { void removeJob(job.id); continue; }
        if (jobs.some((known) => known.id === job.id)) continue;
        jobs.push({ ...job, state: job.state === "posting" ? "waiting" : job.state });
    }
    render();
    resume();
}

/** Sign-out: running posts stop and every kept post is discarded, on disk too. */
export async function resetPostQueue() {
    generation += 1;
    for (const job of jobs) job.controller?.abort();
    jobs = [];
    sent = [];
    tappedAt.clear();
    posted = null;
    turn = null;
    clearTimeout(postedTimer);
    clearTimeout(limitTimer);
    banner?.remove();
    banner = null;
    host = null;
    render();
    // Cleared (it opens the database unless sign-out already closed it), then closed for good.
    await clearJobs();
    closed = true;
    dbPromise?.then((database) => database?.close()).catch(() => null);
    dbPromise = null;
}

/**
 * A post to send: `media` is [{ blob, contentType, requestId }] in order;
 * `body` the create's fields apart from post_id, kind and media_asset_ids.
 * Written before anything is sent; false when it couldn't be kept (the
 * post isn't started). With no browser storage at all it is kept in memory.
 */
export async function enqueuePost({ userId, identityId, kind, media, body, pickedAudience, setting = null, draftId = null }) {
    const current = generation;
    if (!host || userId !== host.getUserId()) return false;
    const job = {
        id: crypto.randomUUID(), userId, identityId, kind,
        media: media.map((item) => ({ ...item, assetId: null })),
        body, pickedAudience, setting, state: "waiting", createdAt: Date.now(), lastAttemptAt: null, resetsAt: null, tapOnly: false,
    };
    // Kept on this device before anything is sent; if it can't be (storage
    // full), the post isn't started (ForYouPostQueue+Job.swift:118-121).
    try {
        const saved = await saveJob(job, draftId).catch(async error => {
            if (!blobStorageError(error)) throw error;
            const portable = await portableRecord(job);
            if (current !== generation || userId !== host?.getUserId()) throw new Error("account changed");
            // All later checkpoints keep this representation synchronously,
            // so a late conversion cannot recreate a discarded job.
            job.media = portable.media;
            return saveJob(job, draftId);
        });
        if (draftId && !saved) return false;
    } catch (_) { return false; }
    if (current !== generation || userId !== host?.getUserId()) return false;
    jobs.push(job);
    posted = null;
    render();
    resume();
    return true;
}

const stuck = (job) => job.state === "failed" || job.state === "limit";

/** Retry on the pill: failed and held posts go again. `only`: that one, from its own tile. */
export function retryFailed(only = null) {
    for (const job of mine()) if (stuck(job) && (!only || job.id === only)) Object.assign(job, { state: "waiting", tapOnly: false });
    render();
    resume({ tapped: true });
}

/** For the sign-out sheet (settings/sign-out-sheet.js): the account's posts not made yet. */
export const unsentPosts = () => mine().map((job) => ({ sending: Boolean(turn) && ["posting", "waiting"].includes(job.state) }));

export function discardFailed(only = null) {
    for (const job of mine().filter((item) => stuck(item) && (!only || item.id === only))) {
        jobs = jobs.filter((item) => item !== job);
        void removeJob(job.id);
    }
    render();
}

/** Posts that wait their turn go, one at a time. */
function resume({ tapped = false } = {}) {
    if (!host || turn) return;
    const owner = host.getUserId();
    const runnable = () => jobs.filter((job) => job.userId === owner && job.state === "waiting"
        || (!tapped && job.userId === owner && job.state === "failed" && !job.tapOnly));
    if (!runnable().length) return;
    for (const job of runnable()) job.state = "waiting";
    const mark = generation;
    turn = (async () => {
        let next;
        while (mark === generation && (next = jobs.filter((job) => job.userId === owner && job.state === "waiting")
            .sort((a, b) => (a.lastAttemptAt ?? 0) - (b.lastAttemptAt ?? 0) || a.createdAt - b.createdAt)[0])) {
            const stop = await run(next, mark);
            if (stop) break;
        }
    })().finally(() => { if (mark === generation) turn = null; render(); });
    render();
}

const pause = (ms, signal) => new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, host?.fastPauses ? 30 : ms);
    signal.addEventListener("abort", () => { clearTimeout(timer); reject(Object.assign(new Error("cancelled"), { cancelled: true })); }, { once: true });
});

/** One post. True when the rest of the turn should wait (the daily limit, offline). */
async function run(job, mark) {
    job.state = "posting";
    job.controller = new AbortController();
    render();
    try {
        let post = null;
        for (let attempt = 0; ; attempt += 1) {
            try {
                post = await attemptJob(job, mark);
                break;
            } catch (error) {
                if (mark !== generation || error?.cancelled) throw error;
                if (isDailyLimit(error) || !isWorthRetrying(error) || attempt >= PAUSES_MS.length) throw error;
                await pause(PAUSES_MS[attempt], job.controller.signal);
            }
        }
        if (mark !== generation) return true;
        jobs = jobs.filter((item) => item !== job);
        void removeJob(job.id);
        tappedAt.set(job.id, job.createdAt);
        sent.push({ id: job.id, userId: job.userId, identityId: job.identityId, createdAt: job.createdAt, stack: isStack(job), cover: coverOf(job), sentAt: Date.now(), reads: 0 });
        if (job.userId === host?.getUserId()) window.ValidPreferences?.haptic?.("success");
        const note = job.droppedSound ? SOUND_DROPPED : postedNote(job.pickedAudience, post?.audience, job.setting);
        // Its own tile, on screen, says as much by turning into the post.
        if (note !== POST_COPY.postedToForYou || !tileShown(job.id)) showPosted(note, false);
        return false;
    } catch (error) {
        if (mark !== generation) return true;
        job.lastAttemptAt = Date.now();
        if (isDailyLimit(error)) {
            const after = Number(error?.retryAfterSeconds ?? error?.retryAfter);
            const told = Number.isFinite(after) && after > 0 ? Date.now() + after * 1000 : Date.parse(error?.detail?.resets_at || "") || nextUTCMidnight();
            Object.assign(job, { state: "limit", resetsAt: Math.max(told, Date.now() + 60_000) });
            scheduleLimitWake(job.resetsAt);
            void saveJob(job).catch(() => null);
            return true;
        }
        if (isTerminal(error) || error?.note) {
            jobs = jobs.filter((item) => item !== job);
            void removeJob(job.id);
            const note = error?.note || terminalNote(error);
            if (note) showPosted(note, true);
            return false;
        }
        Object.assign(job, { state: "failed", tapOnly: !isWorthRetrying(error) || error?.unconfirmed === true });
        void saveJob(job).catch(() => null);
        return !error?.status && navigator.onLine === false;
    } finally {
        job.controller = null;
        render();
    }
}

/** The post goes only as the account and the For You profile that made it. */
async function checkOwner(job, mark, { identity = false } = {}) {
    const stop = () => Object.assign(new Error("cancelled"), { cancelled: true });
    if (mark !== generation || !host || host.getUserId() !== job.userId) throw stop();
    if (!identity) return;
    const mine = await host.postAPI.identities();
    if (mark !== generation || host.getUserId() !== job.userId) throw stop();
    if (!mine.some((item) => String(item?.id) === String(job.identityId))) {
        throw Object.assign(new Error("That For You profile was deleted, so this post wasn't posted."), { status: 404, detail: { code: "identity_unavailable" } });
    }
}

// ForYouPostPublisher.soundDroppedNote / videoSoundUnavailableLine.
const SOUND_DROPPED = "Posted without its sound. That sound isn't available to use.";
const SOUND_GONE = "That sound isn't available anymore. Pick another sound to post this video.";

/**
 * A video whose sound was refused goes to Drafts without its audio (the sound
 * is mixed into it), to be given another; its burned-in texts stay with it.
 */
async function keepWithoutSound(job, mark) {
    const [item] = job.media;
    const blob = asBlob(item.blob);
    const source = crypto.randomUUID();
    const seconds = (item.durationMs || 0) / 1000;
    const { body } = job;
    if (mark !== generation) throw Object.assign(new Error("cancelled"), { cancelled: true });
    await drafts.save({
        id: crypto.randomUUID(), userId: job.userId, updatedAt: Date.now(), kind: "video", photos: [], video: null, cover: asBlob(item.poster) || null,
        reply: body.reply_to_comment_id || body.reply_to_post_id ? { kind: "reply", target: body.reply_to_comment_id ? "comment" : "post", comment_id: body.reply_to_comment_id, post_id: body.reply_to_post_id } : null,
        caption: body.caption || "", audience: body.audience || null, identityId: job.identityId, commentsByProfile: body.comments_from ? { [job.identityId]: body.comments_from } : {},
        project: {
            length: seconds > 60 ? 180 : 60, keepsSilent: false, texts: [], burned: body.text_overlays || [], seconds, sound: null, needsSound: true,
            clips: [{ id: crypto.randomUUID(), source, from: 0, to: seconds, trimStart: 0, trimEnd: seconds, speed: 1, muted: true, library: false }],
            sources: [{ id: source, blob, name: blob.type.includes("mp4") ? "video.mp4" : "video.webm", type: blob.type, library: false, seconds, silent: false }],
        },
    });
}

async function attemptJob(job, mark) {
    const api = host.postAPI;
    await checkOwner(job, mark, { identity: true });
    for (const item of job.media) {
        if (item.assetId) continue;
        await checkOwner(job, mark);
        const send = () => {
            const upload = { ...item, blob: asBlob(item.blob), poster: asBlob(item.poster) };
            return item.path === "ingest"
                ? api.uploadIngest(job.identityId, upload, { signal: job.controller.signal })
                : api.uploadMedia(job.identityId, upload, { signal: job.controller.signal });
        };
        try {
            item.assetId = await send().catch((error) => { throw ingestRefusal(error); });
        } catch (error) {
            // 409 request_conflict: this request id named another file; a new one, once.
            if (errorCode(error) !== "request_conflict") throw error;
            item.requestId = crypto.randomUUID();
            void saveJob(job).catch(() => null);
            item.assetId = await send().catch((retry) => { throw ingestRefusal(retry); });
        }
        if (mark !== generation) throw Object.assign(new Error("cancelled"), { cancelled: true });
        // Each finished upload is kept: a reload skips it.
        void saveJob(job).catch(() => null);
    }
    await checkOwner(job, mark, { identity: true });
    const create = () => api.createPost(job.identityId, {
        ...job.body, post_id: job.id, kind: job.kind, media_asset_ids: job.media.map((item) => item.assetId),
    });
    const post = await create().catch(async (error) => {
        // The sound can't be reused by this account any more (ForYouPostPublisher.isSoundUnavailable).
        if (errorCode(error) !== "sound_unavailable" || !job.body.sound_id) throw error;
        if (job.kind === "video") {
            await keepWithoutSound(job, mark);
            throw Object.assign(error, { note: SOUND_GONE });
        }
        // Photos go out without it.
        const { sound_id: _id, sound_start_ms: _start, sound_pick: _pick, ...rest } = job.body;
        Object.assign(job, { body: rest, droppedSound: true });
        void saveJob(job).catch(() => null);
        return create();
    });
    // The post's id and its profile prove which profile posted it.
    if (String(post?.id) !== job.id || post?.owner?.identity_kind !== "alt" || String(post?.owner?.user_id) !== String(job.identityId)) {
        throw Object.assign(new Error("Couldn't confirm which profile posted this. Check your drafts before retrying."), { status: 409, detail: { code: "post_unconfirmed" }, unconfirmed: true });
    }
    return post;
}

/**
 * The ingest's refusals, as the contract's table maps them to the iPhone's
 * lines: a file over the caps or that can't be converted is dropped with the
 * line; a profile gone is the iPhone's; a busy worker or a slow conversion is
 * retried; an upload window that lapsed starts again on Retry.
 */
function ingestRefusal(error) {
    const code = error?.code && error?.name === "IngestFailedError" ? error.code : errorCode(error);
    const drop = (note) => Object.assign(new Error(note), { status: 422, detail: { code: "media_refused" }, note });
    // The iPhone's lines for the limit that failed (ForYouPostVideo.swift:55, :85).
    if (code === "media_ingest_too_large") return drop("This video is too large to post. Try a smaller export.");
    if (["media_ingest_too_long", "media_too_long"].includes(code)) return drop("This video is too long to post. Trim it and try again.");
    if (["media_ingest_type", "media_ingest_invalid", "media_no_video", "media_unreadable", "media_too_large", "media_invalid"].includes(code)) return drop("This upload couldn't be processed. Choose the media again.");
    if (["owner_gone", "profile_unavailable"].includes(code)) return Object.assign(new Error("gone"), { status: 404, detail: { code: "identity_unavailable" } });
    if (code === "processing_failed" || code === "media_ingest_busy") return Object.assign(new Error("retry"), { status: 503, detail: { code } });
    return error;
}

function nextUTCMidnight() {
    const now = new Date();
    return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
}

function scheduleLimitWake(at) {
    clearTimeout(limitTimer);
    limitTimer = setTimeout(() => {
        for (const job of mine()) if (job.state === "limit" && job.resetsAt <= Date.now() + 1000) job.state = "waiting";
        resume();
    }, Math.max(1000, Math.min(at - Date.now(), 2 ** 31 - 1)));
}

function showPosted(note, refused) {
    posted = { note, refused, id: crypto.randomUUID() };
    clearTimeout(postedTimer);
    const id = posted.id;
    postedTimer = setTimeout(() => { if (posted?.id === id) { posted = null; render(); } }, POSTED_VISIBLE_MS);
    render();
}

/** ForYouPostQueue.status. */
export function postStatus() {
    const list = mine();
    const posting = list.filter((job) => job.state === "posting" || job.state === "waiting").length;
    if (posting) return { kind: "posting", count: posting };
    const failed = list.filter((job) => job.state === "failed" || job.state === "limit");
    if (failed.some((job) => job.state === "limit")) {
        const resets = failed.map((job) => job.resetsAt).filter(Boolean);
        return { kind: "dailyLimit", count: failed.length, resetsAt: resets.length ? new Date(Math.max(...resets)) : null };
    }
    if (failed.length) return { kind: "failed", count: failed.length };
    if (posted) return { kind: posted.refused ? "refused" : "posted", note: posted.note };
    return null;
}

// ---- the grid's waiting tiles (ForYouPostQueue+Tiles.swift) ---------------------------
const isStack = (job) => job.kind === "carousel" && job.media.length > 1;
/** The post's own cover, a Blob: the video's poster, or the first photo. */
const coverOf = (job) => asBlob(job.kind === "video" ? job.media[0]?.poster : job.media[0]?.blob) || null;

/** `run` after every change of the queue; returns its off switch. */
export function watchPosts(run) {
    watchers.add(run);
    return () => watchers.delete(run);
}

/**
 * The signed-in account's posts on their way to that For You profile, newest
 * first, from the tap on Post until the server's list has them (`postsListed`):
 * `state` is "sending", "failed" or "limit"; `sent`: the server took it.
 */
export function sendingPosts(identityId) {
    const owner = host?.getUserId();
    const to = (post) => post.userId === owner && String(post.identityId) === String(identityId);
    return [
        ...mine().filter(to).map((job) => ({
            id: job.id, createdAt: job.createdAt, stack: isStack(job), cover: () => coverOf(job),
            state: stuck(job) ? job.state : "sending", resetsAt: job.resetsAt, sent: false,
        })),
        ...sent.filter(to).map((post) => ({ id: post.id, createdAt: post.createdAt, stack: post.stack, cover: () => post.cover, state: "sending", resetsAt: null, sent: true })),
    ].sort((a, b) => b.createdAt - a.createdAt);
}

/** When Post was tapped for a post that went out from here; undefined for any other. */
export const postTappedAt = (id) => tappedAt.get(id);

/**
 * The server's own list for that profile, read: `ids`, `first` for its first
 * page, `askedAt` when it was asked. A listed post is no longer waiting. One
 * that didn't go through but is listed did go out: it is never sent again.
 */
export function postsListed(identityId, ids, { first = false, askedAt = 0 } = {}) {
    const listed = new Set(ids);
    const owner = host?.getUserId();
    const to = (post) => post.userId === owner && String(post.identityId) === String(identityId);
    const before = jobs.length + sent.length;
    for (const job of jobs.filter((item) => to(item) && !item.controller && listed.has(item.id))) {
        jobs = jobs.filter((item) => item !== job);
        tappedAt.set(job.id, job.createdAt);
        void removeJob(job.id);
    }
    sent = sent.filter((post) => {
        if (!to(post)) return true;
        if (listed.has(post.id)) return false;
        if (first && askedAt >= post.sentAt) post.reads += 1;
        return post.reads < UNLISTED_READS || Date.now() - post.sentAt < UNLISTED_MS;
    });
    if (jobs.length + sent.length !== before) render();
}

/** Which waiting tiles `grid` has on screen: the pill leaves those posts to them. */
export function tilesOnScreen(grid, ids) {
    if (ids.length) shownTiles.set(grid, new Set(ids)); else shownTiles.delete(grid);
    drawPill();
}
const tileShown = (id) => [...shownTiles.values()].some((ids) => ids.has(id));

/** `postStatus`, unless every post it is about has its own tile on screen. */
function pillStatus() {
    const status = postStatus();
    if (!["posting", "failed", "dailyLimit"].includes(status?.kind)) return status;
    return mine().filter((job) => stuck(job) === (status.kind !== "posting")).every((job) => tileShown(job.id)) ? null : status;
}

// ---- the pill -----------------------------------------------------------------------
function mountBanner() {
    if (banner?.isConnected) return;
    banner = document.createElement("div");
    banner.className = "fy-post-status-host";
    banner.setAttribute("role", "status");
    banner.setAttribute("aria-live", "polite");
    banner.addEventListener("click", async (event) => {
        const action = event.target.closest("[data-fy-post-status]")?.dataset.fyPostStatus;
        if (!action) return;
        const status = postStatus();
        if (!status) return;
        if (action === "retry") return retryFailed();
        if (!offersRetry(status)) { posted = null; render(); return; }
        await offerRetry(status);
    });
    document.body.append(banner);
}

/** Try again or Discard: every post that didn't go through (the pill), or `only` that one (its tile). */
export async function offerRetry(status, only = null) {
    const choice = await actionSheet({
        title: status.kind === "dailyLimit" ? POST_COPY.dailyLimitTitle : POST_COPY.didntGoThrough,
        // The pill already says when; a tile has only its sign.
        message: only ? bannerDetail(status) || "" : "",
        actions: [{ label: POST_COPY.tryAgain, value: "retry", role: "primary" }, { label: POST_COPY.discard, value: "discard", role: "destructive" }],
    });
    if (choice === "retry") retryFailed(only);
    if (choice === "discard") discardFailed(only);
}

function icon(status) {
    switch (status.kind) {
    case "posting": return `<span class="fy-post-status-icon is-posting" aria-hidden="true">${ICONS.upload}</span>`;
    case "posted": return `<span class="fy-post-status-icon is-posted" aria-hidden="true">${ICONS.checkCircle}</span>`;
    case "dailyLimit": return `<span class="fy-post-status-icon is-limit" role="img" aria-label="${POST_COPY.waitingForLimit}">${ICONS.hourglass}</span>`;
    default: return `<span class="fy-post-status-icon is-failed" aria-hidden="true">${ICONS.alertCircle}</span>`;
    }
}

/** The grids first: a tile just put on screen keeps the pill away. */
function render() {
    for (const run of [...watchers]) run();
    drawPill();
}

function drawPill() {
    if (!banner) return;
    const status = host ? pillStatus() : null;
    const key = status ? JSON.stringify(status) : "";
    if (banner.dataset.key === key) return;
    banner.dataset.key = key;
    if (!status) { banner.innerHTML = ""; banner.hidden = true; return; }
    banner.hidden = false;
    const detail = bannerDetail(status);
    banner.innerHTML = `<div class="fy-post-status" data-kind="${status.kind}">
        ${icon(status)}
        <div class="fy-post-status-words">
            <strong>${esc(bannerTitle(status))}</strong>
            ${detail ? `<span>${esc(detail)}</span>` : ""}
        </div>
        ${offersRetry(status) ? `<button type="button" class="fy-post-status-retry" data-fy-post-status="retry">${POST_COPY.retry}</button>` : ""}
        ${status.kind === "posting" ? "" : `<button type="button" class="fy-post-status-close" data-fy-post-status="close" aria-label="${esc(closeLabel(status))}">${ICONS.close}</button>`}
    </div>`;
}

// The app shown again, or the network back: posts that failed on their own go again.
// Sign-out (app.js forgetForYouOutboxes) stops every post before it deletes the database.
if (typeof window !== "undefined") {
    window.addEventListener("valid:for-you-posts-forget", () => { closed = true; void resetPostQueue(); });
    const again = () => { if (host && !document.hidden) resume(); };
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
}

/** Demo-only test hooks. */
export function postQueueDebug() {
    return { jobs: jobs.map((job) => ({ id: job.id, state: job.state, assets: job.media.map((item) => item.assetId) })), sent: sent.map((post) => post.id), status: postStatus() };
}

export { errorCode };
