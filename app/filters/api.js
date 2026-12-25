// The server calls for Make a Filter and filters people made: the iPhone's
// CameraFiltersAPI and CameraFilterDirectory. Loaded only with a screen that
// uses them. `api` is app/api.js's client; the demo has its own (demo.js).
import { parseSavedFilter, wearable } from "./model.js";

/** What this browser draws (render.js): the iPhone's renderer 10 and recipe
 * schema 12, without the kinds model.js `unsupported` names. */
export const RENDERER_VERSION = 10;
export const RECIPE_SCHEMA = 12;
const CAPABILITIES = {
    "X-Camera-Renderer-Version": String(RENDERER_VERSION),
    "X-Camera-Recipe-Schema": String(RECIPE_SCHEMA),
    // A browser leaves out kinds a version number can't say (model.js).
    "X-Camera-Client": "web-v1",
};

/** 429 with X-Camera-Filter-Limit: today's tries are used. */
export class DailyLimitReached extends Error {
    constructor(allowance) { super("daily"); this.name = "DailyLimitReached"; this.allowance = allowance; }
}

const id = (value) => encodeURIComponent(String(value));
const query = (values) => {
    const params = new URLSearchParams(Object.entries(values).filter(([, value]) => value !== undefined && value !== null && value !== ""));
    return params.size ? `?${params}` : "";
};
export const allowanceFrom = (row) => row?.requires_try === false ? { requiresTry: false } : {
    requiresTry: true, dailyLimit: Number(row?.daily_limit) || 0, remaining: Number(row?.remaining) || 0,
    resetAt: Number(row?.reset_at) || 0, godMode: row?.god_mode === true, upgradeAvailable: row?.upgrade_available === true,
};
/** Each listed row with its filter read, without the ones this browser can't draw. */
const listed = (rows) => (rows || []).map((row) => ({ ...row, filter: parseSavedFilter(row.filter) })).filter((row) => row.filter && wearable(row.filter));

