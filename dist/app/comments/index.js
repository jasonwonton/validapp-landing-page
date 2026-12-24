import { alertSheet, confirmSheet } from "../ui-dialogs.js";
import { SAFETY_FLOWS_UNAVAILABLE, confirmBlock } from "../safety/person-safety.js";
import { isContentRefusal, userMessage } from "../user-message.js";

// Someone else's content refused (not visible to this account, or gone): the screen's own line, never the server's sentence.
const readMessage = (error, fallback) => (isContentRefusal(error) ? fallback : userMessage(error, fallback));
import { uiIcon } from "../ui-icons.js";
import { clearRuntimeStyles, setRuntimeStyles } from "../runtime-style.js";

const ROOT_PAGE_SIZE = 30;
// PollCommentsView.swift CommentThreadCache: a reopened thread shows at once for 30 s.
const THREAD_CACHE_TTL_MS = 30_000;
const threadCache = new Map();
// Report reasons: iOS CommentActionSheets (safety/index.js), loaded when Report is tapped.
// Offline, they can't load: say so (chat's line), never a silent tap.
async function safetyFlows(showToast) {
    try {
        return await import("../safety/index.js");
    } catch (_) {
        showToast?.(SAFETY_FLOWS_UNAVAILABLE);
        return null;
    }
}
const REPLY_PAGE_SIZE = 50;
const REACTOR_PAGE_SIZE = 50;
const MAX_ROOTS = 100;
const MAX_REPLIES_PER_ROOT = 100;
const MAX_REACTORS = 100;
const FOCUS_MAX_ROOT_PAGES = 5;
const FOCUS_MAX_REPLY_THREADS = 10;

const REACTIONS = [
    { type: "thumbs_down", emoji: "👎", label: "Thumbs Down" },
    { type: "surprised", emoji: "😮", label: "Surprised" },
    { type: "fire", emoji: "🔥", label: "Fire" },
    { type: "eyes", emoji: "👀", label: "Interesting" },
    { type: "funny", emoji: "😂", label: "Funny" },
    { type: "love", emoji: "❤️", label: "Love" },
];
const REACTION_BY_TYPE = new Map(REACTIONS.map((reaction) => [reaction.type, reaction]));

function newRequestId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return `${Date.now().toString(16)}-${crypto.getRandomValues(new Uint32Array(4)).join("-")}`;
}

function uniqueById(items) {
    const seen = new Set();
    return items.filter((item) => {
        const id = String(item.id ?? `${item.user_id || "row"}:${item.reaction_type || ""}`);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
    });
}

