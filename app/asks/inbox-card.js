// The Inbox's Ask Me card (picture-card.js) at the top of the Ask Me filter,
// and on All while All is empty, at parity with iOS (Views/Ask/
// AskLinkInboxRow.swift AskMeInboxPictureCard, ViewModels/Ask/
// AskLinkModel.swift): what it shows and what its taps do. Requests:
// GET/PATCH ask-link, GET ask-sender-access (the Story share is app.js's, as
// for the one-time prompt).

import { alertSheet } from "../ui-dialogs.js";
import { userMessage } from "../user-message.js";
import { COPY, THEMES, canShareStory, displayedActive, toggleDisabled } from "./inbox-card-model.js";
import { pictureCardMarkup } from "./picture-card.js";
import { nextTheme } from "./prompt-model.js";

/**
 * @param {object} options
 * @param {(path: string, options?: object) => Promise<any>} options.request asks' feature request
 * @param {() => string|null} options.getUserId
 * @param {(platform: string) => string} options.shareIconMarkup
 * @param {(platform: "instagram"|"snapchat", share: { prompt: string, link: object }) => Promise<void>} options.shareStory
 * @param {(text: string) => Promise<boolean>} options.copyText
 * @param {(link: object) => void} options.onLinkChange app.js keeps state.askLink
 * @param {() => void} options.openSettings the Ask Me card in its own sheet (AskLinkSheet)
 * @param {object} options.picture story-picture.js
 * @param {() => void} options.redraw asks' chrome redraw
 */
export function createAskCard({ request, getUserId, shareIconMarkup, shareStory, copyText, onLinkChange, openSettings, picture, redraw }) {
    const user = (userId) => `/users/${encodeURIComponent(userId)}`;
    /** One account's card: the link, access and in-flight state. */
    let card = null;
    let drawn = "";

    function current(userId) {
        if (!userId) return null;
        if (card?.userId === userId) return card;
        card = { userId, link: null, access: null, loading: true, pending: null, busy: null, theme: 0, copied: false };
        void load(card);
        return card;
    }

    /** AskLinkModel.load(showsErrors: false). */
    async function load(state) {
        const [link, access] = await Promise.all([
            request(`${user(state.userId)}/ask-link`).catch(() => null),
            request(`${user(state.userId)}/ask-sender-access`).catch(() => null),
        ]);
        if (card !== state) return;
        Object.assign(state, { link, access, loading: false });
        if (link) onLinkChange(link);
        redraw();
    }

    /** The settings sheet changed the link: draw what it left. */
    function syncLink(link) {
        if (!card || !link) return;
        card.link = link;
        redraw();
    }

    /** `footer`: the Ask Me filter's last line (Received | Sent, Ask a classmate). */
    function draw(host, { footer }) {
        const state = current(getUserId());
        if (!state) return;
        const active = displayedActive(state);
        const text = THEMES[state.theme].headline;
        const hasLink = Boolean(state.link);
        const html = pictureCardMarkup({
            text, active, hasLink, loading: state.loading, copied: state.copied, inbox: true, footer, shareIconMarkup,
            canCopy: active && hasLink, canOpenSettings: hasLink && !state.busy, canToggle: !toggleDisabled(state),
            canShare: canShareStory(state), busy: state.busy,
        });
        if (drawn !== html || !host.firstElementChild) {
            const focused = focusKey(host, document.activeElement);
            picture.replace(host, html);
            drawn = html;
            if (focused) host.querySelector(focused)?.focus({ preventScroll: true });
        }
        picture.show(host, {
            text, canShare: canShareStory(state), busy: state.busy,
            onSwitch: () => switchPrompt(state), onStory: (platform) => void share(state, platform),
        });
    }

    /** Keep focus on the same control across a redraw (the switch, a Story button). */
    function focusKey(host, element) {
        if (!element || !host.contains(element)) return null;
        for (const name of ["data-toggle-link", "data-profile-prompt", "data-copy-link", "data-profile-ask-settings", "data-ask-preview", "data-ask-classmates-open"]) {
            if (element.hasAttribute(name)) return `[${name}]`;
        }
        if (element.dataset.shareLink) return `[data-share-link="${element.dataset.shareLink}"]`;
        if (element.dataset.askSegment) return `[data-ask-segment="${element.dataset.askSegment}"]`;
        return null;
    }

    // MARK: - Taps

    function onClick(event) {
        const state = card;
        if (!state || state.userId !== getUserId()) return false;
        const on = (selector) => event.target.closest(selector);
        if (on("[data-toggle-link]")) void requestActive(state, !displayedActive(state));
        else if (on("[data-ask-preview]")) picture.open(event.currentTarget);
        else if (on("[data-profile-prompt]")) switchPrompt(state);
        else if (on("[data-share-link]")) void share(state, on("[data-share-link]").dataset.shareLink);
        else if (on("[data-copy-link]")) void copy(state);
        else if (on("[data-profile-ask-settings]")) openSettings();
        else return false;
        return true;
    }

    function switchPrompt(state) {
        window.ValidPreferences?.haptic?.("light");
        state.theme = nextTheme(state.theme);
        redraw();
    }

    /** AskLinkModel.requestActive: the switch moves at once, then the request. */
    async function requestActive(state, active) {
        if (toggleDisabled(state)) return;
        state.pending = active;
        redraw();
        let failure = null;
        try {
            await setActive(state, active);
        } catch (error) {
            failure = error;
        }
        if (card !== state) return;
        state.pending = null;
        redraw();
        if (failure) await alertSheet({ title: COPY.updateFailedTitle, message: userMessage(failure) });
    }

    async function setActive(state, active) {
        const link = await request(`${user(state.userId)}/ask-link`, { method: "PATCH", body: JSON.stringify({ is_active: active }) });
        if (card !== state) return;
        state.link = link;
        onLinkChange(link);
    }

    /** AskStoryButton: Ask Me turns on first when it's off, then the Story share. */
    async function share(state, platform) {
        if (!canShareStory(state)) return;
        state.busy = platform;
        redraw();
        let failure = null;
        try {
            if (!state.link.is_active) await setActive(state, true);
            if (card !== state) return;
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
        drawn = "";
    }

    return { draw, onClick, syncLink, reset };
}
