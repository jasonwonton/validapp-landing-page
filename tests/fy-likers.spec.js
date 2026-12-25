import { expect, test } from "@playwright/test";
import { scrollToFeedPost } from "./fixtures/for-you-pager.js";
import { modulePath } from "./fixtures/app-modules.js";

const pageFive = page => page.locator("[data-fy-pager] [data-fy-page]").nth(4);
const opener = page => pageFive(page).getByRole("button", { name: /^Liked by / });
// The friends' likes wait behind the caption's one line (fy-caption.spec.js).
const openCaption = post => post.locator("[data-fy-caption-text]").click();
const sheet = page => page.getByRole("dialog", { name: "Liked by your friends" });
const block = (page, personId, viewerId = "demo-user") => page.evaluate(detail =>
    dispatchEvent(new CustomEvent("valid:block-change", { detail })), { personId, viewerId, blocked: true });

async function open(page, theme = "light") {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(pageFive(page)).toBeAttached();
    await scrollToFeedPost(page, 4);
    await expect(pageFive(page)).toBeInViewport({ ratio: 0.98 });
    await openCaption(pageFive(page));
    await expect(opener(page)).toBeVisible({ timeout: 1500 });
}

for (const theme of ["light", "dark"]) test("friends who liked a main post open in " + theme, async ({ page }, info) => {
    await open(page, theme);
    const row = opener(page);
    await expect(row).toHaveAccessibleName("Liked by Maya and 3 other friends");
    await expect(row.locator(".fy-avatar")).toHaveCount(3);
    await expect(row).toHaveText("Liked by Maya and 3 others");
    expect((await row.boundingBox()).height).toBeGreaterThanOrEqual(44);
    const video = pageFive(page).locator("video");
    await expect.poll(() => video.evaluate(el => !el.paused && el.readyState >= 2)).toBe(true);
    await row.focus();
    await page.screenshot({ path: info.outputPath("fy-likers-row-" + theme + ".png"), animations: "disabled", scale: "css" });
    await page.keyboard.press("Enter");
    const dialog = sheet(page);
    await expect(dialog).toBeVisible();
    await expect(video).toHaveJSProperty("paused", true);
    await expect(dialog).toContainText("and 1 more friend");
    await expect(dialog.locator(".fy-sheet-row")).toHaveCount(3);
    await expect(dialog.locator(".fy-sheet-row").first()).toContainText("Maya");
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("fy-likers-" + theme + ".png"), animations: "disabled", scale: "css" });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(row).toBeFocused();
    await expect(video).toHaveJSProperty("paused", false);
    await row.click();
    await dialog.getByRole("button", { name: /Maya/ }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator("#classmateProfileDialog")).toBeVisible();
    await expect(page.locator("#classmateProfileDialog")).toContainText("Maya");
    await expect(page.locator(".fy-profile-screen:not(.hidden)")).toHaveCount(0);
});

test("alt cards never expose a friend association from a stale payload", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    const html = await page.evaluate(async path => (await import(path)).postPageMarkup({
        id: "test", owner: { identity_kind: "alt", username: "creator" },
        liked_by_friends: [{ user_id: "classmate-1", first_name: "LeakedName", profile_picture_url: "/leaked.jpg" }],
        liked_by_friends_count: 2,
    }), modulePath("for-you/view.js"));
    expect(html).not.toMatch(/LeakedName|leaked.jpg|Liked by/);
});

test("a block closes the list and filters portraits through paging and sign-out", async ({ page }) => {
    await open(page);
    await opener(page).click();
    await block(page, "classmate-1", "another-viewer");
    await expect(sheet(page)).toContainText("Maya");
    await block(page, "classmate-1");
    await expect(sheet(page)).toHaveCount(0);
    await expect(opener(page)).toContainText("Noah");
    await expect(opener(page).locator(".fy-avatar")).toHaveCount(2);
    await scrollToFeedPost(page, 0);
    await expect(pageFive(page).locator(".fy-info")).toHaveCount(0);
    await scrollToFeedPost(page, 4);
    await openCaption(pageFive(page));
    await opener(page).click();
    await expect(sheet(page)).not.toContainText("Maya");
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.locator(".fy-liked-by")).toHaveCount(0);
});

