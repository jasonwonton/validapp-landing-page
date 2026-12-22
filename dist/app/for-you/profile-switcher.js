// Your For You profile in the For You header, and the profile switcher
// (six7 ios Views/Feed/ForYou/ForYouProfileSwitcher.swift
// ForYouHeaderProfileButton and ForYouProfileSwitcherSheet; FeedModeSwitch.swift
// FeedModeHeader). The button sits first in the header's end slot (before
// Search): the active profile's photo, which opens your profile, or Create
// profile when the account has none; never for watch only. The switcher:
// each profile with its photo and handle, the active one checked, a tap
// makes it active; a pencil edits it; Create profile while fewer than five;
// Manage profiles.

import { ICONS, esc } from "./view.js";
import {
    PROFILES_CHANGED, forYouConfig, currentForYouSelection, forYouScreens, forYouSetupAPI, profilesChanged, requireForYouProfile,
} from "./profile-gate.js";
import { MAX_PROFILES, hasForYouProfile, isWatchOnly, refusalMessage } from "./setup-model.js";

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
    sliders: svg('<path d="M4 7h9m4 0h3M4 17h3m4 0h9" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="15" cy="7" r="2.4" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="9" cy="17" r="2.4" fill="none" stroke="currentColor" stroke-width="2.2"/>'),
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
            const selection = await currentForYouSelection();
            let profiles = [];
            if (selection && !isWatchOnly(selection)) {
                const setupAPI = await forYouSetupAPI();
                profiles = listOf(await setupAPI?.profiles().catch(() => null));
            }
            if (generation !== store.generation) return;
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
        const setupAPI = await forYouSetupAPI();
        const url = await setupAPI?.avatar(identity.id).catch(() => null);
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

