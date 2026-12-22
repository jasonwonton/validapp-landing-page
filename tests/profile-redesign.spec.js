import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function profile(page, mode = "1", enabled = true) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=${mode}`);
    await page.evaluate(async ({ module, enabled }) => {
        const { DemoAPI } = await import(module);
        const original = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function () {
            return { ...await original.call(this), profile_redesign_enabled: enabled };
        };
    }, { module: modulePath("demo-api.js"), enabled });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Profile", exact: true }).click();
}
test("main profile switches to the viewer's For You page and opens Known for", async ({ page }) => {
    await profile(page);
    await expect(page.locator("#profileCard h3")).toHaveText("Jules Rivera");
    await page.locator("#profileCard [data-profile-fy]").click({timeout:4000});
    const screen = page.locator(".fy-profile-screen:not(.hidden)");
    await expect(screen.getByRole("button", { name: "Edit profile" })).toBeVisible();
    await screen.locator("[data-fy-close]").click();
    await expect(page.locator("#profileKnownFor [data-top-poll]").first()).toBeVisible();
    await page.locator("#profileKnownFor [data-top-poll]").first().click();
    await expect(page.locator("#pollSummaryDialog")).toBeVisible();
});
test("watch only and a disabled redesign never offer an account switch", async ({ page }) => {
    for (const [mode, enabled] of [["watch", true], ["1", false]]) {
        await profile(page, mode, enabled);
        await expect(page.locator("#profileCard [data-profile-fy]")).toBeHidden();
        await expect(page.locator("#profileCard [data-edit-profile]")).toBeVisible();
    }
});

test("a shared question opens with the classmate's all-time count", async ({ page }) => {
    await profile(page);
    await expect(page.locator("#profileKnownFor [data-top-poll]").first()).toBeVisible();
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const original = DemoAPI.prototype.getTopQuestions;
        DemoAPI.prototype.getTopQuestions = async function (...args) {
            return (await original.apply(this, args)).map(q => ({ ...q, vote_count: args[1] === "weekly" ? 22 : 321 }));
        };
    }, modulePath("demo-api.js"));
    await page.locator("[data-school-classmate]").first().click();
    await page.locator("#classmateAllTimePolls [data-top-poll]").first().click();
    await expect(page.locator("#pollSummaryBody")).toContainText("321 votes", { timeout: 1500 });
    await expect(page.locator("#classmateAllTimePollsHeading")).toHaveText("Known for");
});

test("Request a TBH opens the eligible classmate's prompt before any spending", async ({ page }) => {
    await profile(page);
    await page.locator("[data-school-classmate]").first().click();
    await page.locator("[data-classmate-tbh]").click({ timeout: 5000 });
    await expect(page.locator("#tbhRequestBody")).toContainText("Asking Maya");
    await expect(page.locator("[data-send-tbh-request]")).toContainText("aura");
});

test("the Ask Me prompt cycles and keeps the Story confirmation", async ({ page }) => {
    await profile(page);
    const prompt = page.locator("#askLinkCard [data-profile-prompt]");
    await expect(prompt).toContainText("send me anonymous messages", { timeout: 2500 });
    await prompt.click();
    await expect(prompt).toContainText("be honest, first impression of me?");
    await page.locator('#askLinkCard [data-share-link="instagram"]').click();
    await expect(page.locator("#askStoryConfirmDialog")).toBeVisible();
    await expect(page.locator("#askStoryConfirmMessage")).toContainText("be honest, first impression of me?");
});
