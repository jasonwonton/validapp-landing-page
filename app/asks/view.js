// Ask Me Received / Sent and Hidden askers: markup only. Every string comes
// from model.js COPY; every value passes through `escapeHTML`.

import { uiIcon } from "../ui-icons-more.js";
import { COPY, SEGMENTS, sentDetail, sentRow } from "./model.js";

/**
 * The compact Received | Sent control (AskClassmatesEntry's segmented
 * picker), at the top of the Inbox's Ask Me list.
 */
export function segmentMarkup(selected) {
    const buttons = SEGMENTS.map((segment) => {
        const active = segment === selected;
        // Not `.segment`: app.js toggles every `.segment` when Inbox / School switches.
        return `<button class="ask-segment ${active ? "active" : ""}" type="button" data-ask-segment="${segment}" aria-pressed="${active}">${COPY[segment]}</button>`;
    }).join("");
    return `<div class="segmented-control ask-segment-control" role="group" aria-label="${COPY.segmentLabel}">${buttons}</div>`;
}

/** AskClassmatesEntry's pill (paperplane, "Ask a classmate"), opening the directory. */
export function askClassmateMarkup() {
    return `<button class="ask-classmates-pill" type="button" data-ask-classmates-open aria-label="${COPY.askClassmatesLabel}">${uiIcon("paperplane")}<span>${COPY.askClassmate}</span></button>`;
}

/** AskSentFeedRow: photo and title open the profile; the words and chevron open the message. */
export function sentRowMarkup(item, { escapeHTML, avatarMarkup, relativeTime }) {
    const row = sentRow(item);
    const id = escapeHTML(item.id);
    const avatar = avatarMarkup({ first_name: item.name, username: item.username, profile_picture_url: item.photo }, "anonymous-row-icon reply")
        + `<span class="inbox-content-badge ask" aria-hidden="true">${COPY.tag}</span>`;
    const profile = row.profileUserId ? escapeHTML(row.profileUserId) : "";
    const photo = profile
        ? `<button class="inbox-avatar-shell ask-sent-avatar" type="button" data-ask-sent-profile="${profile}" aria-label="${escapeHTML(row.avatarLabel)}">${avatar}</button>`
        : `<span class="inbox-avatar-shell ask-sent-avatar" aria-label="${escapeHTML(row.avatarLabel)}" role="img">${avatar}</span>`;
    const title = profile
        ? `<button class="ask-sent-title" type="button" data-ask-sent-profile="${profile}"><strong>${escapeHTML(row.title)}</strong></button>`
        : `<strong class="ask-sent-title">${escapeHTML(row.title)}</strong>`;
    return `<article class="anonymous-reply-row ask-sent-row ${item.answer != null ? "answered" : ""}" data-ask-sent-row="${id}">`
        + photo
        + `<span class="anonymous-row-copy">${title}`
        + `<button class="ask-sent-open" type="button" data-ask-sent="${id}"><span class="anonymous-row-message">${escapeHTML(row.text)}</span>`
        + `<span class="anonymous-row-meta"><span>${escapeHTML(row.caption)}</span><time>${escapeHTML(relativeTime(row.timestamp))}</time></span></button></span>`
        + `<button class="ask-sent-chevron anonymous-row-state" type="button" data-ask-sent="${id}" aria-label="${COPY.openMessage}">${uiIcon("next")}</button>`
        + `</article>`;
}

/** The inbox's own load-more row (#loadMoreFeed), for the Ask Me pages. */
export function loadMoreMarkup() {
    return `<span class="feed-load-more-spinner" aria-hidden="true"></span><span>${COPY.loadingMore}</span>`;
}

/** AskSentDetailView (asked) and AnonymousQuestionAnswerDetailView (reply), full screen. */
export function sentDetailMarkup(item, { escapeHTML, avatarMarkup }) {
    const detail = sentDetail(item);
    const profile = detail.profileUserId ? escapeHTML(detail.profileUserId) : "";
    const header = `<div class="detail-screen-header"><button class="detail-back-button sheet-text-control" type="button" data-ask-sent-close data-focus-on-open><span>${COPY.done}</span></button><strong>${escapeHTML(detail.navTitle)}</strong><span></span></div>`;
    if (detail.kind === "reply") {
        const person = `${avatarMarkup({ first_name: item.name, username: item.username, profile_picture_url: item.photo }, "anonymous-answer-avatar")}<span><strong>${escapeHTML(detail.title)}</strong>${detail.username ? `<small>${escapeHTML(detail.username)}</small>` : ""}</span>`;
        const recipient = profile
            ? `<button class="anonymous-answer-recipient ask-sent-recipient" type="button" data-ask-sent-profile="${profile}">${person}</button>`
            : `<div class="anonymous-answer-recipient ask-sent-recipient">${person}</div>`;
        return `${header}<div class="anonymous-answer-detail-content ask-sent-detail-content" data-ask-sent-detail="reply">${recipient}`
            + `<article class="anonymous-response-card"><small>${COPY.yourMessage}</small><p>${escapeHTML(detail.question)}</p></article>`
            + `<article class="anonymous-response-card reply"><small>${COPY.theirReply}</small><p>${escapeHTML(detail.answer)}</p></article></div>`;
    }
    const title = profile
        ? `<button class="ask-sent-asked-title" type="button" data-ask-sent-profile="${profile}">${escapeHTML(detail.title)}</button>`
        : `<span class="ask-sent-asked-title">${escapeHTML(detail.title)}</span>`;
    return `${header}<div class="anonymous-answer-detail-content ask-sent-detail-content" data-ask-sent-detail="asked">`
        + `<h2 class="ask-sent-asked-heading">${title}</h2>`
        + `<p class="ask-sent-asked-question">${escapeHTML(detail.question)}</p>`
        + `<p class="ask-sent-asked-note">${COPY.sentAnonymouslyDetail}</p></div>`;
}

/** HiddenAskersSection: drawn only with at least one row. */
export function hiddenAskersMarkup(rows, { escapeHTML, busy = false }) {
    if (!rows.length) return "";
    const items = rows.map((row) => `<article class="blocked-user-row hidden-asker-row" data-hidden-asker="${escapeHTML(row.handle)}">`
        + `<span class="blocked-user-avatar hidden-asker-icon" aria-hidden="true">${uiIcon("eye-slash")}</span>`
        + `<span class="hidden-asker-copy"><strong class="hidden-asker-title">${escapeHTML(row.title)}</strong>`
        + `<span class="hidden-asker-meta"><span class="hidden-asker-captions"><small>${escapeHTML(row.blocked)}</small>${row.reason ? `<small data-hidden-asker-reason>${escapeHTML(row.reason)}</small>` : ""}</span>`
        + (row.canUnblock ? `<button class="secondary-button hidden-asker-unblock" type="button" data-unblock-hidden-asker="${escapeHTML(row.handle)}" ${busy ? "disabled" : ""}>${COPY.unblock}</button>` : "")
        + `</span></span></article>`).join("");
    return `<h3 class="hidden-askers-title">${COPY.hiddenAskers}</h3><div class="blocked-users-list hidden-askers-list">${items}</div>`;
}
