import { modulePath } from "./fixtures/app-modules.js";
import { test, expect } from "@playwright/test";

async function open(page) {
    // The local Python server ignores Range. Chrome then marks a fully
    // buffered clip unseekable. Serve the same fixture with byte ranges.
    await page.route("**/tests/fixtures/for-you/*.mp4", async route => {
        const source = await route.fetch({ headers: { range: "bytes=0-" } });
        const bytes = await source.body();
        const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range || "");
        const start = Number(range?.[1] || 0);
        const end = Math.min(bytes.length - 1, Number(range?.[2] || bytes.length - 1));
        await route.fulfill({ status: range ? 206 : 200, contentType: "video/mp4",
            headers: { "accept-ranges": "bytes", ...(range ? { "content-range": `bytes ${start}-${end}/${bytes.length}` } : {}) },
            body: bytes.subarray(start, end + 1) });
    });
    await page.addInitScript(() => {
        Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Android test browser" });
        Object.defineProperty(navigator, "vibrate", { configurable: true, value: pattern => { window.ticks.push(pattern); return true; } });
        window.ticks = [];
    });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=two");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const post = page.locator(".fy-layer .fy-page").first();
    const video = post.locator("video");
    await expect.poll(() => video.evaluate(v => !v.paused && v.readyState >= 2 && v.duration > 0)).toBe(true);
    await page.evaluate(() => { window.ticks = []; });
    const { x, y, width, height } = await post.boundingBox();
    return { post, video, x, y, width, height, bottom: y + height - 12 };
}

