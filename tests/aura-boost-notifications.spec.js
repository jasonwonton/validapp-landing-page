import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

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
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.purchaseTargetedBoost = async () => { throw Object.assign(new Error("Boosts are paused right now."), { name: "APIError", status: 409 }); };
    }, modulePath("demo-api.js"));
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
for (const layout of ["classic", "redesign"]) test(`notification targets show the ring around their border in ${layout}`, async ({ page }) => {
    const query = layout === "redesign" ? "fychat=1&" : "";
    const ring = (locator) => locator.evaluate((element) => {
        const after = getComputedStyle(element, "::after");
        const sides = ["Top", "Right", "Bottom", "Left"];
        const style = getComputedStyle(element);
        return { animation: after.animationName, shadow: after.boxShadow,
            inset: sides.map(side => after[side.toLowerCase()]),
            border: sides.map(side => `${-parseFloat(style["border" + side + "Width"])}px`) };
    });
    await openNotification(page, query + "tab=profile&notification=aura_gifted");
    await expect(page.locator("[data-profile-stat='aura']")).toBeFocused();
    // The fresh profile replaces the element, and its ring, once more.
    let aura, purchases;
    await expect(async () => {
        aura = await ring(page.locator("[data-profile-stat='aura']"));
        expect(aura).toMatchObject({ animation: "question-target", inset: aura.border });
    }).toPass({ timeout: 3000 });
    expect(aura.shadow).toMatch(/0px 0px 0px 5px$/);

    await openNotification(page, query + "tab=profile&notification=boost_expired&boost_type=targeted");
    await expect(page.locator("#purchasesSection")).toBeFocused();
    await expect(async () => {
        purchases = await ring(page.locator("#purchasesSection"));
        expect(purchases).toMatchObject({ animation: "question-target", inset: purchases.border });
    }).toPass({ timeout: 3000 });
    expect(purchases.shadow).toMatch(/0px 0px 0px 5px$/);
});

function hint(page, userId) {
    return page.evaluate(async ([id, path]) => (await import(path)).recipientHint(id), [userId, modulePath("push-recipient.js")]);
}

// PushTapRoute.isForAnotherAccount: a push whose `r` names another account opens nothing.
test("a secret-admirer push for another account (its r hint) opens nothing; for this one it opens", async ({ page }) => {
    await page.goto("/app/?demo=1");
    const other = await hint(page, "someone-else");
    const mine = await hint(page, "demo-user");
    await openNotification(page, `notification=targeted_by_boost&r=${other}`);
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
    await expect(page).not.toHaveURL(/notification=/);
    await expect(page.locator("#targetedBoostDialog")).toBeHidden();
    await openNotification(page, `notification=targeted_by_boost&r=${mine}`);
    await expect(page.locator("#targetedBoostDialog")).toBeVisible();
});

