// "The votes are in": the markup (styles in ./styles.css). Pure functions of
// the state index.js hands over; every word comes from that state (the iOS
// copy). The controller listens for clicks on [data-votes-action]:
// close, back, next, done, retry, share-card / share-reveal (with
// data-method="share" | "save"), open, chat. The entry is one button,
// [data-votes-are-in-entry]. No inline styles (the CSP allows none).

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
}

/** The Profile entry under the profile header (VotesAreInSettingsEntry). */
export function entryMarkup({ title, subtitle, expiry, share, imageURL }) {
    return `<button class="votes-entry" type="button" data-votes-are-in-entry aria-label="${escapeHTML(`${title}. ${subtitle}. ${expiry}`)}">
        <span class="votes-entry-thumb" aria-hidden="true">${imageURL ? `<img src="${escapeHTML(imageURL)}" alt="" decoding="async" width="1080" height="1920">` : ""}</span>
        <span class="votes-entry-copy">
            <strong>${escapeHTML(title)}</strong>
            <span class="votes-entry-subtitle">${escapeHTML(subtitle)}</span>
            <small><svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6.5"/><path d="M8 3.5V8H5"/></svg>${escapeHTML(expiry)}</small>
            <span class="votes-entry-share">${escapeHTML(share)}</span>
        </span>
    </button>`;
}

/**
 * The share tray (VotesAreInShareButtons): a "share" tab and one button per
 * method ("share", "save"), each [data-votes-action=<action>][data-method].
 * Shared with the Memento share card, so both draw the same tray.
 * @param {object} options
 * @param {string} options.label the group's label and the tab ("share")
 * @param {string} options.shareLabel @param {string} options.saveLabel the buttons' words
 * @param {string[]} options.methods shareMethods(): ["share", "save"] or ["save"]
 * @param {boolean} options.sharing every button off while one share runs
 * @param {string|null} options.busyMethod the one that runs (aria-busy)
 * @param {string} options.action the buttons' data-votes-action
 * @param {string} [options.extraAttributes] more attributes on each button (already escaped)
 */
export function shareTrayMarkup({ label, shareLabel, saveLabel, methods, sharing, busyMethod, action, extraAttributes = "" }) {
    return `<div class="votes-share-tray" role="group" aria-label="${escapeHTML(label)}">
        <span class="votes-share-tab" aria-hidden="true">${escapeHTML(label)}</span>
        ${methods.map((method) => `<button class="votes-share-option" type="button" data-votes-action="${escapeHTML(action)}" data-method="${escapeHTML(method)}" ${sharing ? "disabled" : ""} ${busyMethod === method ? 'aria-busy="true"' : ""}${extraAttributes ? ` ${extraAttributes}` : ""}>
            <span class="votes-share-icon" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="${method === "save" ? "M12 3v13m-5-5 5 5 5-5M4 21h16" : "M12 15V2m-4 4 4-4 4 4M7.5 9H5v12h14V9h-2.5"}"/>
                </svg>
            </span>
            <span>${escapeHTML(method === "save" ? saveLabel : shareLabel)}</span>
        </button>`).join("")}
    </div>`;
}

function shareTray(state, reveal) {
    return shareTrayMarkup({
        label: state.copy.share,
        shareLabel: state.copy.share,
        saveLabel: state.copy.save,
        methods: state.shareMethods,
        sharing: Boolean(state.sharing),
        busyMethod: state.sharing && state.sharingReveal === reveal ? state.sharing : null,
        action: reveal ? "share-reveal" : "share-card",
    });
}

function noteLine(state, place) {
    return `<p class="votes-note" role="status">${state.notePlace === place && state.note ? escapeHTML(state.note) : ""}</p>`;
}

function cardPage(state) {
    const { copy } = state;
    const next = state.hasRevealPage
        ? `<button class="votes-step ${state.sharedCard ? "primary" : ""}" type="button" data-votes-action="next">${escapeHTML(copy.seeWhoPickedYou)}</button>`
        : `<button class="votes-step ${state.sharedCard ? "primary" : ""}" type="button" data-votes-action="done">${escapeHTML(copy.done)}</button>`;
    return `<div class="votes-page votes-page-card">
        <div class="votes-card-group">
            <figure class="votes-card-hero" aria-label="${escapeHTML(copy.cardTitle)}">
                ${state.cardImageURL ? `<img src="${escapeHTML(state.cardImageURL)}" alt="" decoding="async" width="1080" height="1920">` : ""}
            </figure>
            ${shareTray(state, false)}
            ${noteLine(state, "shares")}
            ${next}
        </div>
    </div>`;
}

const heartPath = "M24 40C19 37 4 27 4 16C4 5 17 2 23 12C30 1 44 5 44 16C44 26 31 36 24 40Z";

