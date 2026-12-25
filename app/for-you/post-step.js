// After Next: the post full screen, as For You will show it (six7 ios
// Views/Feed/ForYou/ForYouPostStep.swift, ForYouPostStepParts.swift,
// ForYouCarouselPostScreen.swift, ForYouCaptionEditor.swift,
// ForYouPostOptions.swift, Views/Profile/PostingIdentityPicker.swift).
// The caption is written where it sits on the post (tags and @mentions
// suggested as they're typed, tag chips under it); who can comment is the
// row above the audience pill and Post; Posting as is in the top bar. An
// empty caption is asked about once. Post renders the photos and hands the
// post to the queue; the recorder closes.

import { confirmSheet } from "../ui-dialogs.js";
import { drawPreview, renderPosted } from "./post-render.js";
import { frameAt } from "./post-video.js";
import { readyFonts } from "./post-text-render.js";
import {
    COMMENTS_FROM, COMMENTS_FROM_DETAILS, COMMENTS_FROM_TITLES, POST_COPY, asksForCaption, audienceTitle, beginToken,
    captionCountLine, captionCutLine, captionHighlights, captionTags, clampCaption, composerState, fitCaption, goPublicMessage,
    ignoredTagLine, insertMention, insertTag, keepAudience, noFollowersLine, offeredAudiences, postTitle, profileReach,
    readIdentity, showsParentLockLine, suggestedTags, tagCountLine, typedHandle, typedTag,
} from "./post-model.js";
import { AUDIENCE_ICON, POST_ICONS } from "./post-icons.js";
import { openPostSheet } from "./post-sheets.js";
import { esc } from "./view.js";
import { carouselTextPayloads } from "./post-editor-model.js";
import { projectTexts } from "./post-project.js";
import { soundFields } from "./post-sound-model.js";
import { SOUND_COPY, createSoundLoop } from "./post-sound.js";

const RECENT_KEEP = 12;
// ForYouPostOptions.reshareLine: a public video can be saved outside Valid.
const RESHARE_LINE = "People can save and reshare this video, even after you delete it.";
const EVERYONE_KEY = (userId) => `valid:forYou.everyoneConfirmed.${userId}`;
const RECENT_KEY = (userId) => `valid:forYou.recentTags.${userId}`;

function readList(key) {
    try { return JSON.parse(localStorage.getItem(key) || "[]").filter((item) => typeof item === "string"); } catch (_) { return []; }
}
function writeList(key, list) {
    try { localStorage.setItem(key, JSON.stringify(list)); } catch (_) { /* memory only */ }
}

/** ForYouRecentTags.record: a post went out with `caption`; its tags go first. */
export function recordRecentTags(userId, caption) {
    const posted = captionTags(caption);
    if (!posted.length) return;
    writeList(RECENT_KEY(userId), [...posted, ...readList(RECENT_KEY(userId)).filter((tag) => !posted.includes(tag))].slice(0, RECENT_KEEP));
}

/** The caption with its #tags and @handles coloured, as on the post. */
function captionMarkup(text) {
    const value = String(text || "");
    let at = 0;
    let html = "";
    for (const [start, end] of captionHighlights(value)) {
        if (start < at) continue;
        html += esc(value.slice(at, start)) + `<b class="fy-step-tagged">${esc(value.slice(start, end))}</b>`;
        at = end;
    }
    return html + esc(value.slice(at));
}

// The cover picker's words (ForYouPostStepMedia.swift ForYouVideoCoverPicker).
const COVER_LINE = "Drag to pick the frame for your profile grid, tag pages and shares.";
const COVER_FRAMES = 8;

