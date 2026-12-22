// The Ask Me card at the top of the Inbox, on All and on the Ask Me filter,
// at parity with iOS (Views/Ask/AskLinkInboxRow.swift AskMeInboxCard,
// Views/Ask/AskInboxStoryActions.swift): the badge, on/off with its switch,
// while on the prompt switch, the two Story buttons, Copy link and the
// settings gear (or, outside the Story share, Copy link / Share / gear), then
// the last line: Received | Sent and Ask a classmate on the Ask Me filter,
// Ask a classmate alone on All. Requests: GET/PATCH ask-link,
// GET ask-sender-access (the Story share is app.js's, as for the prompt).

import { alertSheet } from "../ui-dialogs.js";
import { uiIcon } from "../ui-icons.js";
import { userMessage } from "../user-message.js";
import {
    COPY, PILL_LABELS, THEMES, canStartStoryShare, displayedActive, showsStories, toggleDisabled,
} from "./inbox-card-model.js";
import { nextTheme } from "./prompt-model.js";

const DICE = '<svg class="ask-card-dice" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="3" width="18" height="18" rx="5" fill="currentColor"/><g fill="var(--white)"><circle cx="8.2" cy="8.2" r="1.7"/><circle cx="15.8" cy="8.2" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="8.2" cy="15.8" r="1.7"/><circle cx="15.8" cy="15.8" r="1.7"/></g></svg>';
/** SF Symbol link (the web's appSymbolMarkup("link") path). */
const LINK = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9.5 14.5 14.5 9M8 17H6.5a4.5 4.5 0 0 1 0-9H10M16 7h1.5a4.5 4.5 0 0 1 0 9H14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const GEAR = uiIcon("gear");

/**
 * @param {object} options
 * @param {(path: string, options?: object) => Promise<any>} options.request asks' feature request
 * @param {() => string|null} options.getUserId
 * @param {() => object|null} options.getConfig
 * @param {(value: unknown) => string} options.escapeHTML
 * @param {(platform: string) => string} options.shareIconMarkup
 * @param {(platform: "instagram"|"snapchat"|"tiktok", share: { prompt: string, link: object }) => Promise<void>} options.shareStory
 * @param {(text: string) => Promise<boolean>} options.copyText
 * @param {(link: object) => void} options.onLinkChange app.js keeps state.askLink
 * @param {() => void} options.openSettings the Ask Me card in its own sheet (AskLinkSheet)
 * @param {() => void} options.redraw asks' chrome redraw
 */
