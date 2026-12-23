// Play can show Polls are off without a connection. Keep that screen and
// the lock and icon helpers independent of the online Privacy sheets.
export const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

export const svg = (body) => `<svg class="privacy-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

export const PRIVACY_ICONS = {
    handOff: svg('<path d="M3 3l18 18"/><path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V9"/><path d="M14 10V4.5a1.5 1.5 0 0 1 3 0V13"/><path d="M17 8.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-1 3.6"/><path d="M16.2 19.6A7 7 0 0 1 10 20h-.5a6 6 0 0 1-5-2.7L3 15a1.5 1.5 0 0 1 2.4-1.8L8 16v-4"/>'),
    lock: svg('<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'),
    parent: svg('<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M14.5 15.2A4.5 4.5 0 0 1 21 19"/>'),
};

/** The locked row under a setting a linked parent holds (iOS SettingsLockedByParentRow). */
export function lockedRowMarkup(text, id = "", byAge = false) {
    return `<p class="privacy-locked-row"${id ? ` data-locked="${escapeHTML(id)}"` : ""}>${byAge ? PRIVACY_ICONS.lock : PRIVACY_ICONS.parent}<span>${escapeHTML(text)}</span></p>`;
}

/** Play's Polls are off (PlayPollsOffView). */
export function pollsOffMarkup({ copy, lockedText, locked, saving, error }) {
    return `<section class="polls-off" aria-labelledby="pollsOffTitle">
        <span class="polls-off-icon">${PRIVACY_ICONS.handOff}</span>
        <h2 id="pollsOffTitle">${escapeHTML(copy.playTitle)}</h2>
        <p class="polls-off-message">${escapeHTML(copy.playMessage)}</p>
        ${locked
            ? lockedRowMarkup(lockedText, "polls")
            : `<button class="primary-button polls-off-action" type="button" data-turn-polls-on${saving ? ' disabled aria-busy="true"' : ""}>${escapeHTML(copy.playAction)}</button>`}
        ${error ? `<p class="privacy-error" role="alert">${escapeHTML(error)}</p>` : ""}
    </section>`;
}
