// Under-13 parent approval: the markup (styles in ./styles.css), drawn as
// sign-up steps like iOS ParentApprovalView: the back circle, the Valid logo
// or a big emoji, a title and subtitle, white outlined cards, and the peach
// button docked at the bottom. Pure functions of the state index.js hands
// over; every word comes from model.js COPY or the server's notice.
// index.js listens for [data-pa-action] clicks and input on
// #parentApprovalPhone / #parentApprovalCode. No inline styles (the CSP
// allows none).

import { uiIcon } from "../../ui-icons.js";

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
}

/** iOS titles break with "\n". */
const lines = (text) => escapeHTML(text).replace(/\n/g, "<br>");

function titleBlock(title, subtitle) {
    return `<div class="pa-title-block"><h2 id="parentApprovalTitle" tabindex="-1">${lines(title)}</h2><p>${lines(subtitle)}</p></div>`;
}

const logo = (small = false) => `<img class="signup-step-logo pa-logo ${small ? "is-small" : ""}" src="../assets/valid_logo.webp" alt="" width="964" height="372" decoding="async">`;
const emoji = (glyph) => `<span class="pa-emoji" aria-hidden="true">${glyph}</span>`;
const note = (text) => `<p class="pa-note">${escapeHTML(text)}</p>`;
const link = (text, href, { external = true } = {}) => `<a class="pa-link" href="${escapeHTML(href)}" ${external ? 'target="_blank" rel="noopener"' : ""}>${escapeHTML(text)}</a>`;

function card({ title, body, icon }) {
    return `<div class="onboarding-privacy-card pa-card"><span aria-hidden="true">${uiIcon(icon)}</span><span><strong>${escapeHTML(title)}</strong><small>${escapeHTML(body)}</small></span></div>`;
}

const primary = (label, action, { disabled = false, busy = false } = {}) => `<button class="primary-button" type="button" data-pa-action="${action}" ${disabled ? "disabled" : ""} ${busy ? 'aria-busy="true"' : ""}>${escapeHTML(label)}</button>`;
const secondary = (label, action, { disabled = false } = {}) => `<button class="text-button pa-secondary" type="button" data-pa-action="${action}" ${disabled ? "disabled" : ""}>${escapeHTML(label)}</button>`;

const fieldError = (state) => (state.error ? 'aria-invalid="true" aria-describedby="parentApprovalError"' : "");
function errorLine(state) {
    return `<p id="parentApprovalError" class="pa-error" role="alert" ${state.error ? "" : "hidden"}>${escapeHTML(state.error || "")}</p>`;
}

/** Sign-up's phone screen (PhoneNumberEntryForm) with this step's words. */
function phoneForm(state, { icon = "", title, subtitle, button, placeholder = state.copy.phonePlaceholder, note: noteText = "", footer = "", autocomplete = "off" }) {
    const { copy } = state;
    return {
        body: `<div class="signup-entry-step signup-phone-step pa-entry">${icon ? emoji(icon) : logo(true)}${titleBlock(title, subtitle)}
            <label class="pa-field"><span>${escapeHTML(copy.phoneLabel)}</span><input id="parentApprovalPhone" type="tel" inputmode="numeric" autocomplete="${autocomplete}" maxlength="14" placeholder="${escapeHTML(placeholder)}" value="${escapeHTML(state.phoneDisplay)}" ${fieldError(state)}></label>
            ${errorLine(state)}</div>`,
        actions: `${primary(state.busy ? copy.sending : button, "send-code", { disabled: state.busy, busy: state.busy })}
            ${noteText ? `<p class="pa-note pa-note-small">${escapeHTML(noteText)}</p>` : ""}
            ${footer}`,
    };
}

