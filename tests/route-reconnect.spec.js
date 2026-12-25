import { expect, test } from "@playwright/test";
import { moduleRoute } from "./fixtures/app-modules.js";

test("a second offline attempt can recover without leaving Chats or reloading", async ({ page, context }) => {
    let offline = true;
    const requests = [];
    await context.route(moduleRoute("routes/chats.js"), route => {
        requests.push(route.request().url());
        return offline ? route.abort("internetdisconnected") : route.continue();
    });
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    const retry = page.locator("#chatsRoot [data-route-retry]");
    await expect(retry).toBeVisible();
    const initial = requests.length;
    await retry.click();
    await expect(retry).toBeVisible();
    expect(requests.length).toBeGreaterThan(initial);

    offline = false;
    const before = requests.length;
    await page.evaluate(() => {
        dispatchEvent(new Event("online"));
        dispatchEvent(new Event("online"));
    });
    await expect(page.getByRole("button", { name: /Noah Williams/ }).first()).toBeVisible();
    await expect(retry).toHaveCount(0);
    expect(requests).toHaveLength(before + 1);
    // A retry may change the module identity, never the release or HTTP cache key.
    expect(new Set(requests.map(url => url.split("#")[0])).size).toBe(1);
});

test("Try again brings Chats back once a file it needs has failed twice, loading the page again where the browser remembers the failure", async ({ page, context }) => {
    let offline = true;
    await context.route(moduleRoute("chat/thumbhash.js"), route => offline ? route.abort("internetdisconnected") : route.continue());
    await page.goto("/app/?demo=1&signin=1&tab=chats");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    const retry = page.locator("#chatsRoot [data-route-retry]");
    await expect(retry).toBeVisible();
    await page.evaluate(() => { window.samePage = true; });
    await retry.click();
    await expect(retry).toBeVisible();
    expect(await page.evaluate(() => window.samePage)).toBe(true);
    offline = false;
    await retry.click();
    // Some Chrome versions ask for the file again and Chats opens in place; the others remember the failure, so the page loads again.
    await expect.poll(() => page.evaluate(() => !window.samePage || !document.querySelector("#chatsRoot [data-route-retry]") && !!document.querySelector("#chatsRoot .chat-row")).catch(() => false)).toBe(true);
});

test("Chats and the tabs come without the code that shows who is active", async ({ page, context }) => {
    // Only the first ask fails: Chats reads the same file for its own labels.
    let asked = 0;
    await context.route(moduleRoute("chat/presence.js"), route => (asked++ ? route.continue() : route.abort("failed")));
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Chats", exact: true })).toBeVisible();
    await expect(page.locator("body")).toHaveClass(/authenticated/);
    expect(asked).toBeGreaterThan(0);
});
