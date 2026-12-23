import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const activate = button => test.info().project.use.hasTouch ? button.tap() : button.click();
const actions = card => [card.locator("[data-fy-action=like]"), card.locator("[data-fy-action=repost]")];
const firstTile = page => page.locator(".fy-profile-screen [data-fy-tile]").first();
const card = page => page.locator(".fy-list-screen .fy-page").first();

// Hold both writes until the creator grid has taken a server snapshot.
// Then let both writes finish before delivering that older snapshot.
async function raceGrid(page, undo = false) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=two");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const base = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await base.apply(this, args), for_you_saves_enabled: true, for_you_reposts_public: true };
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const feed = page.locator(".fy-layer .fy-page").first();
    await expect(feed).toBeVisible();
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const { like, setRepost, profilePosts } = api;
        const waiting = new Promise(resolve => { window.sendWrites = resolve; });
        window.writes = [];
        window.writesDone = 0;
        api.like = async post => {
            window.writes.push("like");
            await waiting;
            await like(post);
            window.writesDone++;
        };
        api.setRepost = async (...args) => {
            window.writes.push(args[1] ? "save" : "undo");
            if (!args[1]) throw { status: 400 };
            await waiting;
            await setRepost(...args);
            window.writesDone++;
        };
        api.profilePosts = async (...args) => {
            const snapshot = await profilePosts(...args);
            api.profilePosts = profilePosts;
            window.snapshot = [snapshot.posts[0].liked_by_me, snapshot.posts[0].saved_by_me];
            await new Promise(resolve => { window.releaseGrid = resolve; });
            return snapshot;
        };
    }, modulePath("for-you/profile-gate.js"));
    const [like, save] = actions(feed);
    await activate(like);
    await activate(save);
    await page.waitForFunction(() => window.writes.length === 2);
    if (undo) await activate(save);
    await activate(feed.locator(".fy-avatar-button"));
    await page.waitForFunction(() => !!window.releaseGrid);
    expect(await page.evaluate(() => window.snapshot)).toEqual([false, false]);
    await page.evaluate(() => window.sendWrites());
    await page.waitForFunction(() => window.writesDone === 2);
}

for (const colorScheme of ["light", "dark"]) test(`the late creator grid keeps confirmed reactions in ${colorScheme}`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 320, height: 620 });
    await raceGrid(page);
    await page.evaluate(() => window.releaseGrid());
    await activate(firstTile(page));
    const [like, save] = actions(card(page));
    await expect.soft(like).toHaveAttribute("aria-pressed", "true", { timeout: 1200 });
    await expect.soft(save).toHaveAttribute("aria-pressed", "true", { timeout: 1200 });
    expect(await like.textContent()).toBe("42");
    expect(await save.textContent()).toBe("1");
    await page.screenshot({ animations: "disabled", scale: "css", path: info.outputPath(`fy-grid-reactions-${colorScheme}.png`) });
    expect(await page.evaluate(() => window.writes)).toEqual(["like", "save"]);
});

test("a rejected queued Undo restores the confirmed repost before the late tile opens", async ({ page }) => {
    await raceGrid(page, true);
    await expect.poll(() => page.evaluate(() => window.writes)).toEqual(["like", "save", "undo"]);
    await page.evaluate(() => window.releaseGrid());
    await activate(firstTile(page));
    const [, save] = actions(card(page));
    await expect(save).toHaveAttribute("aria-pressed", "true", { timeout: 1200 });
    await expect(card(page).locator("[data-fy-action=retry-repost]")).toBeVisible();
});

test("switching profiles before the grid arrives keeps account saves and rechecks hearts", async ({ page }) => {
    await raceGrid(page);
    await page.evaluate(async path => {
        const { forYouSetupAPI, profilesChanged } = await import(path);
        const setup = await forYouSetupAPI();
        profilesChanged({ selection: await setup.select((await setup.profiles())[1].id) });
        window.releaseGrid();
    }, modulePath("for-you/profile-gate.js"));
    await activate(firstTile(page));
    const [like, save] = actions(card(page));
    await expect(save).toHaveAttribute("aria-pressed", "true", { timeout: 1200 });
    await expect(like).toHaveAttribute("aria-pressed", "false");
    expect(await page.evaluate(() => window.writes)).toEqual(["like", "save"]);
});

test("another sign-in cannot inherit the first session's grid or reactions", async ({ page }) => {
    await raceGrid(page);
    await page.evaluate(async path => {
        const { getAPI } = (await import(path)).forYouScreens();
        getAPI().sessionRevision = 2;
        window.releaseGrid();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, modulePath("for-you/profile-gate.js"));
    await expect(firstTile(page)).toHaveCount(0, { timeout: 1200 });
});