export function createAskCard({
    request, getUserId, getConfig, escapeHTML, shareIconMarkup, shareStory, copyText, onLinkChange, openSettings, redraw,
}) {
    const user = (userId) => `/users/${encodeURIComponent(userId)}`;
    /** One account's card: the link, access and in-flight state. */
    let card = null;

    function current(userId) {
        if (!userId) return null;
        if (card?.userId === userId) return card;
        card = { userId, link: null, access: null, loading: false, loaded: false, pending: null, busy: null, theme: 0, copied: false, stories: null };
        void load(card);
        return card;
    }

    /** AskLinkModel.load(showsErrors: false). */
    async function load(state) {
        state.loading = true;
        const [link, access, stories] = await Promise.all([
            request(`${user(state.userId)}/ask-link`).catch(() => null),
            request(`${user(state.userId)}/ask-sender-access`).catch(() => null),
            showsStories(state.userId, getConfig()).catch(() => true),
        ]);
        if (card !== state) return;
        Object.assign(state, { link, access, stories, loading: false, loaded: true });
        if (link) onLinkChange(link);
        redraw();
    }

    /** The settings sheet changed the link: draw what it left. */
    function syncLink(link) {
        if (!card || !link) return;
        card.link = link;
        redraw();
    }

    function badge(active) {
        const dot = card.link ? `<i class="ask-card-dot ${active ? "on" : ""}"></i>` : "";
        return `<span class="ask-card-badge" aria-hidden="true"><span>?</span>${dot}</span>`;
    }

    function storyRow(platform) {
        const working = card.busy === platform;
        const icon = working ? '<span class="ask-card-spinner" aria-hidden="true"></span>' : `<span class="ask-card-platform ${platform}" aria-hidden="true">${shareIconMarkup(platform)}</span>`;
        const label = `${platform === "instagram" ? "Instagram" : platform === "tiktok" ? "TikTok" : "Snapchat"} Story`;
        return `<button class="ask-card-story" type="button" data-ask-card-story="${platform}" aria-label="${label}" ${canStartStoryShare(card) ? "" : "disabled"} ${working ? 'aria-busy="true"' : ""}>${icon}<span>${label}</span></button>`;
    }

    function actionsMarkup() {
        const share = canStartStoryShare(card);
        const copy = `<button class="ask-card-copy" type="button" data-ask-card-copy ${share ? "" : "disabled"}>${card.copied ? uiIcon("check") : LINK}<span>${card.copied ? COPY.copied : COPY.copyLink}</span></button>`;
        const gear = `<button class="ask-card-settings" type="button" data-ask-card-settings aria-label="${COPY.settings}" ${card.busy ? "disabled" : ""}>${GEAR}</button>`;
        if (card.stories === false) {
            // legacyActions: Copy link, Share, the gear.
            return `<div class="ask-card-legacy">${copy.replace("ask-card-copy", "ask-card-copy ask-card-pill")}<button class="ask-card-pill filled" type="button" data-ask-card-share>${uiIcon("forward")}<span>${COPY.share}</span></button>${gear.replace("ask-card-settings", "ask-card-settings ask-card-pill")}</div>`;
        }
        return `<button class="ask-card-theme" type="button" data-ask-card-theme ${share ? "" : "disabled"}>${DICE}<span class="ask-card-theme-label">${escapeHTML(PILL_LABELS[card.theme])}</span><small>${COPY.switchLabel}</small></button>
            <div class="ask-card-stories">${storyRow("instagram")}${storyRow("snapchat")}${getConfig()?.enable_share_on_tiktok === true && getConfig()?.enable_web_for_you === true ? storyRow("tiktok") : ""}</div>
            <div class="ask-card-row">${copy}${gear}</div>`;
    }

    /** The card for `filter`, with `lastLine` (Received | Sent and the pill, or the pill) under the divider. */
    function markup({ lastLine }) {
        const state = current(getUserId());
        if (!state) return "";
        const active = displayedActive(state);
        const toggle = state.link
            ? `<button class="ask-card-switch" type="button" role="switch" aria-label="${COPY.toggle}" aria-checked="${active}" data-ask-card-toggle ${toggleDisabled(state) ? "disabled" : ""}><span class="settings-switch" aria-hidden="true"><span></span></span></button>`
            : state.loading ? '<span class="ask-card-spinner" aria-hidden="true"></span>' : "";
        return `<article class="ask-card" data-ask-card>
            <div class="ask-card-top">${badge(active)}<span class="ask-card-copytext"><strong>${COPY.title}</strong><small>${escapeHTML(COPY.subtitle(active))}</small></span>${toggle}</div>
            ${active && state.link && state.stories !== null ? `<div class="ask-card-actions">${actionsMarkup()}</div>` : ""}
            <hr class="ask-card-divider">
            <div class="ask-card-last">${lastLine}</div>
        </article>`;
    }

    // MARK: - Taps

    function onClick(event) {
        const state = card;
        if (!state || state.userId !== getUserId()) return false;
        if (event.target.closest("[data-ask-card-toggle]")) return void requestActive(state, !displayedActive(state)), true;
        if (event.target.closest("[data-ask-card-theme]")) {
            window.ValidPreferences?.haptic?.("light");
            state.theme = nextTheme(state.theme);
            redraw();
            return true;
        }
        const story = event.target.closest("[data-ask-card-story]");
        if (story) return void share(state, story.dataset.askCardStory), true;
        if (event.target.closest("[data-ask-card-copy]")) return void copy(state), true;
        if (event.target.closest("[data-ask-card-share]")) {
            if (state.link?.share_url && navigator.share) void navigator.share({ url: state.link.share_url }).catch(() => null);
            else if (state.link?.share_url) void copy(state);
            return true;
        }
        if (event.target.closest("[data-ask-card-settings]")) return void openSettings(), true;
        return false;
    }

    /** AskLinkModel.requestActive: the switch moves at once, then the request. */
    async function requestActive(state, active) {
        if (toggleDisabled(state)) return;
        state.pending = active;
        redraw();
        let failure = null;
        try {
            const link = await request(`${user(state.userId)}/ask-link`, { method: "PATCH", body: JSON.stringify({ is_active: active }) });
            if (card !== state) return;
            state.link = link;
            onLinkChange(link);
        } catch (error) {
            failure = error;
        }
        if (card !== state) return;
        state.pending = null;
        redraw();
        if (failure) await alertSheet({ title: COPY.updateFailedTitle, message: userMessage(failure) });
    }

    async function share(state, platform) {
        if (!canStartStoryShare(state)) return;
        state.busy = platform;
        redraw();
        let failure = null;
        try {
            window.ValidPreferences?.haptic?.("medium");
            await shareStory(platform, { prompt: THEMES[state.theme].headline, link: state.link });
        } catch (error) {
            if (error?.name !== "AbortError") failure = error;
        }
        if (card !== state) return;
        state.busy = null;
        redraw();
        if (failure) await alertSheet({ title: COPY.updateFailedTitle, message: userMessage(failure) });
    }

    async function copy(state) {
        if (!state.link?.share_url) return;
        if (!await copyText(state.link.share_url) || card !== state) return;
        window.ValidPreferences?.haptic?.("success");
        state.copied = true;
        redraw();
        setTimeout(() => {
            if (card !== state) return;
            state.copied = false;
            redraw();
        }, 2000);
    }

    function reset() {
        card = null;
    }

    return { markup, onClick, syncLink, reset };
}

