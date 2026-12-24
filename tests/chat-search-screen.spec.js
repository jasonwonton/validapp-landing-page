import { expect, test } from "@playwright/test";

const list = page => page.locator(".chat-list-screen");
async function open(page, { theme = "light", width = 412, height = 915, friends = "" } = {}) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=chats&social=1&friends=${friends}`);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(list(page).locator(".chat-list .chat-row").first()).toBeVisible();
}
const search = page => page.getByRole("button", { name: "Search chats", exact: true });

for (const [theme, width] of [["light", 412], ["dark", 412], ["light", 320]]) {
    test(`tapping search shows only search · ${theme} ${width}`, async ({ page }) => {
        await open(page, { theme, width });
        await search(page).click();
        await expect(list(page).locator(".chat-search-state")).toHaveText("Keep typingType at least two characters to search message history.");
        const shown = await list(page).evaluate(el => [...el.children].filter(child => child.getClientRects().length && child.textContent.trim()).map(child => child.className));
        expect(shown.map(name => name.split(" ")[0])).toEqual(["chat-search-form", "chat-search-results"]);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: `artifacts/social/chats-search-${theme}-${width}.png`, scale: "css" });
        await list(page).locator(".chat-search-form input").fill("Maya");
        await expect(list(page).locator(".chat-search-results .chat-row").first()).toBeVisible();
        await page.getByRole("button", { name: "Clear search" }).click();
        await expect(list(page).locator(".chat-search-state")).toContainText("Keep typing");
    });
}

for (const way of ["Cancel", "Back"]) test(`${way} leaves search and returns the list to its place`, async ({ page }) => {
    await open(page, { height: 420 });
    await page.evaluate(() => window.scrollTo(0, 160));
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(100);
    await search(page).evaluate(button => button.click());
    await expect(list(page).locator(".chat-search-state")).toBeVisible();
    if (way === "Cancel") await list(page).getByRole("button", { name: "Cancel" }).click();
    else await page.goBack();
    await expect(list(page).locator(".chat-search-form")).toBeHidden();
    await expect(list(page).locator(".chat-list .chat-row").first()).toBeAttached();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(before, -1);
    expect(new URL(page.url()).searchParams.get("tab")).toBe("chats");
});

test("the Requests title is centered", async ({ page }) => {
    // With Friends on, requests wait on its page (chat-requests.spec.js).
    await open(page, { friends: "off" });
    await list(page).locator(".chat-requests-slot button").first().click();
    const title = page.locator(".chat-requests-screen .chat-room-header strong");
    await expect(title).toHaveText("Requests");
    expect(await title.evaluate(el => {
        const range = document.createRange(); range.selectNodeContents(el);
        const box = range.getBoundingClientRect();
        return Math.abs(box.left + box.width / 2 - innerWidth / 2);
    })).toBeLessThan(2);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: "artifacts/social/requests-title.png", scale: "css" });
});
