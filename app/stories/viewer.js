// The full-screen Story viewer, loaded on demand the first time someone opens
// a Story so it stays out of the startup shell. iOS reference:
// Views/Feed/StoryViews.swift (StoryViewerView, StoryMediaPage,
// StoryViewersSheet) and StoryInteractionViews.swift (StorySharePeopleView).
import { uiIcon } from "../ui-icons.js";
import { mediaImageMarkup } from "../media-url.js";
import { setRuntimeStyles } from "../runtime-style.js";
import { alertSheet } from "../ui-dialogs.js";
import { SAFETY_FLOWS_UNAVAILABLE, confirmBlock } from "../safety/person-safety.js";
import { userMessage } from "../user-message.js";
import { captionMentionMarkup, inferredMentions, spokenCaption } from "../camera/caption-mentions.js";
import { createStoryViewReceipts } from "./view-receipts.js";
import { storyFeedAuthors } from "./index.js";
import { storyOptionsSheet } from "./options-sheet.js";
import { fetchSavedYou, sharePersonSearchText, sharePersonSubtitle, storyShareCandidates } from "./share-people.js";

export const PHOTO_DURATION_MS = 5_000;
// StoryTouchArbiter and StoryAuthorSwipePolicy.
const TAP_SLOP = 10;
const DISMISS_START_DISTANCE = 6;
const HELD_SWIPE_DISTANCE = 20;
const DISMISS_FRACTION = 0.12;
const DISMISS_VELOCITY = 600;
const AUTHOR_COMMIT_DISTANCE = 64;
const AUTHOR_PROJECTED_DISTANCE = 120;
const AUTHOR_RUBBER_BAND = 0.18;
const PROJECTION_MS = 200;
const HOLD_DELAY_MS = 250;
const PROCESSING_POLL_MS = [3_000, 6_000, 12_000, 24_000, 30_000];
const MAX_STORY_VIEWERS = 500;
const SHARE_LIMIT = 10;
const SHARE_PAGE = 50;
// StoryViewerView.clearInteractionNoticeLater, StoryViewerModel.heldAdvanceLimit.
const NOTICE_MS = 2_400;
const HELD_ADVANCE_MS = 2_500;
const MAX_PRELOADED = 4;
// iOS StoryViewerModel.perform(.report): "Report this Story" sends this reason at once.
const STORY_REPORT_REASON = "inappropriate_content";

// Symbols the shared icon set does not carry, drawn on the same 24-point grid.
const icons = {
    eye: '<path d="M1.5 12S5.5 4.5 12 4.5 22.5 12 22.5 12 18.5 19.5 12 19.5 1.5 12 1.5 12Z"/><circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none"/>',
    "speaker-off": '<path d="M3 9h4l5-5v16l-5-5H3zM16 9l6 6M22 9l-6 6"/>',
    "eye-off": '<path d="M9.9 5.1A9.7 9.7 0 0 1 12 4.5C18.5 4.5 22.5 12 22.5 12a17 17 0 0 1-3.4 4.2M6.3 6.5C3.2 8.5 1.5 12 1.5 12S5.5 19.5 12 19.5a10 10 0 0 0 4.6-1.2"/><path d="M9.7 9.9a3.2 3.2 0 0 0 4.5 4.5M3 3l18 18"/>',
    "wifi-alert": '<path d="M2 9a15 15 0 0 1 20 0M5.5 12.7a10 10 0 0 1 3.5-2.2M15 10.5a10 10 0 0 1 3.5 2.2M12 9.5v5.5M12 19v.5"/>',
    screenshot: '<path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><circle cx="12" cy="12" r="3.5"/>',
    recording: '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none"/>',
    alert: '<circle cx="12" cy="12" r="9.5"/><path d="M12 7v6M12 16.5v.5"/>',
};
function icon(name) {
    if (!icons[name]) return uiIcon(name);
    return `<svg class="ui-icon" data-ui-icon="${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${icons[name]}</svg>`;
}

function haptic(kind) {
    try { return window.ValidPreferences?.haptic(kind) ?? false; } catch (_) { return false; }
}

function firstUnviewedIndex(author) {
    return Math.max(0, (author?.items || []).findIndex((item) => !item.viewer_has_viewed));
}

// Every caption to draw. Stories published before the list existed carry only
// the scalar fields (StoryItem.allTextOverlays).
export function storyTextOverlays(item = {}) {
    const list = Array.isArray(item.text_overlays) ? item.text_overlays.filter((overlay) => overlay?.text) : [];
    if (list.length) return list;
    if (!item.text_overlay) return [];
    return [{ text: item.text_overlay, x: item.text_overlay_x ?? 0.5, y: item.text_overlay_y ?? 0.44 }];
}

function relativeAge(value) {
    const hours = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 3_600_000));
    return Number.isFinite(hours) && hours > 0 ? `${hours}h` : "now";
}

function viewAge(value) {
    const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
    if (!Number.isFinite(seconds)) return "";
    const format = new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "short" });
    const abs = Math.abs(seconds);
    if (abs < 60) return format.format(seconds, "second");
    if (abs < 3_600) return format.format(Math.round(seconds / 60), "minute");
    if (abs < 86_400) return format.format(Math.round(seconds / 3_600), "hour");
    return format.format(Math.round(seconds / 86_400), "day");
}

// PersonSafetyAction's rows: only Block is red.
const PERSON_ROWS = [
    { value: "report", label: "Report", icon: "flag" },
    { value: "block", label: "Block", icon: "block", destructive: true },
];

/** The items a viewer of this one plays: a recording's segments, or itself (StoryItem.playedItems). */
export function playedItems(item) {
    return Array.isArray(item?.recording_segments) && item.recording_segments.length > 1 ? item.recording_segments : [item];
}

