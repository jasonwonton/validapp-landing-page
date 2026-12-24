// The day-one Memento step (Day1MementoStep.swift, Day1MementoFlow.swift):
// once per account, right after the post-signup sheets, "Start a streak with
// friends" (Day1WalkthroughView), then the Memento camera with its shutter
// hint (Day1ShutterHintOverlay), the review's "Next: … picked" line, Send To
// with the picks ticked, and "say something" (Day1SaySomethingView).
// Server: GET /users/{id}/first-memento-friends (DAY1_MEMENTO_STEP_ENABLED)
// and POST /onboarding-events.

import { uiIcon } from "../ui-icons.js";

const MAXIMUM_PICKS = 5;
const CHIPS = ["hiii \u{1F44B}", "omg hi", "wyd rn"];
const escapeHTML = (value) => String(value ?? "").replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[c]);

// Day1HowItWorks.
export const COPY = Object.freeze({
    onePic: "One pic a day: you + what you’re doing (both cameras, one tap)",
    lands: "Lands in your friends’ chats and on their home screen",
    streak: "Send one every day to keep your streak",
    // MementoSequentialCameraView.hintText: here each photo is its own tap.
    shutterHint: "Back camera first, then you",
});

export function walkthroughTitle(hasPicks) {
    return hasPicks ? "Start a streak\nwith friends" : "Send it to a friend\nwho isn’t on Valid yet";
}

/** Day1MementoStepPolicy.names: "Maya, Jay and 3 more", "Maya and Jay", "Maya". */
export function pickNames(firstNames) {
    const names = firstNames.map((name) => String(name || "").trim()).filter(Boolean);
    if (!names.length) return "your friends";
    if (names.length === 1) return names[0];
    if (names.length === 2) return `${names[0]} and ${names[1]}`;
    return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

/** Day1MementoStepPolicy.reviewLine: the review's line under the send pill. */
export function reviewLine(firstNames) {
    const names = firstNames.filter(Boolean);
    if (!names.length) return "Next: send it to a friend who isn’t on Valid yet";
    return `Next: ${pickNames(names)} ${names.length === 1 ? "is" : "are"} picked`;
}

/** Day1SaySomethingView's title and line. */
export function saySomethingCopy({ chatCount, newChats }) {
    const count = Math.max(chatCount, newChats);
    return {
        title: count === 1 ? "Sent to 1 friend" : `Sent to ${count} friends`,
        line: newChats ? "They’ll get it today. Say something so they write back." : "They’ll get it today. Send one every day to keep your streaks going.",
    };
}

const decidedKey = (userId) => `valid.day1MementoStepDecided.${userId}`;
function isDecided(userId) {
    try { return localStorage.getItem(decidedKey(userId)) === "1"; } catch (_) { return false; }
}
function markDecided(userId) {
    try { localStorage.setItem(decidedKey(userId), "1"); } catch (_) { /* private mode: the server's has_sent_memento still stops a repeat */ }
}

let stylesheet = null;
function ensureStylesheet() {
    stylesheet ||= new Promise((resolve) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL("./day-one.css", import.meta.url).href;
        link.dataset.mementoDayOneStyles = "";
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
        document.head.append(link);
    });
    return stylesheet;
}

/** The app's streak badge (MementoStreakLabel) for a streak of one. */
const streakBadge = () => `<span class="chat-moment-streak day1-streak" role="img" aria-label="1 day Memento streak">${uiIcon("fire")}<b>1</b></span>`;

/**
 * Offers the step once per account after sign-up.
 * @param {object} options
 * @param {object} options.api
 * @param {string} options.userId
 * @param {() => boolean} options.isCurrent false once the account changed.
 * @param {"after_invite" | "after_friends"} options.entry where it was offered from.
 * @param {() => string | null} options.getInstallId
 * @param {(day1: object) => boolean} options.openCamera opens the Memento camera with the step's hooks.
 * @returns {Promise<void>} once the step is over (or not shown).
 */
