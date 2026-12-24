// A For You post's comments on the web, as on the iPhone (six7 ios
// Views/Feed/ForYou/ForYouCommentsSheet.swift, ForYouCommentRow.swift,
// ForYouCommentThreadToggle.swift, ForYouCommentsListStatus.swift,
// ForYouFlaggedCommentsSection.swift, CommentNudgeCard.swift,
// SupportResourcesCard.swift, Views/Feed/CommentActions.swift). Loaded on
// demand when the rail's comment button is tapped; the state is
// comments-model.js.
//
// The panel slides up over the post with the title, the close button, the comments, and
// the composer at the bottom; typing raises it with the keyboard
// (ForYouCommentsLayout: 62% of the window, at least 240 px; typing leaves
// the post a band of a fifth of the window, 150 to 180 px).

import { readVideoReplies, readVideoReplyEntry, videoRepliesEnabled, videoReplyError } from "./video-replies.js";
import { BLOCK_CHANGE_EVENT } from "../api.js";
import { alertSheet } from "../ui-dialogs.js";
import { clearRuntimeStyles, setRuntimeStyles } from "../runtime-style.js";
import { SAFETY_FLOWS_UNAVAILABLE } from "../safety/person-safety.js";
import { createCommentsAPI } from "./comments-api.js";
import {
    CommentsModel, FlaggedModel, GIFS, IMAGES, MAX_CHARACTERS, NOTICES, NUDGE, commentActions, commentLinks, deleteMessage, graphemeCount,
    handleOf, insertMention, isMine, isProfileAuthor, isReply, reviewLine, rowId, threadToggleText, typedHandle,
} from "./comments-model.js";
import { likeHeart, likeTick, rollCount } from "./heart-motion.js";
import { compactTime, formatShort } from "./model.js";
import { PROFILES_CHANGED, requireForYouProfile } from "./profile-gate.js";
import { onReplyAccess, replyNow } from "./reply-access.js";
import { showSupportCard } from "./support.js";
import { photoAnswered, photoPlace } from "./photos.js";
import { CREATOR_MARK, ICONS, SCHOOL_MARK, avatarMarkup, esc } from "./view.js";

/** ForYouMentionSuggestions: the pause before asking, and how many come back. */
const MENTION_DEBOUNCE_MS = 250;
const MENTION_LIMIT = 5;
const MENTION_ROW = 44;
// The iPhone's quick reactions (ForYouCommentsSheet.quickReactions), as escapes: they go into the draft as text.
const QUICK_REACTIONS = ["\u2764\uFE0F", "\u{1F602}", "\u{1F525}", "\u{1F60D}", "\u{1F44F}", "\u{1F62E}", "\u{1F622}", "\u{1F64C}"];
const LONG_PRESS_MS = 500;
/** ForYouProfileBlockModel.confirmMessage (mode .profile). */
const BLOCK_MESSAGE = "This hides this account's For You profiles from you and yours from them and removes your For You follows. It doesn't block their main account or change main-profile friendships or chats. You can undo this in For You profiles.";