function codeForm(state, { title, subtitle, button }) {
    const { copy } = state;
    const attempts = Number(state.codeSession?.attempts_remaining);
    const resend = state.resendSeconds > 0 ? copy.resendIn(state.resendSeconds) : copy.resendCode;
    return {
        body: `<div class="signup-entry-step signup-code-step pa-entry">${titleBlock(title, subtitle)}
            <label class="pa-field"><span>${escapeHTML(copy.codeLabel)}</span><input id="parentApprovalCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="${escapeHTML(copy.codePlaceholder)}" value="${escapeHTML(state.code)}" ${fieldError(state)}></label>
            ${Number.isFinite(attempts) ? `<p class="pa-note pa-note-small">${escapeHTML(copy.attemptsRemaining(attempts))}</p>` : ""}
            ${errorLine(state)}</div>`,
        actions: `${primary(state.busy ? copy.verifying : button, "confirm-code", { disabled: state.busy, busy: state.busy })}
            ${secondary(resend, "resend", { disabled: state.busy || state.resendSeconds > 0 })}
            ${secondary(copy.changePhone, "change-phone", { disabled: state.busy })}`,
    };
}

function photoStep(state) {
    const { copy } = state;
    const title = state.confirmedForPhoto && !state.photoURL ? titleBlock(copy.againTitle, copy.againSubtitle)
        : state.photoURL ? titleBlock(copy.reviewTitle, copy.reviewSubtitle)
            : titleBlock(copy.photoTitle, copy.photoSubtitle);
    let frame;
    if (state.photoURL) {
        frame = `<img class="pa-photo" src="${escapeHTML(state.photoURL)}" alt="${escapeHTML(copy.photoLabel)}">`;
    } else if (state.cameraOpen) {
        frame = `<div class="pa-camera"><video data-pa-video autoplay muted playsinline aria-label="${escapeHTML(copy.takePhoto)}"></video></div>`;
    } else {
        frame = `<button class="pa-photo-placeholder" type="button" data-pa-action="open-camera" aria-label="${escapeHTML(copy.takePhoto)}" ${state.busy ? "disabled" : ""}>${uiIcon("camera-filled")}<span>${escapeHTML(copy.tapToTake)}</span></button>`;
    }
    let actions;
    if (state.photoURL) {
        actions = `${primary(copy.usePhoto, "use-photo", { disabled: state.busy, busy: state.busy })}
            ${state.busy ? `<p class="pa-checking" role="status"><span class="pa-spinner" aria-hidden="true"></span>${escapeHTML(copy.checkingPhoto)}</p>` : secondary(copy.retakePhoto, "retake")}`;
    } else if (state.cameraOpen) {
        actions = primary(copy.takePhoto, "shutter", { disabled: !state.cameraReady });
    } else {
        actions = primary(copy.takePhoto, "open-camera", { disabled: state.busy });
    }
    return { body: `${title}${frame}${errorLine(state)}${note(copy.photoNote)}`, actions };
}

