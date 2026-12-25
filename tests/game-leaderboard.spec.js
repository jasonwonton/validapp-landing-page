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

const LONG = ["Maya Chen", "Noah Williams", "Ava Patel", "Leo Park", "Zoe Diaz"].map((name, at) => ({ user_id: `p${at}`, rank: at + 1, name, score: 716 - at * 9, score_text: `0:28.${4 + at}` }));
for (const [theme, width] of [["light", 320], ["dark", 412]]) test(`a race's times stand where the numbers do, and are read out · ${theme} ${width}`, async ({ page }) => {
    const me = { user_id: "demo-user", rank: 212, name: "Jules Rivera", score: 2, score_text: "1:39.8" };
    const home = await openGame(page, { theme, width, board: { unlocked: true, personal_best: 2, score_text: "1:39.8", me, entries: LONG, near: [me] } });
    await expect(home.locator(".weekly-game-home-stats strong")).toHaveText(["1:39.8", "#212"]);
    await expect(home.locator(".game-board-place strong")).toHaveText(["0:28.5", "0:28.4", "0:28.6"]);
    await expect(home.locator(".game-board-row strong")).toHaveText(["0:28.7", "0:28.8", "1:39.8"]);
    await expect(home.getByRole("img", { name: "First place: Maya Chen, 0:28.4", exact: true })).toBeVisible();
    await expect(home).not.toContainText(/points|716/);
    expect(await home.locator("strong").evaluateAll((all) => all.filter((one) => one.scrollWidth > one.clientWidth + 1).map((one) => one.textContent))).toEqual([]);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `artifacts/social/leaderboard-times-${theme}-${width}.png`, scale: "css" });
});

test("a text that doesn't fit one short line leaves the number", async ({ page }) => {
    const odd = ["", "   ", "0:28.4 or so", "0:28\n.4", 28.4];
    const home = await openGame(page, { board: { unlocked: true, personal_best: 1200, score_text: "12345678901", me: null,
        entries: odd.map((score_text, at) => ({ user_id: `p${at}`, rank: at + 1, name: `P${at}`, score: 50 - at, score_text })) } });
    await expect(home.locator(".weekly-game-home-stats strong").first()).toHaveText("1,200");
    await expect(home.locator(".game-board-place strong")).toHaveText(["49", "50", "48"]);
    await expect(home.locator(".game-board-row strong")).toHaveText(["47", "46"]);
    await expect(home.getByRole("img", { name: "First place: P0, 50 points", exact: true })).toBeVisible();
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
