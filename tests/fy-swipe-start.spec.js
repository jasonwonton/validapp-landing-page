import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// What a swipe lands on (app/for-you/player.js): a moving picture, with its
// sound a moment behind in Safari, and nothing fetched that is not needed.
test.use({ serviceWorkers: "block", trace: "off" });

/** A pager of clips on a bare page. `before` runs ahead of the player's module. */
async function mount(page, { clips = 8, sound = true, before = null } = {}) {
    const posters = [], asked = [];
    await page.route(/\/poster-\d+\.jpg$/, (route) => {
        posters.push(Number(/poster-(\d+)/.exec(route.request().url())[1]));
        return route.fulfill({ path: "tests/fixtures/for-you/clip1-poster.jpg" });
    });
    page.on("request", (request) => { const at = /720\.mp4\?at=(\d+)/.exec(request.url())?.[1]; if (at && !asked.includes(Number(at))) asked.push(Number(at)); });
    await page.goto("/robots.txt");
    await page.setContent(`<!doctype html><style>#r{width:360px;height:600px;overflow-y:scroll;scroll-snap-type:y mandatory}
        .fy-page{display:block;height:600px;scroll-snap-align:start;overflow:hidden}.fy-page video{width:100%;height:500px}</style><div id="r"></div>`);
    if (before) await page.evaluate(before);
    await page.evaluate(async ({ player, clips, sound }) => {
        const { createPager } = await import(player);
        window.events = [];
        window.soundOn = sound;
        window.pager = createPager({
            root: document.getElementById("r"), soundOn: () => window.soundOn,
            onVideoEvent: (type, id) => {
                window.events.push(`${type} ${id}`);
                if (type === "blocked") { window.soundOn = false; window.pager.setMuted(true); window.pager.resume(); }
            },
        });
        window.pager.setPosts(Array.from({ length: clips }, (_, at) => ({
            id: String(at), kind: "video", caption: "", counts: {}, hashtags: [], owner: { user_id: "o", username: "o" },
            media: [{ content_type: "video/mp4", width: 720, height: 1280, thumbnail_url: `/poster-${at}.jpg`, url: `/tests/fixtures/for-you/clip${at % 5 + 1}-720.mp4?at=${at}` }],
        })), { end: { kind: "end" } });
        window.clip = (at) => { const video = window.pager.videoFor(String(at)); return video && { paused: video.paused, muted: video.muted, time: video.currentTime, ready: video.readyState }; };
    }, { player: modulePath("for-you/player.js"), clips, sound });
    return { posters, asked };
}
const clip = (page, at) => page.evaluate((index) => window.clip(index), at);
const plays = (page, at) => expect.poll(async () => { const now = await clip(page, at); return Boolean(now && !now.paused && now.time > 0); }).toBe(true);
const ready = (page, at) => expect.poll(async () => (await clip(page, at))?.ready ?? 0).toBeGreaterThanOrEqual(2);
const swipe = async (page, at) => {
    await page.evaluate((index) => window.pager.scrollToIndex(index, { smooth: false }), at);
    await expect.poll(() => page.evaluate(() => window.pager.activeIndex())).toBe(at);
};

test("someone swiping on quickly has the next two clips waiting, someone watching the next one, and both the one before", async ({ page }) => {
    await mount(page);
    await plays(page, 0);
    for (const at of [1, 2, 3]) await swipe(page, at);
    await ready(page, 4);
    await ready(page, 5);
    expect(await clip(page, 2)).not.toBeNull();
    // A long look, then on: the clip just left stays, so going back is free.
    await page.waitForTimeout(1600);
    await swipe(page, 4);
    await ready(page, 5);
    await page.waitForTimeout(400);
    expect(await clip(page, 3)).not.toBeNull();
    expect(await clip(page, 6)).toBeNull();
});

