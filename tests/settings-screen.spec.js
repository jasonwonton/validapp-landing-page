import { expect, test } from "@playwright/test";

// Settings in the iPhone's order and words (ProfileSettingsScreen.swift).
async function open(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=profile&foryou=1&foryouwatch=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    if (query.includes("passkeys=0")) await page.locator("#passkeyEnrollmentDialog").getByRole("button", { name: "Not now" }).click();
    await page.locator("[data-profile-settings]").click();
    const settings = page.locator("#profileSettingsScreen");
    await expect(settings.getByRole("switch", { name: /For You feed/ })).toBeVisible({ timeout: 20_000 });
    return settings;
}

test("one account card, Your activity, Help & safety and Log out", async ({ page }) => {
    const settings = await open(page, "&passkeys=0&schoolemail=1");
    await expect(settings.locator(".settings-ios > *:visible").evaluateAll((nodes) => nodes.map((node) => node.id || node.className.split(" ").at(-1))))
        .resolves.toEqual(["device-preferences", "privacySettings", "forYouActivity", "settings-help"]);
    const rows = await settings.locator("#privacySettings :is(.settings-row strong, .fy-settings-switch > span:nth-child(2) > span)").allTextContents();
    expect(rows.slice(0, 3)).toEqual(["Account", "Privacy", "Notifications"]);
    expect(rows).toContain("For You feed");
    await expect(settings.locator("#forYouActivity h3")).toHaveText("Your activity");
    await expect(settings.locator(".settings-help :is(strong:visible, #profileSignOutButton)")).toHaveText(["Help & safety", "Set up a passkey", "Log out"]);
    await settings.getByRole("button", { name: /Help & safety/ }).click();
    const help = page.getByRole("dialog", { name: "Help & safety", exact: true });
    await help.getByRole("button", { name: /Leave feedback/ }).click();
    await expect(page.locator("#feedbackDialog")).toBeVisible();
    await page.locator("#feedbackDialog").evaluate((dialog) => dialog.close());
    await help.getByRole("button", { name: /Set up a passkey/ }).click();
    await expect(help.getByRole("button", { name: /Set up a passkey/ })).toBeHidden();
    await page.goBack();
    await expect(help).toBeHidden();
    await expect(settings).toBeVisible();
});

for (const [width, height] of [[412, 915], [320, 640]]) for (const colorScheme of ["light", "dark"]) {
    test(`pictures ${width} ${colorScheme}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme });
        const settings = await open(page, "&passkeys=0&schoolemail=1&identities=1");
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(500);
        expect(await settings.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
        await page.screenshot({ path: `artifacts/settings-top-${width}-${colorScheme}.png`, scale: "css" });
        await settings.evaluate((node) => node.scrollTo(0, 99999));
        await page.waitForTimeout(200);
        await page.screenshot({ path: `artifacts/settings-bottom-${width}-${colorScheme}.png`, scale: "css" });
        await settings.getByRole("button", { name: /Help & safety/ }).click();
        await page.waitForTimeout(400);
        await page.screenshot({ path: `artifacts/settings-help-${width}-${colorScheme}.png`, scale: "css" });
    });
}

for (const colorScheme of ["light", "dark"]) test(`Privacy starts its card with Friends and For You ${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 });
    await page.emulateMedia({ colorScheme });
    const settings = await open(page, "&identities=1");
    await settings.locator("#privacyButton").click();
    const privacy = page.getByRole("dialog", { name: "Privacy", exact: true });
    const first = privacy.locator(".privacy-section").nth(1).locator("button").first();
    await expect(first).toContainText("How your profiles and followers work");
    await page.waitForTimeout(300);
    await page.screenshot({ path: `artifacts/privacy-${colorScheme}.png`, scale: "css" });
    await first.click();
    const info = page.getByRole("dialog", { name: "Friends and For You", exact: true });
    await expect(info).toContainText("When two For You profiles follow each other, they’re mutuals.");
    await page.waitForTimeout(300);
    await page.screenshot({ path: `artifacts/privacy-friends-info-${colorScheme}.png`, scale: "css" });
    await info.getByRole("button", { name: "Done" }).click();
    await expect(info).toHaveCount(0);
    await privacy.locator("[data-who-can=posts]").click();
    await expect(page.locator(".privacy-audience-sheet")).toContainText("Mutuals on For You are separate.");
});
