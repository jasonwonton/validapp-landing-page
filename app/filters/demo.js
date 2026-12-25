// The demo's pretend filter server: filters/api.js's shape, made-up filters,
// no network. Tests steer it through the address and window.__demoFilters:
//   ?filters=1        the feature on in the demo (demo-api.js's /config)
//   &filtertries=N    tries left today (3), &filtergod=1 God Mode's 25
//   &filterjob=slow | refused | picture | person | failed    how a job ends
//             pieces (its stages, one a second) | stuck (never done) | undrawable (a kind this browser can't draw)
//   &filterlook=none | slow | refused | person | mask | sticker | background | filter    what a picture would become (a hat to wear)
//   &filterlost=1     the first start's answer is lost on the way back
//   &filtermatch=0    no "Ready now" filters
//   &filtermany=N     N more filters in Explore, and &filterpage=N how many a page holds
//   &filterfail=browse,yours    these calls fail; __demoFilters.fail says how, by name:
//                               { shareToExplore: { status: 422, message: "…" } }, until it is deleted
// window.__demoFilters.offline = true: no call gets through.
// window.__demoFilters.age = N: every job is N milliseconds old, until it is null again.
// Jobs and tries are kept in sessionStorage, so a reload finds them.
// Drawings are "demo:<name>" addresses that demo-art.js paints.
import { DailyLimitReached } from "./api.js";
import { parseSavedFilter, wearable } from "./model.js";

const at = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const uuid = (n) => `f1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const PLAIN = {
    schema_version: 6, render_mode: "live_recipe", compiler: "ai", renderer_kind: "generic",
    saturation: 1, contrast: 1, brightness: 0, bloom_intensity: 0, vignette_intensity: 0, posterize_levels: null,
    shadow_color: "#9C5A2A", highlight_color: "#F3B38B", wash_opacity: 0,
    background_style: "original", background_color: "#000000", background_secondary_color: "#000000", background_opacity: 0,
    outline_enabled: false, outline_color: "#FFFFFF", outline_width: 0, outline_pulse_speed: 0,
    sticker_kind: "none", sticker_color: "#FFFFFF", sticker_count: 0, sticker_size: 0.08, sticker_orbit_radius: 0.12, sticker_speed: 0,
    particle_kind: "none", particle_color: "#FFFFFF", particle_count: 0, particle_size: 0.03, particle_speed: 0,
    asset_requested: false, asset_placement: "none", asset_prompt: "", asset_scale: 1, asset_vertical_offset: 0, asset_animation: "none",
    asset_status: "none", asset_parts: [],
};
const part = (values) => ({
    kind: "base", anchor: "head", prompt: "", scale: 1, x_offset: 0, y_offset: 0, animation: "none", trigger: "always", trigger_threshold: 0.35,
    z_index: 0, rotation_mode: "face", deformation_mode: "rigid", occlusion_mode: "front", status: "generated",
    atlas_x: 0, atlas_y: 0, atlas_width: 1, atlas_height: 1, quality_score: 0.9, generation_attempts: 1, ...values,
});
const look = (values) => part({ anchor: "face", fit_surface: "look_layer", template: "head-template-v2", look_holes: ["eyes", "mouth"], look_style: "makeup", ...values });

function saved(n, name, recipe, { art = null, minutes = n * 700, renderer = 1, colors = [], listed = {} } = {}) {
    const [highlight, shadow] = colors;
    return {
        filter: {
            id: uuid(n), name, recipe: { ...PLAIN, id: uuid(n), name, ...(highlight && { highlight_color: highlight, shadow_color: shadow }), ...recipe },
            asset_url: art, share_url: `https://validapp.lol/f/demo-filter-${n}`, visibility: "unlisted", moderation_status: "not_submitted", is_featured: false,
            presentation: { version: 1, badge: null, minimum_renderer_version: renderer, controls: [], icon_url: art, sort_order: 0 }, created_at: at(minutes),
        },
        category: "characters", wears: 0, posts: 0, maker: null, mine: false, state: "none", similar_count: 0, ...listed,
    };
}
const drawn = { asset_status: "generated", asset_requested: true };