async function touch(page) {
    const session = await page.context().newCDPSession(page);
    return (type, ...points) => session.send("Input.dispatchTouchEvent", {
        type: "touch" + type, touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
}

const rate = video => video.evaluate(v => v.playbackRate);
const pulses = page => page.evaluate(() => window.ticks);
const drag = async (page, x, y, to) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(to, y, { steps: 4 });
};

for (const [width, colorScheme] of [[320, "light"], [390, "dark"]]) {
    test("hold over the rail and scrub without leaking a tap in " + colorScheme, async ({ page }, info) => {
        await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
        await page.emulateMedia({ colorScheme });
        const { post, video, x, bottom } = await open(page);
        const heart = post.locator("[data-fy-action=like]");
        await heart.hover();
        await page.mouse.down();
        await expect.poll(() => rate(video), { timeout: 1600 }).toBe(2);
        await expect(post.getByText("2×", { exact: true })).toBeVisible();
        await expect(post.locator(".fy-rail")).toHaveCSS("opacity", "0");
        await page.screenshot({ path: info.outputPath("speed-" + colorScheme + ".png"), scale: "css" });
        await page.mouse.up();
        await expect.poll(() => rate(video)).toBe(1);
        await expect(heart).toHaveAttribute("aria-pressed", "false");
        expect(await pulses(page)).toEqual([[22]]);

        await drag(page, x + width * .25, bottom, x + width * .8);
        expect(await video.evaluate(v => v.paused)).toBe(true);
        await expect(post.getByRole("slider", { name: "Video position" })).toBeVisible();
        await expect(post.getByText(/^\d+:\d\d(\.\d)? \/ \d+:\d\d/)).toBeVisible();
        await expect(post.locator(".fy-rail")).toHaveCSS("opacity", "0");
        await expect(post.locator(".fy-progress")).toHaveCSS("opacity", "1");
        await page.screenshot({ path: info.outputPath("scrub-" + colorScheme + ".png"), scale: "css" });
        await page.mouse.up();
        await expect.poll(() => video.evaluate(v => !v.paused && v.currentTime > v.duration * .6)).toBe(true);
        expect(await pulses(page)).toEqual([[22], [15]]);
        await expect(heart).toHaveAttribute("aria-pressed", "false");
    });
}

test("Android fingers can hold, release, scrub and cancel without liking or pausing", async ({ page }, info) => {
    test.skip(info.project.name !== "android", "Touchscreen Chromium");
    const { post, video, x, y, width, bottom } = await open(page);
    const dispatch = await touch(page);
    const at = [x + width / 2, y + 180];
    await dispatch("Start", at);
    await expect.poll(() => rate(video), { timeout: 1600 }).toBe(2);
    await dispatch("End");
    expect(await rate(video)).toBe(1);
    expect(await video.evaluate(v => v.paused)).toBe(false);
    await page.waitForTimeout(100); // Preferences ignores haptics within 80 ms.
    await dispatch("Start", [x + 72, bottom]);
    await dispatch("Move", [x + width * .7, bottom]);
    await expect.poll(() => video.evaluate(v => v.paused)).toBe(true);
    await dispatch("Cancel");
    await expect.poll(() => video.evaluate(v => !v.paused)).toBe(true);
    expect(await pulses(page)).toEqual([[22], [15]]);
    await expect(post.locator("[data-fy-action=like]")).toHaveAttribute("aria-pressed", "false");
});

test("keyboard playback controls, paused seek and cancel keep viewer intent", async ({ page }) => {
    const { post, video, x, width, bottom } = await open(page);
    const speed = post.getByRole("button", { name: "Play at double speed" });
    await speed.press("Enter", { timeout: 1500 });
    expect(await rate(video)).toBe(2);
    await post.getByRole("button", { name: "Play at normal speed" }).press("Space");
    expect(await rate(video)).toBe(1);
    await video.evaluate(v => { v.pause(); v.currentTime = 1; });
    const slider = post.getByRole("slider", { name: "Video position" });
    await slider.press("Home");
    expect(await video.evaluate(v => v.currentTime)).toBeCloseTo(0);
    await slider.press("ArrowRight");
    const initial = await video.evaluate(v => v.currentTime);
    expect(initial).toBeGreaterThan(.9);
    await drag(page, x + width / 2, bottom, x + 28);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect(await video.evaluate(v => v.paused)).toBe(true);
    expect(await video.evaluate(v => v.currentTime)).toBeCloseTo(initial);
    await drag(page, x + width / 2, bottom, x + 28);
    await page.mouse.up();
    expect(await video.evaluate(v => v.paused)).toBe(true);
    expect(await video.evaluate(v => v.currentTime / v.duration)).toBeLessThan(.1);
});

test("a second finger, backgrounding and swiping away reset a hold, including a reused video", async ({ page }, info) => {
    test.skip(info.project.name !== "android", "Touchscreen Chromium");
    await page.addInitScript(() => Object.defineProperty(navigator, "deviceMemory", { configurable: true, value: 1 }));
    const { post, video, x, y } = await open(page);
    const dispatch = await touch(page);
    const first = [x + 80, y + 180];
    const start = async () => {
        await dispatch("Start", first);
        await expect.poll(() => rate(video), { timeout: 1500 }).toBe(2);
    };
    await start();
    await dispatch("Start", first, [x + 180, y + 180]);
    await expect.poll(() => rate(video)).toBe(1);
    await dispatch("End");
    await start();
    const hide = value => page.evaluate(hidden => {
        Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
        document.dispatchEvent(new Event("visibilitychange"));
    }, value);
    await hide(true);
    expect(await rate(video)).toBe(1);
    await dispatch("End");
    await hide(false);
    await start();
    await page.locator(".fy-layer [data-fy-pager]").evaluate(root => root.scrollTo({ top: root.clientHeight, behavior: "instant" }));
    const next = page.locator(".fy-layer .fy-page").nth(1);
    await expect(next).toHaveClass(/is-playing/);
    await dispatch("End");
    expect(await rate(next.locator("video"))).toBe(1);
    await expect(post).not.toHaveClass(/is-fast/);
    expect(await page.evaluate(() => window.__validForYou.debug().requests.filter(r => r.path.endsWith("/like")))).toEqual([]);
});

test("a vertical Android swipe from the seek band pages instead of scrubbing", async ({ page }, info) => {
    test.skip(info.project.name !== "android", "Touchscreen Chromium");
    const { x, width, bottom } = await open(page);
    const dispatch = await touch(page);
    await dispatch("Start", [x + width / 2, bottom]);
    for (let i = 1; i <= 8; i++) await dispatch("Move", [x + width / 2, bottom - i * 64]);
    await dispatch("End");
    await expect(page.locator(".fy-layer .fy-page").nth(1)).toHaveClass(/is-playing/);
    expect(await pulses(page)).toEqual([]);
});

test("dragging backward from the last frame does not add watched seconds, loops or pauses", async ({ page }) => {
    const { post, video, x, width, bottom } = await open(page);
    const played = await video.evaluate(v => { v.pause(); const at = v.currentTime; v.currentTime = v.duration - .1; return at; });
    await page.waitForTimeout(300); // Establish the near-end watch sample.
    await drag(page, x + width / 2, bottom, x + 28);
    await page.waitForTimeout(320); // Cross another playback sample with the thumb down.
    await page.mouse.up();
    await page.locator(".fy-layer [data-fy-pager]").evaluate(root => root.scrollTo({ top: root.clientHeight, behavior: "instant" }));
    const id = await post.getAttribute("data-fy-page");
    await page.waitForFunction(id => window.__validForYou.debug().current !== id, id);
    await page.evaluate(() => window.__validForYou.flush());
    const event = await page.evaluate(id => window.__validForYou.debug().sent.find(e => e.post_id === id && e.ended), id);
    expect(event).toMatchObject({ scrubs: 1, loops: 0, pauses: 0 });
    expect(event.watch_ms).toBeLessThanOrEqual(Math.ceil(played * 1000));
});

test("long clips offer one hint, then precise movement without a jump", async ({ page }) => {
    const { post, video, x, width, bottom } = await open(page);
    // Only the duration changes. This keeps the fixture tiny and exercises
    // the long-video mapping without downloading a minute-long clip.
    await video.evaluate(v => { v.pause(); Object.defineProperty(v, "duration", { value: 120 }); });
    const at = x + width / 2;
    await drag(page, x + 48, bottom, at);
    await expect(post.getByText("Slide up for fine control")).toBeVisible();
    const slider = post.getByRole("slider");
    const seconds = async () => Number(await slider.getAttribute("aria-valuenow"));
    const start = await seconds();
    await page.mouse.move(at, bottom - 55);
    await expect(post.getByText("Fine control")).toBeVisible();
    expect(await seconds()).toBe(start);
    await page.mouse.move(at + (width - 32) / 4, bottom - 55);
    expect(await seconds() - start).toBeGreaterThanOrEqual(7);
    expect(await seconds() - start).toBeLessThanOrEqual(8);
    await page.mouse.up();
    await drag(page, x + 48, bottom, at);
    await expect(post.getByText("Slide up for fine control")).toHaveCount(0);
    await page.mouse.up();
});

test("invisible actions cannot receive focus or taps during double speed", async ({ page }) => {
    const { post } = await open(page);
    await post.getByRole("button", { name: "Play at double speed" }).press("Enter");
    for (const target of [post.locator(".fy-owner"), post.locator("[data-fy-action=like]"), page.locator(".fy-layer .fy-header button").first()]) {
        expect(await target.evaluate(el => {
            const r = el.getBoundingClientRect();
            el.focus();
            return el === document.activeElement || el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        })).toBe(false);
    }
    await post.getByRole("button", { name: "Play at normal speed" }).press("Enter");
    await expect(post.getByRole("button", { name: "Like", exact:true })).toBeVisible();
});

test("a profile change mid-scrub restores playback without a stray action", async ({ page }) => {
    const { post, video, x, bottom, width } = await open(page);
    await drag(page, x + 50, bottom, x + width / 2);
    expect(await video.evaluate(v => v.paused)).toBe(true);
    await page.evaluate(async path => {
        const { forYouSetupAPI, profilesChanged } = await import(path);
        const setup = await forYouSetupAPI();
        profilesChanged({ selection: await setup.select((await setup.profiles())[1].id) });
    }, modulePath("for-you/profile-gate.js"));
    await page.mouse.up();
    await expect(post).not.toHaveClass(/is-scrubbing/);
    await expect.poll(() => video.evaluate(v => v.paused), { timeout: 1500 }).toBe(false);
    expect(await page.evaluate(() => window.__validForYou.debug().requests.filter(r => r.path.endsWith("/like")))).toEqual([]);
});

test("a paused clip leaves a long rail click alone", async ({ page }) => {
    const { post, video } = await open(page);
    await video.evaluate(v => v.pause());
    const heart = post.locator("[data-fy-action=like]");
    await heart.click({ delay: 450 });
    expect(await rate(video)).toBe(1);
    await expect(heart).toHaveAttribute("aria-pressed", "true", { timeout: 1200 });
});

test("a claimed Android scrub tracks its first finger and commits only on release", async ({ page }, info) => {
    test.skip(info.project.name !== "android", "Touchscreen Chromium");
    const { post, video, x, width, bottom } = await open(page);
    const dispatch = await touch(page);
    const at = [x + width * .7, bottom];
    await dispatch("Start", [x + 64, bottom]);
    await dispatch("Move", at);
    await expect(post).toHaveClass(/is-scrubbing/);
    await dispatch("Start", at, [x + width / 3, bottom - 140]);
    await expect(post).toHaveClass(/is-scrubbing/);
    await dispatch("End");
    await expect(post).not.toHaveClass(/is-scrubbing/);
    await expect.poll(() => video.evaluate(v => !v.paused && v.currentTime > v.duration * .5)).toBe(true);
    await expect(post.locator("[data-fy-action=like]")).toHaveAttribute("aria-pressed", "false");
});