for (const theme of ["light", "dark"]) test(`a late privacy read keeps Aura focused on the narrow ${theme} profile`, async ({ page, browserName }, info) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/app/?demo=1&signin=1&fychat=1&notification=aura_gifted");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const request = DemoAPI.prototype.request;
        DemoAPI.prototype.request = function (route, options) {
            if (route.endsWith("/school-details")) {
                return new Promise(resolve => { window.hideSchool = () => resolve({ setting: "nobody" }); });
            }
            return request.call(this, route, options);
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    const aura = page.locator(".profile-v4 [data-profile-stat='aura']");
    const school = page.locator("#profileCard .profile-school-meta-item").filter({ hasText: "Westview" });
    await expect(aura).toBeFocused();
    await expect(school).toBeVisible();
    await page.waitForFunction(() => typeof window.hideSchool === "function");
    await page.evaluate(() => window.hideSchool());
    await expect(school).toHaveCount(0);
    await expect(aura).toBeFocused();
    await expect(aura).toBeInViewport();
    await page.screenshot({ path: info.outputPath("aura-" + theme + ".png"), scale: "css" });
    // macOS Safari uses Option-Tab to include buttons in keyboard navigation.
    await page.keyboard.press(browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab");
    await expect(page.locator("[data-profile-friends]")).toBeFocused();
});

for (const route of ["aura_gifted", "boost_expired&boost_type=targeted", "target_voted&target_user_id=classmate-1"]) {
    test(`a stale recipient cannot open the ${route} destination`, async ({ page }) => {
        await page.goto("/app/?demo=1");
        const other = await hint(page, "someone-else");
        await openNotification(page, `tab=feed&notification=${route}&r=${other}`);
        await expect(page).not.toHaveURL(/notification=/);
        await expect(page.getByRole("button", { name: "Feed", exact: true })).toHaveAttribute("aria-current", "page");
        await expect(page.locator("#classmateProfileDialog")).toBeHidden();
        await expect(page.locator("#profileStatus")).toBeEmpty();
        await expect(page).not.toHaveURL(/[?&](r|boost_type|target_user_id)=/);
    });
}

test("a matching Aura push opens the updated balance and discards its recipient hint", async ({ page }) => {
    await page.goto("/app/?demo=1");
    await openNotification(page, `notification=aura_gifted&r=${await hint(page, "demo-user")}`);
    await expect(page.locator("[data-profile-stat='aura']")).toBeFocused();
    await expect(page).not.toHaveURL(/[?&](notification|r)=/);
});

test("a running app ignores a stale boost tap before adding a history entry", async ({ page }) => {
    await openNotification(page, "tab=feed");
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toHaveAttribute("aria-current", "page");
    const other = await hint(page, "someone-else");
    const mine = await hint(page, "demo-user");
    await page.evaluate(({ other, mine }) => {
        const push = history.pushState;
        window.pushedNotifications = [];
        history.pushState = function (...args) {
            const value = new URL(args[2], location.href).searchParams.get("notification");
            if (value) window.pushedNotifications.push(value);
            return push.apply(this, args);
        };
        const tap = url => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", {
            data: { type: "VALID_NOTIFICATION_CLICK", url },
        }));
        tap(`/app/?notification=target_voted&target_user_id=classmate-1&r=${other}`);
        tap(`/app/?notification=boost_expired&boost_type=targeted&r=${mine}`);
    }, { other, mine });
    await expect(page.locator("#purchasesSection")).toBeFocused();
    await expect(page.locator("#classmateProfileDialog")).toBeHidden();
    const pushed = await page.evaluate(() => window.pushedNotifications);
    expect(pushed).toContain("boost_expired");
    expect(pushed).not.toContain("target_voted");
    await expect(page).not.toHaveURL(/[?&](notification|r|boost_type|target_user_id)=/);
});

// BoostSentimentModal, then BoostFeedbackSheet.
test("a boost asks How are we doing? until answered, and Needs work opens Feedback", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    // The boost stays for sale, so it can be bought again.
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.purchaseGlobalBoost = async () => ({});
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    const boost = async () => {
        await page.locator('[data-buy-aura="global"]').click();
        await page.locator("#confirmAuraSpend").click();
    };
    const ask = page.getByRole("dialog", { name: "How are we doing?" });
    await boost();
    await expect(ask).toBeVisible();
    await ask.getByRole("button", { name: "Maybe later" }).click();
    await expect(ask).toHaveCount(0);
    await boost();
    await ask.getByRole("button", { name: "Needs work" }).click();
    const sheet = page.getByRole("dialog", { name: "Feedback" });
    await expect(sheet.getByText("Make the active tab easier to spot.")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Send" })).toBeDisabled();

    // A failed send keeps the note.
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.submitFeedback = async () => { throw Object.assign(new Error("Feedback is busy. Try again."), { name: "APIError", status: 429 }); };
    }, modulePath("demo-api.js"));
    await sheet.getByRole("textbox").fill("More polls please");
    await sheet.getByRole("button", { name: "Send" }).click();
    await expect(sheet.getByRole("alert")).toBeVisible();
    await expect(sheet.getByRole("textbox")).toHaveValue("More polls please");
    await sheet.getByRole("button", { name: "Close" }).click();
    await boost();
    await expect(page.locator("#toast")).toContainText("You're boosted");
    await expect(ask).toHaveCount(0);
});