function filters() {
    return [
        saved(1, "Butterfly blush", { ...drawn, schema_version: 12, asset_parts: [look({ look_regions: ["face", "eyes"] })] },
            { art: "demo:butterflies", renderer: 10, colors: ["#FFB8D9", "#C1468C"], listed: { category: "makeup", wears: 412, posts: 9, maker: { identity_id: uuid(901), username: "leo_on_keys" } } }),
        saved(2, "Space cat", { ...drawn, schema_version: 11, asset_parts: [part({ anchor: "face", fit_surface: "face_mask", template: "face-template-v1" })] },
            { art: "demo:cat-face", renderer: 9, colors: ["#B9A7FF", "#3F2B8C"], listed: { category: "characters", wears: 228, posts: 4 } }),
        saved(3, "Candy horns", { ...drawn, asset_parts: [
            part({ anchor: "forehead", scale: 1.1, y_offset: -0.2, atlas_width: 0.5, editor_label: "Horns" }),
            part({ kind: "reaction", anchor: "mouth", scale: 0.8, trigger: "mouth_open", animation: "wobble", deformation_mode: "mouth_stretch", atlas_x: 0.5, atlas_width: 0.5, z_index: 2 }),
        ] }, { art: "demo:horns", colors: ["#FF9AA8", "#B3203A"], listed: { category: "spooky", wears: 77, posts: 1 } }),
        saved(4, "Golden hour", { saturation: 1.2, contrast: 1.05, brightness: 0.03, bloom_intensity: 0.3, vignette_intensity: 0.35, wash_opacity: 0.18 },
            { colors: ["#FFD27A", "#D9722E"], listed: { category: "makeup", wears: 51 } }),
        saved(5, "Star rain", { sticker_kind: "star", sticker_color: "#FFE066", sticker_count: 6, sticker_size: 0.09, sticker_orbit_radius: 0.2, sticker_speed: 0.6,
            particle_kind: "sparkle", particle_color: "#FFFFFF", particle_count: 16, particle_size: 0.03, particle_speed: 0.6 },
            { colors: ["#FFE066", "#5B4BC4"], listed: { category: "stickers", wears: 35 } }),
        // Hair color needs a hair mask the web doesn't have: never offered.
        saved(6, "Blue hair", { schema_version: 7, semantic_effects: [{ target: "hair", operation: "tint", color: "#2A6FFF", amount: 0.8, radius: 0.02 }] }, { renderer: 5, listed: { wears: 999 } }),
        saved(7, "Frosty", { saturation: 0.8, brightness: 0.06, wash_opacity: 0.16, particle_kind: "sparkle", particle_color: "#E8F6FF", particle_count: 20, particle_size: 0.02, particle_speed: 0.3 },
            { colors: ["#D6F0FF", "#5B9BD5"], listed: { category: "spooky", wears: 164, posts: 3, maker: { identity_id: uuid(902), username: "sam_draws" } } }),
        saved(8, "Paper hearts", { sticker_kind: "heart", sticker_color: "#FF7AA8", sticker_count: 8, sticker_size: 0.08, sticker_orbit_radius: 0.22, sticker_speed: 0.4 },
            { colors: ["#FFC2D6", "#E0457B"], listed: { category: "stickers", wears: 1204, posts: 31 } }),
        saved(9, "Old movie", { saturation: 0, contrast: 1.15, vignette_intensity: 0.5 }, { colors: ["#E8E3D8", "#4A4640"], listed: { category: "characters", wears: 1, posts: 0 } }),
    ];
}
/** Plain color filters, for a list long enough to scroll. */
const more = (count) => Array.from({ length: count }, (_, index) => saved(100 + index, `Color ${index + 1}`, { saturation: 1.1 + (index % 5) / 10, wash_opacity: 0.12 },
    { minutes: 9_000 + index, colors: [`#${((index * 47 + 90) % 200 + 40).toString(16)}C8F0`, `#4060${((index * 31) % 180 + 60).toString(16)}`], listed: { category: "makeup", wears: Math.max(0, 30 - index) } }));

const KEPT = "valid:demo.filters";
/** The jobs and tries of this address, from before a reload. */
function kept() {
    try {
        const saved = JSON.parse(sessionStorage.getItem(KEPT) || "null");
        return saved?.address === location.search ? saved : null;
    } catch (_) { return null; }
}
function keep() {
    const jobs = [...state.jobs].map(([id, job]) => [id, { ...job, id: null }]);
    try { sessionStorage.setItem(KEPT, JSON.stringify({ address: location.search, remaining: state.remaining, jobs })); } catch (_) { /* Kept for this page only. */ }
}

