import { expect, test } from "@playwright/test";

// The weekly "You missed…" sheet (app/activity/reprompt.js; iOS
// NotificationRepromptRule and NotificationRepromptSheet).

async function openFeed(page, query) {
    await page.goto(`/app/?demo=1&signin=1&reprompt=1&${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: /^Feed/ }).first().click();
    // Coming back to the app is what asks; sign-in's own sheets may still be finishing.
    await expect(async () => {
        await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
        await expect(sheet(page)).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 20_000 });
}
const sheet = (page) => page.locator(".notification-reprompt");

test("never asked: says what was missed, Continue asks the browser, and it stays away for a week", async ({ page }) => {
    await openFeed(page, "push=default&missedvotes=5");
    await expect(sheet(page)).toContainText("You missed 5 votes this week.");
    await expect(sheet(page)).toContainText("Get notified next time");
    await expect(sheet(page).getByRole("button", { name: "Not now" })).toHaveCount(0);
    await sheet(page).getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Notifications on", { exact: true })).toBeVisible();
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForTimeout(2600);
    await expect(sheet(page)).toHaveCount(0);
});

test("blocked: How to turn on opens the browser steps", async ({ page }) => {
    await openFeed(page, "push=denied&missedvotes=5");
    await expect(sheet(page)).toContainText("Notifications are off");
    await sheet(page).getByRole("button", { name: "How to turn on" }).click();
    await expect(page.getByRole("dialog", { name: "Turn on notifications" })).toBeVisible();
});

test("the rule: 3 missed, 7 days apart, a day after another ask, and only when something is off", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    expect(await page.evaluate(async () => {
        const { repromptDue, repromptHeadline, repromptAction } = await import("/app/activity/reprompt.js");
        const now = Date.now(), day = 86_400_000;
        const due = (over = {}) => repromptDue({ summary: { enabled: true, inbox: { votes: 0 }, activity_unread_events: 3 }, permission: "default", categories: {}, now, ...over });
        return [
            due(), due({ summary: { enabled: true, activity_unread_events: 2 } }), due({ summary: { enabled: false, activity_unread_events: 9 } }),
            due({ shownAt: now - 6 * day }), due({ shownAt: now - 8 * day }), due({ askedAt: now - day / 2 }),
            due({ permission: "granted", categories: { votes: true } }), repromptAction("granted", { votes: true, chats: false }), repromptAction("unsupported"),
            repromptHeadline({ activity_unread_events: 4 }).text,
        ];
    })).toEqual([true, false, false, false, true, false, false, "switches", null, "You missed 4 updates this week."]);
});

for (const [name, query, width, colorScheme] of [
    ["ask", "push=default&missedvotes=5", 412, "light"], ["ask", "push=default&missedvotes=5", 412, "dark"],
    ["blocked", "push=denied&missedvotes=5", 320, "light"], ["switches", "push=granted&missedvotes=5&notifoff=activity", 412, "light"],
]) test(`re-prompt pictures ${name} ${width} ${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 915 });
    await page.emulateMedia({ colorScheme });
    await openFeed(page, query);
    await expect(sheet(page)).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `artifacts/missed-${name}-${width}-${colorScheme}.png`, scale: "css" });
    if (name !== "switches") return;
    await sheet(page).getByRole("button", { name: "Choose notifications" }).click();
    await expect(page.locator("#notificationSettingsDialog")).toBeVisible();
});