const SVG = (body, viewBox = "0 0 24 24") => `<svg class="fy-icon" viewBox="${viewBox}" aria-hidden="true" focusable="false">${body}</svg>`;
const GLYPHS = {
    // SF Symbols, drawn to match: bubble.left.and.bubble.right, eye.slash, arrow.up.circle.fill, heart, ellipsis, text.bubble, wifi.exclamationmark.
    bubbles: SVG('<path d="M3 5.5A2.5 2.5 0 0 1 5.5 3h8A2.5 2.5 0 0 1 16 5.5v5a2.5 2.5 0 0 1-2.5 2.5H8l-3.5 3v-3.2A2.5 2.5 0 0 1 3 10.5v-5Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M18 8h.5A2.5 2.5 0 0 1 21 10.5v5a2.5 2.5 0 0 1-1.5 2.3V21L16 18h-5.5A2.5 2.5 0 0 1 8 15.5V15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'),
    eyeSlash: SVG('<path d="M3 3l18 18M10.6 5.6A9.7 9.7 0 0 1 12 5.5c4.6 0 8.3 3.3 9.5 6.5a11 11 0 0 1-2.6 3.8M6.2 7.4A11 11 0 0 0 2.5 12c1.2 3.2 4.9 6.5 9.5 6.5 1.5 0 2.9-.3 4.1-.9M9.9 10a3 3 0 0 0 4.1 4.1" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>'),
    eye: SVG('<path d="M12 5.5c4.6 0 8.3 3.3 9.5 6.5-1.2 3.2-4.9 6.5-9.5 6.5S3.7 15.2 2.5 12C3.7 8.8 7.4 5.5 12 5.5Z" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="12" cy="12" r="3" fill="currentColor"/>'),
    send: SVG('<circle cx="12" cy="12" r="11" fill="var(--fy-c-send, #2ec4b6)"/><path d="M12 17V7.5M7.8 11.5 12 7.3l4.2 4.2" fill="none" stroke="#000" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'),
    heartLine: SVG('<path d="M12 20.3 10.8 19.2C6 14.9 3 12.2 3 8.8 3 6.1 5.1 4 7.7 4c1.6 0 3.2.8 4.3 2 1.1-1.2 2.7-2 4.3-2C18.9 4 21 6.1 21 8.8c0 3.4-3 6.1-7.8 10.4L12 20.3Z" fill="none" stroke="currentColor" stroke-width="2"/>'),
    ellipsis: SVG('<circle cx="5.5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="18.5" cy="12" r="1.7" fill="currentColor"/>'),
    textBubble: SVG('<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5v-8Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M8 8h8M8 11.5h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'),
    wifiWarn: SVG('<path d="M2.5 9a14 14 0 0 1 15-2.8M5.5 12.3a9.5 9.5 0 0 1 9.5-2.2M8.7 15.6a5 5 0 0 1 4.3-1.3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="11" cy="19" r="1.4" fill="currentColor"/><path d="M20 10v6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="20" cy="19.2" r="1.3" fill="currentColor"/>'),
    // arrowtriangle.right.fill: "@a \u25B8 @b" in a reply to a reply.
    triangle: SVG('<path d="M7 4.5v15L19.5 12 7 4.5Z" fill="currentColor"/>'),
    check: SVG('<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m7.5 12.3 3 3 6-6.3" fill="none" stroke="var(--fy-c-surface, #fff)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'),
    alert: SVG('<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 7v6" stroke="var(--fy-c-surface, #fff)" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="16.6" r="1.4" fill="var(--fy-c-surface, #fff)"/>'),
    hand: SVG('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5V4a1.5 1.5 0 0 1 3 0v7m0-6a1.5 1.5 0 0 1 3 0v7m0-4a1.5 1.5 0 0 1 3 0v5c0 4.4-3.1 8-7.5 8-3 0-4.8-1.4-6.3-3.6L3.4 13a1.6 1.6 0 0 1 2.6-1.8L8 14" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>'),
    trash: SVG('<path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
    photo: SVG('<rect x="3" y="5" width="18" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="8.5" cy="10" r="1.7" fill="currentColor"/><path d="m4 17 5-5 3.5 3.5L15 13l5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>'),
    smile: SVG('<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="9" cy="10" r="1.2" fill="currentColor"/><circle cx="15" cy="10" r="1.2" fill="currentColor"/><path d="M8.3 14.2a4.4 4.4 0 0 0 7.4 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'),
    smileFilled: SVG('<circle cx="12" cy="12" r="9.8" fill="currentColor"/><circle cx="9" cy="10" r="1.3" fill="var(--fy-c-surface, #fff)"/><circle cx="15" cy="10" r="1.3" fill="var(--fy-c-surface, #fff)"/><path d="M8.3 14.2a4.4 4.4 0 0 0 7.4 0" fill="none" stroke="var(--fy-c-surface, #fff)" stroke-width="1.8" stroke-linecap="round"/>'),
    videoPlus: SVG('<rect x="2.5" y="6" width="13" height="12" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m15.5 10.5 5-3v9l-5-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 9.5v5M6.5 12h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'),
    xmarkCircle: SVG('<circle cx="12" cy="12" r="10" fill="rgba(0,0,0,.6)"/><path d="m8.5 8.5 7 7m0-7-7 7" stroke="#fff" stroke-width="2" stroke-linecap="round"/>'),
    search: SVG('<circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" stroke-width="2"/><path d="m15 15 5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
};
/** SchoolEmailBadgeMark (.verified): a book with mint pages and a check, in dark teal. */

/**
 * A media address that may reach `src`: https, this page's own origin (the
 * app's and the localhost demo's files), or a photo this sheet made (blob:,
 * only with `allowBlob`). Anything else (http elsewhere, javascript:, data:) is dropped.
 */
function safeSrc(value, { allowBlob = false } = {}) {
    if (!value) return "";
    try {
        const url = new URL(String(value), location.href);
        if (url.protocol === "https:" || url.origin === location.origin) return url.href;
        if (allowBlob && url.protocol === "blob:") return url.href;
    } catch (_) { /* not an address */ }
    return "";
}

/** The next history step (app.js's Back handling), or a moment when none comes. */
function nextHistoryStep(ms = 350) {
    return new Promise((resolve) => {
        const done = () => { clearTimeout(timer); removeEventListener("popstate", done); setTimeout(resolve, 0); };
        const timer = setTimeout(done, ms);
        addEventListener("popstate", done, { once: true });
    });
}

function ensureStylesheet() {
    const existing = document.querySelector("link[data-for-you-comments-styles]");
    if (existing) return existing.sheet ? Promise.resolve() : new Promise((resolve) => existing.addEventListener("load", resolve, { once: true }));
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./comments.css", import.meta.url).href;
    link.dataset.forYouCommentsStyles = "";
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return loaded;
}

// Report reasons and the action card (the app's shared safety sheets),
// loaded when a menu opens. Offline, they can't load: say so, never a silent tap.
async function safetyFlows(notify) {
    try {
        return await import("../safety/index.js");
    } catch (_) {
        notify({ kind: "failed", title: SAFETY_FLOWS_UNAVAILABLE });
        return null;
    }
}

/**
 * Opens the comments over the post. Resolves when they close.
 * @param {object} options
 * @param {object} options.post
 * @param {object} options.api for-you/api.js (its `request` and `userId`)
 * @param {() => object|null} options.selection the viewer's For You profile selection
 * @param {() => object|null} [options.config] the signed-in /config
 * @param {object} [options.mediaKeys] contract.js createMediaKeys()
 * @param {(delta: number) => void} [options.onCountChange] the rail's count
 * @param {(identityId: string) => void} [options.onBlocked] For You drops the profile's posts
 * @param {(owner: object, commentId: string) => Promise<void>} [options.openProfile]
 * @param {((tag: string) => void) | null} [options.openTag] a `#tag`'s page; null leaves tags as text (no tag page here)
 * @param {(covered: number|null) => void} [options.stage] the post shrinks into the room above the comments
 * @param {object} [options.postContext] handed to post.js's openPostFlow for Reply with video
 * @param {() => Promise<{ openPostFlow: Function, canReplyWithVideo: Function }>} [options.loadPostFlow] post.js, loaded on demand
 * @param {(run: () => Promise<*>) => Promise<*>} [options.openRecorder] runs the recorder with the video under it stopped
 * @param {{ commentId?: string, rootCommentId?: string }} [options.focus] a notification's comment (a push: its thread open, scrolled to it)
 */
export async function openForYouComments({
    post, api, selection, config = () => null, mediaKeys = null, onCountChange = () => {}, onBlocked = () => {},
    openProfile = null, focus = null, stage = () => {}, openTag = null, postContext = null, loadPostFlow = null, openRecorder = (run) => run(),
}) {
    await ensureStylesheet();
    const userId = String(api.userId());
    // Reads and writes ask for images and GIFs together: the web draws both (else the server writes a line into the text).
    const data = createCommentsAPI({ request: api.request, getUserId: api.userId, media: () => true });
    // The server's switches (/config): photo and sticker comments, and GIPHY GIFs.
    const imagesOn = () => config()?.for_you_comment_images_enabled === true;
    const stickersOn = () => imagesOn() && config()?.for_you_comment_user_stickers_enabled !== false;
    const gifsOn = () => config()?.for_you_giphy_gifs_enabled === true;
    const mode = () => selection()?.for_you_mode || "profile";
    const canInteract = () => mode() === "profile";
    // ForYouActionPolicy.commentNeedsProfile: profiles on, and this account uses them.
    const requiresProfile = () => config()?.posting_identities_enabled !== false && canInteract();

    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet fy-sheet fy-comments-sheet";
    dialog.setAttribute("aria-labelledby", "fyCommentsTitle");
    dialog.innerHTML = `<div class="fy-c-panel">
        <header class="fy-c-header" data-c-drag>
            <span class="fy-grabber" aria-hidden="true"></span>
            <h2 id="fyCommentsTitle" data-c-title>Comments</h2>
            <button class="fy-icon-button fy-c-close" type="button" data-c-close aria-label="Close comments">${ICONS.close}</button>
        </header>
        <div class="fy-c-body">
            <div class="fy-c-scroll" data-c-scroll>
                <section data-c-videos hidden></section>
                <div data-c-focus-notice></div>
                <div class="fy-c-list" data-c-list></div>
                <div data-c-flagged></div>
            </div>
            <div class="fy-c-status" data-c-status></div>
            <div class="fy-c-toast-host" data-c-toast aria-live="polite"></div>
            <div class="fy-c-gif-picker" data-c-gif-picker hidden></div>
            <div class="fy-c-mentions" data-c-mentions hidden></div>
            <div class="fy-c-nudge-host" data-c-nudge></div>
        </div>
        <div class="fy-c-composer" data-c-composer>
            <p class="fy-c-composer-line" data-c-watch hidden>You can read comments. Your account can’t comment on For You.</p>
            <p class="fy-c-composer-line" data-c-refusal hidden></p>
            <div data-c-compose hidden>
                <p class="fy-c-owner-off" data-c-owner-off hidden>Comments are off for others. Turn them on in ⋯ on your post.</p>
                <div class="fy-c-profile-row" data-c-profile-row hidden></div>
                <div class="fy-c-replying" data-c-replying hidden>
                    <span data-c-replying-text></span>
                    <button class="fy-c-cancel-reply" type="button" data-c-cancel-reply aria-label="Cancel reply">${ICONS.close}</button>
                </div>
                <div class="fy-c-trays" data-c-trays></div>
                <div class="fy-c-reactions" data-c-reactions>${QUICK_REACTIONS.map((emoji) => `<button type="button" data-haptic="selection" data-c-emoji="${emoji}" aria-label="Add ${emoji}">${emoji}</button>`).join("")}</div>
                <form class="fy-c-field-row" data-c-form>
                    <span class="fy-c-tools" data-c-tools></span>
                    <div class="fy-c-field">
                        <input class="fy-c-file" type="file" accept="image/*" data-c-photo-input tabindex="-1" aria-hidden="true">
                        <textarea rows="1" data-c-draft enterkeyhint="send" aria-label="Add a comment…" placeholder="Add a comment…"></textarea>
                        <span class="fy-c-counter" data-c-counter hidden></span>
                    </div>
                    <button class="fy-c-send" type="submit" data-c-send aria-label="Send comment" hidden>${GLYPHS.send}</button>
                </form>
            </div>
        </div>
    </div>`;

    const $ = (selector) => dialog.querySelector(selector);
    const scroller = $("[data-c-scroll]");
    const listHost = $("[data-c-list]");
    const draftField = $("[data-c-draft]");
    let closing = false;
    let suspended = false;
    let profileState = { needsProfile: false, loadFailed: false };
    let flagged = null;
    let menuOpen = false;
    const groupCache = new Map();

    const model = new CommentsModel({
        userId, post, data, onCountChange, onBlocked,
        canWriteLike: () => String(api.userId()) === userId && canInteract() && (selection()?.identity_id || userId),
        onChange: () => schedule(),
    });

    function notify(notice) {
        model.notice = notice;
        schedule();
    }

    // ---- drawing ------------------------------------------------------------------
    let frame = 0;
    let ownLike = null;
    function schedule() {
        if (frame || closing) return;
        frame = requestAnimationFrame(() => { frame = 0; render(); });
    }

    function authorAttrs(comment) {
        // A For You profile's comment opens it; a main author's opens nothing.
        return isProfileAuthor(comment) && !isMine(comment, userId) && openProfile && !comment._pending ? "data-c-author" : null;
    }

    function actionsFor(comment) {
        if (comment._pending) return [];
        const mine = isMine(comment, userId);
        return commentActions({
            mine, canReply: model.canComment && canInteract() && !comment.held,
            hasText: Boolean(comment.body), canDelete: Boolean(comment.can_delete),
            blockName: isProfileAuthor(comment) ? handleOf(comment.author) : null,
            canVideoReply: model.canComment && canInteract() && !comment.held && videoReplyOn(comment),
        });
    }

    // A comment's reply permissions are independent of the post's reply strip.
    const viewer = api.shareSession(api.account());
    const actor = selection()?.identity_id;
    const alive = new AbortController();
    const currentProfile = () => !closing && !alive.signal.aborted && viewer() && actor && actor === selection()?.identity_id && canInteract();
    // Retire the entire permission snapshot, even if the first profile is selected again.
    addEventListener(PROFILES_CHANGED, () => {
        if (!actor || currentProfile()) return;
        alive.abort();
        clearTimeout(expiryTimer);
        videos.posts = [];
        schedule();
    }, { signal: alive.signal });
    addEventListener("valid:config-refreshed", schedule, { signal: alive.signal });
    photoPlace(dialog, async wanted => {
        const ids = new Map([...wanted].map(person => [person.id, person]));
        if (!model.comments.some(({ author }) => ids.has(author?.user_id))) return;
        for (const { author } of (await data.comments(post.id))?.comments || []) {
            photoAnswered(author);
            wanted.delete(ids.get(author?.user_id));
        }
    }, alive.signal);
    const postRepliesOn = () => currentProfile() && videoRepliesEnabled({ post, selection, config });
    const videos = { posts: [], seen: new Set(), cursor: null, loading: false, failed: false, allowed: false, left: false };
    let expiryTimer, posting, opening = false;
    const postCamera = () => posting && postRepliesOn() && videos.allowed && model.canComment;
    function videoReplyOn(comment) {
        return posting && currentProfile() && comment?.can_video_reply === true && !comment._pending && !comment.held;
    }
    async function checkVideoReplies() {
        if (!loadPostFlow || !currentProfile()) return;
        try {
            const module = await loadPostFlow();
            if (await module.canReplyWithVideo(postContext) && currentProfile()) posting = module.openPostFlow;
        } catch { /* Text comments still work without a recorder. */ }
        schedule();
    }

    async function loadVideos(cursor = null) {
        if (videos.loading || !postRepliesOn()) return;
        videos.loading = true;
        schedule();
        try {
            let page;
            try {
                page = await readVideoReplies({ api, post, cursor, signal: alive.signal });
            } catch (error) {
                if (!cursor || error?.status !== 400 || !postRepliesOn()) throw error;
                // The server discarded the cursor. Replace, never append to, the stale page.
                cursor = null;
                page = await readVideoReplies({ api, post, signal: alive.signal });
            }
            if (!postRepliesOn()) return;
            if (!cursor) videos.seen.clear();
            videos.seen.add(cursor);
            videos.cursor = videos.seen.has(page.next_cursor) ? null : page.next_cursor;
            videos.allowed = page.can_reply_with_video;
            videos.failed = false;
            const items = new Map((cursor && (page.posts.length || videos.allowed) ? videos.posts : []).map(p => [p.id, p]));
            for (const item of page.posts) {
                if (postContext.hooks.denies(item)) continue;
                const media = item.media?.[0];
                let src = safeSrc(media?.thumbnail_url);
                if (src && mediaKeys?.handHeaders(src, media.request_headers) === false) src = "";
                const { username, user_id, identity_kind } = item.owner || {};
                items.set(item.id, { id: item.id, owner: { user_id, identity_kind }, username, src, expires: item.reply_access_expires_at * 1000 });
            }
            await mediaKeys?.ready();
            if (!postRepliesOn()) return;
            videos.posts = Array.from(items.values());
            expireVideos();
        } catch (error) {
            if ([401, 403, 404, 410].includes(error?.status)) {
                videos.posts = [];
                videos.allowed = false;
                videos.cursor = null;
            }
            videos.failed = true;
        } finally {
            videos.loading = false;
            schedule();
        }
    }
    onReplyAccess((fresh) => {
        expireVideos();
        // Back in the app: the strip it left is read again.
        if (!fresh || !videos.left || document.hidden) return;
        videos.left = false;
        void loadVideos();
    }, { signal: alive.signal });
    function expireVideos() {
        clearTimeout(expiryTimer);
        if (closing) return;
        const now = document.hidden ? Infinity : replyNow();
        const live = videos.posts.filter(item => !item.expires || item.expires > now);
        if (live.length !== videos.posts.length) {
            videos.left ||= document.hidden;
            videos.posts = live;
            // Now, not in the next frame: a page out of sight has none.
            renderVideos();
        }
        const until = Math.min(...videos.posts.map(item => item.expires || Infinity));
        // Once a second: a computer that slept runs its timers late.
        if (Number.isFinite(until)) expiryTimer = setTimeout(expireVideos, Math.min(until - now, 1000));
    }
    function renderVideos() {
        const host = $("[data-c-videos]");
        videos.posts = videos.posts.filter(p => !postContext?.hooks.denies?.(p));
        host.hidden = !postRepliesOn() || !videos.posts.length;
        if (host.hidden) { host.replaceChildren(); delete host.dataset.key; return; }
        const key = JSON.stringify([videos.posts.map(p => p.id), videos.cursor, videos.failed, videos.loading, Boolean(postCamera())]);
        if (host.dataset.key === key) return;
        host.dataset.key = key;
        const offset = host.querySelector(".fy-c-films")?.scrollLeft || 0;
        const tiles = videos.posts.map(item => `<button type="button" data-haptic="selection" data-c-watch-video="${esc(item.id)}" aria-label="Watch reply${item.username ? " by @" + esc(item.username) : ""}">
            ${item.src ? `<img src="${esc(item.src)}" alt="" loading="lazy" decoding="async">` : ""}
            ${ICONS.play}${item.username ? `<span>@${esc(item.username)}</span>` : ""}</button>`);
        if (postCamera()) tiles.push(`<button type="button" data-haptic="selection" data-c-video-reply="" aria-label="Reply with video">${GLYPHS.videoPlus}</button>`);
        host.innerHTML = `<div class="fy-c-film-head"><strong>${post.kind === "video" ? "Replies to this video" : "Replies to this post"}</strong>
            ${videos.cursor ? `<button type="button" data-c-more-videos ${videos.loading ? "disabled" : ""}>${videos.failed ? "Try again" : "More replies"}</button>` : ""}</div>
            <div class="fy-c-films">${tiles.join("")}</div>`;
        host.lastElementChild.scrollLeft = offset;
    }
    function watchChip(comment) {
        const ids = comment.video_reply_post_ids;
        if (!currentProfile() || comment.held || !Array.isArray(ids) || !ids[0] || postContext?.hooks.denies?.({ id: ids[0] })) return "";
        return `<button type="button" class="fy-c-watch-chip" data-haptic="selection" data-c-watch-video="${esc(ids[0])}">${ICONS.play}${ids.length > 1 ? "Watch latest reply" : "Watch reply"}</button>`;
    }
    async function replyWithVideo(commentId) {
        const comment = commentId ? model.find(commentId) : null;
        const allowed = () => model.canComment && (commentId ? comment && videoReplyOn(comment) && model.find(commentId) === comment : postCamera());
        if (opening || !allowed()) return;
        opening = true;
        try {
            if (await postContext.hooks.actorCheck(true) === false || !allowed()) return;
            if (!dialog.open) return;
            const entry = await readVideoReplyEntry({ api, post, comment, signal: alive.signal });
            if (allowed() && dialog.open) await overComments(() => allowed() && openRecorder(() => posting(postContext, { entry })));
        } catch (error) {
            if (currentProfile()) notify({ kind: "failed", title: videoReplyError(error, comment) });
        } finally { opening = false; }
    }

    function rowMarkup(comment) {
        const reply = isReply(comment);
        const author = comment.author || {};
        const handle = handleOf(author);
        const opens = authorAttrs(comment);
        const actions = actionsFor(comment);
        const hold = actions.length ? ` data-c-press="${esc(comment.id)}"` : "";
        const avatar = avatarMarkup(author, { size: "comment" });
        const authorButton = (inner, className) => (opens
            ? `<button class="${className}" type="button" ${opens} data-c-id="${esc(comment.id)}" aria-label="${esc(handle)}" aria-description="Opens their For You profile">${inner}</button>`
            : `<span class="${className}">${inner}</span>`);
        const canTextReply = !comment.held && !comment.review && model.canComment && canInteract();
        const liked = Boolean(comment.liked);
        const likeCount = Number(comment.like_count) || 0;
        const likeLabel = !canInteract() ? "Comment likes" : liked ? "Unlike comment" : "Like comment";
        let held = "";
        if (comment.held && !comment.review) held = `<p class="fy-c-held">${GLYPHS.eyeSlash}<span>Only you can see this</span></p>`;
        else if (comment.review) {
            held = `<p class="fy-c-held">${GLYPHS.eyeSlash}<span>${esc(reviewLine(comment.review))}</span>${comment.review === "available" ? `<button class="fy-c-ask-review" type="button" data-c-ask-review="${esc(comment.id)}">Ask for a review</button>` : ""}</p>`;
        }
        return `<article class="fy-c-row${reply ? " is-reply" : ""}${String(model.focusedCommentId) === String(comment.id) ? " is-focused" : ""}${model.pendingActions.has(String(comment.id)) ? " is-busy" : ""}" data-c-row="${esc(comment.id)}" data-c-rowid="${esc(rowId(comment))}">
            ${authorButton(avatar, "fy-c-avatar")}
            <div class="fy-c-main">
                <p class="fy-c-meta">
                    ${authorButton(`<span class="fy-c-handle-text">${esc(handle)}</span>`, "fy-c-handle")}
                    ${author.creator_badge ? CREATOR_MARK : ""}${author.school_email_verified ? SCHOOL_MARK : ""}
                    ${comment.reply_to_username ? `<span class="fy-c-whom"><i aria-hidden="true">${GLYPHS.triangle}</i>@${esc(comment.reply_to_username)}</span>` : ""}
                    ${comment.by_post_owner ? `<span class="fy-c-creator">Creator</span>` : ""}
                    ${comment._pending ? `<span class="fy-c-time" data-c-posting>Posting…</span>` : `<time class="fy-c-time" datetime="${esc(comment.created_at)}">${esc(compactTime(comment.created_at))}</time>`}
                    ${actions.length ? `<button class="fy-c-more" type="button" data-c-menu="${esc(comment.id)}" aria-label="Comment actions" aria-haspopup="dialog">${GLYPHS.ellipsis}</button>` : ""}
                </p>
                ${comment.body ? `<p class="fy-c-text"${hold}>${bodyMarkup(comment)}</p>` : ""}
                ${mediaMarkup(comment, hold)}
                ${watchChip(comment)}
                ${held}
                ${canTextReply ? `<button class="fy-c-reply" type="button" data-c-reply="${esc(comment.id)}"${comment._pending ? " disabled" : ""}>Reply</button>` : ""}
            </div>
            <button class="fy-c-like${liked ? " is-liked" : ""}" type="button" data-haptic="manual" data-c-like="${esc(comment.id)}" aria-label="${likeLabel}" aria-description="${likeCount} likes"${comment.held || comment._pending || !canInteract() ? " disabled" : ""}>${liked ? ICONS.heart : GLYPHS.heartLine}${likeCount > 0 ? `<span class="fy-c-count"><span>${formatShort(likeCount)}</span></span>` : ""}</button>
        </article>`;
    }

    /**
     * ForYouCommentImageView, ForYouCommentGifView: a comment's photo or sticker
     * (180 px long side, a photo rounded, a sticker as it is), the photo from
     * this device while it posts, a GIF's loop (the list's most visible one
     * plays; the others show their still); a line when this viewer isn't shown it.
     */
    function mediaMarkup(comment, hold) {
        const fit = (width, height) => {
            const ratio = width > 0 && height > 0 ? width / height : 1;
            return ratio >= 1 ? [180, Math.round(180 / ratio)] : [Math.round(180 * ratio), 180];
        };
        if (comment._localImage) {
            const [w, h] = fit(comment._localImage.width, comment._localImage.height);
            const local = safeSrc(comment._localImage.url, { allowBlob: true });
            return local ? `<img class="fy-c-image" src="${esc(local)}" alt="" width="${w}" height="${h}">` : "";
        }
        if (safeSrc(comment.image?.thumb_url || comment.image?.url)) {
            const image = comment.image;
            const sticker = image.kind === "sticker";
            const [w, h] = fit(image.width, image.height);
            return `<button class="fy-c-image-button${sticker ? " is-sticker" : ""}" type="button" data-c-image="${esc(comment.id)}"${hold} aria-label="${sticker ? "Sticker" : "Photo"}">
                <img class="fy-c-image" src="${esc(safeSrc(image.thumb_url || image.url))}" alt="" width="${w}" height="${h}" loading="lazy" decoding="async"></button>`;
        }
        if (comment.image_hidden) return `<p class="fy-c-media-gone">${GLYPHS.photo}<span>Image unavailable</span></p>`;
        if (safeSrc(comment.gif?.small_mp4_url || comment.gif?.mp4_url)) {
            const gif = comment.gif;
            const [w, h] = fit(gif.small_width || gif.width, gif.small_height || gif.height);
            return `<video class="fy-c-gif" data-c-gif${hold} muted playsinline loop preload="none" disablepictureinpicture width="${w}" height="${h}"
                poster="${esc(safeSrc(gif.still_url))}" src="${esc(safeSrc(gif.small_mp4_url || gif.mp4_url))}" aria-label="${esc(gif.title || "GIF")}"></video>`;
        }
        if (comment.gif_unavailable) return `<p class="fy-c-media-gone">${GLYPHS.photo}<span>GIF unavailable</span></p>`;
        return "";
    }

    /**
     * ForYouCommentText: resolved `@handles` link to their For You profiles
     * (bold, in the link colour), and where tags open, each `#tag` the server
     * would store. A mention opens only with a For You profile (ForYouCommentLink).
     */
    function bodyMarkup(comment) {
        const body = String(comment.body || "");
        const spans = commentLinks(body, comment.mentions, { tags: Boolean(openTag) });
        if (!spans.length) return esc(body);
        let html = "", at = 0;
        for (const span of spans) {
            html += esc(body.slice(at, span.start));
            const words = esc(body.slice(span.start, span.end));
            if (span.kind === "mention") {
                html += canInteract() && openProfile
                    ? `<button class="fy-c-link" type="button" data-haptic="selection" data-c-mention="${esc(span.identityId)}" data-c-handle="${esc(body.slice(span.start + 1, span.end))}">${words}</button>`
                    : `<strong class="fy-c-link">${words}</strong>`;
            } else {
                html += `<button class="fy-c-link" type="button" data-haptic="selection" data-c-tag="${esc(span.tag)}">${words}</button>`;
            }
            at = span.end;
        }
        return html + esc(body.slice(at));
    }

    function groupMarkup(comment) {
        const replies = model.shownReplies(comment);
        const hidden = model.hiddenReplyCount(comment);
        const open = replies.length > 0;
        const loading = model.loadingReplies.has(String(comment.id));
        const toggle = hidden > 0 || open
            ? `<div class="fy-c-thread-toggle">
                ${hidden > 0 ? `<button type="button" data-c-replies="${esc(comment.id)}"><i class="fy-c-rule" aria-hidden="true"></i>${esc(threadToggleText(hidden, open))}${loading ? `<span class="fy-c-mini-spinner" aria-hidden="true"></span>` : ""}</button>` : ""}
                ${open ? `<button type="button" data-c-hide-replies="${esc(comment.id)}">${hidden > 0 ? "Hide" : "Hide replies"}</button>` : ""}
            </div>`
            : "";
        return `${rowMarkup(comment)}${replies.length ? `<div class="fy-c-replies">${replies.map(rowMarkup).join("")}</div>` : ""}${toggle}`;
    }

    function holdsTaps() {}

    function renderList() {
        const seen = new Set();
        let previous = null;
        for (const comment of model.comments) {
            const key = rowId(comment);
            seen.add(key);
            const html = groupMarkup(comment);
            let entry = groupCache.get(key);
            if (!entry) {
                const node = document.createElement("section");
                node.className = "fy-c-thread";
                node.dataset.cThread = key;
                node.dataset.cId = String(comment.id);
                entry = { node, html: null };
                groupCache.set(key, entry);
                pager.observe(node);
            }
            if (entry.html !== html) {
                entry.node.innerHTML = html;
                entry.html = html;
                // A touch on the words stays on them (a phone's touch adjustment
                // otherwise hands it to Reply or ⋯ nearby): the words take taps.
                for (const text of entry.node.querySelectorAll("[data-c-press]")) text.addEventListener("click", holdsTaps);
                watchGifs(entry.node);
            }
            entry.node.dataset.cId = String(comment.id);
            const expected = previous ? previous.nextSibling : listHost.firstChild;
            if (expected !== entry.node) listHost.insertBefore(entry.node, expected);
            previous = entry.node;
        }
        for (const [key, entry] of groupCache) {
            if (seen.has(key)) continue;
            pager.unobserve(entry.node);
            entry.node.remove();
            groupCache.delete(key);
        }
    }

    function renderStatus() {
        const status = $("[data-c-status]");
        let html = "";
        if (!model.loadedOnce) {
            html = `<span class="fy-spinner fy-spinner-dark" role="status" aria-label="Loading comments"></span>`;
        } else if (model.loadFailed) {
            html = `<div class="fy-c-failed"><strong>Couldn't load comments</strong><button type="button" data-c-retry>Try again</button></div>`;
        } else if (!model.comments.length && !flagged?.isAvailable) {
            html = `<div class="fy-c-empty">${GLYPHS.bubbles}<strong>No comments yet</strong><span>${esc(model.canComment ? "Be the first to say something nice." : model.refusal || "")}</span></div>`;
        }
        if (status.dataset.html !== html) {
            status.innerHTML = html;
            status.dataset.html = html;
        }
        status.hidden = !html;
        status.classList.toggle("is-interactive", model.loadFailed);
    }

    function renderFocusNotice() {
        const host = $("[data-c-focus-notice]");
        const notice = model.focusNotice;
        host.innerHTML = notice
            ? `<div class="fy-c-focus-notice">${notice === "failed" ? GLYPHS.wifiWarn : GLYPHS.textBubble}<span>${notice === "failed" ? "Couldn't load this comment" : "Comment no longer available"}</span>${notice === "failed" ? `<button type="button" data-c-focus-retry>Try again</button>` : ""}<button class="fy-c-focus-dismiss" type="button" data-c-focus-dismiss aria-label="Dismiss">${ICONS.close}</button></div>`
            : "";
    }

    function renderFlagged() {
        const host = $("[data-c-flagged]");
        if (!flagged?.isAvailable || !model.allLoaded) { host.innerHTML = ""; return; }
        const one = flagged.comments.length === 1 && flagged.nextCursor == null;
        const rows = flagged.revealed ? flagged.comments.map((comment) => {
            const busy = flagged.deleting.has(String(comment.id)) || flagged.showing.has(String(comment.id));
            return `<div class="fy-c-flagged-row${busy ? " is-busy" : ""}">
                <div class="fy-c-flagged-main">
                    <p class="fy-c-flagged-meta"><span>${esc(handleOf(comment.author))}</span>${isReply(comment) ? `<span class="fy-c-tertiary">· reply</span>` : ""}<time class="fy-c-tertiary">${esc(compactTime(comment.created_at))}</time></p>
                    <p class="fy-c-flagged-text">${esc(!comment.body && comment.image_hidden ? "Image unavailable" : comment.body || "")}</p>
                </div>
                ${flagged.canShow ? `<button class="fy-c-flagged-show" type="button" data-c-flag-show="${esc(comment.id)}" aria-label="Show comment" aria-description="Shows this comment to everyone again"${busy ? " disabled" : ""}>Show</button>` : ""}
                ${comment.can_delete ? `<button class="fy-c-flagged-delete" type="button" data-c-flag-delete="${esc(comment.id)}" aria-label="Delete comment"${flagged.deleting.has(String(comment.id)) ? " disabled" : ""}>${GLYPHS.trash}</button>` : ""}
            </div>`;
        }).join("") : "";
        host.innerHTML = `<section class="fy-c-flagged">
            <button class="fy-c-flagged-head" type="button" data-c-flag-reveal aria-description="${flagged.revealed ? "Hides the flagged comments" : "Shows the flagged comments"}">
                <span class="fy-c-flagged-title">${flagged.revealed ? GLYPHS.eye : GLYPHS.eyeSlash}<span>${one ? "1 community flagged comment" : "Community flagged comments"}</span><b>${flagged.revealed ? "Hide" : "View"}</b></span>
                <span class="fy-c-flagged-note">These comments were flagged by our community or safety filters as potentially offensive or disturbing. View with discretion.</span>
            </button>
            ${flagged.revealed ? `<p class="fy-c-flagged-note">Only you can see these here. Revealing them doesn't post them.</p>${rows}${flagged.nextCursor ? `<button class="fy-c-flagged-more" type="button" data-c-flag-more>Show more flagged comments${flagged.isLoading ? `<span class="fy-c-mini-spinner" aria-hidden="true"></span>` : ""}</button>` : ""}` : ""}
        </section>`;
    }

    let toastTimer = 0;
    let shownNotice = null;
    function renderToast() {
        const host = $("[data-c-toast]");
        const notice = model.notice;
        if (notice === shownNotice) return;
        shownNotice = notice;
        clearTimeout(toastTimer);
        if (!notice) { host.innerHTML = ""; return; }
        host.innerHTML = `<div class="fy-c-toast is-${notice.kind}" role="status" data-c-toast-card>
            <span class="fy-c-toast-icon">${notice.kind === "done" ? GLYPHS.check : GLYPHS.alert}</span>
            <span><strong>${esc(notice.title)}</strong>${notice.detail ? `<span>${esc(notice.detail)}</span>` : ""}</span>
        </div>`;
        toastTimer = setTimeout(() => {
            if (model.notice === notice) { model.notice = null; schedule(); }
        }, notice.kind === "done" ? 3000 : 4000);
    }

    function renderNudge() {
        const host = $("[data-c-nudge]");
        const nudge = model.nudge;
        const key = nudge ? `${nudge.text}\n${nudge.message}` : "";
        if (host.dataset.key === key) return;
        host.dataset.key = key;
        host.innerHTML = nudge ? `<div class="fy-c-nudge" role="alertdialog" aria-labelledby="fyCommentNudgeTitle">
            <span class="fy-c-nudge-icon">${GLYPHS.hand}</span>
            <h3 id="fyCommentNudgeTitle">${NUDGE.title}</h3>
            <p>${esc(nudge.message)}</p>
            <p class="fy-c-nudge-words" aria-label="${esc(`Your comment: ${nudge.text}`)}">${esc(nudge.text)}</p>
            <button class="fy-c-nudge-edit" type="button" data-c-nudge-edit>Edit</button>
            <button class="fy-c-nudge-anyway" type="button" data-c-nudge-anyway>Post anyway</button>
        </div>` : "";
        if (nudge) host.querySelector("[data-c-nudge-edit]")?.focus({ preventScroll: true });
    }

    function sheetCanSend() {
        // Watch first: Send opens setup, then the comment goes out.
        if (requiresProfile() && !model.identity && profileState.needsProfile) return model.draftIsSendable;
        return model.canSend && (!requiresProfile() || Boolean(model.identity));
    }

    function renderComposer() {
        const watchOnly = !canInteract();
        const compose = !watchOnly && model.canComment;
        $("[data-c-watch]").hidden = !watchOnly;
        const refusal = $("[data-c-refusal]");
        refusal.hidden = watchOnly || compose || !model.loadedOnce;
        refusal.textContent = model.refusal || "You can't comment on this post.";
        $("[data-c-compose]").hidden = !compose;
        if (!compose) return;
        $("[data-c-owner-off]").hidden = !(model.isPostOwner && model.commentsOff);
        $("[data-c-reactions]").hidden = model.gifs.picking;
        // Searching GIFs, the keyboard is the picker's: the field steps aside.
        $("[data-c-form]").hidden = gifPicker.searching;
        const profileRow = $("[data-c-profile-row]");
        let profileHTML = "";
        if (requiresProfile() && !model.identity) {
            if (profileState.needsProfile) profileHTML = `<span>Comments go out as a For You profile</span><button type="button" data-c-create-profile>Create profile</button>`;
            else if (profileState.loadFailed) profileHTML = `<span>Couldn't load your For You profile</span><button type="button" data-c-profile-retry>Try again</button>`;
            else profileHTML = `<span>Loading your For You profile…</span>`;
        }
        if (profileRow.dataset.html !== profileHTML) { profileRow.innerHTML = profileHTML; profileRow.dataset.html = profileHTML; }
        profileRow.hidden = !profileHTML;
        const replying = $("[data-c-replying]");
        replying.hidden = !model.replyTarget;
        $("[data-c-replying-text]").textContent = model.replyTarget ? `Replying to ${handleOf(model.replyTarget.author)}` : "";
        const placeholder = model.replyTarget ? "Add a reply…" : requiresProfile() && model.identity ? `Comment as @${model.identity.username}…` : "Add a comment…";
        if (draftField.placeholder !== placeholder) { draftField.placeholder = placeholder; draftField.setAttribute("aria-label", placeholder); }
        if (draftField.value !== model.draft) { draftField.value = model.draft; fitField(); }
        const length = graphemeCount(model.draft);
        const counter = $("[data-c-counter]");
        counter.hidden = length <= MAX_CHARACTERS - 50;
        counter.textContent = String(MAX_CHARACTERS - length);
        counter.classList.toggle("is-over", length > MAX_CHARACTERS);
        const send = $("[data-c-send]");
        send.hidden = !sheetCanSend();
        renderTools();
        renderTrays();
        renderGifPicker();
    }

    /** ForYouCommentImageButtons, ForYouCommentGifButton, the reply cameras: left of the field. */
    function renderTools() {
        const images = model.images, gifs = model.gifs;
        const replyComment = model.replyTarget ? model.find(model.replyTarget.id) : null;
        const camera = (model.replyTarget ? replyComment && videoReplyOn(replyComment) : postCamera())
            ? `<button class="fy-c-tool" type="button" data-haptic="selection" data-c-video-reply="${esc(replyComment?.id || "")}" aria-label="Reply with video">${GLYPHS.videoPlus}</button>` : "";
        const html = `${camera}${imagesOn() && !images.paused ? `<button class="fy-c-tool" type="button" data-c-add-photo aria-label="Add a photo"${images.preparing ? " disabled" : ""}>${GLYPHS.photo}</button>` : ""}${stickersOn() && !images.paused ? `<button class="fy-c-tool" type="button" data-c-stickers aria-label="${images.showsStickers ? "Hide stickers" : "Add a sticker"}"${images.preparing ? " disabled" : ""}>${images.showsStickers ? GLYPHS.smileFilled : GLYPHS.smile}</button>` : ""}${gifsOn() && !gifs.blocked ? `<button class="fy-c-tool fy-c-gif-button${gifs.picking ? " is-on" : ""}" type="button" data-c-gif-toggle aria-label="${gifs.picking ? "Hide GIFs" : "Add a GIF"}"><span>GIF</span></button>` : ""}`;
        const host = $("[data-c-tools]");
        if (host.dataset.html !== html) { host.innerHTML = html; host.dataset.html = html; }
        host.hidden = !html;
    }

    /** ForYouCommentImageTray, ForYouCommentGifTray: what goes out, the sticker tray, and why not. */
    function renderTrays() {
        const images = model.images, gifs = model.gifs;
        let html = "";
        const attachment = images.attachment;
        if (attachment && imagesOn()) {
            const src = attachment.kind === "photo" ? safeSrc(attachment.url, { allowBlob: true }) : safeSrc(attachment.sticker.image_url);
            html += `<div class="fy-c-attachment${attachment.kind === "sticker" ? " is-sticker" : ""}"><img src="${esc(src)}" alt="">
                <button class="fy-c-remove" type="button" data-c-remove-image aria-label="Remove the image">${GLYPHS.xmarkCircle}</button></div>`;
        } else if (images.preparing) {
            html += `<span class="fy-spinner fy-spinner-dark fy-c-tray-spinner" aria-hidden="true"></span>`;
        }
        if (images.showsStickers && stickersOn()) {
            if (images.stickersFailed) html += `<p class="fy-c-tray-line">Couldn't load your stickers.</p>`;
            else if (!images.stickersLoaded) html += `<span class="fy-spinner fy-spinner-dark fy-c-tray-spinner" aria-hidden="true"></span>`;
            else if (!images.stickers.length) html += `<p class="fy-c-tray-line">Make stickers in a chat to use them here.</p>`;
            else html += `<div class="fy-c-stickers">${images.stickers.map((sticker) => `<button type="button" data-c-sticker="${esc(sticker.id)}" aria-label="Sticker"><img src="${esc(safeSrc(sticker.image_url))}" alt="" loading="lazy"></button>`).join("")}</div>`;
        }
        if (images.paused && imagesOn()) html += `<p class="fy-c-tray-line">${GLYPHS.photo}<span>${esc(images.pausedMessage)}</span></p>`;
        if (images.errorMessage) html += `<p class="fy-c-tray-line is-error">${esc(images.errorMessage)}</p>`;
        if (gifs.attachment) {
            html += `<div class="fy-c-attachment"><img src="${esc(safeSrc(gifs.attachment.still_url))}" alt="">
                <button class="fy-c-remove" type="button" data-c-remove-gif aria-label="Remove the GIF">${GLYPHS.xmarkCircle}</button></div>`;
        }
        if (gifs.errorMessage) html += `<p class="fy-c-tray-line is-error">${esc(gifs.errorMessage)}</p>`;
        const host = $("[data-c-trays]");
        if (host.dataset.html !== html) { host.innerHTML = html; host.dataset.html = html; }
        host.hidden = !html;
    }

    function render() {
        if (closing) return;
        $("[data-c-title]").textContent = model.title;
        renderFocusNotice();
        renderVideos();
        renderList();
        playOwnLike();
        renderFlagged();
        renderStatus();
        renderToast();
        renderNudge();
        renderComposer();
        runScrollIntent();
        handleAsks();
    }

    function runScrollIntent() {
        const intent = model.scrollIntent;
        if (!intent) return;
        const row = listHost.querySelector(`[data-c-rowid="${CSS.escape(intent.target)}"]`);
        if (!row) return;
        model.scrollIntent = null;
        if (intent.atTop) scroller.scrollTo({ top: 0, behavior: "smooth" });
        else row.scrollIntoView({ block: "center", behavior: "smooth" });
    }

    // ---- what the model asks of the sheet -----------------------------------------
    let asking = false;
    async function handleAsks() {
        if (asking || closing || suspended) return;
        if (model.support) {
            const support = model.support;
            model.support = null;
            asking = true;
            // SupportResourcesCard: For You's one card (support.js), shown once.
            await showSupportCard();
            asking = false;
        } else if (model.alert) {
            const alert = model.alert;
            model.alert = null;
            asking = true;
            await alertSheet({ title: alert.title, message: alert.message });
            asking = false;
        } else if (model.profileRefusal) {
            const refusal = model.profileRefusal;
            model.profileRefusal = null;
            asking = true;
            await alertSheet({ title: refusal.title, message: refusal.message });
            asking = false;
        } else if (model.needsProfileToSend) {
            model.needsProfileToSend = false;
            // Setup over this sheet, then the comment goes out again.
            if (await requireForYouProfile("comment")) {
                await loadProfile();
                if (model.identity) { model.setRequiresProfile(true); await model.send(); }
            }
        } else {
            return;
        }
        schedule();
    }

    // ---- the profile a comment goes out as ----------------------------------------
    let profileRead = 0;
    async function loadProfile() {
        const read = ++profileRead;
        const required = requiresProfile();
        model.setRequiresProfile(required);
        if (!required) return;
        profileState = { needsProfile: false, loadFailed: false };
        const chosen = selection()?.identity_id;
        if (!chosen) {
            // None chosen: watch first, create when commenting.
            model.setIdentity(null);
            profileState.needsProfile = true;
            schedule();
            return;
        }
        try {
            const list = await data.identities();
            if (read !== profileRead) return;
            const identity = (Array.isArray(list) ? list : list?.identities || []).find((item) => String(item.id) === String(chosen));
            if (!identity) { model.setIdentity(null); profileState.needsProfile = true; }
            else model.setIdentity(identity);
        } catch (_) {
            if (read === profileRead && !model.identity) profileState.loadFailed = true;
        }
        schedule();
    }

    /** "Create profile", or Send with none yet: setup over this sheet, then (Send) the comment goes out. */
    async function createProfileThen(send) {
        if (!(await requireForYouProfile("comment"))) return;
        await loadProfile();
        if (send && model.identity) { model.setRequiresProfile(true); await model.send(); }
    }

    function sendDraft() {
        model.draft = draftField.value;
        if (requiresProfile() && !model.identity && profileState.needsProfile) {
            if (model.draftIsSendable) void createProfileThen(true);
            return;
        }
        if (!sheetCanSend()) return;
        void (async () => {
            // A comment needs a For You profile (the gate resolves at once when there is one).
            if (requiresProfile() && !(await requireForYouProfile("comment"))) return;
            model.setRequiresProfile(requiresProfile());
            // The keyboard goes down, so the comment shows with the list at full height.
            clearMentions();
            draftField.blur();
            await model.send();
        })();
    }

    // ---- a comment's menu -----------------------------------------------------------
    async function openMenu(commentId) {
        const comment = model.find(commentId);
        if (!comment || menuOpen) return;
        const actions = actionsFor(comment);
        if (!actions.length) return;
        menuOpen = true;
        try {
            const flows = await safetyFlows(notify);
            if (!flows || !dialog.open) return;
            const icons = { reply: "reply", videoReply: "video", copy: "copy", report: "flag", delete: "trash", block: "block" };
            const body = String(comment.body || "");
            const choice = await flows.actionSheet({
                title: handleOf(comment.author),
                message: body ? `“${[...body].slice(0, 140).join("")}”` : "",
                actions: actions.map((action) => ({ value: action.id, label: action.title, icon: icons[action.id], destructive: action.destructive })),
            });
            if (choice) await perform(choice, comment.id, flows);
        } finally {
            menuOpen = false;
        }
    }

    async function perform(action, commentId, flows = null) {
        const comment = model.find(commentId);
        if (!comment) return;
        if (action === "reply") {
            model.startReply(comment);
            draftField.focus();
            return;
        }
        if (action === "videoReply") return void replyWithVideo(comment.id);
        if (action === "copy") {
            try { await navigator.clipboard.writeText(comment.body || ""); } catch (_) { /* the note still shows, as iOS */ }
            return notify(NOTICES.copied);
        }
        flows ||= await safetyFlows(notify);
        if (!flows) return;
        const replyCount = isReply(comment) ? 0 : Number(comment.reply_count) || 0;
        if (action === "report") {
            const reason = await flows.pickCommentReportReason({ replyCount });
            if (reason) await model.report(comment, reason);
        } else if (action === "delete") {
            const yes = await flows.actionSheet({
                title: "Delete this comment?", message: deleteMessage(replyCount),
                actions: [{ value: "delete", label: "Delete", icon: "trash", destructive: true }],
            });
            if (yes === "delete") await model.delete(comment);
        } else if (action === "block") {
            const yes = await flows.actionSheet({
                title: `Block ${handleOf(comment.author)}?`, message: BLOCK_MESSAGE,
                actions: [{ value: "block", label: "Block", icon: "block", destructive: true }],
            });
            if (yes === "block") await model.blockAuthor(comment);
        }
    }

    async function confirmFlaggedDelete(commentId) {
        const comment = flagged?.comments.find((item) => String(item.id) === String(commentId));
        if (!comment) return;
        const flows = await safetyFlows(notify);
        if (!flows) return;
        const yes = await flows.actionSheet({
            title: "Delete this comment?", message: deleteMessage(isReply(comment) ? 0 : Number(comment.reply_count) || 0),
            actions: [{ value: "delete", label: "Delete", icon: "trash", destructive: true }],
        });
        if (yes === "delete") await flagged.delete(comment);
    }

    async function openAuthor(commentId) {
        const comment = model.find(commentId);
        if (!comment || !openProfile || !isProfileAuthor(comment)) return;
        await openOverComments(comment.author, String(comment.id));
    }

    /** A profile full screen over the comments (the keyboard down first); back to them after. */
    function openOverComments(owner, commentId) {
        if (!openProfile) return;
        return overComments(() => openProfile(owner, commentId));
    }

    /** A screen over the comments (a profile, a tag's page): they step aside, and come back after. */
    async function overComments(show) {
        if (suspended) return;
        draftField.blur();
        suspended = true;
        // The sheet gives up its Back entry first (app.js unwinds it), so the
        // profile's entry lands on top; it comes back once that Back has landed.
        const unwound = nextHistoryStep();
        dialog.close();
        await unwound;
        try {
            await show();
        } finally {
            await nextHistoryStep();
            suspended = false;
            if (!closing && dialog.isConnected && !viewer()) {
                // Signed out while another screen covered this sheet.
                dialog.dispatchEvent(new Event("close"));
                return;
            }
            if (!closing && dialog.isConnected) {
                dialog.showModal();
                dialog.focus({ preventScroll: true });
                // A block on that screen: their comments leave here too.
                schedule();
            }
        }
    }

    // ---- the next page, as rows near the end show (loadMoreIfNeeded) -------------
    const pager = new IntersectionObserver((entries) => {
        for (const entry of entries) if (entry.isIntersecting) void model.loadMoreIfNeeded(entry.target.dataset.cId);
    }, { root: scroller, rootMargin: "0px 0px 400px 0px" });

    // ---- events -----------------------------------------------------------------------
    // The finger lifting after a hold is a click: it must not land on the menu
    // that just opened (or its dimmed edge, which closes it).
    function swallowNextClick() {
        // Chrome may cancel the held finger without sending a click. The
        // next deliberate tap or keyboard action must still reach its button.
        const guard = new AbortController();
        const options = { capture: true, signal: guard.signal };
        const stop = () => guard.abort();
        document.addEventListener("pointerdown", stop, options);
        document.addEventListener("keydown", stop, options);
        document.addEventListener("click", event => {
            stop();
            if (!event.detail) return;
            event.preventDefault();
            event.stopPropagation();
        }, options);
        setTimeout(stop, 800);
    }
    dialog.addEventListener("click", (event) => {
        const target = event.target;
        // The dimmed post above the panel closes it.
        if (target === dialog) {
            const box = $(".fy-c-panel").getBoundingClientRect();
            if (event.clientY < box.top) return close();
        }
        if (target.closest("[data-c-close]")) return close();
        if (target.closest("[data-c-retry]")) return void model.load();
        if (target.closest("[data-c-toast-card]")) { model.notice = null; return schedule(); }
        if (target.closest("[data-c-focus-retry]")) return void model.retryFocus();
        if (target.closest("[data-c-focus-dismiss]")) return model.dismissFocusNotice();
        if (target.closest("[data-c-nudge-edit]")) { model.editAfterNudge(); draftField.focus(); return; }
        if (target.closest("[data-c-nudge-anyway]")) return void model.postAnyway();
        if (target.closest("[data-c-cancel-reply]")) { model.cancelReply(); return; }
        if (target.closest("[data-c-create-profile]")) return void createProfileThen(false);
        if (target.closest("[data-c-profile-retry]")) return void loadProfile();
        const emoji = target.closest("[data-c-emoji]");
        if (emoji) {
            model.draft = draftField.value + emoji.dataset.cEmoji;
            draftField.value = model.draft;
            fitField();
            draftField.focus();
            return schedule();
        }
        const flag = target.closest("[data-c-flag-reveal], [data-c-flag-more], [data-c-flag-show], [data-c-flag-delete]");
        if (flag && flagged) {
            if (flag.matches("[data-c-flag-reveal]")) return flagged.toggleReveal();
            if (flag.matches("[data-c-flag-more]")) return void flagged.loadMore();
            if (flag.matches("[data-c-flag-show]")) {
                const comment = flagged.comments.find((item) => String(item.id) === flag.dataset.cFlagShow);
                return void (comment && flagged.show(comment));
            }
            return void confirmFlaggedDelete(flag.dataset.cFlagDelete);
        }
        const id = (name) => target.closest(`[data-c-${name}]`)?.getAttribute(`data-c-${name}`);
        let value;
        if (target.closest("[data-c-add-photo]")) return void $("[data-c-photo-input]").click();
        if (target.closest("[data-c-stickers]")) return void model.toggleStickers();
        const stickerButton = target.closest("[data-c-sticker]");
        if (stickerButton) {
            const sticker = model.images.stickers.find((item) => String(item.id) === stickerButton.dataset.cSticker);
            return void (sticker && model.attachSticker(sticker));
        }
        if (target.closest("[data-c-remove-image]")) return void model.removeImage();
        if (target.closest("[data-c-remove-gif]")) return void model.removeGif();
        if (target.closest("[data-c-gif-toggle]")) return void openGifPicker();
        if (target.closest("[data-c-gif-done]")) { gifPicker.searching = false; model.closeGifPicker(); return; }
        if (target.closest("[data-c-gif-clear]")) return void searchGifs("", { now: true });
        if (target.closest("[data-c-gif-retry]")) return void loadGifs(gifPicker.query.trim());
        const term = target.closest("[data-c-gif-term]");
        if (term) {
            const selected = gifPicker.query.trim().toLowerCase() === term.dataset.cGifTerm.toLowerCase() && !gifPicker.nothing;
            return void searchGifs(selected ? "" : term.dataset.cGifTerm, { now: true });
        }
        const gifCell = target.closest("[data-c-gif-pick]");
        if (gifCell) return void pickGif(gifCell.dataset.cGifPick);
        const imageButton = target.closest("[data-c-image]");
        if (imageButton) return void openImage(imageButton.dataset.cImage);
        if (target.closest("[data-c-more-videos]")) return void loadVideos(videos.cursor);
        const watch = target.closest("[data-c-watch-video]");
        if (watch && currentProfile()) {
            const id = watch.dataset.cWatchVideo;
            const fromStrip = watch.closest("[data-c-videos]");
            const tile = fromStrip && videos.posts.find(p => p.id === id);
            if (fromStrip && !tile) return;
            const authorized = () => currentProfile() && !postContext.hooks.denies?.(tile || { id })
                && (!tile || (postRepliesOn() && (!tile.expires || tile.expires > replyNow())));
            if (authorized()) return void overComments(() => authorized() && postContext.hooks.openPost(id, { reply: { current: authorized, expires: tile?.expires } }));
            return schedule();
        }
        const videoReply = target.closest("[data-c-video-reply]");
        if (videoReply) return void replyWithVideo(videoReply.dataset.cVideoReply);
        const mentionLink = target.closest("[data-c-mention]");
        if (mentionLink) {
            // A comment's @handle opens its For You profile over the comments.
            return void openOverComments({ user_id: mentionLink.dataset.cMention, username: mentionLink.dataset.cHandle, identity_kind: "alt" }, null);
        }
        const tagLink = target.closest("[data-c-tag]");
        if (tagLink && openTag) return void overComments(() => openTag(tagLink.dataset.cTag));
        const suggestion = target.closest("[data-c-suggest]");
        if (suggestion) return void pickMention(suggestion.dataset.cSuggest);
        if ((value = id("menu"))) return void openMenu(value);
        if ((value = id("reply"))) return void perform("reply", value);
        if ((value = id("like"))) return void like(value);
        if ((value = id("replies"))) { const comment = model.find(value); return void (comment && model.loadReplies(comment)); }
        if ((value = id("hide-replies"))) { const comment = model.find(value); return void (comment && model.hideReplies(comment)); }
        if ((value = id("ask-review"))) { const comment = model.find(value); return void (comment && model.askForReview(comment)); }
        if (target.closest("[data-c-author]")) return void openAuthor(target.closest("[data-c-author]").dataset.cId);
    });

    async function like(commentId) {
        if (!canInteract()) return;
        // A comment like needs a For You profile too (setup, then like).
        if (requiresProfile() && !(await requireForYouProfile("comment_like"))) return;
        const comment = model.find(commentId);
        if (!comment) return;
        const before = { id: String(comment.id), liked: Boolean(comment.liked), was: likeButton(comment.id)?.querySelector(".fy-c-count")?.textContent || "" };
        likeTick();
        void model.toggleLike(comment);
        ownLike = before;
    }

    const likeButton = id => listHost.querySelector(`[data-c-like="${CSS.escape(String(id))}"]`);

    /** The viewer's own like, on the heart its row was just drawn with. */
    function playOwnLike() {
        const like = ownLike;
        ownLike = null;
        const comment = like && model.find(like.id);
        const button = comment && Boolean(comment.liked) !== like.liked && likeButton(like.id);
        if (!button) return;
        likeHeart(button.querySelector(".fy-icon"), !like.liked, { dots: 5, was: "var(--fy-c-tertiary)" });
        const count = button.querySelector(".fy-c-count > span");
        if (count) rollCount(count, like.was, !like.liked);
    }

    // A deliberate hold on a comment's text or attachment opens its menu (and a right-click).
    let press = null;
    function endPress() {
        if (!press) return;
        clearTimeout(press.timer);
        press.text.classList.remove("is-held");
        press = null;
    }
    // The browser can recognize a hold before our timer does. Only one
    // recognizer may open the menu, and only while its row is still here.
    function recognizeHold() {
        if (!press) return;
        const { text, trusted } = press;
        endPress();
        if (!dialog.open || document.hidden || !scroller.contains(text) || menuOpen) return;
        // Safari's feedback uses a switch click. Suppress only the
        // trailing tap from the hold, after the switch has activated.
        if (trusted) window.ValidPreferences?.haptic?.("medium");
        swallowNextClick();
        void openMenu(text.dataset.cPress);
    }
    scroller.addEventListener("pointerdown", (event) => {
        endPress();
        const text = event.target.closest("[data-c-press]");
        if (!text || !event.isPrimary || event.button > 0) return;
        const start = { x: event.clientX, y: event.clientY };
        text.classList.add("is-held");
        press = { text, start, trusted: event.isTrusted, timer: setTimeout(recognizeHold, LONG_PRESS_MS) };
    });
    scroller.addEventListener("pointermove", (event) => {
        if (press && Math.hypot(event.clientX - press.start.x, event.clientY - press.start.y) > 10) endPress();
    });
    scroller.addEventListener("pointerup", endPress);
    scroller.addEventListener("pointerleave", (event) => { if (event.pointerType !== "touch") endPress(); });
    // A phone's own long-press cancels the pointer while the finger stays down:
    // the hold goes on until the finger lifts (touchend) or the list scrolls.
    scroller.addEventListener("pointercancel", (event) => { if (event.pointerType !== "touch") endPress(); });
    scroller.addEventListener("touchend", endPress, { passive: true });
    scroller.addEventListener("touchcancel", endPress, { passive: true });
    scroller.addEventListener("scroll", endPress, { passive: true });
    scroller.addEventListener("contextmenu", (event) => {
        const text = event.target.closest("[data-c-press]");
        if (!text) return;
        event.preventDefault();
        if (press?.text === text) return recognizeHold();
        if (event.pointerType === "touch") return;
        endPress();
        void openMenu(text.dataset.cPress);
    });
    // The viewer took the list: a reveal still waiting gives way to them.
    scroller.addEventListener("wheel", () => { model.scrollIntent = null; }, { passive: true });
    scroller.addEventListener("touchstart", () => { model.scrollIntent = null; }, { passive: true });

    $("[data-c-photo-input]").addEventListener("change", (event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void model.attachPhoto(file, preparePhoto);
    });
    const gifHost = $("[data-c-gif-picker]");
    gifHost.addEventListener("input", (event) => { if (event.target.matches("[data-c-gif-query]")) { searchGifs(event.target.value); renderGifPicker(); } });
    gifHost.addEventListener("keydown", (event) => {
        if (event.target.matches("[data-c-gif-query]") && event.key === "Enter") { event.preventDefault(); searchGifs(event.target.value, { now: true }); }
    });
    gifHost.addEventListener("focusin", (event) => { if (event.target.matches("[data-c-gif-query]")) { gifPicker.searching = true; renderComposer(); } });
    gifHost.addEventListener("focusout", (event) => { if (event.target.matches("[data-c-gif-query]")) { gifPicker.searching = false; renderComposer(); } });
    // The grid scrolls on its own (the field and the GIPHY line stay put): the next page near its end.
    gifHost.addEventListener("scroll", (event) => {
        const box = event.target;
        if (!box.matches?.("[data-c-gif-results]")) return;
        if (gifPicker.next != null && !gifPicker.loading && !gifPicker.loadingMore && box.scrollTop + box.clientHeight > box.scrollHeight - 300) {
            void loadGifs(gifPicker.shown ?? "", { more: true });
        }
    }, { passive: true, capture: true });
    // Typing a comment closes the picker.
    draftField.addEventListener("focus", () => model.closeGifPicker());

    // The composer: Return sends (the iPhone's Send key), the field grows to four lines.
    $("[data-c-form]").addEventListener("submit", (event) => {
        event.preventDefault();
        sendDraft();
    });
    draftField.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.isComposing) return;
        event.preventDefault();
        sendDraft();
    });
    draftField.addEventListener("input", () => {
        model.draft = draftField.value;
        fitField();
        renderComposer();
        updateMentions();
    });
    // ---- the GIF picker (ForYouGifPicker, ForYouGifPickerModel): in the list's place ----
    const GIF_PAGE = 24;
    let gifPicker = {
        query: "", shown: null, gifs: [], loading: false, loadingMore: false, failed: false, nothing: false,
        notice: null, attribution: GIFS.attribution, next: null, generation: 0, timer: 0, chips: [], chipsRead: false, searching: false,
    };
    async function loadGifs(query, { more = false } = {}) {
        const mine = more ? gifPicker.generation : ++gifPicker.generation;
        if (more) gifPicker.loadingMore = true;
        else Object.assign(gifPicker, { loading: true, failed: false });
        renderGifPicker();
        try {
            const page = await data.gifs({ query, offset: more ? gifPicker.next : 0, limit: GIF_PAGE });
            if (mine !== gifPicker.generation || closing) return;
            const first = !more;
            if (first) gifPicker.gifs = [];
            const known = new Set(gifPicker.gifs.map((gif) => gif.id));
            const fresh = (page?.gifs || []).filter((gif) => !known.has(gif.id));
            gifPicker.gifs.push(...fresh);
            gifPicker.next = fresh.length ? page?.next_offset ?? null : null;
            gifPicker.attribution = page?.attribution || GIFS.attribution;
            gifPicker.shown = query;
            const reason = page?.reason || null;
            if (reason === "age" || reason === "for_you_off") {
                gifPicker.gifs = [];
                gifPicker.next = null;
                model.blockGifs();
            } else if (reason === "refused") gifPicker.notice = GIFS.refused;
            else if (reason === "busy") gifPicker.notice = !gifPicker.gifs.length ? GIFS.busy : query ? GIFS.busySearch : null;
            else if (first) {
                gifPicker.notice = null;
                gifPicker.nothing = !gifPicker.gifs.length && Boolean(query);
            }
        } catch (_) {
            if (mine !== gifPicker.generation || more) return;
            Object.assign(gifPicker, { failed: true, nothing: false, notice: null });
        } finally {
            if (mine === gifPicker.generation) Object.assign(gifPicker, { loading: false, loadingMore: false });
            renderGifPicker();
        }
    }
    async function loadGifChips() {
        if (gifPicker.chipsRead) return;
        gifPicker.chipsRead = true;
        try {
            const answer = await data.gifTerms({ limit: 10 });
            if (answer?.reason === "age" || answer?.reason === "for_you_off") return;
            const seen = new Set();
            gifPicker.chips = (answer?.terms || []).map((term) => String(term.term || "").trim())
                .filter((term) => term && !seen.has(term.toLowerCase()) && seen.add(term.toLowerCase())).slice(0, 10);
            renderGifPicker();
        } catch (_) { /* no chips: never an error */ }
    }
    function searchGifs(query, { now = false } = {}) {
        gifPicker.query = query;
        clearTimeout(gifPicker.timer);
        const typed = query.trim();
        if (now) return void loadGifs(typed);
        gifPicker.timer = setTimeout(() => { if (gifPicker.query.trim() === typed && typed !== gifPicker.shown) void loadGifs(typed); }, 400);
    }
    function renderGifPicker() {
        const host = $("[data-c-gif-picker]");
        const open = model.gifs.picking && gifsOn() && !model.gifs.blocked;
        host.hidden = !open;
        if (!open) {
            if (host.childElementCount) host.replaceChildren();
            return;
        }
        if (!host.childElementCount) {
            host.innerHTML = `<div class="fy-c-gif-search">
                    <label class="fy-c-gif-field">${GLYPHS.search}<input type="search" data-c-gif-query placeholder="Search GIPHY" aria-label="Search GIPHY" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
                        <button class="fy-c-gif-clear" type="button" data-c-gif-clear aria-label="Clear search" hidden>${GLYPHS.xmarkCircle}</button></label>
                    <button class="fy-c-gif-done" type="button" data-c-gif-done aria-label="Close GIFs">Done</button>
                </div>
                <div class="fy-c-gif-chips" data-c-gif-chips></div>
                <p class="fy-c-gif-notice" data-c-gif-notice hidden></p>
                <div class="fy-c-gif-results" data-c-gif-results></div>
                <p class="fy-c-gif-attribution" data-c-gif-attribution></p>`;
        }
        const input = host.querySelector("[data-c-gif-query]");
        if (input.value !== gifPicker.query) input.value = gifPicker.query;
        host.querySelector("[data-c-gif-clear]").hidden = !gifPicker.query;
        const typed = gifPicker.query.trim();
        const selected = gifPicker.chips.find((chip) => chip.toLowerCase() === typed.toLowerCase());
        const showsChips = gifPicker.chips.length && !gifPicker.nothing && (!typed || selected);
        host.querySelector("[data-c-gif-chips]").innerHTML = showsChips
            ? gifPicker.chips.map((chip) => `<button type="button" data-haptic="selection" data-c-gif-term="${esc(chip)}" aria-label="Suggested search: ${esc(chip)}" aria-pressed="${String(chip === selected)}">${esc(chip)}</button>`).join("") : "";
        const notice = host.querySelector("[data-c-gif-notice]");
        notice.hidden = !gifPicker.notice;
        notice.textContent = gifPicker.notice || "";
        let results;
        if (gifPicker.loading && !gifPicker.gifs.length) results = `<span class="fy-spinner fy-spinner-dark" role="status" aria-label="Loading"></span>`;
        else if (gifPicker.failed) results = `<div class="fy-c-gif-state"><strong>Couldn't load GIFs</strong><button type="button" data-c-gif-retry>Try again</button></div>`;
        else if (gifPicker.nothing) {
            const terms = gifPicker.chips.filter((term) => term.toLowerCase() !== (gifPicker.shown || "").toLowerCase());
            results = `<div class="fy-c-gif-state"><strong>No results</strong><span>${terms.length ? "Try one of these" : "Try another search"}</span>${terms.length ? `<div class="fy-c-gif-chips">${terms.map((term) => `<button type="button" data-haptic="selection" data-c-gif-term="${esc(term)}" aria-label="Suggested search: ${esc(term)}">${esc(term)}</button>`).join("")}</div>` : ""}</div>`;
        } else {
            results = `<div class="fy-c-gif-grid">${gifPicker.gifs.map((gif) => `<button class="fy-c-gif-cell" type="button" data-c-gif-pick="${esc(gif.id)}" aria-label="${esc(gif.title || "GIF")}" aria-description="${esc(gif.username ? `By ${gif.username} on GIPHY` : "")}">
                <img src="${esc(safeSrc(gif.still_url))}" alt="" loading="lazy" decoding="async"></button>`).join("")}</div>${gifPicker.loadingMore ? `<span class="fy-spinner fy-spinner-dark fy-c-gif-more" aria-hidden="true"></span>` : ""}`;
        }
        const box = host.querySelector("[data-c-gif-results]");
        if (box.dataset.html !== results) { box.innerHTML = results; box.dataset.html = results; }
        host.querySelector("[data-c-gif-attribution]").textContent = gifPicker.attribution;
    }
    function openGifPicker() {
        model.toggleGifPicker();
        if (!model.gifs.picking) return;
        // The picker puts the keyboard away and takes the list's place.
        draftField.blur();
        if (gifPicker.shown === null && !gifPicker.loading) void loadGifs(gifPicker.query.trim());
        void loadGifChips();
    }
    /** A GIF picked: it goes out at once, with any text already typed. */
    function pickGif(id) {
        const gif = gifPicker.gifs.find((item) => String(item.id) === String(id));
        if (!gif) return;
        gifPicker.searching = false;
        model.attachGif(gif);
        sendDraft();
    }

    // ---- a photo from this device: shrunk to 1024 px and re-encoded as JPEG through a canvas (no location or other metadata) ----
    async function preparePhoto(file) {
        if (!file || !/^image\//.test(file.type || "image/")) return null;
        let bitmap;
        try { bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch (_) { return null; }
        const scale = Math.min(1, IMAGES.maxPixels / Math.max(bitmap.width, bitmap.height));
        const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
        bitmap.close?.();
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
        if (!blob || closing || !dialog.open) return null;
        return { blob, url: URL.createObjectURL(blob), width, height };
    }

    // ---- GIFs in the list: one plays, the most visible (ForYouGifPlayback, maxActive 1) ----
    const gifRatios = new Map();
    const gifWatch = new IntersectionObserver((entries) => {
        for (const entry of entries) gifRatios.set(entry.target, entry.isIntersecting ? entry.intersectionRatio : 0);
        playBestGif();
    }, { root: scroller, threshold: [0, 0.25, 0.5, 0.75, 1] });
    function playBestGif() {
        let best = null, ratio = 0.5;
        for (const [video, seen] of gifRatios) {
            if (!video.isConnected) { gifRatios.delete(video); continue; }
            if (seen >= ratio) { best = video; ratio = seen; }
        }
        if (model.gifs.picking || reduceMotion()) best = null;
        for (const video of gifRatios.keys()) {
            if (video === best) { if (video.paused) video.play?.().catch(() => {}); }
            else if (!video.paused) video.pause();
        }
    }
    const reduceMotion = () => matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    function watchGifs(node) {
        for (const video of node.querySelectorAll("video[data-c-gif]")) if (!gifRatios.has(video)) { gifRatios.set(video, 0); gifWatch.observe(video); }
    }

    // ---- a comment's image, full screen (ForYouCommentImageViewer) ----
    let imageViewer = null;
    function openImage(commentId) {
        const image = model.find(commentId)?.image;
        const thumb = safeSrc(image?.thumb_url || image?.url), full = safeSrc(image?.url);
        if (!thumb || closing) return;
        const viewer = document.createElement("dialog");
        viewer.className = "fy-c-viewer";
        viewer.setAttribute("aria-label", image.kind === "sticker" ? "Sticker" : "Photo");
        viewer.innerHTML = `<button class="fy-icon-button fy-c-viewer-close" type="button" data-c-viewer-close aria-label="Close">${ICONS.close}</button>
            <img src="${esc(thumb)}" alt="" data-c-viewer-image>`;
        const shown = viewer.querySelector("[data-c-viewer-image]");
        if (full && full !== thumb) {
            const loader = new Image();
            loader.onload = () => { if (viewer.isConnected) shown.src = full; };
            loader.src = full;
        }
        viewer.addEventListener("click", (event) => { if (event.target.closest("[data-c-viewer-close]") || event.target === viewer) viewer.close(); });
        viewer.addEventListener("close", () => { viewer.remove(); if (imageViewer === viewer) imageViewer = null; }, { once: true });
        document.body.append(viewer);
        imageViewer = viewer;
        viewer.showModal();
    }

    // ---- @ suggestions (ForYouMentionSuggestionList), floated over the comments above the field ----
    let mention = { typed: null, rows: [], timer: 0, serial: 0 };
    function mentionsEnabled() {
        return canInteract() && model.canComment && requiresProfile() && Boolean(model.identity);
    }
    function updateMentions() {
        const typed = mentionsEnabled() ? typedHandle(draftField.value, draftField.selectionEnd) : null;
        if (!typed) return clearMentions();
        if (typed.handle === mention.typed && (mention.timer || mention.rows.length)) return;
        clearTimeout(mention.timer);
        const serial = ++mention.serial;
        mention.typed = typed.handle;
        mention.timer = setTimeout(async () => {
            mention.timer = 0;
            let found = [];
            try { found = await data.searchHandles(typed.handle.toLowerCase(), MENTION_LIMIT); } catch (_) { found = []; }
            if (serial !== mention.serial || closing) return;
            mention.rows = found.slice(0, MENTION_LIMIT);
            renderMentions();
        }, MENTION_DEBOUNCE_MS);
    }
    function clearMentions() {
        clearTimeout(mention.timer);
        mention = { typed: null, rows: [], timer: 0, serial: mention.serial + 1 };
        renderMentions();
    }
    function renderMentions() {
        const host = $("[data-c-mentions]");
        // As many rows as fit over the comments, three at most.
        const fits = Math.max(1, Math.min(3, Math.floor(($(".fy-c-body").clientHeight - 12) / MENTION_ROW)));
        const rows = mention.rows.slice(0, fits);
        host.hidden = !rows.length;
        host.innerHTML = rows.map((profile) => `<button class="fy-c-suggestion" type="button" data-haptic="selection" data-c-suggest="${esc(profile.username)}" aria-label="Mention @${esc(profile.username)}">
            <span class="fy-c-at" aria-hidden="true">@</span><span class="fy-c-suggestion-name">${esc(profile.username)}</span>${profile.bio ? `<span class="fy-c-suggestion-bio">${esc(profile.bio)}</span>` : ""}
        </button>`).join("");
    }
    function pickMention(username) {
        const picked = insertMention(draftField.value, draftField.selectionEnd, username);
        draftField.value = picked.text;
        model.draft = picked.text;
        clearMentions();
        draftField.focus();
        draftField.setSelectionRange(picked.cursor, picked.cursor);
        fitField();
        renderComposer();
    }
    draftField.addEventListener("keyup", (event) => { if (event.key.startsWith("Arrow") || event.key === "Home" || event.key === "End") updateMentions(); });
    draftField.addEventListener("click", updateMentions);

    function fitField() {
        setRuntimeStyles(draftField, { height: "auto" });
        const line = parseFloat(getComputedStyle(draftField).lineHeight) || 21;
        setRuntimeStyles(draftField, { height: `${Math.min(draftField.scrollHeight, Math.ceil(line * 4))}px` });
    }

    // Drag the title down to close (ForYouCommentsHandleDrag).
    const drag = $("[data-c-drag]");
    let dragStart = null;
    drag.addEventListener("pointerdown", (event) => {
        if (event.target.closest("button")) return;
        dragStart = { y: event.clientY, t: performance.now() };
        drag.setPointerCapture?.(event.pointerId);
    });
    drag.addEventListener("pointermove", (event) => {
        if (!dragStart) return;
        const pulled = Math.max(0, event.clientY - dragStart.y);
        setRuntimeStyles(dialog, { "--fy-c-drag": `${pulled}px` });
        // The post grows with the pull.
        stage(Math.max(0, panelCovers - pulled));
    });
    const dragEnd = (event, cancelled = false) => {
        if (!dragStart) return;
        const distance = Math.max(0, event.clientY - dragStart.y);
        const speed = distance / Math.max(1, performance.now() - dragStart.t);
        dragStart = null;
        clearRuntimeStyles(dialog, "--fy-c-drag");
        stage(panelCovers);
        if (!cancelled && (distance > 90 || (distance > 30 && speed > 0.6))) close();
    };
    drag.addEventListener("pointerup", (event) => dragEnd(event));
    drag.addEventListener("pointercancel", (event) => dragEnd(event, true));

    // The panel's height: 62% of the window (at least 240 px, leaving the post
    // 120); typing, the comments take all but a band for the post.
    const windowHeight = () => Math.max(window.innerHeight, document.documentElement.clientHeight || 0);
    let baseline = windowHeight();
    function layout() {
        const viewport = window.visualViewport;
        const visible = viewport ? viewport.height : window.innerHeight;
        baseline = Math.max(baseline, windowHeight());
        const typing = document.activeElement === draftField && baseline - visible > 140;
        const band = Math.min(180, Math.max(150, Math.round(baseline * 0.2)));
        const open = Math.min(Math.max(240, Math.round(baseline * 0.62)), Math.max(240, baseline - 120));
        const height = typing ? Math.max(240, visible - band) : Math.min(open, visible);
        setRuntimeStyles(dialog, {
            "--fy-c-height": `${Math.round(height)}px`,
            "--fy-c-bottom": `${Math.max(0, window.innerHeight - visible - (viewport?.offsetTop || 0))}px`,
        });
        dialog.classList.toggle("is-typing", typing);
        panelCovers = Math.round(height + Math.max(0, window.innerHeight - visible - (viewport?.offsetTop || 0)));
        if (!closing) stage(panelCovers);
    }
    let panelCovers = 0;
    window.visualViewport?.addEventListener("resize", layout);
    window.visualViewport?.addEventListener("scroll", layout);
    window.addEventListener("resize", layout);
    draftField.addEventListener("focus", () => setTimeout(layout, 50));
    draftField.addEventListener("blur", () => setTimeout(layout, 50));

    // ---- open and close ---------------------------------------------------------------
    let resolveClosed;
    const closed = new Promise((resolve) => { resolveClosed = resolve; });
    function close() {
        if (dialog.open) dialog.close();
    }
    dialog.addEventListener("cancel", (event) => {
        // Escape: first the @ suggestions, then the nudge (Edit keeps the words), then the sheet.
        if (mention.rows.length || mention.timer) { event.preventDefault(); clearMentions(); return; }
        if (model.nudge) { event.preventDefault(); model.editAfterNudge(); draftField.focus(); }
    });
    // A person blocked anywhere in the app: their comments leave at once.
    const onBlockChange = (event) => {
        const { viewerId, personId, blocked } = event.detail || {};
        if (blocked && personId && String(viewerId) === userId) {
            model.removeByAuthor(String(personId));
            schedule();
        }
    };
    addEventListener(BLOCK_CHANGE_EVENT, onBlockChange);
    // Sign-out: index.js's reset closes every open For You sheet, this one too;
    // its draft and lists go with it (nothing here outlives the sheet).
    dialog.addEventListener("close", () => {
        endPress();
        if (suspended) return;
        if (closing) return;
        removeEventListener(BLOCK_CHANGE_EVENT, onBlockChange);
        closing = true;
        alive.abort();
        clearTimeout(expiryTimer);
        clearTimeout(mention.timer);
        clearTimeout(gifPicker.timer);
        // The full-screen image goes with the sheet (sign-out closes the sheet with every For You sheet).
        if (imageViewer?.open) imageViewer.close();
        // An unsent photo's (and a row still posting's) local copy is let go.
        for (const url of new Set([model.images.attachment?.kind === "photo" ? model.images.attachment.url : null,
            ...[...model.comments, ...[...model.replies.values()].flat()].map((item) => item._localImage?.url)].filter(Boolean))) {
            if (String(url).startsWith("blob:")) URL.revokeObjectURL(url);
        }
        gifWatch.disconnect();
        for (const video of gifRatios.keys()) video.pause?.();
        cancelAnimationFrame(frame);
        clearTimeout(toastTimer);
        pager.disconnect();
        window.visualViewport?.removeEventListener("resize", layout);
        window.visualViewport?.removeEventListener("scroll", layout);
        window.removeEventListener("resize", layout);
        dialog.remove();
        stage(null);
        resolveClosed();
    });

    document.body.append(dialog);
    layout();
    dialog.showModal();
    dialog.tabIndex = -1;
    dialog.focus({ preventScroll: true });
    render();

    void loadProfile();
    void checkVideoReplies();
    void loadVideos();
    void model.load().then(async () => {
        if (focus?.commentId || focus?.rootCommentId) await model.focus(focus.commentId, focus.rootCommentId);
        // The owner's "Community flagged comments", once the page says they may review them.
        if (model.canReviewFiltered && !flagged) {
            flagged = new FlaggedModel({
                postId: post.id, data,
                onShown: (comment) => model.insertShown(comment),
                onNotice: (notice) => notify(notice),
                onChange: () => schedule(),
            });
            void flagged.load();
        }
    });
    return closed;
}
