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

test("a TBH result opens the TBH (FeedCoordinator.openSearchResult)", async ({ page }) => {
    await signIn(page);
    await recordSearches(page);
    const field = page.locator("#feedSearch");
    await field.fill("demo");
    await field.press("Enter");
    await page.locator('[data-search-result="content"]', { hasText: "TBH from Noah" }).click();
    await expect(page.locator("#tbhDetailDialog")).toBeVisible();
});

// A search answer with one message per page: a cursor until `pages` pages.
async function pagedSearch(page, { failPage = false, pages = 2, sameCursor = false } = {}) {
    await page.evaluate(async ({ failPage, pages, sameCursor }) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.__pageRequests = [];
        window.__searches = [];
        const section = (items, cursor = null) => ({ items, next_cursor: cursor });
        const empty = () => ({ query: "demo", polls: section([]), chats: section([]), messages: section([]), asks: section([]), tbhs: section([]) });
        const message = (n) => ({ id: `0000000${n}-8a0e-4b8e-9d3b-2f6a1c0d9e11`, result_type: "message", title: `Page ${n} result`, subtitle: null, snippet: "demo", occurred_at: new Date(Date.now() - n * 86_400_000).toISOString(), chat_id: "chat-maya", room_sequence: n, source_context: "chat" });
        DemoAPI.prototype.searchContent = async function (_userId, body) {
            window.__searches.push(body);
            const response = empty();
            if (!body.cursor) {
                response.messages = section([message(1)], "c1");
                return response;
            }
            window.__pageRequests.push(body.cursor);
            if (window.__holdPage) await new Promise((resolve) => { window.__releasePage = resolve; });
            if (failPage) throw new TypeError("Failed to fetch");
            if (sameCursor) { response.messages = section([], body.cursor); return response; }
            const n = Number(body.cursor.slice(1)) + 1;
            response.messages = section([message(n)], n < pages ? `c${n}` : null);
            return response;
        };
    }, { failPage, pages, sameCursor });
}

test("a search's next page loads by itself on a short Feed (its own pager)", async ({ page }) => {
    await signIn(page);
    await pagedSearch(page, { pages: 3 });
    await page.getByRole("button", { name: "School", exact: true }).click();
    await page.getByRole("button", { name: "Inbox", exact: true }).click();
    const field = page.locator("#feedSearch");
    await field.fill("demo");
    await field.press("Enter");
    await expect(page.locator("#feedList")).toContainText("Page 1 result");
    await expect(page.locator("#feedList")).toContainText("Page 3 result");
    expect(await page.evaluate(() => window.__pageRequests)).toEqual(["c1", "c2"]);
});

test("a failed page is asked for once, until the next Enter", async ({ page }) => {
    await signIn(page);
    await pagedSearch(page, { failPage: true });
    const field = page.locator("#feedSearch");
    await field.fill("demo");
    await field.press("Enter");
    await expect(page.locator(".inbox-search-footer")).toHaveText("Couldn't load more messages. Try again. Press Enter to retry.");
    await page.mouse.wheel(0, 2000);
    await page.waitForTimeout(500);
    await page.mouse.wheel(0, -2000);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.__pageRequests)).toEqual(["c1"]);
    await field.press("Enter");
    await expect.poll(() => page.evaluate(() => window.__pageRequests.length)).toBe(2);
});

test("an Ask Me result not in the loaded inbox is read by id and opens; a gone one says so", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const at = new Date(Date.now() - 90 * 86_400_000).toISOString();
        DemoAPI.prototype.searchContent = async () => ({ query: "proud", polls: { items: [], next_cursor: null }, chats: { items: [], next_cursor: null }, messages: { items: [], next_cursor: null }, tbhs: { items: [], next_cursor: null },
            asks: { items: [
                { id: "ask-old-1", result_type: "ask_received", title: "Old question", subtitle: null, snippet: "proud of", occurred_at: at, chat_id: null, room_sequence: null, source_context: "ask" },
                { id: "ask-gone-1", result_type: "ask_received", title: "Gone question", subtitle: null, snippet: "proud of", occurred_at: at, chat_id: null, room_sequence: null, source_context: "ask" },
            ], next_cursor: null } });
        DemoAPI.prototype.openAnonymousQuestion = async (_userId, questionId) => {
            if (questionId !== "ask-old-1") throw Object.assign(new Error("Not found"), { name: "APIError", status: 404 });
            return { id: "ask-old-1", body: "What are you proud of from last year?", sender_type: "guest", provenance_label: "From someone anonymous", status: "received", created_at: at, opened_at: new Date().toISOString(), answered_at: null, answer_text: null, aura_points_earned: 0 };
        };
    });
    const field = page.locator("#feedSearch");
    await field.fill("proud");
    await field.press("Enter");
    await page.locator('[data-search-result="content"]', { hasText: "Gone question" }).click();
    const alert = page.locator(".ui-sheet-alert");
    await expect(alert).toContainText("This search result is no longer available.");
    await alert.getByRole("button", { name: "OK" }).click();
    await page.locator('[data-search-result="content"]', { hasText: "Old question" }).click();
    await expect(page.locator("#anonymousQuestionDialog")).toBeVisible();
    await expect(page.locator("#anonymousQuestionDialog")).toContainText("What are you proud of from last year?");
});

test("a page that answers after the account changed never joins the next account's results", async ({ page }) => {
    await signIn(page);
    await pagedSearch(page, { pages: 3 });
    await page.evaluate(() => { window.__holdPage = true; });
    const field = page.locator("#feedSearch");
    await field.fill("demo");
    await field.press("Enter");
    await expect.poll(() => page.evaluate(() => typeof window.__releasePage)).toBe("function");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const save = DemoAPI.prototype.saveSession;
        DemoAPI.prototype.saveSession = function (response) { save.call(this, { ...response, user: { ...response.user, id: "demo-user-b" } }); };
    });
    await page.evaluate(() => dispatchEvent(new Event("valid:session-expired")));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
    await page.evaluate(() => { window.__holdPage = false; window.__releasePage(); });
    await page.waitForTimeout(500);
    await expect(page.locator("#feedList")).not.toContainText("Page 2 result");
});

test("a page that returns the cursor it was asked with is not asked for again until Enter", async ({ page }) => {
    await signIn(page);
    await pagedSearch(page, { sameCursor: true });
    const field = page.locator("#feedSearch");
    await field.fill("demo");
    await field.press("Enter");
    await expect.poll(() => page.evaluate(() => window.__pageRequests.length)).toBe(1);
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => window.__pageRequests)).toEqual(["c1"]);
    await expect(page.locator(".inbox-search-more")).toHaveCount(0);
});
