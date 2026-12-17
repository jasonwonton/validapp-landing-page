import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// A For You post opened on its own (ForYouPostRouteScreen) and the caption's
// links (ForYouCaptionText). Localhost demo (for-you/demo.js).

async function openForYou(page, query = "foryou=1") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

const debug = (page) => page.evaluate(() => window.__validForYou.debug());
const route = (page) => page.locator(".fy-post-route:not(.hidden)");

test("a post opened by id plays in the feed's page and Back returns to the feed", async ({ page }) => {
    await openForYou(page);
    const { posts } = await debug(page);
    await page.evaluate((id) => void window.__validForYou.openPost(id), posts[2]);
    await expect(route(page).locator(`[data-fy-page="${posts[2]}"]`)).toBeVisible();
    expect((await debug(page)).requests.some((item) => item.path.endsWith(`/posts/${posts[2]}`))).toBe(true);
    await route(page).getByRole("button", { name: "Back" }).click();
    await expect(route(page)).toHaveCount(0);
});

test("a private post, a gone post and a failed read say so, as the iPhone does", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => void window.__validForYou.openPost("post-private"));
    await expect(route(page).getByText("This post is private")).toBeVisible();
    await expect(route(page).getByText("Only people its creator chose can see it.")).toBeVisible();
    await route(page).getByRole("button", { name: "Back" }).click();
    await page.evaluate(() => void window.__validForYou.openPost("c0ffee00-0000-4000-8000-000000000000"));
    await expect(route(page).getByText("This post isn't available")).toBeVisible();
    await route(page).getByRole("button", { name: "Back" }).click();
    await page.evaluate(() => void window.__validForYou.openPost("post-fails"));
    await expect(route(page).getByText("Couldn't load this post")).toBeVisible();
    await expect(route(page).getByRole("button", { name: "Try again" })).toBeVisible();
});

async function openPostLink(page, query) {
    await page.goto("/app/?demo=1&recap=off");
    const hint = await page.evaluate(async (module) => (await import(module)).recipientHint("demo-user"), modulePath("push-recipient.js"));
    await openForYou(page, `foryou=1&open=for_you_post&${query}&r=${hint}`);
}

test("a post push (open=for_you_post) opens that post on its own, then leaves the URL", async ({ page }) => {
    const id = "c3000000-0000-4000-8000-000000000003";
    await openPostLink(page, `post_id=${id}`);
    await expect(route(page).locator(`[data-fy-page="${id}"]`)).toBeVisible();
    for (const name of ["open", "post_id", "r"]) expect(new URL(page.url()).searchParams.has(name)).toBe(false);
    await route(page).getByRole("button", { name: "Back" }).click();
    await expect(route(page)).toHaveCount(0);
});

test("a comment push opens its post on its own, then the comments on that comment (hooks.openCommentsFor)", async ({ page }) => {
    const id = "c3000000-0000-4000-8000-000000000004";
    await openPostLink(page, `post_id=${id}&comment_id=f6000000-0000-4000-8000-999999999999`);
    await expect(route(page).locator(`[data-fy-page="${id}"]`)).toBeVisible();
    for (const name of ["comment_id", "root_comment_id"]) expect(new URL(page.url()).searchParams.has(name)).toBe(false);
    // The comments sheet opens over the post's own page, on the comment (gone here, so it says so).
    await expect(page.locator("dialog.fy-comments-sheet .fy-c-focus-notice")).toContainText("Comment no longer available");
});

test("a caption's @mention opens that For You profile and is counted as a mention tap", async ({ page }) => {
    await openForYou(page);
    const { posts } = await debug(page);
    const index = await page.evaluate(() => [...document.querySelectorAll(".fy-page")].findIndex((pageElement) => pageElement.querySelector("[data-fy-caption-mention]")));
    expect(index).toBeGreaterThanOrEqual(0);
    await page.locator("[data-fy-pager]").evaluate((pager, at) => pager.scrollTo({ top: pager.clientHeight * at, behavior: "instant" }), index);
    await expect.poll(async () => (await debug(page)).current).toBe(posts[index]);
    await page.locator(`[data-fy-page="${posts[index]}"] [data-fy-caption-mention]`).click();
    await expect(page.locator(".fy-profile-screen:not(.hidden) .fy-profile-handle")).toContainText("@leo_on_keys");
});

test("an Activity row's For You destination opens its post or its profile", async ({ page }) => {
    await openForYou(page);
    const { posts } = await debug(page);
    await page.evaluate((id) => void window.__validForYou.openDestination({ route: "post", post_id: id }), posts[1]);
    await expect(route(page).locator(`[data-fy-page="${posts[1]}"]`)).toBeVisible();
    await route(page).getByRole("button", { name: "Back" }).click();
    await page.evaluate(() => void window.__validForYou.openDestination({ route: "for_you_profile", identity_id: "a1000000-0000-4000-8000-000000000002" }));
    await expect(page.locator(".fy-profile-screen:not(.hidden) .fy-profile-handle")).toContainText("@leo_on_keys");
});
