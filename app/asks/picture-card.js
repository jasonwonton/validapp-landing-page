// Ask Me's card with the Story picture on its left, one card in two places:
// the profile and the Inbox (its Ask Me filter, and All while All is empty).
// iOS: Views/Ask/AskMePictureCard.swift. Markup only, plus the profile's
// mount; the Inbox's state and taps are in inbox-card.js, the picture itself
// (small and full screen) in story-picture.js.

import { uiIcon } from "../ui-icons.js";
import { COPY, THEMES } from "./inbox-card-model.js";
import { COPY as PROMPT_COPY, nextTheme } from "./prompt-model.js";

/** SF Symbol dice.fill, drawn for the web: one die behind another. */
export const diceMarkup = (name) => `<svg class="${name}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4.8 1h9.6c1.6 0 2.9 1 3.4 2.4v1.3H9a4 4 0 0 0-3.9 4v8.9C2.9 17.5 1 16 1 13.9V4.8A3.8 3.8 0 0 1 4.8 1Z" fill="currentColor"/><rect x="6.5" y="6.2" width="16.5" height="16.8" rx="3.6" fill="currentColor"/><g fill="var(--white)"><circle cx="11" cy="10.8" r="1.5"/><circle cx="18.5" cy="10.8" r="1.5"/><circle cx="14.75" cy="14.6" r="1.5"/><circle cx="11" cy="18.4" r="1.5"/><circle cx="18.5" cy="18.4" r="1.5"/></g></svg>`;
/** SF Symbol link: two joined loops on the diagonal. */
const LINK = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path transform="rotate(-45 12 12)" d="M8.5 12h7M10 16.5H6.5a4.5 4.5 0 0 1 0-9H10M14 7.5h3.5a4.5 4.5 0 0 1 0 9H14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SPINNER = '<span class="ask-card-spinner" aria-hidden="true"></span>';

/** AskSwitchPromptButton and the two AskStoryButtons: beside the picture, and under it full screen. */
export function pictureActionsMarkup({ title, canShare, busy, shareIconMarkup }) {
    const story = (platform) => {
        const working = busy === platform;
        const icon = working ? SPINNER : `<span class="ask-card-platform ${platform}" aria-hidden="true">${shareIconMarkup(platform)}</span>`;
        return `<button type="button" data-share-link="${platform}" aria-label="${PROMPT_COPY.storyTitle(platform)}" ${canShare ? "" : "disabled"} ${working ? 'aria-busy="true"' : ""}>${icon}${COPY.story}</button>`;
    };
    return `<button type="button" data-profile-prompt>${diceMarkup("ask-card-dice")}${title}</button>${story("instagram")}${story("snapchat")}`;
}

/**
 * @param {object} card
 * @param {string} card.text the prompt on the picture
 * @param {boolean} card.active the switch's position
 * @param {boolean} [card.hasLink] without one: no dot and no switch (a spinner while `loading`)
 * @param {string} [card.footer] the Ask Me filter's last line, under a divider; the picture is then the smaller one
 */
export function pictureCardMarkup({
    text, active, hasLink = true, loading = false, copied = false, canCopy, canOpenSettings, canToggle, canShare, busy,
    shareIconMarkup, inbox = false, footer = "",
}) {
    const dot = hasLink ? `<i class="ask-card-dot ${active ? "on" : ""}"></i>` : "";
    const toggle = hasLink
        ? `<button type="button" role="switch" aria-label="${COPY.toggle}" aria-checked="${active}" data-toggle-link ${canToggle ? "" : "disabled"}><span class="settings-switch" aria-hidden="true"><span></span></span></button>`
        : loading ? SPINNER : "";
    return `<article class="profile-ask" ${inbox ? "data-ask-card" : ""}>
        <header>
            <span class="ask-card-badge" aria-hidden="true">?${dot}</span>
            <h3>${COPY.title}</h3>
            <button type="button" data-copy-link aria-label="${copied ? COPY.copied : COPY.copyLink}" ${canCopy ? "" : "disabled"}>${copied ? uiIcon("check") : LINK}</button>
            <button type="button" data-profile-ask-settings aria-label="${COPY.settings}" ${canOpenSettings ? "" : "disabled"}>${uiIcon("gear")}</button>
            ${toggle}
        </header>
        <p>${COPY.subtitle(active)}</p>
        <div class="profile-ask-story ${footer ? "compact" : ""}">
            <button type="button" data-ask-preview aria-label="${text}" aria-description="${COPY.pictureHint}"></button>
            <div class="profile-ask-actions">${pictureActionsMarkup({ title: COPY.switchPrompt, canShare, busy, shareIconMarkup })}</div>
        </div>
        ${footer ? `<hr class="ask-card-divider"><div class="ask-card-last">${footer}</div>` : ""}
    </article>`;
}

/** The profile's card. app.js handles its link, settings, switch and Story taps (#askLinkCard). */
export function mountProfileAsk(host, { active, theme, onTheme, shareIconMarkup, busy, picture }) {
    picture.replace(host, pictureCardMarkup({
        text: THEMES[theme].headline, active, shareIconMarkup,
        canCopy: active && !busy, canOpenSettings: !busy, canToggle: !busy, canShare: !busy,
    }));
    const slot = host.querySelector("[data-ask-preview]");
    const show = () => {
        slot.setAttribute("aria-label", THEMES[theme].headline);
        picture.show(host, { text: THEMES[theme].headline, canShare: !busy, onSwitch, onStory });
    };
    const onSwitch = () => {
        theme = nextTheme(theme);
        onTheme(theme);
        show();
    };
    // The same tap as the card's own button, with its confirmation.
    const onStory = (platform) => host.querySelector(`[data-share-link="${platform}"]`)?.click();
    host.querySelector("[data-profile-prompt]").addEventListener("click", onSwitch);
    slot.addEventListener("click", () => picture.open(host));
    show();
}
