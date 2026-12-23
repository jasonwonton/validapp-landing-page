import { test, expect } from "@playwright/test";

for (const width of [320, 390]) {
    for (const theme of ["light", "dark"]) {
        test(`Chats search and navigation at ${width}px in ${theme}`, async ({ page }) => {
            await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
            await page.emulateMedia({ colorScheme: theme });
            const capture = screen => page.screenshot({ path: test.info().outputPath(`chat-${screen}-${width}-${theme}.png`) });
            await page.goto("/app/?demo=1&signin=1&recap=off");
            await page.getByRole("button", { name: /^sign in$/i }).first().click();
            await page.getByRole("button", { name: "Chats", exact: true }).click();
            await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
            const requests = page.locator("[data-open-requests]");
            await expect(requests).toBeVisible();
            await expect(page.locator(".chat-say-hi-dismiss")).toBeVisible();
            await expect(page.locator(".quick-add")).toBeVisible();
            await page.evaluate(() => document.fonts.ready);
            await capture("list");
            const status = requests.locator("small");
            expect.soft(await status.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
            const first = await page.locator(".chat-list .chat-row").first().boundingBox();
            const nav = await page.locator("#bottomNav").boundingBox();
            expect.soft(first.y + first.height).toBeLessThanOrEqual(nav.y);
            const dismiss = await page.locator(".chat-say-hi-dismiss").boundingBox();
            expect.soft(Math.min(dismiss.width, dismiss.height)).toBeGreaterThanOrEqual(44);
            await page.getByRole("button", { name: "Search chats", exact: true }).click();
            const search = page.getByRole("searchbox", { name: "Search chats & messages" });
            await search.fill("noah");
            await expect(page.locator(".chat-search-results .chat-row")).toHaveCount(3);
            await capture("search");
            const all = await page.locator("[data-search-all]").boundingBox();
            expect.soft(all.y + all.height).toBeLessThanOrEqual(nav.y);
            await expect(requests).toBeHidden();
            await expect(page.locator(".quick-add")).toBeHidden();
            const clear = page.getByRole("button", { name: "Clear search" });
            const box = await clear.boundingBox();
            expect(box.width).toBeGreaterThanOrEqual(44);
            expect(box.height).toBeGreaterThanOrEqual(44);
            await search.fill("x".repeat(100));
            await search.press("Enter");
            await expect(page.locator(".chat-search-results")).toContainText("No results found");
            expect(await page.locator(".chat-search-results").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
            await clear.click();
            await expect(search).toBeFocused();
            await expect(search).toHaveValue("");
            await expect(requests).toBeHidden();
            await page.locator("[data-cancel-chat-search]").click();
            await expect(requests).toBeVisible();
            await expect(page.locator(".quick-add")).toBeVisible();
            await expect(page.locator(".chat-say-hi-dismiss")).toBeVisible();
            await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
        });
    }
}
