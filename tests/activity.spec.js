import { test, expect } from "@playwright/test";

// The bell (iOS ChatsTopBar / NotificationsScreen, six7 docs/activity-inbox.md)
// on the localhost demo: app/activity/demo.js documents the ?activity= states.

async function openChats(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator("[data-chat-header-actions] [data-open-notifications]")).toBeVisible();
}

const bell = (page) => page.locator("[data-open-notifications]");
const screen = (page) => page.getByRole("dialog", { name: "Notifications" });
const demo = (page) => page.evaluate(() => window.__validActivityDemo);
const row = (page, text) => screen(page).locator("[data-activity-row]").filter({ hasText: text });

async function openBell(page) {
    await bell(page).click();
    await expect(screen(page)).toBeVisible();
    await expect(screen(page).locator("[data-activity-row]").first()).toBeVisible();
}

test("the bell counts unread Activity and new friends, and clears as the list opens", async ({ page }) => {
    await openChats(page);
    // 5 unread Activity rows + 2 friendships from the last week (never visited here).
    await expect(bell(page)).toHaveAttribute("aria-label", "Notifications, 7 unread");
    await expect(page.locator("[data-activity-bell-badge]")).toHaveText("7");
    await openBell(page);
    await expect(bell(page)).toHaveAttribute("aria-label", "Notifications");
    await expect(page.locator("[data-activity-bell-badge]")).toBeHidden();
    // Rows keep their dots for this visit.
    await expect(screen(page).locator(".activity-row.is-unread")).toHaveCount(7);
    await expect(row(page, "Maya reacted 🔥 to a vote you're in.")).toHaveAttribute("aria-label", /, Unread$/);
});

test("one read request a visit: through the newest unread row, its ids, nothing for the Feed Inbox", async ({ page }) => {
    await openChats(page);
    await openBell(page);
    await expect.poll(async () => (await demo(page)).reads.length).toBe(1);
    const [body] = (await demo(page)).reads;
    expect(Object.keys(body).sort()).toEqual(["ids", "through"]);
    expect(body.ids).toEqual([500, 501, 502, 503, 504]);
    const age = Date.now() - new Date(body.through).getTime();
    expect(age).toBeGreaterThan(60_000);
    expect(age).toBeLessThan(5 * 60_000);
    // Back, then the bell again: nothing is unread, so nothing is sent.
    await screen(page).getByRole("button", { name: "Back" }).click();
    await expect(screen(page)).toBeHidden();
    await openBell(page);
    await expect(screen(page).locator(".activity-row.is-unread")).toHaveCount(0);
    await page.waitForTimeout(500);
    expect((await demo(page)).reads.length).toBe(1);
});

test("Today, This week and Earlier, with iOS's sentences", async ({ page }) => {
    // The demo's last Today row is eight hours old. Use noon in the browser's time zone.
    await page.clock.setFixedTime(await page.evaluate(() => Date.parse("2026-12-23T12:00:00")));
    await openChats(page);
    await openBell(page);
    await expect(screen(page).locator(".activity-section-title")).toHaveText(["Today", "This week", "Earlier"]);
    const today = screen(page).locator(".activity-section").first();
    await expect(today).toContainText("Noah, Maya and 2 others commented on a poll you're in.");
    await expect(today).toContainText("3 people hearted your vote ❤️");
    await expect(today).toContainText("A secret admirer targeted you 💘");
    await expect(today).toContainText("You and Mateo are now friends");
    await expect(today).toContainText("@mateo");
    await expect(today).toContainText("Noah poked you 👉");
    await expect(today).toContainText("Something new happened ✨");
    await expect(screen(page)).toContainText("Eli reacted to a vote you got.");
    await expect(screen(page)).toContainText("Noah screen recorded your Story.");
    await expect(screen(page)).toContainText("Ava voted for you. Your boost worked.");
    await expect(screen(page)).toContainText("Noah, Ava and 1 other reacted to your comment.");
    await expect(screen(page)).toContainText("Maya, Noah and 3 others reacted to a vote you're in.");
    // A friendship older than a week is not on the list.
    await expect(screen(page)).not.toContainText("You and Maya are now friends");
    await expect(row(page, "Maya reacted 🔥").locator(".activity-time")).toHaveText(" · 2m");
});

test("Today starts at local midnight, with earlier minutes in This week", async ({ page }) => {
    // The reaction is exactly two minutes old and the comment is twenty minutes old.
    await page.clock.setFixedTime(await page.evaluate(() => Date.parse("2026-12-23T00:02:00")));
    await openChats(page);
    await openBell(page);
    const sections = screen(page).locator(".activity-section");
    const today = sections.filter({ hasText: "Today" });
    await expect(today.locator("[data-activity-row]")).toHaveCount(1);
    await expect(today).toContainText("Maya reacted 🔥 to a vote you're in.");
    await expect(sections.filter({ hasText: "This week" })).toContainText("Noah, Maya and 2 others commented on a poll you're in.");
});

test("tapping a poll row opens that poll", async ({ page }) => {
    await openChats(page);
    await openBell(page);
    await row(page, "Maya reacted 🔥 to a vote you're in.").click();
    await expect(page.locator("#feedDetailDialog")).toBeVisible();
    await expect(screen(page)).toBeHidden();
});

test("tapping a TBH row opens that TBH", async ({ page }) => {
    await openChats(page);
    await openBell(page);
    await row(page, "Noah reacted ❤️ to a TBH you're in.").click();
    await expect(page.locator("#tbhDetailDialog")).toBeVisible();
});

test("tapping a Story tag opens the Story", async ({ page }) => {
    await openChats(page, "&stories=1");
    await openBell(page);
    await row(page, "Maya tagged you in their Story.").click();
    await expect(page.locator("dialog.story-viewer")).toBeVisible();
});

