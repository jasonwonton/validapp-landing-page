import { expect, test } from "@playwright/test";

// Settings → Notifications with the server's fine controls, as on the iPhone
// (NotificationSettingsSheet.swift). The demo server below keeps one account's
// controls the way the real routes do: GET returns them, PUT /controls merges
// one change and answers with the whole response.
const FINE_SERVER = (initial = {}, options = {}) => `(async () => {
    const { DemoAPI } = await import("/app/demo-api.js");
    const categories = ["votes","chats","for_you_messages","likes","comments","followers","plans","streaks","tips","following","for_you_posts"];
    window.fine = { switches: Object.fromEntries(categories.map((key) => [key, true])), who: { likes: "everyone", comments: "everyone" }, pause_until: null, quiet: null, ...${JSON.stringify(initial)} };
    window.controlPuts = [];
    window.legacyPuts = 0;
    window.failNextControl = ${options.fail ? "true" : "false"};
    const response = () => ({ user_id: "demo-user", soft_prompt_shown_count: 0, fine_controls_enabled: true,
        categories: { votes: true, chats: true, activity: true, reminders: true, following: true, for_you_posts: true },
        controls: JSON.parse(JSON.stringify(window.fine)) });
    DemoAPI.prototype.getNotificationPreferences = async () => response();
    const legacy = DemoAPI.prototype.updateNotificationCategories;
    DemoAPI.prototype.updateNotificationCategories = async function (...args) { window.legacyPuts += 1; return legacy.apply(this, args); };
    const request = DemoAPI.prototype.request;
    DemoAPI.prototype.request = async function (path, init = {}) {
        if (path !== "/notification-preferences/controls") return request.call(this, path, init);
        const body = JSON.parse(init.body);
        window.controlPuts.push(body);
        await new Promise((resolve) => { window.releaseControl = resolve; setTimeout(resolve, ${options.slow ? 60_000 : 150}); });
        if (window.failNextControl) { window.failNextControl = false; throw new Error("offline"); }
        Object.assign(window.fine.switches, body.switches || {});
        Object.assign(window.fine.who, body.who || {});
        if ("pause_until" in body) window.fine.pause_until = body.pause_until ? Date.parse(body.pause_until) / 1000 : null;
        if ("quiet" in body) window.fine.quiet = body.quiet;
        return response();
    };
})()`;

async function openNotifications(page, server) {
    await page.goto("/app/?demo=1&signin=1&tab=profile");
    if (server) await page.evaluate(server);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.locator("#notificationButton").click();
    const sheet = page.getByRole("dialog", { name: "Notifications" });
    await expect(sheet).toBeVisible();
    return sheet;
}

const FINE_TITLES = ["Votes", "Chats", "For You messages", "Likes", "Comments and mentions", "Followers",
    "Plans and hangouts", "Streaks and Mementos", "Tips and updates", "Following", "For You posts"];

test("with controls, the sheet is the iPhone's: Pause all, Quiet hours, 11 switches in 4 cards, two pickers", async ({ page }) => {
    const sheet = await openNotifications(page, FINE_SERVER());
    await expect(sheet.getByRole("button", { name: "Pause all" })).toBeVisible();
    await expect(sheet.getByRole("switch", { name: "Quiet hours" })).toHaveAttribute("aria-checked", "false");
    const fine = sheet.locator(".settings-fine-controls");
    await expect(fine.locator("[data-fine-category]")).toHaveCount(11);
    await expect(fine.locator("[data-fine-category] strong")).toHaveText(FINE_TITLES);
    await expect(fine.locator(".notification-category-card")).toHaveCount(4);
    await expect(sheet.getByRole("radiogroup", { name: "Who can notify you" })).toHaveCount(2);
    await expect(sheet.getByRole("radiogroup", { name: "Who can notify you" }).first().getByRole("radio")).toHaveText(["Everyone", "People I follow", "Off"]);
    // The legacy four are gone, and the footer stays.
    await expect(sheet.locator("#notificationCategoryCard")).toBeHidden();
    await expect(sheet).toContainText("Calls and safety notices always come through. To mute one chat, open it and tap its name.");
    await expect(sheet).not.toContainText("iPhone notifications are on");
});