export function createCommentsView(context) {
    const {
        root, api, getUser, getProfile = getUser, escapeHTML, avatarMarkup, relativeTime,
        openDetailScreen, closeDetailScreen, showToast,
    } = context;

    root.innerHTML = `
        <section id="commentsDialog" class="detail-screen comments-screen hidden" role="dialog" aria-modal="true" aria-labelledby="commentsTitle">
            <!-- PollCommentsView: a half-height sheet with a grabber, "Comments" centred and Done on the right. -->
            <div class="comments-sheet">
                <div class="comments-sheet-top" data-comments-drag>
                    <span class="comments-grabber" aria-hidden="true"></span>
                    <div class="comments-header">
                        <span></span>
                        <strong id="commentsTitle">Comments</strong>
                        <button class="sheet-text-control comments-done" type="button" data-close-comments data-focus-on-open>Done</button>
                    </div>
                </div>
                <div class="comments-layout">
                    <div id="commentsContext" class="comments-context"></div>
                    <div id="commentModerationNotice" class="comment-moderation-notice hidden" role="alert"></div>
                    <div id="commentsStatus" class="inline-status" role="status"></div>
                    <div id="commentsList" class="comments-list" aria-live="polite"></div>
                    <button id="loadMoreComments" class="secondary-button hidden" type="button">Load older comments</button>
                </div>
                <form id="commentComposer" class="comment-composer">
                    <div id="commentReplyContext" class="comment-reply-context hidden"></div>
                    <label for="commentDraft" class="visually-hidden">Add a comment</label>
                    <div class="comment-composer-row">
                        <textarea id="commentDraft" rows="1" maxlength="280" placeholder="Add a comment…" required></textarea>
                        <button id="sendComment" class="comment-send-button" type="submit" aria-label="Send" disabled>${uiIcon("send")}</button>
                    </div>
                    <div class="comment-composer-meta"><span id="commentRestriction"></span></div>
                </form>
            </div>
        </section>
        <dialog id="commentReactorsDialog" class="modal comment-reactors-dialog" aria-labelledby="commentReactorsTitle">
            <div class="sheet-heading"><button class="sheet-heading-control" type="button" data-close-comment-reactors>Done</button><h2 id="commentReactorsTitle">Reactions</h2><span></span></div>
            <div id="commentReactorsList" class="comment-reactors-list"></div>
            <button id="loadMoreCommentReactors" class="secondary-button hidden" type="button">Load more</button>
        </dialog>`;

    const $ = (selector) => root.querySelector(selector);
    const dialog = $("#commentsDialog");
    const list = $("#commentsList");
    const draft = $("#commentDraft");
    const sendButton = $("#sendComment");
    const reactorsDialog = $("#commentReactorsDialog");
    let target = null;
    let roots = [];
    let replies = new Map();
    let replyHasMore = new Map();
    let hasMoreRoots = false;
    let replyingTo = null;
    let highlightedCommentId = null;
    let focusSearch = 0;
    let openReactionPickerId = null;
    let pendingCreate = null;
    let creating = false;
    let loading = false;
    const reactionBusy = new Set();
    let moderation = { notice: null, restriction: { is_restricted: false, expires_at: null } };
    let reactorState = { commentId: null, rows: [], hasMore: false, loading: false };

    function installSheetDrag() {
        const sheet = $(".comments-sheet");
        const handle = $("[data-comments-drag]");
        let startY = null;
        handle.addEventListener("pointerdown", (event) => {
            if (event.target.closest("button")) return;
            startY = event.clientY;
            handle.setPointerCapture?.(event.pointerId);
        });
        handle.addEventListener("pointermove", (event) => {
            if (startY === null) return;
            setRuntimeStyles(sheet, { "--sheet-drag": `${Math.max(0, event.clientY - startY)}px` });
        });
        const finish = (event, cancelled = false) => {
            if (startY === null) return;
            const distance = Math.max(0, event.clientY - startY);
            startY = null;
            clearRuntimeStyles(sheet, "--sheet-drag");
            if (!cancelled && distance > 90) closeDetailScreen(dialog);
        };
        handle.addEventListener("pointerup", (event) => finish(event));
        handle.addEventListener("pointercancel", (event) => finish(event, true));
    }

    function targetMethods() {
        if (target?.type === "poll") {
            return {
                list: "listPollComments", replies: "listPollCommentReplies",
                create: "createPollComment", setReaction: "setPollCommentReaction",
                removeReaction: "removePollCommentReaction", reactors: "getPollCommentReactors",
                report: "reportPollComment", delete: "deletePollComment",
            };
        }
        return {
            list: "listFeedActivityComments", replies: "listFeedActivityCommentReplies",
            create: "createFeedActivityComment", setReaction: "setFeedActivityCommentReaction",
            removeReaction: "removeFeedActivityCommentReaction", reactors: "getFeedActivityCommentReactors",
            report: "reportFeedActivityComment", delete: "deleteFeedActivityComment",
        };
    }

    function call(method, ...args) {
        const user = getUser();
        if (!target || !user?.id) throw new Error("Sign in to use comments.");
        return api[targetMethods()[method]](user.id, target.id, ...args);
    }

    function restrictionActive() {
        const restriction = moderation.restriction || {};
        if (!restriction.is_restricted) return false;
        if (!restriction.expires_at) return true;
        return Date.parse(restriction.expires_at) > Date.now();
    }

    function restrictionText() {
        if (!restrictionActive()) return "";
        // PollCommentsView: the composer's place says when commenting comes back.
        const expires = moderation.restriction?.expires_at;
        if (!expires) return "Commenting is currently restricted.";
        return `Commenting available again ${new Date(expires).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.`;
    }

    function commentById(commentId) {
        const id = String(commentId);
        const rootComment = roots.find((comment) => String(comment.id) === id);
        if (rootComment) return rootComment;
        for (const values of replies.values()) {
            const reply = values.find((comment) => String(comment.id) === id);
            if (reply) return reply;
        }
        return null;
    }

    function replaceComment(updated) {
        const id = String(updated.id);
        const rootIndex = roots.findIndex((comment) => String(comment.id) === id);
        if (rootIndex >= 0) roots[rootIndex] = updated;
        for (const [rootId, values] of replies) {
            const index = values.findIndex((comment) => String(comment.id) === id);
            if (index >= 0) {
                const next = [...values];
                next[index] = updated;
                replies.set(rootId, next);
            }
        }
    }

    function renderReactionSummary(comment) {
        const entries = REACTIONS
            .map((reaction) => ({ ...reaction, count: Number(comment.reaction_summary?.[reaction.type] || 0) }))
            .filter((reaction) => reaction.count > 0);
        if (!entries.length) return "";
        return `<button class="comment-reaction-summary" type="button" data-comment-reactors="${escapeHTML(comment.id)}" aria-label="View ${Number(comment.reaction_count || 0)} reactions"><span aria-hidden="true">${entries.slice(0, 3).map((entry) => entry.emoji).join("")}</span><strong>${Number(comment.reaction_count || 0)}</strong></button>`;
    }

    function renderReactionPicker(comment) {
        if (String(openReactionPickerId) !== String(comment.id)) return "";
        return `<div class="comment-reaction-picker" role="group" aria-label="React to comment">${REACTIONS.map((reaction) => `<button type="button" data-comment-reaction="${escapeHTML(comment.id)}:${reaction.type}" aria-label="${escapeHTML(reaction.label)}" aria-pressed="${String(comment.current_user_reaction === reaction.type)}"><span aria-hidden="true">${reaction.emoji}</span></button>`).join("")}</div>`;
    }

    function displayName(comment) {
        return [comment.first_name, comment.last_name].filter(Boolean).join(" ").trim() || "Valid user";
    }

    function renderComment(comment, { reply = false } = {}) {
        if (comment.pending) {
            return `<article class="comment-row ${reply ? "comment-reply" : ""} comment-pending" data-comment-id="${escapeHTML(comment.id)}" aria-busy="true">
            ${avatarMarkup(comment, "row-avatar comment-avatar")}
            <div class="comment-content"><div class="comment-heading"><strong>${escapeHTML(displayName(comment))}</strong><time>Sending…</time></div><p>${escapeHTML(comment.body)}</p></div>
        </article>`;
        }
        const busy = reactionBusy.has(String(comment.id));
        const selected = REACTION_BY_TYPE.get(comment.current_user_reaction);
        // CommentMoreButton: every comment opens iOS's one menu (CommentAction.available).
        const ownAction = commentActions(comment).length
            ? `<button type="button" class="comment-more" data-comment-actions="${escapeHTML(comment.id)}" aria-label="More actions for ${escapeHTML(displayName(comment))}’s comment" aria-haspopup="dialog">•••</button>`
            : "";
        return `<article class="comment-row ${reply ? "comment-reply" : ""} ${String(highlightedCommentId) === String(comment.id) ? "highlighted" : ""}" data-comment-id="${escapeHTML(comment.id)}">
            ${avatarMarkup(comment, "row-avatar comment-avatar")}
            <div class="comment-content">
                <div class="comment-heading"><strong>${escapeHTML(displayName(comment))}</strong><time>${escapeHTML(relativeTime(comment.created_at))}</time></div>
                <p>${escapeHTML(comment.body || "Comment unavailable")}</p>
                <div class="comment-actions">
                    ${restrictionActive() ? "" : `<button type="button" data-reply-comment="${escapeHTML(comment.id)}">Reply</button>`}
                    <button class="${selected ? "selected" : ""}" type="button" data-toggle-comment-reactions="${escapeHTML(comment.id)}" ${busy ? "disabled" : ""}>${selected ? `${selected.emoji} ${escapeHTML(selected.label)}` : "React"}</button>
                    ${ownAction}
                    ${renderReactionSummary(comment)}
                </div>
                ${renderReactionPicker(comment)}
            </div>
        </article>`;
    }

    function renderThread(rootComment) {
        const rootId = String(rootComment.id);
        const loadedReplies = replies.get(rootId);
        const replyMarkup = loadedReplies?.map((reply) => renderComment(reply, { reply: true })).join("") || "";
        const remaining = Math.max(0, Number(rootComment.visible_reply_count || 0) - Number(loadedReplies?.length || 0));
        // PollCommentsView: more while fewer are shown than the count, or the last page was full.
        const loadingMoreAllowed = Boolean(loadedReplies) && (remaining > 0 || replyHasMore.get(rootId) === true) && Number(loadedReplies.length) < MAX_REPLIES_PER_ROOT;
        const replyButton = !loadedReplies && Number(rootComment.visible_reply_count || 0) > 0
            ? `<button class="comment-load-replies" type="button" data-load-replies="${escapeHTML(rootId)}">View ${Number(rootComment.visible_reply_count)} repl${Number(rootComment.visible_reply_count) === 1 ? "y" : "ies"}</button>`
            : loadingMoreAllowed
            ? `<button class="comment-load-replies" type="button" data-load-replies="${escapeHTML(rootId)}">View more replies</button>`
            : "";
        return `<section class="comment-thread">${renderComment(rootComment)}${replyMarkup ? `<div class="comment-replies">${replyMarkup}</div>` : ""}${replyButton}</section>`;
    }

    function renderModeration() {
        const container = $("#commentModerationNotice");
        const notice = moderation.notice;
        container.classList.toggle("hidden", !notice);
        container.innerHTML = notice ? `<div><strong>${escapeHTML(notice.title || "Comment update")}</strong><p>${escapeHTML(notice.message || "Your comment access was updated.")}</p></div><button type="button" data-acknowledge-comment-notice>I understand</button>` : "";
    }

    function render() {
        $("#commentsContext").innerHTML = target?.subject ? `<p>${escapeHTML(target.subject)}</p>` : "";
        renderModeration();
        list.innerHTML = roots.length
            ? roots.map(renderThread).join("")
            : loading
            ? `<div class="comments-empty comments-loading" role="status"><span class="comments-spinner" aria-hidden="true"></span><p>Loading comments…</p></div>`
            : `<div class="comments-empty"><strong>Start the conversation.</strong><p>Comments use your name. Be civil!</p></div>`;
        $("#loadMoreComments").classList.toggle("hidden", !hasMoreRoots || roots.length >= MAX_ROOTS);
        const replyContext = $("#commentReplyContext");
        replyContext.classList.toggle("hidden", !replyingTo);
        replyContext.innerHTML = replyingTo ? `<span>Replying to <strong>${escapeHTML(displayName(replyingTo))}</strong></span><button type="button" data-cancel-comment-reply aria-label="Cancel reply">×</button>` : "";
        const restriction = restrictionText();
        $("#commentRestriction").textContent = restriction;
        // Restricted: the composer is replaced by that line (no field, no Reply).
        $("#commentComposer").classList.toggle("is-restricted", restrictionActive());
        if (restrictionActive() && replyingTo) replyingTo = null;
        draft.disabled = restrictionActive();
        draft.placeholder = restrictionActive() ? "Commenting is paused" : replyingTo ? `Reply to ${displayName(replyingTo)}…` : "Add a comment…";
        updateComposer();
    }

    function updateComposer() {
        const length = draft.value.length;
        sendButton.disabled = creating || restrictionActive() || draft.value.trim().length < 1 || length > 280;
        sendButton.setAttribute("aria-busy", String(creating));
        if (!creating && pendingCreate && (pendingCreate.body !== draft.value.trim().split(/\s+/).join(" ") || pendingCreate.parentId !== (replyingTo?.id || null))) pendingCreate = null;
    }

    async function loadModeration() {
        try {
            moderation = await api.getCommentModerationState(getUser().id);
            render();
        } catch (_) {
            // A thread remains readable if the optional moderation banner cannot refresh.
        }
    }

    function cacheKey() {
        return target && getUser()?.id ? `${getUser().id}:${target.type}:${target.id}` : null;
    }

    function storeThread() {
        const key = cacheKey();
        if (key) threadCache.set(key, { roots: roots.filter((comment) => !comment.pending), hasMoreRoots, expiresAt: Date.now() + THREAD_CACHE_TTL_MS });
    }

    function cachedThread() {
        const key = cacheKey();
        const entry = key && threadCache.get(key);
        if (!entry || entry.expiresAt <= Date.now()) {
            if (key) threadCache.delete(key);
            return null;
        }
        return entry;
    }

    async function loadRoots({ append = false, quiet = false } = {}) {
        const targetAtStart = target;
        loading = !append;
        $("#commentsStatus").textContent = append ? "Loading older comments…" : "";
        if (!append && !quiet) render();
        try {
            const cursor = append ? roots.filter((comment) => !comment.pending).at(-1) : null;
            const page = await call("list", cursor, ROOT_PAGE_SIZE);
            if (target !== targetAtStart) return;
            const pending = roots.filter((comment) => comment.pending);
            roots = uniqueById(append ? [...roots, ...page] : [...pending, ...page]).slice(0, MAX_ROOTS);
            hasMoreRoots = page.length === ROOT_PAGE_SIZE && roots.length < MAX_ROOTS;
            $("#commentsStatus").textContent = "";
            storeThread();
        } catch (error) {
            if (target !== targetAtStart) return;
            // A thread already shown from the cache stays put instead of flashing an error.
            if (!quiet && !append) couldNotUpdate(readMessage(error, "Please try again."));
        } finally {
            if (target === targetAtStart) {
                loading = false;
                render();
            }
        }
    }

    async function loadReplies(rootId, { append = false, quiet = false } = {}) {
        const existing = replies.get(String(rootId)) || [];
        try {
            const page = await call("replies", rootId, append ? existing.at(-1) : null, REPLY_PAGE_SIZE);
            const next = uniqueById(append ? [...existing, ...page] : page).slice(0, MAX_REPLIES_PER_ROOT);
            replies.set(String(rootId), next);
            replyHasMore.set(String(rootId), page.length === REPLY_PAGE_SIZE && next.length < MAX_REPLIES_PER_ROOT);
            render();
        } catch (error) {
            // A focus search reports one failure for the whole search.
            if (quiet) return error;
            couldNotUpdate(readMessage(error, "Please try again."));
        }
        return null;
    }

    // PollCommentsModel+Focus.swift loadFocusedComment: the server has no
    // single-comment GET, so a push or Activity row pages the thread to the
    // comment: at most FOCUS_MAX_ROOT_PAGES more pages of roots, then the
    // replies of its root (rootCommentId, when the link names one) or of the
    // newest threads that have replies.
    // Ends when the sheet closes (Done, Back, a swipe) or another search starts.
    async function findFocusedComment(commentId, rootCommentId, live) {
        let replyError = null;
        const rootId = String(rootCommentId || commentId);
        const hasRoot = () => roots.some((item) => String(item.id) === rootId);
        for (let pages = 0; !hasRoot() && hasMoreRoots && pages < FOCUS_MAX_ROOT_PAGES; pages += 1) {
            const loaded = roots.length;
            await loadRoots({ append: true, quiet: true });
            if (!live() || roots.length <= loaded) break;
        }
        if (!live()) return { comment: null, replyError };
        if (!rootCommentId && hasRoot()) return { comment: commentById(commentId), replyError };
        const candidates = rootCommentId
            ? roots.filter((item) => String(item.id) === rootId)
            : roots.filter((item) => !item.pending && Number(item.visible_reply_count || 0) > 0).slice(0, FOCUS_MAX_REPLY_THREADS);
        for (const root of candidates) {
            const inThread = () => (replies.get(String(root.id)) || []).some((item) => String(item.id) === String(commentId));
            if (!inThread()) replyError = await loadReplies(root.id, { quiet: true }) || replyError;
            if (!live()) return { comment: null, replyError };
            if (inThread()) return { comment: commentById(commentId), replyError };
        }
        return { comment: null, replyError };
    }

    async function resolveExactComment(commentId, rootCommentId = null) {
        if (!commentId) return;
        const targetAtStart = target, search = ++focusSearch;
        const live = () => search === focusSearch && target === targetAtStart && !dialog.classList.contains("hidden");
        const { comment, replyError } = await findFocusedComment(commentId, rootCommentId, live).catch(() => ({ comment: null, replyError: null }));
        if (!live()) return;
        if (!comment) {
            highlightedCommentId = null;
            render();
            showToast(replyError ? readMessage(replyError, "Could not load replies.") : "That comment is no longer available.");
            return;
        }
        highlightedCommentId = String(comment.id);
        render();
        requestAnimationFrame(() => list.querySelector(`[data-comment-id="${CSS.escape(String(comment.id))}"]`)?.scrollIntoView({ block: "center" }));
    }

    function insertComment(comment) {
        if (comment.root_comment_id) {
            const rootId = String(comment.root_comment_id);
            const rootComment = roots.find((item) => String(item.id) === rootId);
            if (!replies.has(rootId) && Number(rootComment?.visible_reply_count || 0) > 0) replyHasMore.set(rootId, true);
            replies.set(rootId, uniqueById([...(replies.get(rootId) || []), comment]).slice(0, MAX_REPLIES_PER_ROOT));
            if (rootComment) rootComment.visible_reply_count = Number(rootComment.visible_reply_count || 0) + 1;
        } else {
            roots = uniqueById([comment, ...roots]).slice(0, MAX_ROOTS);
        }
    }

    function removeComment(comment) {
        if (comment.root_comment_id) {
            const rootId = String(comment.root_comment_id);
            replies.set(rootId, (replies.get(rootId) || []).filter((item) => String(item.id) !== String(comment.id)));
            const rootComment = roots.find((item) => String(item.id) === rootId);
            if (rootComment) rootComment.visible_reply_count = Math.max(0, Number(rootComment.visible_reply_count || 0) - 1);
            return 1;
        }
        roots = roots.filter((item) => String(item.id) !== String(comment.id));
        replies.delete(String(comment.id));
        return 1 + Number(comment.visible_reply_count || 0);
    }

    // PollCommentsViewModel.send: the comment appears at once, is swapped for the
    // saved row, and is rolled back (draft restored) if the server refuses it.
    async function submit(event) {
        event.preventDefault();
        const body = draft.value.trim().split(/\s+/).join(" ");
        if (!body || creating || restrictionActive() || !target) return;
        const parent = replyingTo;
        const parentId = parent?.id || null;
        if (!pendingCreate || pendingCreate.body !== body || pendingCreate.parentId !== parentId) {
            pendingCreate = { body, parentId, requestId: newRequestId() };
        }
        const requestId = pendingCreate.requestId;
        const threadTarget = target;
        const author = getProfile() || {};
        const optimistic = {
            id: `pending-${requestId}`, pending: true, body, status: "active", created_at: new Date().toISOString(),
            root_comment_id: parent ? (parent.root_comment_id || parent.id) : null, parent_comment_id: parentId,
            first_name: author.first_name, last_name: author.last_name, username: author.username,
            profile_picture_url: author.profile_picture_url_thumb || author.profile_picture_url,
            visible_reply_count: 0, reaction_count: 0, reaction_summary: {},
        };
        creating = true;
        insertComment(optimistic);
        threadTarget.onCountChange?.(1);
        draft.value = "";
        replyingTo = null;
        $("#commentsStatus").textContent = "";
        render();
        try {
            const saved = await call("create", body, requestId, parentId);
            if (target !== threadTarget) return;
            if (saved.moderation_notice) moderation.notice = saved.moderation_notice;
            removeComment(optimistic);
            if (saved.status === "active") {
                insertComment(saved);
                highlightedCommentId = String(saved.id);
            } else {
                threadTarget.onCountChange?.(-1);
                $("#commentsStatus").textContent = "Your comment is waiting for review.";
            }
            pendingCreate = null;
            storeThread();
            render();
        } catch (error) {
            if (target !== threadTarget) return;
            removeComment(optimistic);
            threadTarget.onCountChange?.(-1);
            if (!draft.value.trim()) {
                draft.value = body;
                replyingTo = parent;
            }
            render();
            couldNotUpdate(userMessage(error, "Please try again."));
        } finally {
            creating = false;
            updateComposer();
        }
    }

    async function setReaction(commentId, reactionType) {
        const comment = commentById(commentId);
        if (!comment || reactionBusy.has(String(commentId))) return;
        reactionBusy.add(String(commentId));
        render();
        try {
            const updated = comment.current_user_reaction === reactionType
                ? await call("removeReaction", commentId)
                : await call("setReaction", commentId, reactionType);
            replaceComment(updated);
            openReactionPickerId = null;
        } catch (error) {
            couldNotUpdate(userMessage(error, "Please try again."));
        } finally {
            reactionBusy.delete(String(commentId));
            render();
        }
    }

    async function hideComment(commentId, report) {
        const comment = commentById(commentId);
        if (!comment) return;
        let reason = null;
        if (report) {
            const flows = await safetyFlows(showToast);
            if (!flows) return;
            const { pickCommentReportReason } = flows;
            reason = await pickCommentReportReason({ replyCount: comment.parent_comment_id ? 0 : Number(comment.visible_reply_count || 0) });
            if (!reason) return;
        } else {
            const replyCount = comment.parent_comment_id ? 0 : Number(comment.visible_reply_count || 0);
            // CommentActionSheets.deleteMessage.
            const message = replyCount > 0 ? `Its ${replyCount === 1 ? "reply goes" : `${replyCount} replies go`} with it.` : "";
            if (!await confirmSheet({ title: "Delete this comment?", message, confirmLabel: "Delete", destructive: true })) return;
        }
        const threadTarget = target;
        const snapshot = { roots: [...roots], replies: new Map(replies) };
        const removed = removeComment(comment);
        threadTarget.onCountChange?.(-removed);
        render();
        if (!dialog.contains(document.activeElement)) draft.focus({ preventScroll: true });
        try {
            await call(report ? "report" : "delete", commentId, ...(report ? [reason] : []));
            storeThread();
            // CommentActionNotice.reported: its title and detail, shown as title and detail.
            if (report) showToast("Thanks for reporting", { detail: "You won't see this comment again. We'll review it." });
            else showToast("Comment deleted");
        } catch (error) {
            if (target !== threadTarget) return;
            roots = snapshot.roots;
            replies = snapshot.replies;
            threadTarget.onCountChange?.(removed);
            render();
            // CommentActionNotice.reportFailed: title and detail.
            if (report) showToast("Couldn't send your report", { detail: error?.status === 429 ? "You've sent a lot of reports. Try again in a little while." : "It's back in the list. Check your connection and try again." });
            // CommentActionNotice.deleteFailed.
            else showToast("Couldn't delete the comment", { detail: "It's back in the list. Check your connection and try again." });
        }
    }

    // PollCommentsModel.errorMessage: one alert for a failed load, reply page, post or reaction.
    function couldNotUpdate(message) {
        void alertSheet({ title: "Couldn't update comments", message });
    }

    // CommentAction.available: Reply, Copy text, Report… (someone else's), Delete comment (where
    // the server allows), Block {first} (someone else's), in that order.
    function commentActions(comment) {
        if (comment.pending) return [];
        const mine = String(comment.author_user_id || "") === String(getUser()?.id || "");
        const firstName = comment.first_name || displayName(comment);
        return [
            ...(restrictionActive() ? [] : [{ value: "reply", label: "Reply", icon: "reply" }]),
            ...(String(comment.body || "") ? [{ value: "copy", label: "Copy text", icon: "copy" }] : []),
            ...(mine ? [] : [{ value: "report", label: "Report…", icon: "flag", destructive: true }]),
            ...(comment.viewer_can_delete || mine ? [{ value: "delete", label: "Delete comment", icon: "trash", destructive: true }] : []),
            ...(mine || !firstName ? [] : [{ value: "block", label: `Block ${firstName}`, icon: "block", destructive: true }]),
        ];
    }

    async function copyCommentText(comment) {
        try {
            await navigator.clipboard.writeText(String(comment.body || ""));
            showToast("Copied");
        } catch (_) { /* The menu closes either way; the iPhone's copy cannot fail. */ }
    }

    // CommentActionSheets.menuRows.
    async function openCommentActions(commentId) {
        const comment = commentById(commentId);
        if (!comment) return;
        const flows = await safetyFlows(showToast);
        if (!flows) return;
        const { actionSheet } = flows;
        const firstName = comment.first_name || displayName(comment);
        const body = String(comment.body || "");
        const choice = await actionSheet({
            title: displayName(comment),
            message: body ? `“${body.slice(0, 140)}”` : "",
            actions: commentActions(comment),
        });
        if (choice === "reply") { replyingTo = commentById(commentId); render(); draft.focus(); return; }
        if (choice === "copy") return void copyCommentText(comment);
        if (choice === "report") return void hideComment(commentId, true);
        if (choice === "delete") return void hideComment(commentId, false);
        if (choice === "block") return void blockCommentAuthor(comment, firstName);
    }

    // Block {first}? (PersonSafetyCopy): their comments leave this thread at once.
    async function blockCommentAuthor(comment, firstName) {
        if (!comment.author_user_id || !await confirmBlock(firstName)) return;
        try {
            await api.blockUser(getUser().id, comment.author_user_id);
            const authorId = String(comment.author_user_id);
            for (const item of [...roots, ...[...replies.values()].flat()].filter((candidate) => String(candidate.author_user_id) === authorId)) {
                if (commentById(item.id)) target?.onCountChange?.(-removeComment(item));
            }
            storeThread();
            render();
            showToast(`${firstName} is blocked`);
        } catch (error) {
            showToast(userMessage(error, "The user could not be blocked. Please try again."));
        }
    }

    function renderReactors() {
        $("#commentReactorsList").innerHTML = reactorState.rows.length
            ? reactorState.rows.map((reactor) => `<div class="comment-reactor-row">${avatarMarkup(reactor, "row-avatar")}<strong>${escapeHTML([reactor.first_name, reactor.last_name].filter(Boolean).join(" ") || "Valid user")}</strong><span aria-label="${escapeHTML(REACTION_BY_TYPE.get(reactor.reaction_type)?.label || "Reaction")}">${REACTION_BY_TYPE.get(reactor.reaction_type)?.emoji || "—"}</span></div>`).join("")
            : `<div class="comments-empty"><strong>No reactions yet</strong></div>`;
        $("#loadMoreCommentReactors").classList.toggle("hidden", !reactorState.hasMore || reactorState.rows.length >= MAX_REACTORS);
    }

    async function loadReactors(commentId, { append = false } = {}) {
        if (reactorState.loading) return;
        if (!append) reactorState = { commentId, rows: [], hasMore: false, loading: true };
        else reactorState.loading = true;
        renderReactors();
        try {
            const page = await call("reactors", commentId, reactorState.rows.length, REACTOR_PAGE_SIZE);
            reactorState.rows = uniqueById([...reactorState.rows, ...page]).slice(0, MAX_REACTORS);
            reactorState.hasMore = page.length === REACTOR_PAGE_SIZE && reactorState.rows.length < MAX_REACTORS;
        } catch (error) {
            showToast(readMessage(error, "Could not load reactions."));
        } finally {
            reactorState.loading = false;
            renderReactors();
        }
    }

    async function openReactors(commentId) {
        reactorState = { commentId, rows: [], hasMore: false, loading: false };
        renderReactors();
        reactorsDialog.showModal();
        await loadReactors(commentId);
    }

    async function acknowledgeNotice() {
        const notice = moderation.notice;
        if (!notice) return;
        try {
            await api.acknowledgeCommentModerationNotice(getUser().id, notice.id);
            moderation.notice = null;
            render();
        } catch (error) {
            showToast(userMessage(error, "Could not acknowledge this notice."));
        }
    }

    // The dimmed area above the sheet closes it, and the grabber drags it down.
    dialog.addEventListener("click", (event) => {
        if (event.target === dialog) closeDetailScreen(dialog);
    });
    installSheetDrag();
    root.addEventListener("click", (event) => {
        if (event.target.closest("[data-close-comments]")) return closeDetailScreen(dialog);
        if (event.target.closest("[data-acknowledge-comment-notice]")) return void acknowledgeNotice();
        if (event.target.closest("[data-cancel-comment-reply]")) { replyingTo = null; render(); return; }
        const replyButton = event.target.closest("[data-reply-comment]");
        if (replyButton) { replyingTo = commentById(replyButton.dataset.replyComment); render(); draft.focus(); return; }
        const repliesButton = event.target.closest("[data-load-replies]");
        if (repliesButton) return void loadReplies(repliesButton.dataset.loadReplies, { append: replies.has(String(repliesButton.dataset.loadReplies)) });
        const toggleReaction = event.target.closest("[data-toggle-comment-reactions]");
        if (toggleReaction) { openReactionPickerId = String(openReactionPickerId) === String(toggleReaction.dataset.toggleCommentReactions) ? null : toggleReaction.dataset.toggleCommentReactions; render(); return; }
        const reactionButton = event.target.closest("[data-comment-reaction]");
        if (reactionButton) { const [commentId, reaction] = reactionButton.dataset.commentReaction.split(":"); return void setReaction(commentId, reaction); }
        const reactorsButton = event.target.closest("[data-comment-reactors]");
        if (reactorsButton) return void openReactors(reactorsButton.dataset.commentReactors);
        const deleteButton = event.target.closest("[data-delete-comment]");
        if (deleteButton) return void hideComment(deleteButton.dataset.deleteComment, false);
        const reportButton = event.target.closest("[data-report-comment]");
        if (reportButton) return void hideComment(reportButton.dataset.reportComment, true);
        const moreButton = event.target.closest("[data-comment-actions]");
        if (moreButton) return void openCommentActions(moreButton.dataset.commentActions);
        if (event.target.closest("[data-close-comment-reactors]")) return reactorsDialog.close();
    });
    // A modal screen keeps focus inside it; Escape closes the picker, then the screen.
    document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || dialog.classList.contains("hidden") || document.querySelector("dialog[open]")) return;
        event.preventDefault();
        if (openReactionPickerId !== null) { openReactionPickerId = null; render(); return; }
        closeDetailScreen(dialog);
    });
    dialog.addEventListener("keydown", (event) => {
        if (event.key !== "Tab") return;
        const focusable = [...dialog.querySelectorAll("button:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex='-1'])")]
            .filter((node) => node.getClientRects().length);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    $("#loadMoreComments").addEventListener("click", () => void loadRoots({ append: true }));
    $("#loadMoreCommentReactors").addEventListener("click", () => void loadReactors(reactorState.commentId, { append: true }));
    $("#commentComposer").addEventListener("submit", submit);
    draft.addEventListener("input", updateComposer);
    reactorsDialog.addEventListener("cancel", () => reactorsDialog.close());

    async function open(nextTarget, { commentId = null, rootCommentId = null } = {}) {
        target = nextTarget;
        roots = [];
        replies = new Map();
        replyHasMore = new Map();
        hasMoreRoots = false;
        replyingTo = null;
        highlightedCommentId = commentId ? String(commentId) : null;
        openReactionPickerId = null;
        pendingCreate = null;
        draft.value = "";
        const cached = commentId ? null : cachedThread();
        if (cached) {
            roots = cached.roots.map((comment) => ({ ...comment }));
            hasMoreRoots = cached.hasMoreRoots;
        }
        loading = !cached;
        render();
        openDetailScreen(dialog);
        await Promise.all([loadRoots({ quiet: Boolean(cached) }), loadModeration()]);
        await resolveExactComment(commentId, rootCommentId);
    }

    function clear() {
        target = null;
        roots = [];
        replies = new Map();
        replyHasMore = new Map();
        hasMoreRoots = false;
        replyingTo = null;
        highlightedCommentId = null;
        openReactionPickerId = null;
        pendingCreate = null;
        creating = false;
        loading = false;
        reactionBusy.clear();
        moderation = { notice: null, restriction: { is_restricted: false, expires_at: null } };
        reactorState = { commentId: null, rows: [], hasMore: false, loading: false };
        draft.value = "";
        list.replaceChildren();
        $("#commentsContext").replaceChildren();
        $("#commentsStatus").textContent = "";
        $("#commentModerationNotice").replaceChildren();
        dialog.classList.add("hidden");
        if (reactorsDialog.open) reactorsDialog.close();
        if (!document.querySelector(".detail-screen:not(.hidden)")) document.body.classList.remove("detail-screen-open");
    }

    return { open, close: () => closeDetailScreen(dialog), clear };
}
