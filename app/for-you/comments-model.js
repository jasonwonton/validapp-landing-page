// One post's comments, as the iPhone keeps them (six7 ios
// ViewModels/Feed/ForYouCommentsModel.swift, ForYouSentComment.swift,
// ForYouCommentRemoval.swift, CommentActionNotice.swift,
// ForYouFlaggedCommentsModel.swift). No DOM: comments.js draws it.
//
// The top comments (most liked first), their replies (opened per thread,
// oldest first), whether the viewer may add one, and the writes. Sending,
// liking, deleting and reporting show at once and go back if the server
// says no (only what the action took out comes back); a second tap while
// one is on its way does nothing. A sent comment shows at once as
// "Posting…" in its place, then becomes the server's comment in the same
// row. `onCountChange` keeps the rail's count in step with what the viewer
// sees; a report takes a comment out of the title's count only.

import { formatShort, refusalText } from "./model.js";

export { refusalText };
export const MAX_CHARACTERS = 300;
/** Characters as Swift counts them (grapheme clusters): an emoji is one. */
const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
export function graphemeCount(text) {
    const value = String(text ?? "");
    if (!segmenter) return [...value].length;
    let count = 0;
    for (const _ of segmenter.segment(value)) count++;
    return count;
}

/** How far from the end a shown comment starts the next page. */
export const PREFETCH_DISTANCE = 8;

// ---- words (the iPhone's, word for word) ----------------------------------------

/** CommentActionNotice.swift */
const TRY_AGAIN = "It's back in the list. Check your connection and try again.";
export const NOTICES = Object.freeze({
    reported: { kind: "done", title: "Thanks for reporting", detail: "You won't see this comment again. We'll review it." },
    deleted: { kind: "done", title: "Comment deleted" },
    copied: { kind: "done", title: "Copied" },
    shown: { kind: "done", title: "Comment shown", detail: "Everyone can see it again." },
    reviewRequested: { kind: "done", title: "Checking again", detail: "If it's within the rules, everyone will see it again." },
    reviewFailed: { kind: "failed", title: "Couldn't ask to check again", detail: "Check your connection and try again." },
    reportFailed: (error) => ({ kind: "failed", title: "Couldn't send your report", detail: error?.status === 429 ? "You've sent a lot of reports. Try again in a little while." : TRY_AGAIN }),
    deleteFailed: { kind: "failed", title: "Couldn't delete the comment", detail: TRY_AGAIN },
    blocked: (handle) => ({ kind: "done", title: `Blocked ${handle}`, detail: "You won't see each other's posts or comments." }),
    blockFailed: (handle, error) => ({ kind: "failed", title: `Couldn't block ${handle}`, detail: errorMessage(error) }),
    // ForYouFlaggedCommentsModel
    flaggedMoreFailed: { kind: "failed", title: "Couldn't load more flagged comments", detail: "Check your connection and try again." },
    showUnavailable: { kind: "failed", title: "This comment can't be shown", detail: "It may have been deleted or reviewed." },
    showMissing: { kind: "failed", title: "Show isn't available yet", detail: "You can still delete flagged comments." },
    showRootFirst: { kind: "failed", title: "Show the comment it replies to first" },
    showFailed: { kind: "failed", title: "Couldn't show the comment", detail: "Check your connection and try again." },
    flaggedDeleteFailed: { kind: "failed", title: "Couldn't delete the comment", detail: "Check your connection and try again." },
});

/** CommentNudge.swift */
export const NUDGE = Object.freeze({
    code: "comment_nudge",
    title: "This might be hurtful",
    message: "Comments like this can hurt the person who posted. Want to change it before it goes up?",
});

/** ForYouCommentImages and ForYouCommentImageError. */
export const IMAGES = Object.freeze({
    pausedDefault: "Photo comments are paused for your account",
    unreadable: "That photo couldn't be added. Try another one.",
    blockedTitle: "Can't post this image",
    blockedMessage: "This image can't be posted.",
    unavailableTitle: "Couldn't check this image",
    unavailableMessage: "Try again.",
    pausedCode: "comment_images_paused",
    rateLimitedCode: "comment_image_rate_limited",
    tooLargeCode: "comment_image_too_large",
    /** The stored image's long side: a photo is shrunk to it before it is uploaded. */
    maxPixels: 1024,
});

export class CommentImageError extends Error {
    constructor(kind) {
        super(kind === "blocked" ? IMAGES.blockedMessage : IMAGES.unavailableMessage);
        this.kind = kind;
        this.title = kind === "blocked" ? IMAGES.blockedTitle : IMAGES.unavailableTitle;
    }
}

/** ForYouGifRefusal, ForYouGifPickerModel. */
export const GIFS = Object.freeze({
    refusals: {
        gif_unavailable: "That GIF isn't available anymore. Pick another one.",
        giphy_gifs_off: "GIFs are off right now.",
        giphy_gifs_age: "GIFs aren't available on your account.",
    },
    busySearch: "GIF search is busy. Here's what's trending.",
    busy: "GIFs are busy right now. Try again in a bit.",
    refused: "Try another search",
    attribution: "Powered by GIPHY",
});
/** Accounts the server said GIFs aren't for, while the app runs. */
const GIFS_BLOCKED = new Set();
const gifRefusal = (error) => (Object.hasOwn(GIFS.refusals, errorCode(error) || "") ? errorCode(error) : null);
const attachmentKey = (attachment) => (!attachment ? null : attachment.kind === "photo" ? `photo:${attachment.url}` : `sticker:${attachment.sticker?.id}`);
const stickerImage = (sticker) => ({ url: sticker.image_url, width: sticker.pixel_width, height: sticker.pixel_height, kind: "sticker" });

/** ForYouProfileGate: a refusal for the active profile, or null. */
export function profileRefusal(error) {
    const code = errorCode(error);
    if (code === "for_you_profile_not_follower") {
        const detail = serverDetail(error).trim();
        return { title: "Can’t do this as this profile", message: detail || "Switch to a profile that follows this account to do this.", offersSwitch: true };
    }
    if (code === "for_you_profile_parent_off") {
        return { title: "For You profiles are off", message: "A parent turned off For You profiles.", offersSwitch: false };
    }
    return null;
}

// ---- errors ---------------------------------------------------------------------

export function errorCode(error) {
    const detail = error?.detail;
    return (detail && typeof detail === "object" ? detail.code : null) || error?.code || null;
}

function serverDetail(error) {
    const detail = error?.detail;
    if (typeof detail === "string") return detail;
    if (detail && typeof detail === "object" && typeof detail.message === "string") return detail.message;
    return "";
}

