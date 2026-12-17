import { expect, test } from "@playwright/test";
const OUT = `${process.env.HOME}/Desktop/Six7 Files/Reports/pwa-parity-2026-12-16/for-you-web/profiles-shots`;
async function signIn(page, query) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}
for (const scheme of ["light", "dark"]) {
    for (const [width, height] of [[320, 568], [360, 740], [390, 844], [412, 915]]) {
        test(`shots ${scheme} ${width}`, async ({ page }) => {
            test.setTimeout(120_000);
            await page.emulateMedia({ colorScheme: scheme });
            await page.setViewportSize({ width, height });
            const tag = `${width}x${height}-${scheme}`;
            const shoot = async (name) => { await page.waitForTimeout(600); await page.screenshot({ path: `${OUT}/${name}-${tag}.png` }); };
            await signIn(page, "foryou=1&fysetup=two");
            await expect(page.locator(".fy-layer [data-fy-header-profile]")).toBeVisible();
            await shoot("header");
            if (width === 320) {
                await page.evaluate(() => { document.documentElement.style.zoom = "1.5"; });
                await shoot("header-150pct");
                await page.evaluate(() => { document.documentElement.style.zoom = ""; });
            }
            await page.locator(".fy-layer [data-fy-header-profile]").click();
            await page.locator(".fy-profile-screen:not(.hidden)").getByRole("button", { name: /^For You, @/ }).click();
            await expect(page.locator("dialog[data-for-you-switcher][open]")).toBeVisible();
            await shoot("switcher");
            await page.getByRole("button", { name: "Manage profiles" }).click();
            await expect(page.locator(".fy-manage-card").first()).toContainText("12 posts");
            await shoot("manage");
            await page.locator(".fy-manage-screen:not(.hidden) .fy-follows-body").evaluate((el) => el.closest(".fy-screen").scrollTo(0, 99999));
            await shoot("manage-bottom");
            await page.getByRole("button", { name: "Options for @jules.plays" }).click();
            await page.getByRole("button", { name: "Delete", exact: true }).click();
            await expect(page.locator("dialog.fy-delete-sheet [data-delete-message]")).toBeVisible();
            await page.getByRole("button", { name: "Delete @jules.plays" }).click();
            await shoot("delete-armed");
            await page.getByRole("button", { name: "Cancel" }).click();
            await page.getByRole("button", { name: /Blocked For You profiles/ }).click();
            await expect(page.locator(".fy-blocks-row").first()).toBeVisible();
            await shoot("blocked");
        });
    }
}
