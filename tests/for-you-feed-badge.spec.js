import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// The For You screen beside the iPhone's: the tab bar over posts, the count on
// the Feed label, the page the app opens on, the profile's buttons, the school
// email mark and the owner's good-news line (app/for-you/demo.js).

const shot = (page, name) => page.screenshot({ path: `artifacts/for-you-parity/${name}.png`, scale: "css" });

async function start(page, { query = "", theme = "light", width = 412, config = {} } = {}) {
    await page.setViewportSize({ width, height: 915 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(`/app/?demo=1&signin=1&tab=feed&recap=off&foryou=1${query}`);
    await page.evaluate(async ({ demoModule, extra }) => {
        const { DemoAPI } = await import(demoModule);
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) { return Object.assign(await getConfig.apply(this, args), extra); };
    }, { demoModule: modulePath("demo-api.js"), extra: config });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
}

const barColor = (page) => page.locator("#bottomNav").evaluate((nav) => getComputedStyle(nav, "::before").backgroundColor);
const badge = (page, root) => page.locator(`${root} [data-fy-feed-badge]`);

for (const [theme, width] of [["light", 412], ["dark", 412], ["light", 320]]) {
    test(`the tab bar is black and Feed carries its count until the Inbox is seen (${theme}, ${width})`, async ({ page }) => {
        await start(page, { theme, width, query: "&fysetup=mine" });
        await expect(page.locator(".fy-page").first()).toBeVisible();
        const count = badge(page, ".fy-layer");
        await expect(count).toHaveText(/^[1-9]\d?$/);
        await expect(page.locator("#feedTabBadge")).toHaveText(await count.textContent());
        expect(await barColor(page)).toBe("rgb(0, 0, 0)");
        await expect(page.locator("#bottomNav .nav-item").first()).toHaveCSS("color", "rgb(255, 255, 255)");
        await expect(page.locator(".fy-insight")).toContainText("40% more people stayed to the end than on similar posts");
        await shot(page, `video-${theme}-${width}`);
        await page.locator(".fy-layer [data-fy-mode=feed]").click();
        await expect(page.locator(".fy-layer")).toBeHidden();
        await expect(badge(page, ".fy-switch-host")).toBeEmpty();
        await expect(page.locator("#feedTabBadge")).toBeHidden();
        expect(await barColor(page)).not.toBe("rgb(0, 0, 0)");
        await shot(page, `feed-${theme}-${width}`);
    });

    test(`the profile's buttons, the school email mark and Give a TBH (${theme}, ${width})`, async ({ page }) => {
        await start(page, { theme, width, query: "&fyschool=1", config: { for_you_enabled: true, for_you_chat_enabled: true } });
        await expect(page.locator(".fy-page").first()).toBeVisible();
        const owner = page.locator(".fy-page").first().locator(".fy-owner-row");
        await expect(owner.getByRole("img", { name: "School email verified" })).toBeVisible();
        await shot(page, `school-mark-${theme}-${width}`);
        await owner.locator("[data-fy-action=profile]").click();
        const profile = page.locator(".fy-profile-screen:not(.hidden)");
        const share = profile.getByRole("button", { name: "Share profile" });
        await expect(share).toBeVisible();
        const pill = profile.getByRole("button", { name: "School email verified, more information" });
        await expect(pill).toBeVisible();
        const message = profile.getByRole("button", { name: "Message", exact: true });
        await expect(message).toBeVisible();
        const [left, right] = [await message.boundingBox(), await share.boundingBox()];
        expect(Math.abs(left.y - right.y)).toBeLessThan(2);
        expect(left.x + left.width).toBeLessThan(right.x);
        await shot(page, `profile-${theme}-${width}`);
        await pill.click();
        await expect(page.getByText("It does not verify identity, age")).toBeVisible();
        await page.locator("#schoolEmailExplanation").evaluate((sheet) => Promise.all(sheet.getAnimations().map((animation) => animation.finished)));
        await shot(page, `school-email-${theme}-${width}`);
        await page.getByRole("button", { name: "Done" }).click();
        await profile.locator("[data-fy-close]").click();
        await page.locator(".fy-layer [data-fy-mode=feed]").click();
        await page.locator(".give-tbh-card").click();
        const close = page.locator("#giveTbhDialog [data-close-dialog]");
        await expect(close).toBeVisible();
        const [box, sheet] = [await close.boundingBox(), await page.locator("#giveTbhDialog").boundingBox()];
        expect(box.x - sheet.x).toBeGreaterThanOrEqual(16);
        await shot(page, `give-tbh-${theme}-${width}`);
    });
}

test("the app opens on the Feed when something new waits, and on For You once it was seen", async ({ page }) => {
    await start(page, { query: "&fyopening=1&foryoudelay=1200" });
    await expect(page.locator("#feedList [data-feed-detail]").first()).toBeVisible();
    await expect(page.locator(".fy-layer")).toBeHidden();
    await expect(page.locator(".fy-switch-host [data-fy-mode=feed]")).toHaveAttribute("aria-pressed", "true");
    await start(page, { query: "&fyopening=1&foryoudelay=1200" });
    await expect(page.locator(".fy-page").first()).toBeVisible();
    await page.waitForTimeout(1600);
    await expect(page.locator(".fy-layer")).toBeVisible();
});
