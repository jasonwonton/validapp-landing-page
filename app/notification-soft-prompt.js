// The notification soft prompt, ported from iOS NotificationSoftPromptView and
// NotificationSettingsPromptView (shown after a poll set in PlayCongratsView,
// and during onboarding): why, then one button, "Continue", that always goes
// on to the browser's own question, whose Allow / Block is the choice
// (PermissionAsk). There is no "Not now", as on iOS. Escape, Back and a tap
// beside the sheet still close it, since a browser may never show or answer
// its question.
//
//   import { askForNotifications } from "./notification-soft-prompt.js";
//   const result = await askForNotifications({ reason: "play_congrats" });
//   // "granted" | "denied" | "dismissed" | "unsupported"
//
// app.js connects the app's existing Web Push enable path once, with
// configureNotificationSoftPrompt(bridge):
//   permission() -> "default" | "denied" | "granted" | "unsupported"
//   enable() -> Promise<{ permission, prompted, subscribed }>; called
//     synchronously inside the Continue tap (it asks the browser first).
//   ensureSubscribed?(source) -> quiet re-subscribe when already granted.
//   record?(action, source) -> fire-and-forget analytics.
//   help({ message }) -> the steps for this phone (notification-help.js),
//     where iOS has "Open Settings"; resolves "granted" or "denied".

export const SOFT_PROMPT_COPY = Object.freeze({
    title: "Get notified when people vote on you",
    message: "Find out when your classmates pick you in polls!",
    continue: "Continue",
});

// iOS shouldShowSettingsPrompt: after a decline or skip, the blocked
// variant waits a day before asking again.
export const SETTINGS_PROMPT_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const DECLINED_KEY = "valid:notification-soft-prompt:declined-at";

let bridge = null;
let open = null;

export function configureNotificationSoftPrompt(next) {
    bridge = next || null;
}

function permission() {
    try {
        const value = bridge?.permission?.();
        return ["default", "denied", "granted"].includes(value) ? value : "unsupported";
    } catch (_) {
        return "unsupported";
    }
}

function record(action) {
    // iOS records the Play soft prompt with no surface; the API accepts only
    // its listed sources, so none is sent here.
    try { void bridge?.record?.(action, null)?.catch?.(() => null); } catch (_) { /* Analytics never block. */ }
}

function readDeclinedAt() {
    try { return Number(localStorage.getItem(DECLINED_KEY)) || 0; } catch (_) { return 0; }
}

function writeDeclinedAt(now = Date.now()) {
    try { localStorage.setItem(DECLINED_KEY, String(now)); } catch (_) { /* The prompt may come back sooner; nothing else depends on it. */ }
}

export function settingsPromptDue(now = Date.now()) {
    const elapsed = now - readDeclinedAt();
    // A clock set backwards must not hide the prompt for longer than the cooldown.
    return elapsed < 0 || elapsed >= SETTINGS_PROMPT_COOLDOWN_MS;
}

function bellMarkup() {
    return '<img class="notification-soft-prompt-bell" src="../assets/app/notification-bell.webp" alt="" width="120" height="120" decoding="async">';
}

function presentSheet({ onContinue, onDismiss }) {
    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet notification-soft-prompt";
    dialog.setAttribute("aria-labelledby", "notificationSoftPromptTitle");
    dialog.dataset.testid = "notificationSoftPrompt";
    const copy = SOFT_PROMPT_COPY;
    dialog.innerHTML = `<div class="ui-sheet-content notification-soft-prompt-content">
            <span class="ui-sheet-grabber" aria-hidden="true"></span>
            <h2 id="notificationSoftPromptTitle">${copy.title}</h2>
            ${bellMarkup()}
            <p class="notification-soft-prompt-message">${copy.message}</p>
            <button class="notification-soft-prompt-continue" type="button" data-soft-prompt-continue>${copy.continue}</button>
        </div>`;
    const button = dialog.querySelector("[data-soft-prompt-continue]");
    button.addEventListener("click", () => onContinue(dialog, button));
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); onDismiss(dialog); });
    dialog.addEventListener("click", (event) => {
        if (event.target !== dialog) return;
        const box = dialog.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onDismiss(dialog);
    });
    document.body.append(dialog);
    dialog.showModal();
    button.focus({ preventScroll: true });
    return dialog;
}

/**
 * Ask for notifications the iOS way. Resolves once the person has answered:
 *   "granted"     notifications are on (or already were);
 *   "denied"      the browser blocks them (asked now, or blocked before);
 *   "dismissed"   the sheet or the browser prompt was closed unanswered;
 *   "unsupported" this browser has no Web Push here (nothing is shown).
 * Only one prompt shows at a time; a second call shares the first answer.
 */
export function askForNotifications({ reason = "play" } = {}) {
    if (open) return open;
    const current = permission();
    if (current === "unsupported") return Promise.resolve("unsupported");
    if (current === "granted") {
        // iOS .alreadyEnabled: make sure this browser is still subscribed.
        try { void bridge?.ensureSubscribed?.(reason)?.catch?.(() => null); } catch (_) { /* Quiet by design. */ }
        return Promise.resolve("granted");
    }
    if (current === "denied") {
        if (!settingsPromptDue()) return Promise.resolve("denied");
        writeDeclinedAt();
        open = Promise.resolve(bridge.help?.({ message: SOFT_PROMPT_COPY.message }))
            .then((answer) => (answer === "granted" ? "granted" : "denied"), () => "denied")
            .finally(() => { open = null; });
        return open;
    }
    open = new Promise((resolve) => {
        let settled = false;
        let asking = false;
        const finish = (dialog, result) => {
            if (settled) return;
            settled = true;
            dialog.close();
            dialog.remove();
            resolve(result);
        };
        presentSheet({
            onContinue(dialog, button) {
                record("soft_accepted");
                let pending;
                try {
                    // The browser is asked inside this tap, before anything awaits.
                    pending = bridge.enable();
                } catch (_) {
                    finish(dialog, "dismissed");
                    return;
                }
                // While the browser asks, the words stay and the button goes,
                // so nothing behind its question points at its buttons.
                asking = true;
                button.disabled = true;
                Promise.resolve(pending).then((result) => {
                    const answer = result?.permission;
                    if (result?.prompted && answer === "granted") record("official_accepted");
                    if (result?.prompted && answer === "denied") record("official_declined");
                    finish(dialog, answer === "granted" ? "granted" : answer === "denied" ? "denied" : "dismissed");
                }, () => finish(dialog, "dismissed"));
            },
            onDismiss(dialog) {
                if (!asking) {
                    writeDeclinedAt();
                    record("soft_declined");
                }
                finish(dialog, "dismissed");
            },
        });
        record("soft_shown");
    }).finally(() => { open = null; });
    return open;
}
