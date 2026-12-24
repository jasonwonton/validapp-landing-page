// The report sheet's markup (iOS ReportFlowView). Strings come from
// report-model.js; this file only lays them out.

import { uiIcon } from "../ui-icons-more.js";
import { REPORT_CATEGORIES, REPORT_FLOW_COPY } from "./report-model.js";

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

/** One glyph per category, drawn like the SF Symbols iOS uses. */
export const REPORT_ICONS = {
    harassment: uiIcon("chat-pair-alert", "report-glyph"),
    threat: uiIcon("shield-alert", "report-glyph"),
    self_harm: uiIcon("heart-square", "report-glyph"),
    sexual: uiIcon("eye-slash", "report-glyph"),
    hate: uiIcon("megaphone-line", "report-glyph"),
    impersonation: uiIcon("person-circle-question", "report-glyph"),
    spam: uiIcon("mail-badge", "report-glyph"),
    other: uiIcon("ellipsis-circle", "report-glyph"),
    chevronRight: uiIcon("next", "report-glyph"),
    chevronLeft: uiIcon("back", "report-glyph"),
    close: uiIcon("close", "report-glyph"),
    photo: uiIcon("photo-plus", "report-glyph"),
    phone: uiIcon("phone", "report-glyph"),
    message: uiIcon("message-fill", "report-glyph"),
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
