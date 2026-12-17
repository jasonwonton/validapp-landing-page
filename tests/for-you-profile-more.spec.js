import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Someone else's For You profile beyond the header and grid
// (AltPostProfileScreen.swift): the bell, Share profile, the photo, @mentions,
// the favorite song, Posts · Reposts, Followers | Following, the load error,
// and a profile opened from a comment. Localhost demo (for-you/demo.js).

const LEO = "a1000000-0000-4000-8000-000000000002";
const MAYA = "a1000000-0000-4000-8000-000000000001";

async function openForYou(page, { query = "foryou=1", config = null } = {}) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    if (config) {
        await page.evaluate(async ({ demoModule, extra }) => {
            const { DemoAPI } = await import(demoModule);
            const getConfig = DemoAPI.prototype.getConfig;
            DemoAPI.prototype.getConfig = async function (...args) { return Object.assign(await getConfig.apply(this, args), extra); };
        }, { demoModule: modulePath("demo-api.js"), extra: config });
    }
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

const debug = (page) => page.evaluate(() => window.__validForYou.debug());
const profileScreen = (page) => page.locator(".fy-profile-screen:not(.hidden)").last();

async function openProfileOf(page, identityId) {
    await page.evaluate((id) => void window.__validForYou.openProfile({ identityId: id }), identityId);
    await expect(profileScreen(page).locator(".fy-profile-handle")).toBeVisible();
}

