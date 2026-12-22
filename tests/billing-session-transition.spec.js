import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function start(page, query = "") {
    await page.goto("/app/?demo=1&signin=1&recap=off" + query);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const save = DemoAPI.prototype.saveSession;
        DemoAPI.prototype.saveSession = function (result) {
            save.call(this, result);
            window.billing = this;
            this.sessionRevision = (this.sessionRevision || 0) + 1;
        };
        window.tabs = [];
        window.open = () => {
            const entry = { closed: false, url: null };
            window.tabs.push(entry);
            return { location: { replace(url) { entry.url = url; } }, close() { entry.closed = true; } };
        };
        window.delayBilling = method => {
            billing[method] = (...args) => new Promise(resolve => {
                window.pendingBilling = { method, args, resolve };
            });
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("#bottomNav")).toBeVisible();
}

// A sheet resolves on its async close event. Switching the account at click
// time could cancel the original action before it ever reached the API.
async function pending(page, method) {
    await expect.poll(() => page.evaluate(() => window.pendingBilling?.method)).toBe(method);
    expect(await page.evaluate(() => pendingBilling.args[0])).toBe("demo-user");
}

async function checkout(page) {
    await start(page);
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#godModeCard [data-open-god-mode]").click();
    await page.locator("[data-start-god-mode]").click();
    await expect.poll(() => page.evaluate(() => tabs[0]?.url)).toBeTruthy();
}

test("an expired checkout never polls its session ID for the next account", async ({ page }) => {
    await checkout(page);
    await page.evaluate(() => {
        window.confirms = [];
        billing.confirmGodModeCheckout = async (...args) => { confirms.push(args); return {}; };
        window.dispatchEvent(new Event("focus"));
    });
    expect(await page.evaluate(() => confirms)).toEqual([["demo-user", "cs_demo"]]);
    await page.evaluate(() => {
        billing.clearSession();
        window.dispatchEvent(new Event("valid:session-expired"));
        billing.saveSession({ user: { id: "other" } });
        window.dispatchEvent(new Event("focus"));
    });
    expect(await page.evaluate(() => confirms)).toEqual([["demo-user", "cs_demo"]]);
});

test("late checkout success cannot activate a replacement session", async ({ page }) => {
    await checkout(page);
    await page.evaluate(() => {
        delayBilling("confirmGodModeCheckout");
        window.dispatchEvent(new Event("focus"));
    });
    await pending(page, "confirmGodModeCheckout");
    await page.evaluate(() => {
        billing.saveSession({ user: { id: billing.user.id, subscribed_user: false } });
        billing.getUser = async () => billing.user;
        pendingBilling.resolve({ completed: true, subscribed: true });
    });
    expect(await page.evaluate(() => billing.user.subscribed_user)).toBe(false);
});

test("a billing portal that arrives after an account switch closes its waiting tab", async ({ page }) => {
    await start(page, "&manage=god-mode&godmodebilling=past_due");
    await page.evaluate(() => delayBilling("createGodModeBillingPortal"));
    await page.locator("#godModeBillingRow").click();
    await pending(page, "createGodModeBillingPortal");
    await page.evaluate(() => {
        billing.saveSession({ user: { id: "other" } });
        pendingBilling.resolve({ url: "https://billing.invalid/former" });
    });
    expect(await page.evaluate(() => tabs)).toEqual([{ closed: true, url: null }]);
});

test("a late retention decline cannot unsubscribe the next account", async ({ page }) => {
    await start(page, "&manage=god-mode&godmode=1&freeweek=1");
    await page.evaluate(() => {
        delayBilling("declineGodModeRetentionOffer");
        window.cancellations = [];
        billing.unsubscribeFromGodMode = async id => { cancellations.push(id); return {}; };
    });
    await page.locator("#godModeUnsubscribeButton").click();
    await page.locator("#godModePlanUnsubscribe").click();
    await page.getByRole("button", { name: "Unsubscribe anyway" }).click();
    await pending(page, "declineGodModeRetentionOffer");
    await page.evaluate(() => {
        billing.saveSession({ user: { id: "other", subscribed_user: true } });
        pendingBilling.resolve({});
    });
    expect(await page.evaluate(() => cancellations)).toEqual([]);
});

