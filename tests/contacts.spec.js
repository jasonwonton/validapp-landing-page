import { expect, test } from "@playwright/test";

// Contacts on the web (app/contacts/): the one Choose Friends flow, the
// Contacts screen and the Chrome card. Every state has a demo flag
// (?webcontacts=, app/contacts/demo.js).

async function signIn(page, webcontacts, extra = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&webcontacts=${webcontacts}${extra}`);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.locator("#appView")).toBeVisible();
}

async function openContacts(page) {
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#findContactsButton").click();
    const screen = page.getByRole("dialog", { name: "Contacts" });
    await expect(screen).toBeVisible();
    return screen;
}

test("Choose Friends: names at once, then Add and Invite, and everyone is in the app without a reload", async ({ page }) => {
    await signIn(page, "web");
    const screen = await openContacts(page);
    await expect(screen.getByRole("button", { name: "Choose Friends" })).toBeVisible();
    // Nothing to show or hide yet, so no switch.
    await expect(screen.getByRole("switch")).toHaveCount(0);
    await screen.getByRole("button", { name: "Choose Friends" }).click();
    const sheet = page.locator("#contactsSheet");
    await expect(sheet.getByRole("heading", { name: "Find your friends" })).toBeVisible();
    await expect(sheet).not.toContainText("text them");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();

    await expect(sheet.getByRole("heading", { name: "Friends Selected!" })).toBeVisible();
    await expect(sheet.getByRole("heading", { name: "Friends on Valid (3)" })).toBeVisible();
    await expect(sheet.getByRole("heading", { name: "Invite Friends" })).toBeVisible();
    // No number is in the page.
    expect(await sheet.innerHTML()).not.toMatch(/555-?01/);

    // The iPhone's Add rules: not a friend, already one, one who asked first.
    const row = (name) => sheet.getByRole("listitem").filter({ hasText: name });
    await expect(row("Noah Williams")).toContainText("Friends");
    await expect(row("Ava Patel").getByRole("button", { name: "Add back Ava Patel" })).toBeVisible();
    await row("Lena Ortiz").getByRole("button", { name: /^Add/ }).click();
    await expect(row("Lena Ortiz")).toContainText("Requested");

    // Messages to that person with the tracked link; the person sends it.
    await row("Zara Novak").getByRole("button", { name: "Invite Zara Novak" }).click();
    await expect(row("Zara Novak")).toContainText("Invited");
    const opened = await page.evaluate(() => window.__validOpenedMessages);
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatch(/^sms:\+14155550123\?&body=https%3A%2F%2Fvalidapp\.lol%2Finvite%2F/);
    await expect.poll(() => page.evaluate(() => window.__validDemoInviteSends?.length)).toBe(1);

    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(screen.getByRole("tab", { name: "Not on Valid (3)" })).toBeVisible();
    await expect(screen.getByRole("tab", { name: "On Valid (3)", exact: true })).toBeVisible();
    await expect(screen.getByRole("switch", { name: "Show all my contacts" })).toHaveAttribute("aria-checked", "true");

    // Explained once: the next tap goes straight to the picker.
    await page.evaluate(() => { window.__demoPickedContacts = [{ name: ["Casey Demo"], tel: ["4155550112"] }]; });
    await screen.getByRole("button", { name: "Choose More Friends" }).click();
    await expect(sheet.getByText("Casey Demo")).toBeVisible();
    await expect(sheet.getByRole("heading", { name: "Find your friends" })).toHaveCount(0);
    // Android Back closes the sheet, then the screen.
    await page.goBack();
    await expect(sheet).toHaveCount(0);
    await expect(screen).toBeVisible();
    await page.goBack();
    await expect(screen).toBeHidden();
    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
    expect(kept).not.toMatch(/555-?01/);

    // Who was invited is remembered for this account only.
    const invited = (count) => page.waitForFunction((count) => Object.keys(localStorage).filter((key) => key.startsWith("valid:play:suggested-invites:")).length === count, count, { timeout: 5000 });
    await invited(1);
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await invited(0);
    // Signing out reloads to the sign-in screen: closing the page mid-way hangs the run.
    await page.waitForURL(/\/app\/\?signin=1$/);
});

test("a failed upload keeps the picks with one Try again", async ({ page }) => {
    await signIn(page, "fail");
    const screen = await openContacts(page);
    await screen.getByRole("button", { name: "Choose Friends" }).click();
    const sheet = page.locator("#contactsSheet");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();
    await expect(sheet.getByText("Your contacts didn't sync. Check your connection and try again.")).toBeVisible();
    await expect(sheet.getByText("Zara Novak")).toBeVisible();
    await expect(sheet.getByRole("heading", { name: "Invite Friends" })).toHaveCount(0);
    await sheet.getByRole("button", { name: "Try again" }).click();
    await expect(sheet.getByRole("heading", { name: "Friends on Valid (3)" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("a server that says nothing about the picks is never read as nobody on Valid", async ({ page }) => {
    await signIn(page, "old");
    const screen = await openContacts(page);
    await expect(screen.getByRole("switch")).toHaveCount(0);
    await screen.getByRole("button", { name: "Choose Friends" }).click();
    const sheet = page.locator("#contactsSheet");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();
    await expect(sheet.getByRole("button", { name: "Invite Lena Ortiz" })).toBeVisible();
    await expect(sheet).not.toContainText("on Valid");
});

test("somebody the server leaves out looks exactly like somebody who isn't on Valid", async ({ page }) => {
    await signIn(page, "web");
    const screen = await openContacts(page);
    // Sol is uploaded and never listed. Zara is listed, with mutuals and votes.
    await page.evaluate(() => {
        window.__demoPickedContacts = [["Lena Ortiz", 120], ["Sol Reyes", 126], ["Zara Novak", 123], ["Theo Lindqvist", 124]].map(([name, last]) => ({ name: [name], tel: [`4155550${last}`] }));
    });
    await screen.getByRole("button", { name: "Choose Friends" }).click();
    const sheet = page.locator("#contactsSheet");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();
    const others = sheet.getByRole("region", { name: "Invite Friends" }).getByRole("listitem");
    await expect(others.locator("strong")).toHaveText(["Sol Reyes", "Zara Novak", "Theo Lindqvist"]);
    await expect(sheet.getByRole("region")).toHaveCount(2);
    const rows = () => others.evaluateAll((items) => items.map((item) => item.outerHTML
        .replaceAll(item.querySelector("strong").textContent, "NAME").replace(/pick-\d+/g, "ID").replace(/>[A-Z]{2}</, ">AB<")));
    expect(new Set(await rows()).size).toBe(1);
    for (const name of ["Sol Reyes", "Zara Novak", "Theo Lindqvist"]) {
        await sheet.getByRole("button", { name: `Invite ${name}` }).click();
        await expect(others.filter({ hasText: name })).toContainText("Invited");
    }
    expect(new Set(await rows()).size).toBe(1);
});

test("with the switch off only the picks show, everyone with it on, nobody after it is turned off", async ({ page }) => {
    await signIn(page, "iphone");
    const screen = await openContacts(page);
    const toggle = screen.getByRole("switch", { name: "Show all my contacts" });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(screen.getByRole("tab", { name: "Not on Valid (1)" })).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(screen.getByRole("tab", { name: "Not on Valid (61)" })).toBeVisible();
    await toggle.click();
    const confirm = page.getByRole("dialog", { name: "Turn this off?" });
    await expect(confirm).toContainText("This empties your contacts on the web, including the friends you picked.");
    await confirm.getByRole("button", { name: "Turn off" }).click();
    await expect(screen.getByRole("button", { name: "Choose Friends" })).toBeVisible();
    await expect(screen.getByRole("tab")).toHaveCount(0);
    // It can be turned back on, now or on the next visit.
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await page.goBack();
    await expect(screen).toBeHidden();
    await page.locator("#findContactsButton").click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await toggle.click();
    await expect(screen.getByRole("tab", { name: "Not on Valid (61)" })).toBeVisible();
});

test("a saved switch stays saved when the list can't be read after it", async ({ page }) => {
    await signIn(page, "iphone-on");
    const screen = await openContacts(page);
    const toggle = screen.getByRole("switch", { name: "Show all my contacts" });
    await expect(screen.getByRole("tab", { name: "Not on Valid (61)" })).toBeVisible();
    await page.evaluate(() => {
        window.__demoContactsReadError = true;
        window.addEventListener("valid:contacts-changed", () => { window.contactsChanged = true; });
    });
    await toggle.click();
    await page.getByRole("button", { name: "Turn off" }).click();
    // Everybody goes at once, here and in Play, invites, New Chat and Send To.
    await expect(screen.getByRole("tab")).toHaveCount(0);
    await expect(screen.getByRole("button", { name: "Choose Friends" })).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(screen).not.toContainText("save your change");
    expect(await page.evaluate(() => window.contactsChanged)).toBe(true);

    await toggle.click();
    await expect(screen.getByText("Couldn't load your contacts.")).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(screen).not.toContainText("save your change");
    await page.evaluate(() => { window.__demoContactsReadError = false; });
    await screen.getByRole("button", { name: "Try again" }).click();
    await expect(screen.getByRole("tab", { name: "Not on Valid (61)" })).toBeVisible();

    // A save that fails says so, and nothing moves.
    await page.evaluate(() => { window.__demoContactSettingsError = true; });
    await toggle.click();
    await page.getByRole("button", { name: "Turn off" }).click();
    await expect(screen).toContainText("save your change");
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(screen.getByRole("tab", { name: "Not on Valid (61)" })).toBeVisible();
});

test("turning the switch off stops an upload, and nobody in it comes back as picked", async ({ page }) => {
    await signIn(page, "iphone-on");
    const screen = await openContacts(page);
    // 300 people: two requests. The first is held open while the switch goes off.
    await page.evaluate(() => {
        window.uploads = 0;
        const held = new Promise((resolve) => { window.finishUpload = resolve; });
        window.__demoContactsUpload = () => { window.uploads += 1; return held; };
        window.__demoPickedContacts = ["415", "510", "650"].flatMap((area) => Array.from({ length: 100 }, (_, index) => ({ name: ["Riley Demo"], tel: [`${area}55501${String(index).padStart(2, "0")}`] })));
    });
    await screen.getByRole("button", { name: "Choose More Friends" }).click();
    const sheet = page.locator("#contactsSheet");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();
    await expect.poll(() => page.evaluate(() => window.uploads)).toBe(1);
    await sheet.getByRole("button", { name: "Done" }).click();
    await screen.getByRole("switch").click();
    await page.getByRole("button", { name: "Turn off" }).click();
    await page.waitForTimeout(300);
    await page.evaluate(() => window.finishUpload());

    const empty = async () => {
        await expect(screen.getByRole("button", { name: "Choose Friends" })).toBeVisible();
        await expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "false");
        await expect(screen.getByRole("tab")).toHaveCount(0);
    };
    await empty();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.uploads)).toBe(1);
    // The server has nobody marked as picked either.
    await page.goBack();
    await expect(screen).toBeHidden();
    await page.locator("#findContactsButton").click();
    await page.waitForTimeout(300);
    await empty();
});

test("Samsung: a card under sign-in that keeps the invite, and stays away after Not now", async ({ page }) => {
    await page.goto("/app/?demo=1&signup=1&webcontacts=samsung&invite=demo-invite-token");
    const card = page.getByRole("region", { name: "Valid works best in Chrome" });
    await expect(card).toBeVisible();
    await expect(card.getByRole("link", { name: "Open in Chrome" })).toHaveAttribute("href", /^intent:\/\/validapp\.lol\/app\/\?signup=1&invite=demo-invite-token#Intent;scheme=https;package=com\.android\.chrome;/);
    await expect(page.getByRole("button", { name: /Log in/ })).toBeInViewport();
    await card.getByRole("button", { name: "Not now" }).click();
    await expect(card).toHaveCount(0);
    await page.goto("/app/?demo=1&signup=1&webcontacts=samsung");
    await expect(page.locator("#signupDialog")).toBeVisible();
    await page.waitForTimeout(500);
    await expect(card).toHaveCount(0);
});

// Jason: the card is for every Android browser that isn't Chrome, and only those.
const ANDROID = "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const chromium = (name) => [{ brand: name, version: "131" }, { brand: "Chromium", version: "131" }, { brand: "Not_A Brand", version: "24" }];
const BROWSERS = [
    ["Samsung Internet", true, { userAgent: ANDROID.replace("Chrome/", "SamsungBrowser/27.0 Chrome/") }],
    ["Firefox", true, { userAgent: "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0" }],
    ["Edge", true, { userAgent: `${ANDROID} EdgA/131.0.0.0`, brands: chromium("Microsoft Edge") }],
    ["Opera", true, { userAgent: `${ANDROID} OPR/86.0.0.0`, brands: chromium("Opera") }],
    ["Brave by its brand", true, { userAgent: ANDROID, brands: chromium("Brave") }],
    ["Brave by its own mark", true, { userAgent: ANDROID, brave: true }],
    ["DuckDuckGo", true, { userAgent: `${ANDROID} DuckDuckGo/5`, brands: chromium("DuckDuckGo") }],
    ["Chrome", false, { userAgent: ANDROID, brands: chromium("Google Chrome") }],
    ["the installed app", false, { userAgent: ANDROID.replace("Chrome/", "SamsungBrowser/27.0 Chrome/"), standalone: true }],
    ["Instagram's own browser", false, { userAgent: ANDROID.replace("; K)", "; K; wv)") + " Instagram 360.0.0.0", brands: chromium("Android WebView") }],
    ["Facebook's own browser", false, { userAgent: `${ANDROID} [FB_IAB/FB4A;FBAV/490.0.0.0;]` }],
    ["Firefox on an iPhone", false, { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15", platform: "iOS" }],
    ["Edge on a computer", false, { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0", brands: chromium("Microsoft Edge"), platform: "Windows" }],
];
for (const [name, shown, browser] of BROWSERS) {
    test(`Chrome card: ${shown ? "shown once in" : "never in"} ${name}`, async ({ page }) => {
        await page.addInitScript(({ userAgent, brands, brave, standalone, platform = "Android" }) => {
            const set = (key, value) => Object.defineProperty(navigator, key, { configurable: true, get: () => value });
            set("userAgent", userAgent);
            set("userAgentData", brands ? { brands, platform, mobile: platform === "Android" } : undefined);
            set("standalone", standalone === true);
            if (brave) set("brave", { isBrave: async () => true });
        }, browser);
        await page.goto("/app/?demo=1&signup=1");
        await expect(page.locator("#signupDialog")).toBeVisible();
        const card = page.getByRole("region", { name: "Valid works best in Chrome" });
        if (!shown) {
            await page.waitForTimeout(600);
            return expect(card).toHaveCount(0);
        }
        await expect(card.getByRole("link", { name: "Open in Chrome" })).toHaveAttribute("href", /^intent:.*package=com\.android\.chrome;/);
        await card.getByRole("button", { name: "Not now" }).click();
        await page.reload();
        await expect(page.locator("#signupDialog")).toBeVisible();
        await page.waitForTimeout(600);
        await expect(card).toHaveCount(0);
    });
}
