// Your For You profile in the For You header, and the profile switcher
// (six7 ios Views/Feed/ForYou/ForYouProfileSwitcher.swift
// ForYouHeaderProfileButton and ForYouProfileSwitcherSheet; FeedModeSwitch.swift
// FeedModeHeader). The button sits first in the header's end slot (before
// Search): the active profile's photo, which opens your profile, or Create
// profile when the account has none; never for watch only. The switcher:
// each profile with its photo and handle, the active one checked, a tap
// makes it active; a pencil edits it; Create profile while fewer than five;
// Manage profiles.

import { askFriends } from "./friend-ask.js";
import { ICONS, esc, onAvatarError } from "./view.js";
import { onProfileDismiss } from "./profile-detail.js";
import { rememberedChatAccount, rememberChatAccount } from "../chat/active-account.js";
import {
    PROFILES_CHANGED, forYouConfig, forYouUserId, currentForYouSelection, forYouScreens, forYouSetupAPI, profilesChanged, requireForYouProfile,
} from "./profile-gate.js";
import { MAX_PROFILES, SETUP_COPY, hasForYouProfile, isWatchOnly, refusalMessage } from "./setup-model.js";

export const SWITCHER_COPY = {
    title: "For You profiles",
    done: "Done",
    create: "Create profile",
    manage: "Manage profiles",
    switchFailed: "Couldn’t switch profiles. Try again.",
    yours: (handle) => `Your For You profile @${handle}`,
    edit: (handle) => `Edit @${handle}`,
};

