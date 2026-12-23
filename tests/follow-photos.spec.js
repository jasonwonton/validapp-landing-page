import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const gate = modulePath("for-you/profile-gate.js");
const list = page => page.locator(".fy-follows-screen:not(.hidden)");
const photo = (page, n) => list(page).locator(`[data-follows-row="person-${n}"] .fy-setup-avatar img`);
const calls = page => page.evaluate(() => window.photos);
const released = page => page.evaluate(() => window.releasePhotos());

async function open(page, tab = "followers", status = 200) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=two");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await config.apply(this, args), for_you_follow_lists_enabled: true };
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.locator(".fy-page .fy-avatar-button").first().click();
    await page.evaluate(async ({ gate, status }) => {
        const { forYouScreens, forYouSetupAPI } = await import(gate);
        const account = forYouScreens().getAPI();
        const setup = await forYouSetupAPI();
        // Exercise the authenticated thumbnail route on localhost. Real public
        // follow pages return versions, never signed avatar URLs.
        account.demoLogin = undefined;
        account.baseURL = location.origin + "/api/v1";
        window.rows = Array.from({ length: 30 }, (_, i) => ({
            id: "person-" + i, username: ["ellie", "jo", "luisa", "mia", "max", "jay"][i] || "user" + i,
            has_avatar: i !== 1, avatar_version: "v1", avatar_url: null,
        }));
        setup.publicFollowPage = async (_, name) => ({ [name]: structuredClone(window.rows) });
        setup.follow = async () => ({ following: true });
        setup.block = async id => { window.blocked = id; };
        const fetch = window.fetch.bind(window);
        const held = new Promise(resolve => { window.releasePhotos = resolve; });
        window.photos = [];
        window.fetch = async (url, options) => {
            if (!String(url).includes("/public/avatar")) return fetch(url, options);
            const n = Number(String(url).match(/person-(\d+)\//)[1]);
            window.photos.push({ n, path: new URL(url).pathname + new URL(url).search, credentials: options.credentials,
                version: new Headers(options.headers).get("X-Client-Version") });
            await held;
            if (status !== 200 || n === 2) return new Response(null, { status: status === 200 ? 404 : status });
            return fetch("/tests/fixtures/for-you/photo" + (n % 6 + 1) + ".jpg");
        };
    }, { gate, status });
    await page.locator(`.fy-profile-screen:not(.hidden) [data-fy-follow-list=${tab}]`).click();
    await expect(list(page).locator("[data-follows-row]")).toHaveCount(30);
    await expect.poll(async () => (await calls(page)).length, { timeout: 1400 }).toBeGreaterThan(0);
}

for (const colorScheme of ["light", "dark"]) test(`public profiles load visible thumbnails once in ${colorScheme}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 360, height: 760 });
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await open(page, colorScheme === "light" ? "followers" : "following");
    expect((await calls(page)).length).toBeLessThanOrEqual(3);
    await released(page);
    await expect.poll(() => photo(page, 0).evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await expect(photo(page, 4)).toBeVisible();
    await expect(photo(page, 1)).toHaveCount(0);
    await expect(photo(page, 2)).toHaveCount(0);
    const before = await calls(page);
    expect(before.find(item => item.n === 0)).toMatchObject({
        path: expect.stringMatching(/^\/api\/v1\/users\/[^/]+\/posting-identities\/person-0\/public\/avatar\?variant=thumb$/),
        credentials: "include", version: expect.stringMatching(/^web-v\d+$/),
    });
    expect(before.map(item => item.n)).not.toContain(1);
    expect(before.map(item => item.n)).not.toContain(29);
    await list(page).locator('[data-follows-action=follow]').first().click();
    await expect(list(page).locator('[data-follows-action=following]').first()).toBeVisible();
    await expect(photo(page, 0)).toBeVisible();
    await page.screenshot({ path: info.outputPath("follow-photos-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    await list(page).locator("[data-follows-row]").last().scrollIntoViewIfNeeded();
    await expect(photo(page, 29)).toBeVisible();
    const reads = (await calls(page)).map(item => item.n);
    expect(reads.filter(n => n === 0)).toHaveLength(1);
    expect(reads.filter(n => n === 2)).toHaveLength(1);
});

test("a blocked row cannot receive a late thumbnail", async ({ page }) => {
    await open(page);
    await list(page).locator("[data-follows-more]").first().click();
    for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "Block", exact: true }).click();
    await expect(list(page).locator('[data-follows-row="person-0"]')).toHaveCount(0);
    await released(page);
    await expect(photo(page, 3)).toBeVisible();
    await expect(photo(page, 0)).toHaveCount(0);
});

test("a changed sign-in discards in-flight thumbnails without starting more reads", async ({ page }) => {
    await open(page);
    await page.evaluate(async path => {
        (await import(path)).forYouScreens().getAPI().sessionRevision = 2;
        window.releasePhotos();
    }, gate);
    await list(page).locator("[data-follows-row]").last().scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(list(page).locator(".fy-setup-avatar img")).toHaveCount(0);
    expect((await calls(page)).length).toBeLessThanOrEqual(3);
});

test("the avatar rate limit stops the rest of a list", async ({ page }) => {
    await open(page, "followers", 429);
    await released(page);
    await list(page).locator("[data-follows-row]").last().scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect((await calls(page)).length).toBeLessThanOrEqual(3);
    await expect(list(page).locator(".fy-setup-avatar img")).toHaveCount(0);
});

test("a new version, a removed photo, and Back retire old thumbnail URLs", async ({ page }) => {
    await open(page);
    await released(page);
    const refresh = list(page).locator("[data-follows=refresh]");
    await expect(photo(page, 0)).toBeVisible();
    const original = await photo(page, 0).getAttribute("src");
    await page.evaluate(() => {
        const revoke = URL.revokeObjectURL;
        window.releasedURLs = [];
        URL.revokeObjectURL = url => { window.releasedURLs.push(url); revoke(url); };
        window.rows[0].avatar_version = "v2";
    });
    await refresh.click();
    await expect.poll(() => page.evaluate(() => window.releasedURLs)).toContain(original);
    await expect(photo(page, 0)).toBeVisible();
    const next = await photo(page, 0).getAttribute("src");
    expect(next).not.toBe(original);
    await page.evaluate(() => { window.rows[0].has_avatar = false; });
    await refresh.click();
    await expect(photo(page, 0)).toHaveCount(0);
    expect(await page.evaluate(() => window.releasedURLs)).toContain(next);
    const last = await photo(page, 3).getAttribute("src");
    await list(page).locator("[data-follows=back]").click();
    await expect.poll(() => page.evaluate(() => window.releasedURLs)).toContain(last);
});