// ProfileAskMeCard shares the Inbox's prompt order and the actual Story artwork.
// Keep the previous picture visible until the next one is ready.
export function mountProfileAsk(host, { active, theme, onTheme, shareIconMarkup, preview, busy, tikTok }) {
    const story = (platform, label) => `<button type="button" data-share-link="${platform}" aria-label="${label} Story" ${busy ? "disabled" : ""}>
        <span class="ask-card-platform ${platform}" aria-hidden="true">${shareIconMarkup(platform)}</span>${platform === "tiktok" ? "TikTok Story" : "Story"}</button>`;
    host.innerHTML = `<article class="profile-ask">
        <header>
            <span class="ask-card-badge" aria-hidden="true">?<i class="ask-card-dot ${active ? "on" : ""}"></i></span>
            <h3>${COPY.title}</h3>
            <button type="button" data-copy-link aria-label="${COPY.copyLink}" ${active && !busy ? "" : "disabled"}>${LINK}</button>
            <button type="button" data-profile-ask-settings aria-label="${COPY.settings}" ${busy ? "disabled" : ""}>${GEAR}</button>
            <button type="button" role="switch" aria-label="${COPY.toggle}" aria-checked="${active}" data-toggle-link ${busy ? "disabled" : ""}><span class="settings-switch" aria-hidden="true"><span></span></span></button>
        </header>
        <p>${COPY.subtitle(active)}</p>
        <div class="profile-ask-story">
            <div data-ask-preview role="img" aria-live="polite"></div>
            <div class="profile-ask-actions">
                <span class="profile-ask-headline" aria-hidden="true"></span>
                <button type="button" data-profile-prompt>${DICE}Switch prompt</button>
                ${story("instagram", "Instagram")}${story("snapchat", "Snapchat")}${tikTok ? story("tiktok", "TikTok") : ""}
            </div>
        </div>
    </article>`;
    const picture = host.querySelector("[data-ask-preview]");
    const draw = async () => {
        const text = THEMES[theme].headline;
        picture.setAttribute("aria-label", text);
        host.querySelector(".profile-ask-headline").textContent = text;
        if (!picture.firstChild) picture.textContent = text;
        try {
            const canvas = await preview(text);
            if (picture.isConnected && picture.getAttribute("aria-label") === text) picture.replaceChildren(canvas);
        } catch {
            if (picture.getAttribute("aria-label") === text) picture.textContent = text;
        }
    };
    host.querySelector("[data-profile-prompt]").addEventListener("click", () => {
        theme = nextTheme(theme);
        onTheme(theme);
        void draw();
    });
    void draw();
}
