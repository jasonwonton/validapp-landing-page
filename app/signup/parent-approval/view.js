// Under-13 parent approval: the markup (styles in ./styles.css), drawn as
// sign-up steps like iOS ParentApprovalView: the back circle, the Valid logo
// or a big emoji, a title and subtitle, white outlined cards, and the peach
// button docked at the bottom. Pure functions of the state index.js hands
// over; every word comes from model.js COPY or the server's notice.
// index.js listens for [data-pa-action] clicks and input on
// #parentApprovalPhone / #parentApprovalCode. No inline styles (the CSP
// allows none).

import { uiIcon } from "../../ui-icons.js";
import { isWholeCode, isWholeNumber } from "./model.js";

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

/** The cards' own pictures, as iOS draws them; any other name is one of the app's. */
const CARD_ICONS = {
    handset: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10.5 5h3"/>',
    account: '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="9.5" r="3" fill="currentColor" stroke="none"/><path d="M6.8 17.6a5.6 5.6 0 0 1 10.4 0 7.6 7.6 0 0 1-10.4 0Z" fill="currentColor" stroke="none"/>',
    chats: '<path d="M15 5.5V5a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2v3l3-2.4"/><path d="M11 9h9a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2v3l-3.5-3H11a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2Z"/>',
    friends: '<circle cx="8" cy="8.5" r="3"/><circle cx="16.5" cy="8.5" r="3"/><path d="M2 18.5a6 6 0 0 1 11 0Z"/><path d="M15.5 14.2a6 6 0 0 1 6.5 4.3h-5.5"/>',
    shield: '<path d="M12 2.5 4 5.5v6c0 5 3.4 8.4 8 10 4.6-1.6 8-5 8-10v-6Z"/><rect x="8.5" y="11" width="7" height="5" rx="1" fill="currentColor" stroke="none"/><path d="M10 11V9.5a2 2 0 0 1 4 0V11"/>',
    controls: '<path d="M3 6h9m4 0h5M3 12h2m4 0h12M3 18h9m4 0h5"/><circle cx="14" cy="6" r="2"/><circle cx="7" cy="12" r="2"/><circle cx="14" cy="18" r="2"/>',
};

function cardIcon(name) {
    if (!CARD_ICONS[name]) return uiIcon(name);
    return `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${CARD_ICONS[name]}</svg>`;
}

function card({ title, body, icon }) {
    return `<div class="onboarding-privacy-card pa-card"><span aria-hidden="true">${cardIcon(icon)}</span><span><strong>${escapeHTML(title)}</strong><small>${escapeHTML(body)}</small></span></div>`;
}

const primary = (label, action, { disabled = false, busy = false } = {}) => `<button class="primary-button" type="button" data-pa-action="${action}" ${disabled ? "disabled" : ""} ${busy ? 'aria-busy="true"' : ""}>${escapeHTML(label)}</button>`;
const secondary = (label, action, { disabled = false } = {}) => `<button class="text-button pa-secondary" type="button" data-pa-action="${action}" ${disabled ? "disabled" : ""}>${escapeHTML(label)}</button>`;

const fieldError = (state) => (state.error ? 'aria-invalid="true" aria-describedby="parentApprovalError"' : "");
function errorLine(state) {
    return `<p id="parentApprovalError" class="pa-error" role="alert" ${state.error ? "" : "hidden"}>${escapeHTML(state.error || "")}</p>`;
}

/** "Want to see their account?" (ParentViewOfferForm): Skip is docked, so it is always in sight. */
function monitoringStep(state) {
    const { copy } = state;
    return {
        body: `<div class="signup-entry-step signup-phone-step pa-entry">${logo()}${titleBlock(copy.monitoringTitle, copy.monitoringSubtitle)}
            <input id="parentApprovalPhone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="14" aria-label="${escapeHTML(copy.phoneLabel)}" placeholder="${escapeHTML(copy.phonePlaceholder)}" value="${escapeHTML(state.phoneDisplay)}" ${fieldError(state)}>
            <p class="pa-note pa-note-small">${escapeHTML(copy.monitoringNote)}</p>
            ${primary(state.busy ? copy.sending : copy.addMyNumber, "send-code", { disabled: state.busy || !isWholeNumber(state), busy: state.busy })}
            ${errorLine(state)}</div>`,
        actions: `<button class="text-button pa-skip" type="button" data-pa-action="skip" ${state.busy ? "disabled" : ""}>${escapeHTML(copy.skip)}</button>`,
    };
}

/** Its code (PhoneVerificationCodeView). */
function codeStep(state) {
    const { copy } = state;
    const attempts = Number(state.codeSession?.attempts_remaining);
    return {
        body: `<div class="signup-entry-step signup-code-step pa-entry">${titleBlock(copy.codeTitle, copy.codeSubtitle)}
            <input id="parentApprovalCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="10" aria-label="${escapeHTML(copy.codeLabel)}" placeholder="${escapeHTML(copy.codePlaceholder)}" value="${escapeHTML(state.code)}" ${fieldError(state)}>
            ${primary(state.busy ? copy.verifying : copy.confirmMyNumber, "confirm-code", { disabled: state.busy || !isWholeCode(state), busy: state.busy })}
            ${Number.isFinite(attempts) ? `<p class="pa-note">${escapeHTML(copy.attemptsRemaining(attempts))}</p>` : ""}
            ${errorLine(state)}
            ${secondary(state.resendSeconds > 0 ? copy.resendIn(state.resendSeconds) : copy.resendCode, "resend", { disabled: state.busy || state.resendSeconds > 0 })}
            <button class="text-button pa-change-phone" type="button" data-pa-action="change-phone" ${state.busy ? "disabled" : ""}>${escapeHTML(copy.changePhone)}</button></div>`,
        actions: "",
    };
}

function photoStep(state) {
    const { copy } = state;
    const title = state.photoURL ? titleBlock(copy.reviewTitle, copy.reviewSubtitle) : titleBlock(copy.photoTitle, copy.photoSubtitle);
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
            actions: state.busy ? "" : `${primary(copy.tryAgain, "resume")}${secondary(copy.startOver, "start-over")}`,
        };
    case "intro":
        return {
            body: `${logo()}${titleBlock(copy.introTitle, copy.introSubtitle)}
                <div class="pa-cards">${card({ title: copy.handTitle, body: copy.handBody, icon: "handset" })}${card({ title: copy.secondsTitle, body: copy.secondsBody, icon: "trash" })}</div>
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
    case "monitoring":
        return monitoringStep(state);
    case "monitoringCode":
        return codeStep(state);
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
                <div class="pa-cards">${card({ title: copy.photoReceivedTitle, body: copy.photoReceivedBody, icon: "photo" })}${card({ title: copy.viewSkippedTitle, body: copy.viewSkippedBody, icon: "eye-slash" })}</div>${errorLine(state)}`,
            actions: secondary(copy.startOver, "start-over"),
        };
    case "approved":
        return {
            body: `${emoji("🎉")}${titleBlock(copy.approvedTitle, copy.approvedSubtitle)}
                <div class="pa-cards">${card({ title: copy.photoGoneTitle, body: copy.photoGoneBody, icon: "trash" })}</div>`,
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
