// Manage profiles (six7 ios Views/Profile/PostingIdentitiesScreen.swift,
// PostingIdentityManageCard, PostingIdentityDeleteSheet; ViewModels/Profile/
// PostingIdentityDeleteFlow.swift, PostingIdentitiesModel.swift delete;
// ForYouOwnProfileScreens.swift PostingIdentityBlocksScreen): a card per
// profile (photo, @handle, bio, counts, which one For You uses, ⋯ Edit
// profile and Delete), Create while fewer than five exist, and Blocked For
// You profiles.

import { alertSheet, confirmSheet } from "../ui-dialogs.js";
import { COPY, formatShort } from "./model.js";
import { ICONS, esc } from "./view.js";
import { forYouConfig, forYouScreens, forYouSetupAPI, forYouUserId, profilesChanged } from "./profile-gate.js";
import {
    MAX_PROFILES, SETUP_COPY, hasForYouProfile, isWatchOnly, createJournal, creationFailure, refusalMessage, setupPhase,
} from "./setup-model.js";
import { ensureSetupStyles, noticeMarkup, openSetup, openWhySheet, sendFirstPhoto, unsentFirstPhotos } from "./setup.js";

export const MANAGE_COPY = {
    title: "For You profiles",
    intro: "Post to For You without showing your name, school or friends.",
    whyLink: "Why separate?",
    chooseNote: "Choose which profile For You uses.",
    tryAgain: "Try again",
    loadFailed: "Couldn't load your For You profiles.",
    create: "Create a For You profile",
    allFive: "You have all 5 For You profiles",
    retry: "Retry",
    photoNotUploaded: "Photo didn't upload.",
    active: "Active in For You",
    makeActive: "Make active",
    makeActiveLabel: (handle) => `Make @${handle} active in For You`,
    options: (handle) => `Options for @${handle}`,
    opensPosts: "Opens this profile's posts",
    editProfile: "Edit profile",
    delete: "Delete",
    blockedTitle: "Blocked For You profiles",
    blockedDetail: "Hidden from your For You profiles",
    blockedExplainer: "These blocks hide For You profiles between you and remove For You follows. They don't block main accounts or change main-profile friendships or chats.",
    unblock: "Unblock",
    unblockTitle: (handle) => `Unblock @${handle}?`,
    unblockMessage: "You may see their For You profiles again. Follows aren't restored.",
    noBlocks: "No blocked For You profiles.",
    blocksFailed: "Couldn't load blocked profiles.",
    unblockFailed: "Couldn't unblock this profile. Try again.",
    // PostingIdentityDeleteSheet / PostingIdentityDeleteFlow
    deleteTitle: (handle) => `Delete @${handle}?`,
    checking: "Checking what will be deleted…",
    countsFailed: "Couldn't load the counts.",
    cancel: "Cancel",
    deleteButton: (handle) => `Delete @${handle}`,
    tapAgain: "Tap again to delete",
    deleteFailed: "Couldn't delete this profile. Try again.",
    cantDeleteHere: "This profile can't be deleted from here.",
    deleteUnconfirmed: "Couldn't confirm the delete. Check your connection and try again.",
};

const number = (value) => Number(value || 0).toLocaleString("en-US");

/** PostingIdentityDeleteFlow.message: what goes, with or without the counts. */
export function deleteMessage(username, impact, isActive) {
    const parts = [];
    if (impact) {
        const posts = Number(impact.posts) || 0;
        const followers = Number(impact.followers) || 0;
        parts.push(posts === 0 ? `@${username} will be deleted.` : posts === 1 ? `@${username} and its 1 post will be deleted.` : `@${username} and its ${number(posts)} posts will be deleted.`);
        if (followers === 1) parts.push("1 follower will lose it.");
        else if (followers > 1) parts.push(`${number(followers)} followers will lose it.`);
    } else {
        parts.push(`@${username} and all of its posts will be deleted. Its followers will lose it.`);
    }
    parts.push("This can't be undone.");
    if (isActive) parts.push("For You will ask you to choose a profile again.");
    return parts.join(" ");
}

