import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function signIn(page) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1");
    await page.evaluate(async (demoModule) => {
        const { DemoAPI } = await import(demoModule);
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await getConfig.apply(this, args), enable_web_for_you: true, for_you_enabled: true,
                for_you_saves_enabled: true, for_you_reposts_public: true };
        };
    }, modulePath("demo-api.js"));
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

const debug = (page) => page.evaluate(() => window.__validForYou.debug());
const screen = (page) => page.locator(".fy-profile-screen:not(.hidden)");

test("The rail shows a record, and the creator seal follows the handle into the profile", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 628 });
    await signIn(page);
    const first = page.locator(`[data-fy-page="${(await debug(page)).current}"]`);
    await expect(first.locator(".fy-owner-row [role=img]")).toHaveCount(0);
    const record = first.locator(".fy-sound-disc-art");
    await expect(record).toHaveCSS("width", "44px");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(record).toHaveCSS("animation-name", "none");

    await page.locator("[data-fy-pager]").evaluate((pager) => pager.scrollTo({ top: pager.clientHeight * 3, behavior: "instant" }));
    await expect.poll(async () => (await debug(page)).current).toBe((await debug(page)).posts[3]);
    const post = page.locator(`[data-fy-page="${(await debug(page)).current}"]`);
    const seal = post.locator(".fy-owner-row").getByRole("img", { name: "Verified" });
    await expect(seal).toHaveCSS("color", "rgb(0, 149, 246)");
    await post.locator(".fy-owner").click();
    const profile = screen(page);
    await expect(profile.locator(".fy-profile-handle")).toContainText("@maya.makes");
    await expect(profile.getByRole("img", { name: "Verified" })).toHaveCSS("color", "rgb(0, 149, 246)");
    const share = profile.getByRole("button", { name: "Share profile" });
    expect(await share.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe("none");
});

test("The Liked tab shows its privacy before being selected, without marking Reposts private", async ({ page }) => {
    await signIn(page);
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    const liked = screen(page).getByRole("tab", { name: "Liked", exact: true });
    await expect(liked).toBeVisible();
    await expect(liked).toHaveAttribute("aria-selected", "false");
    await expect(liked).toHaveAccessibleDescription("Only you can see what you liked");
    await expect(liked.locator("svg")).toHaveCount(2);
    await expect(screen(page).getByRole("tab", { name: "Reposts" }).locator("svg")).toHaveCount(1);
    await liked.click();
    await expect(screen(page).getByText("Only you can see what you liked")).toBeVisible();
});

async function drag(profile, from, to, dy = 0, end = "touchend") {
    return profile.locator("[data-fy-profile-body]").evaluate((body, { from, to, dy, end }) => {
        function touch(type, x, y) {
            const event = new Event(type, { bubbles: true, cancelable: true });
            const point = { clientX: x, clientY: y, identifier: 1 };
            event.touches = type === end ? [] : [point];
            event.changedTouches = [point];
            body.dispatchEvent(event);
            return event.defaultPrevented;
        }
        touch("touchstart", from, 300);
        const claimed = touch("touchmove", to, 300 + dy);
        touch(end, to, 300 + dy);
        return claimed;
    }, { from, to, dy, end });
}

test("Swiping own tabs respects the back edge, scrolling, cancellation and both ends", async ({ page }) => {
    await signIn(page);
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    const profile = screen(page);
    const selected = profile.locator("[data-fy-grid-tab][aria-selected=true]");
    await expect(selected).toHaveAttribute("data-fy-grid-tab", "posts");
    expect(await drag(profile, 100, 250)).toBe(false);
    expect(await drag(profile, 245, 140, 175)).toBe(false);
    await drag(profile, 245, 70, 0, "touchcancel");
    await drag(profile, 245, 230);
    await expect(selected).toHaveAttribute("data-fy-grid-tab", "posts");
    expect(await drag(profile, 245, 70)).toBe(true);
    await expect(selected).toHaveAttribute("data-fy-grid-tab", "reposts");
    expect(await drag(profile, 10, 220)).toBe(false);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await drag(profile, 240, 60);
    await expect(selected).toHaveAttribute("data-fy-grid-tab", "liked");
    expect(await drag(profile, 240, 60)).toBe(false);
    await drag(profile, 60, 240);
    await expect(selected).toHaveAttribute("data-fy-grid-tab", "reposts");
    await expect(profile.locator("[data-fy-tile]")).toHaveCount(4);
    await profile.getByRole("tab", { name: "Posts", exact: true }).click();
    await expect(profile.locator("[data-fy-tile]")).toHaveCount(5);
});

test("Visitor swipes stop at public Reposts and never expose Liked", async ({ page }) => {
    await signIn(page);
    await page.locator(`[data-fy-page="${(await debug(page)).current}"] .fy-owner`).click();
    const profile = screen(page);
    await expect(profile.getByRole("tab", { name: "Reposts" })).toBeVisible();
    expect(await drag(profile, 250, 70)).toBe(true);
    await expect(profile.getByRole("tab", { name: "Reposts" })).toHaveAttribute("aria-selected", "true");
    expect(await drag(profile, 250, 70)).toBe(false);
    await expect(profile.getByRole("tab", { name: "Liked" })).toHaveCount(0);
    await drag(profile, 70, 250);
    await expect(profile.getByRole("tab", { name: "Posts", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("The title switcher identifies For You and two quick taps open one sheet", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 628 });
    await signIn(page);
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    const button = screen(page).getByRole("button", { name: "For You, @jules.fy" });
    await expect(button).toBeVisible();
    expect.soft(await button.textContent()).toContain("For You");
    await button.evaluate((node) => { node.click(); node.click(); });
    const sheet = page.locator("dialog[data-for-you-switcher][open]");
    await expect(sheet.first()).toBeVisible();
    await sheet.first().getByRole("button", { name: "Manage profiles" }).waitFor();
    await expect(sheet).toHaveCount(1);
});

test("A finger touching a post can scroll vertically or swipe without opening it", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "android", "Real touch injection needs Chromium mobile");
    await page.setViewportSize({ width: 390, height: 600 });
    await signIn(page);
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    const profile = screen(page);
    await expect(profile.locator("[data-fy-tile]").first()).toBeVisible();
    await expect(profile).not.toHaveClass(/detail-screen-opening/);
    const cdp = await context.newCDPSession(page);
    const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    await touch("touchStart", 300, 480);
    for (let y = 460; y >= 300; y -= 20) await touch("touchMove", 300, y);
    await touch("touchEnd");
    await expect.poll(() => profile.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    await expect(profile.getByRole("tab", { name: "Posts", exact: true })).toHaveAttribute("aria-selected", "true");
    await touch("touchStart", 300, 450);
    for (let x = 280; x >= 120; x -= 20) await touch("touchMove", x, 450);
    await touch("touchEnd");
    await expect(profile.getByRole("tab", { name: "Reposts" })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".fy-list-screen")).toHaveCount(0);
});