const CONNECTION = "Couldn't reach Valid. Check your connection, then try again.";

/**
 * UserFacingError.message(for:): the server's sentence when it reads as one
 * (at most 200 characters, no markup or JSON), else the status's line, else
 * `fallback`. A dropped connection: CONNECTION.
 */
export function errorMessage(error, fallback = "Please try again.") {
    const status = Number(error?.status);
    if (!error || (!status && (error.name === "TypeError" || error.code === "network_failure" || error.code === "offline" || error.code === "request_timeout"))) {
        return error?.code === "request_timeout" ? "That took too long. Please try again." : CONNECTION;
    }
    const text = serverDetail(error).trim();
    if (text && text.length <= 200 && !text.includes("<") && !text.includes("{")) return text;
    if (status === 401 || status === 403) return "You don't have access to that anymore.";
    if (status === 404) return "That's no longer available.";
    if (status === 408 || status === 504) return "That took too long. Please try again.";
    if (status === 429) return "Too many attempts. Please wait a moment and try again.";
    if (status >= 500 && status <= 599) return "Valid is temporarily unavailable. Please try again shortly.";
    return fallback;
}

// ---- comments -------------------------------------------------------------------

export const isReply = (comment) => Boolean(comment?.root_comment_id);
export const threadId = (comment) => String(comment.root_comment_id || comment.id);
export const rowId = (comment) => String(comment._localId || comment.id);
/** PostCommentAuthor.handle */
export function handleOf(author = {}) {
    return author.username ? `@${author.username}` : author.is_mine ? "You" : "Someone";
}
export const isMine = (comment, userId) => Boolean(comment?.author?.is_mine) || String(comment?.author?.user_id || "") === String(userId || "");
export const isProfileAuthor = (comment) => comment?.author?.identity_kind === "alt";

