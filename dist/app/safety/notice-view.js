// The moderation notice's markup (iOS CommentModerationNoticeView).

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

const svg = (body) => `<svg class="notice-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const HAND = svg('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3 15a1.5 1.5 0 0 1 2.4-1.8L8 16"/>');
const SHIELD = svg('<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.4 7.5 9.5 4.4-1.1 7.5-4.9 7.5-9.5V6Z"/><path d="M12 8v4.5"/><path d="M12 16h.01"/>');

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