test("the clip swiped away keeps its picture until the page has settled", async ({ page }) => {
    await mount(page);
    await plays(page, 0);
    await swipe(page, 1);
    await ready(page, 2);
    // The swipe is still under way: it scrolls on, and never ends.
    await page.evaluate(() => { window.addEventListener("scrollend", (event) => event.stopImmediatePropagation(), true); const root = document.getElementById("r"); window.moving = setInterval(() => root.dispatchEvent(new Event("scroll")), 40); });
    await swipe(page, 2);
    await plays(page, 2);
    await page.waitForTimeout(500);
    expect(await clip(page, 1)).not.toBeNull();
    await page.evaluate(() => clearInterval(window.moving));
    await ready(page, 4);
});

test("a clip that shows its own picture fetches no poster", async ({ page }) => {
    const { posters } = await mount(page);
    await plays(page, 0);
    await page.waitForTimeout(600);
    const first = posters.length;
    for (const at of [1, 2, 3]) {
        await ready(page, at);
        await page.waitForTimeout(1600);
        await swipe(page, at);
        await plays(page, at);
    }
    await ready(page, 4);
    await page.waitForTimeout(800);
    expect(posters.length).toBe(first);
});

test("a clip whose player went to another leaves its last picture, and fetches no poster on the way back", async ({ page }) => {
    const { posters } = await mount(page);
    await plays(page, 0);
    for (const at of [1, 2, 3, 4]) {
        await ready(page, at);
        await page.waitForTimeout(1600);
        await swipe(page, at);
        await plays(page, at);
    }
    await expect.poll(() => clip(page, 1)).toBeNull();
    const still = page.locator("[data-fy-page='1'] canvas[data-fy-poster]");
    await expect(still).toHaveCount(1);
    expect(await still.evaluate((canvas) => canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.some((value, at) => at % 4 < 3 && value > 40))).toBe(true);
    const before = posters.length;
    for (const at of [3, 2, 1]) await swipe(page, at);
    await plays(page, 1);
    expect(posters.length).toBe(before);
});

test("a clip that can't show a picture still gets its poster", async ({ page }) => {
    await page.route(/720\.mp4\?at=[12]$/, () => { /* never answers */ });
    const { posters } = await mount(page);
    await plays(page, 0);
    await expect.poll(() => posters).toContain(1);
});

test("on a phone's mobile data, where Chrome loads a waiting clip's outline only, that clip has run one muted frame and is ready to go", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Chrome's own rule for mobile data");
    await mount(page, { before: () => {
        const own = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "preload");
        Object.defineProperty(HTMLMediaElement.prototype, "preload", { ...own, set() { own.set.call(this, "metadata"); } });
    } });
    await plays(page, 0);
    await expect.poll(() => clip(page, 1)).toMatchObject({ paused: true, muted: false });
    await expect.poll(async () => (await clip(page, 1)).time).toBeGreaterThan(0);
    await page.waitForTimeout(400);
    const { time, paused } = await clip(page, 1);
    expect(paused).toBe(true);
    expect(time).toBeLessThan(0.3);
    // Off screen and silent: it never counts as playing.
    expect((await page.evaluate(() => window.events)).filter((event) => event === "playing 1")).toEqual([]);
    await swipe(page, 1);
    await plays(page, 1);
    expect((await clip(page, 1)).muted).toBe(false);
});