function newRequestId() {
    if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * CommentAction.available: the menu's rows for one comment, in order.
 * @returns {Array<{ id: string, title: string, destructive: boolean, name?: string }>}
 */
export function commentActions({ mine, canReply, hasText, canDelete, blockName = null, canVideoReply = false }) {
    const actions = [];
    if (canReply) actions.push({ id: "reply", title: "Reply", destructive: false });
    if (canVideoReply) actions.push({ id: "videoReply", title: "Reply with video", destructive: false });
    if (hasText) actions.push({ id: "copy", title: "Copy text", destructive: false });
    if (!mine) actions.push({ id: "report", title: "Report…", destructive: true });
    if (canDelete) actions.push({ id: "delete", title: "Delete comment", destructive: true });
    if (!mine && blockName) actions.push({ id: "block", title: `Block ${blockName}`, destructive: true, name: blockName });
    return actions;
}

/** CommentActionSheets.deleteMessage */
export function deleteMessage(replyCount) {
    if (!(replyCount > 0)) return "";
    return `Its ${replyCount === 1 ? "reply goes" : `${replyCount} replies go`} with it.`;
}

/** The title: the rail's count with this sheet's changes, less what the viewer reported. */
export function sheetTitle(shown) {
    const n = Math.max(0, Number(shown) || 0);
    if (n === 0) return "Comments";
    if (n === 1) return "1 comment";
    return `${formatShort(n)} comments`;
}

/** ForYouCommentThreadToggle */
export function threadToggleText(hidden, open) {
    if (hidden > 0) return open ? `View ${hidden} more` : hidden === 1 ? "View 1 reply" : `View ${hidden} replies`;
    return "";
}

/** ForYouCommentReviewLine */
export function reviewLine(review) {
    if (review === "requested") return "Only you can see this · Checking again";
    if (review === "reviewed") return "Only you can see this · Checked again";
    return "Only you can see this";
}

export class CommentsModel {
    /**
     * @param {object} options
     * @param {string} options.userId
     * @param {object} options.post the post (`id`, `counts.comments`)
     * @param {object} options.data comments-api.js
     * @param {(delta: number) => void} [options.onCountChange]
     * @param {(identityId: string) => void} [options.onBlocked] For You drops the profile's posts
     * @param {(state: CommentsModel) => void} [options.onChange]
     */
    constructor({ userId, post, data, canWriteLike = () => true, onCountChange = () => {}, onBlocked = () => {}, onChange = () => {}, cached = null }) {
        this.userId = String(userId);
        this.postId = String(post.id);
        this.railCount = Number(post.counts?.comments) || 0;
        this.data = data;
        this.onCountChange = onCountChange;
        this.onBlocked = onBlocked;
        this.onChange = onChange;
        this.comments = [];
        this.replies = new Map();
        this.expanded = new Set();
        this.loadingReplies = new Set();
        /** Fetched threads: their next page ({ offset, cursor }) or null once all are here. */
        this.repliesNext = new Map();
        this.replyTarget = null;
        this.isLoading = false;
        // Nothing to show: "No comments yet" at once, while the page is read.
        this.loadedOnce = this.railCount === 0;
        this.loadFailed = false;
        this.canComment = true;
        this.refusal = null;
        this.commentsOff = false;
        this.isPostOwner = false;
        this.canReviewFiltered = false;
        this.isSending = false;
        this.requiresProfile = false;
        this.identity = null;
        this.countDelta = 0;
        this.hiddenForViewer = 0;
        this.pendingActions = new Set();
        this.likeWrites = new Map();
        this.canWriteLike = canWriteLike;
        this.notice = null;
        this.draft = "";
        this.nudge = null;
        this.nudgeAnswer = "ask";
        this.pendingSend = null;
        this.next = { offset: null, cursor: null };
        this.focusedCommentId = null;
        this.focusNotice = null;
        /** One-shot scroll: { target: rowId, reason: "sent" | "focus", atTop }. */
        this.scrollIntent = null;
        /** Set by `send` for the sheet: an alert, the profile gate, a support card. */
        this.alert = null;
        this.profileRefusal = null;
        this.needsProfileToSend = false;
        this.support = null;
        /** The comment's image or sticker (ForYouCommentImages): checked on Send. */
        this.images = {
            attachment: null, preparing: false, errorMessage: null, paused: false, pausedMessage: IMAGES.pausedDefault,
            showsStickers: false, stickers: [], stickersLoaded: false, stickersFailed: false,
            passed: null, failed: null,
        };
        /** The comment's GIPHY GIF (ForYouCommentGifs): sent instead of an image. */
        this.gifs = { attachment: null, picking: false, blocked: GIFS_BLOCKED.has(String(userId)), errorMessage: null };
        if (cached) this.#apply(cached);
    }

    changed() { this.onChange(this); }

    // ---- reading ----------------------------------------------------------------

    get title() {
        const shown = Math.max(this.railCount + this.countDelta - this.hiddenForViewer, this.comments.filter((comment) => !comment.held).length);
        return sheetTitle(shown);
    }

    get allLoaded() { return this.next.cursor == null && this.next.offset == null; }

    get draftIsSendable() {
        const text = this.draft.trim();
        const attached = Boolean(this.images.attachment || this.gifs.attachment);
        return this.canComment && !this.isSending && !this.images.preparing && (text.length > 0 || attached)
            && graphemeCount(text) <= MAX_CHARACTERS;
    }

    get canSend() { return this.draftIsSendable && (!this.requiresProfile || Boolean(this.identity)); }

    setRequiresProfile(required) {
        this.requiresProfile = Boolean(required);
        if (!required) this.identity = null;
        this.changed();
    }

    setIdentity(identity) {
        if (this.isSending) return;
        this.identity = identity || null;
        this.changed();
    }

    shownReplies(comment) {
        return this.expanded.has(String(comment.id)) ? this.replies.get(String(comment.id)) || [] : [];
    }

    hiddenReplyCount(comment) {
        const id = String(comment.id);
        const shown = this.expanded.has(id) ? (this.replies.get(id) || []).filter((reply) => !reply.held).length : 0;
        return Math.max(0, (Number(comment.reply_count) || 0) - shown);
    }

    find(id) {
        const key = String(id);
        const top = this.comments.find((comment) => String(comment.id) === key);
        if (top) return top;
        for (const thread of this.replies.values()) {
            const reply = thread.find((comment) => String(comment.id) === key);
            if (reply) return reply;
        }
        return null;
    }

    #apply(page) {
        this.next = { offset: page.next_offset ?? null, cursor: page.next_cursor ?? null };
        this.canComment = page.can_comment !== false;
        this.refusal = this.canComment ? null : refusalText(page.reason);
        this.commentsOff = Boolean(page.comments_off);
        this.isPostOwner = Boolean(page.is_post_owner);
        this.canReviewFiltered = Boolean(page.can_review_filtered) && this.isPostOwner;
    }

    /** A reload's first page, the comments still on their way kept at the top. */
    #keepingSent(page) {
        const sending = this.comments.filter((comment) => comment._pending);
        const rows = new Map(this.comments.filter((comment) => comment._localId).map((comment) => [String(comment.id), comment._localId]));
        return [...sending, ...page.map((comment) => (rows.has(String(comment.id)) ? { ...comment, _localId: rows.get(String(comment.id)) } : comment))];
    }

    async load() {
        if (this.isLoading) return;
        this.isLoading = true;
        this.changed();
        try {
            const page = await this.data.comments(this.postId, { offset: 0 });
            this.loadFailed = false;
            this.#apply(page || {});
            this.comments = this.#keepingSent(page?.comments || []);
            this.hiddenForViewer = Math.max(0, Number(page?.viewer_hidden_count) || 0);
        } catch (_) {
            this.loadFailed = this.comments.length === 0;
        } finally {
            this.isLoading = false;
            this.loadedOnce = true;
            this.changed();
        }
    }

    /** A notification's comment (ForYouCommentsModel.load(focus:)). */
    async focus(commentId, rootCommentId = null) {
        const target = commentId || rootCommentId;
        if (!target) return;
        this.pendingFocus = String(target);
        this.pendingRoot = rootCommentId ? String(rootCommentId) : null;
        await this.#resolveFocus();
    }

    async retryFocus() { await this.#resolveFocus(); }

    dismissFocusNotice() { this.focusNotice = null; this.changed(); }

    async #resolveFocus() {
        const target = this.pendingFocus;
        if (!target) return;
        this.focusNotice = null;
        try {
            const context = await this.data.context(target);
            const root = context.root, comment = context.target;
            if (String(comment.id) !== String(root.id)) await this.#openThread(String(root.id));
            if (!this.comments.some((item) => String(item.id) === String(root.id))) this.comments.unshift(root);
            const rootId = String(root.id);
            if (String(comment.id) !== rootId) {
                const thread = this.replies.get(rootId) || [];
                if (!thread.some((item) => String(item.id) === String(comment.id))) {
                    this.replies.set(rootId, [...thread, comment]);
                    this.repliesNext.set(rootId, context.replies_cursor ? { offset: null, cursor: context.replies_cursor } : null);
                }
                this.expanded.add(rootId);
            }
            this.pendingFocus = null;
            this.focusedCommentId = String(comment.id);
            this.scrollIntent = { target: rowId(this.find(comment.id) || comment), reason: "focus", atTop: false };
        } catch (error) {
            if (error?.status === 404 && errorCode(error) === "comment_unavailable") {
                this.#focusUnavailable();
            } else if (error?.status === 404 || error?.status === 405) {
                // A server from before the context read: open the thread by id, as it did.
                if (this.pendingRoot) await this.#openThread(this.pendingRoot);
                const found = this.find(target);
                if (found) {
                    this.pendingFocus = null;
                    this.focusedCommentId = String(found.id);
                    this.scrollIntent = { target: rowId(found), reason: "focus", atTop: false };
                } else {
                    this.#focusUnavailable();
                }
            } else {
                this.focusNotice = "failed";
            }
        }
        this.changed();
    }

    #focusUnavailable() {
        this.pendingFocus = null;
        this.focusedCommentId = null;
        this.focusNotice = "unavailable";
    }

    async #openThread(root) {
        if (this.repliesNext.has(root)) { this.expanded.add(root); return; }
        try {
            const page = await this.data.replies(root, { offset: 0 });
            this.replies.set(root, page?.replies || []);
            this.repliesNext.set(root, nextOf(page));
            this.expanded.add(root);
        } catch (_) {
            // The thread is gone (deleted or hidden): the sheet still opens.
        }
    }

    /** The next page, once a shown comment is within PREFETCH_DISTANCE of the end. */
    async loadMoreIfNeeded(commentId) {
        const near = this.comments.slice(-PREFETCH_DISTANCE).some((comment) => String(comment.id) === String(commentId));
        if (!near || this.allLoaded || this.isLoading) return;
        this.isLoading = true;
        try {
            const page = this.next.cursor
                ? await this.data.comments(this.postId, { cursor: this.next.cursor })
                : await this.data.comments(this.postId, { offset: this.next.offset });
            this.#apply(page || {});
            const seen = new Set(this.comments.map((comment) => String(comment.id)));
            this.comments = [...this.comments, ...(page?.comments || []).filter((comment) => !seen.has(String(comment.id)))];
        } catch (_) {
            // The next scroll asks again.
        } finally {
            this.isLoading = false;
            this.changed();
        }
    }

    /** Opens a thread, or loads its next page of replies; a closed fetched thread just opens. */
    async loadReplies(comment) {
        const root = String(comment.id);
        if (isReply(comment) || this.loadingReplies.has(root)) return;
        const fetched = this.repliesNext.has(root);
        if (fetched && !this.expanded.has(root)) {
            this.expanded.add(root);
            this.changed();
            return;
        }
        const next = fetched ? this.repliesNext.get(root) : { offset: 0, cursor: null };
        if (!next || (next.cursor == null && next.offset == null)) return;
        this.loadingReplies.add(root);
        this.changed();
        try {
            const page = next.cursor
                ? await this.data.replies(root, { cursor: next.cursor })
                : await this.data.replies(root, { offset: next.offset });
            const local = this.replies.get(root) || [];
            const incoming = new Set((page?.replies || []).map((reply) => String(reply.id)));
            const kept = fetched ? local.filter((reply) => !incoming.has(String(reply.id))) : [];
            const sentHere = fetched ? [] : local.filter((reply) => !incoming.has(String(reply.id)));
            this.replies.set(root, [...kept, ...(page?.replies || []), ...sentHere]);
            this.repliesNext.set(root, nextOf(page));
            this.expanded.add(root);
        } catch (error) {
            this.alert = { title: "Something went wrong", message: errorMessage(error) };
        } finally {
            this.loadingReplies.delete(root);
            this.changed();
        }
    }

    hideReplies(comment) {
        this.expanded.delete(String(comment.id));
        this.changed();
    }

    // ---- writing ----------------------------------------------------------------

    startReply(comment) {
        if (!this.canComment || comment.held || comment._pending) return;
        this.replyTarget = comment;
        this.changed();
    }

    cancelReply() {
        this.replyTarget = null;
        this.changed();
    }

    /**
     * Sends the draft (a reply when one was chosen). It shows at once,
     * "Posting…", counted, the composer cleared; the server's answer then
     * takes its row: posted, held (shown to its author only, uncounted), a
     * nudge (it leaves; Edit or Post anyway), or refused (it leaves, the words
     * and the reply come back to the composer with the error). Send again
     * resends with the same request id, so a retry never posts twice.
     */
    async send() {
        if (!this.canSend) return;
        const text = this.draft.trim();
        const target = this.replyTarget;
        const identityId = this.identity?.id ? String(this.identity.id) : null;
        // A GIF goes out instead of an image, never with one.
        const gif = this.gifs.attachment;
        this.gifs.attachment = null;
        const attachment = gif ? null : this.images.attachment;
        this.images.attachment = null;
        const key = JSON.stringify([text, target ? String(target.id) : null, identityId, gif?.id || null, attachmentKey(attachment)]);
        const requestId = this.pendingSend?.key === key ? this.pendingSend.requestId : newRequestId();
        this.pendingSend = { key, requestId };
        this.isSending = true;
        this.draft = "";
        this.replyTarget = null;
        const answer = this.nudgeAnswer;
        const sending = this.#placeholder(text, target, requestId);
        if (gif) sending.gif = gif;
        if (attachment?.kind === "photo") sending._localImage = attachment;
        if (attachment?.kind === "sticker") sending.image = stickerImage(attachment.sticker);
        this.#insertSending(sending);
        this.scrollIntent = { target: rowId(sending), reason: "sent", atTop: !isReply(sending) };
        this.changed();
        try {
            // The image's check first (1-3 s), while the row says "Posting…".
            const imageId = attachment ? await this.#passedImageId(attachment) : null;
            const comment = await this.data.add(this.postId, {
                body: text, parentId: target ? String(target.id) : null, requestId, identityId, nudge: answer,
                imageId, gifId: gif?.id || null,
            });
            if (attachment && this.images.passed?.key === attachmentKey(attachment)) this.images.passed = null;
            this.pendingSend = null;
            this.nudgeAnswer = "ask";
            this.#settle(sending, comment);
            if (comment?.support?.kind === "self_harm") this.support = comment.support;
        } catch (error) {
            this.#takeBack(sending);
            if (!this.draft) this.draft = text;
            if (!this.replyTarget && target && this.find(target.id)) this.replyTarget = target;
            if (attachment) this.#putBackImage(attachment, error);
            if (gif && !gifRefusal(error) && !this.gifs.attachment) this.gifs.attachment = gif;
            const code = errorCode(error);
            if (this.#absorbImageRefusal(error) || this.#absorbGifRefusal(error)) {
                // Under the composer, not an alert; the words are back in the field.
            } else if (error instanceof CommentImageError) {
                this.alert = { title: error.title, message: error.message };
            } else if (code === NUDGE.code) {
                // Nothing was posted: the words wait for Edit or Post anyway.
                const message = serverDetail(error).trim();
                this.nudge = { text, message: message || NUDGE.message };
            } else if (profileRefusal(error)) {
                this.profileRefusal = profileRefusal(error);
            } else if (code === "for_you_profile_required") {
                this.needsProfileToSend = true;
            } else {
                this.alert = { title: "Something went wrong", message: errorMessage(error) };
                if (error?.status === 403) {
                    this.canComment = false;
                    this.refusal = refusalText(code);
                    this.replyTarget = null;
                } else if (code === "comment_unavailable") {
                    this.replyTarget = null;
                }
            }
        } finally {
            // A retry owns its preview until the user removes it or the send settles.
            if (attachment?.kind === "photo" && attachment !== this.images.attachment && !this.#rowsUse(attachment.url)) {
                URL.revokeObjectURL?.(attachment.url);
            }
            this.isSending = false;
            this.changed();
        }
    }

    // ---- the image or sticker (ForYouCommentImages) ----------------------------------

    /** A photo picked: shrunk and re-encoded first (`prepare`: no metadata). */
    async attachPhoto(file, prepare) {
        if (this.images.paused) return;
        this.images.preparing = true;
        this.changed();
        let prepared = null;
        try { prepared = await prepare(file); } catch (_) { prepared = null; }
        this.images.preparing = false;
        if (!prepared) {
            this.images.errorMessage = IMAGES.unreadable;
        } else {
            this.images.errorMessage = null;
            this.#dropAttachment();
            this.images.attachment = { kind: "photo", ...prepared };
            this.gifs.attachment = null;
        }
        this.changed();
    }

    attachSticker(sticker) {
        this.images.errorMessage = null;
        this.#dropAttachment();
        this.images.attachment = { kind: "sticker", sticker };
        this.images.showsStickers = false;
        this.gifs.attachment = null;
        this.changed();
    }

    removeImage() {
        this.#dropAttachment();
        this.images.attachment = null;
        this.images.errorMessage = null;
        this.changed();
    }

    #dropAttachment() {
        const old = this.images.attachment;
        if (old?.kind === "photo" && old.url && !this.#rowsUse(old.url)) URL.revokeObjectURL?.(old.url);
    }

    #rowsUse(url) {
        return [...this.comments, ...[...this.replies.values()].flat()].some((comment) => comment._localImage?.url === url);
    }

    async toggleStickers() {
        this.images.showsStickers = !this.images.showsStickers;
        this.changed();
        if (!this.images.showsStickers || this.images.stickersLoaded) return;
        try {
            this.images.stickers = await this.data.savedStickers();
            this.images.stickersLoaded = true;
            this.images.stickersFailed = false;
        } catch (_) {
            this.images.stickersFailed = true;
        }
        this.changed();
    }

    #pauseImages(message) {
        this.#dropAttachment();
        const text = String(message || "").trim();
        Object.assign(this.images, {
            paused: true, pausedMessage: text || IMAGES.pausedDefault, attachment: null, passed: null, failed: null,
            showsStickers: false, errorMessage: null,
        });
        this.changed();
    }

    /** The id of this image once it passed the check: uploaded now, the earlier pass reused, or a failed check run again. */
    async #passedImageId(attachment) {
        const key = attachmentKey(attachment);
        if (this.images.passed?.key === key) return this.images.passed.id;
        let result;
        if (this.images.failed?.key === key) result = await this.data.retryCheck(this.images.failed.id);
        else if (attachment.kind === "photo") result = await this.data.uploadPhoto(attachment.blob);
        else result = await this.data.useSticker(String(attachment.sticker.id));
        const state = ["passed", "blocked", "failed", "checking"].includes(result?.state) ? result.state : "failed";
        if (state === "passed") {
            this.images.passed = { key, id: String(result.id) };
            this.images.failed = null;
            return String(result.id);
        }
        if (state === "blocked") {
            this.images.failed = null;
            throw new CommentImageError("blocked");
        }
        this.images.failed = { key, id: String(result.id) };
        throw new CommentImageError("unavailable");
    }

    /** A send that didn't go out: the image comes back, unless it was blocked, too large, or images are now paused. */
    #putBackImage(attachment, error) {
        if (error instanceof CommentImageError && error.kind === "blocked") return;
        const code = errorCode(error);
        if (code === IMAGES.pausedCode || code === IMAGES.tooLargeCode) return;
        if (!this.images.attachment) this.images.attachment = attachment;
    }

    #absorbImageRefusal(error) {
        const code = errorCode(error);
        if (code === IMAGES.pausedCode) {
            this.#pauseImages(null);
            return true;
        }
        if (code === IMAGES.rateLimitedCode || code === IMAGES.tooLargeCode) {
            this.images.errorMessage = serverDetail(error).trim() || IMAGES.blockedMessage;
            return true;
        }
        return false;
    }

    // ---- the GIF (ForYouCommentGifs) -----------------------------------------------

    toggleGifPicker() {
        if (this.gifs.blocked) return;
        this.gifs.picking = !this.gifs.picking;
        if (this.gifs.picking) this.gifs.errorMessage = null;
        this.changed();
    }

    closeGifPicker() {
        if (!this.gifs.picking) return;
        this.gifs.picking = false;
        this.changed();
    }

    /** A GIF tapped: attached (an image goes), the picker closed; the sheet sends it at once. */
    attachGif(gif) {
        this.gifs.errorMessage = null;
        this.gifs.attachment = gif;
        this.gifs.picking = false;
        this.#dropAttachment();
        this.images.attachment = null;
        this.changed();
    }

    removeGif() {
        this.gifs.attachment = null;
        this.gifs.errorMessage = null;
        this.changed();
    }

    /** GIFs aren't for this account (age, a parent's switch, off): the button goes, while the app runs. */
    blockGifs() {
        GIFS_BLOCKED.add(this.userId);
        Object.assign(this.gifs, { blocked: true, picking: false, attachment: null });
        this.changed();
    }

    #absorbGifRefusal(error) {
        const refusal = gifRefusal(error);
        if (!refusal) return false;
        if (refusal !== "gif_unavailable") this.blockGifs();
        this.gifs.errorMessage = GIFS.refusals[refusal];
        return true;
    }

    /** ForYouSentComment.placeholder */
    #placeholder(text, target, requestId) {
        const shown = [...this.comments, ...[...this.replies.values()].flat()];
        let author;
        if (this.identity) {
            const earlier = shown.find((comment) => String(comment.author?.user_id) === String(this.identity.id) && !comment._pending)?.author;
            author = {
                user_id: String(this.identity.id), username: this.identity.username, identity_kind: "alt", is_mine: true,
                has_avatar: this.identity.has_avatar ?? earlier?.has_avatar, avatar_url: earlier?.avatar_url ?? null,
                creator_badge: Boolean(this.identity.creator_badge ?? earlier?.creator_badge),
            };
        } else {
            author = shown.find((comment) => String(comment.author?.user_id) === this.userId && !comment._pending)?.author
                || { user_id: this.userId, username: null, is_mine: true };
        }
        return {
            id: requestId, _localId: requestId, _pending: true, post_id: this.postId, body: text,
            created_at: new Date().toISOString(), like_count: 0, liked: false, author, by_post_owner: false,
            held: false, can_delete: false, root_comment_id: target ? threadId(target) : null,
            parent_comment_id: target ? String(target.id) : null, reply_count: 0,
            reply_to_username: target && isReply(target) ? target.author?.username || null : null,
        };
    }

    #insertSending(comment) {
        if (isReply(comment)) {
            const root = threadId(comment);
            this.replies.set(root, [...(this.replies.get(root) || []), comment]);
            this.expanded.add(root);
            this.#update(root, (item) => { item.reply_count = (Number(item.reply_count) || 0) + 1; });
        } else {
            this.comments.unshift(comment);
        }
        this.#changeCount(1);
    }

    #settle(sending, comment) {
        if (!comment || this.find(comment.id)) return void this.#takeBack(sending);
        const settled = { ...comment, _localId: sending._localId };
        this.#replaceRow(rowId(sending), settled);
        if (settled.held) {
            if (isReply(settled)) this.#update(threadId(settled), (item) => { item.reply_count = Math.max(0, (Number(item.reply_count) || 0) - 1); });
            this.#changeCount(-1);
        }
    }

    #takeBack(sending) {
        const row = rowId(sending);
        if (isReply(sending)) {
            const root = threadId(sending);
            const thread = this.replies.get(root) || [];
            const kept = thread.filter((item) => !(rowId(item) === row && item._pending));
            if (kept.length < thread.length) {
                this.replies.set(root, kept);
                this.#update(root, (item) => { item.reply_count = Math.max(0, (Number(item.reply_count) || 0) - 1); });
                this.#changeCount(-1);
            }
        } else {
            const before = this.comments.length;
            this.comments = this.comments.filter((item) => !(rowId(item) === row && item._pending));
            if (this.comments.length < before) this.#changeCount(-1);
        }
        if (this.scrollIntent?.target === row) this.scrollIntent = null;
    }

    #replaceRow(row, comment) {
        const index = this.comments.findIndex((item) => rowId(item) === row);
        if (index >= 0) { this.comments[index] = comment; return; }
        for (const [root, thread] of this.replies) {
            const at = thread.findIndex((item) => rowId(item) === row);
            if (at >= 0) {
                const next = [...thread];
                next[at] = comment;
                this.replies.set(root, next);
                return;
            }
        }
    }

    /** Edit after a nudge: the words stay, and the next send says it was edited. */
    editAfterNudge() {
        if (!this.nudge) return;
        this.draft = this.nudge.text;
        this.nudge = null;
        this.nudgeAnswer = "edited";
        this.changed();
    }

    async postAnyway() {
        if (!this.nudge) return;
        this.draft = this.nudge.text;
        this.nudge = null;
        this.nudgeAnswer = "posted_anyway";
        await this.send();
    }

    toggleLike(comment) {
        const id = String(comment.id);
        const current = this.find(id);
        const actor = this.canWriteLike();
        if (!actor || !current || current.held || current._pending) return;
        const entry = this.likeWrites.get(id) || {
            actor, liked: Boolean(current.liked), count: Number(current.like_count) || 0,
        };
        if (entry.actor !== actor) return;
        entry.wanted = !current.liked;
        this.#update(id, item => {
            item.liked = entry.wanted;
            item.like_count = Math.max(0, entry.count + Number(entry.wanted) - Number(entry.liked));
        });
        this.changed();
        if (!entry.pending) {
            this.likeWrites.set(id, entry);
            entry.pending = this.#sendLike(id, entry);
        }
        return entry.pending;
    }

    // Keep only the final intent during an outstanding write. The API returns
    // a fresh count including likes by other viewers.
    async #sendLike(id, entry) {
        try {
            while (this.find(id) && entry.actor === this.canWriteLike() && entry.wanted !== entry.liked) {
                const liked = entry.wanted;
                entry.count = await this.data.setLike(id, liked);
                entry.liked = liked;
            }
        } catch (error) {
            if (entry.actor === this.canWriteLike()) this.profileRefusal = profileRefusal(error);
        } finally {
            this.likeWrites.delete(id);
            if (entry.actor === this.canWriteLike()) {
                this.#update(id, item => { item.liked = entry.liked; item.like_count = entry.count; });
                this.changed();
            }
        }
    }

    /** Deletes a comment (yours, or any on your post); a top comment takes its replies. */
    async delete(comment) {
        const current = this.find(comment.id);
        if (!current?.can_delete || this.pendingActions.has(String(current.id))) return false;
        this.pendingActions.add(String(current.id));
        const removal = this.#takeOut(current);
        this.changed();
        try {
            await this.data.remove(String(current.id));
        } catch (error) {
            if (error?.status !== 404) {
                this.#putBack(removal);
                this.notice = NOTICES.deleteFailed;
                this.pendingActions.delete(String(current.id));
                this.changed();
                return false;
            }
        }
        this.pendingActions.delete(String(current.id));
        if (removal.visible > 0) this.#changeCount(-removal.visible);
        this.notice = NOTICES.deleted;
        this.changed();
        return true;
    }

    /** Reports someone's comment: it (and a top comment's thread) leaves this viewer's list at once. */
    async report(comment, reason) {
        const current = this.find(comment.id);
        if (!current || isMine(current, this.userId) || this.pendingActions.has(String(current.id))) return false;
        this.pendingActions.add(String(current.id));
        const removal = this.#takeOut(current);
        this.hiddenForViewer += removal.visible;
        this.changed();
        try {
            await this.data.report(String(current.id), reason);
            this.notice = NOTICES.reported;
            return true;
        } catch (error) {
            this.#putBack(removal);
            this.hiddenForViewer = Math.max(0, this.hiddenForViewer - removal.visible);
            this.notice = NOTICES.reportFailed(error);
            return false;
        } finally {
            this.pendingActions.delete(String(current.id));
            this.changed();
        }
    }

    /** "Ask to check again" on the viewer's own held comment, once. */
    async askForReview(comment) {
        const current = this.find(comment.id);
        if (!current || current.review !== "available" || this.pendingActions.has(String(current.id))) return false;
        this.pendingActions.add(String(current.id));
        this.changed();
        try {
            await this.data.requestReview(this.postId, String(current.id));
        } catch (error) {
            if (error?.status !== 409) {
                this.notice = NOTICES.reviewFailed;
                this.pendingActions.delete(String(current.id));
                this.changed();
                return false;
            }
        }
        this.pendingActions.delete(String(current.id));
        this.#update(current.id, (item) => { item.review = "requested"; });
        this.notice = NOTICES.reviewRequested;
        this.changed();
        return true;
    }

    /** Blocks the For You profile that wrote `comment`; its comments leave once the server agrees. */
    async blockAuthor(comment) {
        const current = this.find(comment.id);
        if (!current || !isProfileAuthor(current) || isMine(current, this.userId) || this.pendingActions.has(String(current.id))) return false;
        const handle = handleOf(current.author);
        this.pendingActions.add(String(current.id));
        this.changed();
        try {
            await this.data.blockAuthor(String(current.author.user_id), String(current.id));
            this.removeByAuthor(String(current.author.user_id));
            this.onBlocked(String(current.author.user_id));
            this.notice = NOTICES.blocked(handle);
            return true;
        } catch (error) {
            this.notice = NOTICES.blockFailed(handle, error);
            return false;
        } finally {
            this.pendingActions.delete(String(current.id));
            this.changed();
        }
    }

    /** A blocked profile's comments and replies (and threads under its comments) leave at once. */
    removeByAuthor(authorId) {
        const mine = (comment) => String(comment.author?.user_id) === String(authorId);
        const authored = [...this.comments.filter(mine), ...[...this.replies.values()].flatMap((thread) => thread.filter(mine))];
        if (!authored.length) return;
        const gone = new Set(authored.map((comment) => String(comment.id)));
        for (const comment of authored) this.#remove(comment);
        if (this.replyTarget && (gone.has(String(this.replyTarget.id)) || gone.has(threadId(this.replyTarget)))) this.replyTarget = null;
        this.changed();
    }

    /** A flagged comment the owner showed: back for everyone, so it joins the list and the count. */
    insertShown(comment) {
        if (this.find(comment.id)) return;
        if (isReply(comment)) {
            const root = threadId(comment);
            const thread = this.replies.get(root);
            if (thread) this.replies.set(root, [...thread, comment].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)));
            this.#update(root, (item) => { item.reply_count = (Number(item.reply_count) || 0) + 1; });
            this.#changeCount(1);
        } else {
            this.comments.unshift(comment);
            this.#changeCount(1 + (Number(comment.reply_count) || 0));
        }
        this.changed();
    }

    // ---- lists ------------------------------------------------------------------

    #changeCount(delta) {
        this.countDelta += delta;
        this.onCountChange(delta);
    }

    #update(id, change) {
        const key = String(id);
        const index = this.comments.findIndex((item) => String(item.id) === key);
        if (index >= 0) {
            const next = { ...this.comments[index] };
            change(next);
            this.comments[index] = next;
            return;
        }
        for (const [root, thread] of this.replies) {
            const at = thread.findIndex((item) => String(item.id) === key);
            if (at >= 0) {
                const next = [...thread];
                next[at] = { ...thread[at] };
                change(next[at]);
                this.replies.set(root, next);
                return;
            }
        }
    }

    #takeOut(comment) {
        const list = isReply(comment) ? this.replies.get(threadId(comment)) || [] : this.comments;
        const index = Math.max(0, list.findIndex((item) => String(item.id) === String(comment.id)));
        const removal = { comment, index, previousId: index > 0 ? String(list[index - 1].id) : null, visible: 0, replyTarget: null };
        if (!isReply(comment)) {
            const id = String(comment.id);
            removal.thread = this.replies.get(id);
            removal.threadExpanded = this.expanded.has(id);
            removal.threadNext = this.repliesNext.has(id) ? { value: this.repliesNext.get(id) } : null;
        }
        removal.visible = this.#remove(comment);
        if (this.replyTarget && (String(this.replyTarget.id) === String(comment.id) || (!isReply(comment) && threadId(this.replyTarget) === String(comment.id)))) {
            removal.replyTarget = this.replyTarget;
            this.replyTarget = null;
        }
        return removal;
    }

    #putBack(removal) {
        const { comment } = removal;
        const restoreReply = () => {
            if (!this.replyTarget && removal.replyTarget && this.find(removal.replyTarget.id)) this.replyTarget = removal.replyTarget;
        };
        if (this.find(comment.id)) return restoreReply();
        const place = (list) => {
            const after = removal.previousId ? list.findIndex((item) => String(item.id) === removal.previousId) : -1;
            return after >= 0 ? after + 1 : Math.min(removal.index, list.length);
        };
        if (isReply(comment)) {
            const root = threadId(comment);
            if (!this.comments.some((item) => String(item.id) === root)) return restoreReply();
            const thread = [...(this.replies.get(root) || [])];
            thread.splice(place(thread), 0, comment);
            this.replies.set(root, thread);
            if (!comment.held) this.#update(root, (item) => { item.reply_count = (Number(item.reply_count) || 0) + 1; });
            return restoreReply();
        }
        this.comments.splice(place(this.comments), 0, comment);
        const id = String(comment.id);
        if (removal.thread) this.replies.set(id, removal.thread);
        if (removal.threadExpanded) this.expanded.add(id);
        if (removal.threadNext) this.repliesNext.set(id, removal.threadNext.value);
        restoreReply();
    }

    /** Takes a comment out; returns how many visible comments went with it. */
    #remove(comment) {
        if (isReply(comment)) {
            const root = threadId(comment);
            this.replies.set(root, (this.replies.get(root) || []).filter((item) => String(item.id) !== String(comment.id)));
            if (comment.held) return 0;
            this.#update(root, (item) => { item.reply_count = Math.max(0, (Number(item.reply_count) || 0) - 1); });
            return 1;
        }
        const id = String(comment.id);
        const current = this.comments.find((item) => String(item.id) === id) || comment;
        this.comments = this.comments.filter((item) => String(item.id) !== id);
        this.replies.delete(id);
        this.repliesNext.delete(id);
        this.expanded.delete(id);
        return current.held ? 0 : 1 + (Number(current.reply_count) || 0);
    }
}