function autoProfileBanner(layer, api, enabled, identity) {
    if (!identity?.auto_named || dismissedHere(identity.id) || !enabled()) return null;
    const owner = api.userId();
    const card = document.createElement("div");
    card.className = "fy-auto-profile";
    card.dataset.fyAutoProfile = "";
    const allowImport = () => forYouConfig().for_you_tiktok_import_enabled === true;
    card.innerHTML = `<span class="fy-auto-avatar">${ICONS.person}</span>
        <span class="fy-auto-name"><span>You’re <strong>@${esc(identity.username.slice(0, -4))}</strong></span><strong>${esc(identity.username.slice(-4))}</strong></span>
        <button type="button" aria-label="Edit" data-auto-edit>Edit</button>
        ${allowImport() ? '<button type="button" aria-label="Use my TikTok" data-auto-import>Use my TikTok</button>' : ""}
        <button type="button" data-auto-dismiss aria-label="Dismiss">×</button>`;
    layer.querySelector(".fy-header").append(card);
    const current = () => card.isConnected && enabled() && owner === api.userId() && identity.id === store.active()?.id;
    card.addEventListener("click", async event => {
        const action = event.target.closest("button");
        if (!action || !current() || card.inert) return;
        if (action.hasAttribute("data-auto-dismiss")) {
            dismissed.add(identity.id);
            try { localStorage.setItem(dismissalKey(identity.id), "1"); } catch { /* Session-only in private browsing. */ }
            card.remove();
            return;
        }
        card.inert = true;
        try {
            if (action.hasAttribute("data-auto-edit")) {
                const { openProfileEditor } = await import("./profile-edit.js");
                const setupAPI = await forYouSetupAPI();
                if (current() && setupAPI && await openProfileEditor({ identity, setupAPI }) && current()) profilesChanged();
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
    // A header too narrow for its buttons puts the switch on its own line
    // (profile-switcher.css): the posts under it move down by what it grew.
    const row = layer.querySelector(".fy-header-row");
    if (row && typeof ResizeObserver === "function") {
        new ResizeObserver(() => {
            const extra = Math.max(0, Math.round(row.getBoundingClientRect().height - 44));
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
        if (!button.querySelector(".fy-header-profile-photo")) button.innerHTML = `<span class="fy-header-profile-photo" aria-hidden="true">${ICONS.person}</span>`;
        const card = autoProfileBanner(layer, api, enabled, active);
        const url = await store.avatar(active);
        if (mine !== drawn) return;
        if (card && url) card.querySelector(".fy-auto-avatar").innerHTML = `<img src="${esc(url)}" alt="" decoding="async">`;
        button.querySelector(".fy-header-profile-photo").innerHTML = url ? `<img src="${esc(url)}" alt="" decoding="async">` : ICONS.person;
    }

    button.addEventListener("click", async () => {
        const active = store.active();
        if (active) return openMyProfile(active);
        // Create profile: setup with nothing waiting (ForYouProfileGate.requestSetup).
        await requireForYouProfile("header");
        return undefined;
    });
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

/** The switcher sheet (ForYouProfileSwitcherSheet). */
export async function openSwitcher() {
    // The rows use setup.css's avatar and text button.
    await Promise.all([ensureStyles(), import("./setup.js").then(({ ensureSetupStyles }) => ensureSetupStyles())]);
    await store.load();
    const state = { activating: null, error: null };
    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet fy-sheet fy-switcher";
    dialog.setAttribute("aria-labelledby", "fySwitcherTitle");
    dialog.dataset.forYouSwitcher = "";
    const body = document.createElement("div");
    body.className = "fy-sheet-body fy-switcher-body";
    dialog.append(body);

    function render() {
        const active = store.active();
        const rows = store.profiles.map((identity) => {
            const isActive = active?.id === identity.id;
            const photo = store.avatars.get(identity.id)?.url;
            return `<li class="fy-switcher-row">
                <button class="fy-switcher-use" type="button" data-switcher-use="${esc(identity.id)}" aria-pressed="${isActive}"${state.activating ? " disabled" : ""}>
                    <span class="fy-setup-avatar" data-size="44" aria-hidden="true">${photo ? `<img src="${esc(photo)}" alt="" decoding="async">` : ICONS.person}</span>
                    <span class="fy-switcher-handle">@${esc(identity.username)}</span>
                    ${state.activating === identity.id ? '<span class="fy-setup-spinner" aria-hidden="true"></span>' : isActive ? `<span class="fy-switcher-check">${ICONS.check}</span>` : ""}
                </button>
                <button class="fy-switcher-edit" type="button" data-switcher-edit="${esc(identity.id)}" aria-label="${esc(SWITCHER_COPY.edit(identity.username))}">${SWITCHER_ICONS.pencil}</button>
            </li>`;
        }).join("");
        body.innerHTML = `<span class="fy-grabber" aria-hidden="true"></span>
            <div class="fy-switcher-bar"><button class="fy-setup-text-button" type="button" data-switcher="done">${esc(SWITCHER_COPY.done)}</button></div>
            <h2 id="fySwitcherTitle" class="fy-switcher-title">${esc(SWITCHER_COPY.title)}</h2>
            <ul class="fy-switcher-list">${rows}</ul>
            ${state.error ? `<p class="fy-switcher-error" role="alert">${esc(state.error)}</p>` : ""}
            ${store.profiles.length < MAX_PROFILES ? `<button class="fy-switcher-action" type="button" data-switcher="create"><span class="fy-switcher-action-icon">${SWITCHER_ICONS.plus}</span><span>${esc(SWITCHER_COPY.create)}</span></button>` : ""}
            <button class="fy-switcher-action" type="button" data-switcher="manage"><span class="fy-switcher-action-icon">${SWITCHER_ICONS.sliders}</span><span>${esc(SWITCHER_COPY.manage)}</span></button>`;
    }

    let picked = false;
    async function activate(identity) {
        if (state.activating) return;
        if (store.active()?.id === identity.id) { picked = true; return dialog.close(); }
        state.activating = identity.id;
        state.error = null;
        render();
        try {
            const setupAPI = await forYouSetupAPI();
            const answer = await setupAPI.select(identity.id);
            profilesChanged({ selection: answer?.identity_id ? answer : { identity_id: identity.id, for_you_mode: "profile", for_you_mode_reason: null } });
            state.activating = null;
            picked = true;
            return dialog.close();
        } catch (error) {
            state.error = refusalMessage(error) || SWITCHER_COPY.switchFailed;
        }
        state.activating = null;
        render();
        return undefined;
    }

    let next = null;
    dialog.addEventListener("click", (event) => {
        if (event.target === dialog) return dialog.close();
        const use = event.target.closest("[data-switcher-use]");
        if (use) {
            const identity = store.profiles.find((item) => item.id === use.dataset.switcherUse);
            return identity ? activate(identity) : undefined;
        }
        const edit = event.target.closest("[data-switcher-edit]");
        if (edit) {
            next = { edit: store.profiles.find((item) => item.id === edit.dataset.switcherEdit) };
            return dialog.close();
        }
        const action = event.target.closest("[data-switcher]")?.dataset.switcher;
        if (action === "done") return dialog.close();
        if (action === "create" || action === "manage") {
            next = { manage: true, create: action === "create" };
            return dialog.close();
        }
        return undefined;
    });
    const closed = new Promise((resolve) => dialog.addEventListener("close", () => { dialog.remove(); resolve(); }, { once: true }));
    document.body.append(dialog);
    render();
    dialog.showModal();
    dialog.querySelector("[data-switcher=done]").focus({ preventScroll: true });
    for (const identity of store.profiles) {
        void store.avatar(identity).then(() => { if (dialog.open) render(); });
    }
    await closed;
    if (next?.edit) {
        const { openProfileEditor } = await import("./profile-edit.js");
        const saved = await openProfileEditor({ identity: next.edit, setupAPI: await forYouSetupAPI() });
        if (saved) profilesChanged();
    } else if (next?.manage) {
        const { openManageProfiles } = await import("./profiles-manage.js");
        await openManageProfiles({ startsCreating: next.create });
    }
    return picked;
}

