// The For You profile setup, opened by an action that needs a profile (six7
// ios Views/Feed/ForYou/ForYouProfileSwitcher.swift ForYouProfilePromptSheet,
// Views/Profile/ForYouProfileSetupScreen.swift, ViewModels/Profile/
// ForYouProfileSetupModel.swift, PostingIdentitiesModel.swift): one screen,
// "Not now" to back out, the roles card, then the card prefilled from the
// main profile (handle, photo review, bio), the honest line and Create
// @handle; or, with several profiles and none chosen, the chooser. Asked for
// by an action, so no Find friends step: the action goes through at once.
// The web never calls `for-you-profiles/auto`.

import {
    MAX_PROFILES, SETUP_COPY as C, STARTS_PRIVATE, checkDraft, createJournal, createTitle, creationFailure,
    errorCode, mainPhotoPath, newRequestId, normalizedHandle, refusalMessage, setupPhase,
} from "./setup-model.js";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const svg = (body) => `<svg class="fy-setup-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;

// SF Symbols the iPhone screen uses, drawn for the web.
export const SETUP_ICONS = {
    people: svg('<circle cx="8.5" cy="8" r="3.4" fill="currentColor"/><circle cx="16.5" cy="9" r="2.8" fill="currentColor"/><path d="M2.5 19c.6-3.6 3-5.6 6-5.6s5.4 2 6 5.6Zm12.7 0c-.3-2-1.1-3.6-2.3-4.7.9-.5 2-.8 3.1-.8 2.6 0 4.6 1.8 5.2 5.5Z" fill="currentColor"/>'),
    play: svg('<rect x="2.5" y="4.5" width="19" height="15" rx="3.5" fill="currentColor"/><path d="M10 9v6l5-3Z" fill="var(--white)"/>'),
    globe: svg('<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3Z" fill="none" stroke="currentColor" stroke-width="2"/>'),
    personPlus: svg('<circle cx="9.5" cy="8" r="3.6" fill="currentColor"/><path d="M3 19.5c.6-3.8 3.1-6 6.5-6s5.9 2.2 6.5 6Z" fill="currentColor"/><path d="M18.5 7v6M15.5 10h6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
    stack: svg('<rect x="7" y="7" width="13" height="13" rx="2.5" fill="currentColor"/><path d="M4 16V6.5A2.5 2.5 0 0 1 6.5 4H16" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>'),
    check: svg('<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="m8 12.3 2.7 2.7L16.2 9.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'),
    photo: svg('<rect x="3" y="5" width="18" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="10" r="1.8" fill="currentColor"/><path d="m4.5 17.5 5-4.5 3.5 3 2.5-2 4 3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'),
    noPhoto: svg('<circle cx="10.5" cy="10.5" r="8" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="10.5" cy="8.5" r="2.6" fill="currentColor"/><path d="M5.6 16.2c1.2-1.8 2.9-2.7 4.9-2.7s3.7.9 4.9 2.7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m16.5 16.5 5 5m0-5-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
    problem: svg('<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 7v6" stroke="var(--white)" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="16.6" r="1.4" fill="var(--white)"/>'),
    note: svg('<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 11v6" stroke="var(--white)" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="7.4" r="1.4" fill="var(--white)"/>'),
    lock: svg('<rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="currentColor"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" stroke="currentColor" stroke-width="2.2" fill="none"/>'),
    person: svg('<circle cx="12" cy="9" r="4.2" fill="currentColor"/><path d="M4.5 20.5c.9-4 3.7-6.3 7.5-6.3s6.6 2.3 7.5 6.3Z" fill="currentColor"/>'),
};

let stylesheet = null;
export function ensureSetupStyles() {
    stylesheet ||= new Promise((resolve) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL("./setup.css", import.meta.url).href;
        link.dataset.forYouSetupStyles = "";
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
        document.head.append(link);
    });
    return stylesheet;
}

export function avatarImage(url, size) {
    return `<span class="fy-setup-avatar" data-size="${size}" aria-hidden="true">${url ? `<img src="${esc(url)}" alt="" decoding="async">` : SETUP_ICONS.person}</span>`;
}

export function noticeMarkup(text, { tone = "problem", actionLabel = null, action = "" } = {}) {
    if (!text) return "";
    return `<div class="fy-setup-notice is-${tone}" role="${tone === "problem" ? "alert" : "status"}">
        ${tone === "problem" ? SETUP_ICONS.problem : SETUP_ICONS.note}
        <div><p>${esc(text)}</p>${actionLabel ? `<button class="fy-setup-compact" type="button" data-setup="${esc(action)}">${esc(actionLabel)}</button>` : ""}</div>
    </div>`;
}

/** "Why separate?": the sheet with what stays on the main profile. */
export function openWhySheet() {
    return new Promise((resolve) => {
        const dialog = document.createElement("dialog");
        dialog.className = "fy-setup-why";
        dialog.setAttribute("aria-labelledby", "fySetupWhyTitle");
        dialog.innerHTML = `<div class="fy-setup-why-body">
            <h2 id="fySetupWhyTitle">${esc(C.whyTitle)}</h2>
            <ul class="fy-setup-card">${C.whyPoints.map(([icon, text]) => `<li>${SETUP_ICONS[icon]}<span>${esc(text)}</span></li>`).join("")}</ul>
            <button class="fy-setup-primary" type="button" data-why-done>${esc(C.gotIt)}</button>
        </div>`;
        const close = () => dialog.close();
        dialog.querySelector("[data-why-done]").addEventListener("click", close);
        dialog.addEventListener("click", (event) => { if (event.target === dialog) close(); });
        dialog.addEventListener("close", () => { dialog.remove(); resolve(); }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector("[data-why-done]").focus({ preventScroll: true });
    });
}

/** A picked photo through the same circle crop as the main profile photo: a canvas JPEG (no metadata). */
export async function pickPhoto(file, { onPreparing } = {}) {
    onPreparing?.(true);
    try {
        const { cropAvatar } = await import("../avatar-crop.js");
        try {
            return { photo: await cropAvatar(file, { title: C.cropTitle, instructions: C.cropInstructions }) };
        } catch (error) {
            return { error: error?.code === "decode-failed" ? C.photoUnreadable : C.photoUnprepared };
        }
    } catch (_) {
        return { error: C.photoUnprepared };
    } finally {
        onPreparing?.(false);
    }
}

/** ForYouMainPhoto.load: the main photo read for review, re-encoded at 1024 px (never its URL). */
export async function loadMainPhoto(urls) {
    for (const url of urls) {
        try {
            const response = await fetch(url, { mode: "cors", credentials: "omit", cache: "force-cache" });
            if (response.status !== 200) continue;
            const blob = await response.blob();
            if (blob.size > 5 * 1024 * 1024) return null;
            const bitmap = await createImageBitmap(blob);
            const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const context = canvas.getContext("2d");
            context.fillStyle = "#fff";
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            bitmap.close?.();
            const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
            if (jpeg) return new File([jpeg], "avatar.jpg", { type: "image/jpeg" });
        } catch (_) { /* the next host, or none */ }
    }
    return null;
}

/**
 * First photos that still didn't upload after their tries (PostingIdentitiesModel
 * unsentPhotos): Manage profiles shows "Photo didn't upload." with Retry.
 * Kept in memory for the signed-in account only (cleared at sign-out).
 */
export const unsentFirstPhotos = new Map();
export function forgetUnsentFirstPhotos() { unsentFirstPhotos.clear(); }

/** A first photo after Create: in the background, three tries; one already there counts as sent. */
export function sendFirstPhoto(setupAPI, identityId, jpeg, { pause = (attempt) => attempt * 2000, getUserId = null } = {}) {
    // Only ever under the account that chose it: a sign-out (or another
    // account signing in) between tries stops it.
    const owner = getUserId?.() ?? null;
    const sameAccount = () => !getUserId || getUserId() === owner;
    return (async () => {
        for (let attempt = 1; attempt <= 3; attempt += 1) {
            if (!sameAccount()) return false;
            try {
                await setupAPI.uploadAvatar(identityId, jpeg, { onlyIfAbsent: true });
                unsentFirstPhotos.delete(identityId);
                return true;
            } catch (error) {
                if (error?.status === 409 && errorCode(error) === "avatar_already_present") { unsentFirstPhotos.delete(identityId); return true; }
                if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, pause(attempt)));
            }
        }
        if (sameAccount()) unsentFirstPhotos.set(identityId, jpeg);
        return false;
    })().then((sent) => {
        if (sent) unsentFirstPhotos.delete(identityId);
        globalThis.dispatchEvent?.(new CustomEvent("valid:for-you-profiles"));
        return sent;
    });
}

function draftCard({ handle = "", bio = "", offersMainPhoto = false } = {}) {
    return { handle, bio, offersMainPhoto, photo: offersMainPhoto ? "loadingMain" : "none", mainPhoto: null, chosen: null };
}

const draftPhoto = (card) => (card.photo === "main" ? card.mainPhoto : card.photo === "chosen" ? card.chosen : null);
const draftReady = (card) => Boolean(normalizedHandle(card.handle)) && card.photo !== "loadingMain";

/**
 * Shows setup over everything. Resolves { access: "profile", selection,
 * profile } once a For You profile is chosen or made, { access:
 * "friendsOnly", selection } for an account that can only watch, or null
 * when the person backs out (Not now).
 */
export async function openSetup({ setupAPI, user, getAPI, pause, variant = "setup", userId = null } = {}) {
    await ensureSetupStyles();
    // "another": PostingIdentityCreateSheet, from Manage profiles: nothing
    // copied from the main profile, Cancel, and no choice of profile after.
    const another = variant === "another";
    const journal = createJournal(user?.id ?? userId);
    const mainPath = another ? null : mainPhotoPath(user);
    const state = {
        phase: "loading",
        profiles: [],
        message: null,
        selectWorking: false,
        creator: { hasLoaded: false, working: false, error: null, pending: null, lastCreated: null },
        card: another ? draftCard() : draftCard({ handle: user?.username || "", bio: user?.bio || "", offersMainPhoto: Boolean(mainPath) }),
        another: draftCard(),
        creatingAnother: false,
        creating: false,
        preparingPhoto: false,
        avatars: new Map(),
    };
    const urls = new Set();
    const objectURL = (blob) => {
        if (!blob) return null;
        const url = URL.createObjectURL(blob);
        urls.add(url);
        return url;
    };
    const previews = new WeakMap();
    const preview = (blob) => {
        if (!blob) return null;
        if (!previews.has(blob)) previews.set(blob, objectURL(blob));
        return previews.get(blob);
    };

    const dialog = document.createElement("dialog");
    dialog.className = "fy-setup";
    dialog.setAttribute("aria-labelledby", "fySetupTitle");
    dialog.dataset.forYouSetup = "";
    dialog.innerHTML = `<header class="fy-setup-bar">
            <button class="fy-setup-text-button" type="button" data-setup="not-now">${esc(another ? C.cancel : C.notNow)}</button>
        </header>
        <div class="fy-setup-scroll">
            <div class="fy-setup-body">
                <h2 class="fy-setup-title" id="fySetupTitle">${esc(another ? C.newProfileTitle : C.title)}</h2>
                <div class="fy-setup-card fy-setup-roles"${another ? " hidden" : ""}>
                    <p>${SETUP_ICONS.people}<span><span class="fy-setup-ink">${esc(C.mainRole)}</span> · ${esc(C.mainRoleDetail)}</span></p>
                    <hr>
                    <p>${SETUP_ICONS.play}<span><span class="fy-setup-ink">${esc(C.forYouRole)}</span> · ${esc(C.forYouRoleDetail)}</span></p>
                </div>
                <div class="fy-setup-content" data-setup-content aria-live="polite"></div>
            </div>
        </div>
        <input type="file" accept="image/*" data-setup-file hidden>`;
    const content = dialog.querySelector("[data-setup-content]");
    const fileInput = dialog.querySelector("[data-setup-file]");

    let settle;
    const done = new Promise((resolve) => { settle = resolve; });
    let finished = false;
    function finish(result) {
        if (finished) return;
        finished = true;
        dialog.close();
        settle(result);
    }

    // ---- reads -------------------------------------------------------------
    async function load() {
        state.phase = state.phase === "unavailable" ? "loading" : state.phase;
        state.creator.working = true;
        render();
        let selection;
        let profiles;
        try {
            selection = another ? null : await setupAPI.selection();
            if (selection?.for_you_mode === "watch_only" || selection?.for_you_mode === "friends_only") {
                return finish({ access: "friendsOnly", selection });
            }
            profiles = await setupAPI.profiles();
        } catch (error) {
            state.phase = "unavailable";
            state.message = refusalMessage(error) || C.loadFailedConnection;
            state.creator.working = false;
            return render();
        }
        const list = Array.isArray(profiles) ? profiles : profiles?.identities || [];
        state.creator.pending = state.creator.pending || journal.load();
        state.creator.hasLoaded = true;
        state.creator.working = false;
        if (another) {
            state.profiles = list;
            state.phase = "create";
            state.message = null;
            return render();
        }
        const next = setupPhase(selection, list);
        state.profiles = next.profiles || [];
        if (next.phase === "ready") return finish({ access: "profile", selection, profile: next.profile });
        state.phase = next.phase;
        state.message = next.message || null;
        render();
        if (next.phase === "choose") for (const profile of state.profiles) void loadAvatar(profile);
    }

    async function loadAvatar(profile) {
        if (profile.has_avatar === false || state.avatars.has(profile.id)) return;
        state.avatars.set(profile.id, null);
        try {
            const url = await setupAPI.avatar(profile.id);
            if (url?.startsWith("blob:")) urls.add(url);
            state.avatars.set(profile.id, url);
            const slot = content.querySelector(`[data-setup-avatar="${CSS.escape(profile.id)}"]`);
            if (slot && url) slot.outerHTML = avatarImage(url, 48).replace("<span ", `<span data-setup-avatar="${esc(profile.id)}" `);
        } catch (_) { /* the glyph stays */ }
    }

    async function loadMain(card) {
        if (!card.offersMainPhoto) return;
        const sources = [getAPI?.()?.assetURL?.(mainPath)].filter(Boolean);
        try {
            const { publicMediaCandidates } = await import("../media-url.js");
            for (const url of publicMediaCandidates(sources[0] || mainPath)) if (!sources.includes(url)) sources.push(url);
        } catch (_) { /* the one URL */ }
        const photo = await loadMainPhoto(sources);
        card.mainPhoto = photo;
        if (card.photo === "loadingMain" || card.photo === "mainFailed") card.photo = photo ? "main" : "mainFailed";
        render();
    }

    // ---- writes ------------------------------------------------------------
    async function select(identityId) {
        const profile = state.profiles.find((item) => item.id === identityId);
        if (state.selectWorking || !profile) return;
        state.selectWorking = true;
        state.message = null;
        render();
        try {
            const selection = await setupAPI.select(identityId);
            return finish({ access: "profile", selection: selection?.identity_id ? selection : { identity_id: identityId, for_you_mode: "profile" }, profile });
        } catch (error) {
            // The server may have kept a choice whose answer was lost.
            const confirmed = await setupAPI.selection().catch(() => null);
            if (confirmed?.identity_id === identityId) return finish({ access: "profile", selection: confirmed, profile });
            state.phase = "choose";
            state.message = refusalMessage(error) || C.choiceFailed;
        } finally {
            state.selectWorking = false;
        }
        render();
    }

    function canCreate() {
        const { creator } = state;
        return creator.hasLoaded && !creator.working && !creator.pending && state.profiles.length < MAX_PROFILES;
    }

    async function create(card) {
        if (!canCreate()) return;
        state.creator.lastCreated = null;
        const photo = draftPhoto(card);
        const checked = checkDraft({ handle: card.handle, bio: card.bio, photoBytes: photo?.size || 0 });
        if (!checked.ok) {
            state.creator.error = checked.message;
            return render();
        }
        const pending = { username: checked.username, requestId: newRequestId(), bio: checked.bio, photo, hadPhoto: Boolean(photo) };
        try {
            journal.save(pending);
        } catch (_) {
            state.creator.error = C.requestNotSaved;
            return render();
        }
        state.creating = true;
        state.creator.pending = pending;
        await send(pending);
        state.creating = false;
        await afterCreation();
    }

    async function send(pending, { includePhoto = true } = {}) {
        state.creator.working = true;
        state.creator.error = null;
        render();
        try {
            const identity = await setupAPI.create({ username: pending.username, bio: pending.bio, requestId: pending.requestId });
            state.profiles = [...state.profiles.filter((item) => item.id !== identity.id), identity].sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
            state.creator.lastCreated = identity;
            // The photo goes up in the background; creating never waits on it.
            if (includePhoto && pending.photo) void sendFirstPhoto(setupAPI, identity.id, pending.photo, { pause, getUserId: () => getAPI?.()?.user?.id ?? null });
            journal.clear();
            state.creator.pending = null;
        } catch (error) {
            const failure = creationFailure(error, pending.username);
            if (failure.final) {
                journal.clear();
                state.creator.pending = null;
            }
            state.creator.error = failure.message;
        } finally {
            state.creator.working = false;
        }
    }

    /** A confirmed creation becomes the For You profile when it's the only one. */
    async function afterCreation() {
        if (state.creator.pending) return render();
        const created = state.creator.lastCreated;
        if (!created) return render();
        if (another) return finish({ access: "created", profile: created });
        let selection;
        try {
            selection = await setupAPI.selection();
        } catch (_) {
            return load();
        }
        if (selection?.identity_id) {
            const profile = state.profiles.find((item) => item.id === selection.identity_id);
            if (profile) return finish({ access: "profile", selection, profile });
            return load();
        }
        const list = await setupAPI.profiles().then((value) => (Array.isArray(value) ? value : value?.identities || [])).catch(() => state.profiles);
        state.profiles = list.sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
        if (state.profiles.length === 1 && state.profiles[0].id === created.id) return select(created.id);
        state.phase = state.profiles.length ? "choose" : "create";
        render();
    }

    async function retryPending({ withoutPhoto = false } = {}) {
        const pending = state.creator.pending;
        if (!pending || state.creator.working) return;
        await send(pending, { includePhoto: !withoutPhoto });
        await afterCreation();
    }

    // ---- markup ------------------------------------------------------------
    function photoPills(card, working) {
        const pill = (key, label, icon, selected, disabled) => `<button class="fy-setup-pill${selected ? " is-selected" : ""}" type="button" data-setup="${key}" aria-pressed="${selected}"${disabled ? " disabled" : ""}>${icon}<span>${esc(label)}</span></button>`;
        return `<div class="fy-setup-photo-review">
            <p class="fy-setup-label">${esc(card.offersMainPhoto ? C.mainPhotoLabel : C.photoLabel)}</p>
            ${card.photo === "mainFailed" ? noticeMarkup(C.mainPhotoFailed, { actionLabel: C.retry, action: "retry-main" }) : ""}
            <div class="fy-setup-pills">
                ${card.offersMainPhoto ? pill("use-main", C.useThisPhoto, SETUP_ICONS.check, card.photo === "main", !card.mainPhoto || working) : ""}
                ${pill("choose-photo", card.offersMainPhoto ? C.chooseAnother : C.choosePhoto, SETUP_ICONS.photo, card.photo === "chosen", working)}
                ${pill("no-photo", C.noPhoto, SETUP_ICONS.noPhoto, card.photo === "none", working || card.photo === "loadingMain")}
            </div>
        </div>`;
    }

    function cardMarkup(card) {
        const working = state.creator.working || state.preparingPhoto;
        const problem = state.creator.error || (state.phase === "create" ? state.message : null);
        return `<div class="fy-setup-card fy-setup-create" data-setup-card>
            <div class="fy-setup-row">
                <span class="fy-setup-avatar-wrap">${avatarImage(preview(draftPhoto(card)), 72)}${card.photo === "loadingMain" ? '<span class="fy-setup-spinner" aria-hidden="true"></span>' : ""}</span>
                <label class="fy-setup-field fy-setup-handle">
                    <span class="fy-setup-label">${esc(C.handle)}</span>
                    <span class="fy-setup-input-wrap"><span aria-hidden="true">@</span><input data-setup-input="handle" type="text" inputmode="text" autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck="false" maxlength="80" placeholder="${esc(C.handlePlaceholder)}" value="${esc(card.handle)}"${working ? " disabled" : ""}></span>
                </label>
            </div>
            ${photoPills(card, working)}
            <label class="fy-setup-field">
                <span class="fy-setup-label">${esc(C.bio)}</span>
                <textarea data-setup-input="bio" rows="2" maxlength="400" placeholder="${esc(C.bioPlaceholder)}" aria-description="${esc(C.bioSafety)}"${working ? " disabled" : ""}>${esc(card.bio)}</textarea>
            </label>
            <p class="fy-setup-hint" aria-hidden="true">${esc(C.bioSafety)}</p>
            ${noticeMarkup(problem)}
        </div>
        <div class="fy-setup-honest">
            ${STARTS_PRIVATE ? `<p class="fy-setup-private">${SETUP_ICONS.lock}<span>${esc(C.teenDefault)}</span></p>` : ""}
            <p>${esc(C.sharedLogin)}</p>
            <button class="fy-setup-link" type="button" data-setup="why">${esc(C.whyLink)}</button>
        </div>
        <button class="fy-setup-primary${state.creator.working ? " is-working" : ""}" type="button" data-setup="create"${createDisabled(card) ? " disabled" : ""} aria-busy="${state.creator.working}"><span data-setup-create-title></span></button>`;
    }

    function createDisabled(card) {
        return !draftReady(card) || !canCreate() || state.selectWorking || state.preparingPhoto;
    }

    function pendingMarkup(pending) {
        const working = state.creator.working;
        if (another) {
            return `<div class="fy-setup-card fy-setup-pending">
            <p class="fy-setup-body-text">${esc(C.finishFirst(pending.username))}</p>
            ${noticeMarkup(state.creator.error)}
            <button class="fy-setup-primary fy-setup-medium${working ? " is-working" : ""}" type="button" data-setup="retry-pending"${working ? " disabled" : ""} aria-busy="${working}">${esc(C.retry)}</button>
            ${pending.photo ? `<button class="fy-setup-secondary" type="button" data-setup="without-photo"${working ? " disabled" : ""}>${esc(C.continueWithoutPhoto)}</button>` : ""}
        </div>`;
        }
        return `<div class="fy-setup-card fy-setup-pending">
            <div class="fy-setup-row">
                ${avatarImage(preview(pending.photo), 64)}
                <div><p class="fy-setup-pending-handle">@${esc(pending.username)}</p><p class="fy-setup-detail">${esc(C.pendingSaved)}</p></div>
            </div>
            ${noticeMarkup(state.creator.error)}
            <button class="fy-setup-primary fy-setup-medium${working ? " is-working" : ""}" type="button" data-setup="retry-pending"${working ? " disabled" : ""} aria-busy="${working}">${esc(C.retry)}</button>
            ${pending.photo ? `<button class="fy-setup-secondary" type="button" data-setup="without-photo"${working ? " disabled" : ""}>${esc(C.continueWithoutPhoto)}</button>` : ""}
        </div>`;
    }

    function creationMarkup(card) {
        if (state.creator.pending && !state.creating) return pendingMarkup(state.creator.pending);
        if (state.creator.hasLoaded) return cardMarkup(card);
        if (state.creator.working) return spinner();
        return `<div class="fy-setup-card">${noticeMarkup(state.creator.error || C.loadFailed, { actionLabel: C.tryAgain, action: "reload" })}</div>`;
    }

    function chooserMarkup() {
        return `<section class="fy-setup-chooser" aria-labelledby="fySetupChooseTitle">
            <h3 id="fySetupChooseTitle">${esc(C.chooseTitle)}</h3>
            ${state.profiles.map((profile) => `<div class="fy-setup-card fy-setup-choice">
                ${avatarImage(state.avatars.get(profile.id), 48).replace("<span ", `<span data-setup-avatar="${esc(profile.id)}" `)}
                <div class="fy-setup-choice-text"><p class="fy-setup-choice-handle">@${esc(profile.username)}</p>${profile.bio ? `<p class="fy-setup-detail">${esc(profile.bio)}</p>` : ""}</div>
                <button class="fy-setup-compact" type="button" data-setup="use" data-setup-id="${esc(profile.id)}" aria-label="${esc(`Use @${profile.username} for For You`)}"${state.selectWorking ? " disabled" : ""}>${esc(C.use)}</button>
            </div>`).join("")}
            ${noticeMarkup(state.message)}
            ${state.profiles.length < MAX_PROFILES ? (state.creatingAnother ? creationMarkup(state.another) : `<button class="fy-setup-secondary" type="button" data-setup="create-another">${esc(C.createAnother)}</button>`) : ""}
        </section>`;
    }

    const spinner = () => '<div class="fy-setup-loading" aria-busy="true"><span class="fy-setup-spinner" aria-hidden="true"></span></div>';

    function activeCard() {
        // The first card unless the chooser is up (then "Create another"'s).
        return state.phase === "choose" ? state.another : state.card;
    }

    function render() {
        let html;
        if (state.phase === "loading") html = spinner();
        else if (state.phase === "unavailable") html = `<div class="fy-setup-card">${noticeMarkup(state.message || C.loadFailed, { actionLabel: C.tryAgain, action: "reload" })}</div>`;
        else if (state.phase === "create") html = creationMarkup(state.card);
        else html = state.creator.pending || !state.creator.hasLoaded ? creationMarkup(state.another) : chooserMarkup();
        // Create another can't be cancelled while its request is out (interactiveDismissDisabled).
        dialog.querySelector("[data-setup=not-now]").disabled = another && (state.creator.working || state.preparingPhoto);
        // Keep the field being typed in, and where the caret is.
        const focused = document.activeElement?.dataset?.setupInput;
        const caret = focused ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
        const focusedAction = !focused && dialog.contains(document.activeElement) ? document.activeElement?.dataset?.setup : null;
        content.innerHTML = html;
        patchCreateButton();
        if (focused) {
            const input = content.querySelector(`[data-setup-input="${focused}"]`);
            if (input && !input.disabled) {
                input.focus({ preventScroll: true });
                try { input.setSelectionRange(...caret); } catch (_) { /* textarea */ }
            }
        } else if (focusedAction) {
            content.querySelector(`[data-setup="${focusedAction}"]:not(:disabled)`)?.focus({ preventScroll: true });
        }
    }

    function patchCreateButton() {
        const card = activeCard();
        const button = content.querySelector("[data-setup=create]");
        if (!button) return;
        const label = button.querySelector("[data-setup-create-title]");
        label.textContent = createTitle(card.handle);
        label.classList.toggle("is-long", label.textContent.length > 22);
        button.disabled = createDisabled(card);
    }

    // ---- events ------------------------------------------------------------
    content.addEventListener("input", (event) => {
        const field = event.target.dataset.setupInput;
        if (!field) return;
        activeCard()[field] = event.target.value;
        if (field === "handle") patchCreateButton();
    });

    dialog.addEventListener("click", async (event) => {
        const button = event.target.closest("[data-setup]");
        if (!button || button.disabled) return;
        const card = activeCard();
        switch (button.dataset.setup) {
            case "not-now": return finish(null);
            case "reload": return load();
            case "why": return openWhySheet();
            case "use": return select(button.dataset.setupId);
            case "create": return create(card);
            case "retry-pending": return retryPending();
            case "without-photo": return retryPending({ withoutPhoto: true });
            case "create-another":
                state.creator.error = null;
                state.creatingAnother = true;
                render();
                return void content.querySelector("[data-setup-input=handle]")?.focus();
            case "use-main":
                if (card.mainPhoto) card.photo = "main";
                return render();
            case "no-photo":
                card.photo = "none";
                return render();
            case "retry-main":
                if (card.photo === "mainFailed") card.photo = "loadingMain";
                render();
                return loadMain(card);
            case "choose-photo":
                fileInput.value = "";
                return fileInput.click();
            default: return undefined;
        }
    });

    fileInput.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        const { photo, error } = await pickPhoto(file, {
            onPreparing: (on) => { state.preparingPhoto = on; render(); },
        });
        const card = activeCard();
        if (error) state.creator.error = error;
        else if (photo) {
            card.chosen = photo;
            card.photo = "chosen";
        }
        render();
    });

    dialog.addEventListener("cancel", (event) => {
        event.preventDefault();
        if (dialog.querySelector("[data-setup=not-now]").disabled) return;
        finish(null);
    });
    dialog.addEventListener("close", () => {
        dialog.remove();
        for (const url of urls) URL.revokeObjectURL(url);
        if (!finished) { finished = true; settle(null); }
    }, { once: true });

    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector("[data-setup=not-now]").focus({ preventScroll: true });
    void loadMain(state.card);
    void load();
    return done;
}
