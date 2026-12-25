// The action sheet's markup (iOS validActionSheet).

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

const svg = (body) => `<svg class="report-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

export const ACTION_ICONS = {
    flag: svg('<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>'),
    block: svg('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3 15a1.5 1.5 0 0 1 2.4-1.8L8 16"/>'),
    unblock: svg('<path d="M3 3l18 18"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M17 13V6a1.5 1.5 0 0 1 3 0v7"/><path d="M8 12V8"/><path d="M18.4 18.4A7 7 0 0 1 13 20h-.5a6 6 0 0 1-5-2.7L5 14"/>'),
    "person-minus": svg('<circle cx="10" cy="7.5" r="3.5"/><path d="M3.5 20v-1.5a5 5 0 0 1 5-5h3M15.5 17h6"/>'),
    trash: svg('<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>'),
    send: svg('<path d="M21 3 10 14"/><path d="m21 3-7 18-4-7-7-4Z"/>'),
    reply: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
    dismiss: svg('<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>'),
    mute: svg('<path d="M3 3l18 18"/><path d="M8.7 4.7A6 6 0 0 1 18 9.5c0 2.6.5 4.3 1.1 5.4M17 17H4.5s1.5-1.6 1.5-7.5c0-.8.2-1.6.4-2.3"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>'),
    copy: svg('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>'),
    // For You's comment menu: Reply with video (CommentAction.systemImage video.badge.plus).
    video: svg('<rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="m15.5 10.5 5-3v9l-5-3"/><path d="M9 9.5v5M6.5 12h5"/>'),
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
