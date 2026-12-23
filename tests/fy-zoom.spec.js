import { expect, test } from "@playwright/test";
import { scrollToFeedPost } from "./fixtures/for-you-pager.js";
import { serveVideoRanges } from "./fixtures/for-you-video.js";

async function open(page, index, theme) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme });
    if (!index) await serveVideoRanges(page);
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1" + (index ? "" : "&fysetup=two"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const post = page.locator(".fy-layer [data-fy-page]").nth(index);
    await expect(post).toBeAttached();
    if (index) {
        await expect.poll(() => page.evaluate(() => window.__validForYou.debug().current)).toBeTruthy();
        await scrollToFeedPost(page, index);
    }
    await expect(post).toBeInViewport({ ratio: .98 });
    await expect.poll(() => page.evaluate(() => window.__validForYou.debug().current)).toBe(await post.getAttribute("data-fy-page"));
    const session = await page.context().newCDPSession(page);
    const touch = (type, ...points) => session.send("Input.dispatchTouchEvent", {
        type: "touch" + type, touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
    const media = post.locator(".fy-media");
    const scale = () => media.evaluate(m => m.getBoundingClientRect().width / m.offsetWidth);
    return { post, touch, media, scale };
}

for (const [theme, index] of [["light", 2], ["dark", 0]]) {
    test("pinch just the " + (index ? "carousel" : "playing video") + " in " + theme, async ({ page, browserName }, info) => {
        test.skip(browserName !== "chromium" || !test.info().project.use.hasTouch);
        const { post, touch, scale, media } = await open(page, index, theme);
        const video = post.locator("video");
        if (!index) await expect.poll(() => video.evaluate(v => !v.paused && v.readyState >= 2)).toBe(true);
        const rail = post.locator(".fy-rail");
        const like = rail.locator("[data-fy-action=like]");
        const before = await like.getAttribute("aria-pressed");
        await touch("Start", [120, 320]);
        if (!index) await expect.poll(() => video.evaluate(v => v.playbackRate)).toBe(2);
        await touch("Start", [120, 320], [220, 320]);
        await touch("Move", [90, 340], [290, 340]);
        await expect.poll(scale, { timeout: 1500 }).toBeCloseTo(2);
        const frame = await post.boundingBox();
        const zoom = await media.boundingBox();
        expect(zoom.x + (170 - frame.x) * 2).toBeCloseTo(190);
        expect(zoom.y + (320 - frame.y) * 2).toBeCloseTo(340);
        await expect(rail).toHaveCSS("opacity", "0");
        await expect(rail).toHaveJSProperty("inert", true);
        if (!index) {
            expect(await video.evaluate(v => [v.paused, v.playbackRate])).toEqual([false, 1]);
        }
        await touch("Move", [10, 340], [380, 340]);
        await expect.poll(scale).toBeCloseTo(3);
        await touch("Move", [170, 340], [200, 340]);
        await expect.poll(scale).toBeCloseTo(.6);
        expect(await page.evaluate(() => visualViewport.scale)).toBeCloseTo(1);
        await page.screenshot({ path: info.outputPath("zoom-" + theme + ".png") });
        await touch("End");
        await expect.poll(scale).toBeCloseTo(1);
        await expect(rail).toHaveCSS("opacity", "1");
        await expect(rail).toHaveJSProperty("inert", false);
        await expect(like).toHaveAttribute("aria-pressed", before);
        await expect(post).toBeInViewport({ ratio: .98 });
        if (index) expect(await post.locator(".fy-carousel").evaluate(c => c.scrollLeft)).toBe(0);
    });
}

test("background and rapid return leave the same post usable", async ({ page }, info) => {
    test.skip(info.project.name !== "android", "Touchscreen Chromium");
    const { post, touch, scale } = await open(page, 0, "light");
    const start = () => touch("Start", [120, 320], [220, 320]);
    await start();
    await touch("Move", [90, 340], [290, 340]);
    await expect.poll(scale).toBeCloseTo(2);
    await touch("End");
    await start();
    await touch("Move", [80, 320], [240, 320]);
    await expect.poll(scale).toBeGreaterThan(1.5);
    await page.waitForTimeout(350); // The first spring has finished by now.
    expect(await scale()).toBeGreaterThan(1.5);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect.poll(scale).toBe(1);
    await touch("Cancel");
    await expect(post.locator(".fy-rail")).toHaveJSProperty("inert", false);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await start();
    await touch("Move", [90, 340], [290, 340]);
    await expect.poll(scale).toBeCloseTo(2);
    await touch("End");
    expect(await scale()).toBe(1);
    const id = await post.getAttribute("data-fy-page");
    await scrollToFeedPost(page, 1);
    await page.waitForFunction(id => window.__validForYou.debug().current !== id, id);
    await page.evaluate(() => window.__validForYou.flush());
    const event = await page.evaluate(id => window.__validForYou.debug().sent.find(e => e.post_id === id && e.ended), id);
    expect(event.zooms).toBe(3);
});

test("a finger can rejoin without a jump and the last lift outside the post releases it", async ({ page }) => {
    const { post, media } = await open(page, 2, "dark");
    await page.emulateMedia({ reducedMotion: "reduce" });
    const scales = await media.evaluate(el => {
        const fire = (type, xs, target = el) => {
            const event = new Event(type, { bubbles: true, cancelable: true });
            event.touches = xs.map((clientX, identifier) => ({ identifier, clientX, clientY: 250, target: el }));
            event.changedTouches = [];
            target.dispatchEvent(event);
            return el.getBoundingClientRect().width / el.offsetWidth;
        };
        fire("touchstart", [120, 200]);
        const initial = fire("touchmove", [80, 240]);
        fire("touchend", [80]);
        fire("touchstart", [80, 160]);
        const rejoined = fire("touchmove", [80, 160]);
        const moved = fire("touchmove", [80, 180]);
        fire("touchend", [80]);
        const ended = fire("touchend", [], document.body);
        return [initial, rejoined, moved, ended];
    });
    expect(scales).toEqual([2, 2, 2.5, 1]);
    await expect(post.locator(".fy-rail")).toHaveJSProperty("inert", false);
});
