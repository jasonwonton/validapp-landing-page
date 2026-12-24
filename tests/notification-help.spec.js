import { expect, test } from "@playwright/test";

// "Turn on notifications" (app/notification-help.js): the steps for the phone
// it is opened on, and what happens when the person comes back. The flows that
// open it from the app are in startup-session.spec.js.

const chrome = (version, extra = "") => `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) ${extra}Chrome/${version}.0.0.0 Mobile Safari/537.36`;
const UA = {
    iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1",
    iphoneHomeScreen: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
    iphoneChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0.7100.60 Mobile/15E148 Safari/604.1",
    mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15",
    macChrome: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
    windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
    samsung: chrome(136, "SamsungBrowser/29.0 "),
    firefox: "Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0",
    webview: "Mozilla/5.0 (Linux; Android 13; SM-S901B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/112.0.0.0 Mobile Safari/537.36",
};

test("each phone and computer is told apart by its own user agent", async ({ page }) => {
    await page.goto("/app/?demo=1");
    const cases = [
        ["iphone", { ua: UA.iphoneHomeScreen, touchPoints: 5, standalone: true }],
        ["iphone-safari", { ua: UA.iphone, touchPoints: 5 }],
        ["iphone-safari", { ua: UA.iphoneChrome, touchPoints: 5 }],
        // An iPad says it is a Mac.
        ["iphone", { ua: UA.mac, touchPoints: 5, standalone: true }],
        ["iphone-safari", { ua: UA.mac, touchPoints: 5 }],
        ["mac-safari", { ua: UA.mac, touchPoints: 0 }],
        ["computer", { ua: UA.macChrome, platform: "macOS" }],
        ["computer", { ua: UA.windows, platform: "Windows", touchPoints: 10 }],
        ["computer-app", { ua: UA.windows, platform: "Windows", standalone: true }],
        ["chrome", { ua: chrome(159), platform: "Android", touchPoints: 5, androidVersion: 16 }],
        ["chrome", { ua: chrome(154), platform: "Android", touchPoints: 5 }],
        ["chrome-old", { ua: chrome(153), platform: "Android", touchPoints: 5 }],
        ["android-app", { ua: chrome(159), platform: "Android", standalone: true, androidVersion: 16 }],
        ["android-app", { ua: chrome(159), platform: "Android", standalone: true, androidVersion: 13 }],
        // Not told the version: nearly every phone is on 13 or later.
        ["android-app", { ua: chrome(159), platform: "Android", standalone: true }],
        ["android-app-old", { ua: chrome(159), platform: "Android", standalone: true, androidVersion: 12 }],
        ["samsung", { ua: UA.samsung, platform: "Android", otherAndroid: true, touchPoints: 5 }],
        ["android-app", { ua: UA.samsung, platform: "Android", standalone: true, androidVersion: 12 }],
        ["android-other", { ua: UA.firefox, touchPoints: 5, otherAndroid: true }],
        ["chrome-old", { ua: UA.webview, touchPoints: 5 }],
    ];
    const places = await page.evaluate(async (cases) => {
        const { helpPlace } = await import("/app/notification-help.js");
        return cases.map(([, env]) => helpPlace(env));
    }, cases);
    expect(places).toEqual(cases.map(([place]) => place));
});

/** A page that says it is `device`, with the help open on it. */
async function openHelp(page, { ua, platform, touch = 5, standalone = false, android = null, otherAndroid = false, before = null, ...options } = {}) {
    await page.addInitScript(({ ua, platform, touch, standalone, android, before }) => {
        const set = (key, value) => Object.defineProperty(navigator, key, { configurable: true, get: () => value });
        set("userAgent", ua); set("maxTouchPoints", touch); set("standalone", standalone);
        set("userAgentData", platform ? { platform, brands: [], getHighEntropyValues: async () => ({ platformVersion: android }) } : undefined);
        window.__status = new EventTarget();
        navigator.permissions.query = async () => window.__status;
        if (before) localStorage.setItem("valid:notification-help:at", String(Date.now() - before));
    }, { ua, platform, touch, standalone, android, before });
    await page.goto("/app/?demo=1&signin=1");
    // The sign-in sheet opens a moment after the page: closed too early, it comes back on top.
    await expect(page.locator("#signInDialog")).toBeVisible();
    await page.evaluate(async ({ otherAndroid, options }) => {
        document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
        const { openNotificationHelpSheet } = await import("/app/notification-help.js");
        const calls = window.__help = { permission: options.permission || "denied", enables: 0, installs: 0, answer: null, error: options.error };
        void openNotificationHelpSheet({
            otherAndroid, quiet: options.quiet, message: options.message,
            notifications: {
                permission: () => calls.permission,
                install: () => { calls.installs++; },
                enable: async () => { calls.enables++; return calls.error ? { permission: "granted", subscribed: false, error: new Error("push service") } : { permission: "granted", subscribed: true }; },
            },
        }).then((answer) => { calls.answer = answer; });
    }, { otherAndroid, options });
}
const sheet = (page) => page.getByRole("dialog", { name: "Turn on notifications" });
const steps = (page) => sheet(page).locator(".notification-help-line").allTextContents();
const last = (page) => page.locator(".notification-help-last");
const allow = (page, how) => page.evaluate((how) => {
    window.__help.permission = "granted";
    if (how === "change") window.__status.dispatchEvent(new Event("change"));
    else (how === "focus" ? window : document).dispatchEvent(new Event(how));
}, how);