export async function offerDayOne({ api, userId, isCurrent, entry = "after_friends", getInstallId, openCamera }) {
    if (!userId || isDecided(userId)) return;
    let answer = null;
    try { answer = await api.getFirstMementoFriends(userId); } catch (_) { answer = null; }
    if (!isCurrent()) return;
    // Day1MementoFlow.start: decided either way, so this is once per account.
    markDecided(userId);
    if (answer?.enabled !== true || answer.has_sent_memento === true) return;
    const friends = (Array.isArray(answer.friends) ? answer.friends : []).slice(0, MAXIMUM_PICKS);
    await ensureStylesheet();
    if (!isCurrent()) return;
    const events = eventSender(api, getInstallId);
    events.send("day1_memento.shown", entry);
    const choice = await showWalkthrough(friends);
    if (!isCurrent()) return;
    if (choice !== "camera") { events.send("day1_memento.skipped", entry); return; }
    events.send("day1_memento.walkthrough_completed");
    events.send("day1_memento.camera_opened");
    await runCamera({ api, userId, isCurrent, friends, events, openCamera });
}

function eventSender(api, getInstallId) {
    const sentOnce = new Set();
    return {
        send(name, step = null, properties = null) {
            try {
                const installId = getInstallId?.();
                if (!installId || !api.sendOnboardingEvents) return;
                const event = { event: name, occurred_at: new Date().toISOString() };
                if (step) event.step = step;
                if (properties) event.properties = properties;
                Promise.resolve(api.sendOnboardingEvents({ install_id: installId, events: [event] })).catch(() => null);
            } catch (_) { /* fire and forget */ }
        },
        once(name, step = null) {
            if (sentOnce.has(name)) return;
            sentOnce.add(name);
            this.send(name, step);
        },
    };
}

// Day1WalkthroughView: one screen that fits without scrolling; on a short
// screen the picks card lists fewer rows (every pick stays ticked).
function visibleRows() {
    const height = globalThis.visualViewport?.height || innerHeight;
    if (height >= 800) return MAXIMUM_PICKS;
    if (height >= 700) return 4;
    if (height >= 620) return 3;
    return 2;
}

function picksCardMarkup(friends) {
    const rows = visibleRows();
    const shown = friends.length <= rows ? friends : friends.slice(0, Math.max(1, rows - 1));
    const more = friends.length - shown.length;
    return `<div class="day1-card"><p class="day1-card-label">Picked for you · friends who post Mementos</p>${shown.map((friend) => {
        const first = String(friend.first_name || "").trim();
        return `<div class="day1-pick" role="img" aria-label="${escapeHTML(`${first}, picked`)}"><span class="day1-avatar" aria-hidden="true">${escapeHTML(first.slice(0, 1).toUpperCase() || "V")}</span><span class="day1-pick-name" aria-hidden="true">${escapeHTML(first)}</span>${streakBadge()}<span class="day1-tick" aria-hidden="true">${uiIcon("check")}</span></div>`;
    }).join("")}${more > 0 ? `<p class="day1-more">+ ${more} more, picked too</p>` : ""}</div>`;
}

function inviteCardMarkup() {
    return `<div class="day1-card"><p class="day1-card-label">Not on Valid yet</p><div class="day1-pick"><span class="day1-avatar invite" aria-hidden="true">${uiIcon("person-badge-plus")}</span><span class="day1-pick-name">A friend from your contacts</span>${streakBadge()}</div><p class="day1-card-note">Valid texts them a link to your Memento. It shows for 3 days.</p></div>`;
}

