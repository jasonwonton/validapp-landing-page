import { expect, test } from "@playwright/test";

test("a cancelled New Chat hold cannot swallow the next independent tap", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "New chat", exact: true }).click();
    const picker = page.locator('[data-chat-screen="create"]');
    const row = picker.locator('[data-pick-person="classmate-2"]');
    await expect(picker.locator("[data-create-friend]").first()).toBeVisible();
    const touch = { isPrimary: true, pointerId: 3, pointerType: "touch", button: 0 };
    await row.dispatchEvent("pointerdown", touch);
    const profile = page.locator("#classmateProfileDialog");
    await expect(profile).toBeVisible();
    await row.dispatchEvent("pointercancel", touch);
    await page.locator("#backToClassmatesButton").click();
    await expect(profile).toBeHidden();
    await expect(row).toHaveAttribute("aria-pressed", "false");
    await (test.info().project.use.hasTouch ? row.tap() : row.click());
    await expect(row).toHaveAttribute("aria-pressed", "true", { timeout: 1000 });
});
