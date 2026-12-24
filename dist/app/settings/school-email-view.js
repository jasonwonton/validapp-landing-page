// School email's markup (SchoolEmailProfileRow, SchoolEmailBadge and
// SchoolEmailVerificationSheet.swift). Every word comes from the model's COPY;
// everything is escaped. Styles in ./school-email.css.
import { uiIcon } from "../ui-icons.js";
import { COPY } from "./school-email-model.js";

export const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

// SchoolEmailBookShape and SchoolEmailCheckShape: a gray outline for the
// owner's action; teal with mint pages and a check once verified.
const BOOK = '<path class="school-email-book" d="M12.5 4Q7.5 .4 1.5 2V16Q7.5 14.4 12.5 18ZM12.5 4Q17.5 .4 23.5 2V16Q17.5 14.4 12.5 18Z"/>';
export const badgeMark = (style) => `<svg class="school-email-mark is-${style}" viewBox="0 0 25 20" aria-hidden="true" focusable="false">${BOOK}${style === "action" ? "" : '<path class="school-email-check" d="M15 10 17.25 12 21.25 7.2"/>'}</svg>`;

/** The owner's row under the school: the outlined Verify action (and its first-time hint), or the badge. */
export function profileRowMarkup(kind, { hint = false } = {}) {
    if (kind === "verified") {
        return `<button class="school-email-badge" type="button" data-school-email="explain" aria-label="${escapeHTML(COPY.badgeLabel)}">${badgeMark("verified")}<span>${escapeHTML(COPY.badge)}</span></button>`;
    }
    return `<button class="school-email-verify" type="button" data-school-email="open" aria-label="${escapeHTML(COPY.verifyLabel)}">${badgeMark("action")}<span>${escapeHTML(COPY.verify)}</span></button>
        ${hint ? `<span class="school-email-hint">${escapeHTML(COPY.hint)}<button type="button" data-school-email="dismiss-hint" aria-label="${escapeHTML(COPY.dismissHint)}">${uiIcon("close")}</button></span>` : ""}`;
}

/** SF Symbol book, drawn for the web, in Settings' row. */
export function settingsRowMarkup(kind) {
    return `<span class="settings-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 6.4C9.5 4.6 6.3 4.2 3 4.8v13.4c3.3-.6 6.5-.2 9 1.6 2.5-1.8 5.7-2.2 9-1.6V4.8c-3.3-.6-6.5-.2-9 1.6Zm0 0v13.4"/></svg></span><span><strong>${escapeHTML(COPY.settingsTitle)}</strong><small>${escapeHTML(kind === "verified" ? COPY.settingsVerified : COPY.settingsVerify)}</small></span><span aria-hidden="true">›</span>`;
}

const title = (text) => `<h2 id="schoolEmailTitle" tabindex="-1">${escapeHTML(text)}</h2>`;
const primary = (text, attributes = 'type="submit"') => `<button class="primary-button" ${attributes}>${escapeHTML(text)}</button>`;
const link = (action, text) => `<button class="text-button" type="button" data-school-email="${action}">${escapeHTML(text)}</button>`;
const NOT_NOW = `<button class="school-email-not-now" type="button" data-school-email="close">${escapeHTML(COPY.notNow)}</button>`;
const ERROR = '<p class="school-email-error" role="alert" data-error></p>';
const resend = '<button class="text-button" type="button" data-school-email="resend"></button>';

// Neither field has a name, so no form submission could ever carry one.
const STEPS = {
    loading: () => '<div class="school-email-center"><span class="play-spinner" role="status" aria-label="Loading"></span></div>',
    email: () => `<form novalidate autocomplete="on" data-school-email-form="send">
        ${title(COPY.emailTitle)}<p>${escapeHTML(COPY.emailDetail)}</p>
        <input type="email" data-email placeholder="${escapeHTML(COPY.emailPlaceholder)}" aria-label="${escapeHTML(COPY.emailLabel)}" autocomplete="email" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="send">
        <p class="form-hint">${escapeHTML(COPY.emailPrivate)}</p>
        ${ERROR}<div class="school-email-request" data-request></div>
        ${primary(COPY.send)}${NOT_NOW}${link("none", COPY.noSchoolEmail)}
    </form>`,
    code: () => `<form novalidate autocomplete="off" data-school-email-form="verify">
        ${title(COPY.codeTitle)}<p data-code-detail></p>
        <input type="text" data-code inputmode="numeric" autocomplete="one-time-code" placeholder="${escapeHTML(COPY.codePlaceholder)}" aria-label="${escapeHTML(COPY.codeLabel)}" enterkeyhint="done">
        <p class="school-email-selectable" data-spam-hint></p>
        <section class="school-email-help" data-help hidden>
            <h3>${escapeHTML(COPY.didntGetIt)}</h3><p class="school-email-selectable" data-help-body></p>
            <div class="school-email-links">${resend}${link("change", COPY.useDifferentEmail)}</div>
        </section>
        ${ERROR}${primary(COPY.verifyCode)}
        <div class="school-email-links">${resend}${link("change", COPY.changeEmail)}</div>
        ${NOT_NOW}
    </form>`,
    verified: () => `<div class="school-email-center">${badgeMark("verified")}${title(COPY.verified)}</div>`,
    unavailable: () => `<div class="school-email-center"><p id="schoolEmailTitle" tabindex="-1">${escapeHTML(COPY.unavailable)}</p></div>`,
    none: () => `<div class="school-email-page">${title(COPY.noneTitle)}<p>${escapeHTML(COPY.noneBody)}</p>${primary(COPY.done, 'type="button" data-school-email="back"')}</div>`,
};

/** One step of the sheet. "No school email?" has only Done, as on the iPhone. */
export function stepMarkup(step) {
    const close = `<button class="icon-button" type="button" data-school-email="close" aria-label="${escapeHTML(COPY.close)}">${uiIcon("close")}</button>`;
    return `<header class="school-email-toolbar">${step === "none" ? "" : close}</header>${STEPS[step]()}`;
}

export function requestMarkup(requested) {
    return requested ? `<p>${escapeHTML(COPY.requestedSchool)}</p>` : link("request", COPY.requestSchool);
}

/** What the badge means, and what it doesn't (SchoolEmailExplanationSheet). */
export function explanationMarkup() {
    return `<div class="school-email-explanation">${badgeMark("verified")}${title(COPY.badge)}<p>${escapeHTML(COPY.explanation)}</p><p class="form-hint">${escapeHTML(COPY.explanationOptional)}</p>${primary(COPY.done, 'type="button" data-school-email="close"')}</div>`;
}
