import { expect, test } from "@playwright/test";
import { scrollToFeedPost } from "./fixtures/for-you-pager.js";

// ForYouPostCaption (iPhone): one line under the creator; a tap opens the whole
// caption, its music and the friends who liked it. Localhost demo (for-you/demo.js):
// post 3 has a long caption, post 5 friends who liked it, post 6 TikTok's music.

const post = (page, n) => page.locator("[data-fy-pager] [data-fy-page]").nth(n - 1);
const line = (page, n) => post(page, n).locator("[data-fy-caption-text]");
const toggle = (page, n, name = "Show full caption") => post(page, n).getByRole("button", { name, exact: true });

async function openAt(page, n, { query = "", theme = "light", width = 390, height = 844 } = {}) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(post(page, n)).toBeAttached({ timeout: 20_000 });
    await scrollToFeedPost(page, n - 1);
    await expect(post(page, n)).toBeInViewport({ ratio: 0.98 });
    await expect.poll(() => page.evaluate(() => { const { posts, current } = window.__validForYou.debug(); return posts.indexOf(current) + 1; })).toBe(n);
}

for (const theme of ["light", "dark"]) test(`one quiet line opens the caption and the friends who liked it (${theme})`, async ({ page }, info) => {
    await openAt(page, 5, { theme });
    await expect(line(page, 5)).toHaveText("new song cover dropping soon …");
    const box = await line(page, 5).boundingBox();
    expect(box.height).toBeLessThan(26);
    await expect(post(page, 5).locator(".fy-liked-by")).toBeHidden();
    await page.screenshot({ path: info.outputPath(`caption-closed-${theme}.png`), animations: "disabled", scale: "css" });
    await line(page, 5).click();
    await expect(post(page, 5).getByRole("button", { name: "Liked by Maya and 3 other friends" })).toBeVisible();
    await expect(post(page, 5).locator(".fy-caption-more")).toBeHidden();
    await page.screenshot({ path: info.outputPath(`caption-open-${theme}.png`), animations: "disabled", scale: "css" });
    // A tap on the open caption closes it.
    await line(page, 5).click();
    await expect(post(page, 5).locator(".fy-liked-by")).toBeHidden();
});

test("the line opens from just under it, and the video below keeps its own tap", async ({ page }) => {
    await openAt(page, 5);
    const box = await line(page, 5).boundingBox();
    await page.mouse.click(box.x + 40, box.y + box.height + 12);
    await expect(post(page, 5).locator(".fy-liked-by")).toBeVisible();
});

test("a long caption opens with nothing else behind it, and is closed again on the way back", async ({ page }, info) => {
    await openAt(page, 3);
    const closed = await line(page, 3).evaluate((el) => ({ height: el.clientHeight, whole: el.scrollHeight }));
    expect(closed.whole).toBeGreaterThan(closed.height + 1);
    expect(closed.height).toBeLessThan(26);
    await page.screenshot({ path: info.outputPath("caption-long-closed.png"), animations: "disabled", scale: "css" });
    await toggle(page, 3).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => line(page, 3).evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath("caption-long-open.png"), animations: "disabled", scale: "css" });
    await scrollToFeedPost(page, 3);
    await expect.poll(() => page.evaluate(() => { const { posts, current } = window.__validForYou.debug(); return posts.indexOf(current); })).toBe(3);
    await scrollToFeedPost(page, 2);
    await expect(toggle(page, 3)).toBeAttached();
    await expect(post(page, 3).locator(".fy-caption.is-open")).toHaveCount(0);
});

test("a short caption with nothing behind it does not open", async ({ page }) => {
    await openAt(page, 1);
    await expect(line(page, 1)).toHaveText("late night practice, don't judge");
    await expect(toggle(page, 1)).toHaveCount(0);
    await line(page, 1).click();
    await expect(post(page, 1).locator(".fy-caption.is-open")).toHaveCount(0);
});

test("the music stands in for a caption nobody wrote, then the friends' likes", async ({ page }, info) => {
    await openAt(page, 6, { query: "&fycaption=none" });
    await expect(line(page, 6)).toHaveText("♫ Golden Hour – JVKE");
    await page.screenshot({ path: info.outputPath("caption-music-closed.png"), animations: "disabled", scale: "css" });
    await line(page, 6).click();
    await expect(line(page, 6)).toBeHidden();
    await expect(post(page, 6).locator(".fy-music")).toHaveText("♫ Golden Hour – JVKE");
    await page.screenshot({ path: info.outputPath("caption-music-open.png"), animations: "disabled", scale: "css" });
    await toggle(page, 6, "Collapse caption").click();
    await expect(line(page, 6)).toBeVisible();
    await scrollToFeedPost(page, 4);
    await expect(line(page, 5)).toHaveText("Liked by Maya and 3 others");
    // Nothing at all on a post with neither.
    await expect(post(page, 4).locator("[data-fy-caption]")).toHaveCount(0);
});

test("a caption with music shows both once opened", async ({ page }, info) => {
    await openAt(page, 6);
    await expect(line(page, 6)).toHaveText("first try at the kickflip 🛹 #skate …");
    await line(page, 6).click({ position: { x: 20, y: 10 } });
    await expect(post(page, 6).locator(".fy-music")).toBeVisible();
    await page.screenshot({ path: info.outputPath("caption-with-music-open.png"), animations: "disabled", scale: "css" });
});