function showWalkthrough(friends) {
    const hasPicks = friends.length > 0;
    const dialog = document.createElement("dialog");
    dialog.className = "day1-walkthrough";
    dialog.setAttribute("aria-labelledby", "day1WalkthroughTitle");
    const render = () => {
        dialog.innerHTML = `<header><button type="button" class="day1-not-now" data-day1-not-now>Not now</button></header>
            <div class="day1-body">
                <div class="day1-tilt">${hasPicks ? picksCardMarkup(friends) : inviteCardMarkup()}</div>
                <ul class="day1-how" aria-label="How it works">
                    <li><span class="day1-how-icon" aria-hidden="true">\u{1F4F8}</span><span>${escapeHTML(COPY.onePic)}</span></li>
                    <li><span class="day1-how-icon" aria-hidden="true">\u{1F4AC}</span><span>${escapeHTML(COPY.lands)}</span></li>
                    <li><span class="day1-how-icon">${streakBadge()}</span><span>${escapeHTML(COPY.streak)}</span></li>
                </ul>
                <h2 id="day1WalkthroughTitle">${escapeHTML(walkthroughTitle(hasPicks)).replace("\n", "<br>")}</h2>
            </div>
            <footer><button type="button" class="day1-send" data-day1-open-camera><span>Open camera</span><span class="day1-send-disc" aria-hidden="true">${uiIcon("camera")}</span></button><p>Only the friends you pick see it.</p></footer>`;
    };
    render();
    return new Promise((resolve) => {
        let result = null;
        const onResize = () => { if (dialog.open) render(); };
        dialog.addEventListener("click", (event) => {
            const target = event.target.closest("button");
            if (!target) return;
            if (target.matches("[data-day1-not-now]")) { result = "not-now"; dialog.close(); }
            if (target.matches("[data-day1-open-camera]")) { result = "camera"; dialog.close(); }
        });
        dialog.addEventListener("cancel", () => { result = "not-now"; });
        dialog.addEventListener("close", () => {
            globalThis.visualViewport?.removeEventListener("resize", onResize);
            dialog.remove();
            resolve(result || "not-now");
        }, { once: true });
        globalThis.visualViewport?.addEventListener("resize", onResize);
        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector("[data-day1-open-camera]").focus({ preventScroll: true });
    });
}

// The Memento camera with the step's hooks; resolves when it is over.
function runCamera({ api, userId, isCurrent, friends, events, openCamera }) {
    return new Promise((resolve) => {
        let captured = false;
        let sent = null;
        const firstNames = friends.map((friend) => friend.first_name);
        const cleanup = (dialog) => dialog?.querySelectorAll(".day1-shutter-hint, .day1-next-line").forEach((node) => node.remove());
        let cameraDialog = null;
        const day1 = {
            picks: friends,
            // Day1ShutterHint until the first capture (a retake does not bring
            // it back); the review's "Next: … picked" line.
            phase(name, dialog) {
                cameraDialog = dialog;
                if (name === "capture" && !captured && !dialog.querySelector(".day1-shutter-hint")) {
                    const hint = document.createElement("p");
                    hint.className = "day1-shutter-hint";
                    hint.textContent = COPY.shutterHint;
                    // On the dialog itself: the camera redraws its own section.
                    dialog.append(hint);
                    events.once("day1_memento.coach_shown", "coach_shutter");
                }
                if (name === "review") {
                    captured = true;
                    dialog.querySelector(".day1-shutter-hint")?.remove();
                    events.once("day1_memento.review_shown");
                    if (friends.length && !dialog.querySelector(".day1-next-line")) {
                        const line = document.createElement("p");
                        line.className = "day1-next-line";
                        line.textContent = reviewLine(firstNames);
                        dialog.querySelector(".memento-review-actions")?.after(line);
                    }
                }
                if (name === "send-to") events.once("day1_memento.send_to_shown");
            },
            sent(choice) {
                sent = choice;
                const counts = choice?.counts || { picked: 0, unticked: 0, added: 0, invites: 0 };
                events.send("day1_memento.sent", null, {
                    picked: counts.picked, picked_unticked: counts.unticked, added: counts.added,
                    chats: choice?.chatIds?.length || 0, invites: counts.invites,
                });
            },
            async closed() {
                cleanup(cameraDialog);
                if (!sent) { events.send("day1_memento.closed"); return resolve(); }
                if (!isCurrent()) return resolve();
                await showSaySomething({ api, userId, isCurrent, choice: sent, events });
                resolve();
            },
        };
        Promise.resolve(openCamera(day1)).then((opened) => { if (!opened) resolve(); }, () => resolve());
    });
}

