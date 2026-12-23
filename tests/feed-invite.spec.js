import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const banner = page => page.locator("#feedList [data-school-invite]");
const school = page => page.locator('[data-feed="school"]').click();
const inbox = page => page.locator('[data-feed="personal"]').click();
const sheet = page => page.getByRole("dialog", { name: "Invite Friends" });
const link = "https://example.invalid/demo-invite";

async function open(page, options = {}) {
    await page.goto("/app/?demo=1&signin=1&recap=off" + (options.contacts ? "&contacts=1" : ""));
    await page.evaluate(async ({ path, options, link }) => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype, config = api.getConfig;
        window.calls = { shared: [], created: [], copied: [], picked: 0 };
        Object.defineProperty(navigator, "share", { configurable: true, value: options.copy ? undefined : async data => {
            calls.shared.push(data);
            if (options.cancel) throw new DOMException("Cancelled", "AbortError");
        } });
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async url => calls.copied.push(url) } });
        Object.defineProperty(navigator, "contacts", { configurable: true, value: { select: async () => { calls.picked++; return []; } } });
        api.getConfig = async function (...args) {
            return { ...await config.apply(this, args), enable_invite_friends_banner: !options.disabled, enable_web_chats: !options.noChats };
        };
        api.getSayHiSuggestions = async function () {
            window.viewer = this;
            if (options.hold) await new Promise(resolve => window.release = resolve);
            return { items: options.friend ? this.sayHiSuggestions : [] };
        };
        api.createInvite = async function (...args) {
            window.viewer = this;
            calls.created.push(args);
            if (options.pause) await new Promise(resolve => window.resume = resolve);
            return { id: "test-school-invite", share_url: link };
        };
        if (options.empty) {
            api.getSchoolFeed = async () => [];
            api.getTbhSchoolFeed = async () => ({ items: [] });
        }
    }, { path: modulePath("demo-api.js"), options, link });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("#feedList [data-feed-detail]").first()).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
    if (options.contacts) {
        await page.locator("#bottomNav [data-panel=play]").click();
        await expect(page.locator("#playCard [data-choice]").first()).toBeVisible();
        await page.locator("#bottomNav [data-panel=feed]").click();
    }
    await school(page);
}

test("School offers a regular invite, suppresses it on tap, and records only a completed share", async ({ page }) => {
    await open(page);
    await expect(banner(page)).toBeVisible({ timeout: 2200 });
    await expect(page.locator("#feedList > :first-child")).toContainText("Invite friends to Valid!");
    await expect(banner(page)).toContainText("More classmates = more votes for you");
    await banner(page).click();
    await expect(banner(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.__validDemoInviteSends)).toEqual(["test-school-invite"]);
    expect(await page.evaluate(() => calls)).toEqual({
        shared: [{ url: link, title: "Join me on Valid", text: "Join my school on Valid so we can play" }],
        created: [["demo-user", "web", { surface: null }]], copied: [], picked: 0,
    });
    await inbox(page);
    await school(page);
    await expect(banner(page)).toHaveCount(0);
});

for (const colorScheme of ["light", "dark"]) test("no share on display or search · " + colorScheme, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ colorScheme });
    await open(page, { noChats: true });
    await expect(banner(page)).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => banner(page).locator("img").evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await banner(page).evaluate(el => el.scrollIntoView({ block: "center" }));
    expect(await banner(page).evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    await page.evaluate(() => Promise.all([...document.querySelectorAll("#feedPanel img")].filter(img => img.getClientRects().length && img.loading !== "lazy").map(img => img.decode().catch(() => {}))));
    await page.screenshot({ path: test.info().outputPath(`feed-invite-${colorScheme}.png`) });
    await page.locator("#feedSearch").fill("Eli");
    await expect(banner(page)).toHaveCount(0);
    expect(await page.evaluate(() => calls.created)).toEqual([]);
});

test("Say hi wins, including during a delayed read, then dismissal reveals Invite Friends", async ({ page }) => {
    await open(page, { friend: true, hold: true });
    await page.waitForFunction(() => window.release);
    await expect(banner(page)).toHaveCount(0);
    await page.evaluate(() => release());
    await expect(page.locator(".feed-say-hi")).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
    await page.locator(".feed-say-hi [data-dismiss-say-hi]").click();
    await expect(banner(page)).toBeVisible();
    expect(await page.evaluate(() => calls.created)).toEqual([]);
});

