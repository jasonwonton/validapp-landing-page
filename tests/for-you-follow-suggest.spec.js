import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// People to follow after the first For You post (FollowSuggestCard.swift,
// FollowSuggestModel.swift). demo.js answers with ?fysuggest=1 | empty | none.

const CARD = '[data-fy-card="follow-suggest"]';
const debug = (page) => page.evaluate(() => window.__validForYou.debug());
const calls = async (page) => (await debug(page)).requests.filter((item) => item.path.includes("/for-you-follow-suggest/"));
const go = (page, index) => page.locator("[data-fy-pager]").evaluate((root, at) => root.scrollTo({ top: at * root.clientHeight, behavior: "instant" }), index);
const button = (page, name) => page.locator(CARD).getByRole("button", { name, exact: true });

async function open(page, query = "&fysuggest=1", { on = true } = {}) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1${query}`);
    await page.evaluate(async ({ path, on }) => {
        const { DemoAPI } = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await config.apply(this, args), ...(on ? { for_you_follow_suggest_enabled: true } : {}) };
        };
    }, { path: modulePath("demo-api.js"), on });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("[data-fy-page]").first()).toBeVisible();
    return (await debug(page)).posts;
}

test("the card comes after the first post, names people only once seen, and follows them", async ({ page }) => {
    const posts = await open(page);
    const card = page.locator(CARD);
    await expect(card).toHaveCount(1);
    await expect(card.locator("xpath=preceding-sibling::*")).toHaveCount(1);
    await expect(card).not.toContainText("@");
    let sent = await calls(page);
    expect(sent.map((item) => item.body.show)).toEqual([false]);
    expect(sent[0].body.actor).toBe((await debug(page)).selection.identity_id);

    await page.keyboard.press("ArrowDown");
    await expect(button(page, "Follow @leo_on_keys")).toBeVisible();
    await expect(card.getByRole("heading", { name: "People to follow" })).toBeVisible();
    await expect.poll(async () => (await debug(page)).current).toBeNull();
    sent = await calls(page);
    expect(sent.map((item) => item.body.show)).toEqual([false, true]);
    expect(sent[1].body.session_ms).toBe(sent[0].body.session_ms);

    await button(page, "Follow @leo_on_keys").click();
    await expect(button(page, "Following @leo_on_keys")).toBeDisabled();
    await button(page, "Request @a.much.longer.handle.for.wraps").click();
    await expect(button(page, "Requested @a.much.longer.handle.for.wraps")).toBeDisabled();
    expect((await calls(page)).slice(2).map((item) => [item.method, item.body.ticket])).toEqual([["PUT", "demo-ticket-1"], ["PUT", "demo-ticket-2"]]);
    // Their posts already loaded behind the card know.
    await expect(page.locator(`[data-fy-page="${posts[4]}"] [data-fy-follow-slot] button`)).toHaveCount(0);

    // Passing the card takes it away without moving the post on screen.
    await page.keyboard.press("ArrowDown");
    await expect.poll(async () => (await debug(page)).current).toBe(posts[1]);
    await expect(card).toHaveCount(0);
    await expect(page.locator(`[data-fy-page="${posts[1]}"]`)).toBeInViewport({ ratio: 0.99 });
    await page.waitForTimeout(400);
    expect((await debug(page)).current).toBe(posts[1]);
    // Once a session.
    await go(page, 0);
    await page.waitForTimeout(600);
    await expect(card).toHaveCount(0);
    expect((await calls(page)).filter((item) => item.path.endsWith("/card"))).toHaveLength(2);
});

test("a failed follow says so and can be tried again; a refused one takes the card away", async ({ page }) => {
    const posts = await open(page, "&fysuggest=1&fysuggestfollow=fail");
    await expect(page.locator(CARD)).toHaveCount(1);
    await page.keyboard.press("ArrowDown");
    await button(page, "Follow @leo_on_keys").click();
    await expect(page.locator(CARD)).toContainText("Couldn’t follow. Try again.");
    await button(page, "Follow @leo_on_keys").click();
    await expect(button(page, "Following @leo_on_keys")).toBeVisible();
    await expect(page.locator(CARD)).not.toContainText("Couldn’t follow");

    await open(page, "&fysuggest=1&fysuggestfollow=gone");
    await expect(page.locator(CARD)).toHaveCount(1);
    await page.keyboard.press("ArrowDown");
    await button(page, "Follow @leo_on_keys").click();
    await expect(page.locator(CARD)).toHaveCount(0);
    await expect.poll(async () => (await debug(page)).current).toBe(posts[1]);
});

test("Don’t show again moves on, and an offline choice is sent on the next visit", async ({ page }) => {
    const posts = await open(page);
    await expect(page.locator(CARD)).toHaveCount(1);
    await page.keyboard.press("ArrowDown");
    await expect(button(page, "Follow @leo_on_keys")).toBeVisible();
    await page.evaluate(async (path) => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        api.request = (path, options) => (path.endsWith("/dismiss") ? Promise.reject(new Error("offline")) : request(path, options));
    }, modulePath("for-you/profile-gate.js"));
    await button(page, "Don’t show again").click();
    await expect(page.locator(CARD)).toHaveCount(0);
    await expect.poll(async () => (await debug(page)).current).toBe(posts[1]);
    await open(page);
    await expect.poll(async () => (await calls(page)).map((item) => item.path.split("/").at(-1))).toEqual(["dismiss"]);
    await page.waitForTimeout(300);
    await expect(page.locator(CARD)).toHaveCount(0);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes("followSuggest")))).toEqual([]);
});

test("nobody to show: the next post takes the page", async ({ page }) => {
    const posts = await open(page, "&fysuggest=empty");
    await expect(page.locator(CARD)).toHaveCount(1);
    await page.keyboard.press("ArrowDown");
    await expect.poll(async () => (await debug(page)).current).toBe(posts[1]);
    await expect(page.locator(CARD)).toHaveCount(0);
    await expect(page.locator(`[data-fy-page="${posts[1]}"]`)).toBeInViewport({ ratio: 0.99 });
});

test("leaving For You takes the card with it", async ({ page }) => {
    const posts = await open(page);
    await expect(page.locator(CARD)).toHaveCount(1);
    await page.keyboard.press("ArrowDown");
    await expect(button(page, "Follow @leo_on_keys")).toBeVisible();
    await page.locator('.fy-layer [data-fy-mode="feed"]').click();
    await expect(page.locator(".fy-layer")).toBeHidden();
    await page.locator('[data-fy-mode="for-you"]:visible').click();
    await expect.poll(async () => (await debug(page)).current).toBe(posts[1]);
    await expect(page.locator(CARD)).toHaveCount(0);
    expect((await calls(page)).filter((item) => item.path.endsWith("/card"))).toHaveLength(2);
});

test("today's server: no card, no request, no module", async ({ page }) => {
    const loaded = [];
    page.on("request", (request) => { if (request.url().includes("follow-suggest")) loaded.push(request.url()); });
    await open(page, "", { on: false });
    await page.waitForTimeout(500);
    await expect(page.locator(CARD)).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
    expect(loaded).toEqual([]);
});