function nextOf(page) {
    const cursor = page?.next_cursor ?? null;
    const offset = page?.next_offset ?? null;
    return cursor == null && offset == null ? null : { cursor, offset };
}

/**
 * ForYouFlaggedCommentsModel: the owner's "Community flagged comments".
 * Their words stay concealed until the owner reveals them; Show puts one
 * back for everyone (`onShown`), Delete deletes it.
 */
export class FlaggedModel {
    constructor({ postId, data, onShown = () => {}, onNotice = () => {}, onChange = () => {} }) {
        this.postId = String(postId);
        this.data = data;
        this.onShown = onShown;
        this.onNotice = onNotice;
        this.onChange = onChange;
        this.comments = [];
        this.nextCursor = null;
        this.isLoading = false;
        this.revealed = false;
        this.loadedOnce = false;
        this.deleting = new Set();
        this.showing = new Set();
        this.canShow = true;
    }

    get isAvailable() { return this.comments.length > 0 || this.nextCursor != null; }

    changed() { this.onChange(this); }

    async load() {
        if (this.isLoading) return;
        this.isLoading = true;
        try {
            const page = await this.data.filtered(this.postId);
            this.comments = page?.comments || [];
            this.nextCursor = page?.next_cursor ?? null;
            this.revealed = false;
        } catch (_) {
            // A server without the review (or a failed first read): no section.
        } finally {
            this.isLoading = false;
            this.loadedOnce = true;
            this.changed();
        }
    }

