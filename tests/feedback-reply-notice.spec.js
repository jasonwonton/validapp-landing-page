import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// The team's reply to a note shows once per browser (FeedbackResponseNoticeView).
const DAY = 86_400_000;

async function open(page, { fail = 0 } = {}) {
    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async ({ demo, now, day, fail }) => {
        const { DemoAPI } = await import(demo);
        const at = (days) => new Date(now - days * day).toISOString();
        window.reads = 0;
        DemoAPI.prototype.getFeedbackHistory = async () => {
            if (++window.reads <= fail) throw Object.assign(new Error("offline"), { status: 503 });
            return { feedback: [
                { id: "note-1", feedback_text: "Make the active tab easier to spot.", created_at: at(3), notice_type: "feedback_response", report_subject_type: null,
                    responses: [{ id: "reply-1", response_text: "Thanks! The active tab is bolder now.", created_at: at(1) }] },
                { id: "note-2", feedback_text: "Something in this question was not okay.", created_at: at(4), notice_type: "question_report_moderation", report_subject_type: "question",
                    responses: [{ id: "reply-2", response_text: "We removed the question.", created_at: at(2) }] },
                { id: "note-3", feedback_text: "An old note.", created_at: at(90), notice_type: "feedback_response", report_subject_type: null,
                    responses: [{ id: "reply-3", response_text: "An old reply.", created_at: at(80) }] },
            ] };
        };
    }, { demo: modulePath("demo-api.js"), now: Date.now(), day: DAY, fail });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("body")).toHaveClass(/authenticated/);
}
const comeBack = (page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((key) => key.startsWith("valid:feedback:seen-replies:"))) || "{}"));

for (const theme of ["light", "dark"]) test(`We got back to you, then Report update, each once, ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await open(page);
    const reply = page.getByRole("dialog", { name: "We got back to you" });
    await expect(reply).toContainText("Your feedback");
    await expect(reply).toContainText("Make the active tab easier to spot.");
    await expect(reply).toContainText("Valid team");
    await expect(reply).toContainText("The active tab is bolder now.");
    await page.waitForTimeout(400);
    await page.screenshot({ path: `artifacts/leftovers/6-feedback-reply-${theme}.png` });
    await reply.getByRole("button", { name: "Got it" }).click();
    const report = page.getByRole("dialog", { name: "Report update" });
    await expect(report).toContainText("Reported question");
    await expect(report).toContainText("Valid safety team");
    await page.waitForTimeout(400);
    await page.screenshot({ path: `artifacts/leftovers/6-report-update-${theme}.png` });
    await report.getByRole("button", { name: "Got it" }).click();
    // The 80-day-old reply never shows, now or at a later check.
    await expect.poll(async () => (await saved(page)).ids).toEqual(expect.arrayContaining(["reply-1", "reply-2", "reply-3"]));
    await comeBack(page);
    expect(await page.evaluate(() => window.reads)).toBe(1);
    await page.evaluate(() => {
        const key = Object.keys(localStorage).find((name) => name.startsWith("valid:feedback:seen-replies:"));
        localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), checkedAt: 1 }));
    });
    await comeBack(page);
    await expect.poll(() => page.evaluate(() => window.reads)).toBe(2);
    await page.waitForTimeout(300);
    await expect(page.locator(".feedback-notice")).toHaveCount(0);
});

test("a failed check says nothing and asks again on the next return", async ({ page }) => {
    await open(page, { fail: 1 });
    await expect.poll(() => page.evaluate(() => window.reads)).toBe(1);
    await expect(page.locator(".feedback-notice")).toHaveCount(0);
    await comeBack(page);
    await expect(page.getByRole("dialog", { name: "We got back to you" })).toBeVisible();
});
