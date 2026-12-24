// A video that answers a post or a comment is on the web because the web keeps
// the server's terms for it (app/for-you/reply-access.js; six7 ios
// ForYouReplyAccessView): after its minute it is black and silent until the
// server is asked again. The demo's ?fyreply= gives one, ?fyreplyttl= seconds long.
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const first = "c3000000-0000-4000-8000-000000000001";
const second = "c3000000-0000-4000-8000-000000000002";
const inFeed = (page, id = first) => page.locator(`.fy-layer [data-fy-page="${id}"]`);
const route = page => page.locator(".fy-post-route:not(.hidden)");
const share = page => page.locator("dialog.fy-share-sheet[open]");
const debug = page => page.evaluate(() => window.__validForYou.debug());
const withdraw = page => page.evaluate(id => window.__validForYouComments.withdraw(id), first);
const asks = async page => (await debug(page)).requests.filter(r => r.path.endsWith("/for-you-profile-posts/refresh") && r.body.post_ids.includes(first)).length;

async function start(page, { seconds = 3, query = "", config = {} } = {}) {
    await page.setViewportSize({ width: 393, height: 852 });
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&foryoudiscover=on&fyreply=chip&fyreplyttl=${seconds}${query}`);
    await page.evaluate(async ([path, extra]) => {
        const { DemoAPI } = await import(path);
        const get = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) { return { ...await get.apply(this, args), ...extra }; };
    }, [modulePath("demo-api.js"), config]);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(inFeed(page).locator("[data-fy-reply]")).toHaveText("Reply to @private.priya");
}

/** Black, with nothing of the post to see, hear, tap or read out. */
async function expectCovered(post, timeout = 8000) {
    await expect(post.locator("[data-fy-covered]")).toHaveCount(1, { timeout });
    await expect(post.locator("video, img, button, a, p, [data-fy-tap]")).toHaveCount(0);
    await expect(post).toHaveText("");
    await expect(post).toHaveAttribute("aria-label", "Post");
}

function setHidden(page, hidden) {
    // What the same moment leaves in the page: a hidden one gets no later frame.
    return page.evaluate(([id, value]) => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
        document.dispatchEvent(new Event("visibilitychange"));
        const post = document.querySelector(`.fy-layer [data-fy-page="${id}"]`);
        return { covered: Boolean(post.querySelector("[data-fy-covered]")), media: post.querySelectorAll("video, img").length };
    }, [first, hidden]);
}

test("offline at the end of its minute the video stays black, and comes back with the connection", async ({ page, context }) => {
    await start(page);
    const post = inFeed(page);
    await context.setOffline(true);
    await expectCovered(post);
    // The next tries, 2 and 5 seconds later, change nothing.
    await page.waitForTimeout(3000);
    await expectCovered(post);
    await context.setOffline(false);
    await expect(post.locator("[data-fy-reply]")).toHaveText("Reply to @private.priya");
    await expect(post.locator("video")).toHaveCount(1);
    await expect(post.getByRole("button", { name: /like/i }).first()).toBeVisible();
});

test("online it is asked for again once a minute ends, and shows again", async ({ page }) => {
    await start(page);
    await page.evaluate(id => {
        window.covers = 0;
        new MutationObserver(() => { if (document.querySelector(`.fy-layer [data-fy-page="${id}"] [data-fy-covered]`)) window.covers++; })
            .observe(document.querySelector(`.fy-layer [data-fy-page="${id}"]`), { childList: true });
    }, first);
    const before = await asks(page);
    await expect.poll(() => page.evaluate(() => window.covers), { timeout: 8000 }).toBeGreaterThan(0);
    await expect(inFeed(page).locator("[data-fy-reply]")).toBeVisible();
    const after = await asks(page);
    expect(after).toBeGreaterThan(before);
    // Once per minute, not in a loop: nothing more is asked while this one lasts.
    await page.waitForTimeout(1000);
    expect(await asks(page)).toBeLessThanOrEqual(after + 1);
});

test("leaving the app covers it before the browser keeps a picture of the page", async ({ page }) => {
    await start(page, { seconds: 60 });
    expect(await setHidden(page, true)).toEqual({ covered: true, media: 0 });
    await setHidden(page, false);
    await expect(inFeed(page).locator("[data-fy-reply]")).toBeVisible();
    await expect(inFeed(page).locator("video")).toHaveCount(1);
});

test("when what it answers is gone it leaves the feed, and on its own screen says so", async ({ page }) => {
    await start(page, { seconds: 5 });
    await page.evaluate(id => void window.__validForYou.openPost(id), first);
    await expect(route(page).locator(`[data-fy-page="${first}"] [data-fy-reply]`)).toBeVisible();
    await withdraw(page);
    await expect(route(page).getByText("This post isn't available")).toBeVisible({ timeout: 12_000 });
    await expect(route(page).locator("[data-fy-page]")).toHaveCount(0);
    await route(page).getByRole("button", { name: "Back" }).click();
    await expect(route(page)).toHaveCount(0);
    await expect(inFeed(page)).toHaveCount(0);
    await expect(inFeed(page, second)).toBeVisible();
});

for (const grid of ["profile", "sound"]) test(`its tile on a ${grid} is black after the minute, and drawn again when the server says yes`, async ({ page, context }) => {
    await start(page, { config: { enable_web_for_you: true, for_you_enabled: true } });
    await inFeed(page).locator(`[data-fy-action=${grid}]`).first().click();
    const tiles = page.locator(".fy-screen:not(.hidden)").last().locator(".fy-tile");
    const tile = tiles.first();
    await expect(tile.locator("img")).toHaveCount(1);
    const name = await tile.getAttribute("aria-label");
    await context.setOffline(true);
    await expect(tile).toBeDisabled({ timeout: 8000 });
    await expect(tile).toBeEmpty();
    await expect(tile).toHaveAttribute("aria-hidden", "true");
    expect(await tile.getAttribute("aria-label")).toBeNull();
    // It keeps its place, and no other tile changes.
    expect((await tile.boundingBox()).height).toBeGreaterThan(50);
    await expect(tiles.nth(1).locator("img")).toHaveCount(1);
    await context.setOffline(false);
    await expect(tile.locator("img")).toHaveCount(1);
    await expect(tile).toBeEnabled();
    await expect(tile).toHaveAttribute("aria-label", name);
    const many = await tiles.count();
    await withdraw(page);
    await expect(tiles).toHaveCount(many - 1, { timeout: 8000 });
});

test("its card in a chat loses its picture and words after the minute, and says when it is gone", async ({ page, context }) => {
    await start(page);
    await page.evaluate(async ([module, id]) => {
        const { createLinkCards } = await import(module);
        const timeline = document.body.appendChild(document.createElement("div"));
        timeline.id = "cards";
        Object.assign(timeline.style, { position: "fixed", inset: "0", overflow: "auto", zIndex: "9999" });
        timeline.innerHTML = `<a class="chat-valid-card" href="https://validapp.lol/v/x"><span class="chat-link-card post" data-link-card="post" data-link-value="${id}"></span></a>`;
        createLinkCards({ api: { user: { id: "demo-user" }, sessionRevision: 1 }, timeline, forYou: () => window.__validForYou });
    }, [modulePath("chat/link-cards.js"), first]);
    const card = page.locator("#cards a");
    await expect(card).toHaveAttribute("aria-label", /@leo_on_keys/);
    await expect(card.locator("img")).toHaveCount(1);
    await context.setOffline(true);
    await expect(card).toHaveText("Watch on Valid", { timeout: 8000 });
    await expect(card.locator("img")).toHaveCount(0);
    expect(await card.getAttribute("aria-label")).toBeNull();
    await context.setOffline(false);
    await expect(card).toHaveAttribute("aria-label", /@leo_on_keys/);
    await withdraw(page);
    await expect(card).toHaveText("This post isn't available", { timeout: 8000 });
});

const SAVE = { for_you_web_save_video_enabled: true };
async function openShare(page) {
    await page.evaluate(() => {
        window.shared = 0;
        navigator.canShare = () => true;
        navigator.share = async () => { window.shared++; if (window.refuse) throw new DOMException("no activation", "NotAllowedError"); };
    });
    await inFeed(page).locator("[data-fy-action=share]").click();
    await expect(share(page).getByRole("heading", { name: "Share" })).toBeVisible();
}
const saveRow = page => share(page).getByRole("button", { name: "Save video", exact: true });
const copies = async page => (await debug(page)).requests.filter(r => r.path.endsWith("/saved-video")).length;

test("Save video is offered only when what it answers allows a copy", async ({ page }) => {
    await start(page, { seconds: 60, query: "&fysavevideo=1&fyreplysave=0", config: SAVE });
    await openShare(page);
    await expect(share(page).locator("[data-fy-copy]")).toBeVisible();
    await expect(saveRow(page)).toHaveCount(0);
    await start(page, { seconds: 60, query: "&fysavevideo=1", config: SAVE });
    await openShare(page);
    await saveRow(page).click();
    await expect(share(page).getByRole("button", { name: "Saved", exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.shared)).toBe(1);
});

test("a copy is not handed over when the source went during the download", async ({ page }) => {
    await start(page, { seconds: 60, query: "&fysavevideo=1", config: SAVE });
    await openShare(page);
    await saveRow(page).click();
    await withdraw(page);
    await expect(page.getByText("This video is no longer available.")).toBeVisible();
    expect(await page.evaluate(() => window.shared)).toBe(0);
});

test("a copy waiting for a second tap is made again once the minute is over", async ({ page }) => {
    await start(page, { seconds: 5, query: "&fysavevideo=1", config: SAVE });
    await openShare(page);
    await page.evaluate(() => { window.refuse = true; });
    await saveRow(page).click();
    await expect(share(page).getByText("Your video is ready")).toBeVisible();
    const before = await copies(page);
    await page.waitForTimeout(5500);
    await page.evaluate(() => { window.refuse = false; });
    await saveRow(page).click();
    await expect(share(page).getByRole("button", { name: "Saved", exact: true })).toBeVisible();
    expect(await copies(page)).toBeGreaterThan(before);
});

test("paused, it comes back paused at the same moment", async ({ page, context }) => {
    await start(page, { seconds: 6 });
    const post = inFeed(page);
    test.skip(!await page.evaluate(() => document.createElement("video").canPlayType('video/mp4; codecs="avc1.4d401f"')), "This browser plays no MP4: run with MP4=1");
    const time = () => post.locator("video").evaluate(video => video.currentTime);
    await expect.poll(time).toBeGreaterThan(.5);
    // The first tap turns the sound on, the next pauses.
    await post.locator("[data-fy-tap]").click();
    await page.waitForTimeout(500);
    if (!await post.locator("video").evaluate(video => video.paused)) await post.locator("[data-fy-tap]").click();
    await expect(post.locator("[data-fy-paused]")).toBeVisible();
    const paused = await time();
    await context.setOffline(true);
    await expectCovered(post, 12_000);
    await context.setOffline(false);
    await expect(post.locator("[data-fy-paused]")).toBeVisible();
    await expect.poll(async () => Math.abs(await time() - paused)).toBeLessThan(.3);
    expect(await post.locator("video").evaluate(video => video.paused)).toBe(true);
});