    async loadMore() {
        if (this.isLoading || !this.nextCursor) return;
        this.isLoading = true;
        this.changed();
        try {
            const page = await this.data.filtered(this.postId, { cursor: this.nextCursor });
            const seen = new Set(this.comments.map((comment) => String(comment.id)));
            this.comments = [...this.comments, ...(page?.comments || []).filter((comment) => !seen.has(String(comment.id)))];
            this.nextCursor = page?.next_cursor ?? null;
        } catch (_) {
            this.onNotice(NOTICES.flaggedMoreFailed);
        } finally {
            this.isLoading = false;
            this.changed();
        }
    }

    toggleReveal() { this.revealed = !this.revealed; this.changed(); }

    async show(comment) {
        const id = String(comment.id);
        if (!this.canShow || this.showing.has(id) || !this.comments.some((item) => String(item.id) === id)) return false;
        this.showing.add(id);
        this.changed();
        try {
            const shown = await this.data.show(this.postId, id);
            this.comments = this.comments.filter((item) => String(item.id) !== id);
            this.onNotice(NOTICES.shown);
            this.onShown(shown);
            if (!isReply(comment)) {
                try {
                    const page = await this.data.filtered(this.postId);
                    this.comments = page?.comments || [];
                    this.nextCursor = page?.next_cursor ?? null;
                } catch (_) { /* as it was */ }
            }
            return true;
        } catch (error) {
            const code = errorCode(error);
            if (error?.status === 404 && code === "comment_unavailable") {
                this.comments = this.comments.filter((item) => String(item.id) !== id);
                this.onNotice(NOTICES.showUnavailable);
            } else if (error?.status === 404 || error?.status === 405) {
                this.canShow = false;
                this.onNotice(NOTICES.showMissing);
            } else if (code === "comment_root_hidden") {
                this.onNotice(NOTICES.showRootFirst);
            } else {
                this.onNotice(NOTICES.showFailed);
            }
            return false;
        } finally {
            this.showing.delete(id);
            this.changed();
        }
    }

