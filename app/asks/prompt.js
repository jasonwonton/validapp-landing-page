// The one-time full-screen Ask Me prompt, at parity with iOS
// (Views/Ask/AskMePromptScreen.swift: AskMePromptHost, AskMePromptScreen,
// AskMePromptStoryPreview, AskMePromptItem.pushed; AskMePromptStore).
//
// Due on the first open after the account's sign-up day, once per account on
// this browser, for the share of accounts /config ask_me_prompt_percent
// allows, where the Ask Me card shows (enable_ngl_link and for_you_enabled).
// It waits 2 s after the app opens or comes back, and only rises when
// nothing else covers the app. Showing it spends it, whatever the answer.
// An `ask_me_prompt` push raises it (spending it too) wherever the card shows.
//
// On it: the Story card the account would post (a tap switches the prompt),
// and two Story buttons. A tap turns the link on when it is off, then starts
// the browser's Story share (app.js: the card image with the chosen prompt,
// the tracked link copied, then the posting steps). The only way out is the
// corner ✕ (or Back). Requests: GET/PATCH ask-link, GET ask-sender-access.

import { createFeatureRequest } from "../feature-request.js";
import { alertSheet } from "../ui-dialogs.js";
import { uiIcon } from "../ui-icons.js";
import { userMessage } from "../user-message.js";
import {
    COPY, THEMES, askMeCardShown, canShareTurningOn, headlineSize, isDue, markShown, nextTheme,
} from "./prompt-model.js";

function ensureStylesheet() {
    const existing = document.querySelector("link[data-ask-prompt-styles]");
    if (existing) return existing.sheet ? Promise.resolve() : new Promise((resolve) => existing.addEventListener("load", resolve, { once: true }));
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./prompt.css", import.meta.url).href;
    link.dataset.askPromptStyles = "";
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return loaded;
}

await ensureStylesheet();

const SCREEN_ID = "askMePromptScreen";
/** AskMePromptHost: a moment after the app becomes active, so the root's own offers go first. */
export const OFFER_DELAY_MS = 2000;
/** How often a covered app is checked again. */
const RETRY_MS = 500;

/** SF Symbol dice.fill, drawn for the web (no interface icon has it). */
const DICE = '<svg class="ask-prompt-dice" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="3" width="18" height="18" rx="5" fill="currentColor"/><g fill="var(--white)"><circle cx="8.2" cy="8.2" r="1.7"/><circle cx="15.8" cy="8.2" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="8.2" cy="15.8" r="1.7"/><circle cx="15.8" cy="15.8" r="1.7"/></g></svg>';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {object} options
 * @param {() => object} options.getAPI ValidAPI, or DemoAPI on the localhost demo
 * @param {boolean} options.demoMode
 * @param {() => string|null} options.getUserId
 * @param {() => object|null} options.getUser api.user (created_at)
 * @param {() => string} options.getUsername the profile's handle, read at each draw
 * @param {() => object|null} options.getConfig /config
 * @param {() => boolean} options.isBusy something else covers the app (a dialog, a screen, a push route)
 * @param {(screen: HTMLElement) => void} options.openScreen
 * @param {(screen: HTMLElement) => void} options.closeScreen
 * @param {(platform: "instagram"|"snapchat", share: { prompt: string, link: object, stillOpen: () => boolean }) => Promise<void>} options.shareStory
 * @param {(link: object) => void} options.onLinkChange the link turned on here (app.js keeps state.askLink)
 * @param {(platform: string) => string} options.shareIconMarkup
 * @param {(value: unknown) => string} options.escapeHTML
 * @param {Storage|null} [options.storage]
 */