/** The card's counts ("12 posts", "1 follower", "8 following", "120 likes"). */
export function statsParts(stats) {
    if (!stats) return [];
    const parts = [
        { value: formatShort(stats.posts), label: Number(stats.posts) === 1 ? "post" : "posts" },
        { value: formatShort(stats.followers), label: Number(stats.followers) === 1 ? "follower" : "followers", list: "followers" },
        { value: formatShort(stats.following), label: "following", list: "following" },
    ];
    if (stats.likes !== null && stats.likes !== undefined) parts.push({ value: formatShort(stats.likes), label: Number(stats.likes) === 1 ? "like" : "likes" });
    return parts;
}

const listOf = (value) => (Array.isArray(value) ? value : value?.identities || []).slice().sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
let serial = 0;

function screenElement(className, label) {
    const screen = document.createElement("section");
    screen.id = `forYouManage${++serial}`;
    screen.className = `detail-screen fy-screen fy-follows-screen ${className} hidden`;
    screen.setAttribute("role", "dialog");
    screen.setAttribute("aria-modal", "true");
    screen.setAttribute("aria-label", label);
    document.body.append(screen);
    return screen;
}

function whenHidden(screen) {
    if (screen.classList.contains("hidden")) return Promise.resolve();
    return new Promise((resolve) => {
        const watcher = new MutationObserver(() => {
            if (!screen.classList.contains("hidden")) return;
            watcher.disconnect();
            resolve();
        });
        watcher.observe(screen, { attributes: true, attributeFilter: ["class"] });
    });
}

