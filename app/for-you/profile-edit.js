// Edit profile for one of your For You profiles (six7 ios
// Views/Profile/PostingIdentityEditor.swift, ForYouPrivateProfileViews.swift
// ForYouPrivacySwitchSection, ForYouFollowListsSettingSection.swift;
// ViewModels/Profile/PostingIdentitiesModel.swift edit/uploadAvatar,
// ForYouFollowRequestsModel.swift ForYouPrivacySwitchModel,
// ForYouFollowListsSettingModel.swift): Cancel, Edit profile, Save; the
// photo (saved on its own), handle and bio; Private profile; Show followers
// and following; Suggest this profile to my friends.

import { alertSheet } from "../ui-dialogs.js";
import { friendConsent, rememberFriendChoice } from "./friend-ask.js";
import { COPY } from "./model.js";
import { forYouConfig, forYouScreens, forYouUserId, profilesChanged } from "./profile-gate.js";
import { SETUP_COPY, errorCode, errorDetail, hasForYouProfile, refusalMessage } from "./setup-model.js";
import { createPrivacyCards } from "./profile-edit-privacy.js";
import { onProfileDismiss } from "./profile-detail.js";
import { EDIT_COPY, checkEdit } from "./profile-edit-model.js";
import { SETUP_ICONS, avatarImage, ensureSetupStyles, noticeMarkup, pickPhoto } from "./setup.js";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

// Editors outside the profile grid still need the same destination check,
// fresh defaults and account guard. A profile visit can own its grid refresh.
export function editorImport(identity, setupAPI, isActive, onImport = null) {
    const owner = forYouUserId();
    const current = () => owner && owner === forYouUserId() && isActive();
    const canImport = () => current() && forYouConfig().for_you_tiktok_import_enabled === true;
    return {
        canImport,
        async onImport(fresh, editorOpen) {
            const eligible = () => editorOpen() && canImport() && fresh.id === identity.id;
            if (!eligible()) return;
            try {
                const selected = await setupAPI.selection();
                if (!eligible()) return;
                if (!hasForYouProfile(selected) || selected.identity_id !== fresh.id) throw new Error("Profile changed");
                if (onImport) return await onImport(fresh);
                if (!await forYouScreens().importVideos(fresh, eligible) || !current()) return;
                const list = await setupAPI.profiles().catch(() => null);
                if (!current()) return;
                profilesChanged();
                return { identity: (Array.isArray(list) ? list : list?.identities || []).find(item => item.id === fresh.id) };
            } catch {
                if (eligible()) await alertSheet({ title: "Couldn’t load your import. Try again.", confirmLabel: COPY.ok });
            }
        },
    };
}

/** ForYouPrivacyCopy.message, then ForYouProfileCopy.message, then ours. */
function privacyFailure(error) {
    return {
        for_you_profile_private_locked: EDIT_COPY.privateLocked,
        for_you_profile_private_everyone: EDIT_COPY.privateEveryone,
        for_you_profile_private: EDIT_COPY.privateBody,
    }[errorCode(error)] || refusalMessage(error) || EDIT_COPY.changeFailed;
}

const switchMarkup = (key, title, icon, on, disabled) => `<label class="fy-edit-switch">
    <span class="fy-edit-switch-title">${icon || ""}<span>${esc(title)}</span></span>
    <input type="checkbox" role="switch" data-edit-switch="${key}"${on ? " checked" : ""}${disabled ? " disabled" : ""}>
</label>`;

/**
 * Opens the editor for `identity` (an owner's PostingIdentity). Resolves
 * with the saved identity, or null on Cancel.
 */
