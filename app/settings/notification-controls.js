// Settings → Notifications with the server's fine controls
// (NotificationSettingsSheet.swift, FineNotificationControls.swift,
// NotificationCategories.swift, NotificationCategoriesStore.saveControl).
// When GET /notification-preferences sends `controls`, the iPhone shows the
// Pause card (Pause all, Quiet hours), eleven switches in four cards and a
// "Who can notify you" picker under Likes and under Comments; every change is
// one PUT /notification-preferences/controls, nothing moves until the server
// answers, and the sheet is off while it saves. Without `controls` (the
// server's kill switch) the four legacy switches in app.js stay.

import { uiIcon } from "../ui-icons-more.js";
import { actionSheet } from "../safety/action-sheet.js";

// NotificationCategory: titles, subtitles and SF Symbols (drawn here).
export const FINE_CATEGORIES = {
    votes: { title: "Votes", subtitle: "When someone picks you or reveals you", icon: uiIcon("tap-filled")},
    chats: { title: "Chats", subtitle: "Messages, Mementos and chat invites", icon: uiIcon("chat-pair-filled")},
    for_you_messages: { title: "For You messages", subtitle: "Messages on your For You profiles", icon: uiIcon("message-fill")},
    likes: { title: "Likes", subtitle: "Likes and reactions", icon: uiIcon("heart-filled")},
    comments: { title: "Comments and mentions", subtitle: "Replies, tags and mentions", icon: uiIcon("at")},
    followers: { title: "Followers", subtitle: "Follows and friend requests", icon: uiIcon("person-2-fill")},
    plans: { title: "Plans and hangouts", subtitle: "Invites, changes and reminders", icon: uiIcon("calendar")},
    streaks: { title: "Streaks and Mementos", subtitle: "Streak reminders and Memento time", icon: uiIcon("fire")},
    tips: { title: "Tips and updates", subtitle: "Updates from Valid", icon: uiIcon("bell-filled")},
    following: { title: "Following", subtitle: "New posts from public accounts you follow", icon: uiIcon("person-circle-check")},
    for_you_posts: { title: "For You posts", subtitle: "Posts from your school, friends and people you follow", icon: uiIcon("play-box")},
};

// NotificationCategory.fineGroups and fineOrder.
export const FINE_GROUPS = [
    ["votes", "chats", "for_you_messages"], ["likes", "comments", "followers"],
    ["plans", "streaks", "tips"], ["following", "for_you_posts"],
];
export const FINE_ORDER = FINE_GROUPS.flat();
const AUDIENCE_CATEGORIES = new Set(["likes", "comments"]);
// NotificationAudience.
export const AUDIENCES = [["everyone", "Everyone"], ["following", "People I follow"], ["off", "Off"]];
const SAVE_FAILURE = "Couldn't save that. Please try again.";

/** This module's stylesheet, loaded with it so it never joins the startup shell. */
function ensureStylesheet() {
    if (document.querySelector("link[data-settings-styles]")) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.settingsStyles = "";
    document.head.append(link);
}

/** `controls` from a /notification-preferences answer, or null (the legacy sheet). */
export function fineControlsFrom(response) {
    const controls = response?.controls;
    if (!controls || typeof controls !== "object") return null;
    const pause = Number(controls.pause_until);
    const quiet = controls.quiet;
    return {
        switches: { ...(controls.switches || {}) },
        who: { ...(controls.who || {}) },
        pauseUntil: Number.isFinite(pause) && pause > 0 ? pause : null,
        quiet: quiet && Number.isInteger(quiet.start) && Number.isInteger(quiet.end)
            ? { start: quiet.start, end: quiet.end, zone: String(quiet.zone || "") } : null,
    };
}

export function isOn(controls, key) {
    return controls.switches[key] !== false;
}

// FineNotificationControls.audience: Off when the switch is off.
export function audience(controls, key) {
    return controls.switches[key] === false ? "off" : controls.who[key] || "everyone";
}

// NotificationCategories.summary over the fine order.
export function fineSummary(controls) {
    const on = FINE_ORDER.filter((key) => isOn(controls, key));
    if (on.length === FINE_ORDER.length) return "All on";
    if (!on.length) return "All off";
    return on.map((key) => FINE_CATEGORIES[key].title).join(", ");
}

// NotificationControlChange.body().
export function controlBody(change) {
    switch (change.kind) {
        case "toggle": return { switches: { [change.key]: change.on } };
        case "audience": return { who: { [change.key]: change.who } };
        case "pause": return { pause_until: change.until ? change.until.toISOString() : null };
        case "quiet": return { quiet: change.hours ? { start: change.hours.start, end: change.hours.end, zone: change.hours.zone } : null };
        default: throw new Error("Unknown control change");
    }
}

