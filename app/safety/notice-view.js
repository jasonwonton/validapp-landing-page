// The moderation notice's markup (iOS CommentModerationNoticeView).
import { uiIcon } from "../ui-icons-more.js";

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

const HAND = uiIcon("hand-filled", "notice-glyph");
const SHIELD = uiIcon("shield-alert-filled", "notice-glyph");

export function noticeMarkup({ notice, copy, isRestriction, returnsLine, appeal, working }) {
    const appealRow = appeal === "requested"
        ? `<p class="moderation-notice-appeal-done" role="status">${escapeHTML(copy.appealRequested)}</p>`
        : appeal
        ? `<button class="text-button moderation-notice-appeal" type="button" data-notice-appeal${working ? " disabled" : ""}>${escapeHTML(copy.appeal)}</button>
           ${appeal === "failed" ? `<p class="moderation-notice-error" role="alert">${escapeHTML(copy.appealFailed)}</p>` : ""}`
        : "";
    return `<div class="moderation-notice-content${isRestriction ? " is-restriction" : ""}">
        <div class="moderation-notice-body">
            <span class="moderation-notice-icon">${isRestriction ? HAND : SHIELD}</span>
            <h2 id="moderationNoticeTitle" tabindex="-1">${escapeHTML(notice.title)}</h2>
            <p id="moderationNoticeMessage" class="moderation-notice-message">${escapeHTML(notice.message)}</p>
            ${returnsLine ? `<p class="moderation-notice-returns">${escapeHTML(returnsLine)}</p>` : ""}
        </div>
        <div class="moderation-notice-actions">
            <button class="primary-button moderation-notice-acknowledge" type="button" data-notice-acknowledge${working ? " disabled" : ""}>${escapeHTML(copy.acknowledge)}</button>
            ${appealRow}
        </div>
    </div>`;
}
