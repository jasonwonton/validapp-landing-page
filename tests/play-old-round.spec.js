import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// A round left half finished is taken up again only on its own question day
// (from 8 AM) and within 6 hours, as the iPhone's PlayRoundStore does. After
// that, coming back to Play or tapping a new-poll notification deals a new round.

const tab = (page, name) => page.getByRole("button", { name, exact: true });
const progress = (page) => page.locator("#playProgress");
const choices = (page) => page.locator("#playCard .play-card:not(.play-card-leaving) [data-choice]");
const tapPush = (page) => page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "VALID_NOTIFICATION_CLICK", url: "/app/?signin=1&tab=play" } })));

async function halfARound(page, at) {
    await page.clock.setFixedTime(new Date(at));
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const read = DemoAPI.prototype.getPlayQuestions;
        window.__rounds = 0;
        DemoAPI.prototype.getPlayQuestions = function (...args) { window.__rounds += 1; return read.apply(this, args); };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("body")).toHaveClass(/authenticated/);
    await tab(page, "Play").click();
    await expect(progress(page)).toContainText("Question 1 of");
    await choices(page).first().click();
    await expect(progress(page)).toContainText("Question 2 of");
}
const rounds = (page) => page.evaluate(() => window.__rounds);

for (const [name, from, to, fresh] of [
    ["later the same day", "2026-12-24T12:00:00", "2026-12-24T17:30:00", false],
    ["more than 6 hours later", "2026-12-24T12:00:00", "2026-12-24T18:30:00", true],
    ["past 8 AM the next question day", "2026-12-24T06:30:00", "2026-12-24T08:05:00", true],
]) test(`a half-finished round, ${name}: ${fresh ? "a new round" : "goes on"}`, async ({ page }) => {
    await halfARound(page, from);
    await tab(page, "Feed").click();
    await page.clock.setFixedTime(new Date(to));
    await tab(page, "Play").click();
    await expect(progress(page)).toContainText(fresh ? "Question 1 of" : "Question 2 of");
    expect(await rounds(page)).toBe(fresh ? 2 : 1);
});

test("a new-poll notification tapped with an old round on screen deals a new round", async ({ page }) => {
    await halfARound(page, "2026-12-24T12:00:00");
    await page.clock.setFixedTime(new Date("2026-12-25T12:00:00"));
    await tapPush(page);
    await expect(progress(page)).toContainText("Question 1 of");
    expect(await rounds(page)).toBe(2);
});
