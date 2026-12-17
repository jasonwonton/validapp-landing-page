// The iPhone's SupportResourcesCard (six7 ios Views/Feed/ForYou/
// SupportResourcesCard.swift, Models/SupportPrompt.swift): shown once, to the
// author, when a response says what they just sent mentions wanting to die or
// hurt themselves (`support: {kind: "self_harm"}` on a new comment or post,
// and in Discover's search results). Nothing they wrote is hidden for it.
// Its words are the iPhone's, word for word. The links use the `sms:<n>?&body=`
// form, which both iPhone and Android read (the iPhone's own `&body=` form
// loses the body or the number on Android).
//
// Any For You code that gets such a response calls `supportPrompt(response)`
// (or dispatches `valid:support-prompt` with `{ kind }`); one card at a time.

import { openSheet } from "./sheets.js";

export const SUPPORT_COPY = Object.freeze({
    title: "You're not alone",
    message: "It sounds like things might be really hard right now. Talking to someone can help, any time, for free.",
    danger: "If you're in danger right now, call 911.",
    close: "Close",
    resources: [
        { title: "Call 988", detail: "988 Suicide & Crisis Lifeline", href: "tel:988", icon: "phone" },
        { title: "Text 988", detail: "988 Suicide & Crisis Lifeline", href: "sms:988", icon: "message" },
        { title: "Text HOME to 741741", detail: "Crisis Text Line", href: "sms:741741?&body=HOME", icon: "bubbles" },
    ],
});

export const SUPPORT_EVENT = "valid:support-prompt";

const ICONS = {
    phone: '<path d="M6.6 3.5 9 3l1.6 4.2-1.8 1.4a12 12 0 0 0 6.6 6.6l1.4-1.8L21 15l-.5 2.4A2.6 2.6 0 0 1 18 19.6C10.3 19.6 4.4 13.7 4.4 6a2.6 2.6 0 0 1 2.2-2.5Z" fill="currentColor"/>',
    message: '<path d="M12 3.5c5.2 0 9.3 3.4 9.3 7.7S17.2 19 12 19c-1 0-2-.1-2.9-.4L4.5 20.5l1.3-3.6C3.9 15.5 2.7 13.5 2.7 11.2 2.7 6.9 6.8 3.5 12 3.5Z" fill="currentColor"/>',
    bubbles: '<path d="M9.5 3C14 3 17.5 5.8 17.5 9.3S14 15.6 9.5 15.6c-.8 0-1.6-.1-2.3-.3L3.5 16.8l1-2.9C3.3 12.7 2.5 11.1 2.5 9.3 2.5 5.8 5.5 3 9.5 3Z" fill="currentColor"/><path d="M19 9.6c1.6 1 2.6 2.5 2.6 4.2 0 1.4-.6 2.6-1.6 3.6l.8 2.4-3-1.2a8 8 0 0 1-2 .3c-2.3 0-4.3-.9-5.5-2.3 4.6-.2 8.3-3.1 8.7-7Z" fill="currentColor"/>',
};
const icon = (name) => `<svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;

let open = null;

/** Shows the card (one at a time); resolves when it closes. */
export function showSupportCard() {
    if (open) return open;
    open = openSheet({
        className: "fy-support-sheet",
        label: SUPPORT_COPY.title,
        html: `<div class="fy-sheet-body fy-support" data-testid="support-resources">
            <span class="fy-grabber" aria-hidden="true"></span>
            <h2>${SUPPORT_COPY.title}</h2>
            <p class="fy-support-message">${SUPPORT_COPY.message}</p>
            <div class="fy-support-resources">
                ${SUPPORT_COPY.resources.map((item) => `<a class="fy-support-resource" href="${item.href}" aria-description="${item.detail}">${icon(item.icon)}<span><strong>${item.title}</strong><small>${item.detail}</small></span></a>`).join("")}
            </div>
            <p class="fy-support-note">${SUPPORT_COPY.danger}</p>
            <button class="secondary-button fy-sheet-cancel" type="button" data-fy-support-close>${SUPPORT_COPY.close}</button>
        </div>`,
        onReady: ({ dialog, done }) => {
            dialog.addEventListener("click", (event) => { if (event.target.closest("[data-fy-support-close]")) done(null); });
        },
    }).finally(() => { open = null; });
    return open;
}

/** A response's `support` prompt: the card for `self_harm`; any other kind is ignored. */
export function supportPrompt(response) {
    if (response?.support?.kind === "self_harm") void showSupportCard();
}

let listening = false;
/** Lets code that doesn't import this module ask for the card (`valid:support-prompt`). */
export function listenForSupportPrompts() {
    if (listening) return;
    listening = true;
    addEventListener(SUPPORT_EVENT, (event) => supportPrompt({ support: event.detail }));
}
