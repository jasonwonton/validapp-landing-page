// The action sheet's markup (iOS validActionSheet).

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

const svg = (body) => `<svg class="report-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

export const ACTION_ICONS = {
    flag: svg('<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>'),
    block: svg('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3 15a1.5 1.5 0 0 1 2.4-1.8L8 16"/>'),
    unblock: svg('<path d="M3 3l18 18"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M17 13V6a1.5 1.5 0 0 1 3 0v7"/><path d="M8 12V8"/><path d="M18.4 18.4A7 7 0 0 1 13 20h-.5a6 6 0 0 1-5-2.7L5 14"/>'),
    trash: svg('<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>'),
    send: svg('<path d="M21 3 10 14"/><path d="m21 3-7 18-4-7-7-4Z"/>'),
    // For You's comment menu (CommentAction.systemImage): arrowshape.turn.up.left, doc.on.doc, video.badge.plus.
    reply: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
    copy: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
    video: svg('<rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="m15.5 10.5 5-3v9l-5-3"/><path d="M9 9.5v5M6.5 12h5"/>'),
};

export function actionSheetMarkup({ title, message, actions, cancelLabel }) {
    const rows = actions.map((action) => `
        <li><button class="safety-action-row${action.destructive ? " is-destructive" : ""}" type="button" data-sheet-action="${escapeHTML(action.value)}">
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
