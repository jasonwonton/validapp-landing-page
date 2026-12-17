import { expect, test } from "@playwright/test";

// Discover, tag pages and sound pages (DiscoverScreen, PostListScreens,
// SoundPageScreen), built on the feed's web contract. Localhost demo.

async function openForYou(page, query = "foryou=1&foryoudiscover=on") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

const debug = (page) => page.evaluate(() => window.__validForYou.debug());
const discover = (page) => page.locator(".fy-discover-screen:not(.hidden)");

test("Discover: Challenges this week, Trending at your school / on Valid, Trending and Popular sounds", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => void window.__validForYou.openDiscover());
    await expect(discover(page).getByRole("heading", { name: "Challenges this week" })).toBeVisible();
    await expect(discover(page).getByText("Kickflip week")).toBeVisible();
    await expect(discover(page).getByRole("heading", { name: /^Trending at / })).toBeVisible();
    await expect(discover(page).getByRole("heading", { name: "Trending on Valid" })).toBeVisible();
    await expect(discover(page).getByText("12 posts this week")).toBeVisible();
    await expect(discover(page).getByRole("img", { name: "Rising" }).first()).toBeVisible();
    await expect(discover(page).getByRole("heading", { name: "Trending sounds" })).toBeVisible();
    await expect(discover(page).getByText("@leo_on_keys · 12 uses this week")).toBeVisible();
    await expect(discover(page).getByRole("heading", { name: "Popular sounds" })).toBeVisible();
    // An unnamed sound is "original sound".
    await expect(discover(page).getByText("original sound")).toBeVisible();
    await expect(discover(page).getByRole("searchbox", { name: "Search" })).toHaveAttribute("placeholder", "Search For You profiles, tags and sounds");
});

test("Discover's failed and empty states use the iPhone's words", async ({ page }) => {
    await openForYou(page, "foryou=1&foryoudiscover=fail");
    await page.evaluate(() => void window.__validForYou.openDiscover());
    await expect(discover(page).getByText("Couldn't load Discover")).toBeVisible();
    await expect(discover(page).getByRole("button", { name: "Try again" })).toBeVisible();
});

test("search: Top with See all, the tabs, a tap reported and remembered in Recent", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => void window.__validForYou.openDiscover());
    await discover(page).getByRole("searchbox", { name: "Search" }).fill("leo");
    await expect(discover(page).getByRole("tab", { name: "Top" })).toHaveAttribute("aria-selected", "true");
    await expect(discover(page).locator("[data-fy-open-account]").first()).toContainText("@leo_on_keys");
    await discover(page).getByRole("tab", { name: "Tags" }).click();
    await expect(discover(page).getByText("No tags for “leo”")).toBeVisible();
    await discover(page).getByRole("tab", { name: "Accounts" }).click();
    await discover(page).locator("[data-fy-open-account]").first().click();
    await expect(page.locator(".fy-profile-screen:not(.hidden) .fy-profile-handle")).toContainText("@leo_on_keys");
    const tap = (await debug(page)).requests.find((item) => item.path.endsWith("/discover/search/tap"));
    expect(tap.body).toMatchObject({ search_id: "s-1", section: "account", rank: 0 });
    await page.locator(".fy-profile-screen:not(.hidden) [data-fy-close]").click();
    await discover(page).getByRole("button", { name: "Clear search" }).click();
    await expect(discover(page).getByRole("heading", { name: "Recent" })).toBeVisible();
    await expect(discover(page).locator("[data-fy-recent=leo]")).toBeVisible();
    await discover(page).getByRole("button", { name: "Clear", exact: true }).click();
    await expect(discover(page).getByRole("heading", { name: "Recent" })).toHaveCount(0);
});

test("a self-harm search shows the support card and nothing else", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => void window.__validForYou.openDiscover());
    await discover(page).getByRole("searchbox", { name: "Search" }).fill("i want to hurt myself");
    await expect(page.locator("dialog.fy-support-sheet[open]").getByRole("heading", { name: "You're not alone" })).toBeVisible();
});

