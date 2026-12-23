// Ask a classmate, at parity with iOS: the directory (AskClassmatesDirectory
// + AskClassmatesModel), the School feed's preview row (AskClassmatesPreview),
// and the in-app composer (AnonymousAskComposerView + AskComposerModel), which
// a profile's "Ask anonymously" opens too.
//
// Who appears: friends with Ask Me on (never behind the classmates unlock),
// then classmates with Ask Me on while the roster is unlocked; never the
// viewer, anyone blocked, or a friend twice. Without the block list nobody is
// offered. A tap checks the person's link again (GET ask-target): a null
// token or a 404 is "Their Ask link is off right now." The composer reads the
// link's public context and the sender's own Ask Me access; a restricted
// sender sees the notice instead of the editor. Rate limits are the server's
// (an over-limit send is answered "sent" with no aura, as on iOS).
//
// Anonymity: nothing about the sender is stored, logged or shown to anyone
// but the sender. The recipient sees only the server's grade-and-gender label.
//
// Requests: GET /users/{me}/friends?limit=200, /users/{me}/classmates,
// /users/{me}/blocks, /users/{them}/ask-target, /users/{me}/ask-sender-access,
// GET /a/{token}/context, POST /a/{token}.

import { createFeatureRequest } from "../feature-request.js";
import { alertSheet } from "../ui-dialogs.js";
import { uiIcon } from "../ui-icons.js";
import { userMessage } from "../user-message.js";
import {
    COPY, FRIENDS_LIMIT, askerBadge, characterCount, clampDraft, contextPath, directory, matches, person,
    restrictedNotice, sendDisabled, senderNonce, submitBody, targetOutcome, unlockCard, unlockProgress,
} from "./classmates-model.js";

function ensureStylesheet() {
    const existing = document.querySelector("link[data-ask-classmates-styles]");
    if (existing) return existing.sheet ? Promise.resolve() : new Promise((resolve) => existing.addEventListener("load", resolve, { once: true }));
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./classmates.css", import.meta.url).href;
    link.dataset.askClassmatesStyles = "";
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return loaded;
}

await ensureStylesheet();

/** SF Symbol hand.raised.fill (AnonymousAskComposerView.swift:198), drawn for the web. */
const HAND = '<svg class="ask-composer-hand" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8.5 3.5a1.5 1.5 0 0 1 3 0V11h.5V2.5a1.5 1.5 0 0 1 3 0V11h.5V4a1.5 1.5 0 0 1 3 0v10.2c0 4.3-3 7.3-7 7.3-2.6 0-4.4-1.2-5.8-3.4L3 13.8a1.5 1.5 0 0 1 2.5-1.6l2 2.6c.4.5 1 .2 1-.4V3.5Z"/></svg>';

const user = (userId) => `/users/${encodeURIComponent(userId)}`;

function safeLocalStorage() {
    try { return window.localStorage; } catch (_) { return null; }
}

/**
 * @param {object} options
 * @param {() => object} options.getAPI
 * @param {boolean} options.demoMode
 * @param {() => string|null} options.getUserId
 * @param {() => object|null} options.getProfile the signed-in profile (grade, gender: the sender's own badge)
 * @param {(value: unknown) => string} options.escapeHTML
 * @param {(profile: object, className?: string) => string} options.avatarMarkup
 * @param {(screen: HTMLElement) => void} options.openScreen
 * @param {(screen: HTMLElement) => void} options.closeScreen
 * @param {(userId: string, preview?: object) => void} options.openProfile
 * @param {() => void} options.openPlay the unlock card's Vote now
 * @param {(amount: number, source: HTMLElement) => void} options.onAuraEarned
 * @param {() => void} options.onSent didSendAnonymousQuestion: the Sent list reloads
 */
