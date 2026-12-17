// For You's sheets: the post's options (Not interested, Report), the report
// sheet with the iPhone's reasons, its thank-you, and the read-only comments.
// Each is a <dialog class="ui-sheet"> so the app's Back handling closes it.

import { COPY, REPORT_DETAILS_MAX, REPORT_REASONS, commentsTitle, compactTime, formatShort, refusalText, repliesToggle } from "./model.js";
import { ICONS, avatarMarkup, esc } from "./view.js";

function openSheet({ className = "", label, html, onReady = () => {} }) {
    const dialog = document.createElement("dialog");
    dialog.className = `ui-sheet fy-sheet ${className}`.trim();
    dialog.setAttribute("aria-label", label);
    dialog.innerHTML = html;
    const previousFocus = document.activeElement;
    return new Promise((resolve) => {
        let result = null;
        const done = (value) => { result = value; if (dialog.open) dialog.close(); };
        dialog.addEventListener("click", (event) => {
            if (event.target !== dialog) return;
            const box = dialog.getBoundingClientRect();
            if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) done(null);
        });
        dialog.addEventListener("close", () => {
            dialog.remove();
            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
            resolve(result);
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        // Focus the sheet itself, not its first row, so every row looks the
        // same at rest; rows show a ring only for keyboard focus.
        dialog.tabIndex = -1;
        dialog.focus({ preventScroll: true });
        onReady({ dialog, done });
    });
}

/**
 * Share on someone else's post (ForYouShareSheet.swift): the "Share" header
 * with its close button, then the row of round actions. Stage 1 has the
 * row's last two, Not interested and Report (ForYouPostMenu.shareItems); the
 * chats row, Copy link, Messages, Save and More are not on the web yet.
 */
export function shareSheet({ canNotInterested }) {
    const action = (choice, icon, label, destructive = false) => `<button class="fy-share-action${destructive ? " is-destructive" : ""}" type="button" data-fy-choice="${choice}"><span class="fy-share-circle">${icon}</span><span>${label}</span></button>`;
    return openSheet({
        className: "fy-share-sheet",
        label: COPY.share,
        html: `<div class="fy-sheet-body">
            <header class="fy-share-header">
                <h2>${COPY.share}</h2>
                <button class="fy-share-close" type="button" data-fy-choice="" aria-label="${COPY.close}">${ICONS.close}</button>
            </header>
            <div class="fy-share-row">
                ${canNotInterested ? action("not_interested", ICONS.heartSlash, COPY.notInterested) : ""}
                ${action("report", ICONS.flag, COPY.report, true)}
            </div>
        </div>`,
        onReady: ({ dialog, done }) => {
            dialog.addEventListener("click", (event) => {
                const choice = event.target.closest("[data-fy-choice]");
                if (choice) done(choice.dataset.fyChoice || null);
            });
        },
    });
}

/**
 * ForYouReportSheet: a reason sends at once; "Something else" asks for
 * details first. Errors show inline and the sheet stays open.
 * @param {(reason: string, details: string) => Promise<void>} submit
 * @returns {Promise<string|null>} the reason sent, or null
 */
export function reportSheet({ submit }) {
    const reasons = REPORT_REASONS.map((reason) => `<button class="fy-sheet-row fy-report-reason" type="button" data-fy-reason="${reason.value}"><span>${esc(reason.label)}</span><i class="fy-row-spinner" aria-hidden="true"></i></button>`).join("");
    return openSheet({
        className: "fy-report-sheet",
        label: COPY.reportTitle,
        html: `<div class="fy-sheet-body" data-fy-step="reasons">
            <header class="fy-report-heading">
                <div>
                    <h2>${COPY.reportTitle}</h2>
                    <p class="fy-sheet-subtitle">${COPY.reportSubtitle}</p>
                </div>
                <button class="fy-sheet-text-button" type="button" data-fy-close>${COPY.cancel}</button>
            </header>
            <div class="fy-report-reasons">${reasons}</div>
            <p class="fy-sheet-error" data-fy-error role="alert" hidden></p>
        </div>
        <form class="fy-sheet-body" data-fy-step="details" hidden>
            <div class="fy-sheet-header">
                <button class="fy-icon-button" type="button" data-fy-back aria-label="${COPY.reportBack}">${ICONS.back}</button>
                <h2>${esc(REPORT_REASONS.at(-1).label)}</h2>
                <span></span>
            </div>
            <textarea class="fy-report-details" maxlength="${REPORT_DETAILS_MAX}" rows="4" placeholder="${COPY.reportDetailsPlaceholder}" aria-label="${COPY.reportDetailsPlaceholder}"></textarea>
            <p class="fy-sheet-error" data-fy-error role="alert" hidden></p>
            <button class="danger-button fy-report-send" type="submit">${COPY.reportSend}</button>
        </form>`,
        onReady: ({ dialog, done }) => {
            const [reasonsStep, detailsStep] = dialog.querySelectorAll("[data-fy-step]");
            let busy = false;
            const showError = (step, message) => {
                const error = step.querySelector("[data-fy-error]");
                error.textContent = message || "";
                error.hidden = !message;
            };
            const send = async (reason, details, row) => {
                if (busy) return;
                busy = true;
                row?.classList.add("is-sending");
                showError(reasonsStep, "");
                showError(detailsStep, "");
                try {
                    await submit(reason, details);
                    done(reason);
                } catch (error) {
                    showError(reason === "other" ? detailsStep : reasonsStep, error?.userMessage || COPY.reportFailed);
                } finally {
                    busy = false;
                    row?.classList.remove("is-sending");
                }
            };
            dialog.addEventListener("click", (event) => {
                if (event.target.closest("[data-fy-close]")) return done(null);
                if (event.target.closest("[data-fy-back]")) {
                    detailsStep.hidden = true;
                    reasonsStep.hidden = false;
                    return reasonsStep.querySelector("[data-fy-reason]")?.focus({ preventScroll: true });
                }
                const row = event.target.closest("[data-fy-reason]");
                if (!row) return;
                if (row.dataset.fyReason === "other") {
                    reasonsStep.hidden = true;
                    detailsStep.hidden = false;
                    detailsStep.querySelector("textarea").focus({ preventScroll: true });
                    return;
                }
                void send(row.dataset.fyReason, "", row);
            });
            detailsStep.addEventListener("submit", (event) => {
                event.preventDefault();
                void send("other", detailsStep.querySelector("textarea").value, detailsStep.querySelector("button[type=submit]"));
            });
        },
    });
}

/** "Thanks. We'll review it." with the main account's block, as iOS. */
export function reportThanksSheet({ reason, blockLabel = null }) {
    return openSheet({
        className: "fy-thanks-sheet",
        label: COPY.reportThanks,
        html: `<div class="fy-sheet-body">
            <span class="fy-grabber" aria-hidden="true"></span>
            <h2>${COPY.reportThanks}</h2>
            ${reason === "self_harm" ? `<p class="fy-sheet-subtitle">${COPY.reportSelfHarm}</p>` : ""}
            ${blockLabel ? `<button class="fy-sheet-row is-destructive" type="button" data-fy-choice="block">${ICONS.hand}<span>${esc(blockLabel)}</span></button>` : ""}
            <button class="secondary-button fy-sheet-cancel" type="button" data-fy-choice="">${blockLabel ? COPY.cancel : COPY.ok}</button>
        </div>`,
        onReady: ({ dialog, done }) => {
            dialog.addEventListener("click", (event) => {
                const choice = event.target.closest("[data-fy-choice]");
                if (choice) done(choice.dataset.fyChoice || null);
            });
        },
    });
}

function commentRow(comment, { now = Date.now() } = {}) {
    const author = comment.author || {};
    const handle = author.username ? `@${author.username}` : author.is_mine ? "You" : "Someone";
    const replies = Number(comment.reply_count) || 0;
    return `<li class="fy-comment" data-fy-comment="${esc(comment.id)}">
        ${avatarMarkup(author, { size: "comment" })}
        <div class="fy-comment-main">
            <p class="fy-comment-meta"><span class="fy-comment-handle">${esc(handle)}</span>${comment.reply_to_username ? `<span>▸ @${esc(comment.reply_to_username)}</span>` : ""}${comment.by_post_owner ? `<span class="fy-comment-creator">${COPY.creator}</span>` : ""}<time datetime="${esc(comment.created_at)}">${esc(compactTime(comment.created_at, now))}</time></p>
            ${comment.body ? `<p class="fy-comment-body">${esc(comment.body)}</p>` : ""}
            ${replies ? `<button class="fy-replies-toggle" type="button" data-fy-replies="${esc(comment.id)}" data-count="${replies}">${esc(repliesToggle(replies))}</button><ul class="fy-replies" data-fy-replies-list hidden></ul>` : ""}
        </div>
        <span class="fy-comment-like${comment.liked ? " is-liked" : ""}" aria-label="${esc(`${Number(comment.like_count) || 0} likes`)}">${ICONS.heart}${Number(comment.like_count) > 0 ? `<span>${formatShort(comment.like_count)}</span>` : ""}</span>
    </li>`;
}

/**
 * The read-only comments (ForYouCommentsSheet without its composer: the web
 * can read comments, not write them, in v1). `onClose` gets nothing.
 */
export function commentsSheet({ post, api, onClose = () => {} }) {
    const count = Number(post.counts?.comments) || 0;
    return openSheet({
        className: "fy-comments-sheet",
        label: COPY.comments,
        html: `<div class="fy-comments-panel">
            <header class="fy-comments-header">
                <span class="fy-grabber" aria-hidden="true"></span>
                <h2 data-fy-comments-title>${esc(commentsTitle(count))}</h2>
                <button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.closeComments}">${ICONS.close}</button>
            </header>
            <div class="fy-comments-scroll" data-fy-comments-scroll>
                <ul class="fy-comments-list" data-fy-comments-list></ul>
                <div class="fy-comments-status" data-fy-comments-status></div>
            </div>
            <p class="fy-comments-footer" data-fy-comments-footer hidden></p>
        </div>`,
        onReady: ({ dialog, done }) => {
            const list = dialog.querySelector("[data-fy-comments-list]");
            const status = dialog.querySelector("[data-fy-comments-status]");
            const footer = dialog.querySelector("[data-fy-comments-footer]");
            const scroller = dialog.querySelector("[data-fy-comments-scroll]");
            let cursor = null, hasMore = false, loading = false, loaded = 0, hidden = 0;
            const spinner = `<span class="fy-spinner fy-spinner-dark" role="status" aria-label="${COPY.loadingComments}"></span>`;

            async function load(first = false) {
                if (loading) return;
                loading = true;
                if (first) status.innerHTML = spinner;
                try {
                    const page = await api.comments(post, { cursor });
                    const comments = (page?.comments || []).filter((comment) => !comment.held);
                    list.insertAdjacentHTML("beforeend", comments.map((comment) => commentRow(comment)).join(""));
                    loaded += comments.length;
                    hidden = Number(page?.viewer_hidden_count) || 0;
                    cursor = page?.next_cursor || null;
                    hasMore = Boolean(cursor);
                    const total = Math.max(count - hidden, loaded);
                    dialog.querySelector("[data-fy-comments-title]").textContent = commentsTitle(total);
                    // Read-only on the web: say why only when the server gives a reason.
                    const refusal = page?.can_comment === false && (page.reason || page.comments_off) ? refusalText(page.reason || "comments_off") : null;
                    if (!loaded) {
                        status.innerHTML = `<div class="fy-comments-empty">${ICONS.comment}<strong>${COPY.noComments}</strong>${refusal ? `<span>${esc(refusal)}</span>` : ""}</div>`;
                    } else status.innerHTML = "";
                    if (refusal && loaded) { footer.textContent = refusal; footer.hidden = false; }
                } catch (_) {
                    if (first) status.innerHTML = `<div class="fy-comments-empty"><strong>${COPY.commentsFailed}</strong><button class="fy-state-button fy-state-button-dark" type="button" data-fy-retry>${COPY.tryAgain}</button></div>`;
                } finally {
                    loading = false;
                }
            }

            scroller.addEventListener("scroll", () => {
                if (hasMore && !loading && scroller.scrollTop + scroller.clientHeight > scroller.scrollHeight - 400) void load();
            }, { passive: true });
            dialog.addEventListener("click", async (event) => {
                if (event.target.closest("[data-fy-close]")) return done(null);
                if (event.target.closest("[data-fy-retry]")) return load(true);
                const toggle = event.target.closest("[data-fy-replies]");
                if (!toggle || toggle.disabled) return;
                const replyList = toggle.nextElementSibling;
                if (!replyList.hidden) {
                    replyList.hidden = true;
                    toggle.textContent = repliesToggle(Number(toggle.dataset.count));
                    return;
                }
                if (!replyList.childElementCount) {
                    toggle.disabled = true;
                    try {
                        const page = await api.replies(toggle.dataset.fyReplies);
                        replyList.innerHTML = (page?.replies || []).filter((reply) => !reply.held).map((reply) => commentRow(reply)).join("");
                    } catch (_) {
                        toggle.disabled = false;
                        return;
                    }
                    toggle.disabled = false;
                }
                replyList.hidden = false;
                toggle.textContent = "Hide replies";
            });
            dialog.addEventListener("close", onClose, { once: true });
            void load(true);
        },
    });
}