export async function openProfileEditor({ identity, setupAPI, onImport = null, canImport = () => true }) {
    const owner = forYouUserId();
    await ensureSetupStyles();
    if (forYouUserId() !== owner) return null;
    const bioOf = (profile) => profile.bio ?? profile.bio_review?.hidden_bio ?? "";
    const state = {
        username: identity.username || "",
        song: identity.favorite_song ?? null,
        publishedSong: identity.favorite_song ?? null,
        songConflict: null,
        bio: bioOf(identity),
        working: false,
        saving: false,
        preparingPhoto: false,
        refreshFailed: false,
        error: null,
        avatar: null,
        isPrivate: Boolean(identity.is_private),
        locked: Boolean(identity.private_locked),
        privacySaving: false,
        privacyError: null,
        showLists: identity.show_follow_lists !== false,
        listsSaving: false,
        listsError: null,
    };
    const urls = new Set();
    let latest = identity;

    const dialog = document.createElement("dialog");
    dialog.className = "fy-setup fy-edit";
    dialog.setAttribute("aria-labelledby", "fyEditTitle");
    dialog.dataset.forYouEdit = "";
    dialog.innerHTML = `<header class="fy-setup-bar fy-edit-bar">
            <button class="fy-setup-text-button" type="button" data-edit="cancel">${esc(EDIT_COPY.cancel)}</button>
            <h2 id="fyEditTitle">${esc(EDIT_COPY.title)}</h2>
            <span data-edit-save-slot></span>
        </header>
        <div class="fy-setup-scroll"><div class="fy-setup-body" data-edit-body></div></div>
        <input type="file" accept="image/*" data-edit-file hidden>`;
    const body = dialog.querySelector("[data-edit-body]");
    const saveSlot = dialog.querySelector("[data-edit-save-slot]");
    const fileInput = dialog.querySelector("[data-edit-file]");

    const consent = suggestionConsentCard(identity, setupAPI, () => dialog.open);
    let privacyCards;
    let settle;
    const done = new Promise((resolve) => { settle = resolve; });
    let finished = false;
    const finish = (result) => {
        if (finished) return;
        finished = true;
        dialog.close();
        settle(result);
    };

    const current = () => !finished && dialog.open && forYouUserId() === owner;
    const changedSong = () => state.song?.track_id !== state.publishedSong?.track_id;
    function songNotice(busy) {
        if (!state.songConflict || busy) return "";
        if (state.songConflict === "retry") return noticeMarkup("Couldn’t check your current song. Your edits are still here.", {
            action: "retry-song", actionLabel: SETUP_COPY.tryAgain,
        });
        const song = state.publishedSong;
        const message = song?.title ? `Your song changed to “${song.title}” on another device.`
            : song ? "Your song changed on another device." : "Your song was removed on another device.";
        return noticeMarkup(`${message} Check your choice and save again.`, {
            tone: "note", action: "keep-song", actionLabel: changedSong() ? (song ? "Keep current song" : "Leave song off") : null,
        });
    }
    function songRow(busy) {
        if (identity.favorite_song_available !== true) return "";
        const song = state.song;
        const title = !song ? "Add your favorite song" : song.title || (song.status === "retry"
            ? "Couldn't load this song right now." : "Song unavailable — choose another");
        const detail = song?.artist || (identity.favorite_song_search_provider === "apple" ? "Songs on Apple Music" : "Powered by Spotify");
        return `<section class="fy-setup-card fy-privacy-card">
            <h3>Favorite song</h3>
            ${songNotice(busy)}
            <button type="button" class="fy-privacy-link" data-edit="song" ${busy ? "disabled" : ""}>
                <span>${esc(title)}<small>${esc(detail)}</small></span>${song ? "Change" : "+"}
            </button>
            ${song ? `<button type="button" class="fy-setup-text-button" data-edit="remove-song" ${busy ? "disabled" : ""}>Remove song</button>` : ""}
        </section>`;
    }

    function renderSave() {
        saveSlot.innerHTML = state.saving
            ? '<span class="fy-setup-spinner" aria-hidden="true"></span>'
            : `<button class="fy-setup-text-button is-bold" type="button" data-edit="save"${state.working || state.preparingPhoto || state.refreshFailed || state.songConflict === "retry" || !state.username ? " disabled" : ""}>${esc(EDIT_COPY.save)}</button>`;
        dialog.querySelector("[data-edit=cancel]").disabled = state.working || state.preparingPhoto;
    }

    function render() {
        const busy = state.working || state.preparingPhoto;
        const bioReview = latest.bio_review?.message;
        const focused = document.activeElement?.dataset?.editInput;
        const caret = focused ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
        body.innerHTML = `<div class="fy-setup-card fy-edit-card">
                <div class="fy-setup-row">
                    <span class="fy-setup-avatar-wrap">${avatarImage(state.avatar, 72)}${busy ? '<span class="fy-setup-spinner" aria-hidden="true"></span>' : ""}</span>
                    <button class="fy-setup-secondary fy-edit-photo" type="button" data-edit="photo"${busy ? " disabled" : ""}>${SETUP_ICONS.photo}<span>${esc(EDIT_COPY.changePhoto)}</span></button>
                </div>
                <label class="fy-setup-field"><span class="fy-setup-label">${esc(EDIT_COPY.handle)}</span>
                    <span class="fy-setup-input-wrap"><span aria-hidden="true">@</span><input data-edit-input="username" type="text" autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck="false" maxlength="80" placeholder="${esc(EDIT_COPY.handlePlaceholder)}" value="${esc(state.username)}"${state.working ? " disabled" : ""}></span>
                </label>
                <label class="fy-setup-field"><span class="fy-setup-label">${esc(EDIT_COPY.bio)}</span>
                    <textarea data-edit-input="bio" rows="2" maxlength="400" placeholder="${esc(EDIT_COPY.bioPlaceholder)}" aria-description="${esc(SETUP_COPY.bioSafety)}"${state.working ? " disabled" : ""}>${esc(state.bio)}</textarea>
                </label>
                <p class="fy-setup-hint" aria-hidden="true">${esc(SETUP_COPY.bioSafety)}</p>
                ${bioReview ? `<p class="fy-edit-review" role="status">${esc(bioReview)}</p>` : ""}
                ${noticeMarkup(state.error)}
                ${state.refreshFailed ? `<button type="button" class="fy-setup-secondary" data-edit="refresh"${busy ? " disabled" : ""}>${esc(SETUP_COPY.tryAgain)}</button>` : ""}
            </div>
            ${songRow(busy)}
            ${onImport && canImport() ? `<button type="button" class="fy-setup-card fy-edit-import" data-edit="import"${busy || state.privacySaving ? " disabled" : ""}>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M11 5H9a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M14 1v11m-3-3 3 3 3-3M3 9v10a2 2 0 0 0 2 2h10"/>
                </svg>
                <span>Import from TikTok<span class="fy-setup-detail">Bring over your videos, and your name, photo and bio if you want.</span></span>
                <svg aria-hidden="true" viewBox="0 0 14 14"><path d="m5 2 5 5-5 5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>` : ""}
            <div class="fy-setup-card fy-edit-setting">
                ${switchMarkup("private", EDIT_COPY.privateTitle, SETUP_ICONS.lock, state.isPrivate, state.locked || state.privacySaving)}
                <p class="fy-setup-detail">${esc(state.locked ? EDIT_COPY.privateLocked : EDIT_COPY.privateExplainer)}</p>
                ${noticeMarkup(state.privacyError)}
            </div>
            ${identity.follow_lists_available ? `<div class="fy-setup-card fy-edit-setting">
                ${switchMarkup("lists", EDIT_COPY.listsTitle, SETUP_ICONS.people, state.showLists, state.listsSaving)}
                <p class="fy-setup-detail">${esc(EDIT_COPY.listsExplainer)}</p>
                ${noticeMarkup(state.listsError)}
            </div>` : ""}
            <div data-edit-privacy></div>
            <div data-edit-consent></div>`;
        body.querySelector("[data-edit-consent]").replaceWith(consent);
        if (privacyCards) body.querySelector("[data-edit-privacy]").replaceWith(privacyCards);
        if (focused) {
            const input = body.querySelector(`[data-edit-input="${focused}"]`);
            if (input && !input.disabled) {
                input.focus({ preventScroll: true });
                try { input.setSelectionRange(...caret); } catch (_) { /* nothing */ }
            }
        }
        renderSave();
    }

    async function loadAvatar() {
        if (latest.has_avatar === false && !state.avatar) return;
        try {
            const url = await setupAPI.avatar(identity.id);
            if (url?.startsWith("blob:")) urls.add(url);
            if (url) state.avatar = url;
        } catch (_) { /* keep what shows */ }
        // A late photo should never replace a field or button under a finger.
        if (dialog.open) body.querySelector(".fy-setup-avatar")?.replaceWith(avatarNode());
    }

    function avatarNode() {
        const template = document.createElement("template");
        template.innerHTML = avatarImage(state.avatar, 72);
        return template.content.firstElementChild;
    }

    async function importVideos(retry = false) {
        if (!onImport || (!retry && !canImport()) || state.working || state.preparingPhoto || state.privacySaving) return;
        state.working = true;
        render();
        try {
            let fresh;
            if (retry) {
                const list = await setupAPI.profiles().catch(() => null);
                fresh = (Array.isArray(list) ? list : list?.identities || []).find((item) => item.id === identity.id);
            } else {
                const result = await onImport({ ...latest, is_private: state.isPrivate, private_locked: state.locked }, () => dialog.open);
                if (!result) return;
                fresh = result.identity;
            }
            // Preserve drafts, and never save the pre-import defaults over newly matched fields.
            if (!fresh || fresh.id !== identity.id) {
                state.refreshFailed = true;
                state.error = SETUP_COPY.loadFailed;
                return;
            }
            if (state.username === latest.username) state.username = fresh.username;
            if (state.bio === bioOf(latest)) state.bio = bioOf(fresh);
            latest = fresh;
            state.refreshFailed = false;
            state.error = null;
            state.avatar = null;
            await loadAvatar();
        } finally {
            state.working = false;
            render();
        }
    }

    // A conflict rejects the entire edit. Read only this editor's profile
    // and retain the draft until its owner deliberately saves again.
    async function refreshSong() {
        if (!current() || state.working) return;
        state.working = true;
        state.songConflict = "retry";
        render();
        const list = await setupAPI.profiles().catch(() => null);
        if (!current()) return;
        const fresh = (Array.isArray(list) ? list : list?.identities || []).find(item => item.id === identity.id);
        if (fresh?.favorite_song_available === true && (!fresh.favorite_song || fresh.favorite_song.track_id)) {
            if (state.username === latest.username) state.username = fresh.username;
            if (state.bio === bioOf(latest)) state.bio = bioOf(fresh);
            latest = fresh;
            state.publishedSong = fresh.favorite_song ?? null;
            state.songConflict = "review";
        }
        state.working = false;
        render();
        body.querySelector(".fy-privacy-card .fy-setup-notice")?.scrollIntoView({ block: "nearest" });
    }

    async function save() {
        if (!current() || state.working || state.songConflict === "retry") return;
        const checked = checkEdit(state);
        if (!checked.ok) {
            state.error = checked.message;
            return render();
        }
        state.working = true;
        state.saving = true;
        state.error = null;
        render();
        const song = identity.favorite_song_available === true && changedSong() ? state.song : undefined;
        try {
            const edited = await setupAPI.edit(identity.id, {
                username: checked.username, bio: state.bio,
                ...(song !== undefined ? { song, expectedSong: state.publishedSong } : {}),
            });
            if (!current()) return;
            latest = edited || latest;
            return finish(latest);
        } catch (error) {
            if (!current()) return;
            state.working = false;
            state.saving = false;
            if (song !== undefined && error?.status === 409 && errorCode(error) === "favorite_song_conflict") {
                return refreshSong();
            }
            state.error = errorDetail(error) || EDIT_COPY.editFailed;
            render();
        }
    }

    async function uploadPhoto(jpeg) {
        state.working = true;
        state.error = null;
        render();
        try {
            await setupAPI.uploadAvatar(identity.id, jpeg);
            // The header, the switcher and Manage show the new photo.
            globalThis.dispatchEvent?.(new CustomEvent("valid:for-you-profiles"));
            try {
                const url = await setupAPI.avatar(identity.id);
                if (url?.startsWith("blob:")) urls.add(url);
                state.avatar = url;
            } catch (_) {
                state.error = EDIT_COPY.photoSavedNoPreview;
            }
        } catch (error) {
            // A lost answer may follow a saved photo: show what the server has.
            const url = await setupAPI.avatar(identity.id).catch(() => null);
            if (url) { urls.add(url); state.avatar = url; }
            state.error = errorDetail(error) || EDIT_COPY.photoUnconfirmed;
        } finally {
            state.working = false;
        }
        render();
    }

    async function setPrivate(value) {
        if (state.privacySaving || (state.locked && !value) || value === state.isPrivate) return render();
        const before = state.isPrivate;
        state.privacySaving = true;
        state.isPrivate = value;
        state.privacyError = null;
        render();
        try {
            const updated = await setupAPI.setPrivate(identity.id, value);
            state.isPrivate = Boolean(updated?.is_private ?? value);
            state.locked = Boolean(updated?.private_locked);
        } catch (error) {
            state.isPrivate = before;
            if (errorCode(error) === "for_you_profile_private_locked") {
                state.locked = true;
                state.isPrivate = true;
            } else {
                state.privacyError = error?.unconfirmed ? EDIT_COPY.settingUnconfirmed : privacyFailure(error);
            }
        } finally {
            state.privacySaving = false;
        }
        render();
    }

    async function setShowLists(value) {
        if (state.listsSaving || value === state.showLists) return render();
        const before = state.showLists;
        state.listsSaving = true;
        state.showLists = value;
        state.listsError = null;
        render();
        try {
            const updated = await setupAPI.setShowFollowLists(identity.id, value);
            state.showLists = updated?.show_follow_lists ?? value;
        } catch (error) {
            state.showLists = before;
            state.listsError = error?.unconfirmed ? EDIT_COPY.settingUnconfirmed : EDIT_COPY.changeFailed;
        } finally {
            state.listsSaving = false;
        }
        render();
    }

    body.addEventListener("input", (event) => {
        const field = event.target.dataset.editInput;
        if (!field) return;
        state[field] = event.target.value;
        if (field === "username") renderSave();
    });
    body.addEventListener("change", (event) => {
        const key = event.target.dataset.editSwitch;
        if (key === "private") void setPrivate(event.target.checked);
        else if (key === "lists") void setShowLists(event.target.checked);
    });
    dialog.addEventListener("click", (event) => {
        const choice = event.target.closest("[data-setup]")?.dataset.setup;
        if (choice === "retry-song") return refreshSong();
        if (choice === "keep-song") {
            state.song = state.publishedSong;
            state.songConflict = null;
            return render();
        }
        const button = event.target.closest("[data-edit]");
        if (!button || button.disabled) return undefined;
        switch (button.dataset.edit) {
            case "cancel": return finish(null);
            case "save": return save();
            case "remove-song": state.song = null; return render();
            case "song":
                return import("./profile-song.js").then(({ pickSong }) => {
                    if (dialog.open && !state.working) pickSong(dialog, setupAPI, identity, state.song, song => {
                        state.song = song;
                        render();
                    });
                });
            case "import": return importVideos();
            case "refresh": return importVideos(true);
            case "photo":
                fileInput.value = "";
                return fileInput.click();
            default: return undefined;
        }
    });
    fileInput.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        const { photo, error } = await pickPhoto(file, { onPreparing: (on) => { state.preparingPhoto = on; render(); } });
        if (error) {
            state.error = error;
            render();
        } else if (photo) {
            await uploadPhoto(photo);
        }
    });
    dialog.addEventListener("cancel", (event) => {
        event.preventDefault();
        if (!state.working && !state.preparingPhoto) finish(null);
    });
    const syncImport = () => {
        if (dialog.open && onImport && Boolean(dialog.querySelector("[data-edit=import]")) !== Boolean(canImport())) render();
    };
    window.addEventListener("valid:config-refreshed", syncImport);
    onProfileDismiss(dialog, () => {
        window.removeEventListener("valid:config-refreshed", syncImport);
        dialog.remove();
        for (const url of urls) URL.revokeObjectURL(url);
        if (!finished) { finished = true; settle(null); }
    });

    document.body.append(dialog);
    render();
    dialog.showModal();
    privacyCards = createPrivacyCards(dialog, identity, setupAPI);
    body.querySelector("[data-edit-privacy]").replaceWith(privacyCards);
    dialog.querySelector("[data-edit=cancel]").focus({ preventScroll: true });
    void loadAvatar();
    return done;
}

// Edit and Find friends share one opt-in control. A lost response must
// never be displayed as a confirmed change.
export function suggestionConsentCard(identity, setupAPI, current) {
    // The editor can open before a signed-in For You session is attached.
    // Keep the draft available without offering an unbound privacy control.
    if (!forYouUserId() || !forYouScreens()?.api) return document.createDocumentFragment();
    const card = document.createElement("div");
    card.className = "fy-setup-card fy-edit-setting";
    const state = { suggest: null, suggestWorking: false, suggestError: null };
    const choice = friendConsent(identity.id, setupAPI);
    function render() {
        card.innerHTML = `${state.suggest !== null
                    ? switchMarkup("suggest", EDIT_COPY.suggestTitle, "", state.suggest, state.suggestWorking)
                    : state.suggestWorking ? '<div class="fy-setup-loading"><span class="fy-setup-spinner" aria-hidden="true"></span></div>'
                        : `<button class="fy-setup-secondary fy-edit-load" type="button" data-edit="load-suggest">${esc(EDIT_COPY.loadSetting)}</button>`}
                <p class="fy-setup-detail fy-edit-small">${esc(EDIT_COPY.suggestDetail)}</p>
                ${noticeMarkup(state.suggestError)}`;
    }

    async function loadSuggest() {
        if (state.suggestWorking) return;
        state.suggestWorking = true;
        render();
        state.suggest = await choice.load();
        if (!choice.current()) return;
        state.suggestWorking = false;
        state.suggestError = state.suggest === null ? EDIT_COPY.settingLoadFailed : null;
        if (state.suggest) {
            rememberFriendChoice(identity.id);
            removePrompt();
        }
        render();
    }

    function removePrompt() {
        const prompt = document.querySelector("[data-fy-friend-ask]");
        if (prompt?.dataset.fyFriendAsk === identity.id) prompt.remove();
    }

    async function setSuggest(value) {
        if (!current() || !choice.current() || state.suggestWorking || state.suggest === null) return;
        state.suggestWorking = true;
        render();
        // The editor may close while the write is still in flight. Keep
        // the old prompt from offering a conflicting choice underneath it.
        removePrompt();
        const confirmed = await choice.save(value);
        if (!choice.current()) return;
        state.suggest = confirmed;
        state.suggestError = confirmed === value ? null : confirmed === null ? EDIT_COPY.settingUnconfirmed : EDIT_COPY.settingFailed;
        state.suggestWorking = false;
        render();
    }

    card.addEventListener("click", event => {
        if (current() && event.target.closest("[data-edit=load-suggest]")) void loadSuggest();
    });
    card.addEventListener("change", event => void setSuggest(event.target.checked));
    void loadSuggest();
    return card;
}
