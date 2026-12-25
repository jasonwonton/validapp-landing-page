import { expect, test } from "@playwright/test";
import path from "node:path";

// A challenge's hashtag page (iPhone: HashtagHeaderCard and
// ForYouSoundLauncher.tryChallenge): what to do, and Try it. Localhost demo:
// #skate has no video with a sound; #piano's first one has "Valid theme".
test.use({ launchOptions: async ({ launchOptions, browserName }, use) => use(browserName === "chromium" ? { ...launchOptions, args: [...(launchOptions.args || []), "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } : launchOptions) });

const PHOTOS = [1, 2].map((n) => path.resolve(`tests/fixtures/for-you/photo${n}.jpg`));
const screen = (page) => page.locator(".fy-tag-screen:not(.hidden)");
const tryIt = (page) => screen(page).getByRole("button", { name: "Try it", exact: true });

async function openTag(page, tag, { query = "foryou=1&foryoudiscover=on", theme = "light" } = {}) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    await page.evaluate((name) => void window.__validForYou.openTag(name), tag);
    await expect(screen(page).getByRole("heading", { name: `#${tag}` })).toBeVisible();
    await expect(screen(page).locator(".fy-tag-challenge")).toBeVisible();
}

async function photosToPostStep(page) {
    await expect(page.getByRole("button", { name: "Upload photos or videos" })).toBeVisible({ timeout: 15_000 });
    await page.locator("[data-fy-rec-file]").setInputFiles(PHOTOS);
    await expect(page.locator("[data-fy-car-tile]")).toHaveCount(2, { timeout: 15_000 });
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.locator("[data-fy-step]")).toBeVisible();
}

async function postedBody(page) {
    await page.locator("[data-fy-step-post]").click();
    await expect(page.locator(".fy-post-status")).toContainText("Posted to For You", { timeout: 15_000 });
    const { requests } = await page.evaluate(() => window.__validForYouPost.demo());
    return requests.find((request) => request.method === "POST" && request.path.endsWith("/posts")).body;
}

for (const theme of ["light", "dark"]) test(`the challenge says what to do, with Try it under it (${theme})`, async ({ page }, info) => {
    await openTag(page, "skate", { theme });
    await expect(screen(page).locator(".fy-tag-challenge p")).toHaveText(["🛹 Kickflip week", "Land it, miss it, post it anyway."]);
    const [card, button] = await Promise.all([screen(page).locator(".fy-tag-challenge").boundingBox(), tryIt(page).boundingBox()]);
    expect(button.height).toBe(50);
    expect(button.y - (card.y + card.height)).toBeCloseTo(12, 0);
    await page.screenshot({ path: info.outputPath(`tag-try-it-${theme}.png`), animations: "disabled", scale: "css" });
});

test("a challenge without a description is just its name", async ({ page }, info) => {
    await openTag(page, "piano");
    await expect(screen(page).locator(".fy-tag-challenge p")).toHaveText(["🎹 One song"]);
    await page.screenshot({ path: info.outputPath("tag-try-it-dark-card.png"), animations: "disabled", scale: "css" });
});

test("Try it opens posting with the tag written, and the post names its challenge", async ({ page }) => {
    await openTag(page, "skate");
    await tryIt(page).click();
    await photosToPostStep(page);
    await expect(page.getByRole("button", { name: /^Caption, #skate/ })).toBeVisible();
    expect(await postedBody(page)).toMatchObject({ caption: expect.stringMatching(/^#skate ?$/), challenge_id: "f1000000-0000-4000-8000-000000000001" });
    // Back on the challenge's page, ready again.
    await expect(tryIt(page)).toBeEnabled();
});

test("its top video's sound comes along", async ({ page }) => {
    await openTag(page, "piano");
    await tryIt(page).click();
    await photosToPostStep(page);
    await expect(page.locator("[data-fy-step-sound]")).toHaveText("Valid theme");
    const body = await postedBody(page);
    expect(body).toMatchObject({ caption: expect.stringMatching(/^#piano ?$/), sound_id: "e1000000-0000-4000-8000-000000000003", sound_pick: { source: "try_it" } });
});

test("an ordinary post names no challenge", async ({ page }) => {
    await openTag(page, "skate");
    await page.evaluate(() => void window.__validForYouPost.open(null));
    await photosToPostStep(page);
    await expect(page.locator("[data-fy-step-caption]")).toHaveAccessibleName("Add a caption");
});

test("a challenge that is one of the live games opens that game, or says it isn't on now", async ({ page }) => {
    await openTag(page, "skate", { query: "foryou=1&foryoudiscover=on&fytaggame=67-challenge" });
    await tryIt(page).click();
    const game = page.getByRole("dialog", { name: "Weekly game" });
    await expect(game).toContainText("67 Challenge", { timeout: 15_000 });
    await page.goBack();
    await expect(game).toHaveCount(0);
    await expect(tryIt(page)).toBeEnabled();
    await openTag(page, "skate", { query: "foryou=1&foryoudiscover=on&fytaggame=not-on" });
    await tryIt(page).click();
    await expect(page.locator("dialog[open]").getByText("This challenge's camera game isn't available right now. Please try again later.")).toBeVisible();
});

test("watching only: the challenge, and no Try it", async ({ page }) => {
    await openTag(page, "skate", { query: "foryou=watch&foryoudiscover=on" });
    await expect(tryIt(page)).toHaveCount(0);
});
