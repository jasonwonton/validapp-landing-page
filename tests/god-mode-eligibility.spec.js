import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function profile(page, status = null) {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async ({ path, status }) => {
        const { DemoAPI } = await import(path);
        const get = DemoAPI.prototype.getGodModeBilling;
        window.billingStatus = status;
        window.opened = [];
        window.open = () => ({ location: { replace: url => opened.push(url) }, close() {} });
        DemoAPI.prototype.getGodModeBilling = async function (...args) {
            return billingStatus || get.apply(this, args);
        };
    }, { path: modulePath("demo-api.js"), status });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    return page.locator("#godModeCard");
}

const pitch = page => page.locator("#godModePitchDialog");
const blocked = reason => ({ web_checkout: { available: false, reason } });

for (const theme of ["light", "dark"]) test("the eligible yearly pitch in " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    const card = await profile(page);
    await expect(card).toContainText("$79.99/year");
    await card.locator("button").click();
    await expect(pitch(page)).toContainText("renews every year");
    await expect(pitch(page).locator(".god-mode-benefit-card")).toHaveCount(4);
    await expect(pitch(page).locator(".god-mode-reveal-names strong")).toHaveCount(4);
    await page.screenshot({ path: info.outputPath("yearly-" + theme + ".png"), animations: "disabled", scale: "css" });
});

for (const theme of ["light", "dark"]) test("Apple billing leaves Earn available without a Stripe offer in " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    const card = await profile(page, blocked("apple_billing"));
    await expect(card).not.toContainText("/week");
    await card.locator("button").click();
    const dialog = pitch(page);
    await expect(dialog).toContainText("managed through Apple", { timeout: 2000 });
    await expect(dialog.locator("[data-start-god-mode]")).toHaveCount(0);
    await expect(dialog).not.toContainText("renews every");
    await page.screenshot({ path: info.outputPath("apple-" + theme + ".png"), animations: "disabled", scale: "css" });
    await dialog.locator("[data-earn-god-mode]").click();
    await expect(page.locator("#godModeEarnChooserDialog")).toBeVisible();
    expect(await page.evaluate(() => opened)).toEqual([]);
});

test("weekly-only profile and pitch agree on the server price", async ({ page }) => {
    const card = await profile(page, { web_checkout: { available: true, price_label: "$8.99/week" } });
    await expect(card).toContainText("$8.99/week", { timeout: 2000 });
    await card.locator("button").click();
    await expect(pitch(page)).toContainText("$8.99 per week");
});

// GodModePitchView.fixWebPayment: any web subscription that still bills without
// giving God Mode, even while the App Store retries its own (webBillingBlocksPurchase).
for (const [status, reason] of [["past_due", "stripe_billing"], ["unpaid", "stripe_billing"], ["incomplete", "stripe_billing"], ["paused", "stripe_billing"], ["past_due", "apple_renewing"]])
    test(`a ${status} web payment (${reason}) says to fix the card and opens only the authorized portal`, async ({ page }) => {
        const card = await profile(page, { ...blocked(reason), stripe_status: status, manage: "stripe_portal" });
        await card.locator("button").click();
        const dialog = pitch(page);
        const fix = dialog.locator("[data-manage-billing]");
        await expect(fix.locator("strong")).toHaveText("Fix your card", { timeout: 2000 });
        await expect(fix.locator("small")).toHaveText("Your web God Mode payment didn't go through. Update it in Stripe to turn God Mode back on.");
        await expect(dialog.locator("[data-start-god-mode]")).toHaveCount(0);
        await expect(dialog).not.toContainText("managed through Apple");
        await fix.click();
        await expect.poll(() => page.evaluate(() => opened)).toEqual(["https://billing.stripe.com/demo"]);
    });

test("a web subscription whose payment went through is never told to fix the card", async ({ page }) => {
    const card = await profile(page, { ...blocked("stripe_billing"), stripe_status: "active", manage: "stripe_portal" });
    await card.locator("button").click();
    await expect(pitch(page).getByRole("button", { name: "Manage billing" })).toBeVisible();
    await expect(pitch(page)).not.toContainText("Fix your card");
});

test("an Apple denial during yearly checkout never suggests trying weekly", async ({ page }) => {
    const card = await profile(page);
    await card.locator("button").click();
    await expect(pitch(page).getByRole("radio").first()).toBeVisible();
    await page.evaluate(async ({ path, denied }) => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.createGodModeCheckout = async function () {
            window.billingStatus = denied;
            throw Object.assign(new Error("This account's God Mode billing is managed through Apple."), { status: 409 });
        };
    }, { path: modulePath("demo-api.js"), denied: blocked("apple_billing") });
    await pitch(page).locator("[data-start-god-mode]").click();
    await expect(pitch(page)).toContainText("managed through Apple");
    await expect(pitch(page).locator("[data-start-god-mode]")).toHaveCount(0, { timeout: 2000 });
});

test("a repaired web subscription refreshes the signed-in user before showing benefits", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.getGodModeBilling = async () => {
            await new Promise(resolve => { window.finishRead = resolve; });
            return { subscribed: true, provider: "stripe", web_checkout: { available: false, reason: "subscribed" } };
        };
        const getUser = DemoAPI.prototype.getUser;
        DemoAPI.prototype.getUser = async function (...args) {
            return { ...await getUser.apply(this, args), subscribed_user: window.repaired === true };
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.waitForFunction(() => typeof window.finishRead === "function");
    await page.evaluate(() => { window.repaired = true; window.finishRead(); });
    await expect(page.locator("#godModeCard")).toContainText("Your benefits are active", { timeout: 2000 });
});

test("a pending eligibility check keeps Earn usable without advertising weekly", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.getGodModeBilling = () => new Promise(resolve => { window.resolveBilling = resolve; });
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#godModeCard button").click();
    await expect(pitch(page).locator("[data-earn-god-mode]")).toBeVisible();
    await expect(pitch(page).locator("[data-start-god-mode]")).toHaveCount(0, { timeout: 1000 });
    await page.evaluate(() => window.resolveBilling({}));
    await expect(pitch(page).locator("[data-start-god-mode]")).toBeVisible();
});

test("a late repair cannot activate another sign-in for the same account", async ({ page }) => {
    const card = await profile(page);
    await expect(card).toContainText("$79.99/year");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        window.billingStatus = { subscribed: true };
        DemoAPI.prototype.getUser = function () {
            window.client = this;
            return new Promise(resolve => { window.finishUser = resolve; });
        };
    }, modulePath("demo-api.js"));
    await card.locator("button").click();
    await page.waitForFunction(() => typeof window.finishUser === "function");
    await page.evaluate(() => {
        client.saveSession({ user: { id: client.user.id, subscribed_user: false } });
        client.sessionRevision = (client.sessionRevision || 0) + 1;
        finishUser({ subscribed_user: true });
    });
    expect(await page.evaluate(() => client.user.subscribed_user)).toBe(false);
});

test("an earlier profile read cannot replace the paywall's disabled checkout", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        window.reads = [];
        DemoAPI.prototype.getGodModeBilling = () => new Promise(resolve => reads.push(resolve));
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.waitForFunction(() => reads.length === 1);
    const card = page.locator("#godModeCard");
    await card.locator("button").click();
    await page.evaluate(status => reads[1](status), blocked("disabled"));
    await expect(pitch(page)).toContainText("Checkout is unavailable right now.");
    await page.evaluate(() => reads[0]({ web_checkout: { available: true, price_label: "$8.99/week" } }));
    await expect(card).not.toContainText("/week");
    await expect(pitch(page).locator("[data-start-god-mode]")).toHaveCount(0);
});