export function createAskMePrompt({
    getAPI, demoMode, getUserId, getUser, getUsername, getConfig, isBusy, openScreen, closeScreen,
    shareStory, onLinkChange, shareIconMarkup, escapeHTML, storage = safeLocalStorage(),
}) {
    const request = createFeatureRequest({ getAPI, demoMode, loadDemo: () => import("./prompt-demo.js") });
    const user = (userId) => `/users/${encodeURIComponent(userId)}`;
    let screen = null;
    let session = 0;
    let offering = false;
    /** The open prompt's state; null while closed. */
    let shown = null;

    // MARK: - When it shows

    async function createdAt() {
        if (demoMode) return (await import("./prompt-demo.js")).accountCreatedAt();
        return getUser()?.created_at || null;
    }

    async function due(userId) {
        return isDue({ userId, createdAt: await createdAt(), config: getConfig(), storage });
    }

    /**
     * AskMePromptHost.offer: after the delay, if due and nothing covers the
     * app. While something covers it, it waits for as long as that lasts and
     * offers the delay after it clears (iOS re-runs the task when `isBlocked`
     * flips). A hidden tab stops it; the next return to the app offers again.
     */
    async function maybeOffer({ delayMs = OFFER_DELAY_MS } = {}) {
        const userId = getUserId();
        if (offering || shown || !userId || document.hidden) return false;
        offering = true;
        const started = session;
        const current = () => started === session && getUserId() === userId && !shown && !document.hidden;
        try {
            await sleep(delayMs);
            while (current()) {
                if (!await due(userId) || !current()) return false;
                if (!isBusy()) {
                    open(userId);
                    return true;
                }
                // Covered: wait until it clears, then the delay again.
                while (current() && isBusy()) await sleep(RETRY_MS);
                if (current()) await sleep(delayMs);
            }
            return false;
        } finally {
            offering = false;
        }
    }

    /** AskMePromptItem.pushed: an `ask_me_prompt` push, wherever the Ask Me card shows. */
    function openPushed() {
        const userId = getUserId();
        if (!userId || !askMeCardShown(getConfig()) || shown) return false;
        open(userId);
        return true;
    }

    // MARK: - The screen

    function ensureScreen() {
        if (screen) return screen;
        screen = document.createElement("section");
        screen.id = SCREEN_ID;
        screen.className = "detail-screen ask-prompt-screen hidden";
        screen.setAttribute("role", "dialog");
        screen.setAttribute("aria-modal", "true");
        screen.setAttribute("aria-label", COPY.title);
        screen.dataset.askPrompt = "";
        screen.addEventListener("click", onClick);
        document.body.append(screen);
        // Closed by Back (app.js popstate) as well as by the ✕.
        new MutationObserver(() => {
            if (!screen.classList.contains("hidden")) return;
            shown = null;
            setBackgroundInert(false);
        }).observe(screen, { attributes: true, attributeFilter: ["class"] });
        return screen;
    }

    /**
     * aria-modal: the app behind the prompt takes no focus or taps while it is
     * up. Only the app's own layers go inert; sheets the prompt opens (the
     * Story steps, an alert) are body-level dialogs and stay live.
     */
    let inerted = [];
    function setBackgroundInert(on) {
        for (const element of inerted) element.inert = false;
        inerted = [];
        if (!on) return;
        for (const element of document.body.children) {
            if (element === screen || element.tagName === "DIALOG" || element.tagName === "SCRIPT" || element.inert) continue;
            if (element.matches("#toast, [popover], .ui-sheet, .ui-sheet-backdrop")) continue;
            element.inert = true;
            inerted.push(element);
        }
    }

    function open(userId) {
        // Showing it spends it, whatever the answer.
        markShown(storage, userId);
        shown = { userId, session, theme: 0, link: null, access: null, busy: null };
        const root = ensureScreen();
        draw();
        openScreen(root);
        setBackgroundInert(true);
        void load(shown);
    }

    /** AskLinkModel.load(showsErrors: false): failures leave the Story buttons off. */
    async function load(state) {
        const [link, access] = await Promise.all([
            request(`${user(state.userId)}/ask-link`).catch(() => null),
            request(`${user(state.userId)}/ask-sender-access`).catch(() => null),
        ]);
        if (shown !== state || getUserId() !== state.userId) return;
        state.link = link;
        state.access = access;
        draw();
    }

    function draw() {
        if (!screen || !shown) return;
        const prompt = THEMES[shown.theme].headline;
        const enabled = canShareTurningOn(shown);
        const username = escapeHTML(getUsername() || "");
        const story = (platform, filled) => {
            const working = shown.busy === platform;
            const icon = working
                ? '<span class="ask-prompt-spinner" aria-hidden="true"></span>'
                : `<span class="ask-prompt-platform ${platform}" aria-hidden="true">${shareIconMarkup(platform)}</span>`;
            return `<button class="ask-prompt-story ${filled ? "filled" : ""}" type="button" data-ask-prompt-story="${platform}" ${enabled ? "" : "disabled"} ${working ? 'aria-busy="true"' : ""}>${icon}<span>${COPY.storyTitle(platform)}</span></button>`;
        };
        screen.innerHTML = `<button class="ask-prompt-close" type="button" data-ask-prompt-close aria-label="${COPY.close}" data-focus-on-open>${uiIcon("close")}</button>
            <div class="ask-prompt-content">
                <h2 class="ask-prompt-title">${COPY.title}</h2>
                <button class="ask-prompt-preview" type="button" data-ask-prompt-theme ${shown.busy ? "disabled" : ""} aria-label="${escapeHTML(COPY.switchPrompt(prompt))}">
                    <span class="ask-prompt-card">
                        <span class="ask-prompt-bubble pink" aria-hidden="true"></span>
                        <span class="ask-prompt-bubble peach" aria-hidden="true"></span>
                        <strong class="ask-prompt-headline size-${headlineSize(prompt)}" data-ask-prompt-headline>${escapeHTML(prompt)}</strong>
                        <span class="ask-prompt-handle">@${username}</span>
                    </span>
                    <span class="ask-prompt-switch" aria-hidden="true">${DICE}<span>${COPY.switchLabel}</span></span>
                </button>
                <p class="ask-prompt-detail">${COPY.detail}</p>
                <div class="ask-prompt-stories">${story("instagram", true)}${story("snapchat", false)}</div>
            </div>`;
    }

    function onClick(event) {
        if (!shown) return;
        if (event.target.closest("[data-ask-prompt-close]")) return void close();
        if (shown.busy) return;
        if (event.target.closest("[data-ask-prompt-theme]")) {
            window.ValidPreferences?.haptic?.("light");
            shown.theme = nextTheme(shown.theme);
            const focused = document.activeElement?.closest?.("[data-ask-prompt-theme]");
            draw();
            if (focused) screen.querySelector("[data-ask-prompt-theme]")?.focus({ preventScroll: true });
            return;
        }
        const story = event.target.closest("[data-ask-prompt-story]");
        if (story) void shareTurningOn(story.dataset.askPromptStory);
    }

    /** AskLinkModel.shareTurningOn: on first when off, then the Story share. */
    async function shareTurningOn(platform) {
        const state = shown;
        if (!state || state.userId !== getUserId() || !canShareTurningOn(state)) return;
        const prompt = THEMES[state.theme].headline;
        state.busy = platform;
        draw();
        const current = () => shown === state && getUserId() === state.userId;
        let failure = null;
        try {
            if (state.link.is_active === false) {
                const link = await request(`${user(state.userId)}/ask-link`, { method: "PATCH", body: JSON.stringify({ is_active: true }) });
                if (!current()) return;
                state.link = link;
                onLinkChange(link);
            }
            if (!current() || state.link?.is_active !== true) return;
            window.ValidPreferences?.haptic?.("medium");
            await shareStory(platform, { prompt, link: state.link, stillOpen: current });
        } catch (error) {
            if (error?.name !== "AbortError") failure = error;
        } finally {
            if (shown === state) {
                state.busy = null;
                draw();
            }
        }
        if (failure && current()) await alertSheet({ title: COPY.updateFailedTitle, message: userMessage(failure) });
    }

    function close() {
        if (!screen || screen.classList.contains("hidden")) return;
        shown = null;
        closeScreen(screen);
    }

    /** Sign-out or another account: the prompt and anything it loaded go. */
    function reset() {
        session += 1;
        shown = null;
        setBackgroundInert(false);
        if (!screen) return;
        if (!screen.classList.contains("hidden")) {
            screen.classList.add("hidden");
            if (!document.querySelector(".detail-screen:not(.hidden)")) document.body.classList.remove("detail-screen-open");
        }
        screen.innerHTML = "";
    }

    return { maybeOffer, openPushed, close, reset, isOpen: () => Boolean(shown) };
}

function safeLocalStorage() {
    try { return window.localStorage; } catch (_) { return null; }
}
