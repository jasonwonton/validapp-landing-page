import { expect, test } from "@playwright/test";
import { scrollToFeedPost } from "./fixtures/for-you-pager.js";

const feed = page => page.locator(".fy-switch-host [data-fy-mode=feed]");
const layer = page => page.locator(".fy-layer");
const rootPost = (page, index) => layer(page).locator("[data-fy-page]").nth(index);
const debug = page => page.evaluate(() => window.__validForYou.debug());

async function photos(page, index = 2, theme = "light") {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto("/app/?demo=1&signin=1&tab=feed&recap=off&foryou=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const post = rootPost(page, index);
    if (index >= 6) {
        await expect(rootPost(page, 4)).toBeAttached();
        await scrollToFeedPost(page, 4);
    }
    await expect(post).toBeAttached();
    await scrollToFeedPost(page, index);
    await expect(post).toBeInViewport({ ratio: .98 });
    await expect.poll(async () => (await debug(page)).current).toBe((await debug(page)).posts[index]);
    await expect(post.locator("[data-fy-carousel]")).toBeVisible();
    return post;
}

async function drag(target, kind) {
    await target.evaluate((el, kind) => {
        const point = (clientX, clientY, identifier = 7) => ({ clientX, clientY, identifier });
        function touch(type, p, extra = []) {
            const event = new Event(type, { bubbles: true, cancelable: true });
            event.touches = /end|cancel/.test(type) ? [] : [p, ...extra];
            event.changedTouches = [p];
            el.dispatchEvent(event);
            if (event.defaultPrevented) throw Error("Stole the native gesture");
        }
        const from = point(230, 210);
        const to = point(kind === "short" ? 170 : 80, kind === "diagonal" ? 315 : 210);
        touch("touchstart", from);
        if (kind === "pinch") touch("touchstart", from, [point(179, 237, 8)]);
        if (kind === "vertical first") touch("touchmove", point(226, 263));
        if (kind === "right first") touch("touchmove", point(266, 217));
        touch("touchmove", to);
        touch(kind === "cancel" ? "touchcancel" : "touchend", to);
    }, kind);
}

for (const theme of ["light", "dark"]) test("a fresh left swipe past the final photo opens Feed in " + theme, async ({ page, context }, info) => {
    test.skip(info.project.name !== "android", "Native touch via Chromium");
    const index = theme === "dark" ? 2 : 6;
    const post = await photos(page, index, theme);
    const cdp = await context.newCDPSession(page);
    const touch = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x ? [{ x, y: 208 }] : [] });
    const slide = async () => {
        await touch("touchStart", 235);
        for (let x = 215; x >= 55; x -= 20) await touch("touchMove", x);
        await touch("touchEnd");
    };
    if (index === 6) {
        const counter = await post.locator("[data-fy-counter]").boundingBox();
        const header = await layer(page).locator(".fy-header").boundingBox();
        const rail = await post.locator(".fy-rail").boundingBox();
        expect(counter.y).toBeGreaterThanOrEqual(header.y + header.height);
        expect(counter.y + counter.height).toBeLessThanOrEqual(rail.y);
        for (const count of ["2/3", "3/3"]) {
            await slide();
            await expect(post.locator("[data-fy-counter]")).toHaveText(count);
            await expect(layer(page)).toBeVisible();
        }
    }
    await slide();
    await expect(layer(page)).toBeHidden({ timeout: 1500 });
    await expect(feed(page)).toHaveAttribute("aria-pressed", "true");
    expect(await page.evaluate(() => sessionStorage.getItem("valid:forYou.mode"))).toBe("feed");
    await page.screenshot({ path: info.outputPath("fy-swipe-" + theme + ".png"), scale: "css", animations: "disabled" });
    await page.locator(".fy-switch-host [data-fy-mode=for-you]").click();
    await expect(post).toBeInViewport({ ratio: .98 });
    if (index === 6) await expect(post.locator("[data-fy-counter]")).toHaveText("3/3");
    expect((await debug(page)).requests.some(r => r.path.endsWith("/like"))).toBe(false);
});

test("a cancelled, short, pinched or off-axis gesture stays on the photo", async ({ page }) => {
    const post = await photos(page);
    const carousel = post.locator("[data-fy-carousel]");
    for (const kind of ["short", "cancel", "pinch", "diagonal", "vertical first", "right first"]) {
        await drag(carousel, kind);
        await expect(layer(page)).toBeVisible();
    }
    await drag(post.locator(".fy-rail"), "left");
    await expect(layer(page)).toBeVisible();
    await drag(carousel, "left");
    await expect(layer(page)).toBeHidden({ timeout: 1300 });
});

test("a share sheet and a linked photo never switch the root feed", async ({ page }) => {
    const post = await photos(page);
    await post.locator("[data-fy-action=share]").click();
    await expect(page.locator("dialog[open]")).toBeVisible();
    await drag(post.locator("[data-fy-carousel]"), "left");
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(layer(page)).toBeVisible();
    await page.evaluate(() => void window.__validForYou.openPost(window.__validForYou.debug().posts[2]));
    const link = page.locator(".fy-post-route:not(.hidden)");
    await expect(link.locator("[data-fy-carousel]")).toBeVisible();
    await drag(link.locator("[data-fy-carousel]"), "left");
    await drag(post.locator("[data-fy-carousel]"), "left");
    await link.locator("[data-fy-close]").click();
    await expect(layer(page)).toBeVisible();
    await expect(post).toBeInViewport({ ratio: .98 });
});

test("tall screens keep every photo exactly one viewport wide before it loads", async ({ page }) => {
    const post = await photos(page, 6);
    await page.setViewportSize({ width: 393, height: 778 });
    const sizes = await post.locator("[data-fy-carousel]").evaluate(strip => {
        for (const img of strip.querySelectorAll("img")) img.removeAttribute("src");
        return [strip.clientWidth, strip.scrollWidth, ...Array.from(strip.children, c => c.offsetWidth)];
    });
    const width = sizes[0];
    expect(sizes).toEqual([width, 3 * width, width, width, width]);
});

test("a quick jump on a low-memory phone loads every photo even if scrollend arrives first", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "deviceMemory", { value: 2 }));
    const post = await photos(page, 6);
    await expect.poll(() => post.locator("[data-fy-photo]").evaluateAll(images =>
        images.filter(image => image.complete && image.naturalWidth > 0).length
    ), { timeout: 2500 }).toBe(3);
});