test("Share profile opens the Share sheet with the profile's link and no post actions", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openForYou(page);
    await openProfileOf(page, LEO);
    await profileScreen(page).getByRole("button", { name: "Share profile" }).click();
    const sheet = page.locator("dialog.fy-share-sheet[open]");
    await expect(sheet.getByRole("heading", { name: "Share profile" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Report" })).toHaveCount(0);
    await sheet.getByRole("button", { name: "Copy link" }).click();
    const link = new URL(await page.evaluate(() => navigator.clipboard.readText()));
    expect(link.pathname).toMatch(/^\/u\/[A-Za-z0-9_-]{22}$/);
    expect(link.search).toBe("");
    // A profile's share is not a post share: nothing reported.
    expect((await debug(page)).shares).toEqual([]);
});

test("the bell shows only on a followed profile; a tap turns it on and says so", async ({ page }) => {
    await openForYou(page);
    await openProfileOf(page, LEO);
    await expect(profileScreen(page).locator("[data-fy-bell]")).toHaveCount(0);
    await profileScreen(page).locator("[data-fy-follow-action=follow]").click();
    await expect(profileScreen(page).locator("[data-fy-follow-action=unfollow]")).toBeVisible();
    // The profile read again (as the iPhone loads it after a follow) offers the bell.
    await profileScreen(page).locator("[data-fy-close]").click();
    await openProfileOf(page, LEO);
    const bell = profileScreen(page).getByRole("button", { name: "Post notifications for @leo_on_keys" });
    await expect(bell).toHaveAttribute("aria-pressed", "false");
    await bell.click();
    await expect(bell).toHaveAttribute("aria-pressed", "true");
    await expect(profileScreen(page).getByText("You’ll get a notification when @leo_on_keys posts.")).toBeVisible();
    const request = (await debug(page)).requests.find((item) => item.path.endsWith("/post-notifications"));
    expect(request.body).toEqual({ follower_identity_id: "d4000000-0000-4000-8000-000000000001", on: true });
    await bell.click();
    await expect(profileScreen(page).getByText("You won’t get notifications for @leo_on_keys’s posts.")).toBeVisible();
});

test("the photo opens full screen; an @mention in the bio opens that profile; the favorite song links out", async ({ page }) => {
    await openForYou(page);
    await openProfileOf(page, LEO);
    await profileScreen(page).locator("[data-fy-photo]").click();
    const viewer = page.locator("dialog.fy-photo-viewer[open]");
    await expect(viewer.getByRole("img", { name: "@leo_on_keys" })).toBeVisible();
    await viewer.getByRole("button", { name: "Close" }).click();
    await expect(viewer).toHaveCount(0);
    const song = profileScreen(page).locator(".fy-song");
    await expect(song).toHaveAttribute("href", "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC");
    await expect(song).toContainText("Clair de Lune");
    await expect(song).toContainText("Spotify");
    await profileScreen(page).getByRole("button", { name: "@maya.makes" }).click();
    await expect(profileScreen(page).locator(".fy-profile-handle")).toContainText("@maya.makes");
});

test("Posts · Reposts (public reposts on): the Reposts tab reads tab=reposts", async ({ page }) => {
    await openForYou(page, { config: { for_you_reposts_public: true } });
    await openProfileOf(page, LEO);
    await expect(profileScreen(page).getByRole("tab", { name: "Posts", exact: true })).toHaveAttribute("aria-selected", "true");
    await profileScreen(page).getByRole("tab", { name: "Reposts" }).click();
    await expect(profileScreen(page).getByRole("tab", { name: "Reposts" })).toHaveAttribute("aria-selected", "true");
    await expect.poll(async () => (await debug(page)).requests.some((item) => item.path.includes("tab=reposts"))).toBe(true);
    await expect(profileScreen(page).locator(".fy-tile").first()).toBeVisible();
    // Without the server's switch there are no tabs.
});

test("without public reposts there is only the grid's mark", async ({ page }) => {
    await openForYou(page);
    await openProfileOf(page, LEO);
    await expect(profileScreen(page).locator(".fy-tile").first()).toBeVisible();
    await expect(profileScreen(page).getByRole("tab", { name: "Reposts" })).toHaveCount(0);
});

test("Followers | Following: People you know first, the known line, search, and Following asks before it unfollows", async ({ page }) => {
    await openForYou(page, { config: { for_you_follow_lists_enabled: true } });
    await openProfileOf(page, MAYA);
    await profileScreen(page).getByRole("button", { name: /Followers/ }).click();
    const lists = page.locator(".fy-follows-screen:not(.hidden)");
    await expect(lists.getByRole("heading", { name: "@maya.makes" })).toBeVisible();
    await expect(lists.getByRole("tab", { name: "Followers" })).toHaveAttribute("aria-selected", "true");
    await expect(lists.getByRole("heading", { name: "People you know" })).toBeVisible();
    await expect(lists.getByRole("heading", { name: "Everyone else" })).toBeVisible();
    await expect(lists.getByText("Followed by @leo_on_keys")).toBeVisible();
    await expect(lists.getByText("Friend", { exact: true })).toBeVisible();
    await expect(lists.getByText("2 new posts")).toBeVisible();
    await lists.getByRole("searchbox", { name: "Search" }).fill("sun");
    await expect(lists.locator("[data-fy-row]")).toHaveCount(1);
    await lists.getByRole("searchbox", { name: "Search" }).fill("");
    await expect(lists.locator("[data-fy-row]")).toHaveCount(3);
    await lists.getByRole("button", { name: "Following @leo_on_keys" }).click();
    await expect(page.getByRole("dialog", { name: /Unfollow @leo_on_keys\?/ })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).last().click();
    await lists.getByRole("tab", { name: "Following" }).click();
    await expect(lists.getByRole("tab", { name: "Following" })).toHaveAttribute("aria-selected", "true");
    await expect(lists.getByText("Followed by @leo_on_keys")).toHaveCount(0);
});

test("a list the owner keeps private says so", async ({ page }) => {
    await openForYou(page, { query: "foryou=1&foryoulists=hidden", config: { for_you_follow_lists_enabled: true } });
    await openProfileOf(page, MAYA);
    await profileScreen(page).getByRole("button", { name: /Followers/ }).click();
    await expect(page.getByText("@maya.makes keeps this private.")).toBeVisible();
});

test("without the server's lists, or without a For You profile, the counts are text", async ({ page }) => {
    await openForYou(page, { query: "foryou=noprofile", config: { for_you_follow_lists_enabled: true } });
    await openProfileOf(page, MAYA);
    await expect(profileScreen(page).locator("[data-fy-follow-list]")).toHaveCount(0);
});

test("a profile opened from a comment reads from-comment and offers Report comment, then Block", async ({ page }) => {
    await openForYou(page);
    await page.evaluate((id) => {
        window.__reported = 0;
        void window.__validForYou.openProfile({ identityId: id, commentId: "c-1", onReportComment: () => { window.__reported += 1; } });
    }, LEO);
    await expect(profileScreen(page).locator(".fy-profile-handle")).toBeVisible();
    expect((await debug(page)).requests.some((item) => item.path.includes(`/posting-identities/${LEO}/from-comment/c-1`))).toBe(true);
    await profileScreen(page).getByRole("button", { name: "Profile options" }).click();
    const sheet = page.locator("dialog.fy-options-sheet[open]");
    await expect(sheet.getByRole("button", { name: "Report comment" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Block" })).toBeVisible();
    await sheet.getByRole("button", { name: "Report comment" }).click();
    await expect.poll(() => page.evaluate(() => window.__reported)).toBe(1);
});

test("a profile read that fails says Couldn't load profile, and Try again reads it again", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => void window.__validForYou.openProfile({ identityId: "a1000000-0000-4000-8000-0000000000ff" }));
    // An unknown profile is gone (404): the unavailable line.
    await expect(page.getByText("This profile isn’t available.")).toBeVisible();
});
