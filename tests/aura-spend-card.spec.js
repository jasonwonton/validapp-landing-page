import { expect, test } from "@playwright/test";

// AuraSpendConfirmationModal, the card before aura is spent: Get boosted,
// Target a classmate, Nominate, a TBH request and a reveal all use it.
async function profile(page) {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
}

for (const width of [320, 390, 470, 820]) test(`the card sits in the middle of a ${width} px screen`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await profile(page);
    await page.locator('[data-buy-aura="global"]').click();
    const card = page.locator("#auraSpendDialog");
    await expect(card).toBeVisible();
    // The entrance animation settles on the final place.
    await expect(async () => {
        const gaps = await card.evaluate((element) => {
            const box = element.getBoundingClientRect();
            return { left: box.left, right: innerWidth - box.right, top: box.top, bottom: innerHeight - box.bottom };
        });
        expect(gaps.left).toBeGreaterThan(10);
        expect(Math.abs(gaps.left - gaps.right)).toBeLessThan(1);
        expect(Math.abs(gaps.top - gaps.bottom)).toBeLessThan(1);
    }).toPass({ timeout: 3000 });
    // A card, not a sheet: nothing to pull down.
    expect(await card.evaluate((element) => getComputedStyle(element, "::before").display)).toBe("none");
});

test("a tap on the dimmed screen around the card cancels, a tap on the card doesn't", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await profile(page);
    await page.locator('[data-buy-aura="global"]').click();
    const card = page.locator("#auraSpendDialog");
    await card.locator("#auraSpendTitle").click();
    await expect(card).toBeVisible();
    await page.mouse.click(195, 40);
    await expect(card).toBeHidden();
    await expect(page.locator('[data-buy-aura="global"]')).toBeEnabled();
});
