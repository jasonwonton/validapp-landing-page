import { expect, test } from "@playwright/test";

const layer = page => page.locator(".fy-layer");
async function start(page, theme = "light", reducedMotion = "no-preference") {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion });
    await page.goto("/app/?demo=1&signin=1&tab=feed&recap=off&foryou=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(layer(page).locator(".fy-page").first()).toBeInViewport({ ratio: .95 });
    const client = await page.context().newCDPSession(page);
    return async (type, x, y = 388) => {
        await client.send("Input.dispatchTouchEvent", {
            type: "touch" + type, touchPoints: x == null ? [] : [{ x, y }],
        });
    };
}

for (const theme of ["light", "dark"]) test("a horizontal swipe turns between a video and Feed in " + theme, async ({ page }, info) => {
    const touch = await start(page, theme);
    const original = await page.evaluate(() => window.__validForYou.debug().current);
    const bounds = () => page.evaluate(() => [innerWidth, innerHeight, document.documentElement.scrollWidth, document.querySelector("#bottomNav").getBoundingClientRect().top]);
    const initial = await bounds();
    await touch("Start", 294);
    await touch("Move", 249);
    await touch("Move", 122);
    await expect(layer(page)).toHaveClass(/is-turning/);
    expect(await bounds()).toEqual(initial);
    await page.screenshot({ path: info.outputPath("feed-turn-" + theme + ".png"), scale: "css" });
    await touch("End");
    await expect(layer(page)).toBeHidden();
    await expect(page.locator(".fy-switch-host")).toBeVisible();
    await touch("Start", 68, 453);
    await touch("Move", 127, 454);
    await touch("Move", 302, 455);
    await touch("End");
    await expect(layer(page)).toBeVisible();
    await expect(layer(page)).not.toHaveClass(/is-turning/);
    await expect.poll(() => page.evaluate(() => window.__validForYou.debug().current)).toBe(original);
});

test("short and canceled swipes stay put and reduced motion still switches modes", async ({ page }) => {
    const touch = await start(page, "light", "reduce");
    await touch("Start", 284);
    await touch("Move", 265);
    await touch("End");
    await expect(layer(page)).toBeVisible();
    await touch("Start", 284);
    await touch("Move", 85);
    await touch("Cancel");
    await expect(layer(page)).toBeVisible();
    await touch("Start", 284);
    await touch("Move", 134);
    await touch("Move", 80);
    await touch("End");
    await expect(layer(page)).toBeHidden();
    await page.locator(".fy-switch-host [data-fy-mode=for-you]").click();
    await expect(layer(page)).toBeVisible();
    await expect(layer(page)).not.toHaveClass(/is-turning/);
});

test("taps switch pages while vertical scrolling and canceled turns preserve the feed", async ({ page }) => {
    const touch = await start(page);
    await touch("Start", 234, 415);
    await touch("Move", 228, 344);
    await touch("Move", 152, 269);
    await touch("End");
    await expect(layer(page)).not.toHaveClass(/is-turning/);
    await expect(layer(page)).toBeVisible();
    await layer(page).locator("[data-fy-mode=feed]").click();
    await expect(layer(page)).toBeHidden();
    await expect(page.locator("body")).not.toHaveClass(/fy-turning/);
    const before = await page.evaluate(() => { window.scrollTo(0, 320); return scrollY; });
    await touch("Start", 76, 397);
    await touch("Move", 133, 397);
    await touch("Cancel");
    await expect(layer(page)).toBeHidden();
    expect(await page.evaluate(() => scrollY)).toBe(before);
    await page.locator(".fy-switch-host [data-fy-mode=for-you]").click();
    await expect(layer(page)).toBeVisible();
    await expect(layer(page)).not.toHaveClass(/is-turning/);
});

test("an interrupted drag cannot leave a stale For You preview over another tab", async ({ page }) => {
    const touch = await start(page);
    await touch("Start", 267);
    await touch("Move", 187);
    await expect(layer(page)).toHaveClass(/is-turning/);
    await page.evaluate(() => document.querySelector('#bottomNav [data-panel="chats"]').click());
    await touch("End");
    await expect(layer(page)).toBeHidden();
    await expect(page.locator("body")).not.toHaveClass(/fy-turning/);
    await page.locator('#bottomNav [data-panel="feed"]').click();
    await expect(layer(page)).toBeVisible();
});