export function createAskClassmates({
    getAPI, demoMode, getUserId, getProfile, escapeHTML, avatarMarkup, openScreen, closeScreen,
    openProfile, openPlay, onAuraEarned, onSent, storage = safeLocalStorage(),
}) {
    const request = createFeatureRequest({ getAPI, demoMode, loadDemo: () => import("./classmates-demo.js") });
    let session = 0;
    let dir = null;        // the directory's state while it is open
    let dirScreen = null;
    let compose = null;    // the composer's state while it is open
    let composeScreen = null;
    /** The School row's classmates, per account. */
    const preview = { userId: null, people: [], loading: null, opening: null };

    // MARK: - Reads

    async function readAll(userId, { friends: wantFriends = true } = {}) {
        const settle = (promise) => promise.then((value) => ({ value }), (error) => ({ error }));
        const [roster, friends, blocks] = await Promise.all([
            settle(request(`${user(userId)}/classmates`, { includeResponseHeaders: true })),
            wantFriends ? settle(request(`${user(userId)}/friends?limit=${FRIENDS_LIMIT}`)) : Promise.resolve({ value: { friends: [] } }),
            settle(request(`${user(userId)}/blocks`)),
        ]);
        return directory({
            viewerId: userId,
            // A failed friends read leaves the section out; classmates still show.
            friends: friends.error ? [] : friends.value?.friends || [],
            roster: roster.error
                ? { error: userMessage(roster.error) }
                : { classmates: roster.value?.data || [], progress: unlockProgress(roster.value?.headers) },
            blocked: blocks.error ? { error: userMessage(blocks.error) } : { ids: blocks.value?.blocked_user_ids || [] },
        });
    }

    /** AskClassmatesModel.open: their link, checked again at the tap. */
    async function resolveTarget(personId) {
        try {
            return targetOutcome({ result: await request(`${user(personId)}/ask-target`) });
        } catch (error) {
            return targetOutcome({ error });
        }
    }

    // MARK: - The directory

    function ensureDirectory() {
        if (dirScreen) return dirScreen;
        dirScreen = document.createElement("section");
        dirScreen.id = "askClassmatesScreen";
        dirScreen.className = "detail-screen ask-classmates-screen hidden";
        dirScreen.setAttribute("role", "dialog");
        dirScreen.setAttribute("aria-modal", "true");
        dirScreen.setAttribute("aria-label", COPY.directoryTitle);
        dirScreen.innerHTML = `<header class="detail-screen-header ask-classmates-header">
                <button class="detail-back-button sheet-text-control" type="button" data-ask-dir-close data-focus-on-open><span>${COPY.done}</span></button>
                <strong>${COPY.directoryTitle}</strong><span></span>
            </header>
            <div class="ask-classmates-search-bar"><label class="ask-classmates-search"><span aria-hidden="true">${uiIcon("search")}</span><input type="search" data-ask-dir-search placeholder="${COPY.search}" aria-label="${COPY.search}" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="search"></label></div>
            <div class="ask-classmates-list" data-ask-dir-list aria-live="polite"></div>`;
        dirScreen.addEventListener("click", onDirectoryClick);
        dirScreen.querySelector("[data-ask-dir-search]").addEventListener("input", (event) => {
            if (!dir) return;
            dir.search = event.target.value;
            drawDirectory();
        });
        // Closing (Done or Back) retires its lookup and any queued composer.
        new MutationObserver(() => {
            if (dirScreen.classList.contains("hidden") && dir) dir = null;
        }).observe(dirScreen, { attributes: true, attributeFilter: ["class"] });
        placeDirectory();
        return dirScreen;
    }

    function openDirectory() {
        const userId = getUserId();
        if (!userId) return;
        const root = ensureDirectory();
        dir = { userId, session, loading: true, friends: [], people: [], progress: null, error: null, search: "", opening: null };
        root.querySelector("[data-ask-dir-search]").value = "";
        drawDirectory();
        placeDirectory();
        openScreen(root);
        void loadDirectory(dir);
    }

    /** Under the classmate profile, which a row's photo or name opens over it (as the Sent details). */
    function placeDirectory() {
        const profileScreen = document.getElementById("classmateProfileDialog");
        if (profileScreen) profileScreen.before(dirScreen);
        else document.body.append(dirScreen);
    }

    async function loadDirectory(state) {
        state.loading = true;
        state.error = null;
        drawDirectory();
        const result = await readAll(state.userId);
        if (dir !== state || getUserId() !== state.userId) return;
        Object.assign(state, result, { loading: false });
        drawDirectory();
    }

    function rowMarkup(entry, opening) {
        const working = opening === entry.userId;
        const name = `${entry.firstName} ${entry.lastName}`.trim();
        const face = avatarMarkup({ first_name: entry.firstName, username: entry.username, profile_picture_url: entry.photo }, "row-avatar ask-classmates-avatar");
        return `<article class="ask-classmates-row" data-ask-dir-row="${escapeHTML(entry.userId)}">
            <button class="ask-classmates-face" type="button" data-ask-dir-profile="${escapeHTML(entry.userId)}" aria-label="${escapeHTML(name)}">${face}</button>
            <button class="ask-classmates-name" type="button" data-ask-dir-profile="${escapeHTML(entry.userId)}"><strong>${escapeHTML(name)}</strong>${entry.username ? `<small>${escapeHTML(COPY.username(entry.username))}</small>` : ""}</button>
            <button class="ask-classmates-ask" type="button" data-ask-dir-ask="${escapeHTML(entry.userId)}" aria-label="${escapeHTML(COPY.askAnonymously(entry.firstName))}" ${opening ? "disabled" : ""} ${working ? 'aria-busy="true"' : ""}>${working ? '<span class="ask-classmates-spinner" aria-hidden="true"></span>' : COPY.ask}</button>
        </article>`;
    }

    function messageMarkup(title, detail = "", { loading = false, action = "" } = {}) {
        return `<div class="ask-classmates-message">${loading ? '<span class="ask-classmates-spinner large" aria-hidden="true"></span>' : ""}<strong>${escapeHTML(title)}</strong>${detail ? `<p>${escapeHTML(detail)}</p>` : ""}${action}</div>`;
    }

    function unlockMarkup(progress) {
        const card = unlockCard(progress);
        return `<article class="ask-classmates-unlock" data-ask-dir-unlock="${card.step}">
            <span class="ask-classmates-lock" aria-hidden="true">${uiIcon("lock")}</span>
            <strong>${escapeHTML(card.title)}</strong>
            <p>${escapeHTML(card.body)}</p>
            ${card.votes ? `<span class="ask-classmates-votes"><i aria-hidden="true"></i>${escapeHTML(card.votes)}</span>` : ""}
            ${card.voteNow ? `<button class="primary-button ask-classmates-vote" type="button" data-ask-dir-vote>${COPY.voteNow}</button>` : ""}
        </article>`;
    }

    function drawDirectory() {
        if (!dirScreen || !dir) return;
        const list = dirScreen.querySelector("[data-ask-dir-list]");
        const friends = dir.loading ? [] : dir.friends.filter((entry) => matches(entry, dir.search));
        let html = "";
        if (friends.length) {
            html += `<h2 class="ask-classmates-section">${COPY.friends}</h2>${friends.map((entry) => rowMarkup(entry, dir.opening)).join("")}`;
            html += `<h2 class="ask-classmates-section">${COPY.classmates}</h2>`;
        }
        const people = dir.people.filter((entry) => matches(entry, dir.search));
        if (dir.loading) html += messageMarkup(COPY.finding, "", { loading: true });
        else if (dir.progress && !dir.progress.isUnlocked) html += unlockMarkup(dir.progress);
        else if (dir.error) html += messageMarkup(COPY.loadFailed, dir.error, { action: `<button class="secondary-button ask-classmates-retry" type="button" data-ask-dir-retry>${COPY.tryAgain}</button>` });
        else if (!people.length) html += dir.search.trim() ? messageMarkup(COPY.noMatches) : messageMarkup(COPY.noLinks, COPY.noLinksDetail);
        else html += people.map((entry) => rowMarkup(entry, dir.opening)).join("");
        list.innerHTML = html;
    }

    function listed(state, personId) {
        return [...state.friends, ...state.people].find((entry) => entry.userId === personId) || null;
    }

    function onDirectoryClick(event) {
        if (!dir) return;
        if (event.target.closest("[data-ask-dir-close]")) return void closeScreen(dirScreen);
        if (event.target.closest("[data-ask-dir-retry]")) return void loadDirectory(dir);
        if (event.target.closest("[data-ask-dir-vote]")) {
            // Play once the directory's history entry has gone, or Back would land on it.
            const ready = new Promise((resolve) => {
                const timer = setTimeout(resolve, 400);
                addEventListener("popstate", () => { clearTimeout(timer); setTimeout(resolve, 0); }, { once: true });
            });
            closeScreen(dirScreen);
            return void ready.then(openPlay);
        }
        const profile = event.target.closest("[data-ask-dir-profile]");
        if (profile) {
            const entry = listed(dir, profile.dataset.askDirProfile);
            if (entry) openProfile(entry.userId, { first_name: entry.firstName, last_name: entry.lastName, username: entry.username || undefined, profile_picture_url: entry.photo || null });
            return;
        }
        const ask = event.target.closest("[data-ask-dir-ask]");
        if (ask) void openFromDirectory(ask.dataset.askDirAsk);
    }

    async function openFromDirectory(personId) {
        const state = dir;
        if (!state || state.opening || !listed(state, personId)) return;
        state.opening = personId;
        drawDirectory();
        const outcome = await resolveTarget(personId);
        if (dir !== state || getUserId() !== state.userId) return;
        state.opening = null;
        drawDirectory();
        if (outcome.target) return void openComposer(outcome.target);
        await alertSheet({ title: COPY.openFailedTitle, message: outcome.error || userMessage(outcome.failure) });
    }

    // MARK: - The School feed's preview row

    /** AskClassmatesPreview: four classmates with Ask Me on (no friends read), "See all" opens the directory. */
    async function loadPreview() {
        const userId = getUserId();
        if (!userId || preview.loading || preview.userId === userId) return preview.loading;
        preview.userId = userId;
        preview.people = [];
        const started = session;
        preview.loading = readAll(userId, { friends: false }).then((result) => {
            if (started !== session || getUserId() !== userId) return false;
            preview.people = result.people;
            return true;
        }).finally(() => { preview.loading = null; });
        return preview.loading;
    }

    function previewMarkup() {
        if (preview.userId !== getUserId() || !preview.people.length) return "";
        const faces = preview.people.slice(0, 4).map((entry) => {
            const working = preview.opening === entry.userId;
            return `<button class="ask-preview-person" type="button" data-ask-preview-ask="${escapeHTML(entry.userId)}" aria-label="${escapeHTML(COPY.askAnonymously(entry.firstName))}" ${preview.opening ? "disabled" : ""} ${working ? 'aria-busy="true"' : ""}>${avatarMarkup({ first_name: entry.firstName, username: entry.username, profile_picture_url: entry.photo }, "row-avatar ask-preview-avatar")}<span>${escapeHTML(entry.firstName)}</span></button>`;
        }).join("");
        return `<section class="ask-preview-card" aria-label="${COPY.previewTitle}"><header><strong>${COPY.previewTitle}</strong><button class="ask-preview-see-all" type="button" data-ask-preview-all>${COPY.seeAll}</button></header><div class="ask-preview-people">${faces}</div></section>`;
    }

    async function onPreviewClick(event, redraw) {
        if (event.target.closest("[data-ask-preview-all]")) return void openDirectory();
        const ask = event.target.closest("[data-ask-preview-ask]");
        if (!ask || preview.opening) return;
        const personId = ask.dataset.askPreviewAsk;
        if (!preview.people.some((entry) => entry.userId === personId)) return;
        const started = session;
        preview.opening = personId;
        redraw();
        const outcome = await resolveTarget(personId);
        if (started !== session) return;
        preview.opening = null;
        redraw();
        if (outcome.target) return void openComposer(outcome.target);
        await alertSheet({ title: COPY.openFailedTitle, message: outcome.error || userMessage(outcome.failure) });
    }

    // MARK: - The composer

    function ensureComposer() {
        if (composeScreen) return composeScreen;
        composeScreen = document.createElement("section");
        composeScreen.id = "askComposerScreen";
        composeScreen.className = "detail-screen ask-composer-screen hidden";
        composeScreen.setAttribute("role", "dialog");
        composeScreen.setAttribute("aria-modal", "true");
        composeScreen.setAttribute("aria-label", COPY.brand);
        // Keep the keyboard action visible until click, including on touch browsers
        // that blur a textarea before delivering the click to its new target.
        composeScreen.addEventListener("pointerdown", event => {
            if (event.target.closest("[data-ask-compose-keyboard-done]")) event.preventDefault();
        });
        composeScreen.addEventListener("click", onComposerClick);
        composeScreen.addEventListener("input", (event) => {
            const field = event.target.closest("[data-ask-compose-text]");
            if (!field || !compose?.context || compose.sending || compose.sent) return;
            const clamped = clampDraft(field.value, compose.context.max_length);
            if (clamped !== field.value) field.value = clamped;
            compose.question = clamped;
            drawCounter();
        });
        new MutationObserver(() => {
            if (composeScreen.classList.contains("hidden") && compose) compose = null;
        }).observe(composeScreen, { attributes: true, attributeFilter: ["class"] });
        return composeScreen;
    }

    /** Opens over whatever is up (the directory, a profile). */
    function openComposer(target) {
        const userId = getUserId();
        if (!userId || !target?.publicToken) return;
        const root = ensureComposer();
        compose = { userId, target, loading: true, context: null, access: null, error: null, question: "", sending: false, sent: false };
        drawComposer();
        document.body.append(root);
        openScreen(root);
        void loadComposer(compose);
    }

    /** AskComposerModel.load: the link's public context and the sender's access, together. */
    async function loadComposer(state) {
        try {
            const [context, access] = await Promise.all([
                request(contextPath(state.target), { auth: false }),
                request(`${user(state.userId)}/ask-sender-access`),
            ]);
            if (compose !== state) return;
            state.context = context;
            state.access = access;
        } catch (error) {
            if (compose !== state) return;
            state.error = userMessage(error);
        }
        state.loading = false;
        drawComposer();
    }

    function drawCounter() {
        if (!composeScreen || !compose?.context) return;
        const counter = composeScreen.querySelector("[data-ask-compose-count]");
        if (counter) counter.textContent = COPY.counter(characterCount(compose.question), compose.context.max_length);
        const send = composeScreen.querySelector("[data-ask-compose-send]");
        if (send) send.disabled = sendDisabled(compose);
    }

    function drawComposer() {
        if (!composeScreen || !compose) return;
        const state = compose;
        const header = `<header class="detail-screen-header ask-composer-header">
            <button class="detail-back-button sheet-text-control" type="button" data-ask-compose-close data-focus-on-open><span>${COPY.close}</span></button>
            <strong>${COPY.brand}</strong>
            <button class="detail-back-button sheet-text-control" type="button" data-ask-compose-keyboard-done><span>${COPY.done}</span></button></header>`;
        let body;
        if (state.loading) {
            body = `<div class="ask-composer-center" role="status"><span class="ask-classmates-spinner large" aria-hidden="true"></span><span>${COPY.opening}</span></div>`;
        } else if (state.sent) {
            body = `<div class="ask-composer-center"><article class="ask-composer-sent" data-ask-compose-sent>
                <span class="ask-composer-check" aria-hidden="true">${uiIcon("check")}</span>
                <h2>${COPY.sent}</h2><p>${COPY.disclosure}</p>
                <button class="primary-button" type="button" data-ask-compose-close>${COPY.done}</button></article></div>`;
        } else if (!state.context) {
            body = `<div class="ask-composer-center ask-composer-unavailable"><span class="ask-composer-unavailable-icon" aria-hidden="true">${uiIcon("paperplane")}</span><h2>${COPY.unavailableTitle}</h2><p>${escapeHTML(state.error || COPY.unavailableDetail)}</p></div>`;
        } else {
            const context = state.context;
            const restricted = restrictedNotice(state.access);
            const photo = context.recipient_profile_picture_url
                ? `<span class="ask-composer-photo">${avatarMarkup({ first_name: context.recipient_display_name, profile_picture_url: context.recipient_profile_picture_url }, "row-avatar ask-composer-avatar")}</span>` : "";
            const editor = restricted
                ? `<article class="ask-composer-restricted" data-ask-compose-restricted>${HAND}<strong>${escapeHTML(restricted.title)}</strong><p>${escapeHTML(restricted.message)}</p></article>`
                : `<label class="ask-composer-editor"><span class="visually-hidden">${COPY.placeholder}</span><textarea data-ask-compose-text ${state.sending ? "readonly" : ""} placeholder="${COPY.placeholder}" rows="6" maxlength="${Number(context.max_length) * 2 || 1000}">${escapeHTML(state.question)}</textarea></label>
                   <div class="ask-composer-meta"><span></span><span data-ask-compose-count>${COPY.counter(characterCount(state.question), context.max_length)}</span></div>
                   <p class="ask-composer-note">${COPY.disclosure}</p>
                   <p class="ask-composer-rules">${COPY.rules}</p>`;
            body = `<div class="ask-composer-content">
                <span class="ask-composer-badge"><span class="ask-composer-badge-mark" aria-hidden="true">?</span><span>${escapeHTML(askerBadge(getProfile()))}</span></span>
                ${photo}
                <h2 class="ask-composer-title">${escapeHTML(COPY.messageTo(context.recipient_display_name))}</h2>
                <p class="ask-composer-handle">${escapeHTML(COPY.username(context.recipient_username))}</p>
                ${editor}
            </div>
            ${restricted ? "" : `<div class="ask-composer-send-bar"><button class="primary-button ask-composer-send" type="button" data-ask-compose-send aria-label="${COPY.send}" ${sendDisabled(state) ? "disabled" : ""} ${state.sending ? 'aria-busy="true"' : ""}>${state.sending ? '<span class="ask-classmates-spinner" aria-hidden="true"></span>' : COPY.send}</button></div>`}`;
        }
        const focused = composeScreen.contains(document.activeElement) && document.activeElement.matches("[data-ask-compose-text]");
        composeScreen.innerHTML = header + body;
        if (focused) composeScreen.querySelector("[data-ask-compose-text]")?.focus({ preventScroll: true });
    }

    function onComposerClick(event) {
        if (!compose) return;
        if (event.target.closest("[data-ask-compose-close]")) return void closeScreen(composeScreen);
        const done = event.target.closest("[data-ask-compose-keyboard-done]");
        if (done) {
            composeScreen.querySelector("[data-ask-compose-text]")?.blur();
            done.blur();
            return;
        }
        const send = event.target.closest("[data-ask-compose-send]");
        if (send) void submit(send);
    }

    /** AskComposerModel.send. */
    async function submit(button) {
        const state = compose;
        if (!state || state.userId !== getUserId() || sendDisabled(state)) return;
        state.sending = true;
        composeScreen.querySelector("[data-ask-compose-text]")?.blur();
        drawComposer();
        let failure = null;
        let aura = 0;
        try {
            const response = await request(`/a/${encodeURIComponent(state.target.publicToken)}`, {
                method: "POST",
                body: JSON.stringify(submitBody({ question: state.question, nonce: senderNonce(storage), shareToken: state.target.shareToken })),
            });
            aura = Math.max(0, Number(response?.aura_points_earned || 0));
            if (compose === state) state.sent = true;
        } catch (error) {
            failure = error;
        }
        if (compose !== state) return;
        state.sending = false;
        drawComposer();
        if (failure) return void alertSheet({ title: COPY.sendFailedTitle, message: userMessage(failure) });
        window.ValidPreferences?.haptic?.("success");
        onSent();
        if (aura > 0) onAuraEarned(aura, composeScreen.querySelector("[data-ask-compose-sent]") || button);
    }

    // MARK: - Lifecycle

    function reset() {
        session += 1;
        dir = null;
        compose = null;
        Object.assign(preview, { userId: null, people: [], loading: null, opening: null });
        for (const screen of [dirScreen, composeScreen]) {
            if (!screen) continue;
            screen.classList.add("hidden");
            if (screen.id === "askClassmatesScreen") screen.querySelector("[data-ask-dir-list]").innerHTML = "";
            else screen.innerHTML = "";
        }
        if (!document.querySelector(".detail-screen:not(.hidden)")) document.body.classList.remove("detail-screen-open");
    }

    return { openDirectory, openComposer, loadPreview, previewMarkup, onPreviewClick, reset, person };
}