test.describe("Safari", () => {
    test.skip(({ browserName }) => browserName !== "webkit", "only Safari waits for a clip's sound before it moves the picture");

    test("a clip starts muted and has its sound once it moves", async ({ page }) => {
        await mount(page, { before: () => {
            window.starts = [];
            const play = HTMLMediaElement.prototype.play;
            HTMLMediaElement.prototype.play = function () { window.starts.push(this.muted); return play.call(this); };
        } });
        await plays(page, 0);
        await expect.poll(async () => (await clip(page, 0)).muted).toBe(false);
        await ready(page, 1);
        await swipe(page, 1);
        await plays(page, 1);
        await expect.poll(async () => (await clip(page, 1)).muted).toBe(false);
        expect(await page.evaluate(() => window.starts.length > 1 && window.starts.every(Boolean))).toBe(true);
        expect(await page.evaluate(() => window.events.filter((event) => event.startsWith("blocked")))).toEqual([]);
        expect(await page.locator("video").evaluateAll((videos) => videos.filter((video) => !video.paused).length)).toBe(1);
    });

    test("with the sound off a clip starts and stays muted", async ({ page }) => {
        await mount(page, { sound: false });
        await plays(page, 0);
        await page.waitForTimeout(400);
        expect((await clip(page, 0)).muted).toBe(true);
    });

    test("where Safari refuses the sound, the clip plays on muted", async ({ page }) => {
        await mount(page, { before: () => {
            // As Safari does before the first tap: a playing clip that is unmuted is paused.
            const own = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "muted");
            Object.defineProperty(HTMLMediaElement.prototype, "muted", { ...own, set(value) { own.set.call(this, value); if (!value && !this.paused) this.pause(); } });
        } });
        await expect.poll(() => page.evaluate(() => window.events)).toContain("blocked 0");
        await plays(page, 0);
        await page.waitForTimeout(500);
        expect(await clip(page, 0)).toMatchObject({ paused: false, muted: true });
        expect(await page.evaluate(() => window.events.filter((event) => event === "blocked 0").length)).toBe(1);
    });

    // Safari itself does this about once in a few hundred clips.
    test("a clip whose frames are never reported gets its sound within its first half second", async ({ page }) => {
        await mount(page, { before: () => {
            HTMLVideoElement.prototype.requestVideoFrameCallback = () => 1;
            document.addEventListener("volumechange", ({ target }) => { if (!target.muted && !target.paused) window.soundFrom ??= target.currentTime; }, true);
        } });
        await plays(page, 0);
        await expect.poll(async () => (await clip(page, 0)).muted).toBe(false);
        expect((await clip(page, 0)).paused).toBe(false);
        expect(await page.evaluate(() => window.soundFrom)).toBeLessThan(0.6);
    });

    test("a loaded clip that Safari leaves standing is asked to play again, and one paused by hand is not", async ({ page }) => {
        await mount(page, { before: () => {
            // Told to play, it counts as playing but never moves, until the second time of asking.
            const { play } = HTMLMediaElement.prototype;
            window.asked = {};
            HTMLMediaElement.prototype.play = function () {
                const id = this.dataset.postId;
                window.asked[id] = (window.asked[id] || 0) + 1;
                this.playbackRate = id === "1" && window.asked[id] === 1 ? 0 : 1;
                return play.call(this);
            };
        } });
        await plays(page, 0);
        await ready(page, 1);
        await swipe(page, 1);
        await plays(page, 1);
        expect(await page.evaluate(() => window.asked)).toMatchObject({ 0: 1, 1: 2 });
        await page.evaluate(() => window.pager.togglePlay());
        await page.waitForTimeout(800);
        expect((await clip(page, 1)).paused).toBe(true);
        expect(await page.evaluate(() => window.asked[1])).toBe(2);
    });

    test("pausing by hand right after the start is not a refusal", async ({ page }) => {
        await mount(page);
        await expect.poll(async () => (await clip(page, 0))?.muted === false && !(await clip(page, 0)).paused).toBe(true);
        await page.evaluate(() => window.pager.togglePlay());
        await page.waitForTimeout(400);
        expect(await clip(page, 0)).toMatchObject({ paused: true, muted: false });
        expect(await page.evaluate(() => window.events.filter((event) => event.startsWith("blocked")))).toEqual([]);
    });

    test("a waiting clip that Safari left at its outline gets its first picture, silently", async ({ page }) => {
        await mount(page, { before: () => {
            // The iPhone's limit before a tap: "auto" loads no more than "metadata".
            const own = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "preload");
            Object.defineProperty(HTMLMediaElement.prototype, "preload", { ...own, set() { own.set.call(this, "metadata"); } });
        } });
        await plays(page, 0);
        await ready(page, 1);
        await expect.poll(async () => (await clip(page, 1)).paused).toBe(true);
        expect((await clip(page, 1)).time).toBeLessThan(0.3);
        expect(await page.evaluate(() => window.events.filter((event) => event === "playing 1"))).toEqual([]);
        expect((await clip(page, 0)).paused).toBe(false);
    });
});