test("a canceled invite stays hidden for one day and never copies or counts as sent", async ({ page }) => {
    await open(page, { cancel: true });
    await banner(page).click();
    await expect.poll(() => page.evaluate(() => calls.shared.length)).toBe(1);
    await page.evaluate(() => {
        const now = Date.now;
        window.setHours = hours => { Date.now = () => now() + hours * 3_600_000; };
        setHours(23);
    });
    await inbox(page);
    await school(page);
    await expect(page.locator("#feedList [data-feed-detail]").first()).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
    await page.evaluate(() => setHours(25));
    await inbox(page);
    await school(page);
    await expect(banner(page)).toBeVisible();
    expect(await page.evaluate(() => [calls.copied, window.__validDemoInviteSends || []])).toEqual([[], []]);
});

test("the web fallback copies only the existing link", async ({ page }) => {
    await open(page, { copy: true });
    await banner(page).click();
    await expect.poll(() => page.evaluate(() => window.__validDemoInviteSends)).toEqual(["test-school-invite"]);
    expect(await page.evaluate(() => [calls.copied, calls.shared])).toEqual([[link], []]);
});

test("eligible uploaded contacts reuse Invite Friends without exposing the contact in the share", async ({ page }) => {
    await open(page, { contacts: true });
    await banner(page).click();
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page).locator(".play-invite-row")).toHaveCount(3);
    expect(await page.evaluate(() => calls.created)).toEqual([]);
    await sheet(page).getByRole("button", { name: "Invite Diego Ramos" }).click();
    await expect.poll(() => page.evaluate(() => window.__validDemoInviteSends)).toEqual(["test-school-invite"]);
    expect(await page.evaluate(() => calls)).toEqual({
        shared: [{ url: link, title: "Join me on Valid", text: "Join my school on Valid so we can play" }],
        created: [["demo-user", "web", { surface: "feed" }]], copied: [], picked: 0,
    });
    await sheet(page).getByRole("button", { name: "Done" }).click();
    await expect(banner(page)).toHaveCount(0);
});

for (const option of ["disabled", "empty"]) test("no banner on " + option, async ({ page }) => {
    await open(page, { [option]: true });
    if (option === "empty") await expect(page.locator("#feedList")).toContainText("No school activity yet");
    else await page.waitForFunction(() => window.viewer);
    await expect(banner(page)).toHaveCount(0);
});

for (const phase of ["session", "tab", "dialog"]) test("a late invite cannot open a share after leaving the " + phase, async ({ page }) => {
    await open(page, { pause: true, contacts: phase === "dialog" });
    await banner(page).click();
    if (phase === "dialog") await sheet(page).getByRole("button", { name: "Invite Diego Ramos" }).click();
    await page.waitForFunction(() => window.resume);
    if (phase === "session") await page.evaluate(() => { viewer.sessionRevision = (viewer.sessionRevision || 0) + 1; });
    else if (phase === "tab") await inbox(page);
    else await sheet(page).getByRole("button", { name: "Done" }).click();
    await page.evaluate(() => resume());
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => [calls.copied, calls.shared, window.__validDemoInviteSends || []])).toEqual([[], [], []]);
});

test("a delayed copy cannot launch Snapchat after leaving the sheet", async ({ page }) => {
    await open(page, { contacts: true, copy: true });
    await banner(page).click();
    await page.evaluate(() => {
        const schedule = window.setTimeout;
        window.setTimeout = (fn, ...args) => {
            if (String(fn).includes("snapchat://")) { calls.launch = true; return 0; }
            return schedule(fn, ...args);
        };
        navigator.clipboard.writeText = async url => {
            calls.copied.push(url);
            await new Promise(resolve => window.finishCopy = resolve);
        };
    });
    await sheet(page).locator("[data-play-invite-snapchat]").click();
    await page.waitForFunction(() => window.finishCopy);
    await sheet(page).getByRole("button", { name: "Done" }).click();
    await page.evaluate(() => finishCopy());
    await expect.poll(() => page.evaluate(() => window.__validDemoInviteSends)).toEqual(["test-school-invite"]);
    expect(await page.evaluate(() => [calls.copied, calls.launch || false])).toEqual([[link], false]);
});
