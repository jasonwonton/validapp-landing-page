// One filter being made (CameraFilterWorkspace, CameraFilterJobWaiter): sent
// once, asked about until the server says ready or failed, and picked up
// again after a reload. The request's id is made and kept before it is sent,
// so a lost answer is asked for again under the same id and never spends a
// second try. No page here: `store`, `page` and the clock are handed in.
import { DailyLimitReached } from "./api.js";
import { wearable } from "./model.js";
import { userMessage } from "../user-message.js";

export const POLL_MS = 3_000;
export const WAIT_LIMIT_MS = 360_000;
/** Failed questions in a row before "Can't connect": about 12 seconds, as on the iPhone. */
export const FAILED_ASKS = 4;
export const NOT_CREATED = "That filter couldn't be created.";
export const NOT_BUILT = "That filter could not be built. Please try again.";
const PICTURE_GONE = "That picture couldn’t open. Choose another.";
/** The server's own "no" to a start; anything else may have reached it. */
const REFUSED_STARTS = new Set([400, 403, 404, 410, 413, 422, 429]);
const REFUSALS = new Set([
    "That filter isn't available. Try different words.",
    "Leave contact info out of your filter. Try a color, a shape or something that moves.",
]);

/** Still on its way: nothing else starts meanwhile. */
export const isMaking = (job) => Boolean(job) && ["making", "stalled", "offline"].includes(job.phase);
export const isRefused = (job) => job?.phase === "failed" && REFUSALS.has(job.failure);
/** A browser can't draw that idea, so the same words again would end the same way. */
export const isUndrawable = (job) => job?.phase === "failed" && job.failureKind === "cannot_draw";
/** The picture was refused, not the words. A server that doesn't say meant the picture. */
export const isPictureRefused = (job) => isRefused(job) && job.cutout === true && (job.refusalKind || "picture") === "picture";

/** The making line, from real stages only (CameraFilterMakingProgress). */
export function makingProgress(job, ready = false) {
    if (ready || job?.phase === "ready") return 1;
    if (!job?.jobId) return 0.04;
    if (!job.progress) return job.status === "queued" ? 0.12 : 0.30;
    const total = Math.max(1, Number(job.progress.total) || 0);
    return 0.50 + 0.46 * Math.min(total, Math.max(0, Number(job.progress.approved) || 0)) / total;
}

/** The words sent: the idea, then its detail (CameraFilterDraft.instruction). */
export const instruction = (idea, detail) => [idea, detail].map((part) => String(part || "").trim()).filter(Boolean).join(". ");

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {{
 *   api: object, store: { read(): object|null, write(job: object): void, clear(): void, readPicture(): Promise<Blob|null>, writePicture(picture: Blob): Promise<void> },
 *   page?: { hidden(): boolean, shown(): Promise<void> }, now?: () => number, sleep?: (ms: number) => Promise<void>, newId?: () => string,
 *   onLimit?: (allowance: object) => void, onAnswer?: () => void,
 * }} options  onAnswer: the server took, finished or ended a try, so the count may have changed
 */
