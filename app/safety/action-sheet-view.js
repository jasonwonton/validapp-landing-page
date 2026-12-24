// The action sheet's markup (iOS validActionSheet).
import { uiIcon } from "../ui-icons-more.js";

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

export const ACTION_ICONS = {
    // Outlined in the comment, plan and parent menus, filled in the rest.
    "flag-line": uiIcon("flag", "report-glyph"),
    "block-line": uiIcon("hand", "report-glyph"),
    flag: uiIcon("flag-filled", "report-glyph"),
    block: uiIcon("hand-filled", "report-glyph"),
    unblock: uiIcon("hand-slash-filled", "report-glyph"),
    "person-minus": uiIcon("person-badge-minus", "report-glyph"),
    trash: uiIcon("trash", "report-glyph"),
    send: uiIcon("paperplane-line", "report-glyph"),
    reply: uiIcon("reply-line", "report-glyph"),
    dismiss: uiIcon("close-circle", "report-glyph"),
    mute: uiIcon("bell-slash", "report-glyph"),
    copy: uiIcon("copy", "report-glyph"),
    // The parent's own menu.
    refresh: uiIcon("refresh", "report-glyph"),
    leave: uiIcon("leave", "report-glyph"),
    // A For You chat's row menu (ForYouInboxRowMenu).
    accept: uiIcon("checkmark-circle", "report-glyph"),
    read: uiIcon("mail-open", "report-glyph"),
    unread: uiIcon("mail-badge", "report-glyph"),
    unmute: uiIcon("bell", "report-glyph"),
    // For You's comment menu: Reply with video (CommentAction.systemImage video.badge.plus).
    video: uiIcon("video-plus", "report-glyph"),
};

export function actionSheetMarkup({ title, message, actions, cancelLabel }) {
    const rows = actions.map((action) => `
        <li${action.divider ? ' class="safety-action-divided"' : ""}><button class="safety-action-row${action.destructive ? " is-destructive" : ""}" type="button" data-sheet-action="${escapeHTML(action.value)}">
            ${action.icon && ACTION_ICONS[action.icon] ? `<span class="safety-action-icon">${ACTION_ICONS[action.icon]}</span>` : ""}
            <span class="safety-action-label">${escapeHTML(action.label)}</span>
        </button></li>`).join("");
    return `<div class="safety-action-content">
        <header class="safety-action-header">
            <h2 id="safetyActionSheetTitle" tabindex="-1">${escapeHTML(title)}</h2>
            ${message ? `<p class="safety-action-message">${escapeHTML(message)}</p>` : ""}
        </header>
        <ul class="safety-action-list" role="list">${rows}</ul>
        <button class="secondary-button safety-action-cancel" type="button" data-sheet-cancel>${escapeHTML(cancelLabel)}</button>
    </div>`;
}
