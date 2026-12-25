import { expect, test } from "@playwright/test";


test("profile editor uses semantic icons for every Android action", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: /Profile information/i }).click();

    const rows = page.locator("#profileEditorHub .profile-editor-row");
    await expect(rows).toHaveCount(5);
    const icons = rows.locator(".profile-editor-row-icon [data-ui-icon]");
    await expect(icons).toHaveCount(5);
    expect(await icons.evaluateAll((all) => all.map((icon) => icon.dataset.uiIcon))).toEqual(["at", "id-card", "bank", "cap", "person-2"]);
    expect(await rows.locator(".profile-editor-row-icon").allTextContents()).toEqual(["", "", "", "", ""]);
});
