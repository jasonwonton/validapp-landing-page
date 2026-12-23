import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function openGame(page, { theme = "light", width = 412, board = null } = {}) {
    await page.setViewportSize({ width, height: 915 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto("/app/?demo=1&signin=1&recap=off");
    if (board) await page.evaluate(async ({ path, board }) => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.getWeeklyGameLeaderboard = async () => {
            if (board === "fail" && !window.boardWorks) throw new Error("Offline");
            return board === "fail" ? { unlocked: true, personal_best: 0, entries: [], me: null } : board;
        };
    }, { path: modulePath("demo-api.js"), board });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.locator("#weeklyGameRoot [data-weekly-game-open]").click();
    return page.getByRole("dialog", { name: "Game of the Week" });
}

for (const [theme, width] of [["light", 412], ["dark", 412], ["light", 320]]) {
    test(`the leaderboard shows the podium, reset time and own row · ${theme} ${width}`, async ({ page }) => {
        const home = await openGame(page, { theme, width });
        await expect(home.getByRole("heading", { name: "Leaderboard" })).toBeVisible();
        await expect(home).toContainText("Your school and contacts, this week");
        await expect(home).toContainText("Resets in 3d 4h");
        await expect(home.locator(".weekly-game-home-stats small")).toHaveText(["Your best", "This week"]);
        await expect(home.locator(".game-board-place b")).toHaveText(["Noah W.", "Maya C.", "Ava P."]);
        await expect(home.locator(".game-board-place img")).toHaveCount(3);
        await expect(home.locator(".game-board-row.me")).toContainText("Jules RiveraYou31");
        expect(await home.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: `artifacts/social/leaderboard-${theme}-${width}.png`, scale: "css" });
    });
}

test("someone who hasn't played sees an open podium place and their open spot", async ({ page }) => {
    const home = await openGame(page, { board: { unlocked: true, personal_best: 0, me: null, resets_at: "soon",
        entries: [{ user_id: "a", rank: 1, name: "Maya Chen", score: 9 }, { user_id: "b", rank: 2, name: "Noah", score: 4 }] } });
    await expect(home.getByRole("img", { name: "Third place: open" })).toBeVisible();
    await expect(home.locator(".game-board-spot")).toHaveText("Your spotPlay to get on the board");
    await expect(home.locator(".game-board-reset")).toHaveCount(0);
    await page.screenshot({ path: "artifacts/social/leaderboard-not-played.png", scale: "css" });
});

test("a leaderboard that fails to load can be retried", async ({ page }) => {
    const home = await openGame(page, { board: "fail" });
    const retry = home.getByRole("button", { name: "Retry leaderboard" });
    await expect(retry).toBeVisible();
    await page.evaluate(() => { window.boardWorks = true; });
    await retry.click();
    await expect(home).toContainText("No scores yet this week");
    await expect(retry).toBeHidden();
    await page.screenshot({ path: "artifacts/social/leaderboard-empty.png", scale: "css" });
});
