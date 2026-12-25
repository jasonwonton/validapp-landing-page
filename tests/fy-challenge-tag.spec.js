import { expect, test } from "@playwright/test";
import { scrollToFeedPost } from "./fixtures/for-you-pager.js";
import { pretendReader } from "./fixtures/pretend-reader.js";

// ForYouChallengeTag (iPhone): "Play: Slice the fruit" on a video made in a
// camera challenge. Localhost demo: ?fychallenge=<game> puts it on post 6.
test.use({ serviceWorkers: "block", launchOptions: async ({ browserName }, use) => use(browserName === "chromium" ? { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } : {}) });

const post = (page) => page.locator("[data-fy-pager] [data-fy-page]").nth(5);
const tag = (page) => post(page).locator(".fy-challenge-tag");
const game = (page) => page.getByRole("dialog", { name: "Weekly game" });

async function openAt(page, query, theme = "light") {
    await page.route("https://validappcdn.com/**", (route) => route.abort());
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(post(page)).toBeAttached({ timeout: 20_000 });
    await scrollToFeedPost(page, 5);
    await expect.poll(() => page.evaluate(() => { const { posts, current } = window.__validForYou.debug(); return posts.indexOf(current); })).toBe(5);
}

for (const theme of ["light", "dark"]) test(`the tag names the challenge between the creator and the caption (${theme})`, async ({ page }, info) => {
    await openAt(page, "&fychallenge=hand-ninja", theme);
    await expect(tag(page)).toHaveText("Play: Slice the fruit");
    const [owner, own, pill, caption] = await Promise.all([".fy-owner-row", ".fy-challenge-tag", ".fy-challenge-tag > span", ".fy-caption"].map((name) => post(page).locator(name).boundingBox()));
    // 8 apart, as on the iPhone; the creator's name has 12.5 of finger room around it.
    expect(own.y - (owner.y + owner.height - 12.5)).toBeCloseTo(8, 0);
    expect(caption.y - (own.y + own.height)).toBeCloseTo(8, 0);
    expect([Math.round(own.height), Math.round(pill.height)]).toEqual([44, 36]);
    await page.screenshot({ path: info.outputPath(`play-tag-${theme}.png`), animations: "disabled", scale: "css" });
});

test("a tap opens that challenge on its camera, and Back returns to the video and its tag", async ({ page, browserName }, info) => {
    test.skip(browserName !== "chromium", "Synthetic browser camera is Chromium-only.");
    await openAt(page, "&fychallenge=hand-ninja");
    await tag(page).click();
    await expect(game(page)).toBeVisible({ timeout: 15_000 });
    await expect(game(page)).toContainText("Hand Ninja");
    await page.screenshot({ path: info.outputPath("play-tag-game.png"), animations: "disabled", scale: "css" });
    expect(await page.evaluate(() => window.__validForYou.debug().shown ?? null)).not.toBe(true);
    await page.goBack();
    await expect(game(page)).toHaveCount(0);
    await expect(tag(page)).toBeVisible();
    // The feed answers again, so the tag opens the game a second time.
    await tag(page).click();
    await expect(game(page)).toBeVisible({ timeout: 15_000 });
});

test("a finished round goes on to the camera's review, and closing that returns to the video", async ({ page, browserName }) => {
    test.setTimeout(100_000);
    test.skip(browserName !== "chromium", "Synthetic browser camera is Chromium-only.");
    await pretendReader(page);
    await openAt(page, "&fychallenge=arm-sprint&ingest=1");
    await tag(page).click();
    await expect(game(page).locator("[data-start]")).toBeEnabled({ timeout: 20_000 });
    await game(page).locator("[data-start]").click();
    await expect(game(page).locator("[data-result]")).toBeVisible({ timeout: 50_000 });
    await game(page).getByRole("button", { name: "Share", exact: true }).click();
    await game(page).getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.locator(".weekly-game-dialog")).toHaveCount(0);
    const review = page.locator("[data-chat-media-dialog]");
    await expect(review.getByLabel("Video preview")).toBeVisible({ timeout: 20_000 });
    await expect(review.locator(".chat-media-publish")).toBeEnabled();
    await review.evaluate((sheet) => sheet.close());
    await expect(tag(page)).toBeVisible();
    await tag(page).click();
    await expect(game(page)).toBeVisible({ timeout: 15_000 });
});

test("no tag for a game the web doesn't list, or while its camera games are off", async ({ page }) => {
    for (const query of ["&fychallenge=not-a-game", "&fychallenge=hand-ninja&cameragames=0", ""]) {
        await openAt(page, query);
        await expect(post(page).locator(".fy-caption")).toBeVisible();
        await page.waitForTimeout(400);
        await expect(tag(page)).toHaveCount(0);
    }
});