// NotificationControlChange.tomorrowMorning: 7 AM tomorrow, local time.
export function tomorrowMorning(now = new Date()) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 7, 0, 0, 0);
    return Number.isNaN(date.getTime()) ? null : date;
}

function timeOfDay(minutes) {
    const date = new Date();
    date.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
    return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

// "Paused until Dec 17, 2026 at 3:45 PM" (`.abbreviated` date, `.shortened` time).
export function pausedUntilText(seconds) {
    const date = new Date(seconds * 1000);
    const day = date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    return `Paused until ${day} at ${time}`;
}

export function quietRangeText(quiet) {
    return `${timeOfDay(quiet.start)} – ${timeOfDay(quiet.end)}`;
}

function localZone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
}

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

function minutesFromInput(value) {
    const match = /^(\d{1,2}):(\d{2})/.exec(String(value || ""));
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function inputFromMinutes(minutes) {
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

// NotificationQuietEditor: "Quiet hours", Start, End and Save (off while the
// two are equal); 10 PM to 7 AM when there are none yet. Closing it any other
// way saves nothing. Resolves the hours, or null.
export function quietHoursEditor(hours) {
    const current = hours || { start: 22 * 60, end: 7 * 60 };
    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet settings-quiet-editor";
    dialog.setAttribute("aria-labelledby", "settingsQuietTitle");
    dialog.innerHTML = `<form method="dialog" class="settings-quiet-content">
        <span class="ui-sheet-grabber" aria-hidden="true"></span>
        <h2 id="settingsQuietTitle">Quiet hours</h2>
        <label class="settings-quiet-row"><span>Start</span><input type="time" name="start" required value="${inputFromMinutes(current.start)}"></label>
        <label class="settings-quiet-row"><span>End</span><input type="time" name="end" required value="${inputFromMinutes(current.end)}"></label>
        <button class="primary-button" type="submit" value="save">Save</button>
    </form>`;
    const previousFocus = document.activeElement;
    return new Promise((resolve) => {
        const form = dialog.querySelector("form");
        const save = form.querySelector("button[type=submit]");
        const read = () => ({ start: minutesFromInput(form.elements.start.value), end: minutesFromInput(form.elements.end.value) });
        const sync = () => {
            const { start, end } = read();
            save.disabled = start === null || end === null || start === end;
        };
        form.addEventListener("input", sync);
        let result = null;
        form.addEventListener("submit", (event) => {
            event.preventDefault();
            if (save.disabled) return;
            const { start, end } = read();
            result = { start, end, zone: localZone() };
            dialog.close();
        });
        dialog.addEventListener("click", (event) => {
            if (event.target !== dialog) return;
            const box = dialog.getBoundingClientRect();
            if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
        });
        dialog.addEventListener("close", () => {
            dialog.remove();
            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
            resolve(result);
        }, { once: true });
        sync();
        document.body.append(dialog);
        dialog.showModal();
    });
}

/**
 * The fine-controls part of the Notifications sheet, one account at a time.
 * @param {{ api: { request(path: string, options?: object): Promise<any> }, userId: () => string|null,
 *   reload: () => void, failed: (message: string) => void, changed: () => void }} deps
 */
export function createFineNotificationControls(deps) {
    let userId = null;
    let controls = null;
    let saving = false;
    let editingQuiet = false;
    let container = null;
    let timer = null;

    const current = () => (userId && userId === deps.userId() ? controls : null);

    function receive(owner, response) {
        if (owner !== userId) { userId = owner; saving = false; editingQuiet = false; }
        controls = fineControlsFrom(response);
        deps.changed();
    }

    function forget() {
        userId = null;
        controls = null;
        saving = false;
        editingQuiet = false;
        clearInterval(timer);
        timer = null;
        container?.replaceChildren();
    }

    async function save(change) {
        const owner = deps.userId();
        if (!current() || saving || owner !== userId) return;
        saving = true;
        deps.changed();
        try {
            const response = await deps.api.request("/notification-preferences/controls", {
                method: "PUT",
                body: JSON.stringify(controlBody(change)),
            });
            if (owner !== userId || deps.userId() !== owner) return;
            saving = false;
            receive(owner, response);
        } catch {
            if (owner !== userId || deps.userId() !== owner) return;
            saving = false;
            deps.failed(SAVE_FAILURE);
            deps.changed();
            deps.reload();
        }
    }

    async function pickPause() {
        const choice = await actionSheet({
            title: "Pause all",
            actions: [
                { value: "1", label: "1 hour" },
                { value: "8", label: "8 hours" },
                { value: "morning", label: "Until 7 AM tomorrow" },
                { value: "resume", label: "Resume notifications" },
            ],
        });
        if (!choice) return;
        if (choice === "resume") return save({ kind: "pause", until: null });
        if (choice === "morning") {
            const until = tomorrowMorning();
            if (until) await save({ kind: "pause", until });
            return;
        }
        return save({ kind: "pause", until: new Date(Date.now() + Number(choice) * 3_600_000) });
    }

    async function editQuiet() {
        const value = current();
        if (!value || saving) return;
        editingQuiet = true;
        deps.changed();
        const hours = await quietHoursEditor(value.quiet);
        editingQuiet = false;
        deps.changed();
        if (hours) await save({ kind: "quiet", hours });
    }

    function onClick(event) {
        const value = current();
        if (!value || saving) return;
        const toggle = event.target.closest("[data-fine-category]");
        if (toggle) return void save({ kind: "toggle", key: toggle.dataset.fineCategory, on: !isOn(value, toggle.dataset.fineCategory) });
        const who = event.target.closest("[data-fine-audience]");
        if (who) {
            const key = who.dataset.fineAudienceFor;
            if (audience(value, key) !== who.dataset.fineAudience) void save({ kind: "audience", key, who: who.dataset.fineAudience });
            return;
        }
        if (event.target.closest("[data-fine-pause]")) return void pickPause();
        const quietSwitch = event.target.closest("[data-fine-quiet-switch]");
        if (quietSwitch) {
            if (value.quiet) void save({ kind: "quiet", hours: null });
            else void editQuiet();
            return;
        }
        if (event.target.closest("[data-fine-quiet-edit]")) void editQuiet();
    }

    function rowHTML(key, value) {
        const category = FINE_CATEGORIES[key];
        const on = isOn(value, key);
        const row = `<button class="notification-category-row${on ? " on" : ""}" type="button" role="switch" aria-checked="${on}" data-fine-category="${key}" aria-label="${escapeHTML(category.title)}" aria-describedby="fineCategory-${key}">
            <span class="notification-category-icon" aria-hidden="true">${category.icon}</span>
            <span><strong>${escapeHTML(category.title)}</strong><small id="fineCategory-${key}">${escapeHTML(category.subtitle)}</small></span>
            <span class="settings-switch" aria-hidden="true"><span></span></span>
        </button>`;
        if (!AUDIENCE_CATEGORIES.has(key)) return row;
        const chosen = audience(value, key);
        return `${row}<div class="settings-audience-picker" role="radiogroup" aria-label="Who can notify you">${AUDIENCES.map(([who, label]) => `<button type="button" role="radio" aria-checked="${chosen === who}" class="${chosen === who ? "active" : ""}" data-fine-audience="${who}" data-fine-audience-for="${key}">${label}</button>`).join("")}</div>`;
    }

    function render(host, { dimmed = false } = {}) {
        const value = current();
        if (!value) {
            if (container) container.hidden = true;
            clearInterval(timer);
            timer = null;
            return false;
        }
        if (!container || !container.isConnected) {
            ensureStylesheet();
            container = document.createElement("div");
            container.className = "settings-fine-controls";
            container.addEventListener("click", onClick);
            host.before(container);
        }
        container.hidden = false;
        const pausedLine = value.pauseUntil && value.pauseUntil * 1000 > Date.now()
            ? `<p class="settings-pause-until">${escapeHTML(pausedUntilText(value.pauseUntil))}</p>` : "";
        const quietOn = Boolean(value.quiet) || editingQuiet;
        container.innerHTML = `<section class="settings-pause-card${saving ? " saving" : ""}" aria-label="Pause all and Quiet hours">
                <button class="settings-pause-button" type="button" data-fine-pause><span aria-hidden="true">${uiIcon("bell-slash")}</span>Pause all</button>
                ${pausedLine}
                <hr>
                <button class="settings-quiet-switch${quietOn ? " on" : ""}" type="button" role="switch" aria-checked="${quietOn}" data-fine-quiet-switch><span>Quiet hours</span><span class="settings-switch" aria-hidden="true"><span></span></span></button>
                ${value.quiet ? `<button class="settings-quiet-range" type="button" data-fine-quiet-edit aria-label="Edit quiet hours">${escapeHTML(quietRangeText(value.quiet))}</button>` : ""}
            </section>
            ${FINE_GROUPS.map((group) => `<div class="notification-category-card${dimmed ? " dimmed" : ""}" role="group" aria-label="Notification types">${group.map((key) => rowHTML(key, value)).join("")}</div>`).join("")}`;
        for (const button of container.querySelectorAll("button")) button.disabled = saving;
        // "Paused until" disappears when the pause ends (TimelineView, each minute).
        if (!timer && value.pauseUntil) timer = setInterval(() => { if (current()) deps.changed(); else { clearInterval(timer); timer = null; } }, 60_000);
        return true;
    }

    return {
        receive, forget, render, save,
        active: () => Boolean(current()),
        summary: () => (current() ? fineSummary(current()) : null),
        get saving() { return saving; },
    };
}
