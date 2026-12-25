// The report sheet's markup (iOS ReportFlowView). Strings come from
// report-model.js; this file only lays them out.

import { REPORT_CATEGORIES, REPORT_FLOW_COPY } from "./report-model.js";

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

const svg = (body) => `<svg class="report-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

/** One glyph per category, drawn like the SF Symbols iOS uses. */
export const REPORT_ICONS = {
    harassment: svg('<path d="M4 5h11a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9l-4 3v-3H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/><path d="M9.5 7.5v3"/><path d="M9.5 12.5h.01"/><path d="M19 9h1a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-1v3l-4-3h-3"/>'),
    threat: svg('<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.4 7.5 9.5 4.4-1.1 7.5-4.9 7.5-9.5V6Z"/><path d="M12 8v4.5"/><path d="M12 16h.01"/>'),
    self_harm: svg('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 16.5s-4-2.4-4-5.2A2.2 2.2 0 0 1 12 10a2.2 2.2 0 0 1 4 1.3c0 2.8-4 5.2-4 5.2Z"/>'),
    sexual: svg('<path d="M3 3l18 18"/><path d="M10.6 5.1A9.8 9.8 0 0 1 12 5c5 0 9 5 10 7a14 14 0 0 1-3 3.9"/><path d="M6.4 6.5C4.3 7.9 2.8 10 2 12c1 2 5 7 10 7a9.4 9.4 0 0 0 4.3-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
    hate: svg('<path d="M3 10v4a1 1 0 0 0 1 1h2l6 4V5L6 9H4a1 1 0 0 0-1 1Z"/><path d="M16 9a4 4 0 0 1 0 6"/><path d="M19 6.5a8 8 0 0 1 0 11"/>'),
    impersonation: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="10" r="3"/><path d="M6.6 18.2a6 6 0 0 1 10.8 0"/><path d="M17.5 3.5a2 2 0 1 1 2.8 2.3c-.6.3-.8.7-.8 1.2"/><path d="M19.5 9h.01"/>'),
    spam: svg('<rect x="2.5" y="5" width="16" height="13" rx="2"/><path d="m2.5 7 8 5.5 8-5.5"/><circle cx="19" cy="6" r="3" fill="currentColor" stroke="none"/>'),
    other: svg('<circle cx="12" cy="12" r="9"/><path d="M8 12h.01M12 12h.01M16 12h.01" stroke-width="3"/>'),
    chevronRight: svg('<path d="m9 6 6 6-6 6"/>'),
    chevronLeft: svg('<path d="m15 6-6 6 6 6"/>'),
    close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
    photo: svg('<rect x="3" y="5" width="15" height="14" rx="2.5"/><circle cx="8.5" cy="10" r="1.5"/><path d="m3 17 4.5-4.5L11 16l2.5-2.5L18 18"/><path d="M19.5 3v5M17 5.5h5"/>'),
    phone: svg('<path d="M5 3h3l2 5-2.5 1.5a11 11 0 0 0 5 5L14 12l5 2v3a2 2 0 0 1-2 2A15 15 0 0 1 3 5a2 2 0 0 1 2-2Z" fill="currentColor" stroke="none"/>'),
    message: svg('<path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4V5a1 1 0 0 1 1-1Z" fill="currentColor" stroke="none"/>'),
};

const closeButton = () => `<button class="report-flow-icon-button report-flow-close" type="button" data-report-cancel aria-label="${REPORT_FLOW_COPY.cancel}">${REPORT_ICONS.close}</button>`;

export function categoryStepMarkup(configuration) {
    const rows = configuration.categories.map((key) => `
        <li><button class="report-flow-category" type="button" data-report-category="${escapeHTML(key)}" aria-describedby="reportFlowHint">
            <span class="report-flow-category-icon">${REPORT_ICONS[REPORT_CATEGORIES[key].icon]}</span>
            <span class="report-flow-category-title">${escapeHTML(REPORT_CATEGORIES[key].title)}</span>
            <span class="report-flow-chevron">${REPORT_ICONS.chevronRight}</span>
        </button></li>`).join("");
    return `<div class="report-flow-step" data-step="categories">
        <header class="report-flow-header">
            <div class="report-flow-heading">
                <h2 id="reportFlowTitle" tabindex="-1">${escapeHTML(configuration.title)}</h2>
                <p class="report-flow-subtitle">${REPORT_FLOW_COPY.whatsGoingOn}</p>
            </div>
            ${closeButton()}
        </header>
        <span id="reportFlowHint" class="visually-hidden">Then you can add details</span>
        <ul class="report-flow-categories" role="list">${rows}</ul>
    </div>`;
}

export function photoRowMarkup({ photo, preparing, sending }) {
    const body = photo
        ? `<div class="report-flow-photo-added">
                <img src="${escapeHTML(photo.url)}" alt="The photo you're adding">
                <span>${REPORT_FLOW_COPY.photoAdded}</span>
                <button class="report-flow-icon-button" type="button" data-report-photo-remove aria-label="${REPORT_FLOW_COPY.removePhoto}"${sending ? " disabled" : ""}>${REPORT_ICONS.close}</button>
            </div>`
        : `<label class="report-flow-photo-add"${preparing ? ' aria-busy="true"' : ""}>
                <input class="visually-hidden" type="file" accept="image/*" data-report-photo-input${sending || preparing ? " disabled" : ""}>
                <span class="report-flow-category-icon">${preparing ? '<span class="report-flow-spinner" aria-hidden="true"></span>' : REPORT_ICONS.photo}</span>
                <span>${REPORT_FLOW_COPY.addPhoto}</span>
            </label>`;
    return `${body}<p class="report-flow-fineprint">${REPORT_FLOW_COPY.photoFinePrint}</p>`;
}

function safetyNoteMarkup(category) {
    const info = REPORT_CATEGORIES[category];
    if (!info.safetyNote) return "";
    const links = info.crisisLine
        ? `<div class="report-flow-crisis">
                <a class="report-flow-crisis-link" href="tel:988">${REPORT_ICONS.phone}<span>${REPORT_FLOW_COPY.callCrisisLine}</span></a>
                <a class="report-flow-crisis-link" href="sms:988">${REPORT_ICONS.message}<span>${REPORT_FLOW_COPY.textCrisisLine}</span></a>
            </div>`
        : "";
    return `<div class="report-flow-note" data-report-safety-note><p>${escapeHTML(info.safetyNote)}</p>${links}</div>`;
}

export function detailsStepMarkup({ configuration, category, details, photoRow, error, sending }) {
    const info = REPORT_CATEGORIES[category];
    return `<div class="report-flow-step" data-step="details">
        <header class="report-flow-header report-flow-header-nav">
            <button class="report-flow-icon-button" type="button" data-report-back aria-label="${REPORT_FLOW_COPY.back}"${sending ? " disabled" : ""}>${REPORT_ICONS.chevronLeft}</button>
            ${closeButton()}
        </header>
        <div class="report-flow-fields">
            <div class="report-flow-heading">
                <h2 id="reportFlowTitle" class="report-flow-chosen" tabindex="-1"><span class="report-flow-category-icon">${REPORT_ICONS[info.icon]}</span><span>${escapeHTML(info.title)}</span></h2>
                <p class="report-flow-message">${escapeHTML(configuration.message)}</p>
            </div>
            ${safetyNoteMarkup(category)}
            <label class="report-flow-details">
                <span class="visually-hidden">${REPORT_FLOW_COPY.detailsPlaceholder}</span>
                <textarea data-report-details rows="3" maxlength="500" placeholder="${REPORT_FLOW_COPY.detailsPlaceholder}">${escapeHTML(details)}</textarea>
            </label>
            ${photoRow ? `<div class="report-flow-photo" data-report-photo-slot>${photoRow}</div>` : ""}
            <p class="report-flow-error" data-report-error role="alert"${error ? "" : " hidden"}>${escapeHTML(error)}</p>
        </div>
        <button class="danger-button report-flow-submit" type="button" data-report-submit>${escapeHTML(configuration.submitTitle)}</button>
    </div>`;
}