test("session expiry dismisses the offer rather than leaving it beneath sign-in", async ({ page }) => {
    await start(page, "&manage=god-mode&godmode=1&freeweek=1");
    await page.locator("#godModeUnsubscribeButton").click();
    await page.locator("#godModePlanUnsubscribe").click();
    const offer = page.getByRole("button", { name: "Get my free week" });
    await expect(offer).toBeVisible();
    await page.evaluate(() => {
        billing.clearSession();
        window.dispatchEvent(new Event("valid:session-expired"));
    });
    await expect(page.locator("dialog[open]").filter({ hasText: "Get my free week" })).toHaveCount(0);
});

test("the first checkout response cannot clear a newer checkout in the same session", async ({ page }) => {
    await checkout(page);
    await page.evaluate(() => {
        delayBilling("confirmGodModeCheckout");
        const original = billing.confirmGodModeCheckout;
        window.ids = [];
        billing.confirmGodModeCheckout = (user, id) => {
            ids.push(id);
            return ids.length === 1 ? original(user, id) : Promise.resolve({ completed: false });
        };
        window.dispatchEvent(new Event("focus"));
        billing.createGodModeCheckout = async () => ({ id: "cs_new", url: "https://checkout.invalid/new" });
    });
    await pending(page, "confirmGodModeCheckout");
    await page.locator("[data-start-god-mode]").click();
    await expect.poll(() => page.evaluate(() => tabs[1]?.url)).toBe("https://checkout.invalid/new");
    await page.evaluate(() => pendingBilling.resolve({ completed: true, subscribed: true }));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    expect(await page.evaluate(() => ids)).toEqual(["cs_demo", "cs_new"]);
});

test("a retention lookup cannot leave the next account busy or present another account's offer", async ({ page }) => {
    await start(page, "&manage=god-mode&godmode=1");
    await page.evaluate(() => delayBilling("getGodModeRetentionOffer"));
    await page.locator("#godModeUnsubscribeButton").click();
    await page.locator("#godModePlanUnsubscribe").click();
    await pending(page, "getGodModeRetentionOffer");
    // Closed dialogs move their contents into a detached fragment. Keep the
    // actual row to check its state even after the editor is retired.
    const row = await page.locator("#godModeUnsubscribeButton").elementHandle();
    expect(await row.getAttribute("aria-busy")).toBe("true");
    await page.evaluate(() => {
        billing.clearSession();
        window.dispatchEvent(new Event("valid:session-expired"));
        billing.saveSession({ user: { id: "other", subscribed_user: true } });
        pendingBilling.resolve({ available: true });
    });
    await expect(page.locator("dialog[open]").filter({ hasText: "Get my free week" })).toHaveCount(0);
    await expect(page.locator("#profileDialog")).toHaveJSProperty("open", false);
    expect(await row.evaluate(button => [button.disabled, button.hasAttribute("aria-busy")])).toEqual([false, false]);
});

test("confirmation stays single-flight and updates the same account", async ({ page }) => {
    await checkout(page);
    await page.evaluate(() => {
        delayBilling("confirmGodModeCheckout");
        const original = billing.confirmGodModeCheckout;
        window.requests = 0;
        billing.confirmGodModeCheckout = (...args) => {
            requests++;
            return original(...args);
        };
        billing.getUser = async () => ({ ...billing.user, subscribed_user: true });
        window.dispatchEvent(new Event("focus"));
        window.dispatchEvent(new Event("focus"));
    });
    await pending(page, "confirmGodModeCheckout");
    await page.evaluate(() => pendingBilling.resolve({ completed: true, subscribed: true }));
    await expect(page.locator("#godModePitchDialog")).not.toBeVisible();
    await expect(page.locator("#godModeCard")).toContainText("God Mode Active");
    expect(await page.evaluate(() => requests)).toBe(1);
});
