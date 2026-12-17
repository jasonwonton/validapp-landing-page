// A For You post's comments on the web, as on the iPhone (six7 ios
// Views/Feed/ForYou/ForYouCommentsSheet.swift, ForYouCommentRow.swift,
// ForYouCommentThreadToggle.swift, ForYouCommentsListStatus.swift,
// ForYouFlaggedCommentsSection.swift, CommentNudgeCard.swift,
// SupportResourcesCard.swift, Views/Feed/CommentActions.swift). Loaded on
// demand when the rail's comment button is tapped; the state is
// comments-model.js.
//
// The panel slides up over the post with the title, ✕, the comments, and
// the composer at the bottom; typing raises it with the keyboard
// (ForYouCommentsLayout: 62% of the window, at least 240 px; typing leaves
// the post a band of a fifth of the window, 150 to 180 px).

import { BLOCK_CHANGE_EVENT } from "../api.js";
import { alertSheet } from "../ui-dialogs.js";
import { clearRuntimeStyles, setRuntimeStyles } from "../runtime-style.js";
import { SAFETY_FLOWS_UNAVAILABLE } from "../safety/person-safety.js";
import { createCommentsAPI } from "./comments-api.js";
import {
    CommentsModel, FlaggedModel, MAX_CHARACTERS, NOTICES, NUDGE, commentActions, commentLinks, deleteMessage, graphemeCount,
    handleOf, insertMention, isMine, isProfileAuthor, isReply, reviewLine, rowId, threadToggleText, typedHandle,
} from "./comments-model.js";
import { compactTime, formatShort } from "./model.js";
import { requireForYouProfile } from "./profile-gate.js";
import { ICONS, avatarMarkup, esc } from "./view.js";

