import { expect, test } from "@playwright/test";
import path from "node:path";
import { modulePath } from "./fixtures/app-modules.js";

// A new post in your own For You grid from the tap on Post until the server
// lists it (app/for-you/waiting-tiles.js), on the localhost demo: post-demo.js
// answers the posting routes, setup-demo.js the grid's.

const FIXTURES = path.resolve("tests/fixtures/for-you");
const CONFIG = { enable_web_for_you: true, for_you_enabled: true, for_you_saves_enabled: true, for_you_reposts_public: true };

async function openForYou(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1${query}`);
    await page.evaluate(async ({ demoModule, extra }) => {
        const { DemoAPI } = await import(demoModule);
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) { return Object.assign(await getConfig.apply(this, args), extra); };
    }, { demoModule: modulePath("demo-api.js"), extra: CONFIG });
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

/** The pill lies over For You's header while a post waits, as on the iPhone. */
const press = (button) => button.dispatchEvent("click");

/** Post `count` photos starting with the one named `first`; ends back on For You. */
async function post(page, { first = 1, count = 1 } = {}) {
    await press(page.getByRole("button", { name: "Post to For You" }));
    await page.locator("[data-fy-rec-file]").setInputFiles(Array.from({ length: count }, (_, index) => path.join(FIXTURES, `photo${first + index}.jpg`)));
    await expect(page.locator("[data-fy-car-tile]")).toHaveCount(count, { timeout: 15_000 });
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByRole("button", { name: /^Posting as, @skatebird/ })).toBeVisible();
    await page.locator("[data-fy-step-caption]").click();
    await page.locator("[data-fy-cap-text]").fill("x");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.locator("[data-fy-step-post]").click();
    await expect(page.locator(".fy-post-screen:not(.hidden)")).toHaveCount(0);
}

const mine = (page) => page.locator(".fy-profile-screen:not(.hidden)");
const tiles = (page) => mine(page).locator(".fy-grid .fy-tile");
const waiting = (page) => mine(page).locator("[data-fy-waiting]");
const pill = (page) => page.locator(".fy-post-status");
const heal = (page) => page.evaluate(() => { window.__validForYouPostHealed = true; });

async function openMine(page) {
    await press(page.locator(".fy-layer [data-fy-header-profile]"));
    await expect(mine(page).getByRole("button", { name: "Edit profile" })).toBeVisible();
}
const covered = (tile) => tile.locator("img").first().evaluate((image) => image.complete && image.naturalWidth > 0);

/** Every frame from now: how many tiles the post has, where, and whether it has a picture. */
const watchTile = (page) => page.evaluate(() => {
    const grid = document.querySelector(".fy-profile-screen:not(.hidden) .fy-grid");
    const id = grid.querySelector("[data-fy-waiting]").dataset.fyWaiting;
    const element = grid.querySelector("[data-fy-waiting]");
    const box = element.getBoundingClientRect();
    const seen = window.__seen = { id, frames: 0, bad: [], element };
    const frame = () => {
        const own = [...grid.querySelectorAll(`[data-fy-waiting="${id}"], [data-fy-tile-post="${id}"]`)];
        const now = own[0]?.getBoundingClientRect();
        const pictured = own[0] && [...own[0].querySelectorAll("img")].some((image) => image.complete && image.naturalWidth > 0);
        seen.frames += 1;
        if (own.length !== 1) seen.bad.push(`${own.length} tiles`);
        else if (!pictured) seen.bad.push("no picture");
        else if (Math.abs(now.left - box.left) > 0.5 || Math.abs(now.width - box.width) > 0.5) seen.bad.push(`moved ${box.left}/${box.width} to ${now.left}/${now.width}`);
        window.__seenFrame = requestAnimationFrame(frame);
    };
    frame();
});
const watched = (page) => page.evaluate(() => {
    cancelAnimationFrame(window.__seenFrame);
    const { id, frames, bad, element } = window.__seen;
    return { frames, bad: [...new Set(bad)], same: element === document.querySelector(`.fy-profile-screen:not(.hidden) [data-fy-tile-post="${id}"]`) };
});

test("Post tapped: its cover is first in the grid, dimmed under a spinner; the same tile turns into the post", async ({ page }) => {
    await openForYou(page, "&fypost=slowput,late");
    await post(page, { first: 5, count: 2 });
    // Over For You there is no tile to say it: the pill does.
    await expect(pill(page)).toContainText("Posting…");
    await openMine(page);
    await expect(tiles(page)).toHaveCount(6);
    const first = tiles(page).first();
    await expect(first).toHaveAttribute("data-fy-waiting", /.+/);
    await expect(first).toHaveAccessibleName("Posting…");
    await expect(first).toBeDisabled();
    await expect(first.locator(".fy-spinner")).toBeVisible();
    await expect(first.locator(".fy-tile-stack")).toBeVisible();
    await expect(first).toHaveText("");
    await expect.poll(() => covered(first)).toBe(true);
    // The tile says it: no pill for the same post on the same screen.
    await expect(pill(page)).toHaveCount(0);
    await expect(mine(page).locator(".fy-profile-stats")).toContainText("12");
    // Once the screen has slid in.
    await expect.poll(() => first.evaluate((tile) => new Promise((resolve) => {
        const left = tile.getBoundingClientRect().left;
        setTimeout(() => resolve(tile.getBoundingClientRect().left === left), 200);
    }))).toBe(true);
    await watchTile(page);
    // The server took it, and its list doesn't have it yet: still waiting.
    await expect.poll(() => page.evaluate(() => window.__validForYouPost.debug().sent.length), { timeout: 20_000 }).toBe(1);
    await expect(waiting(page)).toHaveCount(1);
    await expect(waiting(page)).toHaveCount(0, { timeout: 15_000 });
    await expect(first.locator(".fy-tile-waiting")).toHaveCount(0);
    await expect(first.locator("[data-fy-cover]")).toHaveCount(0);
    const seen = await watched(page);
    expect(seen.bad).toEqual([]);
    expect(seen.frames).toBeGreaterThan(30);
    expect(seen.same).toBe(true);
    await expect(tiles(page)).toHaveCount(6);
    await expect(first).toBeEnabled();
    await expect(first).toHaveAccessibleName(/^Post by @.*, 0 views/);
    await expect(mine(page).locator(".fy-profile-stats")).toContainText("13");
    await expect(pill(page)).toHaveCount(0);
    expect(await tiles(page).evaluateAll((all) => all.map((tile) => tile.dataset.fyTile))).toEqual(["0", "1", "2", "3", "4", "5"]);
    // It plays, first of the list.
    await first.click();
    const player = page.locator(".fy-list-screen:not(.hidden)");
    await expect(player.locator(".fy-page").first()).toBeVisible();
});

test("one that didn't go through: a retry sign, and a tap offers Try again or Discard for that post alone", async ({ page }) => {
    await openForYou(page, "&fypost=putfail&fypostfast=1");
    await post(page, { first: 3 });
    await openMine(page);
    const first = tiles(page).first();
    await expect(first).toHaveAccessibleName("Couldn't post", { timeout: 20_000 });
    await expect(first).toBeEnabled();
    await expect(first.locator(".fy-spinner")).toHaveCount(0);
    await expect(first.locator(".fy-tile-waiting > svg")).toBeVisible();
    await expect(pill(page)).toHaveCount(0);
    await first.click();
    const sheet = page.getByRole("dialog", { name: "Your post didn't go through" });
    await expect(sheet.getByRole("button")).toHaveText(["Try again", "Discard", "Cancel"]);
    // ValidActionSheet: 8 from the edges, its title 24 in from the sheet's side and 26 from its top.
    await sheet.evaluate((el) => Promise.all(el.getAnimations().map((one) => one.finished)));
    const [box, title] = [await sheet.boundingBox(), await sheet.getByRole("heading").evaluate((el) => { const range = document.createRange(); range.selectNodeContents(el); const { left, top } = range.getBoundingClientRect(); return { left, top }; })];
    const view = page.viewportSize();
    expect([box.x, view.width - box.x - box.width, view.height - box.y - box.height].map(Math.round)).toEqual([8, 8, 8]);
    expect([title.left - box.x, title.top - box.y].map(Math.round)).toEqual([24, 26]);
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(first).toHaveAccessibleName("Couldn't post");
    await heal(page);
    await first.click();
    await sheet.getByRole("button", { name: "Try again" }).click();
    await expect(waiting(page)).toHaveCount(0, { timeout: 15_000 });
    await expect(tiles(page)).toHaveCount(6);
    await expect(first).toHaveAccessibleName(/^Post by @/);
    expect((await page.evaluate(() => window.__validForYouPost.demo())).posts).toHaveLength(1);
});

test("the daily limit: when it can go again; Discard takes the tile, and an empty grid says so again", async ({ page }) => {
    await openForYou(page, "&fypost=limit&fysetup=noposts");
    await post(page);
    await openMine(page);
    const first = tiles(page).first();
    await expect(first).toHaveAccessibleName("You've hit today's post limit", { timeout: 15_000 });
    // The grid was empty: the tile is all there is.
    await expect(tiles(page)).toHaveCount(1);
    await expect(mine(page).getByText("No posts yet.")).toHaveCount(0);
    await first.click();
    const sheet = page.getByRole("dialog", { name: "You've hit today's post limit" });
    await expect(sheet).toContainText(/Your post is saved\. You can post again (tomorrow )?at /);
    await sheet.getByRole("button", { name: "Discard" }).click();
    await expect(tiles(page)).toHaveCount(0);
    await expect(mine(page).getByText("No posts yet.")).toBeVisible();
    expect((await page.evaluate(() => window.__validForYouPost.debug())).jobs).toEqual([]);
});

test("several: newest first; one that went out later stays ahead of an older one still waiting", async ({ page }) => {
    await openForYou(page, "&fypost=limit");
    await post(page, { first: 1 });
    await expect(pill(page)).toContainText("You've hit today's post limit", { timeout: 15_000 });
    const older = await page.evaluate(() => window.__validForYouPost.debug().jobs[0].id);
    await post(page, { first: 2 });
    await expect(pill(page)).toContainText("2 posts are saved.", { timeout: 15_000 });
    await openMine(page);
    await expect(waiting(page)).toHaveCount(2);
    expect(await waiting(page).evaluateAll((all) => all.map((tile) => tile.dataset.fyWaiting)).then((ids) => ids.indexOf(older))).toBe(1);
    // Try again on the newest one alone: the other stays as it is.
    await heal(page);
    await tiles(page).first().click();
    await page.getByRole("dialog", { name: "You've hit today's post limit" }).getByRole("button", { name: "Try again" }).click();
    await expect(waiting(page)).toHaveCount(1, { timeout: 15_000 });
    await expect(tiles(page)).toHaveCount(7);
    await expect(tiles(page).nth(0)).toHaveAccessibleName(/^Post by @/);
    await expect(tiles(page).nth(1)).toHaveAttribute("data-fy-waiting", older);
    await expect(tiles(page).nth(1)).toHaveAccessibleName("You've hit today's post limit");
    await expect(tiles(page).nth(2)).toHaveAccessibleName(/^Post by @/);
});

test("the pill comes back when the tile is out of sight: scrolled away, on another tab, under a player, or closed", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 640 });
    await openForYou(page, "&fypost=putfail&fypostfast=1");
    await post(page);
    await openMine(page);
    await expect(tiles(page).first()).toHaveAccessibleName("Couldn't post", { timeout: 20_000 });
    await expect(pill(page)).toHaveCount(0);
    await tiles(page).nth(1).click();
    await expect(page.locator(".fy-list-screen:not(.hidden)")).toBeVisible();
    await expect(pill(page)).toContainText("Couldn't post");
    await page.locator(".fy-list-screen:not(.hidden) [data-fy-close]").click();
    await expect(pill(page)).toHaveCount(0);
    await mine(page).getByRole("tab", { name: "Liked" }).click();
    await expect(tiles(page)).toHaveCount(3);
    await expect(waiting(page)).toHaveCount(0);
    await expect(pill(page)).toContainText("Couldn't post");
    await mine(page).getByRole("tab", { name: "Posts", exact: true }).click();
    await expect(tiles(page).first()).toHaveAccessibleName("Couldn't post");
    await expect(pill(page)).toHaveCount(0);
    await mine(page).locator("[data-fy-close]").click();
    await expect(pill(page)).toContainText("Couldn't post");
});

test("a reload keeps it, on its own profile only; signing out takes it", async ({ page }) => {
    await openForYou(page, "&fypost=limit&fysetup=two");
    await post(page, { first: 4 });
    await expect(pill(page)).toContainText("You've hit today's post limit", { timeout: 15_000 });
    await openForYou(page, "&fypost=limit&fysetup=two");
    await openMine(page);
    const first = tiles(page).first();
    await expect(first).toHaveAccessibleName("You've hit today's post limit", { timeout: 15_000 });
    await expect.poll(() => covered(first)).toBe(true);
    // The account's other profile: nothing of it there, and the pill says it.
    await mine(page).locator("[data-fy-switcher]").click();
    await page.getByRole("dialog").getByText("@jules.plays").first().click();
    await expect(mine(page).locator(".fy-profile-handle")).toContainText("@jules.plays");
    await expect(tiles(page)).toHaveCount(5);
    await expect(waiting(page)).toHaveCount(0);
    await expect(pill(page)).toContainText("You've hit today's post limit");
    // Signing out (app.js forgets every kept post) takes the tile and the pill.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:for-you-posts-forget")));
    await expect(pill(page)).toHaveCount(0);
    expect((await page.evaluate(() => window.__validForYouPost.debug())).jobs).toEqual([]);
});

test("Valid closed while a post is sending: it is there again, still sending, and goes out once", async ({ page }) => {
    await openForYou(page, "&fypost=slowput");
    await post(page, { first: 5, count: 2 });
    const server = () => page.evaluate(() => window.__validForYouPost.demo());
    const asked = (state) => state.requests.filter(({ path, method }) => method === "POST" && path.endsWith("/media-uploads")).map(({ body }) => body.client_request_id);
    // The first photo is on its way to storage, and nothing is posted.
    await expect.poll(async () => (await server()).requests.filter(({ method, path }) => method === "PUT" && path.includes("storage")).length).toBeGreaterThan(0);
    const before = await server();
    expect(before.posts).toEqual([]);
    const [job] = (await page.evaluate(() => window.__validForYouPost.debug())).jobs;
    await openForYou(page, "&fypost=slowput");
    await openMine(page);
    const first = tiles(page).first();
    await expect(first).toHaveAttribute("data-fy-waiting", job.id);
    await expect(first).toHaveAccessibleName("Posting…");
    await expect.poll(() => covered(first)).toBe(true);
    await expect(tiles(page)).toHaveCount(6);
    await expect(waiting(page)).toHaveCount(0, { timeout: 25_000 });
    await expect(tiles(page)).toHaveCount(6);
    await expect(first).toHaveAttribute("data-fy-tile-post", job.id);
    const after = await server();
    // The same upload and the same post, so the server knows it for the one it may already have.
    expect(asked(after)[0]).toBe(asked(before)[0]);
    expect(after.posts.map(({ id }) => id)).toEqual([job.id]);
});

test("posted, but the answer never came: listed once, and never sent again", async ({ page }) => {
    await openForYou(page, "&fypost=lost&fypostfast=1");
    await post(page, { first: 3 });
    await expect(pill(page)).toContainText("Couldn't post", { timeout: 20_000 });
    const { id } = (await page.evaluate(() => window.__validForYouPost.debug())).jobs[0];
    const creates = () => page.evaluate(async () => (await window.__validForYouPost.demo()).requests.filter(({ method, path }) => method === "POST" && path.endsWith("/posts")).length);
    const sends = await creates();
    await openMine(page);
    // The server's list has it: the post itself, no second tile and no retry sign.
    await expect(tiles(page).first()).toHaveAttribute("data-fy-tile-post", id);
    await expect(tiles(page).first()).toHaveAccessibleName(/^Post by @/);
    await expect(tiles(page)).toHaveCount(6);
    await expect(waiting(page)).toHaveCount(0);
    await expect(pill(page)).toHaveCount(0);
    expect((await page.evaluate(() => window.__validForYouPost.debug())).jobs).toEqual([]);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForTimeout(500);
    expect(await creates()).toBe(sends);
});

test("only Discard loses a post: Cancel, a tap outside, Back and a post that went out meanwhile keep it", async ({ page }) => {
    await openForYou(page, "&fypost=putfail&fypostfast=1");
    await post(page, { first: 3 });
    await openMine(page);
    const first = tiles(page).first();
    await expect(first).toHaveAccessibleName("Couldn't post", { timeout: 20_000 });
    const sheet = page.getByRole("dialog", { name: "Your post didn't go through" });
    const kept = async () => {
        await expect(sheet).toHaveCount(0);
        await expect(first).toHaveAccessibleName("Couldn't post");
        expect((await page.evaluate(() => window.__validForYouPost.debug())).jobs).toHaveLength(1);
    };
    for (const leave of [() => sheet.getByRole("button", { name: "Cancel" }).click(), () => page.mouse.click(190, 60), () => page.goBack()]) {
        await first.click();
        await expect(sheet).toBeVisible();
        await leave();
        await kept();
    }
    // Back on line under the open sheet, it goes out: Discard has nothing left to take.
    await first.click();
    await expect(sheet).toBeVisible();
    await heal(page);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(() => page.evaluate(async () => (await window.__validForYouPost.demo()).posts.length), { timeout: 15_000 }).toBe(1);
    await sheet.getByRole("button", { name: "Discard" }).click();
    await expect(waiting(page)).toHaveCount(0, { timeout: 15_000 });
    await expect(tiles(page)).toHaveCount(6);
    await expect(first).toHaveAccessibleName(/^Post by @/);
});
