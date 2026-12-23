// ActivityRowParts and ForYouRowPhotos. A bell visit owns only the photos
// near the viewport. Neither a signed URL nor a decoded image outlives it.
import { PUBLIC_MEDIA_HOSTS } from "../media-url.js";
import { isForYouProfile } from "./model.js";

const EDGE = "https://stories.validappcdn.com";
const ORIGINS = new Set([EDGE, ...PUBLIC_MEDIA_HOSTS.map(host => "https://" + host),
    "https://staging.validappcdn.com", "https://9472d27fa2e1a3762bd91728bb7d9437.r2.cloudflarestorage.com"]);
const MAX_READS = 4;

function source(value, headers, demo) {
    if (typeof value !== "string" || !value) return;
    let url;
    try { url = new URL(value, location.href); } catch { return; }
    if (url.username || url.password) return;
    if (demo) {
        if (url.origin === location.origin && url.pathname.startsWith("/tests/fixtures/")) return { url: url.href };
        return;
    }
    if (!ORIGINS.has(url.origin)) return;
    if (!Object.keys(headers || {}).length && !url.searchParams.has("v")) return { url: url.href };
    const key = Object.entries(headers || {}).find(([name]) => /^x-valid-media-key$/i.test(name))?.[1];
    // The worker's grant is scoped to exactly this origin. Never turn an
    // arbitrary header or a different origin into a credentialed request.
    if (url.origin === EDGE && typeof key === "string" && key && key.length <= 512 && !/[\r\n]/.test(key)) {
        return { url: url.href, headers: { "x-valid-media-key": key } };
    }
}

export function createActivityMedia({ api, owner, request, current }) {
    const demo = typeof api?.demoLogin === "function";
    let slots = new WeakMap();
    const jobs = new Map();
    const waiting = new Set();
    let reads = 0, keys, profiles;

    async function load(src, actor, signal) {
        const active = () => !signal.aborted && current();
        if (src && !src.headers) return src.url;
        if (src) {
            try {
                // A controlling worker replaces the request headers with its
                // own copy. A first visit without one still needs the grant.
                if (navigator.serviceWorker?.controller) {
                    const { createMediaKeys } = await import("../for-you/contract.js");
                    if (!active()) return;
                    keys ||= createMediaKeys();
                    keys.handHeaders(src.url, src.headers);
                    await keys.ready();
                }
                if (!active()) return;
                const result = await fetch(src.url, {
                    signal, headers: src.headers, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
                });
                if (result.ok) return URL.createObjectURL(await result.blob());
            } catch { /* An expired edge photo can still use the viewer's public profile route. */ }
        }
        if (!actor || !active()) return;
        const { createSetupAPI } = await import("../for-you/setup-api.js");
        if (!active()) return;
        profiles ||= createSetupAPI({ getAPI: () => api, getUserId: () => owner, forYouAPI: { raw: request } });
        const url = await profiles.avatar(actor.user_id, { publicProfile: true, signal });
        return demo ? source(url, null, true)?.url : url;
    }

    function show(job, slot) {
        if (current() && slot.isConnected && jobs.get(job.id) === job) slot.replaceChildren(job.image.cloneNode());
    }

    async function read(job) {
        const controller = job.controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10_000);
        let url;
        try {
            url = await load(job.src, job.actor, controller.signal);
            if (!url || controller.signal.aborted || !current()) return;
            const image = new Image();
            image.alt = "";
            image.referrerPolicy = "no-referrer";
            controller.signal.onabort = () => image.removeAttribute("src");
            image.src = url;
            await image.decode();
            if (controller.signal.aborted || !current()) return;
            job.url = url;
            job.image = image;
            for (const slot of job.targets.keys()) show(job, slot);
        } catch { /* Keep the letter or the thumbnail's plain background. */ }
        finally {
            clearTimeout(timeout);
            if (!job.image && url?.startsWith("blob:")) URL.revokeObjectURL(url);
        }
    }

    function drain() {
        while (waiting.size && reads < MAX_READS && current()) {
            const job = waiting.values().next().value;
            waiting.delete(job);
            reads++;
            read(job).finally(() => { reads--; drain(); });
        }
    }

    function enter(slot) {
        const info = slots.get(slot);
        if (!info || !slot.isConnected || !current()) return;
        let job = jobs.get(info.id);
        if (!job) {
            job = { ...info, targets: new Map() };
            jobs.set(info.id, job);
            waiting.add(job);
        }
        if (job.targets.has(slot)) return;
        job.targets.set(slot, [...slot.childNodes]);
        if (job.image) show(job, slot);
        drain();
    }

    function leave(slot) {
        const job = jobs.get(slots.get(slot)?.id);
        if (!job?.targets.has(slot)) return;
        slot.replaceChildren(...job.targets.get(slot));
        job.targets.delete(slot);
        if (job.targets.size) return;
        waiting.delete(job);
        jobs.delete(job.id);
        job.controller?.abort();
        if (job.url?.startsWith("blob:")) URL.revokeObjectURL(job.url);
    }

    const observer = globalThis.IntersectionObserver && new IntersectionObserver(entries => {
        for (const entry of entries) entry.isIntersecting ? enter(entry.target) : leave(entry.target);
    }, { rootMargin: "250px" });

    function observe(slot, info) {
        slots.set(slot, info);
        if (observer) observer.observe(slot);
        else enter(slot);
    }

    return {
        mount(row, item) {
            for (const slot of row.querySelectorAll("[data-activity-avatar], [data-activity-thumbnail]")) {
                if (!slots.has(slot)) continue;
                observer?.unobserve(slot);
                leave(slot);
                slots.delete(slot);
            }
            if (!owner || !current()) return;
            if (!item.anonymous) for (const slot of row.querySelectorAll("[data-activity-avatar]")) {
                const actor = item.actors?.[Number(slot.dataset.activityAvatar)];
                if (!isForYouProfile(actor) || actor.has_avatar === false || !/^[\w-]+$/.test(actor.user_id || "")) continue;
                const src = source(actor.avatar_url, actor.avatar_request_headers, demo);
                observe(slot, { id: "face:" + actor.user_id + ":" + (actor.avatar_version || ""), actor, src });
            }
            const tile = row.querySelector("[data-activity-thumbnail]");
            const src = tile && source(item.thumbnail?.url, item.thumbnail?.request_headers, demo);
            if (src) observe(tile, { id: src.url, src });
        },
        reset() {
            observer?.disconnect();
            for (const job of jobs.values()) for (const slot of job.targets.keys()) leave(slot);
            slots = new WeakMap();
            keys?.reset();
        },
    };
}
