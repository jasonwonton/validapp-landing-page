// The bell's markup (styles in ./styles.css). Pure functions of what
// index.js hands over; every word comes from model.js (the iOS copy).
// Hooks: the bell is [data-open-notifications] with its count in
// [data-activity-bell-badge]; on the screen, [data-activity-action="close"],
// rows [data-activity-row="<entry id>"] (with data-activity-index, its place
// in the whole list, for paging). No inline styles (the CSP allows none).

import { uiIcon } from "../ui-icons-more.js";
import { faceLetter, isForYouProfile } from "./model.js";
import { mediaImageMarkup } from "../media-url.js";

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
}

/** The Chats header's bell (ChatsBellButton), its red count hidden at zero. */
export function bellMarkup({ label, shown }) {
    return `<button class="chat-icon-button activity-bell" type="button" data-open-notifications aria-label="${escapeHTML(label)}">
        <span class="nav-icon-wrap">${uiIcon("bell")}<span class="tab-badge activity-bell-badge${shown > 0 ? "" : " hidden"}" data-activity-bell-badge aria-hidden="true">${shown > 0 ? shown : ""}</span></span>
    </button>`;
}

/** The screen's frame; the list goes in [data-activity-list]. */
export function screenFrameMarkup({ copy, titleId = "activityScreenTitle" }) {
    return `<header class="detail-screen-header activity-screen-header">
        <button class="detail-back-button activity-back" type="button" data-activity-action="close" aria-label="${escapeHTML(copy.back)}" data-focus-on-open>${uiIcon("back")}</button>
        <h1 id="${titleId}">${escapeHTML(copy.title)}</h1>
    </header>
    <div class="detail-screen-content activity-content" data-activity-list></div>`;
}

function face({ url, letter, size }, index = 0) {
    const image = url ? mediaImageMarkup([url], { alt: "", initials: letter }) : "";
    return `<span class="activity-face activity-face-${size}" data-activity-avatar="${index}" aria-hidden="true">${image || `<span>${escapeHTML(letter)}</span>`}</span>`;
}

function facesMarkup(faces) {
    if (faces.kind === "symbol") {
        return `<span class="activity-faces"><span class="activity-symbol${faces.pink ? " is-pink" : ""}" aria-hidden="true">${escapeHTML(faces.symbol)}</span></span>`;
    }
    if (faces.kind === "two") {
        return `<span class="activity-faces activity-faces-two">${face(faces.back, 1)}${face(faces.front)}</span>`;
    }
    const badge = faces.badge
        ? `<span class="activity-action-badge tone-${faces.badge.tone}" aria-hidden="true">${uiIcon(faces.badge.icon)}</span>`
        : "";
    return `<span class="activity-faces">${face(faces.face)}${badge}</span>`;
}

function sentenceMarkup(sentence, time) {
    const kept = sentence.tail === "";
    const parts = sentence.parts.map((part) => `<span class="${part.bold || kept ? "activity-name" : "activity-joiner"}">${escapeHTML(part.text)}</span>`).join("");
    const tail = sentence.tail ? `<span class="activity-what">${escapeHTML(sentence.tail)}</span>` : "";
    return `<span class="activity-sentence">${parts}${tail}<span class="activity-time"> · ${escapeHTML(time)}</span></span>`;
}

function dot(isUnread) {
    return isUnread ? `<span class="activity-unread-dot" aria-hidden="true"></span>` : "";
}

export function personMarkup(actor, name, api, index, enabled) {
    const url = !isForYouProfile(actor) && actor?.profile_picture_url ? api?.assetURL?.(actor.profile_picture_url) : null;
    const body = face({ url, letter: faceLetter(actor), size: "one" }, index) + `<span>${escapeHTML(name)}</span>`;
    return enabled
        ? `<button class="activity-person" type="button" data-haptic="selection" data-person="${index}">${body}${uiIcon("next")}</button>`
        : `<div class="activity-person">${body}</div>`;
}

/** Each action has its own button. The sentence also covers the row's empty space. */
export function activityRowMarkup(row) {
    const profileLine = row.profileLine ? `<span class="activity-profile-line">${escapeHTML(row.profileLine)}</span>` : "";
    const stack = facesMarkup(row.faces);
    const faces = row.faceAction
        ? `<button type="button" data-activity-faces data-haptic="selection" aria-label="${escapeHTML(row.faceAction)}">${stack}</button>` : stack;
    return `<div class="activity-row${row.isUnread ? " is-unread" : ""}" role="group" data-activity-row="${escapeHTML(row.id)}" data-activity-index="${row.index}" aria-label="${escapeHTML(row.label)}">
        ${faces}
        <button type="button" class="activity-text" data-haptic="selection" aria-label="${escapeHTML(row.label)}">${sentenceMarkup(row.sentence, row.time)}${profileLine}</button>
        ${row.follow || (row.thumbnail ? '<span data-activity-thumbnail aria-hidden="true"></span>' : "")}
        ${dot(row.isUnread)}
    </div>`;
}

/** A new friendship's row (NotificationRow). */
function friendRowMarkup(row) {
    const avatar = row.face
        ? face({ url: row.face.url, letter: row.face.letter, size: "friend" })
        : `<span class="activity-face activity-face-friend" aria-hidden="true">${escapeHTML(row.symbol)}</span>`;
    return `<button class="activity-row activity-friend-row${row.isUnread ? " is-unread" : ""}" type="button" data-activity-row="${escapeHTML(row.id)}" data-activity-index="${row.index}" aria-label="${escapeHTML(row.label)}">
        ${avatar}
        <span class="activity-text">
            <span class="activity-friend-title">${escapeHTML(row.title)}</span>
            ${row.detail ? `<span class="activity-friend-detail">${escapeHTML(row.detail)}</span>` : ""}
            <span class="activity-friend-time">${escapeHTML(row.time)}</span>
        </span>
        ${dot(row.isUnread)}
    </button>`;
}

/**
 * The list: `phase` "loading" (a spinner, only while empty), "empty" (the
 * empty state) or "list" (`sections`, each `{key, title, rows}`).
 */
export function listMarkup({ copy, phase, sections, loadingMore }) {
    if (phase === "loading") {
        return `<div class="activity-loading" aria-hidden="true"><span class="feed-load-more-spinner"></span></div>`;
    }
    if (phase === "empty") {
        return `<div class="feed-empty-state activity-empty">
            <img class="feed-empty-artwork" src="../assets/app/message-1.webp" alt="" width="689" height="309" decoding="async">
            <strong>${escapeHTML(copy.emptyTitle)}</strong>
            <p>${escapeHTML(copy.emptyMessage)}</p>
        </div>`;
    }
    const body = sections.map((section) => `<section class="activity-section" aria-labelledby="activity-section-${section.key}">
        <h2 class="activity-section-title" id="activity-section-${section.key}">${escapeHTML(section.title)}</h2>
        <ul class="activity-rows" role="list">
            ${section.rows.map((row) => `<li>${row.type === "friend" ? friendRowMarkup(row) : activityRowMarkup(row)}</li>`).join("")}
        </ul>
    </section>`).join("");
    const more = loadingMore ? `<div class="activity-loading-more" aria-hidden="true"><span class="feed-load-more-spinner"></span></div>` : "";
    return `${body}${more}`;
}
