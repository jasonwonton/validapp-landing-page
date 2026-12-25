// Shared links opened in the web app (iOS DeepLinkRouter / RootModel.openPendingSharedContent).
//
// The server's share pages send a browser to /app/?<kind>=<value>:
//   ?poll=<token>     validapp.lol/p|poll/<token>   → the poll's detail (GET /polls/shared/{token})
//   ?tbh=<token>      validapp.lol/t|tbh/<token>    → the TBH as this viewer sees it (GET /tbhs/shared/{token})
//   ?profile=<uuid>   validapp.lol/u|profile/<id>   → the For You profile
//   ?post=<uuid>[&s=] validapp.lol/v|post/<id>      → the For You post (s = the share's token)
//   ?filter=<token>   validapp.lol/f|filter/<token> → kept for the camera's filters (CameraFilterDeepLinkStore),
//                                                    and worn there at once where Make a Filter is on (filters/link.js)
//   ?race=<uuid>[&game=] validapp.lol/race/<id>     → a live game, straight in that race (race/link.js; no game = Late Bell)
// A link is read once and taken out of the URL at once. A signed-out visitor's
// link waits (a day at most) and opens for the account that signs in next; a
// sign-out forgets it, so it never opens for a later account on this browser.
// No DOM here beyond what callers pass in.

