import { expect, test } from "@playwright/test";
import { scrollToFeedPost } from "./fixtures/for-you-pager.js";

// CameraFilterMadeWithTag (iPhone): "Made with Golden Hour" in a post's open
// caption, whose tap puts the filter on in the camera. Localhost demo:
// ?fymadewith=<name> puts it on posts 5 (friends liked it) and 6 (music).
test.use({ serviceWorkers: "block" });

const post = (page, n) => page.locator("[data-fy-pager] [data-fy-page]").nth(n - 1);
const tag = (page, n) => post(page, n).getByRole("button", { name: "Made with Golden Hour", exact: true });

async function openAt(page, n, { query = "&fymadewith=Golden%20Hour", theme = "light", wear = true } = {}) {
    // The app hands For You `wearFilter`; here a stand-in that stays open until the test closes it.
    await page.route("**/app/app.js", async (route) => {
        const response = await route.fetch();
        const before = "notifications: () => (demoMode";
        const body = await response.text();
        expect(body).toContain(before);
        await route.fulfill({ response, body: body.replace(before, `wearFilter: ${wear ? "(filter) => new Promise((done) => { (window.__worn ||= []).push(filter); window.__closeCamera = done; })" : "undefined"}, ${before}`) });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(post(page, n)).toBeAttached({ timeout: 20_000 });
    await scrollToFeedPost(page, n - 1);
    await expect.poll(() => page.evaluate(() => { const { posts, current } = window.__validForYou.debug(); return posts.indexOf(current) + 1; })).toBe(n);
}

for (const theme of ["light", "dark"]) test(`the open caption names the filter between the music and the likes (${theme})`, async ({ page }, info) => {
    await openAt(page, 5, { theme });
    await expect(tag(page, 5)).toBeHidden();
    await post(page, 5).locator("[data-fy-caption-text]").click();
    await expect(tag(page, 5)).toBeVisible();
    const [own, art, likes] = await Promise.all([tag(page, 5).boundingBox(), post(page, 5).locator(".fy-made-with-art").boundingBox(), post(page, 5).locator(".fy-liked-by").boundingBox()]);
    expect([own.height, art.width, art.height]).toEqual([44, 28, 28]);
    expect(own.y).toBeLessThan(likes.y);
    await page.screenshot({ path: info.outputPath(`made-with-${theme}.png`), animations: "disabled", scale: "css" });
});

test("a tap opens the camera with that filter, and the post waits until it closes", async ({ page }) => {
    await openAt(page, 6);
    await post(page, 6).locator("[data-fy-caption-text]").click({ position: { x: 4, y: 8 } });
    await tag(page, 6).click();
    await expect.poll(() => page.evaluate(() => window.__worn)).toEqual([{ id: "f1000000-0000-4000-8000-000000000004", name: "Golden Hour" }]);
    await expect.poll(() => post(page, 6).locator("video").evaluate((video) => video.paused)).toBe(true);
    // One tap, one camera.
    await tag(page, 6).click();
    expect(await page.evaluate(() => window.__worn.length)).toBe(1);
    await page.evaluate(() => window.__closeCamera());
    await expect(tag(page, 6)).toBeVisible();
    await tag(page, 6).click();
    await expect.poll(() => page.evaluate(() => window.__worn.length)).toBe(2);
});

test("it stands in for a caption nobody wrote", async ({ page }, info) => {
    await openAt(page, 5, { query: "&fymadewith=Golden%20Hour&fycaption=none" });
    await expect(post(page, 5).locator("[data-fy-caption-text]")).toHaveText("Made with Golden Hour");
    await page.screenshot({ path: info.outputPath("made-with-line.png"), animations: "disabled", scale: "css" });
});

test("a long filter name stays on one line", async ({ page }) => {
    await openAt(page, 5, { query: `&fymadewith=${"Very%20long%20name%20".repeat(6)}` });
    await post(page, 5).locator("[data-fy-caption-text]").click();
    const box = await post(page, 5).locator(".fy-made-with").boundingBox();
    expect(box.height).toBe(44);
    expect(box.x + box.width).toBeLessThan(390 - 60);
});

test("nothing without a way to wear it", async ({ page }) => {
    await openAt(page, 5, { wear: false });
    await post(page, 5).locator("[data-fy-caption-text]").click();
    await expect(post(page, 5).locator(".fy-liked-by")).toBeVisible();
    await expect(tag(page, 5)).toHaveCount(0);
});