const route = page => page.locator(".fy-post-route:not(.hidden)");
async function linkedPost(page) {
    await page.evaluate(() => void window.__validForYou.openPost(window.__validForYou.debug().posts[4]));
    await openCaption(route(page));
    await expect(route(page).locator(".fy-liked-by")).toBeVisible();
}

for (const linked of [false, true]) test((linked ? "linked" : "feed") + " video stays paused under the topmost friend profile until Back", async ({ page }, info) => {
    await open(page);
    if (linked) await linkedPost(page);
    const post = linked ? route(page) : pageFive(page);
    const video = post.locator("video");
    await expect.poll(() => video.evaluate(el => !el.paused && el.readyState >= 2)).toBe(true);
    await post.locator(".fy-liked-by").click();
    await sheet(page).getByRole("button", { name: /Maya/ }).click();
    const profile = page.locator("#classmateProfileDialog");
    await expect(profile).toBeVisible();
    await expect(profile).toContainText("Maya");
    await expect(page.locator("#classmateProfileStatus")).toHaveText("");
    await expect.poll(() => page.evaluate(() => history.state.detail)).toBe("classmateProfileDialog");
    await page.screenshot({ path: info.outputPath("fy-likers-review-" + (linked ? "linked" : "feed") + ".png"), animations: "disabled", scale: "css" });
    expect.soft(await profile.evaluate(el => el.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)))).toBe(true);
    expect.soft(await video.evaluate(el => el.paused)).toBe(true);
    await page.goBack();
    await expect(profile).toBeHidden();
    await expect(post.locator(".fy-liked-by")).toBeInViewport();
    await expect.poll(() => video.evaluate(el => !el.paused && el.readyState >= 2)).toBe(true);
    if (linked) await expect(pageFive(page).locator("video")).toHaveJSProperty("paused", true);
});

for (const [width, height] of [[640, 320], [844, 390], [320, 480]]) test("likes remain reachable at " + width + "x" + height, async ({ page }, info) => {
    await open(page);
    await page.setViewportSize({ width, height });
    await expect(opener(page)).toBeInViewport({ ratio: .98, timeout: 2100 });
    const rect = await opener(page).boundingBox();
    expect(rect.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: info.outputPath("fy-likers-review-" + width + ".png"), animations: "disabled", scale: "css" });
    await opener(page).click({ timeout: 2400 });
    await expect(sheet(page)).toBeVisible();
    await sheet(page).getByRole("button", { name: /Ava/ }).click();
    await expect(page.locator("#classmateProfileDialog")).toContainText("Ava");
});

test("Back from a friend profile preserves a manual feed pause", async ({ page }) => {
    await open(page);
    const video = pageFive(page).locator("video");
    await expect.poll(() => video.evaluate(el => !el.paused)).toBe(true);
    await pageFive(page).getByRole("button", { name: "Video", exact: true }).click();
    await expect(video).toHaveJSProperty("paused", true);
    await opener(page).click();
    await sheet(page).getByRole("button", { name: /Maya/ }).click();
    await expect.poll(() => page.evaluate(() => history.state.detail)).toBe("classmateProfileDialog");
    await page.goBack();
    await expect(page.locator("#classmateProfileDialog")).toBeHidden();
    await expect(opener(page)).toBeInViewport();
    expect(await video.evaluate(el => el.paused)).toBe(true);
});

for (const linked of [false, true]) test((linked ? "linked" : "feed") + " stays covered through a background visit and resumes on Back", async ({ page }) => {
    await open(page);
    if (linked) await linkedPost(page);
    const post = linked ? route(page) : pageFive(page);
    const video = post.locator("video");
    await expect.poll(() => video.evaluate(el => !el.paused)).toBe(true);
    await post.locator(".fy-liked-by").click();
    await sheet(page).getByRole("button", { name: /Maya/ }).click();
    await expect.poll(() => page.evaluate(() => history.state.detail)).toBe("classmateProfileDialog");
    await page.evaluate(() => {
        for (const value of [true, false]) {
            Object.defineProperty(document, "hidden", { configurable: true, value });
            document.dispatchEvent(new Event("visibilitychange"));
        }
    });
    await expect(video).toHaveJSProperty("paused", true);
    await page.goBack();
    await expect(page.locator("#classmateProfileDialog")).toBeHidden();
    await expect.poll(() => video.evaluate(el => !el.paused), { timeout: 1800 }).toBe(true);
});
