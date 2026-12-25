// A filter's link (iPhone CameraFilterDeepLinkStore, ValidChatLinkOpener): one
// opened here is kept with the account's added filters (Explore's Yours) and
// goes on in the camera. The page that reads the link and the camera are two
// places: the first keeps it (keepFilterLink) and opens the camera, which
// takes it once it runs (pendingFilterLink) and wears it (openFilterLink).
// Pure but for openFilterLink: node tests load it.
import { filterSharesKey, isFilterToken, PENDING_LIFETIME_MS, rememberFilterShare } from "../routes/deep-links.js";

const pendingKey = (userId) => `valid:camera-filter-open-v1-${String(userId).toLowerCase()}`;

/** The links this account opened or wore from Explore, newest first. */
export function sharedTokens(storage, userId) {
    if (!userId) return [];
    try {
        const tokens = JSON.parse(storage?.getItem(filterSharesKey(userId)) || "[]");
        return Array.isArray(tokens) ? tokens.filter(isFilterToken) : [];
    } catch (_) { return []; }
}

/** "Remove from camera": forgets one, keeping the others. */
export function forgetFilterShare(storage, userId, token) {
    const kept = sharedTokens(storage, userId).filter((one) => one !== token);
    try { storage?.setItem(filterSharesKey(userId), JSON.stringify(kept)); } catch (_) { /* Kept for this page only. */ }
    return kept;
}

/** The filter to wear when the camera next runs, for this account. */
export function keepFilterLink(storage, userId, token, now = Date.now()) {
    if (!userId || !isFilterToken(token)) return false;
    rememberFilterShare(storage, userId, token);
    try { storage?.setItem(pendingKey(userId), JSON.stringify({ token, savedAt: now })); return true; } catch (_) { return false; }
}

/** That filter's token, once: read, it is no longer waiting. Null for none, or one older than a day. */
export function pendingFilterLink(storage, userId, now = Date.now()) {
    if (!userId) return null;
    try {
        const saved = JSON.parse(storage?.getItem(pendingKey(userId)) || "null");
        storage?.removeItem(pendingKey(userId));
        const age = now - Number(saved?.savedAt);
        return isFilterToken(saved?.token) && age >= 0 && age < PENDING_LIFETIME_MS ? saved.token : null;
    } catch (_) { return null; }
}

/**
 * Puts a link's filter on the camera that is running. One that is gone, or
 * that this browser can't draw or put on, opens as its page, which says so.
 * @returns {Promise<"worn" | "page" | "gone">} gone: another account by then
 */
export async function openFilterLink(context, token, { onWear = () => {}, storage = globalThis.localStorage } = {}) {
    const { openFilterPage, ownerOf, wearFilter } = await import("./page.js");
    const owner = ownerOf(context);
    if (!owner || !isFilterToken(token)) return "gone";
    rememberFilterShare(storage, owner, token);
    const filter = await context.api.shared(token).catch(() => null);
    if (ownerOf(context) !== owner) return "gone";
    if (filter && await wearFilter(context, filter)) { onWear(filter); return "worn"; }
    if (ownerOf(context) !== owner) return "gone";
    openFilterPage(context, { token, from: "link", onWear });
    return "page";
}
