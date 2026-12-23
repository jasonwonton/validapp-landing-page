// Play's "Polls are off" (iOS PlayPollsOffView): shown instead of cards
// while the account's Appear in polls is off. "Turn polls on" saves at once
// (no confirmation); a parent's lock replaces the button with who set it.

import {
    LOCKED_BY_PARENT, POLL_PARTICIPATION_COPY, loadPollParticipation, recordPollParticipation, savePollParticipation,
} from "./privacy-model.js";
import { ensureSafetyStylesheet } from "./stylesheet.js";
import { pollsOffMarkup } from "./privacy-shared.js";

/**
 * Draws the state into `container` and wires it.
 * @param {HTMLElement} container
 * @param {{ api: object, userId: string, onTurnedOn: () => void }} options
 */
export async function mountPollsOff(container, { api, userId, onTurnedOn }) {
    await ensureSafetyStylesheet();
    let state = { locked: false, saving: false, error: "" };
    const draw = () => {
        if (!container.isConnected) return;
        container.innerHTML = pollsOffMarkup({ copy: POLL_PARTICIPATION_COPY, lockedText: LOCKED_BY_PARENT, ...state });
        container.querySelector("[data-turn-polls-on]")?.addEventListener("click", turnOn);
    };
    async function turnOn() {
        if (state.saving || state.locked) return;
        state = { ...state, saving: true, error: "" };
        draw();
        const { settings, error } = await savePollParticipation(api, userId, true);
        if (settings?.in_polls !== false && !error) return void onTurnedOn();
        state = { locked: settings?.locked_by_parent === true, saving: false, error };
        draw();
    }
    draw();
    const settings = await loadPollParticipation(api, userId);
    // Back on (from another device), or a server without the setting: Play loads again.
    if (settings && (settings.in_polls !== false || !settings.available)) {
        recordPollParticipation(userId, true);
        return void onTurnedOn();
    }
    state = { ...state, locked: settings?.locked_by_parent === true };
    draw();
}
