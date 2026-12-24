import { expect, test } from "@playwright/test";

// GodModeBenefit.swift / GodModeCard.swift / GodModePitchView.swift, word for word.
const LINES = [
    "Reveal 2 voters or anonymous question authors every week.",
    "Get the first letter on every personal poll.",
    "Earn double aura on every answer you give in Play.",
    "Get boosted to the top of your classmates’ polls.",
];
const MEMIFY = "Memify up to 100 times a day.";

async function openProfile(page, query = "", patch) {
    await page.goto(`/app/?demo=1&signin=1${query}`);
    if (patch) await page.evaluate(patch);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await expect(page.locator("#godModeCard")).toBeVisible();
}

// Memify offered: /config names this account and the policy says yes.
function memifyPatch(available, enabledFor = "demo-user") {
    return `(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function () { const c = await getConfig.call(this); c.ai_photo_edits_enabled_for = ${JSON.stringify(enabledFor)}; return c; };
        const request = DemoAPI.prototype.request;
        window.policyCalls = 0;
        DemoAPI.prototype.request = async function (path, options) {
            if (path === "/ai-photo-edits/policy") { window.policyCalls += 1; ${available === "fail" ? "throw new Error('offline');" : `return { available: ${available} };`} }
            return request.call(this, path, options);
        };
    })()`;
}

test("the God Mode card says the iPhone's four lines, in order, with the server's price", async ({ page }) => {
    await openProfile(page);
    const card = page.locator("#godModeCard");
    await expect(card.locator("li")).toHaveText(LINES);
    await expect(card).toContainText("God Mode");
    await expect(card).toContainText("$79.99/year");
    await expect(card).toContainText("Go legendary with:");
    await expect(card).not.toContainText(MEMIFY);
});

test("an active card says Your benefits are active", async ({ page }) => {
    await openProfile(page, "&godmode=1");
    const card = page.locator("#godModeCard");
    await expect(card).toContainText("God Mode Active");
    await expect(card).toContainText("Your benefits are active");
    await expect(card).toContainText("You’re enjoying:");
    await expect(card).not.toContainText("Everything unlocked");
    await expect(card.locator("li")).toHaveText(LINES);
});

test("Memify's line is added only when the server offers Memify to this account", async ({ page }) => {
    await openProfile(page, "", memifyPatch(true));
    await expect(page.locator("#godModeCard li")).toHaveText([...LINES, MEMIFY]);
});

test("no Memify line when the policy says no, fails, or /config names nobody", async ({ page }) => {
    await openProfile(page, "", memifyPatch(false));
    await expect.poll(() => page.evaluate(() => window.policyCalls)).toBeGreaterThan(0);
    await expect(page.locator("#godModeCard li")).toHaveText(LINES);

    await openProfile(page, "", memifyPatch("fail"));
    await expect.poll(() => page.evaluate(() => window.policyCalls)).toBeGreaterThan(0);
    await expect(page.locator("#godModeCard li")).toHaveText(LINES);

    await openProfile(page, "", memifyPatch(true, "someone-else"));
    await expect(page.locator("#godModeCard li")).toHaveText(LINES);
    expect(await page.evaluate(() => window.policyCalls)).toBe(0);
});

test("Memify's yes is kept per account: signing out forgets it", async ({ page }) => {
    const { forgetMemifyAvailability, memifyOffered, refreshMemifyAvailability } = await import("../app/settings/god-mode-benefits.js");
    const api = { request: async () => ({ available: true }) };
    expect(await refreshMemifyAvailability(api, { ai_photo_edits_enabled_for: "a" }, "a")).toBe(true);
    expect(memifyOffered("a")).toBe(true);
    expect(memifyOffered("b")).toBe(false);
    // Another account on this browser starts unknown (hidden), even before it asks.
    expect(await refreshMemifyAvailability(api, { ai_photo_edits_enabled_for: "a" }, "b")).toBe(false);
    expect(memifyOffered("b")).toBe(false);
    forgetMemifyAvailability();
    expect(memifyOffered("a")).toBe(false);
    void page;
});

test("the paywall's hint, aura and boost cards say the iPhone's words; the terms keep the web's path", async ({ page }) => {
    await openProfile(page, "&plans=0");
    await page.locator("#godModeCard").getByRole("button", { name: "Start God Mode" }).click();
    const pitch = page.getByRole("dialog", { name: "God Mode", exact: true });
    const cards = pitch.locator(".god-mode-benefit-card");
    await expect(cards.nth(0).locator("p")).toHaveText(LINES[0]);
    await expect(cards.nth(1).locator("p")).toHaveText(LINES[1]);
    await expect(cards.nth(2).locator("h3")).toHaveText("2× Aura Boost");
    await expect(cards.nth(2).locator("p")).toHaveText(LINES[2]);
    await expect(cards.nth(3).locator("p")).toHaveText(LINES[3]);
    // Owner's call (12-17): the iPhone's "Edit information" names no screen; the web keeps its path.
    await expect(pitch.locator(".god-mode-terms")).toContainText("Cancel anytime from Profile › Profile information");
});

test("Ask Me's share row says Open On:", async ({ page }) => {
    await openProfile(page);
    await expect(page.locator("#askLinkCard .share-platform-label")).toHaveText("Open On:");
});

test("a server 0 reads 0 reveals, as on the iPhone; no value reads 2", async ({ page }) => {
    await openProfile(page, "&plans=0", `(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function () { const c = await getConfig.call(this); c.max_full_reveals_per_week = 0; return c; };
    })()`);
    await expect(page.locator("#godModeCard li").first()).toHaveText("Reveal 0 voters or anonymous question authors every week.");
    await page.locator("#godModeCard").getByRole("button", { name: "Start God Mode" }).click();
    const pitch = page.getByRole("dialog", { name: "God Mode", exact: true });
    await expect(pitch.locator(".god-mode-benefit-card").first().locator("h3")).toHaveText("0 Reveals / Week");
});

test("the paywall adds Memify's card last only while the server offers Memify", async ({ page }) => {
    await openProfile(page, "&plans=0", memifyPatch(true));
    await expect(page.locator("#godModeCard li").last()).toHaveText(MEMIFY);
    await page.locator("#godModeCard").getByRole("button", { name: "Start God Mode" }).click();
    const pitch = page.getByRole("dialog", { name: "God Mode", exact: true });
    const cards = pitch.locator(".god-mode-benefit-card");
    await expect(cards).toHaveCount(5);
    await expect(cards.last().locator("h3")).toHaveText("Memify as much as you want");
    await expect(cards.last().locator("p")).toHaveText(MEMIFY);
    await expect(pitch.locator(".god-mode-page-dots span")).toHaveCount(5);
});

test("no Memify card when the server does not offer it", async ({ page }) => {
    await openProfile(page, "&plans=0", memifyPatch(false));
    await page.locator("#godModeCard").getByRole("button", { name: "Start God Mode" }).click();
    const pitch = page.getByRole("dialog", { name: "God Mode", exact: true });
    await expect(pitch.locator(".god-mode-benefit-card")).toHaveCount(4);
    await expect(pitch.locator(".god-mode-page-dots span")).toHaveCount(4);
});
