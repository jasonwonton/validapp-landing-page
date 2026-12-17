// The one-time full-screen Ask Me prompt: the pure rules (no DOM, no
// network), node-tested in scripts/tests/asks-prompt.test.mjs. iOS:
// Services/Engagement/AskMePromptStore.swift, Views/Ask/AskMePromptScreen.swift,
// Utilities/AccountRolloutBucket.swift, Services/Engagement/AnonymousAskShareService.swift
// (AskPromptTheme) and ViewModels/Ask/AskLinkModel.swift (AskSharePlatform).

/** iOS strings, word for word. */
export const COPY = Object.freeze({
    // AskMePromptScreen.swift:23-26
    title: "What would people ask you?",
    detail: "Post your link to your Story. Friends send you anonymous messages.",
    close: "Close",
    // AskMePromptScreen.swift:131 ("Switch"), :140 ("\(prompt). Switch prompt")
    switchLabel: "Switch",
    switchPrompt: (prompt) => `${prompt}. Switch prompt`,
    // AskMePromptScreen.swift:61 (.messageAlert title)
    updateFailedTitle: "Couldn't update Ask Me",
    // AskLinkModel.swift:19 (AskSharePlatform.storyTitle)
    storyTitle: (platform) => `${platform === "instagram" ? "Instagram" : "Snapchat"} Story`,
});

/** AskPromptTheme, in iOS order: `next()` wraps from the last to the first. */
export const THEMES = Object.freeze([
    { id: "classic", headline: "send me anonymous messages" },
    { id: "firstImpression", headline: "be honest, first impression of me?" },
    { id: "threeWords", headline: "3 words to describe me" },
    { id: "ship", headline: "who do u ship me with?" },
    { id: "secret", headline: "say something u never told me" },
]);

export function nextTheme(index) {
    return (Number(index) + 1) % THEMES.length;
}

/** AskMePromptStoryPreview: 28 pt for a prompt over 26 characters, else 34. */
export function headlineSize(prompt) {
    return String(prompt).length > 26 ? 28 : 34;
}

/** AskMePromptStore.namespace / .key. */
export const NAMESPACE = "ask-me-prompt";
export const STORAGE_KEY = "askMe.prompt.shown";

/**
 * AccountRolloutBucket.percentile: SHA-256 of "<namespace>:<lowercased id>",
 * its first four bytes big-endian, mod 100.
 */
export async function rolloutPercentile(userId, namespace = NAMESPACE) {
    const input = new TextEncoder().encode(`${namespace}:${String(userId).toLowerCase()}`);
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", input));
    const prefix = ((digest[0] << 24) >>> 0) + (digest[1] << 16) + (digest[2] << 8) + digest[3];
    return prefix % 100;
}

/** Ids this browser has shown the prompt to (one list for every account, as on iOS). */
export function shownIds(storage) {
    try {
        const value = JSON.parse(storage?.getItem(STORAGE_KEY) || "[]");
        return Array.isArray(value) ? value.map(String) : [];
    } catch (_) {
        return [];
    }
}

export function isShown(storage, userId) {
    return shownIds(storage).includes(String(userId).toLowerCase());
}

export function markShown(storage, userId) {
    const id = String(userId).toLowerCase();
    const ids = shownIds(storage);
    if (ids.includes(id)) return;
    try { storage?.setItem(STORAGE_KEY, JSON.stringify([...ids, id])); } catch (_) { /* Private mode: shown for this page only. */ }
}

/** AskMeStandaloneCard.isShown: where the Ask Me card shows, Ask Me and For You both on. */
export function askMeCardShown(config) {
    return config?.enable_ngl_link !== false && config?.for_you_enabled !== false;
}

/** ServerConfig.askMePromptPercent: 100 unless the server says otherwise. */
export function promptPercent(config) {
    // AppConfigValues.askMePromptPercent: `config?.askMePromptPercent ?? 100` (null too).
    if (config?.ask_me_prompt_percent == null || config.ask_me_prompt_percent === "") return 100;
    const value = Number(config.ask_me_prompt_percent);
    return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 100;
}

function startOfDay(value) {
    const date = new Date(value);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * The cheap half of AskMePromptStore.isDue (no hashing): the card shows, the
 * account signed up before today (this device's calendar), and this browser
 * hasn't shown it the prompt. False for an unknown sign-up date.
 */
export function mayBeDue({ userId, createdAt, now = Date.now(), config, storage }) {
    if (!userId || !askMeCardShown(config) || promptPercent(config) <= 0 || isShown(storage, userId)) return false;
    const created = Date.parse(createdAt || "");
    if (!Number.isFinite(created)) return false;
    return startOfDay(created) < startOfDay(now);
}

/** AskMePromptStore.isDue: `mayBeDue` and the account is in the server's share. */
export async function isDue(options) {
    if (!mayBeDue(options)) return false;
    return (await rolloutPercentile(options.userId)) < promptPercent(options.config);
}

/** AskLinkModel.canShareTurningOn: the link and access are loaded, access isn't restricted, nothing is in flight. */
export function canShareTurningOn({ link, access, busy }) {
    return Boolean(link) && Boolean(access) && !isRestricted(access) && !busy;
}

/** AnonymousAskAccessDTO.isRestricted: anything but "allowed". */
export function isRestricted(access) {
    return Boolean(access) && access.status !== "allowed";
}
