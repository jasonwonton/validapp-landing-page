// Whose a web push link is (the iPhone's PushTapRoute.isForAnotherAccount).
// The server adds `r` to every web push URL: the first 12 hex characters
// (lower-case) of SHA-256 over the recipient's user id string (six7 #2399).
// A link meant for another account signed in earlier on this browser must
// never take the signed-in one to its destination.

/** The `r` hint for `userId`. */
export async function recipientHint(userId) {
    const bytes = new TextEncoder().encode(String(userId ?? "").toLowerCase());
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 12);
}

/**
 * True when the link is for the signed-in account. A link whose `r` names
 * someone else is not. A link without `r` (an older server) counts as the
 * signed-in account's unless `requireHint` is set: pass it for destinations
 * that must be checked (For You's `open=` links).
 * @param {URLSearchParams} params
 * @param {string|null} userId the signed-in account
 */
export async function linkIsForSignedInAccount(params, userId, { requireHint = false } = {}) {
    if (!userId) return false;
    const hint = String(params?.get?.("r") || "").trim().toLowerCase();
    if (!hint) return !requireHint;
    if (!/^[0-9a-f]{12}$/.test(hint) || !globalThis.crypto?.subtle) return false;
    try {
        return (await recipientHint(userId)) === hint;
    } catch (_) {
        return false;
    }
}
