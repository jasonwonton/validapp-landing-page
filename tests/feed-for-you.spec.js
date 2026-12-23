import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const strip = page => page.locator('#feedList [data-fy-strip="0"]');
const debug = page => page.evaluate(() => window.__validForYou?.debug());
const pageReads = async page => (await debug(page)).requests.filter(req => req.path.includes("/for-you?")).length;

async function open(page, { enabled = true, fresh = false, viewer = null } = {}) {
    await page.goto("/app/?demo=1&signin=1&tab=feed&feedpages=1&recap=off&foryou=short");
    await page.evaluate(async ({ demo, enabled, fresh, viewer }) => {
        const { DemoAPI } = await import(demo);
        if (fresh) sessionStorage.setItem("valid:forYou.mode", "feed");
        const get = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await get.apply(this, args), for_you_feed_row_enabled: enabled, for_you_feed_row_enabled_for: viewer };
        };
    }, { demo: modulePath("demo-api.js"), enabled, fresh, viewer });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    if (!fresh) {
        await expect.poll(async () => (await debug(page))?.current).toBeTruthy();
        await page.locator(".fy-layer [data-fy-mode=feed]").click();
    }
    await expect(page.locator("#feedList [data-feed-detail]").first()).toBeVisible();
}

for (const colorScheme of ["light", "dark"]) test("Feed previews open the tapped recommendation in the existing player · " + colorScheme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 360, height: 780 });
    await open(page, { enabled: colorScheme === "light", viewer: "demo-user" });
    const row = strip(page);
    await expect(row).toBeVisible();
    const tiles = row.locator("[data-fy-pick]");
    await expect(tiles).toHaveCount(5);
    await row.evaluate(el => el.scrollIntoView({ block: "center" }));
    await expect.poll(() => tiles.first().locator("img").evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
    const ids = await tiles.evaluateAll(els => els.map(el => el.dataset.fyPick));
    const state = await debug(page);
    expect(ids).not.toContain(state.posts[0]);
    expect(new Set(ids).size).toBe(5);
    expect(await pageReads(page)).toBe(1);
    await page.screenshot({ path: info.outputPath("feed-strip-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    await tiles.nth(1).click();
    await expect.poll(async () => (await debug(page)).current).toBe(ids[1]);
    await expect(page.locator(`.fy-layer [data-fy-page="${ids[1]}"]`)).toBeInViewport({ ratio: .9 });
    await page.locator(".fy-layer [data-fy-mode=feed]").click();
    await expect(row.locator(`[data-fy-pick="${ids[1]}"]`)).toHaveCount(0);
    await row.getByRole("button", { name: "See all" }).click();
    await expect(page.locator(".fy-layer")).toBeVisible();
});

test("a cold Feed never records a For You open to fill a strip", async ({ page }) => {
    await page.addInitScript(() => sessionStorage.setItem("valid:forYou.mode", "feed"));
    await open(page, { fresh: true });
    await expect(page.locator(".fy-switch-host [data-fy-mode=feed]")).toBeVisible();
    await expect(strip(page)).toBeHidden();
    expect(await pageReads(page)).toBe(0);
});

test("a row assigned to another viewer does not appear", async ({ page }) => {
    await open(page, { enabled: false, viewer: "another" });
    await expect(strip(page)).toHaveCount(0);
});

test("a viewed strip stays in its own list, and filters don't contain recommendations", async ({ page }) => {
    await open(page);
    await expect(strip(page)).toBeVisible();
    await strip(page).evaluate(el => el.scrollIntoView({ block: "center" }));
    await expect(strip(page)).toBeInViewport({ ratio: .6 });
    await page.locator('[data-inbox-filter="polls"]').click();
    await expect(page.locator('[data-fy-strip]')).toHaveCount(0);
    await page.locator('[data-inbox-filter="all"]').click();
    await expect(strip(page)).toBeVisible();
    await page.locator('[data-feed="school"]').click();
    await expect(page.locator('[data-feed="school"]')).toHaveClass(/active/);
    await expect(strip(page)).toBeHidden();
});

test("changing For You profiles clears recommendations prepared for the previous one", async ({ page }) => {
    await open(page);
    await expect(strip(page)).toBeVisible();
    await page.evaluate(async path => {
        const { profilesChanged } = await import(path);
        profilesChanged({ selection: { identity_id: "new-profile", for_you_mode: "profile" } });
    }, modulePath("for-you/profile-gate.js"));
    await expect(strip(page)).toBeHidden();
});
