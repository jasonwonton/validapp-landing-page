import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Your own For You profile page (OwnForYouProfileScreen) on the localhost demo.

async function signIn(page, query, config = null) {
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
const mine = (page) => page.locator(".fy-profile-screen:not(.hidden)");
const SAVES = { enable_web_for_you: true, for_you_enabled: true, for_you_saves_enabled: true, for_you_reposts_public: true };

async function openMine(page) {
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    await expect(mine(page).getByRole("button", { name: "Edit profile" })).toBeVisible();
}

test("your profile: your counts, Posts · Reposts · Liked, and the views eye", async ({ page }) => {
    await signIn(page, "foryou=1", SAVES);
    await openMine(page);
    const screen = mine(page);
    await expect(screen.locator(".fy-profile-stats")).toContainText("12");
    await expect(screen.locator(".fy-profile-stats")).toContainText("40");
    await expect(screen.getByRole("tab", { name: "Posts", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(screen.locator(".fy-tile")).toHaveCount(5);
    const own = (await debug(page)).requests.find((request) => /posting-identities\/[^/]+\/posts(\?|$)/.test(request.path));
    expect(own.path).not.toContain("tab=");
    await screen.getByRole("tab", { name: "Reposts" }).click();
    await expect(screen.locator(".fy-tile")).toHaveCount(4);
    await expect(screen.getByText("Only you can see reposts with a lock")).toBeVisible();
    await expect(screen.locator(".fy-tile .fy-tile-lock")).toHaveCount(1);
    await expect(screen.locator(".fy-tile").nth(1)).toHaveAttribute("aria-label", /, only you can see this repost$/);
    expect((await debug(page)).requests.some((request) => request.path.includes("/posts?tab=reposts"))).toBe(true);
    await screen.getByRole("tab", { name: "Liked" }).click();
    await expect(screen.locator(".fy-tile")).toHaveCount(3);
    await expect(screen.getByText("Only you can see what you liked")).toBeVisible();
    expect((await debug(page)).requests.some((request) => request.path.includes("/liked-posts?identity_id="))).toBe(true);
    await screen.getByRole("tab", { name: "Posts", exact: true }).click();
    await expect(screen.locator(".fy-tile")).toHaveCount(5);
    const eye = screen.getByRole("button", { name: "12 profile views in the last 7 days" });
    await eye.click();
    await expect(screen.getByText("12 profile views in the last 7 days.")).toBeVisible();
    // A tile plays the tab's posts.
    await screen.locator(".fy-tile").first().click();
    await expect(page.locator(".fy-list-screen:not(.hidden) .fy-page").first()).toBeVisible();
});

test("without saves: only Posts, no eye; an empty Posts says so", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=noposts");
    await openMine(page);
    await expect(mine(page).locator("[data-fy-grid-tab]")).toHaveCount(0);
    await expect(mine(page).getByText("No posts yet.")).toBeVisible();
    await expect(mine(page).locator("[data-fy-views]")).toBeHidden();
});

test("Reposts on a server before public reposts read your saved posts", async ({ page }) => {
    await signIn(page, "foryou=1", { ...SAVES, for_you_reposts_public: false });
    await openMine(page);
    await mine(page).getByRole("tab", { name: "Reposts" }).click();
    await expect(mine(page).locator(".fy-tile")).toHaveCount(2);
    expect((await debug(page)).requests.some((request) => request.path.endsWith("/saved-posts"))).toBe(true);
});

test("a quick change of grid loads the selected tab and leaves the other tab retryable", async ({ page }) => {
    await signIn(page, "foryou=1", SAVES);
    await openMine(page);
    const screen = mine(page);
    await expect(screen.locator(".fy-tile")).toHaveCount(5);
    // Switch before the first tab's request has resolved.
    await screen.evaluate((node) => {
        node.querySelector('[data-fy-grid-tab="reposts"]').click();
        node.querySelector('[data-fy-grid-tab="liked"]').click();
    });
    await expect(screen.locator(".fy-tile")).toHaveCount(3);
    await screen.getByRole("tab", { name: "Reposts" }).click();
    await expect(screen.locator(".fy-tile")).toHaveCount(4);
    await expect(screen.locator(".fy-tile-lock")).toHaveCount(1);
});

test("a report or block removes posts from cached tabs and late pages", async ({ page }) => {
    await signIn(page, "foryou=1", SAVES);
    await page.evaluate(async ([profile, gate]) => {
        const { createProfileScreens } = await import(profile);
        const { forYouSetupAPI } = await import(gate);
        const setup = await forYouSetupAPI();
        const [me] = await setup.profiles();
        const post = (id, user_id) => ({ id, owner: { user_id, username: "demo" }, media: [], counts: {} });
        const posts = [post("reported", "a"), post("ok", "a"), post("blocked", "b")];
        setup.ownPosts = async () => ({ posts });
        setup.likedPosts = () => new Promise((resolve) => { window.finishLikes = () => resolve({ posts }); });
        const screens = createProfileScreens({
            api: { profile: async () => me, userId: () => "demo" },
            selection: () => null, playable: async () => () => true, mediaKeys: { handHeaders() {} },
            openScreen: (screen) => screen.classList.remove("hidden"), hooks: {},
        });
        window.profileTest = screens;
        void screens.open({ owner: { user_id: me.id, username: me.username, is_mine: true } });
    }, [modulePath("for-you/profile.js"), modulePath("for-you/profile-gate.js")]);
    const screen = mine(page);
    await expect(screen.locator(".fy-tile")).toHaveCount(3);
    await screen.getByRole("tab", { name: "Liked" }).click();
    await page.waitForFunction(() => Boolean(window.finishLikes));
    await page.evaluate(() => {
        window.profileTest.postRemoved("reported");
        window.profileTest.ownerBlocked("b");
        window.finishLikes();
    });
    await expect(screen.locator(".fy-tile")).toHaveCount(1);
    await screen.getByRole("tab", { name: "Posts", exact: true }).click();
    await expect(screen.locator(".fy-tile")).toHaveCount(1);
});
