// Add me links, the pure part (iOS Six7Core/People/AddLinks.swift and
// ViewModels/People/AddLinkModels.swift): the username rule, the link a
// person shares, the link waiting to open, and what an opened link's
// failure says. No DOM, so every rule is a unit test.
//
// A link reaches the web app as /app/?add=<username>[&s=qr]: the server's
// validapp.lol/add/<username> page sends browsers there
// (app/utils/add_link_page.py in the backend).

export const HOST = "validapp.lol";

/** The words, as the iPhone has them (AddLinkCopy, AddLinkProfileSheet, AddLinkShareButton, MyCodeSheet). */
export const COPY = Object.freeze({
    inactive: "This link isn't active",
    inactiveDetail: "They may have turned their link off, or it was mistyped.",
    unavailableTitle: "Can't add from links",
    unavailableDetail: "Adding people by link isn't available on your account.",
    failedTitle: "Couldn't open that link",
    failedDetail: "Couldn't open that link. Try again.",
    rateLimited: "Too many tries. Wait a moment and try again.",
    tryAgain: "Try again",
    alertTitle: "Add me link",
    shareUnavailable: "Add me links aren't available on your account.",
    loadFailed: "Couldn't load your code. Try again.",
    changeFailed: "Couldn't change your link. Try again.",
    share: "Share",
    shareHint: "Shares your Add me link",
    copied: "Copied",
});

/** ValidUsername.isValid: 3–30 of a-z, 0-9, _ with single internal periods. */
export function isUsername(text) {
    const value = String(text ?? "");
    return value.length >= 3 && value.length <= 30 && /^[a-z0-9_]+(\.[a-z0-9_]+)*$/.test(value);
}

/** A link's username (any case, no @, no spaces), lowercased; null when it isn't one. */
export function linkUsername(raw) {
    const username = String(raw ?? "").toLowerCase();
    return isUsername(username) ? username : null;
}

/**
 * The link in a page's query (`?add=<username>[&s=qr]`): { username, origin }
 * or null. `origin` is how it came: "qr" for a scanned code, else "link".
 */
export function targetFromSearch(search) {
    const params = new URLSearchParams(search || "");
    if (!params.has("add")) return null;
    const username = linkUsername(params.get("add"));
    if (!username) return null;
    return { username, origin: String(params.get("s") || "").trim().toLowerCase() === "qr" ? "qr" : "link" };
}

/** The query without the link's own parameters (`add`, `s`). */
export function searchWithoutLink(search) {
    const params = new URLSearchParams(search || "");
    params.delete("add");
    params.delete("s");
    const text = params.toString();
    return text ? `?${text}` : "";
}

/** AddLinkTarget.shareURL: https://validapp.lol/add/<username>. */
export function shareURL(username) {
    const value = linkUsername(username);
    return value ? `https://${HOST}/add/${value}` : null;
}

/**
 * AddLinkAvailability.showsMyCode: the Share button shows while add links are
 * on and the account is 13 or older by birth date (no birth date: shown, the
 * server's `available` decides).
 */
export function showsShare({ addLinksEnabled, dateOfBirth, now = new Date() }) {
    if (!addLinksEnabled) return false;
    if (!dateOfBirth) return true;
    const born = new Date(`${String(dateOfBirth).slice(0, 10)}T00:00:00`);
    if (Number.isNaN(born.getTime())) return true;
    let age = now.getFullYear() - born.getFullYear();
    if (now.getMonth() < born.getMonth() || (now.getMonth() === born.getMonth() && now.getDate() < born.getDate())) age--;
    return age >= 13;
}

/**
 * AddLinkProfileModel.state(for:): what an opened link's error shows.
 * "inactive" (not found, off, under 13, blocked: one answer), "unavailable"
 * (this account can't add people) or { failed: message }.
 */
export function stateForError(error) {
    const code = error?.detail?.code;
    if (code === "add_link_not_found" || code === "people_not_found") return { kind: "inactive" };
    if (code === "people_adding_unavailable" || code === "people_parent_session_read_only") return { kind: "unavailable" };
    switch (error?.status) {
        case 404: return { kind: "inactive" };
        case 403: return { kind: "unavailable" };
        case 429: return { kind: "failed", message: COPY.rateLimited };
        default: return { kind: "failed", message: COPY.failedDetail };
    }
}

// MARK: - The link waiting to open (PendingAddLinkStore)

export const PENDING_KEY = "valid:addLink.pending.v1";
export const PENDING_LIFETIME_MS = 24 * 60 * 60 * 1000;

/** Remember the latest link (a newer one replaces it). */
export function savePending(storage, target, now = Date.now()) {
    if (!target?.username) return;
    try { storage?.setItem(PENDING_KEY, JSON.stringify({ username: target.username, origin: target.origin === "qr" ? "qr" : "link", savedAt: now })); }
    catch (_) { /* Without storage the link still opens in this page. */ }
}

/** The link still waiting, or null (none, unreadable or older than a day, which is then dropped). */
export function readPending(storage, now = Date.now()) {
    let raw = null;
    try { raw = storage?.getItem(PENDING_KEY); } catch (_) { return null; }
    if (!raw) return null;
    try {
        const saved = JSON.parse(raw);
        const username = linkUsername(saved?.username);
        const age = now - Number(saved?.savedAt);
        if (username && Number.isFinite(age) && age >= 0 && age < PENDING_LIFETIME_MS) {
            return { username, origin: saved.origin === "qr" ? "qr" : "link" };
        }
    } catch (_) { /* Unreadable: dropped below. */ }
    clearPending(storage);
    return null;
}

export function clearPending(storage) {
    try { storage?.removeItem(PENDING_KEY); } catch (_) { /* Nothing kept. */ }
}

export const sameTarget = (a, b) => Boolean(a && b && a.username === b.username && a.origin === b.origin);
