import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// The web yearly (#54 v5 on the live paywall): Yearly | Weekly, yearly first
// and pre-selected, the price on Start God Mode, one savings badge. Shown only
// when /god-mode/billing lists web_checkout.plans (demo: default on, ?plans=0 off).

async function openPitch(page, query = "") {
    // Checkout opens in a new tab; a stand-in keeps this page (and its record) here.
    await page.addInitScript(() => { window.open = () => ({ location: {}, close() {} }); });
    await page.goto(`/app/?demo=1&signin=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#godModeCard").getByRole("button", { name: "Start God Mode" }).click();
    return page.getByRole("dialog", { name: "God Mode", exact: true });
}

test("the server's yearly shows Yearly | Weekly with yearly first and its price on the button", async ({ page }) => {
    const pitch = await openPitch(page);
    const plans = pitch.getByRole("radiogroup", { name: "God Mode plan" });
    await expect(plans.getByRole("radio")).toHaveText([/^Yearly/, "Weekly"]);
    await expect(plans.getByRole("radio", { name: /Yearly/ })).toHaveAttribute("aria-checked", "true");
    await expect(pitch.locator(".god-mode-plan-save")).toHaveCount(1);
    await expect(pitch.locator(".god-mode-plan-save")).toHaveText("Save 84%");
    const start = pitch.getByRole("button", { name: /Start God Mode/ });
    await expect(start).toContainText("$79.99/year · $1.54/week");
    await expect(pitch).toContainText("Reveal 2 voters or anonymous question authors every week.");
    await expect(pitch).toContainText("renews every year until you cancel");
    const earn = pitch.getByRole("button", { name: /Invite friends to earn God Mode/ });
    await expect(earn).toContainText("1/5");
    await expect(pitch).not.toContainText("qualifying");

    await plans.getByRole("radio", { name: "Weekly" }).click();
    await expect(plans.getByRole("radio", { name: "Weekly" })).toHaveAttribute("aria-checked", "true");
    await expect(start).toContainText("$9.99/week");
    await expect(start).not.toContainText("·");
    await expect(pitch).toContainText("renews every week until you cancel");
});

// The server's own reply (six7 web_checkout_plans_payload), not the demo's.
const WEEKLY = { plan: "weekly", price_label: "$9.99/week", price_cents: 999, price_interval: "week" };
const YEARLY = { plan: "yearly", price_label: "$79.99/year", price_cents: 7999, price_interval: "year" };
for (const [sent, plans, shown] of [
    ["both plans", [YEARLY, WEEKLY], [/^Yearly/, "Weekly"]],
    ["both plans, weekly first", [WEEKLY, YEARLY], [/^Yearly/, "Weekly"]],
    ["only the weekly", [WEEKLY], []],
    ["no plans at all", undefined, []],
]) test(`a server that sends ${sent} shows ${shown.length ? "both, at its prices" : "the weekly alone"}`, async ({ page }) => {
    const reply = JSON.stringify({ available: true, reason: null, price_label: "$9.99/week", price_cents: 999, price_interval: "week", plans });
    await page.route("**/demo-api.js*", (route) => (route.request().url().includes("original") ? route.continue() : route.fulfill({ contentType: "text/javascript", body: `
        import { DemoAPI } from "./demo-api.js?original";
        export * from "./demo-api.js?original";
        DemoAPI.prototype.demoWebCheckout = () => (${reply});` })));
    const pitch = await openPitch(page);
    const start = pitch.getByRole("button", { name: /Start God Mode/ });
    await expect(start).toBeVisible();
    const radios = pitch.getByRole("radiogroup", { name: "God Mode plan" }).getByRole("radio");
    if (!shown.length) {
        await expect(radios).toHaveCount(0);
        await expect(start).toContainText("$9.99 per week");
        return;
    }
    await expect(radios).toHaveText(shown);
    await expect(start).toContainText("$79.99/year");
    await radios.filter({ hasText: "Weekly" }).click();
    await expect(start).toContainText("$9.99/week");
});

test("checkout sends the picked plan, and a weekly-only server gets the old request", async ({ page }) => {
    let pitch = await openPitch(page);
    await pitch.getByRole("button", { name: /Start God Mode/ }).click();
    await expect.poll(() => page.evaluate(() => window.__validDemoCheckoutPlans || [])).toEqual(["yearly"]);

    pitch = await openPitch(page, "&plans=0");
    await expect(pitch.getByRole("radiogroup")).toHaveCount(0);
    await expect(pitch.getByRole("button", { name: /Start God Mode/ })).toContainText("$9.99 per week");
    await pitch.getByRole("button", { name: /Start God Mode/ }).click();
    await expect.poll(() => page.evaluate(() => window.__validDemoCheckoutPlans || [])).toEqual([null]);
});

test("the real adapter sends { plan } only when a plan was picked", async ({ page }) => {
    const origin = "https://api.six7.lol";
    await page.addInitScript((apiOrigin) => { window.VALID_API_BASE_URL = `${apiOrigin}/api/v1`; }, origin);
    const bodies = [];
    await page.route(`${origin}/api/v1/users/u1/stripe/checkout-session`, async (route) => {
        bodies.push(route.request().postData());
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "cs_1", url: "https://checkout.stripe.com/x" }) });
    });
    await page.goto("/");
    await page.evaluate(async () => {
        const { ValidAPI } = await import("/app/api.js");
        const api = new ValidAPI();
        await api.createGodModeCheckout("u1", "yearly");
        await api.createGodModeCheckout("u1");
    });
    expect(bodies).toEqual([JSON.stringify({ plan: "yearly" }), null]);
});

test("a yearly the server stopped selling falls back to the weekly paywall with its sentence", async ({ page }) => {
    const pitch = await openPitch(page);
    await page.evaluate(() => {
        const error = Object.assign(new Error("Yearly isn't available right now. Try weekly."), { status: 409, detail: "Yearly isn't available right now. Try weekly." });
        window.__validDemoCheckoutRefusal = error;
    });
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const original = DemoAPI.prototype.createGodModeCheckout;
        DemoAPI.prototype.createGodModeCheckout = async function (userId, plan) {
            if (plan === "yearly" && window.__validDemoCheckoutRefusal) throw window.__validDemoCheckoutRefusal;
            return original.call(this, userId, plan);
        };
    }, modulePath("demo-api.js"));
    await pitch.getByRole("button", { name: /Start God Mode/ }).click();
    await expect(pitch.locator("#godModeCheckoutStatus")).toContainText("Yearly isn't available right now. Try weekly.");
    await expect(pitch.getByRole("radiogroup")).toHaveCount(0);
    await expect(pitch).toContainText("renews every week until you cancel");
});

test("the profile quotes the actual yearly plan, even before the paywall opens", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await expect(page.locator("#godModeCard")).toContainText("$79.99/year");
    await expect(page.locator("#godModeCard")).not.toContainText("$9.99/week");
});

test("a late plan refresh cannot replace the checkout in progress", async ({ page }) => {
    const pitch = await openPitch(page);
    await expect(pitch.getByRole("radio").first()).toBeVisible();
    await pitch.getByText("Maybe later").click();
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const billing = DemoAPI.prototype.getGodModeBilling;
        DemoAPI.prototype.getGodModeBilling = async function (...args) {
            await new Promise(resolve => window.finishBilling = resolve);
            return billing.apply(this, args);
        };
        DemoAPI.prototype.getUser = () => new Promise(resolve => window.finishUser = () => resolve({}));
    }, modulePath("demo-api.js"));
    await page.locator("#godModeCard [data-open-god-mode]").click();
    await pitch.getByRole("radio", { name: "Weekly" }).click();
    const pay = pitch.locator("[data-start-god-mode]");
    await pay.click();
    await page.waitForFunction(() => !!window.finishUser && !!window.finishBilling);
    await page.evaluate(() => window.finishBilling());
    await expect(pay).toBeDisabled({timeout:1500});
    await page.evaluate(() => window.finishUser());
    await expect.poll(() => page.evaluate(() => window.__validDemoCheckoutPlans || [])).toEqual(["weekly"]);
});