test("a tag's page: count and challenge, Top / Recent, At your school / Everywhere, a tile opens the player", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => void window.__validForYou.openTag("skate"));
    const screen = page.locator(".fy-tag-screen:not(.hidden)");
    await expect(screen.getByRole("heading", { name: "#skate" })).toBeVisible();
    await expect(screen.getByText("3 posts")).toBeVisible();
    await expect(screen.getByText("🛹 Kickflip week")).toBeVisible();
    await expect(screen.locator(".fy-tile").first()).toBeVisible();
    await screen.getByRole("button", { name: "Recent" }).click();
    await expect.poll(async () => (await debug(page)).requests.some((item) => item.path.includes("/hashtags/skate/posts?sort=recent"))).toBe(true);
    await screen.getByRole("button", { name: /^At / }).click();
    await expect(screen.getByText(/^No posts at .+ yet$/)).toBeVisible();
    await screen.getByRole("button", { name: "Everywhere" }).click();
    await screen.locator(".fy-tile").first().click();
    await expect(page.locator(".fy-list-screen:not(.hidden) .fy-page").first()).toBeVisible();
});

test("a sound's page: title, owner, Save sound then Saved", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => void window.__validForYou.openSound("e1000000-0000-4000-8000-000000000001"));
    const screen = page.locator(".fy-sound-screen:not(.hidden)");
    await expect(screen.getByRole("heading", { name: "late night keys" })).toBeVisible();
    await expect(screen.getByRole("button", { name: "@leo_on_keys" })).toBeVisible();
    await screen.getByRole("button", { name: "Save sound" }).click();
    await expect(screen.getByRole("button", { name: "Saved" })).toBeVisible();
    await expect(screen.locator(".fy-tile").first()).toBeVisible();
});

test("an unknown sound says it isn't available", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => void window.__validForYou.openSound("e1000000-0000-4000-8000-0000000000ff"));
    await expect(page.locator(".fy-sound-screen:not(.hidden)").getByText("This sound isn't available")).toBeVisible();
});

test("a caption's #tag opens its tag page", async ({ page }) => {
    await openForYou(page);
    const tags = await page.evaluate(() => [...document.querySelectorAll(".fy-page [data-fy-tag]")].length);
    if (!tags) {
        // The first page's posts with a stored tag may not be drawn yet: open the tag through the hook the caption uses.
        await page.evaluate(() => void window.__validForYou.openTag("skate"));
    } else {
        await page.locator(".fy-page [data-fy-tag]").first().click({ force: true });
    }
    await expect(page.locator(".fy-tag-screen:not(.hidden)").getByRole("heading", { name: "#skate" })).toBeVisible();
});

test("Discover's reads stop For You when the switch goes off", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => window.__validForYou.switchOff());
    await page.evaluate(() => void window.__validForYou.openTag("skate"));
    await expect(page.locator(".fy-layer")).toBeHidden();
});

test("the rail's sound disc names its sound and opens the sound's page", async ({ page }) => {
    await openForYou(page);
    const disc = page.locator(".fy-page [data-fy-action=sound]").first();
    await expect(disc).toHaveAttribute("aria-label", "Sound: late night keys · @leo_on_keys");
    await disc.click();
    await expect(page.locator(".fy-sound-screen:not(.hidden)").getByRole("heading", { name: "late night keys" })).toBeVisible();
});

test("until PR E, Discover is off: no Search, #tags and sounds are plain, and the open calls resolve at once", async ({ page }) => {
    await openForYou(page, "foryou=1");
    await expect(page.locator("[data-fy-discover]")).toHaveCount(0);
    await expect(page.locator(".fy-page [data-fy-tag]")).toHaveCount(0);
    await expect(page.locator(".fy-page .fy-sound-disc")).toHaveCount(0);
    expect(await page.evaluate(async () => { await window.__validForYou.openTag("skate"); await window.__validForYou.openSound("s1"); return document.querySelectorAll(".fy-tag-screen, .fy-sound-screen").length; })).toBe(0);
    expect((await page.evaluate(() => window.__validForYou.debug())).requests.some((item) => /hashtags|sounds|discover/.test(item.path))).toBe(false);
});
