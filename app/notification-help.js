// "Turn on notifications": the one screen behind every button that turns them
// on once this phone or browser says no (the Feed and Chats cards, Settings,
// after a poll set, "You missed…", a profile's bell). It shows only the steps
// for what the person is on, each with a drawing of the thing to tap.
//
// No button here opens the settings, because a page can't: Android's own
// notification screen isn't open to links (no BROWSABLE category), and iPhone
// has no documented link either. Which switch decides, from Chromium 159:
// - Valid installed from Chrome on Android 13 or later: Android's switch for
//   Valid (WebApkServiceImplWrapper.checkNotificationPermission). Chrome reads
//   it when Valid starts (WebApkActivityCoordinator), so the last step is to
//   close Valid and open it again.
// - Installed on Android 12 or earlier, and in a Chrome tab: Chrome's switch
//   for the site.
// - With Chrome's own notifications off, every site is blocked, the installed
//   Valid included. That is the line for someone who comes back and it is
//   still off.
import { uiIcon } from "./ui-icons.js";

export const HELP_AT_KEY = "valid:notification-help:at";
const TRIED_MS = 24 * 60 * 60_000;
const DONE_MS = 1800;
// Back from Android's settings, Chrome gives the page no focus until it is tapped
// (seen on Android 15), and Site controls may still cover it: a little longer then.
const DONE_UNFOCUSED_MS = 4000;
/** Chrome 154 has "Site controls" in its ⋮ menu; from 158 it is the only way in. */
const SITE_CONTROLS_CHROME = 154;

/**
 * Where Valid is running: "iphone" (on the Home Screen, iPad too), "iphone-safari",
 * "android-app" and "android-app-old" (installed; old is Android 12 or earlier),
 * "chrome" and "chrome-old", "samsung", "android-other", "mac-safari",
 * "computer-app" or "computer".
 */
