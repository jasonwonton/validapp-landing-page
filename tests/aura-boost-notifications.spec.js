import { expect, test } from "@playwright/test";

async function openNotification(page, query) {
    await page.goto(`/app/?demo=1&signin=1&${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
}

test("aura and owned-boost notifications reveal refreshed authoritative profile state", async ({ page }) => {
    await openNotification(page, "tab=profile&notification=aura_gifted");
    await expect(page.getByRole("button", { name: "Profile", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("#profileStatus")).toHaveText("Your aura balance is up to date: 1,280 aura.");
    await expect(page.locator("[data-profile-stat='aura']")).toBeFocused();
    await expect(page).not.toHaveURL(/notification=|boost_type=|target_user_id=/);

    await openNotification(page, "tab=profile&notification=boost_expired&boost_type=targeted");
    await expect(page.locator("#profileStatus")).toHaveText("Your targeted boost ended. Current boost status is shown below.");
    await expect(page.locator("#purchasesSection")).toBeFocused();
    await expect(page).not.toHaveURL(/notification=|boost_type=/);

    await openNotification(page, "tab=profile&notification=target_voted&target_user_id=classmate-1");
    const profile = page.getByRole("dialog", { name: "Profile" });
    await expect(profile).toBeVisible();
    await expect(profile.getByRole("heading", { name: "Maya Chen" })).toBeVisible();
    await expect(page.locator("#toast")).toContainText("Your boost worked");
    await expect(page).not.toHaveURL(/notification=|target_user_id=/);
});

// TargetBackSheet: enough aura opens the targeted boost picker as "Target someone back 💘".
test("secret-admirer boost notification opens Target someone back without exposing identity", async ({ page }) => {
    await openNotification(page, "notification=targeted_by_boost");
    const picker = page.locator("#targetedBoostDialog");
    await expect(picker).toBeVisible();
    await expect(picker.locator("h2")).toHaveText("Target someone back 💘");
    await expect(page.getByText("A secret admirer is now appearing more often in your polls.")).toHaveCount(0);
    await expect(page).not.toHaveURL(/notification=|booster/);
    await picker.getByRole("button", { name: "Close" }).click();
    await expect(picker).toBeHidden();
});

// NeedsMoreAuraCard: short of the boost, how much is missing and Play to earn it.
test("secret-admirer boost notification short of aura says how much is missing", async ({ page }) => {
    await openNotification(page, "aura=50&notification=targeted_by_boost");
    const sheet = page.locator("dialog.target-back-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet.locator("h2")).toHaveText("Target someone back");
    await expect(sheet).toContainText("You need 150 more aura");
    await expect(sheet).toContainText("A targeted boost costs 200 aura. You have 50. Answer polls in Play to earn the rest.");
    await sheet.getByRole("button", { name: "Play to earn it" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Play", exact: true })).toHaveAttribute("aria-current", "page");
});

test("a failed target-back boost says Couldn't send it", async ({ page }) => {
    await openNotification(page, "notification=targeted_by_boost");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        DemoAPI.prototype.purchaseTargetedBoost = async () => { throw Object.assign(new Error("Boosts are paused right now."), { name: "APIError", status: 409 }); };
    });
    const picker = page.locator("#targetedBoostDialog");
    await expect(picker.locator("[data-targeted-boost]").first()).toBeVisible();
    await picker.locator("[data-targeted-boost]:not(:disabled)").first().click();
    await page.locator("#confirmAuraSpend").click();
    const alert = page.locator(".ui-sheet-alert");
    await expect(alert).toContainText("Couldn't send it");
    await expect(alert).toContainText("Boosts are paused right now.");
});

// The target ring is a ::after pseudo-element (an opacity fade, not a box-shadow
// animation); every notification target must carry it, sized to its border.
test("notification targets show the ring around their border", async ({ page }) => {
    const ring = (locator) => locator.evaluate((element) => {
        const after = getComputedStyle(element, "::after");
        const border = parseFloat(getComputedStyle(element).borderTopWidth);
        return { animation: after.animationName, shadow: after.boxShadow, inset: after.top, border: `-${border}px` };
    });
    await openNotification(page, "tab=profile&notification=aura_gifted");
    await expect(page.locator("[data-profile-stat='aura']")).toBeFocused();
    const aura = await ring(page.locator("[data-profile-stat='aura']"));
    expect(aura).toMatchObject({ animation: "question-target", inset: aura.border });
    expect(aura.shadow).toMatch(/0px 0px 0px 5px$/);

    await openNotification(page, "tab=profile&notification=boost_expired&boost_type=targeted");
    await expect(page.locator("#purchasesSection")).toBeFocused();
    const purchases = await ring(page.locator("#purchasesSection"));
    expect(purchases).toMatchObject({ animation: "question-target", inset: purchases.border });
    expect(purchases.shadow).toMatch(/0px 0px 0px 5px$/);
});

// PushTapRoute.isForAnotherAccount: a push whose `r` names another account opens nothing.
test("a secret-admirer push for another account (its r hint) opens nothing; for this one it opens", async ({ page }) => {
    const hint = async (userId) => page.evaluate(async (id) => (await import("/app/push-recipient.js")).recipientHint(id), userId);
    await page.goto("/app/?demo=1");
    const other = await hint("someone-else");
    const mine = await hint("demo-user");
    await openNotification(page, `notification=targeted_by_boost&r=${other}`);
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator("#targetedBoostDialog")).toBeHidden();
    await openNotification(page, `notification=targeted_by_boost&r=${mine}`);
    await expect(page.locator("#targetedBoostDialog")).toBeVisible();
});