const svg = (body) => `<svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
const SWITCHER_ICONS = {
    // SF Symbol person.crop.circle.badge.plus
    createProfile: svg('<circle cx="10.5" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="10.5" cy="10" r="3" fill="currentColor"/><path d="M5.2 17.8c1.3-2.1 3.1-3.1 5.3-3.1s4 1 5.3 3.1" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="18.5" cy="5.5" r="4.6" fill="currentColor"/><path d="M18.5 3.3v4.4M16.3 5.5h4.4" stroke="var(--fy-badge-ink, #fff)" stroke-width="1.8" stroke-linecap="round"/>'),
    pencil: svg('<path d="m4 20 1-4.2L15.6 5.2a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.2 19 4 20Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="m13.8 7 3.2 3.2" stroke="currentColor" stroke-width="2"/>'),
    plus: svg('<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/>'),
    sliders: svg('<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 5h10m4 0h4M3 12h3m4 0h11M3 19h10m4 0h4"/><circle cx="15" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="15" cy="19" r="2"/></g>'),
};

let stylesheet = null;
function ensureStyles() {
    stylesheet ||= new Promise((resolve) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL("./profile-switcher.css", import.meta.url).href;
        link.dataset.forYouSwitcherStyles = "";
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
        document.head.append(link);
    });
    return stylesheet;
}

export { ensureStyles as ensureSwitcherStyles };

const listOf = (value) => (Array.isArray(value) ? value : value?.identities || []).slice().sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));

/**
 * The account's profiles and the active one, read once and again after a
 * change (PROFILES_CHANGED). Photos are read once per `avatar_version`.
 */
const store = {
    selection: undefined,
    profiles: [],
    avatars: new Map(), // id -> { key, url }
    loading: null,
    generation: 0,
    async load() {
        const generation = ++store.generation;
        const run = (async () => {
            const owner = forYouUserId();
            const remembered = rememberedChatAccount(owner);
            const selection = await currentForYouSelection();
            let profiles = [], confirmed = false;
            if (selection && !isWatchOnly(selection)) {
                const setupAPI = await forYouSetupAPI();
                const result = await setupAPI?.profiles().catch(() => null);
                confirmed = Array.isArray(result) || Array.isArray(result?.identities);
                profiles = listOf(result);
            }
            if (generation !== store.generation || owner !== forYouUserId()) return;
            // A failed list is not a deletion. Another tab can also pick a
            // newer profile while this request is outstanding.
            if (remembered && (confirmed || isWatchOnly(selection)) && !profiles.some(p => p.id === remembered)
                && rememberedChatAccount(owner) === remembered) rememberChatAccount(owner, null);
            store.selection = selection;
            store.profiles = profiles;
        })();
        store.loading = run;
        // A newer read started meanwhile: wait for that one, never an older answer.
        let current = run;
        await current.catch(() => null);
        while (store.loading !== current) {
            current = store.loading;
            await current.catch(() => null);
        }
    },
    active() {
        return hasForYouProfile(store.selection) ? store.profiles.find((item) => item.id === store.selection.identity_id) || null : null;
    },
    async avatar(identity) {
        if (!identity || identity.has_avatar === false) return null;
        const key = `${identity.id}|${identity.avatar_version || ""}`;
        const kept = store.avatars.get(identity.id);
        if (kept?.key === key) return kept.url;
        const generation = store.generation;
        const setupAPI = await forYouSetupAPI();
        if (generation !== store.generation) return null;
        const url = await setupAPI?.avatar(identity.id).catch(() => null);
        if (generation !== store.generation) {
            if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
            return null;
        }
        if (kept?.url?.startsWith("blob:")) URL.revokeObjectURL(kept.url);
        store.avatars.set(identity.id, { key, url });
        return url;
    },
    reset() {
        store.generation += 1;
        store.selection = undefined;
        store.profiles = [];
        for (const { url } of store.avatars.values()) if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
        store.avatars.clear();
    },
};

export function switcherStore() { return store; }

// A dismissal is a device preference, like ForYouAutoProfileCardStore.
// Never infer an automatic name from its spelling or create an identity here.
const dismissed = new Set();
const dismissalKey = id => "valid:forYou.autoProfileCard.dismissed:" + id;
function dismissedHere(id) {
    if (dismissed.has(id)) return true;
    try { return localStorage.getItem(dismissalKey(id)) === "1"; } catch { return false; }
}

function syncBannerImport(card) {
    if (!card) return;
    const button = card.querySelector("[data-auto-import]");
    if (forYouConfig().for_you_tiktok_import_enabled !== true) button?.remove();
    else if (!button) card.querySelector("[data-auto-dismiss]").insertAdjacentHTML("beforebegin",
        '<button type="button" aria-label="Use my TikTok" data-auto-import>Use my TikTok</button>');
}

function autoProfileBanner(layer, api, enabled, identity, onDismiss) {
    if (!identity?.auto_named || dismissedHere(identity.id) || !enabled()) return null;
    const owner = api.userId();
    const card = document.createElement("div");
    card.className = "fy-auto-profile";
    card.dataset.fyAutoProfile = "";
    const allowImport = () => forYouConfig().for_you_tiktok_import_enabled === true;
    card.innerHTML = `<span class="fy-auto-avatar">${ICONS.person}</span>
        <span class="fy-auto-name"><span>You’re <strong>@${esc(identity.username.slice(0, -4))}</strong></span><strong>${esc(identity.username.slice(-4))}</strong></span>
        <button type="button" aria-label="Edit" data-auto-edit>Edit</button>
        <button type="button" data-auto-dismiss aria-label="Dismiss">×</button>`;
    syncBannerImport(card);
    layer.querySelector(".fy-header").append(card);
    const active = () => enabled() && owner === api.userId() && identity.id === store.active()?.id;
    const current = () => card.isConnected && active();
    card.addEventListener("click", async event => {
        const action = event.target.closest("button");
        if (!action || !current() || card.inert) return;
        if (action.hasAttribute("data-auto-dismiss")) {
            dismissed.add(identity.id);
            try { localStorage.setItem(dismissalKey(identity.id), "1"); } catch { /* Session-only in private browsing. */ }
            card.remove();
            onDismiss();
            return;
        }
        card.inert = true;
        try {
            if (action.hasAttribute("data-auto-edit")) {
                const { openProfileEditor, editorImport } = await import("./profile-edit.js");
                const setupAPI = await forYouSetupAPI();
                if (!current() || !setupAPI) return;
                const saved = await openProfileEditor({ identity, setupAPI, ...editorImport(identity, setupAPI, active) });
                if (saved && active()) profilesChanged();
            } else {
                const { importTikTok } = await import("./tiktok-import.js");
                const available = () => current() && allowImport();
                if (available() && await importTikTok({ api, identity, current: available }) && available()) profilesChanged();
            }
        } finally { card.inert = false; }
    });
    return card;
}

/** The header's profile slot: first in the For You layer's `[data-fy-header-end]`. */
export async function mountHeaderProfile(layer, api, enabled) {
    await ensureStyles();
    const slot = layer.querySelector("[data-fy-header-end]");
    if (!slot) return;
    layer.querySelector(".fy-header").addEventListener("error", onAvatarError, true);
    // A header too narrow for its buttons puts the switch on its own line
    // (profile-switcher.css): the posts under it move down by what it grew.
    const row = layer.querySelector(".fy-header-row");
    if (row && typeof ResizeObserver === "function") {
        new ResizeObserver(([{ contentRect }]) => {
            // Both dimensions must be in layout pixels. At 150% zoom Firefox
            // reports a 44px button as 66px in getBoundingClientRect().
            const compact = contentRect.width < 300;
            if (compact !== row.classList.contains("is-compact")) {
                // Changing the row's height inside the observer would cause a
                // resize loop. Measure the resulting height on the next pass.
                requestAnimationFrame(() => row.classList.toggle("is-compact", compact));
            }
            const extra = Math.max(0, Math.round(contentRect.height - 44));
            if (extra > 1) layer.style.setProperty("--fy-header-extra", `${extra}px`);
            else layer.style.removeProperty("--fy-header-extra");
        }).observe(row);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "fy-header-profile";
    button.dataset.fyHeaderProfile = "";
    button.hidden = true;
    slot.prepend(button);
    let drawn = 0;

    async function draw() {
        const mine = ++drawn;
        layer.querySelector("[data-fy-auto-profile]")?.remove();
        layer.querySelector("[data-fy-friend-ask]")?.remove();
        await store.load();
        if (mine !== drawn) return;
        if (!store.selection || isWatchOnly(store.selection)) {
            button.hidden = true;
            return;
        }
        const active = store.active();
        button.hidden = false;
        button.setAttribute("aria-label", active ? SWITCHER_COPY.yours(active.username) : SWITCHER_COPY.create);
        if (!active) {
            button.innerHTML = `<span class="fy-header-profile-create">${SWITCHER_ICONS.createProfile}</span>`;
            return;
        }
        button.innerHTML = `<span class="fy-header-profile-photo" aria-hidden="true">${ICONS.person}</span>`;
        const owner = api.userId();
        const sameSession = api.shareSession(owner);
        const current = () => mine === drawn && enabled() && sameSession() && active.id === store.active()?.id;
        const ask = () => {
            if (current()) void askFriends(layer.querySelector(".fy-header"), active, current).catch(() => {});
        };
        const card = autoProfileBanner(layer, api, enabled, active, ask);
        if (!card) ask();
        const url = await store.avatar(active);
        if (mine !== drawn) return;
        const photo = url ? `<img data-fy-avatar src="${esc(url)}" alt="" decoding="async">` : ICONS.person;
        const avatar = layer.querySelector(".fy-header .fy-auto-avatar");
        if (avatar && url) avatar.innerHTML = photo;
        button.querySelector(".fy-header-profile-photo").innerHTML = photo;
    }

    button.addEventListener("click", async () => {
        const active = store.active();
        if (active) return openMyProfile(active);
        // Create profile: setup with nothing waiting (ForYouProfileGate.requestSetup).
        await requireForYouProfile("header");
        return undefined;
    });
    globalThis.addEventListener("valid:config-refreshed", () => syncBannerImport(layer.querySelector("[data-fy-auto-profile]")));
    globalThis.addEventListener(PROFILES_CHANGED, (event) => {
        if (event.detail?.reset) store.reset();
        void draw();
    });
    void draw();
}

/** The main profile uses the same identities, selection and setup as the player. */
export async function mountProfileSwitch(slot, enabled) {
    if (store.loading) await store.loading;
    else await store.load();
    const current = () => slot.isConnected && enabled() && store.selection && !isWatchOnly(store.selection);
    if (!current()) return;
    const button = slot.querySelector("button");
    if (store.profiles.length > 1) button.setAttribute("aria-haspopup", "dialog");
    else if (!store.active() && !store.selection.identity_id) button.textContent = "For You +";
    slot.hidden = false;
    button.addEventListener("click", async () => {
        if (button.disabled || !current()) return;
        button.disabled = true;
        try {
            if (store.profiles.length > 1) {
                if (!(await openSwitcher())) return;
            } else if (!store.active() && !(await requireForYouProfile("header"))) return;
            if (!current()) return;
            if (!store.active() || store.profiles.length > 1) await store.load();
            const active = store.active();
            if (current() && active) await openMyProfile(active);
        } finally {
            button.disabled = false;
        }
    });
}

/** Your active profile's page (ForYouMyProfileScreen): its title opens the switcher. */
export function openMyProfile(identity) {
    return forYouScreens()?.openProfile({
        user_id: identity.id, identity_kind: "alt", username: identity.username, has_avatar: identity.has_avatar,
        is_mine: true, fromHeader: true,
    });
}

// A dismissed picker may still have a selection in flight. Only the
// latest explicit choice can supply the answer for this session.
let choiceVersion = 0;
globalThis.addEventListener?.(PROFILES_CHANGED, () => choiceVersion++);

/** The switcher sheet (ForYouProfileSwitcherSheet). */
export async function openSwitcher({ onImport = null, isCurrent = null, chats = null } = {}) {
    const userId = forYouUserId();
    const host = forYouScreens();
    const account = host?.getAPI();
    const session = account?.sessionRevision;
    const sameSession = () => userId && userId === forYouUserId() && host === forYouScreens()
        && account === host?.getAPI() && session === account?.sessionRevision;
    const allowed = () => sameSession() && (!chats || host?.chatEnabled());
    if (!allowed()) return false;
    const { avatarImage, ensureSetupStyles, noticeMarkup } = await import("./setup.js");
    await Promise.all([ensureStyles(), ensureSetupStyles(), store.load()]);
    if (!allowed() || isCurrent?.() === false || !store.selection || isWatchOnly(store.selection)
        || document.querySelector("dialog[data-for-you-switcher][open]")) return false;
    if (chats && !store.active()) throw new Error(SETUP_COPY.loadFailed);
    const state = { activating: null, editing: false, error: null };
    const dialog = document.createElement("dialog");
    const canChoose = () => dialog.open && allowed() && isCurrent?.(dialog) !== false;
    dialog.className = "ui-sheet fy-sheet fy-switcher";
    dialog.setAttribute("aria-labelledby", "fySwitcherTitle");
    dialog.dataset.forYouSwitcher = "";
    if (chats) dialog.dataset.chatPicker = "";
    const body = document.createElement("div");
    body.className = "fy-sheet-body fy-switcher-body";
    dialog.append(body);

    let unread, revision = 0;
    function updateBadges() {
        const turn = ++revision;
        unread?.stop();
        if (!dialog.open || !store.active() || !forYouScreens()?.chatEnabled?.()) return;
        void import("../for-you-chat/unread.js").then(({ watchProfiles, badge }) => {
            if (turn !== revision || !dialog.open || !allowed() || !store.active()) return;
            if (chats) badge(body.querySelector("[data-switcher-main]"), chats.unread);
            const targets = new Map([...body.querySelectorAll("[data-switcher-use]")].map(el => [el.dataset.switcherUse, el]));
            unread = watchProfiles(targets, () => dialog.open && !body.inert);
        }).catch(() => {});
    }
    function render() {
        const active = store.active();
        const main = chats ? `<li class="fy-switcher-row">
                <button class="fy-switcher-use" type="button" data-switcher-main data-haptic="selection" aria-pressed="${!chats.currentId}"${state.activating ? " disabled" : ""}>
                    ${avatarImage(chats.photo, 44)}<span class="fy-switcher-handle">${esc(chats.main)}<small>Your chats</small></span>
                    ${chats.currentId ? "" : `<span class="fy-switcher-check">${ICONS.check}</span>`}
                </button></li><li><h3>${esc(SWITCHER_COPY.title)}</h3></li>` : "";
        const rows = store.profiles.map((identity) => {
            const isActive = (chats ? chats.currentId : active?.id) === identity.id;
            return `<li class="fy-switcher-row">
                <button class="fy-switcher-use" type="button" data-switcher-use="${esc(identity.id)}" data-haptic="${isActive ? "manual" : "selection"}" aria-pressed="${isActive}"${state.activating ? " disabled" : ""}>
                    ${avatarImage(null, 44)}
                    <span class="fy-switcher-handle">@${esc(identity.username)}${chats ? '<span class="fy-title-tag">For You</span>' : ""}</span>
                    ${state.activating === identity.id ? '<span class="fy-setup-spinner" aria-hidden="true"></span>' : isActive ? `<span class="fy-switcher-check">${ICONS.check}</span>` : ""}
                </button>
                ${chats ? "" : `<button class="fy-switcher-edit" type="button" data-switcher-edit="${esc(identity.id)}" aria-label="${esc(SWITCHER_COPY.edit(identity.username))}">${SWITCHER_ICONS.pencil}</button>`}
            </li>`;
        }).join("");
        body.innerHTML = `<span class="fy-grabber" aria-hidden="true"></span>
            <div class="fy-switcher-bar"><button class="fy-setup-text-button" type="button" data-switcher="done">${esc(SWITCHER_COPY.done)}</button></div>
            <h2 id="fySwitcherTitle" class="fy-switcher-title">${chats ? "Chats" : esc(SWITCHER_COPY.title)}</h2>
            <ul class="fy-switcher-list">${main}${rows}</ul>
            ${noticeMarkup(state.error)}
            ${!chats && store.profiles.length < MAX_PROFILES ? `<button class="fy-switcher-action" type="button" data-switcher="create"><span class="fy-switcher-action-icon">${SWITCHER_ICONS.plus}</span><span>${esc(SWITCHER_COPY.create)}</span></button>` : ""}
            ${chats ? "" : `<button class="fy-switcher-action" type="button" data-switcher="manage"><span class="fy-switcher-action-icon">${SWITCHER_ICONS.sliders}</span><span>${esc(SWITCHER_COPY.manage)}</span></button>`}`;
        updateBadges();
        // A late avatar must not replace the button under a finger, reset the
        // scroll position, or take keyboard focus away from another row.
        for (const identity of store.profiles) {
            const slot = body.querySelector(`[data-switcher-use="${CSS.escape(identity.id)}"] .fy-setup-avatar`);
            void store.avatar(identity).then((url) => {
                if (url && slot?.isConnected && dialog.open) slot.outerHTML = avatarImage(url, 44);
            });
        }
    }

    async function editProfile(id) {
        if (state.editing || state.activating) return;
        state.editing = true;
        body.inert = true;
        state.error = null;
        try {
            const { openProfileEditor, editorImport } = await import("./profile-edit.js");
            const setupAPI = await forYouSetupAPI();
            const identity = store.profiles.find((item) => item.id === id);
            if (!dialog.open || userId !== forYouUserId() || !setupAPI || !identity) return;
            const saved = await openProfileEditor({
                identity, setupAPI,
                ...editorImport(identity, setupAPI, () => dialog.open && store.active()?.id === id, onImport),
            });
            if (!dialog.open || userId !== forYouUserId()) return;
            // Photo and privacy changes save independently of the text fields.
            // The header may already be refreshing the store after a text save.
            const previousLoad = store.loading;
            if (saved) profilesChanged();
            if (store.loading === previousLoad) await store.load();
            else await store.loading;
        } catch {
            state.error = SETUP_COPY.loadFailed;
        } finally {
            state.editing = false;
            body.inert = false;
        }
        if (!dialog.open || userId !== forYouUserId()) return;
        if (!store.selection || isWatchOnly(store.selection)) return dialog.close();
        render();
        body.querySelector(`[data-switcher-edit="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    }

    let picked = false;
    async function activate(identity) {
        if (state.activating) return;
        const previous = store.active()?.id;
        if (!chats && previous === identity.id) {
            rememberChatAccount(userId, identity.id);
            picked = true;
            return dialog.close();
        }
        const route = location.href;
        const turn = ++choiceVersion;
        state.activating = identity.id;
        state.error = null;
        render();
        try {
            const setupAPI = await forYouSetupAPI();
            if (!canChoose() || turn !== choiceVersion) return dialog.close();
            let answer;
            try {
                answer = await setupAPI.select(identity.id);
            } catch (error) {
                // A lost response can still mean the server is acting as the new profile.
                if (!sameSession() || turn !== choiceVersion) return dialog.close();
                answer = await setupAPI.selection().catch(() => null);
                if (!sameSession() || turn !== choiceVersion) return dialog.close();
                if (!hasForYouProfile(answer) || answer.identity_id !== identity.id) {
                    // Publishing an unchanged choice would dismiss the still-valid inbox.
                    if (!hasForYouProfile(answer) || answer.identity_id !== previous) {
                        profilesChanged({ selection: answer ?? undefined });
                    }
                    throw error;
                }
            }
            if (!sameSession() || turn !== choiceVersion) return dialog.close();
            if (!hasForYouProfile(answer) || answer.identity_id !== identity.id) throw new Error();
            // Back or backgrounding cancels navigation, not a committed server change.
            if (route === location.href && canChoose() && !document.hidden) {
                rememberChatAccount(userId, identity.id);
                picked = chats ? identity.id : true;
            }
            dialog.close();
            // Re-selecting this inbox may supersede an in-flight change.
            // Its server write matters, but its mounted room is still valid.
            if (!chats || previous !== identity.id) profilesChanged({ selection: answer, switched: true });
            return;
        } catch (error) {
            if (!canChoose()) return dialog.close();
            state.error = refusalMessage(error) || SWITCHER_COPY.switchFailed;
        }
        state.activating = null;
        render();
        return undefined;
    }

    const dismiss = () => dialog.close();
    const checkAccess = () => { if (!canChoose()) dismiss(); };
    if (chats) {
        window.addEventListener(PROFILES_CHANGED, dismiss);
        window.addEventListener("valid:config-refreshed", checkAccess);
    }
    let next = null;
    dialog.addEventListener("click", (event) => {
        if (!canChoose()) return dialog.close();
        if (state.editing || state.activating) return;
        if (event.target === dialog) return dialog.close();
        if (chats && event.target.closest("[data-switcher-main]")) {
            rememberChatAccount(userId, null);
            picked = null;
            return dialog.close();
        }
        const use = event.target.closest("[data-switcher-use]");
        if (use) {
            const identity = store.profiles.find((item) => item.id === use.dataset.switcherUse);
            return identity ? activate(identity) : undefined;
        }
        const edit = event.target.closest("[data-switcher-edit]");
        if (edit) return editProfile(edit.dataset.switcherEdit);
        const action = event.target.closest("[data-switcher]")?.dataset.switcher;
        if (action === "done") return dialog.close();
        if (action === "create" || action === "manage") {
            next = { manage: true, create: action === "create" };
            return dialog.close();
        }
        return undefined;
    });
    const closed = new Promise((resolve) => onProfileDismiss(dialog, () => { dialog.remove(); resolve(); }));
    document.body.append(dialog);
    render();
    dialog.showModal();
    updateBadges();
    dialog.querySelector("[data-switcher=done]").focus({ preventScroll: true });
    await closed;
    window.removeEventListener(PROFILES_CHANGED, dismiss);
    window.removeEventListener("valid:config-refreshed", checkAccess);
    unread?.stop();
    if (next?.manage && userId === forYouUserId()) {
        const { openManageProfiles } = await import("./profiles-manage.js");
        await openManageProfiles({ startsCreating: next.create, onImport });
    }
    return picked;
}