function menuSheet(title, choices) {
    return new Promise((resolve) => {
        const dialog = document.createElement("dialog");
        dialog.className = "ui-sheet fy-sheet fy-options-sheet";
        dialog.setAttribute("aria-label", title);
        dialog.innerHTML = `<div class="fy-sheet-body"><span class="fy-grabber" aria-hidden="true"></span>
            ${choices.map((choice) => `<button class="fy-sheet-row${choice.destructive ? " is-destructive" : ""}" type="button" data-choice="${esc(choice.key)}">${choice.icon || ""}<span>${esc(choice.label)}</span></button>`).join("")}
            <button class="secondary-button fy-sheet-cancel" type="button" data-choice="">${esc(COPY.cancel)}</button></div>`;
        let result = null;
        dialog.addEventListener("click", (event) => {
            const button = event.target.closest("[data-choice]");
            if (button) { result = button.dataset.choice || null; dialog.close(); } else if (event.target === dialog) dialog.close();
        });
        dialog.addEventListener("close", () => { dialog.remove(); resolve(result); }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        dialog.tabIndex = -1;
        dialog.focus({ preventScroll: true });
    });
}

const PENCIL = '<svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 1-4.2L15.6 5.2a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.2 19 4 20Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
const TRASH = '<svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13h9l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';

/** Your For You profiles (PostingIdentitiesScreen). */
export async function openManageProfiles({ startsCreating = false, onImport = null } = {}) {
    const userId = forYouUserId();
    await ensureSetupStyles();
    const screens = forYouScreens();
    const setupAPI = await forYouSetupAPI();
    if (!screens || !setupAPI || !userId || userId !== forYouUserId()) return;
    const journal = createJournal(userId);
    const state = {
        loaded: false, working: false, error: null, profiles: [],
        selection: null, phase: null, selectionMessage: null, selectWorking: false,
        stats: new Map(), avatars: new Map(), pending: journal.load(),
    };
    const urls = new Set();
    const screen = screenElement("fy-manage-screen", MANAGE_COPY.title);
    screen.innerHTML = `<header class="fy-screen-bar">
            <button class="fy-icon-button" type="button" data-manage="back" aria-label="${esc(COPY.back)}">${ICONS.back}</button>
            <strong></strong><span></span>
        </header>
        <div class="fy-follows-body fy-manage-body">
            <div class="fy-manage-head">
                <h2 class="fy-setup-title">${esc(MANAGE_COPY.title)}</h2>
                <p class="fy-setup-detail">${esc(MANAGE_COPY.intro)}</p>
                <button class="fy-setup-link fy-manage-why" type="button" data-manage="why">${esc(MANAGE_COPY.whyLink)}</button>
            </div>
            <div data-manage-content aria-live="polite"></div>
        </div>`;
    const content = screen.querySelector("[data-manage-content]");
    const current = () => userId === forYouUserId() && screen.isConnected && !screen.classList.contains("hidden");
    let initialActive;
    let loading = 0;

    async function load() {
        if (!current() || state.working || state.selectWorking) return;
        const generation = ++loading;
        state.working = true;
        render();
        try {
            state.pending = journal.load();
            const profiles = listOf(await setupAPI.profiles());
            if (!current()) return;
            state.profiles = profiles;
            state.loaded = true;
            state.error = null;
            await loadSelection();
            if (current() && isWatchOnly(state.selection)) return screens.closeScreen(screen);
        } catch (_) {
            state.loaded = false;
            state.phase = null;
            state.error = MANAGE_COPY.loadFailed;
        } finally {
            state.working = false;
        }
        if (!current()) return;
        render();
        if (state.loaded) for (const identity of state.profiles) void loadCard(identity, generation);
    }

    /** ForYouProfileSetupModel.load: which one For You uses. */
    async function loadSelection() {
        try {
            const selection = await setupAPI.selection();
            const next = setupPhase(selection, state.profiles);
            state.selection = selection;
            state.phase = next.phase;
            state.selectionMessage = next.message || null;
        } catch (error) {
            state.phase = "unavailable";
            state.selectionMessage = refusalMessage(error) || SETUP_COPY.loadFailedConnection;
        }
    }

    async function loadCard(identity, generation) {
        const fresh = () => current() && generation === loading;
        const key = `${identity.id}|${identity.avatar_version || ""}`;
        if (identity.has_avatar !== false && state.avatars.get(identity.id)?.key !== key) {
            const url = await setupAPI.avatar(identity.id).catch(() => null);
            if (!fresh()) {
                if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
                return;
            }
            if (url?.startsWith("blob:")) urls.add(url);
            state.avatars.set(identity.id, { key, url });
        }
        const stats = await setupAPI.stats(identity.id).catch(() => null);
        if (!fresh()) return;
        state.stats.set(identity.id, stats);
        const button = content.querySelector(`[data-manage-open="${CSS.escape(identity.id)}"]`);
        const card = button?.closest("li");
        // Keep buttons mounted while the user's finger is down. Replacing
        // the whole card between pointerdown and click drops the selection.
        if (!card) return;
        const template = document.createElement("template");
        template.innerHTML = cardMarkup(identity);
        button.querySelector(".fy-setup-avatar").replaceWith(template.content.querySelector(".fy-setup-avatar"));
        const counts = card.querySelector(".fy-manage-stats");
        const updated = template.content.querySelector(".fy-manage-stats");
        if (updated && !counts) card.querySelector(".fy-manage-top").after(updated);
        else if (updated) counts.replaceWith(updated);
        else counts?.remove();
    }

    const activeId = () => (state.phase === "ready" ? state.selection?.identity_id : null);

    function cardMarkup(identity) {
        const isActive = activeId() === identity.id;
        const canUse = !state.working && state.phase !== "unavailable" && !state.selectWorking;
        const photo = state.avatars.get(identity.id)?.url;
        const pending = !state.stats.has(identity.id);
        const parts = statsParts(pending ? { likes: 0 } : state.stats.get(identity.id));
        return `<li class="fy-setup-card fy-manage-card">
            <div class="fy-manage-top">
                <button class="fy-manage-open" type="button" data-manage-open="${esc(identity.id)}" aria-description="${esc(MANAGE_COPY.opensPosts)}">
                    <span class="fy-setup-avatar" data-size="58" aria-hidden="true">${photo ? `<img src="${esc(photo)}" alt="" decoding="async">` : ICONS.person}</span>
                    <span class="fy-manage-text">
                        <span class="fy-manage-handle">@${esc(identity.username)}</span>
                        ${identity.bio ? `<span class="fy-manage-bio">${esc(identity.bio)}</span>` : ""}
                    </span>
                </button>
                <button class="fy-follows-more" type="button" data-manage-more="${esc(identity.id)}" aria-label="${esc(MANAGE_COPY.options(identity.username))}"${state.working ? " disabled" : ""}>${ICONS.more}</button>
            </div>
            ${parts.length ? `<p class="fy-manage-stats"${pending ? ' aria-hidden="true" inert' : ""}>${parts.map((part) => (part.list
                ? `<button type="button" class="fy-manage-stat" data-manage-list="${part.list}" data-manage-id="${esc(identity.id)}"><b>${esc(part.value)}</b> ${esc(part.label)}</button>`
                : `<span class="fy-manage-stat"><b>${esc(part.value)}</b> ${esc(part.label)}</span>`)).join("")}</p>` : ""}
            ${unsentFirstPhotos.has(identity.id) ? `<p class="fy-manage-unsent"><span>${esc(MANAGE_COPY.photoNotUploaded)}</span><button class="fy-setup-compact" type="button" data-manage-retry-photo="${esc(identity.id)}">${esc(MANAGE_COPY.retry)}</button></p>` : ""}
            ${isActive
                ? `<span class="fy-manage-active">${ICONS.check}<span>${esc(MANAGE_COPY.active)}</span></span>`
                : `<button class="fy-setup-compact fy-manage-make" type="button" data-manage-use="${esc(identity.id)}" aria-label="${esc(MANAGE_COPY.makeActiveLabel(identity.username))}"${canUse ? "" : " disabled"}>${esc(MANAGE_COPY.makeActive)}</button>`}
        </li>`;
    }

    function render() {
        const active = state.loaded && state.profiles.find(item => item.id === activeId());
        let profiles;
        if (!state.loaded && state.working) profiles = '<div class="fy-setup-loading" aria-busy="true"><span class="fy-setup-spinner" aria-hidden="true"></span></div>';
        else if (!state.loaded) profiles = `<div class="fy-setup-card">${noticeMarkup(state.error || MANAGE_COPY.loadFailed, { actionLabel: MANAGE_COPY.tryAgain, action: "reload" })}</div>`;
        else {
            const create = state.pending
                ? `<div class="fy-setup-card fy-manage-pending"><p class="fy-setup-body-text">${esc(SETUP_COPY.finishFirst(state.pending.username))}</p><button class="fy-setup-compact" type="button" data-manage="retry-pending"${state.working ? " disabled" : ""}>${esc(MANAGE_COPY.retry)}</button></div>`
                : state.profiles.length < MAX_PROFILES
                    ? `<button class="fy-setup-primary" type="button" data-manage="create"${state.working ? " disabled" : ""}>${esc(MANAGE_COPY.create)}</button>`
                    : `<p class="fy-manage-all">${ICONS.seal}<span>${esc(MANAGE_COPY.allFive)}</span></p>`;
            profiles = `<ul class="fy-manage-list">${state.profiles.map(cardMarkup).join("")}</ul>${create}`;
        }
        const selectionNotice = state.selectionMessage
            ? noticeMarkup(state.selectionMessage, { actionLabel: MANAGE_COPY.tryAgain, action: "reselect" })
            : state.loaded && state.profiles.length && state.phase === "choose" ? noticeMarkup(MANAGE_COPY.chooseNote, { tone: "note" }) : "";
        content.innerHTML = `${noticeMarkup(state.loaded ? state.error : null)}${selectionNotice}${profiles}
            <div class="fy-setup-card fy-manage-links">
                ${active ? `<button class="fy-manage-link" type="button" data-manage="friends">
                    <span class="fy-requests-icon" aria-hidden="true">${ICONS.search}</span>
                    <span class="fy-manage-link-text"><span>Find friends</span><small>Follow friends' For You profiles as @${esc(active.username)}</small></span>
                    <span class="fy-requests-chevron" aria-hidden="true">${ICONS.back}</span>
                </button>` : ""}
                <button class="fy-manage-link" type="button" data-manage="blocks">
                    <span class="fy-requests-icon" aria-hidden="true">${ICONS.hand}</span>
                    <span class="fy-manage-link-text"><span>${esc(MANAGE_COPY.blockedTitle)}</span><small>${esc(MANAGE_COPY.blockedDetail)}</small></span>
                    <span class="fy-requests-chevron" aria-hidden="true">${ICONS.back}</span>
                </button>
            </div>`;
    }

    async function select(identity) {
        if (state.selectWorking) return;
        state.selectWorking = true;
        state.selectionMessage = null;
        render();
        try {
            const answer = await setupAPI.select(identity.id);
            if (userId !== forYouUserId()) return;
            profilesChanged({ selection: answer?.identity_id ? answer : { identity_id: identity.id, for_you_mode: "profile", for_you_mode_reason: null } });
        } catch (error) {
            if (userId !== forYouUserId()) return;
            const confirmed = await setupAPI.selection().catch(() => null);
            if (userId !== forYouUserId()) return;
            if (confirmed?.identity_id === identity.id) profilesChanged({ selection: confirmed });
            else state.selectionMessage = refusalMessage(error) || SETUP_COPY.choiceFailed;
        }
        if (current() && !state.selectionMessage) await loadSelection();
        state.selectWorking = false;
        render();
    }

    async function retryPending() {
        const pending = state.pending;
        if (!pending || state.working) return;
        state.working = true;
        state.error = null;
        render();
        try {
            await setupAPI.create({ username: pending.username, bio: pending.bio, requestId: pending.requestId });
            journal.clear();
            state.pending = null;
            if (current()) profilesChanged();
        } catch (error) {
            const failure = creationFailure(error, pending.username);
            if (failure.final) { journal.clear(); state.pending = null; }
            state.error = failure.message;
        } finally {
            state.working = false;
        }
        await load();
    }

    async function create() {
        const result = await openSetup({ setupAPI, user: null, userId, variant: "another" });
        if (current() && result?.profile) profilesChanged();
        await load();
    }

    async function edit(identity) {
        const { openProfileEditor } = await import("./profile-edit.js");
        if (!current()) return;
        const eligible = () => current() && activeId() === identity.id && forYouConfig().for_you_tiktok_import_enabled === true;
        const saved = await openProfileEditor({ identity, setupAPI, onImport: eligible() ? async fresh => {
            try {
                const selected = await setupAPI.selection();
                if (!eligible() || !hasForYouProfile(selected) || selected.identity_id !== fresh.id) throw new Error("Profile changed");
                if (initialActive === fresh.id && onImport) return await onImport(fresh);
                if (!await screens.importVideos(fresh, eligible) || !current()) return;
                profilesChanged();
                const list = await setupAPI.profiles().catch(() => null);
                return { identity: listOf(list).find(item => item.id === fresh.id) };
            } catch {
                if (current()) await alertSheet({ title: "Couldn’t load your import. Try again.", confirmLabel: COPY.ok });
            }
        } : null });
        if (current() && saved) profilesChanged();
        await load();
    }

    async function remove(identity) {
        const deleted = await openDeleteSheet({ identity, isActive: activeId() === identity.id, setupAPI, photo: state.avatars.get(identity.id)?.url });
        // The server clears a deleted selection: For You reads it again and
        // asks for an explicit choice, never another profile by itself.
        if (current() && deleted) profilesChanged({ selection: undefined });
        await load();
    }

    screen.addEventListener("click", async (event) => {
        const control = event.target.closest("[data-manage], [data-setup]");
        const action = control?.dataset.manage || control?.dataset.setup;
        if (action === "back") return screens.closeScreen(screen);
        if (!current() || state.working || state.selectWorking) return;
        if (action === "why") return openWhySheet();
        if (action === "reload") return load();
        if (action === "reselect") return load();
        if (action === "create") return create();
        if (action === "retry-pending") return retryPending();
        if (action === "blocks") return openBlockedProfiles({ setupAPI, screens });
        const find = (id) => state.profiles.find((item) => item.id === id);
        if (action === "friends") {
            const identity = find(activeId());
            if (!identity) return;
            if (control.disabled) return;
            control.disabled = true;
            try {
                const { showSuggestions } = await import("./friend-suggestions.js");
                if (!current() || activeId() !== identity.id || !control.isConnected) return;
                await showSuggestions({ identity, setupAPI, screens, current, whenHidden,
                    screen: screenElement("fy-find-screen", "Find friends") });
            } catch {
                if (current()) await alertSheet({ title: "Couldn't load suggestions. Try again.", confirmLabel: COPY.ok });
            } finally {
                control.disabled = false;
            }
            return load();
        }
        const open = event.target.closest("[data-manage-open]");
        if (open) {
            const identity = find(open.dataset.manageOpen);
            if (identity) await screens.openProfile({ user_id: identity.id, identity_kind: "alt", username: identity.username, has_avatar: identity.has_avatar, is_mine: true });
            return load();
        }
        const use = event.target.closest("[data-manage-use]");
        if (use) { const identity = find(use.dataset.manageUse); return identity ? select(identity) : undefined; }
        const list = event.target.closest("[data-manage-list]");
        if (list) {
            const identity = find(list.dataset.manageId);
            if (!identity) return undefined;
            const { openFollowLists } = await import("./follow-lists.js");
            if (!current()) return;
            await openFollowLists({
                identityId: identity.id, handle: identity.username, list: list.dataset.manageList, own: true, isPrivate: Boolean(identity.is_private),
                setupAPI, mediaKeys: screens.mediaKeys, openScreen: screens.openScreen, closeScreen: screens.closeScreen,
                openProfile: screens.openProfile, blockMessage: `${COPY.blockProfileMessage} You can undo this in For You profiles.`,
            });
            return load();
        }
        const retryPhoto = event.target.closest("[data-manage-retry-photo]");
        if (retryPhoto) {
            const id = retryPhoto.dataset.manageRetryPhoto;
            const jpeg = unsentFirstPhotos.get(id);
            if (!jpeg) return undefined;
            unsentFirstPhotos.delete(id);
            render();
            return sendFirstPhoto(setupAPI, id, jpeg, { getUserId: forYouUserId }).then(() => load());
        }
        const more = event.target.closest("[data-manage-more]");
        if (more) {
            const identity = find(more.dataset.manageMore);
            if (!identity) return undefined;
            const choice = await menuSheet(MANAGE_COPY.options(identity.username), [
                { key: "edit", label: MANAGE_COPY.editProfile, icon: PENCIL },
                { key: "delete", label: MANAGE_COPY.delete, icon: TRASH, destructive: true },
            ]);
            if (!current()) return;
            if (choice === "edit") return edit(identity);
            if (choice === "delete") return remove(identity);
        }
        return undefined;
    });
    const onChanged = event => {
        if (event.detail?.reset) screen.classList.add("hidden");
        else if (current()) render();
    };
    globalThis.addEventListener("valid:for-you-profiles", onChanged);

    screens.openScreen(screen);
    void load().then(() => {
        initialActive = activeId();
        if (current() && startsCreating && state.loaded && !state.pending && state.profiles.length < MAX_PROFILES) void create();
    });
    await whenHidden(screen);
    globalThis.removeEventListener("valid:for-you-profiles", onChanged);
    for (const url of urls) URL.revokeObjectURL(url);
    screen.remove();
}

/** ⋯ → Delete: what goes, read from the server, then Delete twice. Resolves true once it is gone. */
export function openDeleteSheet({ identity, isActive, setupAPI, photo = null }) {
    const flow = { phase: "loadingImpact", impact: null, impactFailed: false, problem: null };
    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet fy-sheet fy-delete-sheet";
    dialog.setAttribute("aria-labelledby", "fyDeleteTitle");
    const body = document.createElement("div");
    body.className = "fy-sheet-body fy-delete-body";
    dialog.append(body);
    let deleted = false;

    function render() {
        const working = flow.phase === "deleting";
        body.innerHTML = `<span class="fy-grabber" aria-hidden="true"></span>
            <div class="fy-delete-head">
                <span class="fy-setup-avatar" data-size="48" aria-hidden="true">${photo ? `<img src="${esc(photo)}" alt="" decoding="async">` : ICONS.person}</span>
                <h2 id="fyDeleteTitle">${esc(MANAGE_COPY.deleteTitle(identity.username))}</h2>
            </div>
            ${flow.phase === "loadingImpact"
                ? `<p class="fy-delete-checking"><span class="fy-setup-spinner" aria-hidden="true"></span><span>${esc(MANAGE_COPY.checking)}</span></p>`
                : `<p class="fy-delete-message" data-delete-message>${esc(deleteMessage(identity.username, flow.impact, isActive))}</p>
                   ${flow.impactFailed ? noticeMarkup(MANAGE_COPY.countsFailed, { tone: "note", actionLabel: MANAGE_COPY.retry, action: "impact" }) : ""}`}
            ${noticeMarkup(flow.problem)}
            <div class="fy-delete-actions">
                <button class="fy-setup-text-button fy-delete-cancel" type="button" data-delete="cancel"${working ? " disabled" : ""}>${esc(MANAGE_COPY.cancel)}</button>
                <button class="fy-delete-confirm${working ? " is-working" : ""}" type="button" data-delete="confirm" aria-busy="${working}"${flow.phase === "loadingImpact" || working ? " disabled" : ""}><span>${esc(flow.phase === "armed" || working ? MANAGE_COPY.tapAgain : MANAGE_COPY.deleteButton(identity.username))}</span></button>
            </div>`;
    }

    async function loadImpact() {
        flow.phase = "loadingImpact";
        flow.impactFailed = false;
        render();
        try { flow.impact = await setupAPI.stats(identity.id); } catch (_) { flow.impact = null; flow.impactFailed = true; }
        if (flow.phase === "loadingImpact") flow.phase = "ready";
        render();
    }

    /** PostingIdentitiesModel.delete: a 404 is already gone; anything unclear is read back. */
    async function remove() {
        flow.phase = "deleting";
        flow.problem = null;
        render();
        let gone = false;
        let problem = null;
        try {
            await setupAPI.deleteProfile(identity.id);
            gone = true;
        } catch (error) {
            if (error?.status === 404) gone = true;
            else if (error?.status === 403) problem = refusalMessage(error) || MANAGE_COPY.cantDeleteHere;
            else problem = MANAGE_COPY.deleteUnconfirmed;
        }
        if (!gone) {
            const list = await setupAPI.profiles().then(listOf).catch(() => null);
            if (list && !list.some((item) => item.id === identity.id)) gone = true;
        }
        if (gone) {
            deleted = true;
            return dialog.close();
        }
        flow.problem = problem || MANAGE_COPY.deleteFailed;
        flow.phase = "ready";
        render();
        return undefined;
    }

    dialog.addEventListener("click", (event) => {
        if (event.target === dialog && flow.phase !== "deleting") return dialog.close();
        const action = event.target.closest("[data-delete], [data-setup]");
        const key = action?.dataset.delete || action?.dataset.setup;
        if (!action || action.disabled) return undefined;
        if (key === "cancel") return dialog.close();
        if (key === "impact") return loadImpact();
        if (key === "confirm") {
            if (flow.phase === "ready") { flow.problem = null; flow.phase = "armed"; return render(); }
            if (flow.phase === "armed") return remove();
        }
        return undefined;
    });
    dialog.addEventListener("cancel", (event) => { if (flow.phase === "deleting") event.preventDefault(); });
    return new Promise((resolve) => {
        dialog.addEventListener("close", () => { dialog.remove(); resolve(deleted); }, { once: true });
        document.body.append(dialog);
        render();
        dialog.showModal();
        dialog.querySelector("[data-delete=cancel]").focus({ preventScroll: true });
        void loadImpact();
    });
}

/**
 * Blocked For You profiles from anywhere (a Privacy row): the one screen,
 * with the signed-in account's routes and For You's screens.
 */
export async function openBlockedForYouProfiles() {
    const [setupAPI, screens] = [await forYouSetupAPI(), forYouScreens()];
    if (!setupAPI || !screens) return;
    await ensureSetupStyles();
    await openBlockedProfiles({ setupAPI, screens });
}

/** Blocked For You profiles (PostingIdentityBlocksScreen). */
export async function openBlockedProfiles({ setupAPI, screens }) {
    const state = { blocks: [], cursor: null, loaded: false, loading: false, error: null };
    const screen = screenElement("fy-blocks-screen", MANAGE_COPY.blockedTitle);
    screen.innerHTML = `<header class="fy-screen-bar">
            <button class="fy-icon-button" type="button" data-blocks="back" aria-label="${esc(COPY.back)}">${ICONS.back}</button>
            <strong></strong><span></span>
        </header>
        <div class="fy-follows-body">
            <h2 class="fy-setup-title fy-follows-title">${esc(MANAGE_COPY.blockedTitle)}</h2>
            <p class="fy-setup-detail">${esc(MANAGE_COPY.blockedExplainer)}</p>
            <div data-blocks-content></div>
        </div>`;
    const content = screen.querySelector("[data-blocks-content]");
    let observer = null;

    async function load() {
        if (state.loading) return;
        state.loading = true;
        render();
        try {
            const asked = state.cursor;
            const page = await setupAPI.blocks({ cursor: asked });
            const known = new Set(state.blocks.map((block) => block.id));
            state.blocks.push(...(page?.blocks || []).filter((block) => !known.has(block.id)));
            state.cursor = page?.next_cursor && page.next_cursor !== asked ? page.next_cursor : null;
            state.loaded = true;
            state.error = null;
        } catch (_) {
            state.error = MANAGE_COPY.blocksFailed;
        } finally {
            state.loading = false;
        }
        render();
    }

    async function unblock(block) {
        const ok = await confirmSheet({ title: MANAGE_COPY.unblockTitle(block.shown_username), message: MANAGE_COPY.unblockMessage, confirmLabel: MANAGE_COPY.unblock, cancelLabel: COPY.cancel });
        if (!ok || state.loading) return;
        state.loading = true;
        render();
        try {
            await setupAPI.unblock(block.id);
            Object.assign(state, { blocks: [], cursor: null, loaded: false, error: null, loading: false });
            await load();
        } catch (_) {
            state.loading = false;
            state.error = MANAGE_COPY.unblockFailed;
            render();
        }
    }

    function render() {
        const rows = state.blocks.map((block) => `<li class="fy-setup-card fy-blocks-row">
            <span class="fy-setup-avatar" data-size="44" aria-hidden="true">${ICONS.person}</span>
            <span class="fy-blocks-handle">@${esc(block.shown_username)}</span>
            <button class="fy-setup-compact" type="button" data-blocks-unblock="${esc(block.id)}"${state.loading ? " disabled" : ""}>${esc(MANAGE_COPY.unblock)}</button>
        </li>`).join("");
        let footer = "";
        if (state.loading) footer = '<div class="fy-setup-loading" aria-busy="true"><span class="fy-setup-spinner" aria-hidden="true"></span></div>';
        else if (state.error) footer = noticeMarkup(state.error, { actionLabel: MANAGE_COPY.tryAgain, action: "retry" });
        else if (state.loaded && !state.blocks.length) footer = `<p class="fy-requests-none">${esc(MANAGE_COPY.noBlocks)}</p>`;
        else if (state.cursor) footer = '<div class="fy-blocks-more" data-blocks-more></div>';
        content.innerHTML = `<ul class="fy-follows-list">${rows}</ul>${footer}`;
        observer?.disconnect();
        const more = content.querySelector("[data-blocks-more]");
        if (more) {
            observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) void load(); }, { root: screen, rootMargin: "0px 0px 300px 0px" });
            observer.observe(more);
        }
    }

    screen.addEventListener("click", (event) => {
        if (event.target.closest("[data-blocks=back]")) return screens.closeScreen(screen);
        if (event.target.closest("[data-setup=retry]")) return load();
        const button = event.target.closest("[data-blocks-unblock]");
        if (button) {
            const block = state.blocks.find((item) => item.id === button.dataset.blocksUnblock);
            return block ? unblock(block) : undefined;
        }
        return undefined;
    });
    screens.openScreen(screen);
    void load();
    await whenHidden(screen);
    observer?.disconnect();
    screen.remove();
}

