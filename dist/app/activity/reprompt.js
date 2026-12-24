// About once a week, what you missed while notifications can't reach you, and
// the way to turn them on. Ported from iOS: NotificationRepromptRule
// (Six7Core ActivityInbox), ActivityStore.evaluateForegroundSurfaces and
// NotificationRepromptSheet (TargetBackSheet.swift). A blocked browser has no
// Settings link: it gets the "How to turn on" steps Chats already shows.
import { openNotificationHelpSheet } from "../chat/notification-nudge.js";

const DAY = 24 * 60 * 60 * 1000;
export const REPROMPT_INTERVAL_MS = 7 * DAY;
export const MINIMUM_MISSED = 3;
const SHOW_DELAY_MS = 2000;
const shownKey = (userId) => `valid:notification-reprompt:shown-at:${userId}`;
const DECLINED_KEY = "valid:notification-soft-prompt:declined-at";

const COPY = {
    ask: { question: "Get notified next time", detail: "Know the moment someone votes for you, reacts or targets you.", button: "Continue" },
    blocked: { question: "Notifications are off", detail: "Allow notifications for Valid in your browser settings.", button: "How to turn on" },
    switches: { question: "Some notifications are off", detail: "Some notification switches are off. Pick what you want to hear about.", button: "Choose notifications" },
};

/** What the sheet offers, or null when notifications already arrive (or can't here). */
export function repromptAction(permission, categories = {}) {
    if (permission === "default") return "ask";
    if (permission === "denied") return "blocked";
    return permission === "granted" && Object.values(categories).includes(false) ? "switches" : null;
}

/** Votes when there are any, else everything unread in Activity. */
export function repromptHeadline(summary) {
    const votes = Number(summary?.inbox?.votes) || 0;
    const count = votes || Number(summary?.activity_unread_events) || 0;
    const word = votes ? "vote" : "update";
    return { count, text: `You missed ${count} ${word}${count === 1 ? "" : "s"} this week.` };
}

const within = (at, span, now) => at > 0 && now >= at && now - at < span;
const read = (key) => { try { return Number(localStorage.getItem(key)) || 0; } catch (_) { return 0; } };

export function repromptDue({ summary, permission, categories, shownAt = 0, askedAt = 0, now = Date.now() }) {
    return summary?.enabled === true
        && repromptHeadline(summary).count >= MINIMUM_MISSED
        && repromptAction(permission, categories) !== null
        && !within(shownAt, REPROMPT_INTERVAL_MS, now) && !within(askedAt, DAY, now);
}

let waiting = false;

/**
 * Shows the sheet when it is due and the Feed is free 2 seconds from now.
 * `notifications` (app.js): permission(), enable(), categories() → Promise,
 * canShow(), openSettings(), showToast().
 */
export async function offerReprompt({ summary, userId, current, notifications }) {
    if (waiting || document.querySelector(".notification-reprompt")) return;
    const due = (categories) => repromptDue({ summary, permission: notifications.permission(), categories, shownAt: read(shownKey(userId)), askedAt: read(DECLINED_KEY) });
    // Cheap answers first: the switches are read only when nothing else says no.
    if (!due({ any: false })) return;
    waiting = true;
    try {
        const [categories] = await Promise.all([notifications.categories(), new Promise((resolve) => setTimeout(resolve, SHOW_DELAY_MS))]);
        if (!current() || !due(categories) || document.hidden || document.querySelector("dialog[open]") || !notifications.canShow()) return;
        present({ action: repromptAction(notifications.permission(), categories), headline: repromptHeadline(summary).text, notifications });
        try { localStorage.setItem(shownKey(userId), String(Date.now())); } catch (_) { /* It may come back sooner. */ }
    } finally { waiting = false; }
}

function present({ action, headline, notifications }) {
    const { question, detail, button } = COPY[action];
    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet notification-reprompt";
    dialog.setAttribute("aria-labelledby", "notificationRepromptTitle");
    dialog.innerHTML = `<div class="ui-sheet-content notification-reprompt-content">
        <span class="ui-sheet-grabber" aria-hidden="true"></span>
        <span class="notification-reprompt-bell" aria-hidden="true">🔔</span>
        <h2 id="notificationRepromptTitle">${headline}</h2>
        <strong>${question}</strong>
        <p>${detail}</p>
        <button class="primary-button" type="button" data-reprompt-primary>${button}</button>
        ${action === "ask" ? "" : '<button class="notification-reprompt-later" type="button" data-reprompt-later>Not now</button>'}
    </div>`;
    const primary = dialog.querySelector("[data-reprompt-primary]");
    const signedOut = () => dialog.close();
    window.addEventListener("valid:signed-out", signedOut);
    dialog.addEventListener("close", () => { window.removeEventListener("valid:signed-out", signedOut); dialog.remove(); }, { once: true });
    // Before the browser's question there is no way past but Continue.
    dialog.addEventListener("cancel", (event) => { if (action === "ask") event.preventDefault(); });
    dialog.addEventListener("click", (event) => { if (event.target === dialog && action !== "ask") dialog.close(); });
    dialog.querySelector("[data-reprompt-later]")?.addEventListener("click", () => dialog.close());
    primary.addEventListener("click", () => {
        // The browser is asked inside this tap, before anything awaits.
        const pending = action === "ask" ? notifications.enable() : null;
        dialog.close();
        if (action === "blocked") openNotificationHelpSheet();
        else if (action === "switches") notifications.openSettings();
        else void Promise.resolve(pending).then((result) => {
            if (result?.subscribed) notifications.showToast("Notifications on");
            else if (result?.permission === "granted" && result.error) notifications.showToast("Could not finish notification setup.");
        }).catch(() => null);
    });
    document.body.append(dialog);
    dialog.showModal();
    primary.focus({ preventScroll: true });
}
