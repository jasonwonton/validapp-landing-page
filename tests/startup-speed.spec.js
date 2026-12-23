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

test("the Feed's code is asked for before the account's answers arrive", async ({ page }) => {
    let answered = false;
    let askedEarly = false;
    await page.route("**/api/v1/config", async (route) => {
        await expect.poll(() => askedEarly).toBe(true);
        answered = true;
        return route.fulfill({ json: {} });
    });
    await page.route("**/api/v1/auth/session", (route) => route.fulfill({ json: { user: { id: "user-alpha" } } }));
    page.on("request", (request) => { if (new URL(request.url()).pathname === modulePath("routes/feed.js")) askedEarly = !answered; });
    await page.goto("/app/");
    await expect.poll(() => answered).toBe(true);
});

test.describe("the first visit's service worker", () => {
    test.use({ serviceWorkers: "allow" });
    test.skip(({ browserName }) => browserName !== "chromium", "Service workers are blocked in the other projects");

    const registered = (page) => page.evaluate(async () => Boolean(await navigator.serviceWorker.getRegistration()));
    test.beforeEach(async ({ page }) => {
        await page.route("**/api/v1/auth/session", (route) => route.fulfill({ status: 401, json: { detail: "Authentication required" } }));
    });

    test("waits for the first screen, then installs by itself", async ({ page }) => {
        await page.goto("/app/");
        await expect(page.locator("#authView")).toBeVisible();
        expect(await registered(page)).toBe(false);
        await expect.poll(() => registered(page), { timeout: 15_000 }).toBe(true);
    });

    test("starts at once when For You needs it", async ({ page }) => {
        // No timer of 2.5 s or more ever fires: only the request can start it.
        await page.addInitScript(() => {
            const later = window.setTimeout;
            window.setTimeout = (run, delay, ...args) => (delay >= 2_500 ? 0 : later(run, delay, ...args));
        });
        await page.goto("/app/");
        await expect(page.locator("#authView")).toBeVisible();
        expect(await registered(page)).toBe(false);
        await page.evaluate(() => dispatchEvent(new Event("valid:worker-needed")));
        await expect.poll(() => registered(page)).toBe(true);
    });
});
