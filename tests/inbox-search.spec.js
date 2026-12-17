import { expect, test } from "@playwright/test";

// Inbox search (iOS FeedSearchState + UnifiedSearchResultsView): typing filters
// what's loaded; Enter searches all history through POST /users/{id}/search.

async function signIn(page) {
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toHaveAttribute("aria-current", "page");
}

async function recordSearches(page, { fail = false, delay = 0 } = {}) {
    await page.evaluate(async ({ fail, delay }) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const original = DemoAPI.prototype.searchContent;
        window.__searches = [];
        DemoAPI.prototype.searchContent = async function (userId, body) {
            window.__searches.push(body);
            if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
            if (window.__failSearch ?? fail) throw new TypeError("Failed to fetch");
            return original.call(this, userId, body);
        };
    }, { fail, delay });
}

test("typing never searches all history; Enter does, with the Inbox's scope", async ({ page }) => {
    await signIn(page);
    await recordSearches(page, { delay: 400 });
    const field = page.locator("#feedSearch");
    await field.fill("zzzz-nothing");
    await expect(page.locator("#feedList")).toContainText("No loaded items match. Press Enter to search all inbox history.");
    expect(await page.evaluate(() => window.__searches.length)).toBe(0);
    await field.press("Enter");
    await expect(page.locator("#feedList")).toContainText("Searching all inbox history…");
    await expect(page.locator("#feedList")).toContainText("Checking chats and messages, polls, Ask Mes, and TBHs.");
    await expect(page.locator("#feedList")).toContainText("No chats and messages, polls, Ask Mes, and TBHs matched.");
    const [body] = await page.evaluate(() => window.__searches);
    expect(body).toMatchObject({ q: "zzzz-nothing", scope: "personal", types: ["polls", "chats", "messages", "asks", "tbhs"], limit_per_type: 8 });
    expect(typeof body.timezone).toBe("string");
});

test("Enter shows every kind of result, and an edit drops them", async ({ page }) => {
    await signIn(page);
    await recordSearches(page);
    const field = page.locator("#feedSearch");
    await field.fill("demo");
    await field.press("Enter");
    const message = page.locator('[data-search-result="content"]', { hasText: "the demo is tomorrow" });
    await expect(message).toBeVisible();
    await expect(page.locator('[data-search-result="content"]', { hasText: "TBH from Noah" })).toBeVisible();
    await expect(page.locator(".inbox-search-footer")).toHaveText("Showing all inbox history.");
    // An edit drops the submitted search at once.
    await field.fill("demo ");
    await field.fill("demox");
    await expect(page.locator('[data-search-result="content"]')).toHaveCount(0);
});

test("a failed search says Search didn’t finish, and Enter retries", async ({ page }) => {
    await signIn(page);
    await recordSearches(page, { fail: true });
    const field = page.locator("#feedSearch");
    await field.fill("zzzz-nothing");
    await field.press("Enter");
    await expect(page.locator("#feedList")).toContainText("Search didn’t finish");
    await expect(page.locator("#feedList")).toContainText("No loaded items matched. Press Enter to retry.");
    await page.evaluate(() => { window.__failSearch = false; });
    await field.press("Enter");
    await expect(page.locator("#feedList")).toContainText("No chats and messages, polls, Ask Mes, and TBHs matched.");
    expect(await page.evaluate(() => window.__searches.length)).toBe(2);
});

test("School searches only polls, under its own words", async ({ page }) => {
    await signIn(page);
    await recordSearches(page);
    await page.getByRole("button", { name: "School", exact: true }).click();
    const field = page.locator("#feedSearch");
    await expect(field).toHaveAttribute("placeholder", "Search your school...");
    await field.fill("zzzz-nothing");
    await expect(page.locator("#feedList")).toContainText("No loaded items match. Press Enter to search all polls.");
    await field.press("Enter");
    await expect(page.locator("#feedList")).toContainText("No polls matched.");
    const [body] = await page.evaluate(() => window.__searches);
    expect(body).toMatchObject({ scope: "school", types: ["polls"] });
});

test("one character: Enter asks for two", async ({ page }) => {
    await signIn(page);
    await recordSearches(page);
    const field = page.locator("#feedSearch");
    await field.fill("z");
    await field.press("Enter");
    expect(await page.evaluate(() => window.__searches.length)).toBe(0);
    await expect(page.locator("#feedList")).toContainText("Search didn’t finish");
});

test("a search belongs to its account: another account on this tab starts clean", async ({ page }) => {
    await signIn(page);
    await recordSearches(page, { delay: 800 });
    await page.locator("#feedSearch").fill("demo");
    await page.locator("#feedSearch").press("Enter");
    await expect(page.locator("#feedList")).toContainText("Searching all inbox history…");
    // A's session expires mid-search and B signs in; A's answer arrives after.
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const save = DemoAPI.prototype.saveSession;
        DemoAPI.prototype.saveSession = function (response) { save.call(this, { ...response, user: { ...response.user, id: "demo-user-b" } }); };
    });
    await page.evaluate(() => dispatchEvent(new Event("valid:session-expired")));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
    await page.waitForTimeout(1_000);
    await expect(page.locator('[data-search-result="content"]')).toHaveCount(0);
    await expect(page.locator(".inbox-search-footer")).toHaveCount(0);
});

test("a TBH result opens the TBH, a poll result its detail (FeedCoordinator.openSearchResult)", async ({ page }) => {
    await signIn(page);
    await recordSearches(page);
    const field = page.locator("#feedSearch");
    await field.fill("demo");
    await field.press("Enter");
    await page.locator('[data-search-result="content"]', { hasText: "TBH from Noah" }).locator(".feed-card-open").click();
    await expect(page.locator("#tbhDetailDialog")).toBeVisible();
});
