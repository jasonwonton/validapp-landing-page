import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const pager = ".fy-layer [data-fy-pager]";
const firstRetry = page => page.locator(".fy-layer [data-fy-state] button");
const reads = page => page.evaluate(() => window.feedReads);

async function open(page, scenario) {
    // The demo's first request fails once. Install the page sequence before
    // the deliberate retry so even the first successful page is controlled.
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=fail");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(firstRetry(page)).toBeVisible();
    await page.evaluate(async ({ path, scenario }) => {
        const { api } = (await import(path)).forYouScreens();
        const { posts } = await api.page();
        window.feedReads = [];
        api.page = async ({ cursor = null }) => {
            const n = window.feedReads.push(cursor);
            if (typeof scenario === "number") {
                if (n === 1) return { posts: [], next_cursor: "1" };
                if (n === 2) throw { status: scenario };
                return { posts, next_cursor: null };
            }
            if (scenario === "repeat") {
                return { posts: n === 1 ? [] : posts, next_cursor: "same" };
            }
            if (scenario === "expired") {
                if (n === 2) throw { status: 400 };
                return { posts, next_cursor: n === 1 ? "old" : null };
            }
            if (scenario === "tail" && n === 1) return { posts, next_cursor: "1" };
            if (n === (scenario === "tail" ? 5 : 4)) {
                return { posts: scenario === "tail" ? [{ ...posts[0], id: "new" }] : posts, next_cursor: null };
            }
            const filtered = scenario === "tail" ? posts : [{ ...posts[0], media: [] }];
            return { posts: n % 2 ? [] : filtered, next_cursor: String(n) };
        };
    }, { path: modulePath("for-you/profile-gate.js"), scenario });
    await firstRetry(page).click();
}

async function end(page) {
    await expect(page.locator(pager + " [data-fy-page]").first()).toBeVisible();
    await page.locator(pager).evaluate(root => root.scrollTo({ top: root.scrollHeight, behavior: "instant" }));
}

for (const theme of ["dark", "light"]) test("a filtered opener resumes at the fourth cursor in " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    await open(page, "first");
    await expect.poll(() => reads(page), { timeout: 2500 }).toEqual([null, "1", "2"]);
    await expect(firstRetry(page)).toBeVisible();
    await page.screenshot({ path: info.outputPath("empty-" + theme + ".png"), scale: "css", animations: "disabled" });
    await firstRetry(page).click();
    await expect(page.locator(pager + " [data-fy-page]").first()).toBeVisible();
    expect(await reads(page)).toEqual([null, "1", "2", "3"]);
});

test("a duplicate tail pauses after three empty pages until Try again", async ({ page }) => {
    await open(page, "tail");
    await end(page);
    await expect.poll(async () => (await reads(page)).length).toBeGreaterThanOrEqual(4);
    for (let n = 0; n < 3; n++) await page.locator(pager).evaluate(root => root.dispatchEvent(new Event("scrollend")));
    await page.waitForTimeout(450);
    expect(await reads(page)).toEqual([null, "1", "2", "3"]);
    await page.locator(pager + " [data-fy-action=more-posts]").click();
    await expect(page.locator('[data-fy-page="new"]')).toBeVisible();
    expect(await reads(page)).toEqual([null, "1", "2", "3", "4"]);
});

test("Try again after an expired cursor starts a fresh feed", async ({ page }) => {
    await open(page, "expired");
    await end(page);
    await expect(page.locator(pager + " [data-fy-end]")).toContainText("Couldn't load more");
    await page.locator(pager + " [data-fy-end] button").click();
    await expect.poll(() => reads(page), { timeout: 2500 }).toEqual([null, "old", null]);
    await expect(page.locator(pager + " [data-fy-page]").first()).toBeInViewport();
});

for (const status of [400, 503]) test("retry after a filtered opener and HTTP " + status, async ({ page }) => {
    await open(page, status);
    await expect.poll(() => reads(page)).toEqual([null, "1"]);
    await firstRetry(page).click();
    await expect(page.locator(pager + " [data-fy-page]").first()).toBeVisible();
    expect(await reads(page)).toEqual([null, "1", status === 400 ? null : "1"]);
});

test("a repeated cursor ends the feed even if the page added posts", async ({ page }) => {
    await open(page, "repeat");
    await end(page);
    await expect(page.locator(pager + " [data-fy-end] button")).toHaveText("Refresh", { timeout: 2000 });
    expect(await reads(page)).toEqual([null, "same"]);
});
