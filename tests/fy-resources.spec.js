import { test, expect } from "@playwright/test";
import { scrollToFeedPost } from "./fixtures/for-you-pager.js";

const pager = ".fy-layer [data-fy-pager]";
const active = page => page.locator(pager + " .fy-page").first();
const playing = async root => root.locator("video.fy-video").evaluateAll(media => media.filter(v => !v.paused).length);

async function open(page) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect.poll(() => playing(active(page))).toBe(1);
}

async function hide(page, hidden) {
    await page.evaluate(hidden => {
        Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
        Object.defineProperty(document, "visibilityState", { configurable: true, value: hidden ? "hidden" : "visible" });
        document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
}

async function swipe(page, at) {
    await page.waitForFunction(index => window.__validForYou.debug().posts.length > index, at);
    await scrollToFeedPost(page, at);
    await page.waitForFunction(index => {
        const { current, posts } = window.__validForYou.debug();
        return current === posts[index];
    }, at);
}

test("a long feed keeps the snap targets but retires old rails, photos and posters", async ({ page }) => {
    await open(page);
    for (let index = 1; index <= 18; index++) await swipe(page, index);
    const root = page.locator(pager);
    // Explicitly settle before counting heavy subtrees. A video-only count
    // misses the image carousels, artwork and player chrome.
    await root.evaluate(root => root.dispatchEvent(new Event("scrollend")));
    // Once the flicking stops: five behind for the way back, this one, two ahead.
    await expect.poll(() => root.locator("[data-fy-media]").count()).toBeLessThanOrEqual(8);
    const stats = await root.evaluate(root => ({
        shells: root.querySelectorAll(".fy-page[data-fy-page]").length,
        retiredImages: [...root.querySelectorAll(".fy-page")].slice(0,12).reduce((n, p) => n + p.querySelectorAll("img[src]").length, 0),
        videos: root.querySelectorAll("video[src]").length,
    }));
    expect(stats.shells).toBeGreaterThanOrEqual(19);
    expect(stats.videos).toBeLessThanOrEqual(4);
    expect(stats.retiredImages).toBe(0);
    await swipe(page, 0);
    await expect.poll(() => playing(active(page))).toBe(1);
    await expect(active(page).locator("[data-fy-action=like]")).toBeVisible();
});

test("backgrounding releases speculative decoders even when scroll settles late", async ({ page }) => {
    await open(page);
    const root = page.locator(pager);
    await root.evaluate(root => root.dispatchEvent(new Event("scrollend")));
    await hide(page, true);
    await root.evaluate(root => root.dispatchEvent(new Event("scrollend")));
    expect(await playing(root)).toBe(0);
    expect(await root.locator("video[src]").count()).toBeLessThanOrEqual(1);
    await hide(page, false);
    await expect.poll(() => playing(active(page))).toBe(1);
});

test("an open profile player resumes alone and teardown frees its media", async ({ page }) => {
    await open(page);
    await active(page).locator(".fy-avatar-button").click();
    const profile = page.locator(".fy-profile-screen:not(.hidden)");
    await profile.locator(".fy-tile:not(:has(.fy-tile-stack))").first().click();
    const list = page.locator(".fy-list-screen:not(.hidden)").last();
    await expect.poll(() => playing(list)).toBe(1);
    await hide(page, true);
    expect(await playing(list)).toBe(0);
    await hide(page, false);
    await expect.poll(() => playing(list), {timeout: 2500}).toBe(1);
    expect(await playing(page.locator(pager))).toBe(0);
    await list.locator("[data-fy-close]").click();
    await expect(list).toHaveCount(0);
    expect(await playing(page.locator(pager))).toBe(0);
});

test("low-memory browsers keep at most three decoders and can advance", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator,"deviceMemory",{value:2}));
    await open(page);
    await swipe(page, 3);
    const root = page.locator(pager);
    await root.evaluate(root => root.dispatchEvent(new Event("scrollend")));
    await expect.poll(() => playing(root)).toBe(1);
    expect(await root.locator("video[src]").count()).toBeLessThanOrEqual(3);
});

test("pagehide releases all decoders and a bfcache return restores the same post", async ({ page }) => {
    await open(page);
    await swipe(page, 3);
    const root = page.locator(pager);
    const id = await page.evaluate(() => window.__validForYou.debug().current);
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide",{persisted: true})));
    expect(await root.locator("video[src]").count()).toBe(0);
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow",{persisted: true})));
    await expect.poll(() => playing(root)).toBe(1);
    expect(await page.evaluate(() => window.__validForYou.debug().current)).toBe(id);
});

test("closing a linked post before its delayed answer starts no detached playback", async ({ page }) => {
    await page.addInitScript(() => {
        window.detachedPlays = 0;
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            if (!this.isConnected && this.matches(".fy-video")) window.detachedPlays++;
            return play.call(this);
        };
    });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&foryoudelay=450");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect.poll(() => playing(active(page))).toBe(1);
    await page.evaluate(() => void window.__validForYou.openPost(window.__validForYou.debug().posts[1]));
    const screen = page.locator(".fy-post-route:not(.hidden)");
    await screen.locator("[data-fy-close]").click();
    await expect(screen).toHaveCount(0);
    // Let the synthetic API resolve after the player has been destroyed.
    await page.waitForTimeout(650);
    expect(await page.evaluate(() => window.detachedPlays)).toBe(0);
    await expect.poll(() => playing(active(page))).toBe(1);
});

test("a late carousel settle ignores artwork retired by a vertical swipe", async ({ page }) => {
    await open(page);
    await swipe(page, 3);
    await swipe(page, 6);
    const photo = page.locator(pager + " [data-fy-page]").nth(6).locator("[data-fy-carousel]");
    await photo.evaluate(carousel => {
        // The previous photo was the second. After removal the browser reports
        // zero width and scroll position, even on a scroll back to the first.
        carousel.dataset.index = "1";
        const timer = window.setTimeout;
        window.setTimeout = (callback, ms, ...args) => {
            if (ms === 90) {
                window.lateSettle = () => {
                    if (carousel.isConnected) throw new Error("Card still mounted");
                    callback();
                };
                return 0;
            }
            return timer(callback, ms, ...args);
        };
        carousel.dispatchEvent(new Event("scroll"));
        window.setTimeout = timer;
    });
    await swipe(page, 0);
    await expect(photo).toHaveCount(0);
    await page.evaluate(() => window.lateSettle());
    await expect.poll(() => playing(active(page))).toBe(1);
});

for (const surface of ["Discover", "Watch history"]) test(surface+" resumes when hidden between its opening frames", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&foryouwatch=1&foryoudiscover=on");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect.poll(() => playing(active(page))).toBe(1);
    await page.evaluate(surface => {
        if (surface === "Discover") void window.__validForYou.openTag("piano");
        else void window.__validForYou.openWatchHistory();
    }, surface);
    const tile = page.locator(".fy-tag-screen .fy-tile, .fy-watch-screen .fy-tile").first();
    await tile.evaluate(button => new Promise(resolve => {
        button.click();
        requestAnimationFrame(() => {
            Object.defineProperty(document, "hidden", { configurable: true, value: true });
            Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
            document.dispatchEvent(new Event("visibilitychange"));
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        });
    }));
    const list = page.locator(".fy-list-screen:not(.hidden)").last();
    await expect(list.locator(".fy-page").first()).toBeVisible();
    expect(await playing(list)).toBe(0);
    await hide(page, false);
    await expect.poll(() => playing(list), {timeout: 2000}).toBe(1);
    expect(await playing(page.locator(pager))).toBe(0);
});