/** "Six7SendButton" summary: "A, B, C" or "A, B +3" over the pill. */
function sendSummary(names) {
    return names.length <= 3 ? names.join(", ") : `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
}

export function createStoryViewer({
    root, api, getUser, getConfig = () => null, escapeHTML, showToast,
    safeURL, displayName, onViewed, onChanged, onClosed, openProfile = null, offerAdds = null,
}) {
    const chatsEnabled = () => {
        const config = getConfig?.();
        return !config || (config.enable_chats === true && config.enable_web_chats === true);
    };

    root.insertAdjacentHTML("beforeend", `
        <dialog class="story-viewer" aria-label="Story viewer">
            <div class="story-stage">
                <div class="story-media">
                    <img class="story-backdrop" alt="" decoding="async" aria-hidden="true" hidden>
                    <div class="story-window">
                    <img class="story-photo" alt="" decoding="async" hidden>
                    <video class="story-video" playsinline webkit-playsinline preload="auto" disablepictureinpicture hidden></video>
                    <div class="story-overlays" aria-live="off"></div>
                    </div>
                    <div class="story-media-state" role="status" hidden><span class="story-spinner" aria-hidden="true"></span><strong></strong><small></small></div>
                </div>
                <div class="story-zones">
                    <button class="story-previous" type="button" data-previous-story aria-label="Previous Story"><span>${uiIcon("back")}</span></button>
                    <button class="story-next" type="button" data-next-story aria-label="Next Story"><span>${uiIcon("next")}</span></button>
                </div>
                <div class="story-top">
                    <div class="story-progress" aria-hidden="true"></div>
                    <header>
                        <button type="button" class="story-author-link" data-story-author-profile><span class="story-header-avatar" aria-hidden="true"></span><strong></strong></button>
                        <span class="story-author"><small></small></span>
                        <span class="add-slot on-media" hidden></span>
                        <button type="button" class="story-icon-button" data-story-options aria-label="Story options" aria-haspopup="dialog">${uiIcon("more")}</button>
                        <button type="button" class="story-icon-button" data-close-story aria-label="Close Story" autofocus>${uiIcon("close")}</button>
                    </header>
                    <button class="story-sound" type="button" data-story-unmute hidden>${icon("speaker-off")}<span>Tap to unmute</span></button>
                </div>
                <div class="story-person-actions">
                    <button type="button" data-story-previous-person>Previous person</button>
                    <button type="button" data-story-next-person>Next person</button>
                </div>
                <div class="story-bottom">
                    <div class="story-tags" hidden></div>
                    <small class="story-capture-note" hidden>Screenshots aren’t detected on the web</small>
                    <p class="story-notice" role="status" hidden>${uiIcon("check")}<span></span></p>
                    <div class="story-owner-bar" hidden>
                        <button type="button" class="story-views" data-story-viewers aria-describedby="story-views-hint">${icon("eye")}<span></span></button>
                        <span id="story-views-hint" hidden>Shows who viewed this Story</span>
                        <button type="button" class="story-round-button" data-share-story aria-label="Send Story">${uiIcon("paperplane")}</button>
                    </div>
                    <form class="story-reply" hidden>
                        <button type="button" class="story-round-button" data-share-story aria-label="Send Story">${uiIcon("paperplane")}</button>
                        <span class="story-reply-field">
                            <input type="text" maxlength="2000" enterkeyhint="send" autocomplete="off" aria-label="Reply to Story">
                            <button type="submit" aria-label="Send reply" disabled>${uiIcon("send")}</button>
                        </span>
                    </form>
                </div>
            </div>
        </dialog>
        <dialog class="story-viewers-sheet story-sheet" aria-label="Story viewers">
            <span class="story-sheet-grabber" aria-hidden="true"></span>
            <header><span></span><strong id="story-viewers-title">Viewers</strong><button type="button" data-close-story-viewers>Done</button></header>
            <div class="story-viewers-list"></div>
        </dialog>
        <dialog class="story-share-sheet story-sheet" aria-label="Share Story">
            <form>
                <header><button type="button" data-close-story-share>Close</button><strong>Send Story</strong><span></span></header>
                <div class="story-share-preview"><span class="story-share-thumb"></span><span><strong>Share this Story</strong><small></small></span></div>
                <input class="story-share-search" type="search" placeholder="Search classmates" aria-label="Search classmates" autocomplete="off" autocapitalize="off" spellcheck="false">
                <p class="story-share-status" role="status"></p>
                <div class="story-share-people"></div>
                <div class="story-share-bar">
                    <div class="story-share-summary" aria-live="polite" hidden><strong></strong><small></small></div>
                    <button class="primary-button story-share-send" type="submit" disabled>${uiIcon("paperplane")}<span>Choose people</span></button>
                </div>
            </form>
        </dialog>`);

    const $ = (selector) => root.querySelector(selector);
    const dialog = $(".story-viewer");
    const stage = $(".story-stage");
    const photo = $(".story-photo");
    const video = $(".story-video");
    const mediaStage = $(".story-media");
    const backdrop = $(".story-backdrop");
    const viewersSheet = $(".story-viewers-sheet");
    const shareSheet = $(".story-share-sheet");
    const replyInput = $(".story-reply input");

    let authors = [];
    let authorIndex = 0;
    let itemIndex = 0;
    let generation = 0;
    let soundOn = true;
    let frame = null;
    let lastFrameAt = null;
    let paintedProgress = -1;
    let pollTimer = null;
    let spinnerTimer = null;
    let sendingReply = false;
    let viewerCursor = null;
    let viewerRows = [];
    let viewersItem = null;
    let viewersObserver = null;
    let viewersLoading = false;
    let sharePeople = [];
    let shareLimit = SHARE_PAGE;
    let shareRead = null;
    let shareItem = null;
    let shareAuthor = null;
    let sharing = false;
    let shareLoading = false;
    let awaitsMore = false;
    let heldAdvance = null;
    const shareSelected = new Set();
    const shareSent = new Set();
    const shareFailed = new Set();
    const storyDeliveryIntents = new Map();
    let receipts;
    const pauseReasons = new Set();
    const preloaded = new Map();
    let mediaListeners = new AbortController();
    // What the current page is showing: "loading" | "photo" | "video" | "processing" | "unavailable".
    let media = { mode: "loading", ready: false, timed: false, elapsed: 0, renewed: false, polls: 0 };

    const currentAuthor = () => authors[authorIndex] || null;
    const currentItem = () => currentAuthor()?.items?.[itemIndex] || null;

    // Pausing ------------------------------------------------------------------
    function isPaused() { return pauseReasons.size > 0; }
    function setPaused(reason, paused) {
        const before = isPaused();
        if (paused) pauseReasons.add(reason);
        else pauseReasons.delete(reason);
        dialog.classList.toggle("paused", pauseReasons.has("hold"));
        if (before !== isPaused()) syncPlayback();
    }
    function syncPlayback() {
        if (media.mode !== "video") return;
        if (isPaused() || !dialog.open) video.pause();
        else void playVideo();
    }

    async function playVideo() {
        const expected = generation;
        video.muted = !soundOn;
        try {
            await video.play();
        } catch (error) {
            if (expected !== generation || error?.name === "AbortError") return;
            if (error?.name === "NotAllowedError" && !video.muted) {
                // Sound was not allowed without a fresh gesture. Keep the Story
                // moving silently and offer a tap to turn the sound on.
                video.muted = true;
                showSoundPill("Tap to unmute", "Unmute Story");
                try { await video.play(); } catch (retryError) {
                    // Even silent autoplay was refused (for example Low Power
                    // Mode). One tap on the pill starts it with sound.
                    if (expected === generation && retryError?.name === "NotAllowedError") showSoundPill("Tap to play", "Play Story");
                }
            } else if (error?.name === "NotAllowedError" && expected === generation) {
                showSoundPill("Tap to play", "Play Story");
            }
        }
        if (expected !== generation || isPaused()) video.pause();
    }

    function showSoundPill(label, accessibleLabel) {
        const pill = $("[data-story-unmute]");
        pill.querySelector("span").textContent = label;
        pill.setAttribute("aria-label", accessibleLabel);
        pill.hidden = false;
    }

    // The progress clock --------------------------------------------------------
    function startClock() {
        if (frame !== null) return;
        lastFrameAt = null;
        frame = requestAnimationFrame(tick);
    }
    function stopClock() {
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
        lastFrameAt = null;
    }
    function tick(now) {
        frame = requestAnimationFrame(tick);
        // Never count time spent in a background tab or a blocked frame.
        const delta = lastFrameAt === null ? 0 : Math.min(250, Math.max(0, now - lastFrameAt));
        lastFrameAt = now;
        if (media.timed && media.ready && !isPaused()) media.elapsed += delta;
        let progress = 0;
        if (media.mode === "video") {
            const segments = playedItems(currentItem());
            const segment = media.segment || 0;
            const clipDuration = Number.isFinite(video.duration) && video.duration > 0
                ? video.duration
                : Number(segments[segment]?.video_duration_ms || 0) / 1000;
            if (segments.length > 1) {
                // A recording plays as one Story: its segments' lengths add up.
                const lengths = segments.map((clip, index) => (index === segment ? clipDuration : Number(clip.video_duration_ms || 0) / 1000));
                const total = lengths.reduce((sum, length) => sum + length, 0);
                const before = lengths.slice(0, segment).reduce((sum, length) => sum + length, 0);
                progress = total > 0 ? (before + Math.min(video.currentTime, clipDuration || video.currentTime)) / total : 0;
            } else {
                progress = clipDuration > 0 ? video.currentTime / clipDuration : 0;
            }
        } else if (media.timed) {
            progress = media.elapsed / PHOTO_DURATION_MS;
        }
        paintProgress(Math.min(1, Math.max(0, progress)));
        if (media.timed && media.elapsed >= PHOTO_DURATION_MS) advance();
    }
    function paintProgress(value) {
        const rounded = Math.round(value * 1000) / 1000;
        if (rounded === paintedProgress) return;
        paintedProgress = rounded;
        const bar = $(".story-progress i.current b");
        if (bar) setRuntimeStyles(bar, { transform: `scaleX(${rounded})` });
        $(".story-progress").dataset.progress = String(rounded);
    }

    // Rendering -----------------------------------------------------------------
    function renderChrome(author, item) {
        // StoryAuthor.displayName: the first name alone.
        const name = author.is_owner ? "Your Story" : author.first_name?.trim() || displayName(author);
        const avatar = safeURL(author.profile_picture_url);
        const authorLink = $("[data-story-author-profile]");
        // The author's photo and name open their profile over the Story (not your own).
        authorLink.disabled = Boolean(author.is_owner) || !openProfile;
        authorLink.querySelector("strong").textContent = name;
        $(".story-header-avatar").innerHTML = avatar
            ? mediaImageMarkup(avatar, { initials: displayName(author).slice(0, 1).toUpperCase(), loading: "eager" })
            : `<span>${escapeHTML(displayName(author).slice(0, 1).toUpperCase())}</span>`;
        $(".story-author small").textContent = relativeAge(item.published_at);
        $(".story-author small").setAttribute("aria-label", `Posted ${relativeAge(item.published_at) === "now" ? "just now" : `${relativeAge(item.published_at)} ago`}, Story ${itemIndex + 1} of ${author.items.length}`);
        $(".story-progress").innerHTML = author.items
            .map((_, index) => `<i class="${index < itemIndex ? "done" : index === itemIndex ? "current" : ""}"><b></b></i>`).join("");
        paintedProgress = -1;
        paintProgress(0);
        // A Story's captions keep only their text; its tags name the people (StoryViewerChrome).
        const tagged = (item.tags || []).map((tag) => ({ user_id: tag.user_id, name: `${tag.first_name || ""} ${tag.last_name || ""}` }));
        $(".story-overlays").innerHTML = storyTextOverlays(item).map((overlay) => {
            const mentions = inferredMentions(overlay.text, tagged);
            const spoken = mentions.length ? ` aria-label="${escapeHTML(spokenCaption(overlay.text, mentions))}"` : "";
            return `<span class="story-text-overlay"${spoken}>${captionMentionMarkup(overlay.text, mentions, escapeHTML)}</span>`;
        }).join("");
        storyTextOverlays(item).forEach((overlay, index) => setRuntimeStyles($(".story-overlays").children[index], {
            left: `${Math.min(1, Math.max(0, Number(overlay.x ?? 0.5))) * 100}%`,
            top: `${Math.min(1, Math.max(0, Number(overlay.y ?? 0.44))) * 100}%`,
        }));
        renderTags(item);
        const chats = chatsEnabled();
        $(".story-owner-bar").hidden = !author.is_owner;
        // iOS tells the author about screenshots of their Story; a browser can't see them.
        $(".story-capture-note").hidden = author.is_owner;
        $(".story-owner-bar [data-share-story]").hidden = !chats;
        const views = Number(item.view_count || 0);
        $(".story-views span").textContent = `${views} ${views === 1 ? "view" : "views"}`;
        $(".story-reply").hidden = author.is_owner || !chats;
        replyInput.placeholder = `Reply to ${author.first_name || displayName(author)}…`;
        $(".story-person-actions [data-story-previous-person]").disabled = authorIndex === 0;
        $(".story-person-actions [data-story-next-person]").disabled = authorIndex + 1 >= authors.length;
        dialog.classList.toggle("owner", Boolean(author.is_owner));
        offerAuthorAdd(author);
    }

    // Not friends yet: Add, small, in the Story's header (StoryViewerChrome). The Story waits
    // from the tap until it is sent or cancelled. One offer per author, so an answer that
    // comes late never asks about someone whose Story has gone by.
    let authorAdds = null;
    function offerAuthorAdd(author) {
        const id = author?.is_owner ? "" : String(author?.user_id || "");
        if (authorAdds?.id === id) return;
        authorAdds?.life.abort();
        setPaused("adding", false);
        const slot = $(".story-top .add-slot"), life = new AbortController(), mine = authorAdds = { id, life };
        const empty = slot.cloneNode();
        empty.hidden = true;
        empty.dataset.addSlot = id;
        slot.replaceWith(empty);
        if (!id) return;
        void offerAdds?.({
            root: $(".story-top"), noticesAfter: $(".story-top"), onMedia: true, showsFriends: false, signal: life.signal,
            current: () => authorAdds === mine && (dialog.open || suspended),
            find: () => ({ person: author }),
            onAsking: (asking) => { if (authorAdds === mine) setPaused("adding", asking); },
        }).catch(() => null);
    }

    // "with Mia, Jake" under a Story; each name opens that classmate's profile (StoryTagChips).
    function renderTags(item) {
        const tags = Array.isArray(item.tags) ? item.tags.filter((tag) => tag?.user_id) : [];
        const strip = $(".story-tags");
        strip.hidden = !tags.length;
        strip.innerHTML = tags.length
            ? `${uiIcon("group")}${tags.map((tag, index) => `<button type="button" data-story-tag="${index}" aria-label="${escapeHTML(`Tagged ${tag.first_name || ""} ${tag.last_name || ""}. Open profile`.replace(/\s+/g, " "))}"><span>${escapeHTML(tag.first_name ? tag.first_name : `@${tag.username || ""}`)}</span></button>`).join("")}`
            : "";
    }

    // The notice under the Story after a reply or a send (StoryViewerNotices).
    let noticeTimer = null;
    function showNotice(text) {
        const notice = $(".story-notice");
        notice.querySelector("span").textContent = text;
        notice.hidden = false;
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => { notice.hidden = true; }, NOTICE_MS);
    }
    function hideNotice() {
        clearTimeout(noticeTimer);
        $(".story-notice").hidden = true;
    }

    // "Couldn't complete that" with what went wrong (StoryViewerPresentations).
    async function showErrorAlert(error) {
        await whilePaused("dialog", () => alertSheet({ title: "Couldn't complete that", message: userMessage(error, "Please try again.") }));
    }

    // A profile opened from the Story: the Story steps aside, paused where it was, and
    // comes back when that screen closes (iOS opens the profile over the paused Story).
    // The web's profile is a page screen, not a top-layer dialog, so the viewer leaves
    // the top layer while it shows.
    let suspended = false;
    function openPersonProfile(person) {
        if (!openProfile || !person?.user_id || suspended) return;
        const before = new Set(document.querySelectorAll(".detail-screen:not(.hidden), dialog[open]"));
        setPaused("profile", true);
        suspended = true;
        clearStoryURL();
        dialog.close();
        Promise.resolve(openProfile(person)).catch(() => null);
        requestAnimationFrame(() => {
            const screen = [...document.querySelectorAll(".detail-screen:not(.hidden), dialog[open]")].find((candidate) => !before.has(candidate) && candidate !== dialog);
            if (!screen) return resumeFromProfile();
            const closed = () => screen.matches("dialog") ? !screen.open : screen.classList.contains("hidden");
            const observer = new MutationObserver(() => {
                if (!closed()) return;
                observer.disconnect();
                resumeFromProfile();
            });
            observer.observe(screen, { attributes: true, attributeFilter: ["class", "open"] });
        });
    }
    function resumeFromProfile() {
        if (!suspended) return;
        suspended = false;
        if (!currentItem()) return;
        dialog.showModal();
        updateStoryURL();
        startClock();
        setPaused("profile", false);
    }

    function showMediaState(title = "", detail = "", { spinner = false } = {}) {
        const state = $(".story-media-state");
        state.hidden = !title && !spinner;
        state.classList.toggle("spinning", spinner);
        state.classList.toggle("quiet", !title);
        state.querySelector("strong").textContent = title;
        state.querySelector("small").textContent = detail;
    }

    function resetMediaElements() {
        // Listeners belong to one page; drop the previous page's before reuse.
        mediaListeners.abort();
        mediaListeners = new AbortController();
        clearTimeout(pollTimer);
        clearTimeout(spinnerTimer);
        pollTimer = null;
        video.pause();
        video.removeAttribute("src");
        video.removeAttribute("poster");
        video.load();
        video.hidden = true;
        photo.hidden = true;
        photo.removeAttribute("src");
        photo.classList.remove("fills");
        backdrop.hidden = true;
        backdrop.removeAttribute("src");
        $("[data-story-unmute]").hidden = true;
        showMediaState();
    }

    function show() {
        const author = currentAuthor();
        const item = currentItem();
        if (!author || !item) return close();
        generation += 1;
        media = { mode: "loading", ready: false, timed: false, elapsed: 0, renewed: false, polls: 0, segment: 0 };
        resetMediaElements();
        renderChrome(author, item);
        if (!dialog.open) {
            // Opening adds a history entry (Back closes the Story). ?story= belongs to
            // that entry alone, so the one Back returns to never reopens it.
            clearStoryURL();
            dialog.showModal();
            setRuntimeStyles(dialog, { "--story-dim": "1" });
            setRuntimeStyles(stage, { transform: null, transition: null });
        }
        updateStoryURL();
        startClock();
        loadMedia(item);
        preloadUpcoming();
    }

    // Where the picture goes (CameraCaptureWindow, ChatFullScreenPhoto): a video, a
    // 9:16 shot or any captioned photo in the camera's window, where it was framed
    // and its caption placed; any other photo on the whole screen, over a blurred
    // copy of itself when filling the screen would crop too much of it.
    function framePhoto(item) {
        const aspect = photo.naturalHeight ? photo.naturalWidth / photo.naturalHeight : 0;
        const windowShaped = aspect >= 0.5 && aspect <= 0.65;
        const inWindow = item.media_type === "video" || windowShaped || storyTextOverlays(item).length > 0;
        const screen = mediaStage.clientWidth / Math.max(1, mediaStage.clientHeight);
        const fillsScreen = aspect > 0 && Math.min(aspect / screen, screen / aspect) >= 0.8;
        mediaStage.classList.toggle("in-window", inWindow);
        photo.classList.toggle("fills", item.media_type !== "video" && (inWindow ? windowShaped : fillsScreen));
        backdrop.hidden = inWindow || fillsScreen || !aspect;
        if (!backdrop.hidden) backdrop.src = photo.src;
    }

    function loadMedia(item) {
        const expected = generation;
        mediaStage.classList.toggle("in-window", item.media_type === "video" || storyTextOverlays(item).length > 0);
        const segments = playedItems(item);
        const url = safeURL(segments[media.segment || 0]?.media_url ?? item.media_url);
        if (!url) return showUnavailable("This Story is unavailable.");
        spinnerTimer = setTimeout(() => {
            if (expected === generation && !media.ready && media.mode !== "processing") showMediaState("", "", { spinner: true });
        }, 250);
        if (item.media_type !== "video") return loadPhoto(item, url, expected);
        const poster = safeURL(item.thumbnail_url);
        if (poster) video.poster = poster;
        if (item.video_state === "processing") return showProcessing(item, expected);
        media.mode = "video";
        video.hidden = false;
        video.src = url;
        // The thumbnail shows as soon as it is decoded (it is usually cached:
        // warmed on the tray's pointerdown or with the previous Story), under
        // the video, which keeps the same picture as its poster until its
        // first frame. Both fill the stage, so nothing moves when it swaps.
        if (poster) showVideoPoster(poster, expected);
        const playing = () => {
            if (expected !== generation) return;
            media.ready = true;
            clearTimeout(spinnerTimer);
            showMediaState();
            hideVideoPoster(expected);
            revealed(item);
        };
        const { signal } = mediaListeners;
        video.addEventListener("loadeddata", playing, { once: true, signal });
        video.addEventListener("error", () => {
            if (expected !== generation) return;
            video.removeEventListener("loadeddata", playing);
            if (item.video_state === "unavailable") {
                showUnavailable("This video can't play on the web yet.", "Open it in the Valid app to watch.");
            } else void renewOrFail(item, expected);
        }, { once: true, signal });
        video.addEventListener("ended", () => {
            if (expected !== generation) return;
            // The next segment of a recording follows at once, in the same page.
            if ((media.segment || 0) + 1 < segments.length) return nextSegment(item);
            advance();
        }, { once: true, signal });
        void playVideo();
    }

    function nextSegment(item) {
        const segment = (media.segment || 0) + 1;
        mediaListeners.abort();
        mediaListeners = new AbortController();
        media = { ...media, mode: "loading", ready: true, segment, renewed: false };
        const url = safeURL(playedItems(item)[segment]?.media_url);
        if (!url) return showUnavailable("This Story is unavailable.");
        media.mode = "video";
        video.src = url;
        const { signal } = mediaListeners;
        const expected = generation;
        video.addEventListener("error", () => { if (expected === generation) void renewOrFail(item, expected); }, { once: true, signal });
        video.addEventListener("ended", () => {
            if (expected !== generation) return;
            if (segment + 1 < playedItems(item).length) return nextSegment(item);
            advance();
        }, { once: true, signal });
        void playVideo();
    }

    function showVideoPoster(poster, expected) {
        photo.alt = "";
        photo.src = poster;
        const reveal = () => {
            if (expected !== generation || media.ready || media.mode !== "video") return;
            photo.hidden = false;
        };
        (photo.decode ? photo.decode() : Promise.reject()).then(reveal, () => {
            if (photo.complete && photo.naturalWidth) reveal();
        });
    }
    function hideVideoPoster(expected) {
        if (photo.hidden) return;
        // Once the video has drawn its first frame over it (its own poster
        // covers the gap until then), drop the image so a letterboxed clip
        // shows black bars, as it does without a thumbnail.
        const hide = () => { if (expected === generation && media.mode === "video") photo.hidden = true; };
        if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(hide);
        else requestAnimationFrame(() => requestAnimationFrame(hide));
    }

    function loadPhoto(item, url, expected) {
        media.mode = "photo";
        media.timed = true;
        photo.alt = `${displayName(currentAuthor())}'s Story`;
        const decoded = preloaded.get(url);
        photo.src = url;
        const ready = () => {
            if (expected !== generation) return;
            media.ready = true;
            clearTimeout(spinnerTimer);
            showMediaState();
            framePhoto(item);
            photo.hidden = false;
            revealed(item);
        };
        const failed = () => { if (expected === generation) void renewOrFail(item, expected); };
        if (decoded?.ready) return ready();
        (photo.decode ? photo.decode() : new Promise((resolve, reject) => {
            photo.addEventListener("load", resolve, { once: true });
            photo.addEventListener("error", reject, { once: true });
        })).then(ready, () => {
            // decode() also rejects when the source is replaced; only report a
            // real failure for this page.
            if (expected !== generation) return;
            if (photo.complete && photo.naturalWidth) ready();
            else failed();
        });
    }

    function showProcessing(item, expected) {
        media.mode = "processing";
        // A processing clip keeps the Story moving like a photo, so a viewer is
        // never stuck; if the web version lands first it plays from the start.
        media.timed = true;
        media.ready = true;
        clearTimeout(spinnerTimer);
        const poster = safeURL(item.thumbnail_url);
        if (poster) {
            photo.src = poster;
            photo.alt = "";
            photo.hidden = false;
        }
        showMediaState("Processing video…", "It will play here as soon as it's ready.", { spinner: true });
        const poll = async () => {
            if (expected !== generation) return;
            const fresh = await refreshItem(item).catch(() => null);
            if (expected !== generation) return;
            if (fresh && fresh.video_state !== "processing") {
                generation += 1;
                media = { mode: "loading", ready: false, timed: false, elapsed: 0, renewed: false, polls: 0 };
                resetMediaElements();
                paintedProgress = -1;
                paintProgress(0);
                return loadMedia(item);
            }
            media.polls += 1;
            pollTimer = setTimeout(poll, PROCESSING_POLL_MS[Math.min(media.polls, PROCESSING_POLL_MS.length - 1)]);
        };
        pollTimer = setTimeout(poll, PROCESSING_POLL_MS[0]);
    }

    function showUnavailable(title, detail = "") {
        clearTimeout(spinnerTimer);
        video.pause();
        video.hidden = true;
        $("[data-story-unmute]").hidden = true;
        const poster = video.getAttribute("poster");
        if (poster) {
            photo.src = poster;
            photo.alt = "";
        }
        photo.hidden = !poster;
        media.mode = "unavailable";
        media.timed = true;
        media.ready = true;
        media.elapsed = 0;
        showMediaState(title, detail);
    }

    // Signed media links expire. Fetch the feed once for a fresh link before
    // telling the viewer the Story is gone (StoryMediaPage.renewMedia).
    async function renewOrFail(item, expected) {
        if (!media.renewed) {
            media.renewed = true;
            const before = item.media_url;
            const fresh = await refreshItem(item).catch(() => null);
            if (expected !== generation) return;
            if (fresh && fresh.media_url && fresh.media_url !== before) {
                resetMediaElements();
                media = { ...media, mode: "loading", ready: false, timed: false, elapsed: 0 };
                return loadMedia(item);
            }
        }
        if (expected === generation) showUnavailable("This Story is unavailable.");
    }

    async function refreshItem(item) {
        const result = await api.getStories(getUser().id);
        const fresh = storyFeedAuthors(result).flatMap((author) => author.items || []).find((candidate) => String(candidate.id) === String(item.id));
        if (fresh) Object.assign(item, fresh);
        return fresh || null;
    }

    function revealed(item) {
        receipts?.record(currentAuthor(), item, playedItems(item));
    }

    function preloadUpcoming() {
        const author = currentAuthor();
        const upcoming = [];
        if (author?.items?.[itemIndex + 1]) upcoming.push(author.items[itemIndex + 1]);
        const nextAuthor = authors[authorIndex + 1];
        if (nextAuthor) upcoming.push(nextAuthor.items[firstUnviewedIndex(nextAuthor)]);
        for (const item of upcoming.filter(Boolean)) {
            const url = safeURL(item.media_url);
            if (!url || preloaded.has(url)) continue;
            if (preloaded.size >= MAX_PRELOADED) {
                const [oldest, entry] = preloaded.entries().next().value;
                entry.element.removeAttribute?.("src");
                preloaded.delete(oldest);
            }
            if (item.media_type === "video") {
                if (item.video_state === "processing") continue;
                const element = document.createElement("video");
                element.preload = "metadata";
                element.muted = true;
                element.src = url;
                const poster = safeURL(item.thumbnail_url);
                if (poster) new Image().src = poster;
                preloaded.set(url, { element, ready: false });
            } else {
                const element = new Image();
                element.decoding = "async";
                const entry = { element, ready: false };
                element.src = url;
                element.decode?.().then(() => { entry.ready = true; }, () => preloaded.delete(url));
                preloaded.set(url, entry);
            }
        }
    }

    // Navigation ------------------------------------------------------------------
    function navigate(nextAuthorIndex, nextItemIndex) {
        closeMenu();
        clearTimeout(heldAdvance);
        heldAdvance = null;
        authorIndex = nextAuthorIndex;
        itemIndex = nextItemIndex;
        show();
    }
    function advance() {
        const author = currentAuthor();
        if (!author) return close();
        if (itemIndex + 1 < author.items.length) navigate(authorIndex, itemIndex + 1);
        else if (authorIndex + 1 < authors.length) navigate(authorIndex + 1, firstUnviewedIndex(authors[authorIndex + 1]));
        else if (awaitsMore) holdAdvance();
        else close();
    }

    // Past the last item while more of this person's Stories may still arrive (a Story
    // opened from a chat): a spinner, then on with what came, or closed after 2.5 s.
    function holdAdvance() {
        if (heldAdvance) return;
        media.timed = false;
        video.pause();
        showMediaState("", "", { spinner: true });
        heldAdvance = setTimeout(() => {
            heldAdvance = null;
            awaitsMore = false;
            advance();
        }, HELD_ADVANCE_MS);
    }

    /**
     * The list under the viewer was replaced (a chat Story's run arrived): it stays on the
     * item it is showing without restarting it, and a move held past the end happens now.
     */
    function rebase(nextAuthors, { awaitsMore: more = false } = {}) {
        const item = currentItem();
        const next = nextAuthors.filter((author) => author.items?.length);
        awaitsMore = more;
        if (!next.length || !dialog.open) return;
        let found = null;
        next.forEach((author, aIndex) => author.items.forEach((candidate, iIndex) => {
            if (!found && item && String(candidate.id) === String(item.id)) found = [aIndex, iIndex];
        }));
        authors = next;
        if (found) [authorIndex, itemIndex] = found;
        else {
            authorIndex = Math.min(authorIndex, authors.length - 1);
            itemIndex = Math.min(itemIndex, authors[authorIndex].items.length - 1);
        }
        const progress = paintedProgress;
        renderChrome(currentAuthor(), currentItem());
        paintProgress(Math.max(0, progress));
        preloadUpcoming();
        if (heldAdvance && !awaitsMore) {
            clearTimeout(heldAdvance);
            heldAdvance = null;
            advance();
        }
    }
    function retreat() {
        if (itemIndex > 0) navigate(authorIndex, itemIndex - 1);
        else if (authorIndex > 0) navigate(authorIndex - 1, Math.max(0, authors[authorIndex - 1].items.length - 1));
        else navigate(authorIndex, itemIndex);
    }
    function adjacentAuthor(direction) {
        const target = authorIndex + (direction === "next" ? 1 : -1);
        if (target < 0 || target >= authors.length) return false;
        haptic("selection");
        navigate(target, direction === "next" ? firstUnviewedIndex(authors[target]) : Math.max(0, authors[target].items.length - 1));
        return true;
    }

    function updateStoryURL() {
        const item = currentItem();
        if (!item) return;
        const url = new URL(location.href);
        url.searchParams.set("story", item.id);
        history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }
    function clearStoryURL() {
        const url = new URL(location.href);
        if (!url.searchParams.has("story") && !url.searchParams.has("viewers")) return;
        url.searchParams.delete("story");
        url.searchParams.delete("viewers");
        history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }

    function close() {
        // The close event is queued; clear the deep link now so a refresh that
        // follows (delete, report) does not try to reopen the Story.
        clearStoryURL();
        if (suspended && !dialog.open) {
            suspended = false;
            return teardown();
        }
        suspended = false;
        if (dialog.open) dialog.close();
    }

    dialog.addEventListener("close", () => {
        // Stepping aside for a profile keeps the page where it was.
        if (suspended) {
            stopClock();
            video.pause();
            return;
        }
        teardown();
    });
    function teardown() {
        generation += 1;
        authorAdds?.life.abort();
        authorAdds = null;
        clearTimeout(heldAdvance);
        heldAdvance = null;
        awaitsMore = false;
        hideNotice();
        stopClock();
        resetMediaElements();
        closeMenu();
        pauseReasons.clear();
        dialog.classList.remove("paused");
        for (const entry of preloaded.values()) entry.element.removeAttribute?.("src");
        preloaded.clear();
        clearStoryURL();
        onClosed?.();
    }

    // Gestures ----------------------------------------------------------------------
    let gesture = null;
    let suppressClick = false;

    function interactiveTarget(target) {
        return target.closest("button:not(.story-previous):not(.story-next), input, a, form");
    }
    stage.addEventListener("pointerdown", (event) => {
        if (!event.isPrimary || event.button > 0 || interactiveTarget(event.target)) return;
        gesture = {
            id: event.pointerId, x: event.clientX, y: event.clientY, t: event.timeStamp,
            dx: 0, dy: 0, farthest: 0, mode: null, samples: [{ x: event.clientX, y: event.clientY, t: event.timeStamp }],
            holding: false,
        };
        suppressClick = false;
        gesture.holdTimer = setTimeout(() => {
            if (!gesture || gesture.mode) return;
            gesture.holding = true;
            setPaused("hold", true);
        }, HOLD_DELAY_MS);
    });
    stage.addEventListener("pointermove", (event) => {
        if (!gesture || event.pointerId !== gesture.id) return;
        gesture.dx = event.clientX - gesture.x;
        gesture.dy = event.clientY - gesture.y;
        gesture.samples.push({ x: event.clientX, y: event.clientY, t: event.timeStamp });
        if (gesture.samples.length > 8) gesture.samples.shift();
        const distance = Math.hypot(gesture.dx, gesture.dy);
        gesture.farthest = Math.max(gesture.farthest, distance);
        if (!gesture.mode) {
            // Down starts at once; sideways past a tap's drift; a held Story only for a clear swipe.
            const downward = gesture.dy > Math.abs(gesture.dx) && gesture.dy > (gesture.holding ? HELD_SWIPE_DISTANCE : DISMISS_START_DISTANCE);
            const sideways = Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.15
                && (gesture.holding ? Math.abs(gesture.dx) > HELD_SWIPE_DISTANCE : distance > TAP_SLOP);
            if (downward) gesture.mode = "dismiss";
            else if (sideways) gesture.mode = "author";
            else if (!gesture.holding && distance > TAP_SLOP) gesture.mode = "none";
            if (gesture.mode) clearTimeout(gesture.holdTimer);
            if (gesture.mode && gesture.mode !== "none") setPaused("drag", true);
        }
        // Capture only once it is no longer a tap: a captured tap would retarget its
        // click away from the tap-zone button.
        if (gesture.mode && gesture.mode !== "none" && gesture.farthest > TAP_SLOP && !gesture.captured) {
            gesture.captured = true;
            try { stage.setPointerCapture(event.pointerId); } catch (_) { /* Synthetic pointers may not capture. */ }
        }
        if (gesture.mode === "dismiss") {
            const offset = Math.max(0, gesture.dy);
            // The page comes down whole, a little smaller, with the screen behind it showing.
            setRuntimeStyles(stage, { transform: `translate3d(0, ${offset}px, 0) scale(${1 - Math.min(offset, 600) / 4000})`, transition: "none" });
            setRuntimeStyles(dialog, { "--story-dim": "0" });
        } else if (gesture.mode === "author") {
            const hasDestination = gesture.dx < 0 ? authorIndex + 1 < authors.length : authorIndex > 0;
            const offset = hasDestination ? gesture.dx : gesture.dx * AUTHOR_RUBBER_BAND;
            setRuntimeStyles(stage, { transform: `translate3d(${offset}px, 0, 0)`, transition: "none" });
        }
    });
    // Roughly SwiftUI's predictedEndTranslation: where a flick would come to
    // rest, from the finger's velocity over the last 100 ms before release.
    function projected(current) {
        const last = current.samples.at(-1);
        const recent = current.samples.filter((sample) => last.t - sample.t <= 100);
        const first = recent[0];
        const elapsed = last.t - first.t;
        if (recent.length < 2 || elapsed <= 0) return { x: current.dx, y: current.dy };
        return {
            x: current.dx + ((last.x - first.x) / elapsed) * PROJECTION_MS,
            y: current.dy + ((last.y - first.y) / elapsed) * PROJECTION_MS,
        };
    }
    function springBack() {
        setRuntimeStyles(stage, { transform: "translate3d(0, 0, 0)", transition: null });
        setTimeout(() => { if (!gesture) setRuntimeStyles(dialog, { "--story-dim": "1" }); }, 300);
    }
    function finishGesture(event, cancelled = false) {
        if (!gesture || event.pointerId !== gesture.id) return;
        const current = gesture;
        gesture = null;
        current.samples.push({ x: event.clientX, y: event.clientY, t: event.timeStamp });
        clearTimeout(current.holdTimer);
        try { if (stage.hasPointerCapture?.(event.pointerId)) stage.releasePointerCapture(event.pointerId); } catch (_) { /* Already released. */ }
        setPaused("hold", false);
        setPaused("drag", false);
        const drifted = current.mode === "dismiss" && current.farthest <= TAP_SLOP && !current.holding;
        if ((current.mode && !drifted) || current.holding) suppressClick = true;
        if (cancelled) return springBack();
        const end = projected(current);
        if (current.mode === "dismiss") {
            const speed = ((end.y - current.dy) / PROJECTION_MS) * 1000;
            if (!drifted && (current.dy > stage.clientHeight * DISMISS_FRACTION || speed > DISMISS_VELOCITY)) {
                setRuntimeStyles(stage, { transform: `translate3d(0, ${Math.max(end.y, window.innerHeight)}px, 0)`, transition: null });
                setRuntimeStyles(dialog, { "--story-dim": "0" });
                const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
                setTimeout(close, reduce ? 0 : 160);
            } else springBack();
            return;
        }
        if (current.mode === "author") {
            const committed = Math.abs(current.dx) >= AUTHOR_COMMIT_DISTANCE || Math.abs(end.x) >= AUTHOR_PROJECTED_DISTANCE;
            const direction = (Math.abs(end.x) > Math.abs(current.dx) ? end.x : current.dx) < 0 ? "next" : "previous";
            setRuntimeStyles(stage, { transform: "translate3d(0, 0, 0)", transition: "none" });
            if (!committed || !adjacentAuthor(direction)) springBack();
            return;
        }
        if (current.mode === "none") springBack();
    }
    stage.addEventListener("pointerup", (event) => finishGesture(event));
    stage.addEventListener("pointercancel", (event) => finishGesture(event, true));
    stage.addEventListener("contextmenu", (event) => { if (!interactiveTarget(event.target)) event.preventDefault(); });
    // A hold or a swipe that ends over a tap zone must not also navigate.
    stage.addEventListener("click", (event) => {
        if (!suppressClick) return;
        suppressClick = false;
        if (event.target.closest(".story-previous, .story-next")) {
            event.preventDefault();
            event.stopPropagation();
        }
    }, true);

    // Options ---------------------------------------------------------------------
    let optionsOpen = null;
    async function openOptions() {
        const author = currentAuthor();
        const item = currentItem();
        if (!author || !item || optionsOpen) return;
        const send = chatsEnabled() ? [{ value: "share", label: "Send Story", icon: "send" }] : [];
        const own = author.is_owner;
        const name = displayName(author);
        const avatar = safeURL(author.profile_picture_url);
        const initial = name.slice(0, 1).toUpperCase();
        const request = optionsOpen = new AbortController();
        haptic("light");
        const choice = await whilePaused("menu", () => storyOptionsSheet({
            title: own ? "Story options" : name,
            avatar: own ? "" : avatar ? mediaImageMarkup(avatar, { initials: initial, loading: "eager" }) : `<span>${escapeHTML(initial)}</span>`,
            groups: own
                ? [[...send, { value: "delete", label: "Delete Story", icon: "trash", destructive: true }]]
                : [[...send, { value: "report-story", label: "Report this Story", icon: "flag", destructive: true }], PERSON_ROWS],
            escapeHTML, signal: request.signal,
        })).catch(() => null);
        if (optionsOpen === request) optionsOpen = null;
        // It is about the Story it was opened on, which held still under it.
        if (!choice || request.signal.aborted || !dialog.open || currentItem() !== item) return;
        if (choice === "share") return void openStoryShare();
        if (choice === "delete") return void deleteCurrent();
        if (choice === "report-story") return void reportCurrent();
        if (choice === "report") return void reportAuthor();
        if (choice === "block") return void blockAuthor();
    }
    function closeMenu() {
        optionsOpen?.abort();
        optionsOpen = null;
    }

    // Sheets pause the Story (and its sound) while they are open ----------------------
    async function whilePaused(reason, work) {
        setPaused(reason, true);
        try { return await work(); } finally { setPaused(reason, false); }
    }

    // Delete Story goes at once, a recording whole (StoryViewerModel.perform(.delete)); the tray
    // reloads and the viewer closes. A failure says so and keeps the Story open.
    async function deleteCurrent() {
        const item = currentItem();
        if (!item || !currentAuthor()?.is_owner) return;
        let failure = null;
        await whilePaused("action", async () => {
            try {
                for (const segment of playedItems(item)) await api.deleteStory(getUser().id, segment.id);
                await onChanged?.();
                close();
            } catch (error) {
                failure = error;
            }
        });
        if (failure) await showErrorAlert(failure);
    }

    async function reportCurrent() {
        const item = currentItem();
        if (!item || currentAuthor()?.is_owner) return;
        // A recording goes whole, as iOS (StoryViewerModel.perform(.report)): every segment of its clip group.
        // A retry after a partial failure may send a segment again: harmless, the server keeps one report
        // per Story and reporter (six7 repositories/postgres/stories.py report_story: ON CONFLICT
        // (story_id, reporter_user_id) DO UPDATE SET reason), so a repeat changes nothing.
        const ids = playedItems(item).map((segment) => segment.id);
        let failure = null;
        await whilePaused("action", async () => {
            try {
                for (const id of ids) await api.reportStory(getUser().id, id, STORY_REPORT_REASON);
                await onChanged?.();
                close();
            } catch (error) {
                failure = error;
            }
        });
        if (failure) await showErrorAlert(failure);
    }

    // Report {first}: a user report, which blocks them too, so their Stories go and the viewer closes.
    async function reportAuthor() {
        const author = currentAuthor();
        if (!author || author.is_owner) return;
        const sent = await whilePaused("dialog", async () => {
            let flows;
            try { flows = await import("../safety/index.js"); } catch (_) {
                showToast?.(SAFETY_FLOWS_UNAVAILABLE);
                return false;
            }
            return flows.reportPerson({
                api, viewerId: getUser().id, reportedUserId: author.user_id,
                firstName: author.first_name || displayName(author),
                photosEnabled: getConfig?.()?.enable_report_photos === true, userMessage,
            });
        });
        if (!sent) return;
        close();
        haptic("success");
        await onChanged?.();
    }

    // Block {first}? (PersonSafetyCopy): their Stories go and the viewer closes.
    async function blockAuthor() {
        const author = currentAuthor();
        if (!author || author.is_owner) return;
        if (!await whilePaused("dialog", () => confirmBlock(author.first_name || displayName(author)))) return;
        await whilePaused("action", async () => {
            try {
                await api.blockUser(getUser().id, author.user_id);
                close();
                haptic("success");
                await onChanged?.();
            } catch (error) {
                haptic("error");
                showToast?.(userMessage(error, "The user could not be blocked. Please try again."));
            }
        });
    }

    // Chat delivery (StoryChatDeliveryCoordinator) ------------------------------------
    function deliveryIntent(storyId, recipientId, context) {
        const key = `${storyId}:${recipientId}:${context}`;
        if (!storyDeliveryIntents.has(key)) {
            if (storyDeliveryIntents.size >= 30) storyDeliveryIntents.delete(storyDeliveryIntents.keys().next().value);
            storyDeliveryIntents.set(key, { createRequestId: crypto.randomUUID(), sendRequestId: crypto.randomUUID() });
        }
        return { key, ...storyDeliveryIntents.get(key) };
    }

    async function deliverStory({ storyId, recipientId, context, body = null, share = null }) {
        const intent = deliveryIntent(storyId, recipientId, context);
        const created = await api.createChat(getUser().id, [recipientId], null, intent.createRequestId);
        if (share && !currentShare(share)) return;
        const chatId = created.chat?.id || created.id;
        if (!chatId) throw new Error("Could not open a chat for this Story.");
        const message = await api.sendChatMessage(getUser().id, chatId, {
            body: body?.trim() || null,
            story_id: storyId,
            story_share_context: context,
            client_request_id: intent.sendRequestId,
        });
        storyDeliveryIntents.delete(intent.key);
        return { chat: created.chat || created, message };
    }

    // StoryChatDeliveryCoordinator.needsAcceptance: the chat still waits on the other person.
    function needsAcceptance(outcome) {
        return Number(outcome?.chat?.pending_count || 0) > 0;
    }

    function updateReplyButton() {
        $(".story-reply [type=submit]").disabled = sendingReply || !replyInput.value.trim();
    }

    async function sendStoryReply(event) {
        event.preventDefault();
        const author = currentAuthor();
        const item = currentItem();
        const body = replyInput.value.trim();
        if (!author || !item || author.is_owner || !body || sendingReply) return;
        sendingReply = true;
        setPaused("reply-send", true);
        const button = $(".story-reply [type=submit]");
        button.classList.add("sending");
        updateReplyButton();
        replyInput.blur();
        try {
            const outcome = await deliverStory({ storyId: item.id, recipientId: author.user_id, context: "reply", body });
            replyInput.value = "";
            haptic("success");
            showNotice(needsAcceptance(outcome) ? "Reply sent · chat approval pending" : "Reply sent");
        } catch (error) {
            // The text stays; sending again reuses the same request ids, so it can't double-send.
            haptic("error");
            void showErrorAlert(error);
        } finally {
            sendingReply = false;
            button.classList.remove("sending");
            updateReplyButton();
            setPaused("reply-send", false);
        }
    }

    // Send Story to people (StorySharePeopleView, StorySharePeopleModel) --------------
    function currentShare(read) {
        if (!read || read !== shareRead || !shareSheet.open || read.controller.signal.aborted) return false;
        if (getUser()?.id === read.userId && api.sessionRevision === read.revision && chatsEnabled()) return true;
        shareSheet.close();
        return false;
    }

    async function openStoryShare() {
        const author = currentAuthor();
        const item = currentItem();
        if (!author || !item || !chatsEnabled()) return;
        closeMenu();
        replyInput.blur();
        shareItem = item;
        shareAuthor = author;
        shareSelected.clear();
        shareSent.clear();
        shareFailed.clear();
        sharePeople = [];
        shareLoading = true;
        const own = isOwnShare();
        const search = $(".story-share-search");
        search.value = "";
        search.placeholder = own ? "Search people" : "Search classmates";
        search.setAttribute("aria-label", search.placeholder);
        search.hidden = true;
        $(".story-share-preview").hidden = true;
        $(".story-share-preview small").textContent = own
            ? "Send your Story to classmates or registered contacts."
            : "Only classmates who can already view it are shown.";
        const thumbnail = safeURL(item.thumbnail_url) || (item.media_type === "photo" ? safeURL(item.media_url) : "");
        $(".story-share-thumb").innerHTML = `${thumbnail ? mediaImageMarkup(thumbnail, { alt: "", loading: "eager" }) : ""}${item.media_type === "video" ? `<i aria-hidden="true">${uiIcon("play")}</i>` : ""}`;
        $(".story-share-status").innerHTML = `<span class="story-spinner" aria-hidden="true"></span><span>Finding classmates…</span>`;
        $(".story-share-people").innerHTML = "";
        renderShareBar();
        setPaused("share", true);
        shareSheet.showModal();
        shareRead?.controller.abort();
        shareLimit = SHARE_PAGE;
        const userId = getUser().id;
        const read = shareRead = { controller: new AbortController(), userId, revision: api.sessionRevision };
        try {
            const people = await storyShareCandidates({
                api, signal: read.controller.signal,
                contacts: own && api.getAllContacts ? api.getAllContacts(userId) : [],
                savedYou: fetchSavedYou(api, userId),
                userId,
                storyOwnerUserId: author.user_id,
            });
            if (!currentShare(read)) return;
            sharePeople = people;
        } catch (error) {
            if (!currentShare(read)) return;
            shareLoading = false;
            renderSharePeople();
            return void showShareError(userMessage(error, "Please try again."));
        }
        shareLoading = false;
        renderSharePeople();
    }

    function isOwnShare() {
        return Boolean(shareAuthor) && (String(shareAuthor.user_id) === String(getUser().id) || shareAuthor.is_owner === true);
    }

    function renderSharePeople() {
        if (!currentShare(shareRead)) return;
        const own = isOwnShare();
        $(".story-share-status").textContent = "";
        $(".story-share-preview").hidden = shareLoading;
        $(".story-share-search").hidden = shareLoading;
        if (shareLoading) return;
        const query = $(".story-share-search").value.trim().toLowerCase();
        if (!sharePeople.length) {
            $(".story-share-people").innerHTML = `<p class="story-share-empty">${uiIcon("group")}<strong>${own ? "No contacts to send to" : "No classmates to send to"}</strong><small>${own ? "Registered contacts and classmates will appear here." : "Someone else's Story stays inside their school."}</small></p>`;
            return renderShareBar();
        }
        const matches = query ? sharePeople.filter((person) => sharePersonSearchText(person).includes(query)) : sharePeople;
        $(".story-share-people").innerHTML = matches.slice(0, shareLimit).map((person) => {
            const id = person.id;
            const sent = shareSent.has(id);
            const failed = shareFailed.has(id);
            const selected = shareSelected.has(id);
            const avatar = safeURL(person.avatarURL);
            const initial = escapeHTML(person.displayName.slice(0, 1).toUpperCase());
            const state = [sent ? "sent" : "", failed ? "failed" : "", selected ? "selected" : ""].filter(Boolean).join(" ");
            const contact = person.isContact ? `<span class="story-share-contact">${uiIcon("person")}Contact</span>` : "";
            return `<label class="${state}"><input type="checkbox" value="${escapeHTML(id)}" ${selected || sent ? "checked" : ""} ${sent || sharing ? "disabled" : ""}><span class="story-share-avatar">${avatar ? mediaImageMarkup(avatar, { initials: person.displayName.slice(0, 1).toUpperCase() }) : `<span>${initial}</span>`}</span><span class="story-share-name"><strong>${escapeHTML(person.displayName)}</strong><small><span>${escapeHTML(sharePersonSubtitle(person))}</span>${contact}</small></span><span class="story-share-check" aria-hidden="true">${failed ? icon("alert") : uiIcon("check")}</span></label>`;
        }).join("") + (matches.length > shareLimit ? '<button type="button" class="secondary-button" data-more-story-people>Load more</button>' : "");
        renderShareBar();
    }

    // "Choose people", "Send to {name}" or "Send to {n}", with the names over it when more than one.
    function renderShareBar() {
        const count = shareSelected.size;
        const chosen = sharePeople.filter((person) => shareSelected.has(person.id)).map((person) => person.displayName);
        const summary = $(".story-share-summary");
        summary.hidden = count < 2;
        summary.querySelector("strong").textContent = count > 1 ? sendSummary(chosen) : "";
        summary.querySelector("small").textContent = count === SHARE_LIMIT ? `Maximum ${SHARE_LIMIT} people at a time` : "";
        const title = count === 0 ? "Choose people" : count === 1 ? `Send to ${chosen[0] || "1"}` : `Send to ${count}`;
        $(".story-share-send span").textContent = title;
        $(".story-share-send").classList.toggle("sending", sharing);
        $(".story-share-send").disabled = sharing || !count;
        $("[data-close-story-share]").disabled = sharing;
    }

    function updateShareSelection(event) {
        if (!currentShare(shareRead)) return;
        const input = event.target.closest("input[type=checkbox]");
        if (!input) return;
        if (sharing || shareSent.has(input.value)) {
            input.checked = shareSent.has(input.value);
            return;
        }
        // Past the limit a tap does nothing (StorySharePeopleModel.toggle).
        if (input.checked && shareSelected.size >= SHARE_LIMIT) {
            input.checked = false;
            return;
        }
        haptic("selection");
        if (input.checked) shareSelected.add(input.value);
        else shareSelected.delete(input.value);
        input.closest("label")?.classList.toggle("selected", input.checked);
        renderShareBar();
    }

    async function showShareError(message) {
        await alertSheet({ title: "Couldn't send Story", message: message || "Try again." });
    }

    async function sendSharedStory(event) {
        event.preventDefault();
        const read = shareRead;
        if (!currentShare(read)) return;
        const item = shareItem;
        const recipients = sharePeople.filter((person) => shareSelected.has(person.id)).map((person) => person.id);
        if (!item || !recipients.length || sharing) return;
        $(".story-share-search").blur();
        sharing = true;
        shareFailed.clear();
        renderSharePeople();
        let acceptance = 0;
        for (const recipientId of recipients) {
            try {
                const outcome = await deliverStory({ storyId: item.id, recipientId, context: "share", share: read });
                if (!currentShare(read)) return;
                shareSent.add(recipientId);
                shareSelected.delete(recipientId);
                if (needsAcceptance(outcome)) acceptance += 1;
            } catch (_) {
                if (!currentShare(read)) return;
                shareFailed.add(recipientId);
            }
        }
        sharing = false;
        renderSharePeople();
        if (!shareSent.size) return void showShareError("The Story wasn't sent. Check your connection and try again.");
        if (shareFailed.size) return void showShareError(`Sent to ${shareSent.size}. Tap the red people to retry.`);
        haptic("success");
        const sentText = shareSent.size === 1 ? "Story sent" : `Story sent to ${shareSent.size} people`;
        shareSheet.close();
        showNotice(acceptance ? `${sentText} · chat approval pending` : sentText);
    }

    // Viewers (StoryViewersSheet) -----------------------------------------------------
    async function showViewers() {
        const item = currentItem();
        if (!item || !currentAuthor()?.is_owner) return;
        closeMenu();
        await showViewersFor({ id: item.id, view_count: item.view_count });
    }

    /** The viewers sheet for one of your Stories; `view_count` null when the opener doesn't know it. */
    async function showViewersFor(story) {
        if (viewersSheet.open && String(viewersItem?.id) === String(story.id)) return;
        viewersItem = { id: story.id, knownCount: story.view_count ?? null, failed: false };
        viewerCursor = null;
        viewerRows = [];
        renderViewersTitle();
        setPaused("viewers", true);
        if (!viewersSheet.open) viewersSheet.showModal();
        offerViewerAdds();
        await loadViewers({ reset: true });
    }

    // Someone who isn't a friend yet has Add in the chat bubble's place, and Chat first in
    // their … (StoryViewersSheet.viewerRow); the bubble stays until that's known.
    let viewerAdds = null;
    function offerViewerAdds() {
        viewerAdds?.life.abort();
        const life = new AbortController(), mine = viewerAdds = { life, ready: null };
        void offerAdds?.({
            root: $(".story-viewers-list"), noticesAfter: $(".story-viewers-list"), showsFriends: false, signal: life.signal,
            current: () => viewerAdds === mine && viewersSheet.open,
            find: (id) => { const person = viewerById(id); return person ? { person } : null; },
            onChange: () => placeViewerAdds(),
        }).then((adds) => { mine.ready = adds; placeViewerAdds(); }, () => null);
    }
    const offersViewerAdd = (id) => Boolean(viewerAdds?.ready?.action(id));
    function placeViewerAdds() {
        for (const row of viewersSheet.querySelectorAll(".story-viewer-row")) row.classList.toggle("offers-add", offersViewerAdd(row.querySelector(".add-slot").dataset.addSlot));
    }

    // StoryViewersModel.title(knownCount:).
    function renderViewersTitle() {
        const item = viewersItem;
        let title = "Viewers";
        const known = item?.knownCount ?? item?.totalViewCount;
        if (item && known !== null && known !== undefined) title = `Viewed by ${Number(known)}`;
        else if (item && !viewersLoading && !item.failed && !viewerCursor && item.loaded) title = `Viewed by ${viewerRows.length}`;
        $("#story-viewers-title").textContent = title;
    }

    function renderViewers({ state = null, message = "" } = {}) {
        const list = $(".story-viewers-list");
        viewersObserver?.disconnect();
        if (state === "loading") {
            list.innerHTML = `<div class="story-viewers-state"><span class="story-spinner" aria-hidden="true"></span><p>Loading viewers…</p></div>`;
            return;
        }
        if (state === "error") {
            list.innerHTML = `<div class="story-viewers-state" role="alert">${icon("wifi-alert")}<strong>Couldn't load viewers</strong><p>${escapeHTML(message)}</p><button type="button" class="primary-button" data-retry-story-viewers>Try Again</button></div>`;
            return;
        }
        if (!viewerRows.length) {
            list.innerHTML = `<div class="story-viewers-state">${icon("eye-off")}<strong>No views yet</strong><p>People who view this Story will appear here.</p></div>`;
            return;
        }
        const chats = chatsEnabled();
        list.innerHTML = viewerRows.map((viewer) => {
            const name = displayName(viewer);
            const username = viewer.username ? (viewer.username.startsWith("@") ? viewer.username : `@${viewer.username}`) : "";
            const subtitle = [username, `Viewed ${viewAge(viewer.viewed_at)}`].filter(Boolean).join("  ·  ");
            const screenshots = Number(viewer.screenshot_count || 0);
            const recordings = Number(viewer.screen_capture_count || 0);
            const captures = screenshots + recordings;
            const recording = recordings > 0;
            const latest = [viewer.last_screenshot_at, viewer.last_screen_capture_at].filter(Boolean).sort().at(-1);
            const captureLabel = [
                screenshots ? `${screenshots} screenshot${screenshots === 1 ? "" : "s"}` : "",
                recordings ? `${recordings} screen recording${recordings === 1 ? "" : "s"}` : "",
            ].filter(Boolean).join(", ") + (latest ? `, ${viewAge(latest)}` : "");
            const badge = captures ? `<span class="story-capture-badge">${icon(recording ? "recording" : "screenshot")}${captures > 1 ? `<b aria-hidden="true">${captures}</b>` : ""}<span class="visually-hidden">${escapeHTML(captureLabel)}</span></span>` : "";
            const avatar = safeURL(viewer.profile_picture_url);
            const id = escapeHTML(viewer.user_id);
            // Photo and name open their profile; the bubble opens the chat; … opens their actions.
            const identity = `<span class="story-viewer-avatar">${avatar ? mediaImageMarkup(avatar, { initials: name.slice(0, 1).toUpperCase() }) : `<span>${escapeHTML(name.slice(0, 1).toUpperCase())}</span>`}</span><span class="story-viewer-copy"><strong>${escapeHTML(name)}</strong><small>${escapeHTML(subtitle)}</small></span>`;
            const chat = chats ? `<button type="button" class="story-viewer-chat" data-message-viewer="${id}" aria-label="${escapeHTML(`Chat with ${name}`)}">${uiIcon("chat")}</button>` : "";
            return `<article class="story-viewer-row"><button type="button" class="story-viewer-identity" data-viewer-profile="${id}" ${openProfile ? "" : "disabled"}>${identity}</button>${badge}<span class="add-slot" data-add-slot="${id}" hidden></span>${chat}<button type="button" class="story-viewer-more" data-viewer-more="${id}" aria-label="${escapeHTML(`More for ${name}`)}">${uiIcon("more")}</button></article>`;
        }).join("");
        if (viewerCursor && viewerRows.length < MAX_STORY_VIEWERS) {
            // The next page loads as the last row comes on screen (StoryViewersModel.viewerAppeared): an unlabelled sentinel.
            list.insertAdjacentHTML("beforeend", `<span class="story-viewers-more" data-more-story-viewers aria-hidden="true"></span>`);
            if ("IntersectionObserver" in window) {
                viewersObserver = new IntersectionObserver((entries) => {
                    if (entries.some((entry) => entry.isIntersecting)) void loadViewers();
                }, { root: list });
                viewersObserver.observe(list.querySelector("[data-more-story-viewers]"));
            }
        }
        viewerAdds?.ready?.fill();
    }

    async function loadViewers({ reset = false } = {}) {
        const item = viewersItem;
        if (!item || viewersLoading || (!reset && (!viewerCursor || viewerRows.length >= MAX_STORY_VIEWERS))) return;
        viewersLoading = true;
        if (reset) renderViewers({ state: "loading" });
        const more = $("[data-more-story-viewers]");
        if (more) more.disabled = true;
        try {
            const result = await api.getStoryViewers(getUser().id, item.id, { cursor: reset ? null : viewerCursor, limit: 50 });
            if (item !== viewersItem) return;
            item.loaded = true;
            item.failed = false;
            if (Number.isInteger(result.total_view_count)) item.totalViewCount = result.total_view_count;
            const seen = new Set(viewerRows.map((viewer) => String(viewer.user_id)));
            viewerRows.push(...(result.viewers || []).filter((viewer) => !seen.has(String(viewer.user_id))));
            viewerRows = viewerRows.slice(0, MAX_STORY_VIEWERS);
            viewerCursor = result.next_cursor || null;
            viewersLoading = false;
            renderViewers();
        } catch (error) {
            // Keep a loaded page usable; only an empty first page shows the error.
            if (reset || !viewerRows.length) {
                item.failed = true;
                renderViewers({ state: "error", message: userMessage(error, "Check your connection and try again.") });
            } else if (more) more.disabled = false;
        } finally {
            viewersLoading = false;
            if (item === viewersItem) renderViewersTitle();
        }
    }

    function viewerById(userId) {
        return viewerRows.find((viewer) => String(viewer.user_id) === String(userId)) || null;
    }

    // A viewer's …: Chat while Add has the bubble's place, then Report or Block them
    // (PersonActionsSheet's safety rows).
    async function viewerActions(userId) {
        const viewer = viewerById(userId);
        if (!viewer) return;
        haptic("light");
        let flows;
        try { flows = await import("../safety/index.js"); } catch (_) {
            return void showToast?.(SAFETY_FLOWS_UNAVAILABLE);
        }
        const firstName = viewer.first_name || displayName(viewer);
        const avatar = safeURL(viewer.profile_picture_url);
        const initial = displayName(viewer).slice(0, 1).toUpperCase();
        const bubble = [...viewersSheet.querySelectorAll("[data-message-viewer]")].find((button) => button.dataset.messageViewer === String(userId));
        const chats = bubble && !bubble.disabled && offersViewerAdd(userId) ? [{ value: "chat", label: "Chat", icon: "chat" }] : [];
        const choice = await storyOptionsSheet({
            title: displayName(viewer),
            avatar: avatar ? mediaImageMarkup(avatar, { initials: initial, loading: "eager" }) : `<span>${escapeHTML(initial)}</span>`,
            groups: [chats, PERSON_ROWS], escapeHTML,
        });
        if (choice === "chat") return void messageViewer(viewer.user_id, bubble);
        if (choice === "report") {
            const sent = await flows.reportPerson({
                api, viewerId: getUser().id, reportedUserId: viewer.user_id, firstName,
                photosEnabled: getConfig?.()?.enable_report_photos === true, userMessage,
            });
            if (sent) haptic("success");
        } else if (choice === "block") {
            if (!await confirmBlock(firstName)) return;
            try {
                await api.blockUser(getUser().id, viewer.user_id);
                haptic("success");
            } catch (error) {
                haptic("error");
                await alertSheet({ title: "Couldn't complete that", message: userMessage(error, "The user could not be blocked. Please try again.") });
            }
        }
    }

    // Closes a sheet and waits for its history entry to go, so what follows (a chat's
    // link) lands on the screen underneath and not on the entry being removed.
    async function leaveSheet(sheet, shut = () => sheet.close()) {
        if (!sheet.open) return;
        const tracked = Boolean(sheet.id) && history.state?.sheet === sheet.id;
        shut();
        if (tracked) await new Promise((resolve) => {
            addEventListener("popstate", resolve, { once: true });
            setTimeout(resolve, 800);
        });
    }

    async function messageViewer(userId, button) {
        if (!userId || button.disabled) return;
        for (const row of viewersSheet.querySelectorAll("[data-message-viewer]")) row.disabled = true;
        button.classList.add("opening");
        try {
            const created = await api.createChat(getUser().id, [userId], null);
            const chatId = created.chat?.id || created.id;
            if (!chatId) throw new Error("Couldn't open that chat.");
            haptic("medium");
            await leaveSheet(viewersSheet);
            await leaveSheet(dialog, close);
            const url = new URL(location.href);
            url.searchParams.set("chat", chatId);
            history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
            document.querySelector('.nav-item[data-panel="chats"]')?.click();
        } catch (error) {
            haptic("error");
            void alertSheet({ title: "Couldn't open chat", message: userMessage(error, "Please try again.") });
        } finally {
            button.classList.remove("opening");
            for (const row of viewersSheet.querySelectorAll("[data-message-viewer]")) row.disabled = false;
        }
    }

    // Wiring ----------------------------------------------------------------------------
    dialog.addEventListener("click", (event) => {
        const target = event.target.closest("button");
        if (!target) return;
        if (target.matches("[data-close-story]")) return close();
        if (target.matches("[data-next-story]")) return advance();
        if (target.matches("[data-previous-story]")) return retreat();
        if (target.matches("[data-story-next-person]")) return void adjacentAuthor("next");
        if (target.matches("[data-story-previous-person]")) return void adjacentAuthor("previous");
        if (target.matches("[data-story-options]")) return void openOptions();
        if (target.matches("[data-share-story]")) return void openStoryShare();
        if (target.matches("[data-story-viewers]")) return void showViewers();
        if (target.matches("[data-story-author-profile]")) {
            const author = currentAuthor();
            if (author && !author.is_owner) openPersonProfile(author);
            return;
        }
        if (target.matches("[data-story-tag]")) {
            const tag = currentItem()?.tags?.[Number(target.dataset.storyTag)];
            if (tag) openPersonProfile(tag);
            return;
        }
        if (target.matches("[data-story-unmute]")) {
            soundOn = true;
            video.muted = false;
            target.hidden = true;
            if (!isPaused()) void playVideo();
        }
    });
    dialog.addEventListener("keydown", (event) => {
        if (event.target.closest("input")) return;
        if (event.key === "ArrowRight") { event.preventDefault(); advance(); }
        if (event.key === "ArrowLeft") { event.preventDefault(); retreat(); }
    });
    $(".story-reply").addEventListener("submit", sendStoryReply);
    replyInput.addEventListener("input", updateReplyButton);
    // The keyboard moves the reply bar, never the picture (it ignores the keyboard on iOS).
    let mediaRelease = null;
    replyInput.addEventListener("focus", () => {
        clearTimeout(mediaRelease);
        if (!mediaStage.classList.contains("held")) setRuntimeStyles(mediaStage, { height: `${mediaStage.clientHeight}px` });
        mediaStage.classList.add("held");
        setPaused("reply", true);
    });
    replyInput.addEventListener("blur", () => {
        setPaused("reply", false);
        clearTimeout(mediaRelease);
        mediaRelease = setTimeout(() => {
            mediaStage.classList.remove("held");
            setRuntimeStyles(mediaStage, { height: null });
        }, 400);
    });
    document.addEventListener("visibilitychange", () => setPaused("hidden", document.hidden));

    viewersSheet.addEventListener("click", (event) => {
        const target = event.target.closest("button");
        if (target?.matches("[data-close-story-viewers]")) return viewersSheet.close();
        if (target?.matches("[data-more-story-viewers]")) return void loadViewers();
        if (target?.matches("[data-retry-story-viewers]")) return void loadViewers({ reset: true });
        if (target?.matches("[data-message-viewer]")) return void messageViewer(target.dataset.messageViewer, target);
        if (target?.matches("[data-viewer-more]")) return void viewerActions(target.dataset.viewerMore);
        if (target?.matches("[data-viewer-profile]")) {
            const viewer = viewerById(target.dataset.viewerProfile);
            if (!viewer || !openProfile) return;
            // The profile is a page screen: the sheet (and the Story under it) step aside.
            viewersSheet.close();
            if (dialog.open) openPersonProfile(viewer);
            else void openProfile(viewer);
            return;
        }
        if (event.target === viewersSheet) viewersSheet.close();
    });
    viewersSheet.addEventListener("close", () => {
        viewersObserver?.disconnect();
        viewerAdds?.life.abort();
        viewerAdds = null;
        viewersItem = null;
        setPaused("viewers", false);
    });
    shareSheet.querySelector("form").addEventListener("submit", sendSharedStory);
    shareSheet.addEventListener("click", (event) => {
        if (event.target.closest("[data-close-story-share]")) shareSheet.close();
        else if (event.target === shareSheet && !sharing) shareSheet.close();
    });
    shareSheet.addEventListener("cancel", (event) => { if (sharing) event.preventDefault(); });
    shareSheet.addEventListener("close", () => {
        shareRead?.controller.abort();
        shareRead = null;
        sharing = false;
        sharePeople = [];
        $(".story-share-people").replaceChildren();
        shareItem = null;
        setPaused("share", false);
    });
    $(".story-share-search").addEventListener("input", () => {
        shareLimit = SHARE_PAGE;
        $(".story-share-people").scrollTop = 0;
        renderSharePeople();
    });
    $(".story-share-people").addEventListener("click", (event) => {
        if (!event.target.closest("[data-more-story-people]")) return;
        shareLimit += SHARE_PAGE;
        renderSharePeople();
    });
    $(".story-share-people").addEventListener("change", updateShareSelection);

    return {
        /** Opens at an author, at their first unseen item (or a given item). */
        open(nextAuthors, nextAuthorIndex, nextItemIndex = null, { awaitsMore: more = false } = {}) {
            if (!receipts?.current()) receipts = createStoryViewReceipts({ api, getUser, getConfig, onViewed });
            awaitsMore = more;
            authors = nextAuthors.filter((author) => author.items?.length);
            const target = nextAuthors[nextAuthorIndex];
            authorIndex = Math.max(0, authors.indexOf(target));
            itemIndex = nextItemIndex ?? firstUnviewedIndex(authors[authorIndex]);
            pauseReasons.delete("hidden");
            show();
        },
        rebase,
        showViewers,
        showViewersFor,
        resetForAccount() {
            if (shareSheet.open) shareSheet.close();
            storyDeliveryIntents.clear();
            receipts?.reset();
            receipts = null;
            close();
        },
        isOpen: () => dialog.open || suspended,
        close,
    };
}
