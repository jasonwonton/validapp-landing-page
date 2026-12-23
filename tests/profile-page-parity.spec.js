import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// The redesigned Profile's own cards (app/profile/page.js) and what a visitor
// sees, as on the iPhone. `fail` breaks the Known for reads.
async function open(page, { fail = false } = {}) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1");
    await page.evaluate(async ({ module, fail }) => {
        const { DemoAPI } = await import(module);
        const { getConfig, getProfile, getTopQuestions } = DemoAPI.prototype;
        DemoAPI.prototype.getConfig = async function () {
            return { ...await getConfig.call(this), profile_redesign_enabled: true, school_email_badge_enabled: true };
        };
        DemoAPI.prototype.getProfile = async function (id) {
            const profile = await getProfile.call(this, id);
            return id === "demo-user" ? { ...profile, bio: "" } : { ...profile, school_email_verified: true };
        };
        window.polls = { fail };
        DemoAPI.prototype.getTopQuestions = async function (...args) {
            if (window.polls.fail) throw new Error("Offline");
            return getTopQuestions.apply(this, args);
        };
    }, { module: modulePath("demo-api.js"), fail });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Profile", exact: true }).click();
}

test("New, the checklist, TBHs, See all and More open what they say; a classmate shows how you know them", async ({ page }) => {
    await open(page);
    const fresh = page.locator("#profileNew");
    await expect(fresh).toContainText("God Mode shows who");
    await expect(fresh.locator("[data-profile-pick] small")).toHaveText(/^from an? /);
    await expect(fresh).toContainText("Noah sent you a TBH");
    // The seal never carries a name or a first letter.
    await expect(fresh.locator("[data-profile-pick]")).not.toContainText(/\([A-Z]\)|Chen|Williams/);

    const finish = page.locator("#profileFinish");
    await finish.getByRole("button", { name: /^Finish your profile · \d of \d$/ }).click();
    await finish.getByRole("button", { name: "Add bio" }).click();
    await expect(page.locator("dialog[open]")).toContainText(/bio/i);
    await page.keyboard.press("Escape");

    const known = page.locator("#profileKnownFor");
    await expect(known.locator(".known-note")).toHaveCount(1);
    await expect(known.locator(".known-note footer")).toHaveText(/^from \S+ [A-Z]\.$|from Noah W\.$/);
    await known.getByRole("button", { name: "See all" }).click();
    const all = page.locator("#knownForScreen");
    await expect(all).toContainText("Top Polls This Week");
    await expect(all).toContainText("Top Polls All Time");
    await all.getByRole("button", { name: "Close" }).click();
    await expect(all).toBeHidden();
    await expect(page.locator("#profileMore")).toContainText("My Questions");
    await expect(page.locator("#profileMore #memoriesEntry")).toBeVisible();

    await page.locator("[data-school-classmate]").first().click();
    const visitor = page.locator("#classmateProfileDialog");
    await expect(visitor.locator(".visitor-tag")).toHaveText("Main profile");
    await expect(visitor.locator("[data-friend-relation]")).toContainText("Same school");
    await expect(visitor.locator(".visitor-cards")).toContainText("Maya won’t see your name.");
    await expect(visitor).not.toContainText("TBH Requests");
    await visitor.getByRole("button", { name: "School email verified, more information" }).click();
    await expect(page.getByRole("dialog", { name: "School email verified" })).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();
    await visitor.getByRole("button", { name: "Back to classmates" }).click();

    await fresh.locator("[data-profile-pick]").click();
    await expect(page.locator("#feedDetailDialog")).toBeVisible();
});

test("Known for says when polls didn't load, and Try again brings them back", async ({ page }) => {
    await open(page, { fail: true });
    const known = page.locator("#profileKnownFor");
    await expect(known).toContainText("Couldn't load polls");
    await expect(known).not.toContainText("No polls yet");
    await page.evaluate(() => { window.polls.fail = false; });
    await known.getByRole("button", { name: "Try again" }).click();
    await expect(known.locator("[data-top-poll]")).toHaveCount(3);
});