/** ForYouMentionSuggestions: the pause before asking, and how many come back. */
const MENTION_DEBOUNCE_MS = 250;
const MENTION_LIMIT = 5;
const MENTION_ROW = 44;
const QUICK_REACTIONS = ["❤️", "😂", "🔥", "😍", "👏", "😮", "😢", "🙌"];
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
    check: SVG('<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m7.5 12.3 3 3 6-6.3" fill="none" stroke="var(--fy-c-surface, #fff)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'),
    alert: SVG('<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 7v6" stroke="var(--fy-c-surface, #fff)" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="16.6" r="1.4" fill="var(--fy-c-surface, #fff)"/>'),
    hand: SVG('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5V4a1.5 1.5 0 0 1 3 0v7m0-6a1.5 1.5 0 0 1 3 0v7m0-4a1.5 1.5 0 0 1 3 0v5c0 4.4-3.1 8-7.5 8-3 0-4.8-1.4-6.3-3.6L3.4 13a1.6 1.6 0 0 1 2.6-1.8L8 14" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>'),
    trash: SVG('<path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
    phone: SVG('<path d="M6.6 3.5 9 3l1.6 4.2-2 1.4a12 12 0 0 0 6.8 6.8l1.4-2L21 15l-.5 2.4A2.5 2.5 0 0 1 18 19.5C10.3 19.2 4.8 13.7 4.5 6a2.5 2.5 0 0 1 2.1-2.5Z" fill="currentColor"/>'),
    message: SVG('<path d="M12 3.5c5 0 9 3.3 9 7.5s-4 7.5-9 7.5c-1 0-2-.1-2.9-.4L4 20.5l1.3-3.9C3.8 15.2 3 13.2 3 11c0-4.2 4-7.5 9-7.5Z" fill="currentColor"/>'),
};
/** CreatorBadgeMark: checkmark.seal.fill, white on the fixed verified blue. */
const CREATOR_MARK = `<span class="fy-c-creator-mark" role="img" aria-label="Verified">${SVG('<path d="M12 2.2l2.3 1.7 2.8-.3 1.1 2.6 2.6 1.1-.3 2.8 1.7 2.3-1.7 2.3.3 2.8-2.6 1.1-1.1 2.6-2.8-.3L12 21.8l-2.3-1.7-2.8.3-1.1-2.6-2.6-1.1.3-2.8L1.8 12l1.7-2.3-.3-2.8 2.6-1.1 1.1-2.6 2.8.3L12 2.2Z" fill="#0095f6"/><path d="m8 12.2 2.7 2.7L16.2 9.4" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>')}</span>`;
/** SchoolEmailBadgeMark (.verified): a book with mint pages and a check, in dark teal. */
const SCHOOL_MARK = `<span class="fy-c-school-mark" role="img" aria-label="School email verified"><svg class="fy-icon" viewBox="0 0 25 20" aria-hidden="true" focusable="false"><path d="M12.5 4Q7.5 .4 1.5 2V16Q7.5 14.4 12.5 18ZM12.5 4Q17.5 .4 23.5 2V16Q17.5 14.4 12.5 18Z" fill="var(--fy-c-school-pages)" stroke="var(--dark-teal)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/><path d="M15 10 17.25 12 21.25 7.2" fill="none" stroke="var(--dark-teal)" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;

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
 * @param {AbortSignal} [options.signal] aborted on sign-out (`reset()`): the sheet, its draft and its lists go
 * @param {{ commentId?: string, rootCommentId?: string }} [options.focus] a notification's comment (a push: its thread open, scrolled to it)
 */
export async function openForYouComments({
    post, api, selection, config = () => null, mediaKeys = null, onCountChange = () => {}, onBlocked = () => {},
    openProfile = null, focus = null, signal = null, stage = () => {}, openTag = null,
}) {
    if (signal?.aborted) return;
    await ensureStylesheet();
    const userId = String(api.userId());
    const data = createCommentsAPI({ request: api.request, getUserId: api.userId });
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
                <div data-c-focus-notice></div>
                <div class="fy-c-list" data-c-list></div>
                <div data-c-flagged></div>
            </div>
            <div class="fy-c-status" data-c-status></div>
            <div class="fy-c-toast-host" data-c-toast aria-live="polite"></div>
            <div class="fy-c-mentions" data-c-mentions role="listbox" aria-label="Mention suggestions" hidden></div>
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
                <div class="fy-c-reactions" data-c-reactions>${QUICK_REACTIONS.map((emoji) => `<button type="button" data-c-emoji="${emoji}" aria-label="Add ${emoji}">${emoji}</button>`).join("")}</div>
                <form class="fy-c-field-row" data-c-form>
                    <div class="fy-c-field">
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
        onChange: () => schedule(),
    });

    function notify(notice) {
        model.notice = notice;
        schedule();
    }

    // ---- drawing ------------------------------------------------------------------
    let frame = 0;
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
        });
    }

    function rowMarkup(comment) {
        const reply = isReply(comment);
        const author = comment.author || {};
        const handle = handleOf(author);
        const opens = authorAttrs(comment);
        const actions = actionsFor(comment);
        const avatar = avatarMarkup(author, { size: "comment" });
        if (author.avatar_url && mediaKeys) mediaKeys.handHeaders(author.avatar_url, author.avatar_request_headers);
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
                    ${comment.reply_to_username ? `<span class="fy-c-whom"><i aria-hidden="true">▶</i>@${esc(comment.reply_to_username)}</span>` : ""}
                    ${comment.by_post_owner ? `<span class="fy-c-creator">Creator</span>` : ""}
                    ${comment._pending ? `<span class="fy-c-time" data-c-posting>Posting…</span>` : `<time class="fy-c-time" datetime="${esc(comment.created_at)}">${esc(compactTime(comment.created_at))}</time>`}
                    ${actions.length ? `<button class="fy-c-more" type="button" data-c-menu="${esc(comment.id)}" aria-label="Comment actions" aria-haspopup="dialog">${GLYPHS.ellipsis}</button>` : ""}
                </p>
                ${comment.body ? `<p class="fy-c-text" data-c-text="${esc(comment.id)}"${actions.length ? ` data-c-press` : ""}>${bodyMarkup(comment)}</p>` : ""}
                ${held}
                ${canTextReply ? `<button class="fy-c-reply" type="button" data-c-reply="${esc(comment.id)}"${comment._pending ? " disabled" : ""}>Reply</button>` : ""}
            </div>
            <button class="fy-c-like${liked ? " is-liked" : ""}" type="button" data-c-like="${esc(comment.id)}" aria-label="${likeLabel}" aria-description="${likeCount} likes"${comment.held || comment._pending || !canInteract() ? " disabled" : ""}>${liked ? ICONS.heart : GLYPHS.heartLine}${likeCount > 0 ? `<span>${formatShort(likeCount)}</span>` : ""}</button>
        </article>`;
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
                    ? `<button class="fy-c-link" type="button" data-c-mention="${esc(span.identityId)}" data-c-handle="${esc(body.slice(span.start + 1, span.end))}">${words}</button>`
                    : `<strong class="fy-c-link">${words}</strong>`;
            } else {
                html += `<button class="fy-c-link" type="button" data-c-tag="${esc(span.tag)}">${words}</button>`;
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
    }

    function render() {
        if (closing) return;
        $("[data-c-title]").textContent = model.title;
        renderFocusNotice();
        renderList();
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
            await supportCard();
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
            if (!flows) return;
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
            if (!closing && dialog.isConnected) {
                dialog.showModal();
                dialog.focus({ preventScroll: true });
                // A block on that screen: their comments leave here too.
                schedule();
            }
        }
    }

    // ---- "You're not alone" (SupportResourcesCard) -------------------------------
    function supportCard() {
        const card = document.createElement("dialog");
        card.className = "ui-sheet fy-sheet fy-c-support";
        card.setAttribute("aria-labelledby", "fySupportTitle");
        const resource = (title, detail, icon, href) => `<a class="fy-c-support-row" href="${href}">${icon}<span><strong>${title}</strong><span>${detail}</span></span></a>`;
        card.innerHTML = `<div class="fy-c-support-body">
            <span class="fy-grabber" aria-hidden="true"></span>
            <h2 id="fySupportTitle">You're not alone</h2>
            <p>It sounds like things might be really hard right now. Talking to someone can help, any time, for free.</p>
            ${resource("Call 988", "988 Suicide &amp; Crisis Lifeline", GLYPHS.phone, "tel:988")}
            ${resource("Text 988", "988 Suicide &amp; Crisis Lifeline", GLYPHS.message, "sms:988")}
            ${resource("Text HOME to 741741", "Crisis Text Line", GLYPHS.bubbles, "sms:741741&amp;body=HOME")}
            <p class="fy-c-support-small">If you're in danger right now, call 911.</p>
            <button class="secondary-button" type="button" data-c-support-close>Close</button>
        </div>`;
        return new Promise((resolve) => {
            card.addEventListener("click", (event) => {
                if (event.target.closest("[data-c-support-close]") || event.target === card) card.close();
            });
            card.addEventListener("close", () => { card.remove(); resolve(); }, { once: true });
            document.body.append(card);
            card.showModal();
            card.querySelector("h2").focus?.({ preventScroll: true });
        });
    }

    // ---- the next page, as rows near the end show (loadMoreIfNeeded) -------------
    const pager = new IntersectionObserver((entries) => {
        for (const entry of entries) if (entry.isIntersecting) void model.loadMoreIfNeeded(entry.target.dataset.cId);
    }, { root: scroller, rootMargin: "0px 0px 400px 0px" });

    // ---- events -----------------------------------------------------------------------
    // The finger lifting after a hold is a click: it must not land on the menu
    // that just opened (or its dimmed edge, which closes it).
    function swallowNextClick() {
        const swallow = (event) => { event.preventDefault(); event.stopPropagation(); };
        document.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => document.removeEventListener("click", swallow, { capture: true }), 800);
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
        if (comment) void model.toggleLike(comment);
    }

    // A deliberate hold on a comment's words opens its menu (and a right-click).
    let press = null;
    scroller.addEventListener("pointerdown", (event) => {
        const text = event.target.closest("[data-c-press]");
        if (!text || event.button > 0) return;
        const start = { x: event.clientX, y: event.clientY };
        text.classList.add("is-held");
        press = { text, start, timer: setTimeout(() => {
            press = null;
            text.classList.remove("is-held");
            swallowNextClick();
            navigator.vibrate?.(10);
            void openMenu(text.dataset.cText);
        }, LONG_PRESS_MS) };
    });
    const endPress = () => {
        if (!press) return;
        clearTimeout(press.timer);
        press.text.classList.remove("is-held");
        press = null;
    };
    scroller.addEventListener("pointermove", (event) => {
        if (press && Math.hypot(event.clientX - press.start.x, event.clientY - press.start.y) > 10) endPress();
    });
    scroller.addEventListener("pointerup", endPress);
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
        endPress();
        void openMenu(text.dataset.cText);
    });
    // The viewer took the list: a reveal still waiting gives way to them.
    scroller.addEventListener("wheel", () => { model.scrollIntent = null; }, { passive: true });
    scroller.addEventListener("touchstart", () => { model.scrollIntent = null; }, { passive: true });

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
        host.innerHTML = rows.map((profile) => `<button class="fy-c-suggestion" type="button" role="option" data-c-suggest="${esc(profile.username)}" aria-label="Mention @${esc(profile.username)}">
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
        // Escape: first the nudge (Edit keeps the words), then the sheet.
        if (model.nudge) { event.preventDefault(); model.editAfterNudge(); draftField.focus(); }
    });
    // A person blocked anywhere in the app: their comments leave at once.
    const onBlockChange = (event) => {
        const { viewerId, personId, blocked } = event.detail || {};
        if (blocked && personId && String(viewerId) === userId) model.removeByAuthor(String(personId));
    };
    addEventListener(BLOCK_CHANGE_EVENT, onBlockChange);
    // Sign-out (or another account): everything here goes, the draft included.
    const onAbort = () => {
        suspended = false;
        model.draft = "";
        draftField.value = "";
        if (dialog.open) dialog.close();
        else dialog.dispatchEvent(new Event("close"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    // However it was opened (the rail, a push): signed out, or now another account, it goes.
    const accountWatch = new MutationObserver(() => {
        if (!document.body.classList.contains("authenticated") || String(api.userId() || "") !== userId) onAbort();
    });
    accountWatch.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    dialog.addEventListener("close", () => {
        if (suspended) return;
        if (closing) return;
        removeEventListener(BLOCK_CHANGE_EVENT, onBlockChange);
        signal?.removeEventListener("abort", onAbort);
        accountWatch.disconnect();
        closing = true;
        clearTimeout(mention.timer);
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