const TAB = { ua: chrome(159), platform: "Android", android: "16.0.0" };
const INSTALLED = { ...TAB, standalone: true };
const IPHONE = { ua: UA.iphoneHomeScreen, standalone: true };

for (const [name, device, expected, end] of [
    ["Chrome in a tab", TAB, ["Tap ⋮ next to the address, then Site controls.", "Tap Permissions, then Notifications.", "Turn them on."], "Then come back to Valid. Notifications turn on by themselves."],
    ["an older Chrome in a tab", { ...TAB, ua: chrome(150) }, ["Tap the icon left of the address.", "Tap Permissions, then Notifications.", "Turn them on."], "Then come back to Valid. Notifications turn on by themselves."],
    ["Chrome that kept its question to itself", { ...TAB, quiet: true, permission: "default" }, ["Tap ⋮ next to the address, then Site controls.", "Tap Permissions, then Subscribe."], "Then come back to Valid. Notifications turn on by themselves."],
    ["Valid installed from Chrome", INSTALLED, ["On your Home Screen, hold the Valid icon.", "Tap App info, then Notifications.", "Turn them on."], "Then close Valid and open it again."],
    ["Valid installed on Android 12", { ...INSTALLED, android: "12.0.0" }, ["Open localhost in Chrome.", "Tap ⋮ next to the address, then Site controls.", "Tap Permissions, then Notifications, and turn them on."], "Then come back to Valid. Notifications turn on by themselves."],
    ["an iPhone Home Screen", IPHONE, ["Open Settings, then tap Notifications.", "Tap Valid.", "Turn on Allow Notifications."], "Then come back to Valid. Notifications turn on by themselves."],
    ["Samsung Internet", { ...TAB, ua: UA.samsung, otherAndroid: true }, ["Tap ☰, then Settings.", "Tap Notifications, then Manage site notifications.", "Turn on localhost."], "Then come back to Valid. Notifications turn on by themselves."],
    ["another Android browser", { ua: UA.firefox, otherAndroid: true }, ["Open your browser’s Settings.", "Tap Site settings, then Notifications.", "Allow localhost."], "Then come back to Valid. Notifications turn on by themselves."],
    ["a computer", { ua: UA.windows, platform: "Windows", touch: 0 }, ["Click the icon left of the address.", "Turn on Notifications."], "Then come back to Valid. Notifications turn on by themselves."],
]) test(`${name}: only its own steps, and Got it closes them`, async ({ page }) => {
    await openHelp(page, device);
    await expect(sheet(page)).toBeVisible();
    // The drawn address is this page's own; a test server's is shown as Valid's.
    expect((await steps(page)).map((line) => line.replaceAll("\u00a0", " ").replaceAll("validapp.lol", "localhost"))).toEqual(expected);
    await expect(last(page)).toHaveText(end);
    if (device.standalone) {
        await expect(sheet(page)).toContainText("You don’t need to add Valid again.");
        if (device.android !== "12.0.0") await expect(sheet(page)).not.toContainText("address");
    }
    for (const word of ["browser settings", "Long-press", "→"]) await expect(sheet(page)).not.toContainText(word);
    // Fits without scrolling on a small phone, and the button fills the row.
    await page.setViewportSize({ width: 360, height: 640 });
    const button = sheet(page).getByRole("button", { name: "Got it" });
    await expect(button).toBeInViewport({ ratio: 1 });
    const [row, box] = await Promise.all([sheet(page).locator(".ui-sheet-actions").boundingBox(), button.boundingBox()]);
    // The main button's black drop takes the row's last 3 px.
    expect(Math.abs(row.width - box.width - 3)).toBeLessThan(1);
    expect(await sheet(page).evaluate((dialog) => dialog.scrollWidth - dialog.clientWidth)).toBe(0);
    await button.click();
    await expect(sheet(page)).toHaveCount(0);
    expect(await page.evaluate(() => [window.__help.enables, window.__help.answer])).toEqual([0, "denied"]);
});

