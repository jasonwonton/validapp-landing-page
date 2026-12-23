import { expect, test } from "@playwright/test";

// Under Follow on someone's For You profile, an account with two or more
// profiles picks which one follows (AltPostProfileScreen.follow).

const LEO = "a1000000-0000-4000-8000-000000000002";
const profile = (page) => page.locator(".fy-profile-screen:not(.hidden)").last();

async function openLeo(page, mode) {
    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1${mode}`);
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    await page.evaluate((id) => void window.__validForYou.openProfile({ identityId: id }), LEO);
    await expect(profile(page).getByRole("button", { name: "Follow as @jules.fy" })).toBeVisible();
}

for (const theme of ["light", "dark"]) test(`Switch profile changes who follows, ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await openLeo(page, "&fysetup=two");
    const link = profile(page).getByRole("button", { name: "Switch profile" });
    await expect(link).toBeVisible();
    await expect(profile(page).locator(".fy-tile").first()).toBeVisible();
    await page.screenshot({ path: `artifacts/leftovers/5-switch-profile-${theme}.png` });
    await link.click();
    const manage = page.locator(".fy-manage-screen:not(.hidden)");
    await manage.getByRole("button", { name: "Make @jules.plays active in For You" }).click();
    await expect(manage.getByRole("button", { name: "Make @jules.fy active in For You" })).toBeVisible();
    await manage.getByRole("button", { name: "Back" }).click();
    await expect(profile(page).getByRole("button", { name: "Follow as @jules.plays" })).toBeVisible();
    await expect(profile(page).getByRole("button", { name: "Switch profile" })).toBeVisible();
});

test("one profile has nothing to switch to", async ({ page }) => {
    await openLeo(page, "");
    await expect(profile(page).locator("[data-fy-switch-profile]")).toBeHidden();
});
