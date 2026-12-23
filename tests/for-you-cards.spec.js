import { expect, test } from "@playwright/test";

async function open(page, variant = "mixed") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fycards=${variant}`);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("[data-fy-page]").first()).toBeVisible();
}
const debug = page => page.evaluate(() => window.__validForYou.debug());
const go = (page, index) => page.locator("[data-fy-pager]").evaluate((root, at) => root.scrollTo({ top: at * root.clientHeight, behavior: "instant" }), index);

for (const colorScheme of ["light", "dark"]) test("caught up and replay pages separate real posts, without playing video or counting views · " + colorScheme, async ({ page }, info) => {
    await page.setViewportSize({ width: colorScheme === "light" ? 320 : 393, height: colorScheme === "light" ? 568 : 851 });
    await page.emulateMedia({ colorScheme });
    await open(page);
    const cards = page.locator("[data-fy-card]");
    await expect(cards).toHaveCount(2);
    const { posts } = await debug(page);
    await go(page, 1);
    await expect.poll(async () => (await debug(page)).current).toBe(posts[1]);
    await page.keyboard.press("ArrowDown");
    await expect(cards.first()).toBeInViewport({ ratio: 0.97 });
    await expect(cards.first()).toContainText("You're all caught up 🎉");
    await expect.poll(async () => (await debug(page)).current).toBeNull();
    await expect(cards.locator("video, .fy-rail, [data-fy-page]")).toHaveCount(0);
    await expect.poll(() => page.locator(".fy-pager video").evaluateAll(videos => videos.every(v => v.paused))).toBe(true);
    await page.evaluate(() => window.__validForYou.flush());
    const { sent } = await debug(page);
    expect(sent.every(event => posts.slice(0, 2).includes(event.post_id))).toBe(true);
    await page.screenshot({ path: info.outputPath("caught-up-" + colorScheme + ".png"), scale: "css" });
    await cards.first().getByRole("button", { name: "Keep watching" }).click();
    await expect.poll(async () => (await debug(page)).current).toBe(posts[2]);
    await expect(page.locator("[data-fy-page]").nth(2)).toBeInViewport({ ratio: 0.999 });
    await page.keyboard.press("ArrowDown");
    await expect(cards.last()).toBeInViewport({ ratio: 0.97 });
    await expect(cards.last()).toContainText("You've seen everything new");
    await expect.poll(async () => (await debug(page)).current).toBeNull();
    await page.keyboard.press("ArrowDown");
    await expect.poll(async () => (await debug(page)).current).toBe(posts[3]);
    await expect(cards).toHaveCount(2);
});

test("popular pill dismisses after the first swipe, remains dismissed on return", async ({ page }, info) => {
    await open(page, "popular");
    const pill = page.getByText("Nothing new from your school yet · Here's what's popular");
    await expect(pill).toBeVisible();
    await page.screenshot({ path: info.outputPath("caught-up-popular.png"), scale: "css" });
    await go(page, 1);
    await expect(pill).toBeHidden();
    await go(page, 0);
    await expect(page.locator("[data-fy-page]").first()).toBeInViewport();
    await expect(pill).toBeHidden();
});

test("the popular pill fades without a gesture and never covers playback controls", async ({ page }) => {
    await open(page, "popular");
    const pill = page.locator(".fy-popular-pill");
    await expect(pill).toHaveCSS("pointer-events", "none");
    await expect(pill).toBeHidden({ timeout: 5500 });
});

test("a first-page replay introduction cannot start an unseen post", async ({ page }) => {
    await open(page, "replay");
    const card = page.locator('[data-fy-card="replay"]');
    await expect(card).toBeInViewport({ ratio: 0.99 });
    await expect.poll(async () => (await debug(page)).current).toBeNull();
    await page.evaluate(() => window.__validForYou.flush());
    expect((await debug(page)).sent).toEqual([]);
    await card.getByRole("button", { name: "Keep watching" }).click();
    const first = (await debug(page)).posts[0];
    await expect.poll(async () => (await debug(page)).current).toBe(first);
});