export function createFiltersAPI({ api }) {
    const call = async (path, { method = "GET", body, headers = {}, signal, timeoutMs } = {}) => {
        const response = await api.request(path, {
            method, signal, timeoutMs, headers: { ...CAPABILITIES, ...headers },
            body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
        });
        return response;
    };
    const start = async (path, options) => {
        try { return await call(path, options); } catch (error) {
            const header = error?.header, limit = Number(header?.("X-RateLimit-Limit")), resetAt = Number(header?.("X-RateLimit-Reset"));
            if (error?.status !== 429 || header?.("X-Camera-Filter-Limit") !== "daily" || !limit || !resetAt) throw error;
            throw new DailyLimitReached({ requiresTry: true, dailyLimit: limit, remaining: 0, resetAt,
                godMode: header("X-Camera-Filter-God-Mode") === "1", upgradeAvailable: header("X-Camera-Filter-Upgrade") === "1" });
        }
    };
    return {
        // Make a Filter.
        allowance: async ({ replacing } = {}) => allowanceFrom(await call(`/camera-filters/allowance${query({ replace_filter_id: replacing })}`)),
        /** What a picture would become; null where the server has no look for it (404) or is busy (429). */
        async pictureLook(picture) {
            const form = new FormData();
            form.append("reference", picture, picture.type === "image/png" ? "reference.png" : "reference.jpg");
            try { return await call("/camera-filters/v2/picture-look", { method: "POST", body: form, timeoutMs: 8_000 }); } catch (error) {
                if (error?.status === 404 || error?.status === 429) return null;
                throw error;
            }
        },
        /** @param {{prompt: string, picture?: Blob, cutout?: boolean, look?: {lookId: string, kind: string}, requestId: string}} request */
        async create({ prompt, picture = null, cutout = false, look = null, requestId }) {
            const form = new FormData();
            form.append("prompt", prompt);
            if (picture) form.append("reference", picture, picture.type === "image/png" ? "reference.png" : "reference.jpg");
            if (look && cutout && picture) { form.append("look_id", look.lookId); form.append("kind", look.kind); }
            const headers = { "X-Camera-Filter-Preview": "1", "X-Camera-Filter-Request-ID": requestId };
            if (cutout && picture) Object.assign(headers, { "X-Camera-Filter-Cutout-Review": "allow-v1", "X-Camera-Filter-Picture-Consent": "whole-v1" });
            const started = await start("/camera-filters/v2/generation-jobs", { method: "POST", body: form, headers, timeoutMs: 45_000 });
            return { jobId: started.job_id, preview: started.preview || null, remaining: started.remaining ?? null };
        },
        async job(jobId) {
            const row = await call(`/camera-filters/generation-jobs/${id(jobId)}`);
            return { status: row.status, filter: parseSavedFilter(row.filter), progress: row.progress || null, error: row.error || null,
                refusalKind: row.refusal_kind || null, refusalReason: row.refusal_reason || null };
        },
        cancelJob: async (jobId) => (await call(`/camera-filters/v2/generation-jobs/${id(jobId)}`, { method: "DELETE" }))?.status || "failed",
        recordTryOn: (jobId, durationMs) => call(`/camera-filters/generation-jobs/${id(jobId)}/try-on-ready`, { method: "PUT", body: { duration_ms: durationMs } }),
        /** `PUT /v2/{id}/fit`: a new name for an own filter. */
        rename: async (filter, name) => parseSavedFilter(await call(`/camera-filters/v2/${id(filter.id)}/fit`, { method: "PUT", body: { recipe: { ...filter.recipe, name } } })),
        // The filters an account has.
        mine: async () => ((await call("/camera-filters/mine")).filters || []).map(parseSavedFilter).filter(Boolean),
        shared: async (token) => parseSavedFilter(await call(`/camera-filters/shared/${id(token)}`)),
        remove: (filterId) => call(`/camera-filters/${id(filterId)}`, { method: "DELETE" }),
        /** kind: used_photo | used_video | shared; where: post | chat | story | saved. */
        event: (filterId, kind, where) => call(`/camera-filters/${id(filterId)}/events`, { method: "POST", body: where ? { kind, where } : { kind } }),
        // The directory (Explore).
        async browse({ tab = "popular", category, search, offset = 0, signal } = {}) {
            const page = await call(`/camera-filter-directory${query({ tab, category, q: search, offset })}`, { signal });
            return { filters: listed(page.filters), nextOffset: page.next_offset ?? null };
        },
        async filterPage(filterId, { from = "directory" } = {}) {
            const row = await call(`/camera-filter-directory/filters/${id(filterId)}${query({ from })}`);
            return { ...row, filter: parseSavedFilter(row.filter) };
        },
        countWear: (filterId) => call(`/camera-filter-directory/filters/${id(filterId)}/wear`, { method: "POST" }),
        report: (filterId, reason, details = "") => call(`/camera-filter-directory/filters/${id(filterId)}/reports`, { method: "POST", body: { reason, details } }),
        /** "Ready now": filters already made for this idea. The words go in the body, never the address. */
        matches: async (prompt) => listed((await call("/camera-filter-directory/matches", { method: "POST", body: { prompt } })).filters),
        async yours({ offset = 0 } = {}) {
            const page = await call(`/camera-filter-directory/yours${query({ offset })}`);
            return { filters: (page.filters || []).map((row) => ({ ...row, filter: parseSavedFilter(row.filter) })).filter((row) => row.filter), nextOffset: page.next_offset ?? null };
        },
        shareState: (filterId) => call(`/camera-filter-directory/mine/${id(filterId)}`),
        shareToExplore: (filterId) => call(`/camera-filter-directory/mine/${id(filterId)}`, { method: "PUT", body: {} }),
        unshare: (filterId) => call(`/camera-filter-directory/mine/${id(filterId)}`, { method: "DELETE" }),
    };
}

/** The account's filter calls: the demo's pretend server, or the real one. */
export async function filtersAPI({ api, demoMode }) {
    if (demoMode) return (await import("./demo.js")).demoFiltersAPI();
    return createFiltersAPI({ api });
}