export function createFilterJob({ api, store, page = { hidden: () => false, shown: async () => {} }, now = Date.now, sleep = pause,
    newId = () => crypto.randomUUID(), onLimit = () => {}, onAnswer = () => {} }) {
    let job = null, picture = null, watching = 0, cancelling = null;
    /** Requests stopped while they were being sent: ended on the server once it names their job. */
    const stopped = new Set();
    const listeners = new Set();

    const tell = () => { for (const listener of [...listeners]) listener(job); };
    function set(values) {
        job = { ...job, ...values };
        store.write(job);
        tell();
    }
    function forget() {
        watching++;
        job = null;
        picture = null;
        store.clear();
        tell();
    }

    async function send(mine) {
        const request = job;
        if (request.hasPicture && !picture) picture = await store.readPicture().catch(() => null);
        else if (picture) await store.writePicture(picture).catch(() => null);
        if (mine !== watching) return false;
        if (request.hasPicture && !picture) {
            set({ phase: "failed", failure: PICTURE_GONE });
            return false;
        }
        let started;
        try {
            started = await api.create({ prompt: request.prompt, picture, cutout: request.cutout, look: request.look, requestId: request.requestId });
        } catch (error) {
            stopped.delete(request.requestId);
            if (mine !== watching) return false;
            if (error instanceof DailyLimitReached) {
                forget();
                onLimit(error.allowance);
            } else if (request.resumed && [404, 410].includes(error?.status)) forget();
            else if (REFUSED_STARTS.has(error?.status)) set({ phase: "failed", failure: userMessage(error, NOT_CREATED) });
            else set({ phase: error?.status === 0 || error?.status === 408 ? "offline" : "stalled" });
            return false;
        }
        if (stopped.delete(request.requestId)) {
            await api.cancelJob(started.jobId).catch(() => null);
            onAnswer();
        }
        if (mine !== watching) return false;
        const colors = [started.preview?.highlight_color, started.preview?.shadow_color];
        set({ jobId: started.jobId, colors: colors.every((color) => /^#[0-9a-f]{6}$/i.test(color)) ? colors : null });
        onAnswer();
        return true;
    }

    /** Sends the request if no job is known for it, then asks every few seconds. */
    async function watch() {
        const mine = ++watching;
        set({ phase: "making" });
        if (!job.jobId && !await send(mine)) return;
        const jobId = job.jobId;
        let end = now() + WAIT_LIMIT_MS, failures = 0;
        for (;;) {
            // A hidden page asks nothing, as the iPhone in the background; back, it asks at once and waits afresh.
            if (page.hidden()) {
                await page.shown();
                end = now() + WAIT_LIMIT_MS;
            }
            if (mine !== watching) return;
            if (now() >= end) return void set({ phase: "stalled" });
            let answer = null, missing = false;
            try { answer = await api.job(jobId); } catch (error) { missing = error?.status === 404; }
            if (mine !== watching) return;
            // Finished, with nothing to put on: as good as missing.
            if (answer?.status === "ready" && !answer.filter) { answer = null; missing = true; }
            if (!answer) {
                if (++failures >= FAILED_ASKS) {
                    if (!missing) return void set({ phase: "offline" });
                    if (job.resumed) return void forget();
                    return void set({ phase: "failed", failure: NOT_CREATED });
                }
            } else {
                failures = 0;
                if (answer.status === "ready") {
                    // One this browser can't draw is never shown half drawn: it didn't finish.
                    set(wearable(answer.filter) ? { phase: "ready", filter: answer.filter } : { phase: "failed", failure: NOT_CREATED });
                    return void onAnswer();
                }
                if (answer.status === "failed") {
                    set({ phase: "failed", failure: answer.error || NOT_CREATED, refusalKind: answer.refusalKind, refusalReason: answer.refusalReason, failureKind: answer.failureKind });
                    return void onAnswer();
                }
                if (answer.status !== job.status || answer.progress?.approved !== job.progress?.approved || answer.progress?.total !== job.progress?.total) {
                    set({ status: answer.status, progress: answer.progress || job.progress });
                }
            }
            await sleep(POLL_MS);
            if (mine !== watching) return;
        }
    }

    return {
        get current() { return job; },
        /** Its picture, for "Try again" and the making circle. */
        get picture() { return picture; },
        async loadPicture() { return picture ||= job?.hasPicture ? await store.readPicture().catch(() => null) : null; },
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        /** Starts one; false (and nothing sent) while another is on its way, in this tab or another one. */
        begin({ idea = "", detail = null, picture: chosen = null, cutout = false, look = null }) {
            if (isMaking(job)) return false;
            const kept = store.read();
            if (isMaking(kept) && kept.requestId !== job?.requestId) {
                job = { ...kept, resumed: true };
                picture = null;
                void watch();
                return false;
            }
            picture = chosen;
            job = {
                requestId: newId(), idea, detail, prompt: instruction(idea, detail), hasPicture: Boolean(chosen),
                cutout: Boolean(chosen) && cutout === true, look: chosen && cutout ? look : null,
                jobId: null, startedAt: now(), status: null, progress: null, failure: null, refusalKind: null, refusalReason: null, failureKind: null, filter: null,
            };
            void watch();
            return true;
        },
        /** "Retry" and "Check again": the same request, never a second one. */
        check() { if (job?.phase === "stalled" || job?.phase === "offline") void watch(); },
        /** The one this account left on its way (the camera opened again, or the app was reloaded). */
        resume() {
            if (job) return job;
            const kept = store.read();
            if (!kept) return null;
            job = { ...kept, resumed: true };
            if (isMaking(job) || job.phase === "ready") void watch(); else tell();
            return job;
        },
        /** Stops making it. True once it is gone; false when it had already finished and goes on instead. */
        async cancel() {
            if (!isMaking(job)) return !job;
            if (cancelling) return cancelling;
            if (!job.jobId) {
                if (job.phase === "making") stopped.add(job.requestId);
                forget();
                return true;
            }
            const { jobId } = job;
            cancelling = (async () => {
                try {
                    const state = await api.cancelJob(jobId);
                    if (job?.jobId !== jobId) return !job;
                    if (state === "ready") { void watch(); return false; }
                    forget();
                    onAnswer();
                    return true;
                } finally { cancelling = null; }
            })();
            return cancelling;
        },
        /** Its filter is on, or its idea is being changed: nothing of it is kept. */
        clear: forget,
        /** Signed out: nothing of it stays here, and nothing more is asked. The server finishes it for the account. */
        signOut() { stopped.clear(); forget(); listeners.clear(); },
    };
}