let state = null;
function demo() {
    if (state) return state;
    const query = new URLSearchParams(location.search), god = query.get("filtergod") === "1", limit = god ? 25 : 3, before = kept();
    state = {
        rows: [...filters(), ...more(Number(query.get("filtermany")) || 0)], jobs: new Map(before?.jobs), calls: [], god, limit, next: 50,
        remaining: before?.remaining ?? Math.min(limit, query.has("filtertries") ? Number(query.get("filtertries")) : limit),
        pageSize: Number(query.get("filterpage")) || Infinity,
        fail: Object.fromEntries((query.get("filterfail") || "").split(",").filter(Boolean).map((name) => [name, {}])),
        outcome: query.get("filterjob") || "ready", matches: query.get("filtermatch") !== "0",
        look: query.get("filterlook") || "wear", lost: query.get("filterlost") === "1" && !before, offline: false, age: null,
    };
    for (const n of [3, 4]) Object.assign(state.rows[n - 1], { mine: true });
    if (typeof window !== "undefined") window.__demoFilters = state;
    return state;
}
/** The name a made filter gets, as on the server (camera_filter_compiler._display_name): the first three words. */
const madeName = (prompt) => (prompt.match(/[A-Za-z0-9]+/g) || []).slice(0, 3).map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase()).join(" ") || "Your picture";
const midnight = () => { const day = new Date(); day.setHours(24, 0, 0, 0); return Math.floor(day / 1000); };
const refusal = (message, status) => Object.assign(new Error(message), { status, name: "APIError" });

