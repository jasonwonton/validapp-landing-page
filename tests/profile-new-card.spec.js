import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// The own profile's New card (iOS ProfileNewCard, ProfileNewSummary) and the
// quicker sign-up steps that came with it. `setup` shapes the Inbox's answers.
async function openApp(page, setup = {}, panel = "Profile") {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1");
    await page.evaluate(async ({ module, setup }) => {
        const { DemoAPI } = await import(module);
        const p = DemoAPI.prototype;
        const { getConfig, getPersonalFeed, getTbhOverview } = p;
        window.inbox = { ...setup, asked: [] };
        const read = (name, real, empty) => async function (...args) {
            window.inbox.asked.push(name);
            if (window.inbox.fail) throw new Error("Offline");
            if (window.inbox.empty) return empty;
            return real.apply(this, args);
        };
        p.getConfig = async function () { return { ...await getConfig.call(this), profile_redesign_enabled: true }; };
        const picks = read("picks", getPersonalFeed, []);
        p.getPersonalFeed = async function (...args) {
            const items = structuredClone(await picks.apply(this, args));
            if (window.inbox.revealed) Object.assign(items[0], { voter_name: "Sam Demo", current_user_voted: false });
            return items;
        };
        const none = { items: [] };
        p.getTbhOverview = read("tbhs", getTbhOverview, { pending: none, inbox: none, sent: none, school_feed: none });
        // The Ask Me inbox answers from its own demo (app/asks/demo.js).
        if (setup.empty) window.__asksDemoNextAccount = {};
    }, { module: modulePath("demo-api.js"), setup });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    if (setup.fail) await page.locator("dialog[open] button:visible").first().click();
    if (panel) await page.getByRole("button", { name: panel, exact: true }).click();
}

const asked = (page) => page.evaluate(() => [...window.inbox.asked,
    ...(window.__asksDemoRequests || []).filter((call) => /GET .*anonymous-inbox\?/.test(call)).map(() => "asks")].sort());

test("New shows one order, reuses the Inbox's reads, and asks again only a minute later", async ({ page }) => {
    await openApp(page, {}, null);
    await expect.poll(() => asked(page)).toEqual(["asks", "picks", "tbhs"]);
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    const card = page.locator("#profileNew");
    await expect(card.locator("[data-profile-pick] small")).toHaveText(/^from /);
    await expect(card.locator(".profile-see-who")).toBeVisible();
    // One TBH: the one written to you, before the one asked of you.
    await expect(card.locator("[data-profile-tbh]")).toHaveCount(1);
    const tops = await card.evaluate((host) => [...host.children].map((row) => row.getBoundingClientRect().top));
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    expect(await asked(page)).toHaveLength(3);

    await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 61_000; });
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await expect.poll(() => asked(page)).toEqual(["asks", "asks", "picks", "picks", "tbhs", "tbhs"]);

    await card.locator("[data-profile-tbh]").click();
    await expect(page.locator("#tbhDetailDialog, #tbhComposerDialog").locator("visible=true").first()).toBeVisible();
});

test("a revealed pick is named and God Mode is not offered for it", async ({ page }) => {
    await openApp(page, { revealed: true });
    const card = page.locator("#profileNew");
    await expect(card.locator("[data-profile-pick] small")).toHaveText("by Sam Demo");
    await expect(card.locator(".profile-see-who")).toHaveCount(0);
});

test("nothing yet says what will show here, at the pick's height, and opens Play", async ({ page }) => {
    await openApp(page, { empty: true });
    const card = page.locator("#profileNew");
    await expect(card.locator(".is-empty .profile-new-copy")).toHaveText("Votes and nominations you receive will show up here.");
    await expect(card.locator(".profile-see-who")).toHaveCount(0);
    const empty = await card.locator(".profile-new-pick").evaluate((row) => row.offsetHeight);
    await page.evaluate(() => {
        window.inbox.empty = false;
        const now = Date.now;
        Date.now = () => now() + 61_000;
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(card.locator("[data-profile-pick]")).toBeVisible();
    expect(await card.locator(".profile-new-pick").evaluate((row) => row.offsetHeight)).toBe(empty);
});

test("a first load that fails holds the pick's place and tries again by itself", async ({ page }) => {
    await openApp(page, { fail: true });
    const card = page.locator("#profileNew");
    await expect(card.locator(".is-loading")).toBeVisible();
    await expect(card).not.toContainText("will show up here");
    await page.evaluate(() => { window.inbox.fail = false; });
    await expect(card.locator("[data-profile-pick]")).toBeVisible({ timeout: 15_000 });
});

test("sign-up: a pasted +1 number keeps every digit, and return goes from name to name with the keyboard up", async ({ page }) => {
    await page.goto("/app/?demo=1&signup=1");
    const dialog = page.locator("#signupDialog");
    await dialog.locator('[data-signup-age="16"]').click();
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    // No page to continue from: the picks take the step on to the school.
    await expect(dialog.getByRole("heading", { name: "Pick your school" })).toBeVisible();
    await dialog.getByPlaceholder("School, city, or ZIP").fill("90210");
    await dialog.getByRole("option", { name: /Westview High School/ }).click();
    await dialog.locator("#signupSchoolContinue").click();
    await dialog.getByRole("radio", { name: /Senior/ }).click();
    await dialog.locator("#signupGradeContinue").click();
    const phone = dialog.locator("#signupPhone");
    await phone.focus();
    await page.keyboard.insertText("+1 (415) 555-0123");
    await expect(phone).toHaveValue("(415) 555-0123");
    await dialog.locator("[data-signup-step='4'] [data-signup-next]").click();
    const first = dialog.locator("#signupFirstName");
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute("enterkeyhint", "next");
    await page.keyboard.type("Taylor");
    await page.keyboard.press("Enter");
    await expect(dialog.locator("#signupLastName")).toBeFocused();
    await page.keyboard.type("Jordan");
    await page.keyboard.press("Enter");
    await expect(dialog.locator("#signupUsername")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("heading", { name: "What's your gender?" })).toBeVisible();
});

test("sign-in: a pasted +1 number is asked whole, then as older fields kept it", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async (module) => {
        const { DemoAPI } = await import(module);
        window.askedFor = [];
        DemoAPI.prototype.requestLoginVerification = async (number) => {
            window.askedFor.push(number);
            if (number === "4155550123") throw Object.assign(new Error("Not found"), { status: 404 });
            return {};
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: "Sign in with phone number" }).click();
    const phone = page.locator("#signInPhone");
    await phone.focus();
    await page.keyboard.insertText("+1 (415) 555-0123");
    await expect(phone).toHaveValue("(415) 555-0123");
    await page.locator("#signInSendCode").click();
    await expect(page.locator("#signInCodeSection")).toBeVisible();
    expect(await page.evaluate(() => window.askedFor)).toEqual(["4155550123", "1415555012"]);
});