/** The whole screen for the current step: { body, actions }. */
export function stepMarkup(state) {
    const { copy, step } = state;
    switch (step) {
    // A request opened here before, while its status is read.
    case "loading":
        return {
            body: `${logo()}<h2 id="parentApprovalTitle" class="visually-hidden" tabindex="-1">${escapeHTML(copy.loading)}</h2>
                ${state.busy ? '<span class="pa-spinner" aria-hidden="true"></span>' : ""}${errorLine(state)}`,
            actions: state.busy ? "" : primary(copy.tryAgain, "resume"),
        };
    case "intro":
        return {
            body: `${logo()}${titleBlock(copy.introTitle, copy.introSubtitle)}
                <div class="pa-cards">${card({ title: copy.handTitle, body: copy.handBody, icon: "phone" })}${card({ title: copy.secondsTitle, body: copy.secondsBody, icon: "trash" })}</div>
                ${errorLine(state)}`,
            actions: `${state.policy && !state.open ? note(copy.unavailable) : ""}
                ${primary(copy.parentIsHere, "parent-here", { disabled: state.busy || Boolean(state.policy && !state.open) })}`,
        };
    case "notice":
        return {
            body: `${logo(true)}${titleBlock(copy.noticeTitle, copy.noticeSubtitle)}
                ${link(copy.faq, copy.faqURL)}
                <div class="pa-cards">${state.cards.map(card).join("")}</div>
                ${state.policy?.privacy_url ? link(copy.fullPrivacy, state.policy.privacy_url) : ""}
                ${state.policy ? `<label class="signup-sms-check pa-consent"><input type="checkbox" data-pa-action="consent" ${state.consent ? "checked" : ""}><span>${escapeHTML(state.policy.statement)}</span></label>` : ""}
                ${errorLine(state)}`,
            actions: primary(copy.agree, "agree", { disabled: state.busy || !state.consent, busy: state.busy }),
        };
    case "parentPhone":
        return phoneForm(state, { icon: "📱", title: copy.parentPhoneTitle, subtitle: copy.parentPhoneSubtitle, placeholder: copy.parentPhonePlaceholder, button: copy.textMeACode, note: copy.parentPhoneNote, footer: secondary(copy.retakeInstead, "retake", { disabled: state.busy }) });
    case "parentCode":
        return codeForm(state, { title: copy.codeTitle, subtitle: copy.codeSubtitle, button: copy.confirm });
    case "childPhone":
        return phoneForm(state, { icon: "🎉", title: copy.childPhoneTitle, subtitle: copy.childPhoneSubtitle, placeholder: copy.childPhonePlaceholder, button: copy.textMeACode, autocomplete: "tel-national", footer: state.parentAgain ? secondary(copy.parentIsHere, "approve-again", { disabled: state.busy }) : "" });
    case "childCode":
        return codeForm(state, { title: copy.childCodeTitle, subtitle: copy.childCodeSubtitle(state.phoneDisplay), button: copy.verifyCode });
    case "sameNumber":
        return {
            body: `${emoji("🙋")}${titleBlock(copy.sameNumberTitle, copy.sameNumberBody)}${errorLine(state)}`,
            actions: `${primary(copy.parentIsHere, "approve-again", { disabled: state.busy })}${secondary(copy.differentNumber, "different-number", { disabled: state.busy })}`,
        };
    case "monitoring":
        return phoneForm(state, { title: copy.monitoringTitle, subtitle: copy.monitoringSubtitle, button: copy.addMyNumber, note: copy.monitoringNote, footer: secondary(copy.skip, "skip", { disabled: state.busy }) });
    case "monitoringCode":
        return codeForm(state, { title: copy.codeTitle, subtitle: copy.codeSubtitle, button: copy.confirmMyNumber });
    case "photo":
        return photoStep(state);
    case "needsPhoto":
        return {
            body: `${emoji("📸")}${titleBlock(copy.clearerTitle, state.reason || copy.clearerFallback)}${note(copy.previousDeleted)}${errorLine(state)}`,
            actions: primary(copy.retakePhoto, "retake", { disabled: state.busy }),
        };
    case "pending":
        return {
            body: `${emoji("⏳")}${titleBlock(copy.pendingTitle, copy.pendingSubtitle)}
                <div class="pa-cards">${card({ title: copy.photoReceivedTitle, body: copy.photoReceivedBody, icon: "photo" })}${card(state.monitoring ? { title: copy.numberConfirmedTitle, body: copy.numberConfirmedBody, icon: "eye-slash" } : { title: copy.viewSkippedTitle, body: copy.viewSkippedBody, icon: "eye-slash" })}</div>${errorLine(state)}`,
            actions: secondary(copy.startOver, "start-over"),
        };
    case "approved":
        return {
            body: `${emoji("🎉")}${titleBlock(copy.approvedTitle, copy.approvedSubtitle)}
                <div class="pa-cards">${state.monitoring ? card({ title: copy.parentSignInTitle, body: copy.parentSignInBody, icon: "lock" }) : ""}${card({ title: copy.photoGoneTitle, body: copy.photoGoneBody, icon: "trash" })}</div>`,
            actions: `${primary(copy.imTheKid, "approved")}${secondary(copy.startOver, "start-over")}`,
        };
    case "declined":
    default:
        return {
            body: `${titleBlock(copy.declinedTitle, state.reason || copy.declinedFallback)}${link(copy.support, `mailto:${copy.support}`, { external: false })}`,
            actions: primary(copy.backToAge, "back-to-age"),
        };
    }
}

/** The dialog's frame: the back circle, the scrolling body and the docked actions. */
export function frameMarkup(copy) {
    return `<div class="pa-screen">
        <div class="signup-flow-controls"><button class="signup-back-button" type="button" data-pa-action="back" aria-label="${escapeHTML(copy.backToAge)}">‹</button></div>
        <div class="pa-body" data-pa-body></div>
        <div class="signup-turnstile" data-pa-check aria-label="Security verification"></div>
        <div class="pa-actions" data-pa-actions></div>
    </div>`;
}
