// Ask Me's card (the profile's and the Inbox's): the words and the pure rules,
// node-tested in scripts/tests/asks-inbox-card.test.mjs. iOS:
// Views/Ask/AskMePictureCard.swift, Views/Ask/AskLinkInboxRow.swift
// (AskLinkInboxSlot), ViewModels/Ask/AskLinkModel.swift.

import { THEMES, askMeCardShown, canShareTurningOn, isRestricted } from "./prompt-model.js";

/** iOS strings, word for word. */
export const COPY = Object.freeze({
    // AskMePictureCard.swift
    title: "Ask Me",
    subtitle: (active) => active
        ? "On · people with your link can ask you anything, anonymously"
        : "Off · turn it on to get anonymous questions from your link",
    toggle: "Ask Me",
    copyLink: "Copy link",
    copied: "Copied",
    settings: "Ask Me settings",
    switchPrompt: "Switch prompt",
    story: "Story",
    pictureHint: "Shows the Story picture full screen",
    updateFailedTitle: "Couldn't update Ask Me",
    // AskStoryPicturePreview.swift
    switchLabel: "Switch",
});

export { THEMES };

/**
 * AskLinkInboxSlot.isShown: Ask Me and For You on, a profile, and the Ask Me
 * filter. All is what people sent you, so the card is there only while All
 * has loaded and is `empty`.
 */
export function cardShown({ config, hasProfile, filter, personal, searching, empty = false }) {
    return Boolean(personal && !searching && hasProfile && askMeCardShown(config) && (filter === "ask_me" || (filter === "all" && empty)));
}

/**
 * AskStoryButton: AskLinkModel.canStartStoryShare while Ask Me is on,
 * canShareTurningOn while it's off (the tap turns it on first).
 */
export function canShareStory(state) {
    return state.pending == null && canShareTurningOn(state);
}

/** AskLinkModel.displayedActive: the switch's position while a change is on its way. */
export function displayedActive({ link, pending }) {
    return pending ?? link?.is_active ?? false;
}

/** The switch is off while a change or a share is on its way, or access is restricted. */
export function toggleDisabled({ access, pending, busy }) {
    return pending != null || Boolean(busy) || isRestricted(access);
}
