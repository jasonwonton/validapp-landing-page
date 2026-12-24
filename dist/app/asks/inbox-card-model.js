// The Ask Me card in the Inbox (All and the Ask Me filter): the pure rules,
// node-tested in scripts/tests/asks-inbox-card.test.mjs. iOS:
// Views/Ask/AskLinkInboxRow.swift (AskLinkInboxSlot, AskMeInboxCard),
// Views/Ask/AskInboxStoryActions.swift, ViewModels/Ask/AskLinkModel.swift,
// Services/Engagement/AnonymousAskShareService.swift (AskPromptTheme.pillLabel).

import { THEMES, askMeCardShown, isRestricted, rolloutPercentile } from "./prompt-model.js";

/** iOS strings, word for word. */
export const COPY = Object.freeze({
    // AskLinkInboxRow.swift
    title: "Ask Me",
    subtitle: (active) => active
        ? "On · people with your link can ask you anything, anonymously"
        : "Off · turn it on to get anonymous questions from your link",
    toggle: "Ask Me",
    copyLink: "Copy link",
    copied: "Copied",
    share: "Share",
    settings: "Ask Me settings",
    switchLabel: "Switch",
    updateFailedTitle: "Couldn't update Ask Me",
    // AskLinkSheet
    settingsTitle: "Ask Me",
    done: "Done",
});

/** AskPromptTheme.pillLabel, in THEMES order. */
export const PILL_LABELS = Object.freeze([
    "Ask me anything", "First impression?", "3 words about me", "Who do u ship me with?", "Never told me…",
]);

export { THEMES };

/** AskInboxStoryExposure.experiment. */
export const STORY_NAMESPACE = "ask-inbox-story";

/** AskLinkInboxSlot.isShown: Ask Me and For You on, a profile, the Ask Me filter or All. */
export function cardShown({ config, hasProfile, filter, personal, searching }) {
    return Boolean(personal && !searching && hasProfile && askMeCardShown(config) && (filter === "ask_me" || filter === "all"));
}

/** AppConfigValues.askInboxStoryPercent: 100 unless set (null too). */
export function storyPercent(config) {
    if (config?.ask_inbox_story_percent == null || config.ask_inbox_story_percent === "") return 100;
    const value = Number(config.ask_inbox_story_percent);
    return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 100;
}

/** AskMeInboxCard.showsStories: the account's bucket is under the share. */
export async function showsStories(userId, config) {
    return (await rolloutPercentile(userId, STORY_NAMESPACE)) < storyPercent(config);
}

/** AskLinkModel.canStartStoryShare. */
export function canStartStoryShare({ link, access, pending, busy }) {
    return link?.is_active === true && Boolean(access) && !isRestricted(access) && pending == null && !busy;
}

/** AskLinkModel.displayedActive: the switch's position while a change is on its way. */
export function displayedActive({ link, pending }) {
    return pending ?? link?.is_active ?? false;
}

/** The switch is off while a change or a share is on its way, or access is restricted. */
export function toggleDisabled({ access, pending, busy }) {
    return pending != null || Boolean(busy) || isRestricted(access);
}