export function createPostStep(flow, { model, back }) {
    const video = model.video || null;
    model.photos ||= [];
    const api = flow.api;
    const userId = flow.userId;
    let root = null;
    let selection;
    let identities = null;
    let failed = false;
    let loading = true;
    let validating = false;
    let posting = false;
    let message = null;
    let askedForCaption = false;
    let asking = false;
    let editing = null;
    let commentsOpen = false;
    let setting = null;
    let trending = [];
    const recent = readList(RECENT_KEY(userId));
    const avatars = new Map();
    const followers = new Map();

    // A video's sound is in the video; photos play theirs over them, as on the posted post.
    const loop = video ? null : createSoundLoop({ onFail: () => { if (root && !message) { message = SOUND_COPY.previewFailed; render(); } } });
    const sound = () => (video ? model.project?.sound : model.sound) || null;

    const state = () => {
        if (loading && !failed) return { kind: "loading" };
        const chosen = model.identityId === undefined ? selection?.identity_id : model.identityId;
        return composerState({ selection: selection && { ...selection, identity_id: chosen }, identities, failed });
    };
    const identity = () => state().identity || null;
    const busy = () => validating || posting;
    const canPost = () => state().kind === "postingAs";
    const audiences = () => offeredAudiences(identity());
    const audience = () => {
        const current = identity();
        return current ? keepAudience(current, model.audience) : model.audience || "followers";
    };
    const commentsFrom = () => {
        const current = identity();
        return current ? model.commentsByProfile[current.id] || current.defaultCommentsFrom : null;
    };

    // ---- loading ----------------------------------------------------------------------
    async function load() {
        loading = true;
        failed = false;
        render();
        try {
            const [nextSelection, list] = await Promise.all([api.selection(), api.identities()]);
            selection = nextSelection;
            identities = list.map(readIdentity).filter(Boolean);
            if (model.identityId === undefined && selection?.identity_id) model.identityId = String(selection.identity_id);
        } catch (error) {
            if (error?.staleAccount) return;
            failed = true;
        }
        loading = false;
        const current = identity();
        if (current) {
            model.audience = keepAudience(current, model.audience);
            void loadAvatar(current.id);
        }
        render();
    }

    async function loadAvatar(id) {
        if (avatars.has(id)) return;
        avatars.set(id, null);
        try {
            const url = await api.avatar(id);
            if (url) { avatars.set(id, url); render(); }
        } catch (_) { /* the placeholder stays */ }
    }

    async function loadFollowers(id) {
        if (followers.has(id)) return;
        followers.set(id, null);
        try {
            const stats = await api.stats(id);
            if (Number.isFinite(stats?.followers)) followers.set(id, stats.followers);
        } catch (_) { /* unknown: no count */ }
    }

    // ---- markup -----------------------------------------------------------------------
    function avatar(id, size) {
        const url = id ? avatars.get(id) : null;
        return url ? `<img class="fy-step-avatar" src="${esc(url)}" alt="" width="${size}" height="${size}">` : `<span class="fy-step-avatar is-empty">${POST_ICONS.person}</span>`;
    }

    function pillMarkup() {
        const current = state();
        if (current.kind === "watchOnly") return "";
        const chosen = model.identityId ?? selection?.identity_id ?? null;
        const title = !chosen ? POST_COPY.chooseProfile : current.identity ? `@${current.identity.username}` : POST_COPY.profileUnavailable;
        const disabled = busy() || loading || !identities;
        return `<button type="button" class="fy-step-pill" data-fy-step-identity aria-label="${POST_COPY.postingAs}, ${esc(title)}" ${disabled ? "disabled" : ""}>
            ${avatar(current.identity?.id, 26)}<span>${esc(title)}</span>${loading ? `<span class="fy-spinner is-small" aria-hidden="true"></span>` : POST_ICONS.chevronDown}
        </button>`;
    }

    function noticesMarkup() {
        const current = state();
        const notice = (text, action = null, label = null, tone = "") => `<div class="fy-step-notice ${tone}"><p>${esc(text)}</p>${action ? `<button type="button" data-fy-step-notice="${action}">${esc(label)}</button>` : ""}</div>`;
        let html = "";
        if (current.kind === "watchOnly") html += notice(POST_COPY.watchOnly, null, null, "is-note");
        if (current.kind === "needsSetup") html += notice(POST_COPY.needsSetup, "setup", POST_COPY.createProfile, "is-note");
        if (failed) html += notice(POST_COPY.profilesFailed, "retry", POST_COPY.retry);
        else if (current.kind === "unavailable") html += notice(POST_COPY.selectionGone);
        return html;
    }

    function chips() {
        return busy() ? [] : suggestedTags({ trending, recent, caption: model.caption });
    }

    function chipsMarkup(tags) {
        return tags.length ? `<div class="fy-step-chips" role="list">${tags.map((tag) => `<button type="button" class="fy-step-chip" role="listitem" data-fy-step-chip="${esc(tag)}" aria-label="Add #${esc(tag)}">#${esc(tag)}</button>`).join("")}</div>` : "";
    }

    function markup() {
        return `<div class="fy-step" data-fy-step>
            <div class="fy-step-media" data-fy-step-media>${video
        ? `<div class="fy-step-page is-video" data-fy-step-video-host></div>`
        : model.photos.map((photo, index) => `<div class="fy-step-page" data-fy-step-page="${photo.id}" role="img" aria-label="${esc([`Photo ${index + 1} of ${model.photos.length}`, ...(photo.edit.texts || []).map((text) => text.text)].join(". "))}"><canvas></canvas></div>`).join("")}</div>
            <div class="fy-step-scrim" aria-hidden="true"></div>
            <div class="fy-step-chrome" data-fy-step-chrome>
                <div class="fy-step-top">
                    <button type="button" class="fy-round is-over-media" data-fy-step-back aria-label="${POST_COPY.back}">${POST_ICONS.back}</button>
                    <div class="fy-step-identity" data-fy-step-identity-host></div>
                    <div class="fy-step-top-end">
                        <button type="button" class="fy-step-capsule" data-haptic="manual" data-fy-step-save aria-label="Save draft">${POST_ICONS.save}<span>Save</span></button>
                        ${video && model.videoPath !== "ingest" ? `<button type="button" class="fy-step-capsule" data-fy-step-cover aria-label="${POST_COPY.cover}">${POST_ICONS.photo}<span>${POST_COPY.cover}</span></button>` : ""}
                    </div>
                </div>
                <div class="fy-step-dots" data-fy-step-dots aria-hidden="true"></div>
                <div class="fy-step-body">
                    <div class="fy-step-meta">
                        <strong class="fy-step-handle" data-fy-step-handle></strong>
                        <p class="fy-step-sound" data-fy-step-sound hidden>${POST_ICONS.music}<span></span></p>
                        <div data-fy-step-caption-host></div>
                        <div data-fy-step-chips-host></div>
                    </div>
                    <div class="fy-step-rail" aria-hidden="true">${POST_ICONS.person}${POST_ICONS.railHeart}${POST_ICONS.railComment}${POST_ICONS.railShare}</div>
                </div>
                <div class="fy-step-footer">
                    <div data-fy-step-notices></div>
                    <p class="fy-step-message" data-fy-step-message role="status" hidden></p>
                    <div class="fy-step-ask" data-fy-step-ask hidden>
                        <strong>${POST_COPY.askTitle}</strong>
                        <p>${POST_COPY.askLine}</p>
                        <div><button type="button" class="fy-step-ask-add" data-fy-step-ask-add>${POST_COPY.askAdd}</button><button type="button" data-haptic="manual" class="fy-step-ask-post" data-fy-step-ask-post>${POST_COPY.askPostAnyway}</button></div>
                    </div>
                    <div data-fy-step-comments-host></div>
                    <div class="fy-step-actions">
                        <button type="button" class="fy-step-audience" data-fy-step-audience></button>
                        <button type="button" class="fy-step-post" data-haptic="manual" data-fy-step-post>${POST_COPY.post}</button>
                    </div>
                </div>
            </div>
            <div data-fy-step-overlay></div>
        </div>`;
    }

    function render() {
        if (!root) return;
        const current = state();
        root.querySelector("[data-fy-step-identity-host]").innerHTML = pillMarkup();
        root.querySelector("[data-fy-step-back]").disabled = busy();
        root.querySelector("[data-fy-step-save]").disabled = busy();
        root.querySelector("[data-fy-step-handle]").textContent = current.identity ? `@${current.identity.username}` : POST_COPY.yourPost;
        const playing = root.querySelector("[data-fy-step-sound]");
        playing.hidden = !sound();
        playing.lastElementChild.textContent = sound()?.title || "";
        const caption = model.caption;
        root.querySelector("[data-fy-step-caption-host]").innerHTML = caption
            ? `<button type="button" class="fy-step-caption" data-fy-step-caption aria-label="Caption, ${esc(caption)}" title="${POST_COPY.captionHint}" ${busy() ? "disabled" : ""}><span>${captionMarkup(caption)}</span></button>`
            : `<button type="button" class="fy-step-caption is-empty" data-fy-step-caption aria-label="${POST_COPY.addCaptionLabel}" title="${POST_COPY.captionHint}" ${busy() ? "disabled" : ""}>${POST_ICONS.pencil}<span>${POST_COPY.addCaption}</span></button>`;
        root.querySelector("[data-fy-step-chips-host]").innerHTML = chipsMarkup(chips());
        root.querySelector("[data-fy-step-notices]").innerHTML = noticesMarkup();
        const line = root.querySelector("[data-fy-step-message]");
        line.hidden = !message;
        line.textContent = message || "";
        root.querySelector("[data-fy-step-ask]").hidden = !asking;
        const comments = commentsFrom();
        root.querySelector("[data-fy-step-comments-host]").innerHTML = comments
            ? `<button type="button" class="fy-step-comments" data-fy-step-comments aria-label="${POST_COPY.whoCanComment}, ${COMMENTS_FROM_TITLES[comments]}" ${busy() ? "disabled" : ""}>${POST_ICONS.comments}<span>Comments: ${COMMENTS_FROM_TITLES[comments]}</span>${POST_ICONS.chevronRight}</button>` : "";
        const pill = root.querySelector("[data-fy-step-audience]");
        const locked = current.kind === "watchOnly" || (current.identity && !audiences()?.length);
        pill.innerHTML = `${AUDIENCE_ICON[audience()] || ""}<span>${audienceTitle(audience())}</span>${locked ? "" : POST_ICONS.chevronDown}`;
        pill.disabled = locked || busy() || !current.identity;
        pill.setAttribute("aria-label", `${POST_COPY.whoCanSee}, ${audienceTitle(audience())}`);
        const post = root.querySelector("[data-fy-step-post]");
        post.disabled = busy() || !canPost();
        post.setAttribute("aria-label", current.identity ? postTitle(audience()) : POST_COPY.post);
        post.classList.toggle("is-busy", busy());
        post.innerHTML = busy() ? `<span class="fy-spinner" aria-hidden="true"></span>` : POST_COPY.post;
        renderDots();
    }

    function renderDots() {
        const dots = root?.querySelector("[data-fy-step-dots]");
        if (!dots) return;
        if (model.photos.length <= 1) { dots.innerHTML = ""; return; }
        const index = Math.max(0, model.photos.findIndex((photo) => photo.id === page));
        dots.innerHTML = model.photos.length > 10 ? `<span>${index + 1} / ${model.photos.length}</span>`
            : model.photos.map((photo) => `<i class="${photo.id === page ? "is-on" : ""}"></i>`).join("");
    }

    let page = model.photos[0]?.id;
    function drawPages() {
        for (const photo of model.photos) {
            const canvas = root?.querySelector(`[data-fy-step-page="${photo.id}"] canvas`);
            if (!canvas) continue;
            const box = canvas.getBoundingClientRect();
            const ratio = Math.min(2, window.devicePixelRatio || 1);
            canvas.width = Math.max(1, Math.round(box.width * ratio));
            canvas.height = Math.round(canvas.width * 16 / 9);
            drawPreview(canvas, photo, photo.edit, { texts: true });
        }
    }

    // ---- caption editor (ForYouCaptionEditor) -------------------------------------------------
    function openEditor() {
        if (busy()) return;
        editing = { text: model.caption, cut: null, tags: [], mentions: [], tagTimer: 0, mentionTimer: 0, typedTag: null, typedHandle: null };
        const overlay = root.querySelector("[data-fy-step-overlay]");
        overlay.innerHTML = `<div class="fy-cap" data-fy-cap>
            <div class="fy-cap-dim" data-fy-cap-done-dim></div>
            <div class="fy-cap-panel">
                <div class="fy-cap-field">
                    <div class="fy-cap-mirror" data-fy-cap-mirror aria-hidden="true"></div>
                    <textarea data-fy-cap-text rows="3" placeholder="${POST_COPY.writeCaption}" aria-label="${POST_COPY.addCaptionLabel}" enterkeyhint="done"></textarea>
                </div>
                <div class="fy-cap-notes" data-fy-cap-notes></div>
                <div class="fy-cap-suggestions" data-fy-cap-tags></div>
                <div class="fy-cap-mentions" data-fy-cap-mentions></div>
                <div data-fy-cap-chips></div>
                <div class="fy-cap-bar">
                    <button type="button" class="fy-cap-insert" data-fy-cap-insert="#" aria-label="${POST_COPY.addTag}">#</button>
                    ${identity() ? `<button type="button" class="fy-cap-insert" data-fy-cap-insert="@" aria-label="${POST_COPY.mentionSomeone}">@</button>` : ""}
                    <span class="fy-cap-count" data-fy-cap-count></span>
                    <button type="button" class="fy-cap-done" data-fy-cap-done>${POST_COPY.done}</button>
                </div>
            </div>
        </div>`;
        const field = overlay.querySelector("[data-fy-cap-text]");
        field.value = editing.text;
        field.addEventListener("beforeinput", onBeforeInput);
        field.addEventListener("input", () => editorChanged(field.value, field.selectionEnd));
        field.addEventListener("keyup", () => updateSuggestions(field.value, field.selectionEnd));
        field.addEventListener("click", () => updateSuggestions(field.value, field.selectionEnd));
        field.addEventListener("scroll", () => { overlay.querySelector("[data-fy-cap-mirror]").scrollTop = field.scrollTop; });
        root.querySelector("[data-fy-step-chrome]").setAttribute("aria-hidden", "true");
        root.querySelector("[data-fy-step-chrome]").inert = true;
        renderEditor();
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
    }

    function onBeforeInput(event) {
        if (!event.data && event.inputType !== "insertFromPaste") return;
        const field = event.target;
        const replacement = event.inputType === "insertFromPaste" ? (event.dataTransfer?.getData("text/plain") ?? event.data ?? "") : event.data;
        if (!replacement) return;
        const { kept, cut } = fitCaption(replacement, field.selectionStart, field.selectionEnd, field.value);
        if (!cut) return;
        event.preventDefault();
        field.setRangeText(kept, field.selectionStart, field.selectionEnd, "end");
        editing.cut = { characters: cut, text: field.value };
        editorChanged(field.value, field.selectionEnd);
    }

    function editorChanged(value, cursor) {
        if (!editing) return;
        const field = root.querySelector("[data-fy-cap-text]");
        const clamped = clampCaption(value);
        if (clamped !== value) {
            editing.cut = { characters: [...value].length - [...clamped].length, text: clamped };
            field.value = clamped;
            cursor = Math.min(cursor, clamped.length);
            field.setSelectionRange(cursor, cursor);
        }
        editing.text = clamped;
        // The words reach the post as typing rests (ForYouCaptionEditor.handBackDelay).
        clearTimeout(editing.handBack);
        editing.handBack = setTimeout(() => { if (editing) model.caption = editing.text; }, 400);
        updateSuggestions(clamped, cursor);
        renderEditor();
    }

    function updateSuggestions(text, cursor) {
        if (!editing) return;
        const tag = typedTag(text, cursor)?.word?.toLowerCase() || null;
        if (tag !== editing.typedTag) {
            editing.typedTag = tag;
            editing.tags = [];
            clearTimeout(editing.tagTimer);
            if (tag) {
                editing.tagTimer = setTimeout(async () => {
                    const found = await api.hashtags(tag).catch(() => []);
                    if (!editing || editing.typedTag !== tag) return;
                    editing.tags = found.filter((item) => item?.tag && !["fyp", "foryou", "foryoupage", "fy", "fypage", "viral", "xyzbca", "trending", "explore"].includes(String(item.tag).toLowerCase())).slice(0, 5);
                    renderEditor();
                }, 200);
            }
        }
        const handle = identity() ? typedHandle(text, cursor)?.word || null : null;
        if (handle !== editing.typedHandle) {
            editing.typedHandle = handle;
            editing.mentions = [];
            clearTimeout(editing.mentionTimer);
            if (handle) {
                editing.mentionTimer = setTimeout(async () => {
                    const found = await api.searchHandles(handle.toLowerCase(), 5).catch(() => []);
                    if (!editing || editing.typedHandle !== handle) return;
                    editing.mentions = found.slice(0, 5);
                    renderEditor();
                }, 250);
            }
        }
        renderEditor();
    }

    function renderEditor() {
        const overlay = root?.querySelector("[data-fy-cap]");
        if (!overlay || !editing) return;
        const text = editing.text;
        overlay.querySelector("[data-fy-cap-mirror]").innerHTML = `${captionMarkup(text)}\n`;
        const notes = [];
        const ignored = ignoredTagLine(text);
        if (ignored) notes.push(ignored);
        if (editing.cut && editing.cut.text === text) notes.push(captionCutLine(editing.cut.characters));
        overlay.querySelector("[data-fy-cap-notes]").innerHTML = notes.map((note) => `<p>${esc(note)}</p>`).join("");
        overlay.querySelector("[data-fy-cap-tags]").innerHTML = editing.tags.map((item) => `<button type="button" class="fy-cap-tag" data-fy-cap-tag="${esc(item.tag)}" aria-label="#${esc(item.tag)}, ${tagCountLine(item.posts_count || 0)}"><span class="fy-cap-tag-mark">#</span><span>${esc(item.tag)}</span><small>${tagCountLine(item.posts_count || 0)}</small></button>`).join("");
        overlay.querySelector("[data-fy-cap-mentions]").innerHTML = editing.mentions.length ? `<div class="fy-cap-mention-list">${editing.mentions.map((profile) => `<button type="button" class="fy-cap-mention" data-fy-cap-mention="${esc(profile.username)}" aria-label="Mention @${esc(profile.username)}"><span class="fy-cap-at">@</span><strong>${esc(profile.username)}</strong>${profile.bio ? `<small>${esc(profile.bio)}</small>` : ""}</button>`).join("")}</div>` : "";
        const field = overlay.querySelector("[data-fy-cap-text]");
        const typing = Boolean(typedTag(text, field.selectionEnd) || typedHandle(text, field.selectionEnd));
        overlay.querySelector("[data-fy-cap-chips]").innerHTML = typing ? "" : chipsMarkup(suggestedTags({ trending, recent, caption: text }));
        const count = captionCountLine(text);
        const counter = overlay.querySelector("[data-fy-cap-count]");
        counter.textContent = count || "";
        counter.classList.toggle("is-full", [...text].length >= 300);
    }

    function writeEditor({ text, cursor }) {
        const field = root.querySelector("[data-fy-cap-text]");
        field.value = text;
        field.focus();
        field.setSelectionRange(cursor, cursor);
        editorChanged(text, cursor);
    }

    function closeEditor() {
        if (!editing) return;
        clearTimeout(editing.handBack);
        clearTimeout(editing.tagTimer);
        clearTimeout(editing.mentionTimer);
        model.caption = editing.text;
        editing = null;
        root.querySelector("[data-fy-step-overlay]").innerHTML = "";
        const chrome = root.querySelector("[data-fy-step-chrome]");
        chrome.removeAttribute("aria-hidden");
        chrome.inert = false;
        render();
        root.querySelector("[data-fy-step-caption]")?.focus({ preventScroll: true });
    }

    // ---- who can comment (ForYouPostCommentsScreen) -------------------------------------------
    function openComments() {
        const current = identity();
        if (!current || busy()) return;
        commentsOpen = true;
        const value = commentsFrom();
        const overlay = root.querySelector("[data-fy-step-overlay]");
        overlay.innerHTML = `<div class="fy-step-sheet-screen" data-fy-step-comments-screen role="dialog" aria-modal="true" aria-labelledby="fy-step-comments-title">
            <div class="fy-step-sheet-bar"><span></span><strong id="fy-step-comments-title">${POST_COPY.whoCanComment}</strong><button type="button" data-fy-step-comments-done>${POST_COPY.done}</button></div>
            <div class="fy-step-sheet-body">
                <p class="fy-step-sheet-line">${esc(POST_COPY.whoCanCommentLine)}</p>
                <div class="fy-step-card" role="radiogroup" aria-label="${POST_COPY.whoCanComment}">
                    ${COMMENTS_FROM.map((choice) => `<button type="button" role="radio" aria-checked="${choice === value}" class="fy-step-choice${choice === value ? " is-on" : ""}" data-fy-step-comments-choice="${choice}">
                        <span class="fy-step-choice-words"><strong>${COMMENTS_FROM_TITLES[choice]}</strong><small>${esc(COMMENTS_FROM_DETAILS[choice])}</small></span>
                        <span class="fy-step-choice-mark">${choice === value ? POST_ICONS.checkOn : POST_ICONS.radioOff}</span>
                    </button>`).join("")}
                </div>
            </div>
        </div>`;
        root.querySelector("[data-fy-step-chrome]").inert = true;
        overlay.querySelector("[data-fy-step-comments-done]").focus({ preventScroll: true });
    }

    function closeComments() {
        commentsOpen = false;
        root.querySelector("[data-fy-step-overlay]").innerHTML = "";
        root.querySelector("[data-fy-step-chrome]").inert = false;
        render();
        root.querySelector("[data-fy-step-comments]")?.focus({ preventScroll: true });
    }

    // ---- who can see this (ForYouPostOptions in its sheet) -------------------------------------
    async function openAudience() {
        const current = identity();
        if (!current || busy()) return;
        await loadFollowers(current.id);
        let goPublicFailed = false;
        let goingPublic = false;
        await openPostSheet({
            className: "fy-step-audience-sheet",
            label: POST_COPY.whoCanSee,
            html: `<div class="fy-sheet-body fy-step-options" data-fy-options></div>`,
            onReady: ({ dialog, done }) => {
                const host = dialog.querySelector("[data-fy-options]");
                const draw = () => {
                    const profile = identity();
                    if (!profile) return done(null);
                    const list = audiences() || [];
                    const count = followers.get(profile.id) ?? null;
                    const picked = audience();
                    const noFollowers = noFollowersLine(picked, { audiences: list, followers: count, handle: profile.username });
                    host.innerHTML = `<span class="ui-sheet-grabber" aria-hidden="true"></span>
                        <h2 class="fy-step-options-title">${POST_COPY.whoCanSee}</h2>
                        <div role="radiogroup" aria-label="${POST_COPY.whoCanSee}" class="fy-step-options-list">
                        ${list.map((choice) => `<button type="button" role="radio" aria-checked="${choice === picked}" class="fy-step-option${choice === picked ? " is-on" : ""}" data-fy-option="${choice}" ${goingPublic ? "disabled" : ""}>
                            <span class="fy-step-option-mark">${choice === picked ? POST_ICONS.radioOn : POST_ICONS.radioOff}</span>
                            <span class="fy-step-option-words"><strong>${audienceTitle(choice)}</strong><small>${esc(profileReach(choice, { handle: profile.username, followers: count }))}</small></span>
                            ${goingPublic && choice === "everyone" ? `<span class="fy-spinner" aria-hidden="true"></span>` : ""}
                            <span class="fy-step-option-icon">${AUDIENCE_ICON[choice] || ""}</span>
                        </button>`).join("")}
                        </div>
                        ${goPublicFailed ? `<p class="fy-step-options-error">${POST_COPY.goPublicFailed}</p>` : ""}
                        ${noFollowers ? `<div class="fy-step-notice is-note is-light"><p>${esc(noFollowers)}</p>${list.includes("everyone") ? `<button type="button" data-fy-option="everyone">${POST_COPY.chooseEveryone}</button>` : ""}</div>` : ""}
                        ${showsParentLockLine(list, setting) ? `<p class="fy-step-options-lock">${POST_ICONS.only_me}<span>${POST_COPY.audienceLocked}</span></p>` : ""}`;
                };
                const choose = (choice) => {
                    model.audience = choice;
                    render();
                    draw();
                    // Picked: the sheet closes on its own.
                    setTimeout(() => done(choice), 250);
                };
                host.addEventListener("click", async (event) => {
                    const choice = event.target.closest("[data-fy-option]")?.dataset.fyOption;
                    const profile = identity();
                    if (!choice || !profile || goingPublic || choice === audience()) return;
                    if (choice === "everyone" && profile.isPrivate && !profile.privateLocked) {
                        const name = `@${profile.username}`;
                        if (!(await confirmSheet({ title: `Make ${name} public?`, message: goPublicMessage(name, Boolean(video)), confirmLabel: POST_COPY.makePublic, cancelLabel: POST_COPY.cancel }))) return;
                        goPublicFailed = false;
                        goingPublic = true;
                        draw();
                        try {
                            const updated = readIdentity(await api.makePublic(profile.id)) || { ...profile, isPrivate: false, allowed: ["everyone", ...profile.allowed.filter((item) => item !== "everyone")] };
                            identities = identities.map((item) => (item.id === profile.id ? { ...updated, defaultAudience: item.defaultAudience } : item));
                            markEveryoneConfirmed(profile.id);
                            goingPublic = false;
                            return choose("everyone");
                        } catch (_) {
                            goingPublic = false;
                            goPublicFailed = true;
                            return draw();
                        }
                    }
                    if (choice === "everyone" && !readList(EVERYONE_KEY(userId)).includes(profile.id)) {
                        if (!(await confirmSheet({ title: POST_COPY.everyoneTitle, message: video ? `${POST_COPY.everyoneMessage} ${RESHARE_LINE}` : POST_COPY.everyoneMessage, confirmLabel: POST_COPY.everyoneConfirm, cancelLabel: POST_COPY.cancel }))) return;
                        markEveryoneConfirmed(profile.id);
                    }
                    choose(choice);
                });
                draw();
            },
        });
        root?.querySelector("[data-fy-step-audience]")?.focus({ preventScroll: true });
    }

    function markEveryoneConfirmed(id) {
        const list = readList(EVERYONE_KEY(userId));
        if (!list.includes(id)) writeList(EVERYONE_KEY(userId), [...list, id]);
    }

    // ---- posting as (PostingIdentityPicker) ----------------------------------------------------
    async function openPicker() {
        if (busy() || !identities) return;
        for (const item of identities) void loadAvatar(item.id);
        const chosen = model.identityId ?? selection?.identity_id ?? null;
        const picked = await openPostSheet({
            className: "fy-step-picker",
            label: POST_COPY.postingAs,
            html: `<div class="fy-sheet-body fy-step-picker-body">
                <div class="fy-step-sheet-bar is-sheet"><button type="button" data-fy-pick="">${POST_COPY.cancel}</button><span></span><span></span></div>
                <h2>${POST_COPY.postingAs}</h2>
                <p>${esc(POST_COPY.pickerLine)}</p>
                <div class="fy-step-picker-list">${identities.map((item) => `<button type="button" class="fy-step-picker-row${item.id === chosen ? " is-on" : ""}" data-fy-pick="${item.id}" aria-pressed="${item.id === chosen}">
                    ${avatar(item.id, 48)}
                    <span><strong>@${esc(item.username)}</strong><small>${esc(item.bio || POST_COPY.forYouProfile)}</small></span>
                    <span class="fy-step-choice-mark">${item.id === chosen ? POST_ICONS.checkOn : POST_ICONS.radioOff}</span>
                </button>`).join("")}</div>
            </div>`,
            onReady: ({ dialog, done }) => {
                dialog.addEventListener("click", (event) => {
                    const pick = event.target.closest("[data-fy-pick]");
                    if (pick) done(pick.dataset.fyPick || null);
                });
            },
        });
        if (!picked || picked === chosen) return;
        // This post only: the account's For You profile stays as it is.
        model.identityId = picked;
        const current = identity();
        if (current) model.audience = keepAudience(current, model.audience);
        message = null;
        render();
    }

    // ---- Save draft (TikTok's Drafts beside Post: saved, the composer closes) ----------------------
    async function saveAsDraft() {
        if (busy()) return;
        validating = true;
        render();
        try {
            const { saveDraft } = await import("./post-drafts.js");
            await saveDraft(userId, model);
        } catch (error) {
            validating = false;
            message = error.userMessage || POST_COPY.couldntPost;
            return render();
        }
        flow.close();
    }

    // ---- Post -----------------------------------------------------------------------------------
    function tapPost() {
        if (busy()) return;
        if (asksForCaption(model.caption, askedForCaption)) {
            askedForCaption = true;
            asking = true;
            window.ValidPreferences?.haptic?.("light");
            render();
            root.querySelector("[data-fy-step-ask-add]")?.focus({ preventScroll: true });
            return;
        }
        asking = false;
        void post();
    }

    async function post() {
        if (busy()) return;
        const chosen = model.identityId;
        if (!canPost()) { message = POST_COPY.chooseBeforePosting; return render(); }
        validating = true;
        message = null;
        render();
        try {
            // Read again: the profile chosen must still be there.
            identities = (await api.identities()).map(readIdentity).filter(Boolean);
        } catch (_) { identities = null; }
        const current = identities?.find((item) => item.id === chosen);
        if (!current || flow.getAPI()?.user?.id !== userId) {
            validating = false;
            message = POST_COPY.notConfirmed;
            if (!identities) failed = true;
            return render();
        }
        validating = false;
        posting = true;
        render();
        try {
            // The random sound may still be on its way: Post waits a few seconds rather than go out silent.
            if (!video && !model.sound && !model.keepsSilent) model.sound = await flow.sounds?.settledAuto() || null;
            const media = [];
            if (video) {
                // The cover picked, else the first poster drawn.
                const poster = video.coverSeconds === null ? video.poster : await frameAt(video.video, video.coverSeconds).catch(() => video.poster);
                const ingest = model.videoPath === "ingest";
                // The ingest takes the original (WebM, MP4, QuickTime) and makes its own poster; ours is for the waiting tile.
                media.push(ingest
                    ? { blob: video.file, contentType: video.file.type || "video/mp4", requestId: crypto.randomUUID(), durationMs: video.durationMs, poster, path: "ingest" }
                    : { blob: video.file, contentType: "video/mp4", requestId: crypto.randomUUID(), durationMs: video.durationMs, poster, path: "direct" });
            }
            for (const photo of model.photos) {
                const blob = await renderPosted(photo, flow.config());
                media.push({ blob, contentType: "image/jpeg", requestId: crypto.randomUUID() });
            }
            const picked = keepAudience(current, model.audience);
            // The words burned into the pixels go too, each with its place and time, for moderation to read
            // (PostTextOverlayPayload.swift; app/api/posts_models.py PostTextOverlay).
            const body = {
                caption: model.caption, audience: picked,
                text_overlays: video ? (model.project ? projectTexts(model.project) : []) : carouselTextPayloads(model.photos),
                ...soundFields(sound(), video ? null : model.keepsSilent ? "removed" : flow.sounds?.skipped),
            };
            const comments = model.commentsByProfile[current.id];
            if (comments) body.comments_from = comments;
            // A video reply (ForYouReplyRecorderTarget): to a comment, or to a post.
            if (video && model.reply?.target === "comment" && model.reply.comment_id) body.reply_to_comment_id = model.reply.comment_id;
            if (video && model.reply?.target === "post" && model.reply.post_id) body.reply_to_post_id = model.reply.post_id;
            if (model.challengeId) body.challenge_id = model.challengeId;
            await flow.post({ draftId: model.draftId, identityId: current.id, kind: video ? "video" : "carousel", media, body, pickedAudience: picked, setting });
            // Felt as Post hands it over; its upload is silent (ForYouRecorderPostScreen, ForYouCarouselPostScreen).
            window.ValidPreferences?.haptic?.("success");
            recordRecentTags(userId, model.caption);
        } catch (error) {
            posting = false;
            // The queue's own line, else ForYouCarouselRender's refusal; a video's own file couldn't be read.
            message = error?.userMessage || (video ? "This video couldn't be opened. Try again." : "A photo couldn't be opened.");
            render();
        }
    }

    // ---- events ---------------------------------------------------------------------------------
    async function onClick(event) {
        const target = event.target;
        if (target.closest("[data-fy-cap-done], [data-fy-cap-done-dim]")) return closeEditor();
        const insert = target.closest("[data-fy-cap-insert]")?.dataset.fyCapInsert;
        if (insert && editing) { const field = root.querySelector("[data-fy-cap-text]"); return writeEditor(beginToken(insert, field.value, field.selectionEnd)); }
        const tag = target.closest("[data-fy-cap-tag]")?.dataset.fyCapTag;
        if (tag && editing) { const field = root.querySelector("[data-fy-cap-text]"); editing.tags = []; return writeEditor(insertTag(tag, field.value, field.selectionEnd)); }
        const mention = target.closest("[data-fy-cap-mention]")?.dataset.fyCapMention;
        if (mention && editing) { const field = root.querySelector("[data-fy-cap-text]"); editing.mentions = []; return writeEditor(insertMention(mention, field.value, field.selectionEnd)); }
        const chip = target.closest("[data-fy-step-chip]")?.dataset.fyStepChip;
        if (chip) {
            if (editing) { const field = root.querySelector("[data-fy-cap-text]"); return writeEditor(insertTag(chip, field.value, field.value.length)); }
            model.caption = insertTag(chip, model.caption, model.caption.length).text;
            return render();
        }
        if (target.closest("[data-fy-step-comments-done]")) return closeComments();
        if (target.closest("[data-fy-cover-done]")) return closeCover();
        const choice = target.closest("[data-fy-step-comments-choice]")?.dataset.fyStepCommentsChoice;
        if (choice) {
            const current = identity();
            if (current) model.commentsByProfile[current.id] = choice;
            return openComments();
        }
        if (editing || commentsOpen || root.classList.contains("is-covering")) return;
        if (target.closest("[data-fy-step-back]")) return busy() ? null : back();
        if (target.closest("[data-fy-step-caption]")) return openEditor();
        if (target.closest("[data-fy-step-save]")) return void saveAsDraft();
        if (target.closest("[data-fy-step-cover]")) return void openCover();
        if (target.closest("[data-fy-step-identity]")) return void openPicker();
        if (target.closest("[data-fy-step-audience]")) return void openAudience();
        if (target.closest("[data-fy-step-comments]")) return openComments();
        if (target.closest("[data-fy-step-post]")) return tapPost();
        if (target.closest("[data-fy-step-ask-add]")) { asking = false; render(); return openEditor(); }
        if (target.closest("[data-fy-step-ask-post]")) { asking = false; render(); return void post(); }
        const notice = target.closest("[data-fy-step-notice]")?.dataset.fyStepNotice;
        if (notice === "retry") return void load();
        if (notice === "setup") {
            const gate = await flow.gate();
            if (gate?.requireForYouProfile && await gate.requireForYouProfile("post")) {
                model.identityId = undefined;
                return void load();
            }
        }
    }

    function onKey(event) {
        if (event.key !== "Escape") return;
        if (editing) { event.preventDefault(); closeEditor(); }
        else if (commentsOpen) { event.preventDefault(); closeComments(); }
        else if (root.classList.contains("is-covering")) { event.preventDefault(); closeCover(); }
    }

    const onResize = () => drawPages();

    // ---- the video, playing as it will post, and its cover (ForYouPostStepVideo, ForYouVideoCoverPicker) ----
    function mountVideo() {
        const host = root?.querySelector("[data-fy-step-video-host]");
        if (!host || !video) return;
        const element = video.video;
        // Keep the recorder’s full framing through review. Library clips follow ForYouLayout.fills.
        element.className = `fy-step-video${!model.recorded && video.height / Math.max(1, video.width) >= 1.6 ? " is-fill" : ""}`;
        element.loop = true;
        element.setAttribute("aria-label", "Video");
        host.replaceChildren(element);
        element.muted = false;
        // As on the iPhone the post step plays with sound; a browser that refuses plays it muted.
        element.play().catch(() => { element.muted = true; return element.play().catch(() => null); });
    }

    async function openCover() {
        if (!video || busy()) return;
        const element = video.video;
        element.pause();
        const duration = element.duration || 0;
        const overlay = root.querySelector("[data-fy-step-overlay]");
        overlay.innerHTML = `<div class="fy-cover" data-fy-cover role="dialog" aria-modal="true" aria-labelledby="fy-cover-title">
            <div class="fy-cover-bar"><span></span><strong id="fy-cover-title">${POST_COPY.cover}</strong><button type="button" data-fy-cover-done>${POST_COPY.done}</button></div>
            <p class="fy-cover-line">${esc(COVER_LINE)}</p>
            <div class="fy-cover-strip" data-fy-cover-strip role="slider" tabindex="0" aria-label="Cover frame" aria-valuemin="0" aria-valuemax="${Math.round(duration * 10) / 10}" aria-valuenow="0">
                <div class="fy-cover-frames" data-fy-cover-frames></div>
                <div class="fy-cover-box" data-fy-cover-box></div>
            </div>
        </div>`;
        root.querySelector("[data-fy-step-chrome]").inert = true;
        root.classList.add("is-covering");
        const strip = overlay.querySelector("[data-fy-cover-strip]");
        const box = overlay.querySelector("[data-fy-cover-box]");
        const at = video.coverSeconds ?? Math.min(1, duration / 2);
        const place = (seconds) => {
            const ratio = duration ? Math.min(1, Math.max(0, seconds / duration)) : 0;
            const width = strip.clientWidth - box.offsetWidth;
            box.style.transform = `translateX(${Math.round(ratio * width)}px)`;
            strip.setAttribute("aria-valuenow", String(Math.round(seconds * 10) / 10));
        };
        const seek = (seconds) => {
            video.coverSeconds = Math.min(Math.max(0, seconds), Math.max(0, duration - 0.05));
            element.currentTime = video.coverSeconds;
            place(video.coverSeconds);
        };
        seek(at);
        const fromPointer = (event) => {
            const rect = strip.getBoundingClientRect();
            const usable = rect.width - box.offsetWidth;
            seek(((event.clientX - rect.left - box.offsetWidth / 2) / Math.max(1, usable)) * duration);
        };
        strip.addEventListener("pointerdown", (event) => { strip.setPointerCapture(event.pointerId); fromPointer(event); });
        strip.addEventListener("pointermove", (event) => { if (strip.hasPointerCapture(event.pointerId)) fromPointer(event); });
        strip.addEventListener("keydown", (event) => {
            const step = duration / 20;
            if (event.key === "ArrowLeft") { event.preventDefault(); seek(video.coverSeconds - step); }
            if (event.key === "ArrowRight") { event.preventDefault(); seek(video.coverSeconds + step); }
        });
        overlay.querySelector("[data-fy-cover-done]").focus({ preventScroll: true });
        // The frames along the strip, from a second element so the preview stays on the cover.
        const frames = overlay.querySelector("[data-fy-cover-frames]");
        const scout = document.createElement("video");
        scout.muted = true;
        scout.preload = "auto";
        scout.src = video.url;
        try {
            await new Promise((resolve, reject) => { scout.addEventListener("loadeddata", resolve, { once: true }); scout.addEventListener("error", reject, { once: true }); });
            for (let index = 0; index < COVER_FRAMES && root?.querySelector("[data-fy-cover]"); index += 1) {
                const blob = await frameAt(scout, ((index + 0.5) / COVER_FRAMES) * duration);
                const image = new Image();
                image.alt = "";
                image.src = URL.createObjectURL(blob);
                frames.append(image);
            }
        } catch (_) { /* the strip stays plain; the box still picks */ }
        scout.removeAttribute("src");
        scout.load();
    }

    function closeCover() {
        const overlay = root?.querySelector("[data-fy-step-overlay]");
        for (const image of overlay?.querySelectorAll("img") || []) URL.revokeObjectURL(image.src);
        if (overlay) overlay.innerHTML = "";
        root.querySelector("[data-fy-step-chrome]").inert = false;
        root.classList.remove("is-covering");
        video.video.play().catch(() => null);
        root.querySelector("[data-fy-step-cover]")?.focus({ preventScroll: true });
    }

    return {
        async enter(screen) {
            screen.innerHTML = markup();
            root = screen.querySelector("[data-fy-step]");
            root.addEventListener("click", (event) => { void onClick(event); });
            root.addEventListener("keydown", onKey);
            const pager = root.querySelector("[data-fy-step-media]");
            const observer = new IntersectionObserver((entries) => {
                for (const entry of entries) if (entry.isIntersecting && entry.intersectionRatio > 0.6) { page = entry.target.dataset.fyStepPage; renderDots(); }
            }, { root: pager, threshold: [0.6] });
            for (const element of pager.children) observer.observe(element);
            window.addEventListener("resize", onResize);
            render();
            requestAnimationFrame(drawPages);
            void readyFonts().then(drawPages);
            mountVideo();
            if (loop && model.sound?.playURL) void loop.play(model.sound);
            root.querySelector("[data-fy-step-back]").focus({ preventScroll: true });
            void load();
            void api.contentAudience().then((value) => { setting = value; });
            void api.discover().then((found) => {
                trending = (found?.trending_tags || []).filter((item) => item?.tag).map((item) => ({ tag: String(item.tag).toLowerCase(), isEverywhere: item.scope === "everywhere" }));
                if (!editing) render(); else renderEditor();
            }).catch(() => null);
        },
        leave() {
            window.removeEventListener("resize", onResize);
            video?.video.pause();
            loop?.close();
            if (editing) closeEditor();
            root = null;
        },
    };
}