function sealedEnvelope(question) {
    return `<div class="votes-envelope sealed">
        <svg aria-hidden="true" class="votes-flap" viewBox="0 0 332 109" preserveAspectRatio="none">
            <path d="M-5-5H337V3L176 83Q166 89 156 83L-5 3Z" fill="#ffb15e" stroke="#000" stroke-width="3"/>
        </svg>
        <span class="votes-seal" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 48 48">
            <path d="${heartPath}" fill="#ffb6d5" stroke="#000" stroke-width="4.5" stroke-linejoin="round"/>
        </svg></span>
        <strong>${escapeHTML(question)}</strong>
    </div>`;
}

function openedEnvelope(envelope) {
    const photo = envelope.photoURL
        ? `<img src="${escapeHTML(envelope.photoURL)}" alt="" decoding="async" width="98" height="98">`
        : `<svg viewBox="0 0 100 100" aria-hidden="true">
            <g fill="#ffb6d5"><ellipse cx="27" cy="57" rx="8" ry="4"/><ellipse cx="73" cy="57" rx="8" ry="4"/></g>
            <ellipse cx="35" cy="45" rx="3.4" ry="5"/><ellipse cx="65" cy="45" rx="3.4" ry="5"/>
            <path d="M37 55Q50 72 64 55" fill="none" stroke="#000" stroke-width="3.5" stroke-linecap="round"/>
        </svg>`;
    const name = envelope.voterName;
    return `<div class="votes-envelope opened">
        <svg class="votes-envelope-layer" viewBox="0 0 338 288" preserveAspectRatio="none" aria-hidden="true">
            <path d="M4 155L157 6Q169-4 181 6L333 155V270Q333 282 319 282H18Q4 282 4 270Z"
                fill="#ffb15e" stroke="#000" stroke-width="3" stroke-linejoin="round"/>
        </svg>
        <div class="votes-letter">
            <span class="votes-voter-photo" aria-hidden="true">${photo}</span>
            <strong class="votes-voter-name${name.length > 18 ? " votes-name-long" : name.length > 13 ? " votes-name-medium" : ""}">${escapeHTML(name)}</strong>
            <span class="votes-picked-line">${escapeHTML(envelope.pickedLine)}</span>
        </div>
        <svg class="votes-envelope-layer" viewBox="0 0 338 288" preserveAspectRatio="none" aria-hidden="true">
            <path d="M7 182L162 243Q170 246 178 243L336 182V272Q336 287 321 287H22Q7 287 7 272Z"/>
            <path d="M2 177L160 239Q168 242 176 239L332 177V265Q332 281 316 281H18Q2 281 2 265Z"
                fill="#ffbf7e" stroke="#000" stroke-width="3" stroke-linejoin="round"/>
            <path d="M15 272L126 226M319 272L209 226" stroke="#d68b45" stroke-width="2"/>
            <svg x="156" y="238" width="26" height="26" viewBox="0 0 48 48">
                <path d="${heartPath}" fill="#ffb6d5" stroke="#000" stroke-width="3.7" stroke-linejoin="round"/>
            </svg>
        </svg>
    </div>`;
}

function revealPage(state) {
    const { copy, envelope } = state;
    if (envelope.kind === "sealed") {
        return `<div class="votes-page votes-page-reveal">
            ${sealedEnvelope(copy.whoPicked)}
            <button class="votes-open" type="button" data-votes-action="open" ${state.isRevealing ? 'disabled aria-busy="true"' : ""}>${escapeHTML(copy.openEnvelope)}</button>
            ${noteLine(state, "envelope")}
        </div>`;
    }
    return `<div class="votes-page votes-page-reveal">
        ${openedEnvelope(envelope)}
        ${shareTray(state, true)}
        ${noteLine(state, "envelope")}
        ${state.chatAvailable ? `<button class="votes-step votes-chat" type="button" data-votes-action="chat" ${state.isOpeningChat ? 'disabled aria-busy="true"' : ""}>${escapeHTML(envelope.chatLabel)}</button>` : ""}
        <button class="votes-done" type="button" data-votes-action="done">${escapeHTML(copy.done)}</button>
    </div>`;
}

/** The recap screen: × (or ‹ on the reveal), then the page. */
export function screenMarkup(state) {
    const { copy } = state;
    const header = state.phase === "loaded" && state.page === "reveal"
        ? `<button class="votes-round-button" type="button" data-votes-action="back" aria-label="${escapeHTML(copy.back)}">‹</button>`
        : `<button class="votes-round-button" type="button" data-votes-action="close" aria-label="${escapeHTML(copy.close)}">×</button>`;
    let body;
    if (state.phase === "loading") body = `<div class="votes-status" aria-busy="true"></div>`;
    else if (state.phase === "failed" || state.phase === "unavailable") {
        body = `<div class="votes-status"><p>${escapeHTML(state.phase === "failed" ? copy.loadFailed : copy.notAvailable)}</p>
            ${state.phase === "failed" ? `<button class="votes-open" type="button" data-votes-action="retry">${escapeHTML(copy.retry)}</button>` : ""}</div>`;
    } else body = state.page === "reveal" ? revealPage(state) : cardPage(state);
    return `<div class="votes-screen-inner"><header class="votes-header">${header}</header>${body}</div>`;
}