export function demoFiltersAPI() {
    const server = demo();
    const answer = async (ms) => { await wait(ms); if (server.offline) throw refusal("You're offline.", 0); };
    const log = async (name, detail) => {
        server.calls.push({ name, detail });
        await answer(120);
        const failure = server.fail[name];
        if (failure) throw refusal(failure.message || "Service unavailable", failure.status || 503);
    };
    /** One page of rows. As on the server, what a browser can't draw is left out after the page is cut: a page can be short, or empty with more behind it. */
    const cut = (rows, offset) => ({
        filters: rows.slice(offset, offset + server.pageSize).map(read).filter((row) => wearable(row.filter)),
        nextOffset: offset + server.pageSize < rows.length ? offset + server.pageSize : null,
    });
    const find = (id) => server.rows.find((row) => row.filter.id === String(id).toLowerCase());
    const read = (row) => ({ ...row, filter: parseSavedFilter(row.filter) });
    const balance = () => ({ requiresTry: true, dailyLimit: server.limit, remaining: server.remaining, resetAt: midnight(), godMode: server.god, upgradeAvailable: !server.god });
    return {
        async allowance() { await log("allowance"); return balance(); },
        async pictureLook() {
            await log("pictureLook");
            const look = server.look;
            if (look === "slow") await wait(3_000);
            if (look === "none") return null;
            if (look === "refused" || look === "person") return { look_id: uuid(800), kind: "refused", choices: [], refusal_reason: look === "person" ? "real_person" : null };
            const kind = look === "slow" ? "wear" : look;
            return { look_id: uuid(800), kind, noun: { wear: "hat", mask: "cat" }[kind] || null, choices: [...new Set([kind, "sticker", "filter"])] };
        },
        async create(request) {
            await log("create", { prompt: request.prompt, picture: Boolean(request.picture), cutout: request.cutout === true, kind: request.look?.kind || null, requestId: request.requestId });
            if (/nude|blood/i.test(request.prompt)) throw refusal("That filter isn't available. Try different words.", 422);
            // The same request again is the same job, and no second try.
            let jobId = [...server.jobs].find(([, job]) => job.requestId === request.requestId)?.[0];
            if (!jobId) {
                if (server.remaining <= 0) throw new DailyLimitReached(balance());
                server.remaining -= 1;
                jobId = uuid(700 + server.jobs.size);
                server.jobs.set(jobId, { requestId: request.requestId, startedAt: Date.now(), name: madeName(request.prompt) });
                keep();
            }
            if (server.lost) { server.lost = false; throw refusal("You're offline.", 0); }
            return { jobId, preview: { ...PLAIN, id: jobId, name: "Preview" }, remaining: server.remaining };
        },
        async job(jobId) {
            await answer(60);
            const job = server.jobs.get(jobId), outcome = server.outcome;
            if (!job) throw refusal("Filter generation was not found.", 404);
            const open = { status: "running", filter: null, progress: null, error: null, refusalKind: null, refusalReason: null };
            const age = server.age ?? Date.now() - job.startedAt;
            if (outcome === "pieces" && age < 12_000) {
                if (age < 3_000) return { ...open, status: "queued" };
                return { ...open, progress: { recipe: true, approved: age < 6_000 ? 0 : age < 9_000 ? 1 : 2, total: 2 } };
            }
            if (outcome === "stuck" || age < (outcome === "slow" ? 8_000 : 900)) return open;
            if (outcome === "undrawable") return { ...open, status: "ready", filter: read(server.rows.find((row) => row.filter.name === "Blue hair")).filter };
            // Its try comes back.
            if (["failed", "refused", "picture", "person", "cannotdraw"].includes(outcome) && !job.returned) { job.returned = true; server.remaining += 1; keep(); }
            if (outcome === "failed") return { ...open, status: "failed", error: "That filter could not be built. Please try again." };
            if (outcome === "cannotdraw") return { ...open, status: "failed", error: "We couldn't make that filter", failureKind: "cannot_draw" };
            if (outcome === "refused") return { ...open, status: "failed", error: "That filter isn't available. Try different words.", refusalKind: "idea" };
            if (outcome === "picture" || outcome === "person") return { ...open, status: "failed", error: "That filter isn't available. Try different words.", refusalKind: "picture", refusalReason: outcome === "person" ? "real_person" : null };
            if (!job.id) {
                const made = saved(server.next++, job.name, { ...drawn, schema_version: 12, asset_parts: [look({ look_regions: ["face", "eyes"] })] },
                    { art: "demo:butterflies", renderer: 10, minutes: 0, colors: ["#FFB8D9", "#C1468C"], listed: { mine: true, state: "listed" } }); // in Explore from the start, as on the server
                job.id = made.filter.id;
                server.rows.unshift(made);
            }
            return { ...open, status: "ready", filter: read(find(job.id)).filter };
        },
        async cancelJob(jobId) { await log("cancelJob", jobId); server.jobs.delete(jobId); server.remaining += 1; keep(); return "cancelled"; },
        async recordTryOn(jobId, durationMs) { await log("recordTryOn", { jobId, durationMs }); },
        async rename(filter, name) { await log("rename", name); const row = find(filter.id); row.filter.name = row.filter.recipe.name = name; return read(row).filter; },
        async mine() { await log("mine"); return server.rows.filter((row) => row.mine).map((row) => read(row).filter); },
        async shared(token) {
            await log("shared", token);
            const row = server.rows.find((one) => one.filter.share_url.endsWith(`/${token}`));
            if (!row) throw refusal("Filter not found", 404);
            const { filter } = read(row);
            if (!wearable(filter)) throw refusal("Update the app to use this filter.", 409);
            return filter;
        },
        async remove(filterId) { await log("remove", filterId); server.rows = server.rows.filter((row) => row.filter.id !== filterId); },
        async event(filterId, kind, where) { await log("event", { filterId, kind, where }); },
        async browse({ tab = "popular", category, search, offset = 0 } = {}) {
            await log("browse", { tab, category, search, offset });
            const words = (search || "").trim().toLowerCase();
            const rows = server.rows.filter((row) => (!row.mine || row.state === "listed") && (!category || row.category === category) && (!words || row.filter.name.toLowerCase().includes(words)));
            rows.sort(tab === "popular" ? (a, b) => b.wears - a.wears : (a, b) => b.filter.created_at.localeCompare(a.filter.created_at));
            return cut(rows, offset);
        },
        async filterPage(filterId) { await log("filterPage", filterId); const row = find(filterId); if (!row) throw refusal("That filter isn't available.", 404); return read(row); },
        async countWear(filterId) { await log("countWear", filterId); },
        async report(filterId, reason) { await log("report", { filterId, reason }); },
        async matches(prompt) { await log("matches", prompt); return server.matches ? server.rows.slice(0, 2).map(read) : []; },
        async yours({ offset = 0 } = {}) { await log("yours", { offset }); return cut(server.rows.filter((row) => row.mine), offset); },
        async shareState(filterId) { await log("shareState", filterId); const row = find(filterId); return { state: row.state, shareable: true, wears: row.wears, posts: row.posts }; },
        async shareToExplore(filterId) { await log("shareToExplore", filterId); const row = find(filterId); row.state = "listed"; return { state: "listed", shareable: true, wears: row.wears, posts: row.posts }; },
        async unshare(filterId) { await log("unshare", filterId); find(filterId).state = "none"; return { state: "none", shareable: true }; },
    };
}