export const PENDING_KEY = "valid:sharedLink.pending.v1";
export const PENDING_LIFETIME_MS = 24 * 60 * 60 * 1000;
export const LINK_PARAMS = Object.freeze(["poll", "tbh", "profile", "post", "filter", "race", "game", "s"]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// PollDeepLinkTarget / TbhDeepLinkTarget take any path segment; the web keeps to URL-safe tokens.
const TOKEN = /^[A-Za-z0-9_-]{8,64}$/;
// CameraFilterDeepLinkStore.token(from:): 12–64 letters, digits, - or _.
const FILTER_TOKEN = /^[A-Za-z0-9_-]{12,64}$/;
// ForYouShareToken.isValid: 8–32 base64url characters.
const SHARE_TOKEN = /^[A-Za-z0-9_-]{8,32}$/;

/** The game a race's link names: Late Bell for one that names none, null for a name that can't be one of our games. */
function raceGame(params) {
    const names = params.getAll("game");
    if (!names.length) return "late-bell";
    return names.length === 1 && /^[a-z0-9][a-z0-9-]{0,59}$/.test(names[0]) && !names[0].startsWith("studio-") ? names[0] : null;
}

/** The link in a page's query, or null. One link at a time, in DeepLinkTarget's order. */
export function linkFromSearch(search) {
    const params = new URLSearchParams(search || "");
    const value = (name) => String(params.get(name) || "").trim();
    if (TOKEN.test(value("poll"))) return { kind: "poll", value: value("poll") };
    if (TOKEN.test(value("tbh"))) return { kind: "tbh", value: value("tbh") };
    if (FILTER_TOKEN.test(value("filter"))) return { kind: "filter", value: value("filter") };
    if (UUID.test(value("post"))) {
        const shareToken = SHARE_TOKEN.test(value("s")) ? value("s") : null;
        return { kind: "post", value: value("post").toLowerCase(), ...(shareToken ? { shareToken } : {}) };
    }
    if (UUID.test(value("profile"))) return { kind: "profile", value: value("profile").toLowerCase() };
    if (UUID.test(value("race"))) {
        const game = raceGame(params);
        return game && { kind: "race", value: value("race").toLowerCase(), ...(game !== "late-bell" && { game }) };
    }
    return null;
}

/** Whether the query names any link parameter (valid or not): it is taken out either way. */
export function hasLinkParams(search) {
    const params = new URLSearchParams(search || "");
    return ["poll", "tbh", "profile", "post", "filter", "race"].some((name) => params.has(name));
}

/** The query without the link's parameters. */
export function searchWithoutLink(search) {
    const params = new URLSearchParams(search || "");
    for (const name of LINK_PARAMS) params.delete(name);
    const text = params.toString();
    return text ? `?${text}` : "";
}

export function savePending(storage, link, now = Date.now()) {
    if (!link?.kind) return;
    try { storage?.setItem(PENDING_KEY, JSON.stringify({ ...link, savedAt: now })); }
    catch (_) { /* Without storage the link still opens in this page. */ }
}

/** The link still waiting, or null (none, unreadable or older than a day, which is then dropped). */
export function readPending(storage, now = Date.now()) {
    let raw = null;
    try { raw = storage?.getItem(PENDING_KEY); } catch (_) { return null; }
    if (!raw) return null;
    try {
        const saved = JSON.parse(raw);
        const age = now - Number(saved?.savedAt);
        const query = new URLSearchParams({ [saved?.kind]: saved?.value, ...(saved?.shareToken ? { s: saved.shareToken } : {}), ...(saved?.game ? { game: saved.game } : {}) });
        const link = linkFromSearch(`?${query}`);
        if (link && link.kind === saved.kind && Number.isFinite(age) && age >= 0 && age < PENDING_LIFETIME_MS) return link;
    } catch (_) { /* Unreadable: dropped below. */ }
    clearPending(storage);
    return null;
}

export function clearPending(storage) {
    try { storage?.removeItem(PENDING_KEY); } catch (_) { /* Nothing kept. */ }
}

/** CameraFilterDeepLinkStore's per-account list: newest first, at most 12. */
export function filterSharesKey(userId) {
    return `valid:camera-filter-shares-v2-${String(userId).toLowerCase()}`;
}

export const isFilterToken = (token) => FILTER_TOKEN.test(String(token || ""));

export function rememberFilterShare(storage, userId, token) {
    if (!userId || !isFilterToken(token)) return [];
    let tokens = [];
    try { tokens = JSON.parse(storage?.getItem(filterSharesKey(userId)) || "[]"); } catch (_) { tokens = []; }
    const next = [token, ...(Array.isArray(tokens) ? tokens : []).filter((item) => item !== token)].slice(0, 12);
    try { storage?.setItem(filterSharesKey(userId), JSON.stringify(next)); } catch (_) { /* Kept for this page only. */ }
    return next;
}

/**
 * Opens a link for the signed-in account. Each failure is quiet, as on the
 * iPhone (RootModel logs it and the link is finished), except where the
 * screen it hands to says so itself.
 * @param {{kind: string, value: string, shareToken?: string, game?: string}} link
 * @param {object} context
 * @param {object} context.api ValidAPI (resolveSharedPoll, resolveSharedTbh, reportPostShareOpen)
 * @param {() => string|null} context.userId the signed-in account
 * @param {(href: string) => Promise<void>} context.route the app's in-app router (routeToAppURL)
 * @param {(postId: string, shareToken?: string) => (boolean|Promise<boolean>)} [context.openForYouPost]
 * @param {(identityId: string) => (boolean|Promise<boolean>)} [context.openForYouProfile]
 * @param {(token: string) => (void|Promise<void>)} [context.openFilter] opens the camera wearing it (only where
 *   Make a Filter is on); without it the link is kept, and nothing opens
 * @param {(race: string, about: { game?: string }) => Promise<void>} [context.openRace]
 * @param {Storage} [context.storage]
 * @returns {Promise<"opened"|"gone"|"retry">} opened; gone (no such link, or nothing to open it with); retry (a failed read: kept for the next sign-in or start)
 */
export async function openLink(link, { api, userId, route, openForYouPost, openForYouProfile, openFilter, openRace, storage }) {
    const owner = userId();
    if (!link || !owner) return "retry";
    const stillOwner = () => userId() === owner;
    try {
        if (link.kind === "poll") {
            const resolution = await api.resolveSharedPoll(link.value);
            if (!stillOwner()) return "retry";
            if (!resolution?.question_answer_id) return "gone";
            await route(`/app/?tab=feed&notification=feed_item&question_answer_id=${encodeURIComponent(resolution.question_answer_id)}`);
            return "opened";
        }
        if (link.kind === "tbh") {
            const resolution = await api.resolveSharedTbh(link.value);
            if (!stillOwner()) return "retry";
            if (!resolution?.tbh_response_id) return "gone";
            await route(`/app/?tab=feed&notification=tbh_response&tbh_response_id=${encodeURIComponent(resolution.tbh_response_id)}`);
            return "opened";
        }
        if (link.kind === "filter") {
            rememberFilterShare(storage, owner, link.value);
            // Kept already: a camera that can't open now doesn't lose it.
            if (openFilter) await (async () => openFilter(link.value))().catch(() => {});
            return "opened";
        }
        if (link.kind === "post") {
            // ForYouShareOpens.report: a shared link with its share token, opened signed in.
            if (link.shareToken) void api.reportPostShareOpen?.(link.shareToken, link.value)?.catch?.(() => null);
            return (await openForYouPost?.(link.value, link.shareToken)) ? "opened" : "gone";
        }
        if (link.kind === "race") { await openRace?.(link.value, { game: link.game }); return "opened"; }
        if (link.kind === "profile") return (await openForYouProfile?.(link.value)) ? "opened" : "gone";
    } catch (error) {
        // RootModel logs it and keeps the link; a link the server doesn't know (400/404) is gone.
        const status = Number(error?.status);
        return status === 400 || status === 404 || status === 422 ? "gone" : "retry";
    }
    return "gone";
}