export function helpPlace({ ua = "", platform = "", touchPoints = 0, standalone = false, otherAndroid = false, androidVersion = null } = {}) {
    // An iPad calls itself a Mac; no Mac has a touch screen.
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return standalone ? "iphone" : "iphone-safari";
    if (platform === "Android" || /Android/i.test(ua)) {
        const samsung = /SamsungBrowser\//.test(ua);
        if (standalone) return !samsung && androidVersion !== null && androidVersion < 13 ? "android-app-old" : "android-app";
        if (samsung) return "samsung";
        if (otherAndroid) return "android-other";
        return Number(/Chrome\/(\d+)/.exec(ua)?.[1] || Infinity) >= SITE_CONTROLS_CHROME ? "chrome" : "chrome-old";
    }
    if (/Macintosh/.test(ua) && /Version\/[\d.]+ Safari\//.test(ua)) return "mac-safari";
    return standalone ? "computer-app" : "computer";
}

// The drawings: our own, plain versions of what is on the screen. `spot` rings what to tap.
const svg = (paths, fill = false) => `<svg viewBox="0 0 24 24"${fill ? ' class="is-filled"' : ""}>${paths}</svg>`;
const DOTS = svg('<circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/>', true);
const SLIDERS = svg('<circle cx="7" cy="7" r="2.6"/><path d="M12.5 7H21"/><circle cx="17" cy="17" r="2.6"/><path d="M3 17h8.5"/>');
const GEAR = svg('<path stroke-width="1.95" d="M9.25 4.82Q9.99 4.51 10.09 3.72L10.24 2.48Q10.34 1.68 11.14 1.68L12.86 1.68Q13.66 1.68 13.76 2.48L13.91 3.72Q14.01 4.51 14.75 4.82L15.13 4.98Q15.87 5.29 16.50 4.79L17.49 4.02Q18.12 3.53 18.68 4.09L19.91 5.32Q20.47 5.88 19.98 6.51L19.21 7.50Q18.71 8.13 19.02 8.87L19.18 9.25Q19.49 9.99 20.28 10.09L21.52 10.24Q22.32 10.34 22.32 11.14L22.32 12.86Q22.32 13.66 21.52 13.76L20.28 13.91Q19.49 14.01 19.18 14.75L19.02 15.13Q18.71 15.87 19.21 16.50L19.98 17.49Q20.47 18.12 19.91 18.68L18.68 19.91Q18.12 20.47 17.49 19.98L16.50 19.21Q15.87 18.71 15.13 19.02L14.75 19.18Q14.01 19.49 13.91 20.28L13.76 21.52Q13.66 22.32 12.86 22.32L11.14 22.32Q10.34 22.32 10.24 21.52L10.09 20.28Q9.99 19.49 9.25 19.18L8.87 19.02Q8.13 18.71 7.50 19.21L6.51 19.98Q5.88 20.47 5.32 19.91L4.09 18.68Q3.53 18.12 4.02 17.49L4.79 16.50Q5.29 15.87 4.98 15.13L4.82 14.75Q4.51 14.01 3.72 13.91L2.48 13.76Q1.68 13.66 1.68 12.86L1.68 11.14Q1.68 10.34 2.48 10.24L3.72 10.09Q4.51 9.99 4.82 9.25L4.98 8.87Q5.29 8.13 4.79 7.50L4.02 6.51Q3.53 5.88 4.09 5.32L5.32 4.09Q5.88 3.53 6.51 4.02L7.50 4.79Q8.13 5.29 8.87 4.98Z"/><circle cx="12" cy="12" r="3.05" stroke-width="1.95"/>');
const BARS = svg('<path d="M4 6.5h16M4 12h16M4 17.5h16"/>');
const INFO = svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.4v.2"/>');
const BELL = svg('<path d="M6 17V10.5a6 6 0 0 1 12 0V17l1.5 1.5h-15ZM10 21h4"/>');
const VALID = '<img src="../assets/pwa/icon-192.png" alt="" width="24" height="24" decoding="async">';
const SWITCH = '<i class="notification-help-switch"></i>';
const tile = (icon, label, { spot = false, end = "" } = {}) => `<span class="notification-help-tile${spot ? " is-spot" : ""}">${icon}<b>${label}</b>${end}</span>`;
const address = (spot = "") => `<span class="notification-help-address">${spot === "icon" ? `<i class="is-spot">${SLIDERS}</i>` : ""}<b>${siteName()}</b><i${spot === "menu" ? ' class="is-spot"' : ""}>${spot === "icon" ? "" : DOTS}</i></span>`;
const THEN = `<i class="notification-help-then">${uiIcon("next")}</i>`;
const switchRow = (label) => `<span class="notification-help-row">${label === "Valid" ? VALID : BELL}<b>${label}</b>${SWITCH}</span>`;

const siteName = () => (/^(localhost|127\.|\[)/.test(location.hostname) ? "validapp.lol" : location.hostname.replace(/^www\./, ""));

/** The steps for one place: [line, drawing, small line]. `quiet`: the browser was asked and showed nothing. */
function stepsFor(place, { quiet = false } = {}) {
    const turnOn = ["Turn them on.", switchRow("Notifications")];
    const permissions = ["Tap <strong>Permissions</strong>, then <strong>Notifications</strong>.", tile(SLIDERS, "Permissions") + THEN + tile(BELL, "Notifications", { spot: true })];
    const siteControls = ["Tap <strong>⋮</strong> next to the address, then <strong>Site&nbsp;controls</strong>.", address("menu") + THEN + tile(SLIDERS, "Site controls", { spot: true })];
    const siteIcon = ["Tap the icon left of the address.", address("icon")];
    switch (place) {
        case "iphone": return [
            ["Open <strong>Settings</strong>, then tap <strong>Notifications</strong>.", tile(GEAR, "Settings") + THEN + tile(BELL, "Notifications", { spot: true })],
            ["Tap <strong>Valid</strong>.", `<span class="notification-help-row is-spot">${VALID}<b>Valid<small>Off</small></b>${uiIcon("next")}</span>`],
            ["Turn on <strong>Allow Notifications</strong>.", switchRow("Allow Notifications")],
        ];
        case "android-app": return [
            ["On your Home Screen, hold the <strong>Valid</strong>&nbsp;icon.", `<span class="notification-help-hold">${VALID}<b>Valid</b></span>`],
            ["Tap <strong>App&nbsp;info</strong>, then <strong>Notifications</strong>.", tile(INFO, "App info", { spot: true }) + THEN + tile(BELL, "Notifications", { spot: true })],
            turnOn,
        ];
        case "android-app-old": return [
            [`Open <strong>${siteName()}</strong> in Chrome.`, address()],
            siteControls,
            ["Tap <strong>Permissions</strong>, then <strong>Notifications</strong>, and turn them on.", permissions[1]],
        ];
        case "chrome": return quiet
            ? [siteControls, ["Tap <strong>Permissions</strong>, then <strong>Subscribe</strong>.", tile(SLIDERS, "Permissions") + THEN + tile(BELL, "Subscribe", { spot: true })]]
            : [siteControls, [...permissions, "See <strong>Subscribe</strong>? Tap that instead."], turnOn];
        case "chrome-old": return [siteIcon, permissions, turnOn];
        case "samsung": return [
            ["Tap <strong>☰</strong>, then <strong>Settings</strong>.", tile(BARS, "", { spot: true }) + THEN + tile(GEAR, "Settings", { spot: true })],
            ["Tap <strong>Notifications</strong>, then <strong>Manage site notifications</strong>.", tile(BELL, "Notifications", { spot: true })],
            [`Turn on <strong>${siteName()}</strong>.`, switchRow(siteName())],
        ];
        case "android-other": return [
            ["Open your browser’s <strong>Settings</strong>.", tile(DOTS, "", { spot: true }) + THEN + tile(GEAR, "Settings", { spot: true })],
            ["Tap <strong>Site settings</strong>, then <strong>Notifications</strong>.", tile(SLIDERS, "Site settings") + THEN + tile(BELL, "Notifications", { spot: true })],
            [`Allow <strong>${siteName()}</strong>.`, switchRow(siteName())],
        ];
        case "mac-safari": return [
            ["At the top of your screen, click <strong>Safari</strong>, then <strong>Settings</strong>.", tile("", "Safari") + THEN + tile(GEAR, "Settings", { spot: true })],
            ["Click <strong>Websites</strong>, then <strong>Notifications</strong>.", tile("", "Websites") + THEN + tile(BELL, "Notifications", { spot: true })],
            [`Set <strong>${siteName()}</strong> to <strong>Allow</strong>.`, `<span class="notification-help-row"><b>${siteName()}</b>${tile("", "Allow", { spot: true })}</span>`],
        ];
        case "computer-app": return [
            ["Click <strong>⋮</strong> at the top, then <strong>App&nbsp;info</strong>.", tile(DOTS, "", { spot: true }) + THEN + tile(INFO, "App info", { spot: true })],
            ["Turn on <strong>Notifications</strong>.", switchRow("Notifications")],
        ];
        default: return [
            ["Click the icon left of the address.", address("icon")],
            ["Turn on <strong>Notifications</strong>.", switchRow("Notifications")],
        ];
    }
}

const INSTALLED = ["iphone", "android-app", "android-app-old"];
const THEN_RETURN = "Then come back to Valid. Notifications turn on by themselves.";
const THEN_REOPEN = "Then close Valid and open it again.";

/** The line under the steps: what to do next, or what is left when they come back and it is still off. */
function lastLine(place, { returned = false, tried = false } = {}) {
    // A Valid that Chrome added as a shortcut has its switch there too, named after the site.
    if (place === "android-app") return tried ? `Still off? Do the same with the <strong>${/SamsungBrowser\//.test(navigator.userAgent) ? "Samsung Internet" : "Chrome"}</strong> icon, and turn on <strong>${siteName()}</strong> there.` : THEN_REOPEN;
    if (returned && place === "iphone") return "Already on? Close Valid and open it again.";
    if (returned && /^chrome|^android-app-old/.test(place)) return "Still off? Hold the <strong>Chrome</strong> icon, tap <strong>App&nbsp;info</strong>, and turn on <strong>Notifications</strong>.";
    return THEN_RETURN;
}

let stylesheet = null;
function ensureStylesheet() {
    return stylesheet ||= new Promise((resolve) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL("./notification-help.css", import.meta.url).href;
        link.onload = link.onerror = () => resolve();
        document.head.append(link);
    });
}

// Chrome's user agent says Android 10 on every phone; the real version is asked for.
let androidVersionRead = null;
function androidVersion() {
    return androidVersionRead ||= Promise.race([
        Promise.resolve(navigator.userAgentData?.getHighEntropyValues?.(["platformVersion"])),
        new Promise((resolve) => setTimeout(resolve, 400)),
    ]).then((values) => Number.parseInt(values?.platformVersion, 10) || null, () => null);
}

async function currentPlace(otherAndroid) {
    return helpPlace({
        ua: navigator.userAgent,
        platform: navigator.userAgentData?.platform,
        touchPoints: navigator.maxTouchPoints,
        standalone: matchMedia("(display-mode: standalone)").matches || navigator.standalone === true,
        otherAndroid,
        androidVersion: await androidVersion(),
    });
}

function readHelpAt() {
    try { return Number(localStorage.getItem(HELP_AT_KEY)) || 0; } catch (_) { return 0; }
}

let open = null;

/**
 * Shows the steps. Resolves when the screen closes: "granted" once notifications
 * are on, else "denied".
 * `notifications`: app.js's bridge, permission() and enable() (asks nothing when
 *   the answer is already yes).
 * `quiet`: the browser was asked and showed nothing.
 * `message`: a line above the steps.
 */
export function openNotificationHelpSheet(options = {}) {
    open ||= present(options).finally(() => { open = null; });
    return open;
}

async function present({ notifications, quiet = false, otherAndroid = false, message = "" }) {
    const [place] = await Promise.all([currentPlace(otherAndroid), ensureStylesheet()]);
    // Safari on an iPhone has no notifications: they start with Add to Home Screen.
    if (place === "iphone-safari") { notifications?.install?.(); return "denied"; }
    // They had the steps before, opened Valid again, and it is still off.
    const now = Date.now();
    const triedAt = readHelpAt();
    const tried = triedAt > 0 && triedAt < performance.timeOrigin && now - triedAt < TRIED_MS;
    try { localStorage.setItem(HELP_AT_KEY, String(now)); } catch (_) { /* The next visit starts from the first steps. */ }

    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet notification-help";
    dialog.dataset.testid = "notificationHelp";
    dialog.dataset.place = place;
    dialog.setAttribute("aria-labelledby", "notificationHelpTitle");
    const intro = message || (INSTALLED.includes(place) ? "You don’t need to add Valid again." : "");
    dialog.innerHTML = `<form method="dialog" class="ui-sheet-content">
        <span class="ui-sheet-grabber" aria-hidden="true"></span>
        <h2 id="notificationHelpTitle" tabindex="-1">Turn on notifications</h2>
        ${intro ? `<p class="ui-sheet-message">${intro}</p>` : ""}
        <ol class="notification-help-steps">${stepsFor(place, { quiet }).map(([line, drawing, small]) => `<li>
            <span class="notification-help-line">${line}</span>
            <span class="notification-help-drawing" aria-hidden="true">${drawing}</span>
            ${small ? `<small>${small}</small>` : ""}
        </li>`).join("")}</ol>
        <p class="notification-help-last" role="status">${lastLine(place, { tried })}</p>
        <div class="ui-sheet-actions"><button class="primary-button" type="submit">Got it</button></div>
    </form>`;

    return new Promise((resolve) => {
        const leaving = new AbortController();
        const { signal } = leaving;
        const allowed = () => { try { return notifications?.permission?.() === "granted"; } catch (_) { return false; } };
        let on = false;
        let away = false;

        // Allowed at last: finish the sign-up quietly, say so, and close.
        const check = () => {
            if (on || !dialog.open) return;
            if (!allowed()) {
                if (away && !document.hidden) dialog.querySelector(".notification-help-last").innerHTML = lastLine(place, { returned: true, tried });
                return;
            }
            on = true;
            dialog.classList.add("is-on");
            const title = dialog.querySelector("h2");
            title.textContent = "Finishing setup…";
            Promise.resolve(notifications.enable()).then((result) => {
                title.textContent = result?.error ? "Could not finish notification setup." : "Notifications are on";
                setTimeout(() => dialog.close(), document.hasFocus() ? DONE_MS : DONE_UNFOCUSED_MS);
            }, () => dialog.close());
        };
        document.addEventListener("visibilitychange", () => { away ||= document.hidden; check(); }, { signal });
        window.addEventListener("focus", check, { signal });
        void Promise.resolve(navigator.permissions?.query?.({ name: "notifications" }))
            .then((status) => status?.addEventListener?.("change", check, { signal }), () => null);
        window.addEventListener("valid:signed-out", () => dialog.close(), { signal });

        dialog.addEventListener("click", (event) => { if (on || event.target === dialog) dialog.close(); });
        dialog.addEventListener("close", () => {
            leaving.abort();
            dialog.remove();
            resolve(on ? "granted" : "denied");
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector("h2").focus({ preventScroll: true });
        check();
    });
}