test("the switches show the account's real state, and a flip saves through /controls and is what the next GET returns", async ({ page }) => {
    const sheet = await openNotifications(page, FINE_SERVER({ switches: { votes: true, chats: false, for_you_messages: true, likes: true, comments: true, followers: true, plans: true, streaks: true, tips: true, following: true, for_you_posts: true } }));
    const chats = sheet.getByRole("switch", { name: "Chats" });
    await expect(chats).toHaveAttribute("aria-checked", "false");
    await sheet.getByRole("switch", { name: "Votes" }).click();
    // Nothing moves until the server answers, and the sheet waits.
    await expect(sheet.getByRole("switch", { name: "Likes" })).toBeDisabled();
    await expect(sheet.getByRole("switch", { name: "Votes" })).toHaveAttribute("aria-checked", "false");
    await expect(sheet.getByRole("switch", { name: "Likes" })).toBeEnabled();
    expect(await page.evaluate(() => window.controlPuts)).toEqual([{ switches: { votes: false } }]);
    expect(await page.evaluate(() => window.legacyPuts)).toBe(0);
    const next = await page.evaluate(async () => (await (await import("/app/demo-api.js")).DemoAPI.prototype.getNotificationPreferences()).controls.switches.votes);
    expect(next).toBe(false);
    // The Settings row's summary counts the eleven.
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(page.locator("#notificationStatusText")).toHaveText("For You messages, Likes, Comments and mentions, Followers, Plans and hangouts, Streaks and Mementos, Tips and updates, Following, For You posts");
});

test("Who can notify you saves the audience, and Off follows the switch", async ({ page }) => {
    const sheet = await openNotifications(page, FINE_SERVER({ who: { likes: "everyone", comments: "following" } }));
    const likes = sheet.getByRole("radiogroup", { name: "Who can notify you" }).first();
    const comments = sheet.getByRole("radiogroup", { name: "Who can notify you" }).nth(1);
    await expect(comments.getByRole("radio", { name: "People I follow" })).toHaveAttribute("aria-checked", "true");
    await likes.getByRole("radio", { name: "People I follow" }).click();
    await expect(likes.getByRole("radio", { name: "People I follow" })).toHaveAttribute("aria-checked", "true");
    await sheet.getByRole("switch", { name: "Comments and mentions" }).click();
    await expect(comments.getByRole("radio", { name: "Off" })).toHaveAttribute("aria-checked", "true");
    expect(await page.evaluate(() => window.controlPuts)).toEqual([{ who: { likes: "following" } }, { switches: { comments: false } }]);
});

test("Pause all offers the iPhone's four choices and shows Paused until", async ({ page }) => {
    const sheet = await openNotifications(page, FINE_SERVER());
    await sheet.getByRole("button", { name: "Pause all" }).click();
    const picker = page.getByRole("dialog", { name: "Pause all" });
    await expect(picker.locator("[data-sheet-action]")).toHaveText(["1 hour", "8 hours", "Until 7 AM tomorrow", "Resume notifications"]);
    await picker.getByRole("button", { name: "Until 7 AM tomorrow" }).click();
    await expect(sheet.locator(".settings-pause-until")).toContainText("Paused until ");
    const sent = await page.evaluate(() => window.controlPuts[0].pause_until);
    const expected = await page.evaluate(() => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 7).toISOString(); });
    expect(sent).toBe(expected);
    const shown = await page.evaluate(() => { const d = new Date(window.fine.pause_until * 1000); return `Paused until ${d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} at ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`; });
    await expect(sheet.locator(".settings-pause-until")).toHaveText(shown);
    await sheet.getByRole("button", { name: "Pause all" }).click();
    await page.getByRole("dialog", { name: "Pause all" }).getByRole("button", { name: "Resume notifications" }).click();
    await expect(sheet.locator(".settings-pause-until")).toHaveCount(0);
    expect(await page.evaluate(() => window.controlPuts[1])).toEqual({ pause_until: null });
});