// Day1SaySomethingView: "Sent to N friends", then three chips per new
// one-to-one chat, each sent once through the normal text send.
function showSaySomething({ api, userId, isCurrent, choice, events }) {
    const newChats = (choice.started || []).map((chat) => {
        const other = (chat.member_previews || []).find((member) => String(member.user_id) !== String(userId)) || {};
        return { chatId: String(chat.id), firstName: other.first_name || String(chat.display_name || "").split(/\s+/)[0] || "Friend" };
    });
    const copy = saySomethingCopy({ chatCount: choice.chatIds?.length || 0, newChats: newChats.length });
    const state = { sent: new Map(), sending: new Set(), failed: new Set(), requestIds: new Map() };
    const dialog = document.createElement("dialog");
    dialog.className = "day1-say";
    dialog.setAttribute("aria-labelledby", "day1SayTitle");
    const render = () => {
        dialog.innerHTML = `<div class="day1-say-scroll"><span class="day1-say-check" aria-hidden="true">${uiIcon("check")}</span><h2 id="day1SayTitle">${escapeHTML(copy.title)}</h2><p>${escapeHTML(copy.line)}</p>${newChats.map((chat) => {
            const chosen = state.sent.get(chat.chatId);
            const locked = Boolean(chosen) || state.sending.has(chat.chatId);
            const status = chosen ? `<span class="day1-say-sent">${uiIcon("check")}Sent</span>` : state.failed.has(chat.chatId) ? `<small>Didn’t send. Tap to try again</small>` : "";
            return `<section class="day1-say-card"><header><span class="day1-avatar" aria-hidden="true">${escapeHTML(chat.firstName.slice(0, 1).toUpperCase())}</span><strong>${escapeHTML(chat.firstName)}</strong>${status}</header><div class="day1-chips">${CHIPS.map((chip) => `<button type="button" class="${chosen === chip ? "chosen" : ""}" data-day1-chip="${escapeHTML(chip)}" data-day1-chat="${escapeHTML(chat.chatId)}" aria-label="${escapeHTML(`Send “${chip}” to ${chat.firstName}`)}"${locked ? " disabled" : ""}>${escapeHTML(chip)}</button>`).join("")}</div></section>`;
        }).join("")}</div><footer><button type="button" class="day1-send" data-day1-done><span>Back to polls</span><span class="day1-send-disc" aria-hidden="true">${uiIcon("next")}</span></button></footer>`;
    };
    async function send(chatId, chip) {
        if (state.sent.has(chatId) || state.sending.has(chatId)) return;
        state.sending.add(chatId);
        state.failed.delete(chatId);
        render();
        const key = `${chatId}.${chip}`;
        if (!state.requestIds.has(key)) state.requestIds.set(key, crypto.randomUUID());
        try {
            await api.sendChatMessage(userId, chatId, { body: chip, client_request_id: state.requestIds.get(key), reply_to_message_id: null });
            state.sent.set(chatId, chip);
            events.send("day1_memento.say_something_sent");
        } catch (_) {
            state.failed.add(chatId);
        } finally {
            state.sending.delete(chatId);
            if (dialog.open) render();
        }
    }
    render();
    return new Promise((resolve) => {
        dialog.addEventListener("click", (event) => {
            const target = event.target.closest("button");
            if (!target || target.disabled) return;
            if (target.matches("[data-day1-done]")) return dialog.close();
            if (target.dataset.day1Chip && isCurrent()) return void send(target.dataset.day1Chat, target.dataset.day1Chip);
        });
        dialog.addEventListener("close", () => { dialog.remove(); resolve(); }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector("[data-day1-done]").focus({ preventScroll: true });
    });
}