test("a boost row opens the Feed Inbox on Polls", async ({ page }) => {
    await openChats(page);
    await openBell(page);
    await row(page, "Ava voted for you. Your boost worked.").click();
    await expect(screen(page)).toBeHidden();
    await expect(page.locator('.nav-item[data-panel="feed"]')).toHaveAttribute("aria-current", "page");
    await expect(page.locator('[data-inbox-filter="polls"]')).toHaveClass(/active/);
});

test("rows for screens the web doesn't have stay on the list", async ({ page }) => {
    await openChats(page);
    await openBell(page);
    // Poke rows open the Pokes list now (tests/pokes.spec.js).
    for (const text of ["Something new happened ✨", "Maya liked your video.", "Disco ball is ready ✨"]) {
        await row(page, text).click();
        await expect(screen(page)).toBeVisible();
    }
});

test("a new friend opens your chat with them", async ({ page }) => {
    await openChats(page);
    await openBell(page);
    await row(page, "You and Mateo are now friends").click();
    await expect(screen(page)).toBeHidden();
    await expect(page.locator(".chat-room-screen")).toBeVisible();
    await expect(page.locator(".chat-room-title strong")).toHaveText("Mateo Lee");
});

test("scrolling to the end pages on, past an empty page", async ({ page }) => {
    await openChats(page);
    await openBell(page);
    await row(page, "Maya, Noah and 3 others reacted").scrollIntoViewIfNeeded();
    await expect(row(page, "Your video hit 1,000 views 👀")).toBeVisible();
    const { requests } = await demo(page);
    expect(requests).toContain("GET /users/demo-user/activity?limit=30&cursor=page-2");
    expect(requests).toContain("GET /users/demo-user/activity?limit=30&cursor=page-3");
    await expect(row(page, "afterclass started following you.")).toContainText("on @jules.makes");
});

test("nothing yet: the empty state and no count", async ({ page }) => {
    await openChats(page, "&activity=empty");
    await page.waitForTimeout(500);
    await expect(bell(page)).toHaveAttribute("aria-label", "Notifications");
    await expect(page.locator("[data-activity-bell-badge]")).toBeHidden();
    await bell(page).click();
    await expect(screen(page).getByText("No notifications yet")).toBeVisible();
    await expect(screen(page).getByText("Likes, comments and follows show up here.")).toBeVisible();
    expect((await demo(page)).reads).toEqual([]);
});

test("Activity off: only new friendships, and only they count", async ({ page }) => {
    await openChats(page, "&activity=off");
    await expect(bell(page)).toHaveAttribute("aria-label", "Notifications, 2 unread", { timeout: 8_000 });
    await bell(page).click();
    await expect(screen(page).locator("[data-activity-row]")).toHaveCount(2);
    await expect(screen(page).locator("[data-activity-row]").first()).toContainText("You and Mateo are now friends");
    expect((await demo(page)).requests.filter((path) => path.includes("/activity"))).toEqual([]);
});

test("a failing first page shows no error, only what loaded", async ({ page }) => {
    await openChats(page, "&activity=fail");
    await bell(page).click();
    await expect(screen(page).locator("[data-activity-row]")).toHaveCount(2);
    await expect(screen(page)).not.toContainText(/error|try again|couldn/i);
    expect((await demo(page)).reads).toEqual([]);
});

test("the count stops at 99", async ({ page }) => {
    await openChats(page, "&activity=many");
    await expect(page.locator("[data-activity-bell-badge]")).toHaveText("99");
    await expect(bell(page)).toHaveAttribute("aria-label", "Notifications, 99 unread");
});

test("Back from a row's screen returns to the list, and read rows don't count again", async ({ page }) => {
    await openChats(page);
    await openBell(page);
    await expect.poll(async () => (await demo(page)).reads.length).toBe(1);
    await row(page, "Maya reacted 🔥 to a vote you're in.").click();
    await expect(page.locator("#feedDetailDialog")).toBeVisible();
    await expect(screen(page)).toBeHidden();
    for (let step = 0; step < 3 && !(await screen(page).isVisible()); step += 1) {
        await page.goBack();
        await page.waitForTimeout(400);
    }
    await expect(screen(page)).toBeVisible();
    // The rows were read on the first visit: no dots now, no second read.
    await expect(screen(page).locator(".activity-row.is-unread")).toHaveCount(0);
    await expect(bell(page)).toHaveAttribute("aria-label", "Notifications");
    await expect(page.locator("[data-activity-bell-badge]")).toBeHidden();
    expect((await demo(page)).reads.length).toBe(1);
});

test("a list closed before its first page arrives marks nothing read; reopening sends one read", async ({ page }) => {
    await openChats(page, "&activityhold=1");
    await expect(bell(page)).toHaveAttribute("aria-label", "Notifications, 7 unread");
    await bell(page).click();
    await expect(screen(page)).toBeVisible();
    await expect.poll(async () => page.evaluate(() => typeof window.__validActivityDemo?.releaseFirstPage)).toBe("function");
    await screen(page).getByRole("button", { name: "Back" }).click();
    await expect(screen(page)).toBeHidden();
    await page.evaluate(() => window.__validActivityDemo.releaseFirstPage());
    await page.waitForTimeout(800);
    expect((await demo(page)).reads).toEqual([]);
    // The visit cleared the new-friend part; the 5 unread rows still count.
    await expect(bell(page)).toHaveAttribute("aria-label", "Notifications, 5 unread");
    await openBell(page);
    await expect.poll(async () => (await demo(page)).reads.length).toBe(1);
    expect((await demo(page)).reads[0].ids).toEqual([500, 501, 502, 503, 504]);
});
