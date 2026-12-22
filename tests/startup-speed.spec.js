import { test, expect } from "@playwright/test";
import { modulePath, moduleRoute } from "./fixtures/app-modules.js";

// Start-up order: what loads after the first screen is up (smooth audit
// 2026-12-16, fix 7).

async function signIn(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("#feedList > [data-list-key]").first()).toBeVisible();
}

const CHATS_ROUTE = moduleRoute("routes/chats.js");
const isChatsRoute = (url) => new URL(url).pathname === modulePath("routes/chats.js");

test("after the feed paints, the Chats route loads while idle", async ({ page }) => {
    const chatsRequests = [];
    page.on("request", (request) => { if (isChatsRoute(request.url())) chatsRequests.push(request.url()); });
    await signIn(page);
    await expect.poll(() => chatsRequests.length).toBe(1);
    // Opening Chats then uses the warmed module.
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator("#chatsPanel")).toBeVisible();
    expect(chatsRequests.length).toBe(1);
});

test("with Save-Data on, nothing is warmed ahead of a tap", async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true, addEventListener() {}, removeEventListener() {} } });
    });
    const chatsRequests = [];
    page.on("request", (request) => { if (isChatsRoute(request.url())) chatsRequests.push(request.url()); });
    await signIn(page);
    await page.waitForTimeout(2_500);
    expect(chatsRequests).toEqual([]);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect.poll(() => chatsRequests.length).toBe(1);
});

test("a failed warm-up is forgotten: opening Chats fetches the route again", async ({ page }) => {
    let attempts = 0;
    await page.route(CHATS_ROUTE, (route) => {
        attempts++;
        return attempts === 1 ? route.abort("internetdisconnected") : route.continue();
    });
    await signIn(page);
    await expect.poll(() => attempts).toBe(1);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect.poll(() => attempts).toBe(2);
    await expect(page.locator("#chatsPanel")).toBeVisible();
});