    async delete(comment) {
        const id = String(comment.id);
        if (!comment.can_delete || this.deleting.has(id)) return false;
        this.deleting.add(id);
        this.changed();
        try {
            await this.data.remove(id);
        } catch (error) {
            if (error?.status !== 404) {
                this.onNotice(NOTICES.flaggedDeleteFailed);
                this.deleting.delete(id);
                this.changed();
                return false;
            }
        }
        this.deleting.delete(id);
        this.comments = this.comments.filter((item) => String(item.id) !== id && String(item.root_comment_id || "") !== id);
        this.onNotice(NOTICES.deleted);
        this.changed();
        return true;
    }
}

// ---- @mentions and #tags (MentionCaption.swift, HashtagCaption.swift, ForYouMentionSuggestions.swift) ----

const HANDLE_CHAR = /[A-Za-z0-9._]/;
const TYPED_HANDLE = /(?:^|\s)@([A-Za-z0-9._]{1,30})$/;

/**
 * The handle being typed where the caret is (`cursor`, UTF-16; null: the
 * end): `@` after a space or at the start and 1 to 30 handle characters,
 * ending at the caret; null inside a word or with none ("maya@x").
 * @returns {{ handle: string, start: number, end: number } | null}
 */
export function typedHandle(text, cursor = null) {
    const value = String(text ?? "");
    if (!value.includes("@")) return null;
    const caret = Math.min(Math.max(0, cursor ?? value.length), value.length);
    if (caret < value.length && HANDLE_CHAR.test(value[caret])) return null;
    const match = TYPED_HANDLE.exec(value.slice(0, caret));
    if (!match) return null;
    const handle = match[1];
    return { handle, start: caret - handle.length - 1, end: caret };
}