test("1 hour pauses for an hour; a pause that has ended shows no line", async ({ page }) => {
    const sheet = await openNotifications(page, FINE_SERVER({ pause_until: Date.now() / 1000 - 60 }));
    await expect(sheet.locator(".settings-pause-until")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Pause all" }).click();
    const before = Date.now();
    await page.getByRole("dialog", { name: "Pause all" }).getByRole("button", { name: "1 hour" }).click();
    await expect(sheet.locator(".settings-pause-until")).toBeVisible();
    const sent = Date.parse(await page.evaluate(() => window.controlPuts[0].pause_until));
    expect(sent - before).toBeGreaterThan(3_590_000);
    expect(sent - before).toBeLessThan(3_700_000);
});

test("Quiet hours: on opens the editor at 10 PM to 7 AM, Save sends minutes and the zone, off clears it", async ({ page }) => {
    const sheet = await openNotifications(page, FINE_SERVER());
    await sheet.getByRole("switch", { name: "Quiet hours" }).click();
    const editor = page.getByRole("dialog", { name: "Quiet hours" });
    await expect(editor.getByLabel("Start")).toHaveValue("22:00");
    await expect(editor.getByLabel("End")).toHaveValue("07:00");
    // While the editor is open the switch reads on (the iPhone's binding).
    await expect(sheet.getByRole("switch", { name: "Quiet hours" })).toHaveAttribute("aria-checked", "true");
    await editor.getByLabel("End").fill("22:00");
    await expect(editor.getByRole("button", { name: "Save" })).toBeDisabled();
    await editor.getByLabel("End").fill("06:30");
    await editor.getByRole("button", { name: "Save" }).click();
    const zone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    await expect.poll(() => page.evaluate(() => window.controlPuts.length)).toBe(1);
    expect(await page.evaluate(() => window.controlPuts[0])).toEqual({ quiet: { start: 1320, end: 390, zone } });
    const range = sheet.getByRole("button", { name: "Edit quiet hours" });
    await expect(range).toHaveText(/^10:00\s?PM – 6:30\s?AM$/);
    await sheet.getByRole("switch", { name: "Quiet hours" }).click();
    await expect(range).toHaveCount(0);
    expect(await page.evaluate(() => window.controlPuts[1])).toEqual({ quiet: null });
});

test("closing the Quiet hours editor without Save saves nothing and the switch goes back off", async ({ page }) => {
    const sheet = await openNotifications(page, FINE_SERVER());
    await sheet.getByRole("switch", { name: "Quiet hours" }).click();
    await page.getByRole("dialog", { name: "Quiet hours" }).press("Escape");
    await expect(sheet.getByRole("switch", { name: "Quiet hours" })).toHaveAttribute("aria-checked", "false");
    expect(await page.evaluate(() => window.controlPuts)).toEqual([]);
});

test("a failed save says the iPhone's line, keeps the server's state and reads it again", async ({ page }) => {
    const sheet = await openNotifications(page, FINE_SERVER({}, { fail: true }));
    await sheet.getByRole("switch", { name: "Tips and updates" }).click();
    await expect(sheet.locator("#notificationSaveFailure")).toHaveText("Couldn't save that. Please try again.");
    await expect(sheet.getByRole("switch", { name: "Tips and updates" })).toHaveAttribute("aria-checked", "true");
    await expect(sheet.getByRole("switch", { name: "Tips and updates" })).toBeEnabled();
});

test("an older server without controls keeps the legacy sheet", async ({ page }) => {
    const sheet = await openNotifications(page);
    await expect(sheet.locator("#notificationCategoryCard [data-notification-category]")).toHaveCount(4);
    await expect(sheet.getByRole("button", { name: "Pause all" })).toHaveCount(0);
    await expect(sheet.locator(".settings-fine-controls")).toHaveCount(0);
});

test("signing out forgets the account's controls before the next person signs in", async ({ page }) => {
    const sheet = await openNotifications(page, FINE_SERVER({ switches: { votes: false } }));
    await expect(sheet.getByRole("switch", { name: "Votes" })).toHaveAttribute("aria-checked", "false");
    await sheet.getByRole("button", { name: "Done" }).click();
    const module = await import("../app/settings/notification-controls.js");
    let owner = "a";
    const controls = module.createFineNotificationControls({ api: { request: async () => ({}) }, userId: () => owner, reload() {}, failed() {}, changed() {} });
    controls.receive("a", { controls: { switches: { votes: false }, who: {} } });
    const fine = { forA: controls.summary() };
    owner = "b";
    fine.forB = controls.summary();
    controls.forget();
    owner = "a";
    fine.afterForget = controls.summary();
    expect(fine.forA).not.toBe("All on");
    expect(fine.forB).toBeNull();
    expect(fine.afterForget).toBeNull();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    // Sign-out ends on the signed-out page. Reading or closing this page before that races it.
    await page.waitForURL((url) => !url.searchParams.has("demo") && url.searchParams.get("signin") === "1");
    await expect(page.locator(".settings-fine-controls")).toHaveCount(0);
});
