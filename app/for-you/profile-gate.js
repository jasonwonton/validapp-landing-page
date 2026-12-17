// The For You profile gate (six7 ios ForYouProfileGate): an action that needs
// a For You profile (Follow, writing a comment, ...) asks for one first. With
// no profile the setup screen opens; on success the action continues.
//
// Other For You code calls exactly one function:
//     if (!(await requireForYouProfile("follow"))) return;
// It resolves true when the viewer has (or just made) a For You profile and
// false when they backed out or can't have one (watch-only).
//
// index.js connects the gate once For You is created (connectProfileGate).

let host = null;

/**
 * @param {object} next
 * @param {() => Promise<object|null>} next.ensureSelection the viewer's For You profile selection
 * @param {(reason: string) => Promise<boolean>} [next.openSetup] shows the setup; true once a profile exists
 */
export function connectProfileGate(next) {
    host = next;
}

function hasProfile(selection) {
    return Boolean(selection?.identity_id) && (!selection.for_you_mode || selection.for_you_mode === "profile");
}

/**
 * @param {string} reason why the profile is needed ("follow", "comment", "like", ...)
 * @returns {Promise<boolean>}
 */
export async function requireForYouProfile(reason) {
    if (!host) return false;
    let selection = null;
    try { selection = await host.ensureSelection(); } catch (_) { selection = null; }
    if (hasProfile(selection)) return true;
    if (selection?.for_you_mode && selection.for_you_mode !== "profile") return false;
    if (!host.openSetup) return false;
    return Boolean(await host.openSetup(reason));
}
