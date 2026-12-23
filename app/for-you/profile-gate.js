// The For You profile gate (six7 ios ViewModels/Feed/ForYouProfileGate.swift):
// "watch first, create when acting". An action that needs a For You profile
// (a like, a follow, writing a comment) asks for one first; with none, the
// setup screen opens (setup.js), and once a profile exists the action goes
// on. "Not now" drops it. Report and block never ask.
//
// Other For You code calls exactly one function:
//     if (!(await requireForYouProfile("follow"))) return;
// It resolves true when the viewer has (or just made) a For You profile, and
// false when they backed out or can't have one (watch only).
//
// index.js connects the gate once For You is created (connectProfileGate).
// The web never makes a profile by itself (no `for-you-profiles/auto`).

import { hasForYouProfile, isWatchOnly } from "./setup-model.js";

let host = null;
/** Setup already showing: every action that asks while it is up waits on it. */
let prompt = null;

/**
 * @param {object} next
 * @param {() => Promise<object|null>} next.ensureSelection the viewer's For You profile selection
 * @param {(selection: object|null|undefined) => void} next.setSelection what setup chose (undefined: read again)
 * @param {() => Promise<object>} next.setupAPI setup-api.js, loaded on first use
 * @param {() => Promise<object|null>} next.getUser the main profile (handle, bio, photo)
 * @param {() => object} next.getAPI ValidAPI or DemoAPI
 * @param {() => object|null} [next.getConfig] the signed-in /config
 */
export function connectProfileGate(next) {
    host = next;
    prompt = null;
}

/**
 * Sign-out (index.js reset): setup, Edit profile and Why separate? close with
 * their drafts, and whatever waited on setup is dropped.
 */
export function resetProfileGate() {
    prompt = null;
    globalThis.dispatchEvent?.(new CustomEvent(PROFILES_CHANGED, { detail: { reset: true } }));
    // Also every For You sheet and confirmation over it (a list's ⋯ menu, "Remove @x
    // as a follower?"): one left open must never act for the next account.
    for (const dialog of document.querySelectorAll("dialog[data-for-you-setup][open], dialog[data-for-you-edit][open], dialog.fy-setup-why[open], dialog.fy-sheet[open], dialog.ui-sheet[open]")) dialog.close();
}

/** setup-api.js for the other screens (follow lists, Edit profile); null before For You starts. */
export async function forYouSetupAPI() {
    return host?.setupAPI ? host.setupAPI() : null;
}

/**
 * Your profiles changed (made, switched, edited, deleted, a photo): the
 * header button and Manage profiles read again. `selection` (when given) is
 * the server's new choice; undefined asks For You to read it again.
 */
export const PROFILES_CHANGED = "valid:for-you-profiles";
export function profilesChanged(options = {}) {
    if (host && "selection" in options) host.setSelection(options.selection);
    // Only a confirmed switch may retain same-owner inbox totals. Creation,
    // deletion, edits, reset and an uncertain selection still invalidate them.
    const switchedTo = options.switched && options.selection?.for_you_mode === "profile" && options.selection.identity_id;
    globalThis.dispatchEvent?.(new CustomEvent(PROFILES_CHANGED, switchedTo ? { detail: { switchedTo } } : {}));
}

/** For You's screens for the other modules: open a For You profile (yours opens as yours), screens, media keys. */
export function forYouScreens() {
    return host?.screens || null;
}

/** The signed-in account's id. */
export function forYouUserId() {
    return host?.getAPI?.()?.user?.id ?? null;
}

/** The signed-in /config (for_you_follow_lists_enabled). */
export function forYouConfig() {
    return host?.getConfig?.() || {};
}

/** The viewer's selection (read once, then kept). */
export async function currentForYouSelection() {
    if (!host) return null;
    try { return await host.ensureSelection(); } catch (_) { return null; }
}

/**
 * @param {string} reason why the profile is needed ("follow", "comment", "like", ...)
 * @returns {Promise<boolean>}
 */
export async function requireForYouProfile(reason) {
    if (!host) return false;
    const selection = await currentForYouSelection();
    if (hasForYouProfile(selection)) return true;
    if (isWatchOnly(selection) || !host.setupAPI) return false;
    prompt ||= showSetup(reason).finally(() => { prompt = null; });
    return prompt;
}

/**
 * The server answered 403 `for_you_profile_required` (the profile went away
 * on another device): forget the selection, ask, and say whether to retry.
 */
export async function profileRequired(reason) {
    if (!host) return false;
    host.setSelection(undefined);
    return requireForYouProfile(reason);
}

async function showSetup(reason) {
    const current = host;
    const { openSetup } = await import("./setup.js");
    const result = await openSetup({
        reason,
        setupAPI: await current.setupAPI(),
        user: (await current.getUser?.()) || null,
        getAPI: current.getAPI,
    });
    if (host !== current || !result) return false;
    current.setSelection(result.selection || null);
    globalThis.dispatchEvent?.(new CustomEvent(PROFILES_CHANGED));
    return result.access === "profile";
}
