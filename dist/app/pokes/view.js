// Pokes' markup (styles in ./styles.css). Pure functions of what index.js
// hands over; every word comes from model.js (the iOS copy) or from the
// server (a sender's name, the server's refusal). Every value is escaped.
// Hooks: profile [data-poke-act="poke"|"back"], [data-poke-dismiss];
// screen [data-pokes-action="close"|"retry"|"dismiss"], rows
// [data-poke-person="<user id>"] and [data-poke-back="<poke id>"]. No
// inline styles (the CSP allows none).

import { uiIcon } from "../ui-icons.js";
import { mediaImageMarkup } from "../media-url.js";
import { COPY, initials } from "./model.js";

export function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
}

export const escapeAttribute = escapeHTML;

// SF Symbol hand.point.right.fill, drawn for the web.
const HAND = `<svg class="poke-hand" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M2.8 11c0-2.1 1.6-3.8 3.7-3.8H11.5V19H8.2a5.4 5.4 0 0 1-5.4-5.4Z"/><rect x="9.5" y="7.2" width="12.8" height="3.6" rx="1.8"/><rect x="9" y="11.5" width="7.2" height="2.4" rx="1.2"/><rect x="9" y="14.3" width="6.6" height="2.3" rx="1.15"/><rect x="9" y="17" width="5.4" height="2" rx="1"/></svg>`;
const SPINNER = '<span class="pokes-spinner" aria-hidden="true"></span>';

function banner(message, attribute) {
    return `<button class="pokes-error" type="button" ${attribute} aria-description="${escapeAttribute(COPY.dismissesMessage)}"><span class="pokes-error-mark" aria-hidden="true">!</span><span>${escapeHTML(message)}</span>${uiIcon("close")}</button>`;
}

// MARK: - The profile (ProfilePokeSlot, compact)

/** The small round button at the end of the profile's last button row. */
export function roundButtonMarkup({ kind, name, pokedBack = false, busy = false, labelled = false }) {
    if (kind === "waiting") {
        // Disabled, with what the viewer can do next (iOS accessibilityHint).
        return `<button class="poke-round-button is-waiting" type="button" aria-disabled="true" data-poke-waiting aria-label="${escapeAttribute(pokedBack ? COPY.pokedBack : COPY.poked)}" aria-description="${escapeAttribute(COPY.waitingHint)}">${uiIcon("check")}</button>`;
    }
    return `<button class="poke-round-button" type="button" data-poke-act="poke" aria-label="${escapeAttribute(COPY.pokeLabel(name))}"${busy ? ' aria-disabled="true" aria-busy="true"' : ""}>${busy ? SPINNER : HAND}${labelled && !busy ? COPY.poke : ""}</button>`;
}

/** The full-width Poke back row, only while they have poked the viewer. */
export function backRowMarkup({ name, busy = false }) {
    return `<button class="primary-button poke-back-button" type="button" data-poke-act="back" aria-label="${escapeAttribute(COPY.pokeBackLabel(name))}"${busy ? ' aria-disabled="true" aria-busy="true"' : ""}>${busy ? SPINNER : `${HAND}<span>${escapeHTML(COPY.pokeBack)}</span>`}</button>`;
}

/** Under the profile's buttons: the error banner, then the Poke back row. */
export function profileSlotMarkup({ error = null, row = null, name, busy = false }) {
    return `${error ? banner(error, "data-poke-dismiss") : ""}${row === "back" ? backRowMarkup({ name, busy }) : ""}`;
}

// MARK: - The Pokes screen (PokesScreen)

export function screenFrameMarkup() {
    return `<header class="detail-screen-header pokes-screen-header">
        <button class="detail-back-button pokes-back" type="button" data-pokes-action="close" aria-label="${escapeAttribute(COPY.back)}" data-focus-on-open>${uiIcon("back")}</button>
        <h1 id="pokesScreenTitle">${escapeHTML(COPY.title)}</h1>
    </header>
    <div class="detail-screen-content pokes-content" data-pokes-list></div>`;
}

function messageMarkup({ title, detail = null, action = null }) {
    return `<div class="pokes-message">
        <span class="pokes-message-emoji" aria-hidden="true">👉</span>
        <strong>${escapeHTML(title)}</strong>
        ${detail ? `<p>${escapeHTML(detail)}</p>` : ""}
        ${action ? `<button class="primary-button pokes-retry" type="button" data-pokes-action="retry">${escapeHTML(action)}</button>` : ""}
    </div>`;
}

function face(sender, faceURL) {
    const letters = initials(sender.display_name);
    const url = sender.avatar_url ? faceURL(sender.avatar_url) : null;
    const image = url ? mediaImageMarkup([url], { alt: "", initials: letters }) : "";
    return `<span class="pokes-face" aria-hidden="true">${image || `<span>${escapeHTML(letters)}</span>`}</span>`;
}

/** One poke: who (opens their profile), then Poke back, which becomes "Poked back". */
function rowMarkup(item, { busy, answered, faceURL }) {
    const sender = item.sender;
    const trailing = answered
        ? `<span class="pokes-answered" data-poke-answered>${escapeHTML(COPY.pokedBack)}</span>`
        : `<button class="pokes-capsule" type="button" data-poke-back="${escapeAttribute(item.poke_id)}" aria-label="${escapeAttribute(COPY.pokeBackLabel(sender.display_name))}"${busy ? ' disabled aria-busy="true"' : ""}><span>${escapeHTML(COPY.pokeBack)}</span></button>`;
    return `<li class="pokes-row" data-poke-row="${escapeAttribute(item.poke_id)}">
        <button class="pokes-who" type="button" data-poke-person="${escapeAttribute(sender.user_id)}" aria-description="${escapeAttribute(COPY.opensProfile)}">
            ${face(sender, faceURL)}
            <span class="pokes-text">${escapeHTML(COPY.pokedYou(sender.first_name))}</span>
        </button>
        ${trailing}
    </li>`;
}

/**
 * The list: `phase` "loading" (a spinner), "failed" (Couldn’t load, Try
 * again), "empty" or "list".
 */
export function listMarkup({ phase, items = [], busy = new Set(), answered = new Set(), error = null, faceURL = () => null }) {
    if (phase === "loading") return `<div class="pokes-loading" role="status" aria-busy="true">${SPINNER}</div>`;
    if (phase === "failed") return messageMarkup({ title: COPY.loadFailed, action: COPY.retry });
    if (phase === "empty") return messageMarkup({ title: COPY.emptyTitle, detail: COPY.emptyMessage });
    return `${error ? `<div class="pokes-banner">${banner(error, 'data-pokes-action="dismiss"')}</div>` : ""}
        <ul class="pokes-rows" role="list">${items.map((item) => rowMarkup(item, {
        busy: busy.has(item.poke_id), answered: answered.has(item.poke_id), faceURL,
    })).join("")}</ul>`;
}
