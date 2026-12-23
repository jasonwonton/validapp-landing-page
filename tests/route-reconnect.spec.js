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
