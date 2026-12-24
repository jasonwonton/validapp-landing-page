// Play can show Polls are off without a connection. Keep that screen and
// the lock and icon helpers independent of the online Privacy sheets.
import { uiIcon } from "../ui-icons-more.js";
export const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

export const PRIVACY_ICONS = {
    handOff: uiIcon("hand-slash-filled", "privacy-glyph"),
    lock: uiIcon("lock-filled", "privacy-glyph"),
    parent: uiIcon("person-2", "privacy-glyph"),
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