test("Safari on an iPhone goes to Add to Home Screen, never to Settings", async ({ page }) => {
    await openHelp(page, { ua: UA.iphone });
    await expect.poll(() => page.evaluate(() => [window.__help.installs, window.__help.answer])).toEqual([1, "denied"]);
    await expect(sheet(page)).toHaveCount(0);
});

for (const how of ["change", "visibilitychange", "focus"]) test(`allowed (${how}): it finishes the sign-up once, says so and closes`, async ({ page }) => {
    await openHelp(page, TAB);
    await expect(sheet(page)).toBeVisible();
    await allow(page, how);
    await expect(page.locator(".notification-help h2")).toHaveText("Notifications are on");
    await expect(page.locator(".notification-help-steps")).toBeHidden();
    await allow(page, "focus");
    await expect(page.locator(".notification-help")).toHaveCount(0, { timeout: 5_000 });
    expect(await page.evaluate(() => [window.__help.enables, window.__help.answer])).toEqual([1, "granted"]);
});

test("back from Android's settings the page has no focus: it still says so and closes", async ({ page }) => {
    await openHelp(page, TAB);
    await expect(sheet(page)).toBeVisible();
    await page.evaluate(() => { document.hasFocus = () => false; });
    await allow(page, "visibilitychange");
    await expect(page.locator(".notification-help h2")).toHaveText("Notifications are on");
    await expect(page.locator(".notification-help")).toHaveCount(0, { timeout: 7_000 });
});

test("allowed, but the sign-up fails: it says so and closes", async ({ page }) => {
    await openHelp(page, { ...TAB, error: true });
    await expect(sheet(page)).toBeVisible();
    await allow(page, "change");
    await expect(page.locator(".notification-help h2")).toHaveText("Could not finish notification setup.");
    await expect(page.locator(".notification-help")).toHaveCount(0, { timeout: 5_000 });
});

/** Leaves for Settings and comes back with nothing changed. */
const comeBack = (page) => page.evaluate(() => {
    for (const hidden of [true, false]) {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
        document.dispatchEvent(new Event("visibilitychange"));
    }
});

test("back and still off: the steps stay, with what is left to try", async ({ page }) => {
    await openHelp(page, TAB);
    await expect(sheet(page)).toBeVisible();
    await comeBack(page);
    await expect(last(page)).toHaveText("Still off? Hold the Chrome icon, tap App info, and turn on Notifications.");
    expect(await steps(page)).toHaveLength(3);
    expect(await page.evaluate(() => window.__help.enables)).toBe(0);
});

test("installed, opened again and still off: Chrome's own switch is what is left", async ({ page }) => {
    await openHelp(page, { ...INSTALLED, before: 60_000 });
    await expect(last(page)).toHaveText("Still off? Do the same with the Chrome icon, and turn on validapp.lol there.");
});

test("installed from Samsung Internet, that line names Samsung Internet", async ({ page }) => {
    await openHelp(page, { ...INSTALLED, ua: UA.samsung, before: 60_000 });
    await expect(last(page)).toHaveText("Still off? Do the same with the Samsung Internet icon, and turn on validapp.lol there.");
});

test("back on an iPhone and still off: opening Valid again is what is left", async ({ page }) => {
    await openHelp(page, IPHONE);
    await expect(sheet(page)).toBeVisible();
    await comeBack(page);
    await expect(last(page)).toHaveText("Already on? Close Valid and open it again.");
});

test("the drawings are for the eye only, and every line reads on its own", async ({ page }) => {
    await openHelp(page, INSTALLED);
    await expect(sheet(page)).toBeVisible();
    expect(await sheet(page).locator(".notification-help-drawing:not([aria-hidden=true])").count()).toBe(0);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
});