/** ForYouTypedToken.replace: the typed handle becomes `@username` and a space; the caret after it. */
export function insertMention(text, cursor, username) {
    const value = String(text ?? "");
    const typed = typedHandle(value, cursor);
    if (!typed) return { text: value, cursor: cursor ?? value.length };
    const spaced = value.slice(typed.end).startsWith(" ");
    const word = `@${username}${spaced ? "" : " "}`;
    return { text: value.slice(0, typed.start) + word + value.slice(typed.end), cursor: typed.start + word.length + (spaced ? 1 : 0) };
}

/** The server's tags that mean "show this to everyone": never stored, no page. */
const TAG_STOPWORDS = new Set(["fyp", "foryou", "foryoupage", "fy", "fypage", "viral", "xyzbca", "trending", "explore"]);
const LINK = /\b(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)+\/\S*/gi;

/** HashtagCaption.normalize: lowercase, 2 to 30 word characters, not a stopword nor only digits. */
export function normalizeTag(tag) {
    const text = String(tag ?? "").trim().replace(/^#+/, "").toLowerCase();
    if (!/^[\p{L}\p{N}_]{2,30}$/u.test(text) || TAG_STOPWORDS.has(text) || /^\p{N}+$/u.test(text)) return null;
    return text;
}

/**
 * A comment's links, in order: each resolved `@handle` (`mentions`) and,
 * when tags link, each `#tag` the server would store. Never one inside a web link.
 * @returns {Array<{ start: number, end: number, kind: "mention" | "tag", identityId?: string, tag?: string }>}
 */
export function commentLinks(text, mentions = [], { tags = false } = {}) {
    const value = String(text ?? "");
    const spans = [];
    if (mentions?.length && value.includes("@")) {
        const byHandle = new Map(mentions.map((mention) => [String(mention.username).toLowerCase(), String(mention.identity_id)]));
        for (const match of value.matchAll(/(?<![\p{L}\p{N}_@.])@([A-Za-z0-9._]{1,30})/gu)) {
            let handle = match[1].toLowerCase();
            let end = match.index + match[0].length;
            // A handle never ends in a dot ("@maya." at a sentence's end).
            while (handle.endsWith(".")) { handle = handle.slice(0, -1); end -= 1; }
            const id = byHandle.get(handle);
            if (id) spans.push({ start: match.index, end, kind: "mention", identityId: id });
        }
    }
    if (tags && value.includes("#")) {
        const links = [...value.matchAll(LINK)].map((match) => [match.index, match.index + match[0].length]);
        for (const match of value.matchAll(/(?<![\p{L}\p{N}_#])#([\p{L}\p{N}_]{2,30})(?![\p{L}\p{N}_])/gu)) {
            const start = match.index, end = start + match[0].length;
            if (links.some(([a, b]) => start < b && end > a)) continue;
            const tag = normalizeTag(match[1]);
            if (tag) spans.push({ start, end, kind: "tag", tag });
        }
    }
    return spans.sort((a, b) => a.start - b.start).filter((span, index, all) => index === 0 || span.start >= all[index - 1].end);
}
