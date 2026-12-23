import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const banner = page => page.locator(".activity-live-banner");
const vote = { kind: "vote_received", family: "votes", title: "Someone voted for you!", body: "See who picked you.",
    destination: { route: "inbox", filter: "polls" } };

async function setup(page, { theme = "light", query = "", tab = "chats" } = {}) {
    await page.setViewportSize({ width: theme === "dark" ? 320 : 390, height: theme === "dark" ? 640 : 844 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=" + tab + query);
    await page.evaluate(async demo => {
        const { DemoAPI } = await import(demo);
        window.EventSource = class extends EventTarget {
            constructor() { super(); window.stream = this; }
            close() {}
        };
        DemoAPI.prototype.chatEventsURL = function () { window.api = this; return "/fixture"; };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    if (tab === "chats") await expect(page.locator("[data-open-notifications]")).toBeVisible();
    await page.waitForFunction(() => window.stream);
}

const send = (page, activity = vote, type = "activity_changed", user = "demo-user") => page.evaluate(([activity, type, user]) => {
    const data = JSON.stringify({ type, id: "activity:" + user + ":" + performance.now(), activity });
    window.stream.dispatchEvent(new MessageEvent("chat", { data }));
}, [activity, type, user]);

for (const theme of ["light", "dark"]) test("live vote appears over Chats and opens Polls · " + theme, async ({ page }) => {
    await setup(page, { theme });
    await send(page);
    await expect(banner(page)).toBeVisible({ timeout: 1800 });
    await expect(banner(page)).toContainText(vote.body);
    await expect(banner(page)).toHaveCSS("opacity", "1");
    await page.evaluate(() => document.fonts.ready);
    expect(await banner(page).locator("strong").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.screenshot({ animations: "disabled", path: test.info().outputPath("activity-banner-" + theme + ".png") });
    await banner(page).getByRole("button", { name: /Someone voted/ }).click();
    await expect(banner(page)).toHaveCount(0);
    await expect(page.locator("#feedPanel")).toBeVisible();
    await expect(page.locator('[data-inbox-filter="polls"]')).toHaveAttribute("aria-pressed", "true");
});

test("replace and dismiss do not route or interpret server copy", async ({ page }) => {
    await setup(page);
    await send(page);
    await expect(banner(page)).toBeVisible();
    const old = await banner(page).locator(".activity-live-open").elementHandle();
    const body = "<img src=x> " + "long".repeat(64);
    await send(page, { kind: "targeted_by_boost", title: "", body, destination: { route: "target_back" } });
    await old.evaluate(node => node.click());
    await expect(banner(page)).toHaveCount(1);
    await expect(banner(page).locator(".activity-live-icon")).toHaveText("💘");
    await expect(banner(page)).toContainText("<img src=x>");
    await expect(banner(page).locator("img")).toHaveCount(0);
    expect(await banner(page).evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    const dismiss = banner(page).getByRole("button", { name: "Dismiss" });
    // The browser may report 44.0000019 while the banner sits on a part pixel.
    const { width, height } = await dismiss.boundingBox();
    expect([Math.round(width), Math.round(height)]).toEqual([44, 44]);
    await dismiss.click();
    await expect(banner(page)).toHaveCount(0);
    await expect(page.locator("#chatsPanel")).toBeVisible();
});

test("expire after four seconds, even with an empty refresh event", async ({ page }) => {
    await setup(page);
    await page.clock.install();
    await send(page);
    await page.clock.fastForward(3000);
    await send(page, { title: "", body: "" });
    await expect(banner(page)).toContainText(vote.title);
    await page.clock.fastForward(1100);
    await expect(banner(page)).toHaveCount(0);
});

test("skip stale recipients, blank copy, disabled For You and non-activity events", async ({ page }) => {
    await setup(page);
    await send(page, vote, "activity_changed", "another-login");
    await send(page, { title: {}, body: null });
    await send(page, { ...vote, kind: "profile_followed", destination: { route: "for_you_profile", identity_id: "school" } });
    await send(page, vote, "message_created");
    await expect(banner(page)).toHaveCount(0);
    await send(page);
    await expect(banner(page)).toBeVisible();
    await page.evaluate(() => window.api.sessionRevision = 99);
    await banner(page).locator(".activity-live-open").click();
    await send(page);
    await expect(banner(page)).toHaveCount(0);
    await expect(page.locator("#chatsPanel")).toBeVisible();
});

test("turning off Activity keeps the existing bell but no live overlay", async ({ page }) => {
    await setup(page, { query: "&activity=off" });
    await send(page);
    await expect(banner(page)).toHaveCount(0);
});

test("a camera, detail, call or chat push never shares the banner slot", async ({ page }) => {
    await setup(page);
    await send(page);
    await expect(banner(page)).toBeVisible();
    await page.evaluate(() => document.querySelector("[data-chat-media-dialog]").showModal());
    await expect(banner(page)).toHaveCount(0);
    await send(page);
    await page.evaluate(() => document.querySelector("[data-chat-media-dialog]").close());
    await expect(banner(page)).toHaveCount(0);
    await page.locator("[data-open-notifications]").click();
    await expect(page.locator("#activityScreen")).toBeVisible();
    await send(page);
    await expect(banner(page)).toHaveCount(0);
    await page.locator("[data-activity-action='close']").click();
    await expect(page.locator("#activityScreen")).toBeHidden();
    await page.evaluate(() => document.body.classList.add("call-minimized"));
    await send(page);
    await expect(banner(page)).toHaveCount(0);
    await page.evaluate(() => document.body.classList.remove("call-minimized"));
    await send(page);
    await expect(banner(page)).toBeVisible();
    await page.evaluate(() => {
        const chat = document.createElement("button");
        chat.id = "inAppPushBanner";
        chat.className = "visible";
        document.body.append(chat);
    });
    await expect(banner(page)).toHaveCount(0);
    await send(page);
    await expect(banner(page)).toHaveCount(0);
});

test("backgrounding drops the banner and ignores background events", async ({ page }) => {
    await setup(page);
    await send(page);
    await expect(banner(page)).toBeVisible();
    await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { value: true });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await send(page);
    await expect(banner(page)).toHaveCount(0);
});

test("a For You profile opens from Feed before Chats or the call listener starts", async ({ page }) => {
    await setup(page, { tab: "feed", query: "&foryou=1" });
    await send(page, { kind: "profile_follow_approved", title: "Request accepted", body: "@leo_on_keys",
        destination: { route: "for_you_profile", identity_id: "a1000000-0000-4000-8000-000000000002" } });
    await banner(page).getByRole("button", { name: /Request accepted/ }).click({ timeout: 3000 });
    await expect(page.locator(".fy-profile-screen:not(.hidden) .fy-profile-handle")).toContainText("@leo_on_keys");
});

test("a post removal with no post left to open takes you to the Chats bell", async ({ page }) => {
    await setup(page, { tab: "feed", query: "&foryou=1" });
    await send(page, { kind: "post_removed", title: "Post removed", destination: { route: "inbox", filter: "activity" } });
    await banner(page).getByRole("button", { name: /Post removed/ }).click({ timeout: 3000 });
    await expect(page.locator("#activityScreen")).toBeVisible({ timeout: 1800 });
    await expect(page.locator('[data-panel="chats"]')).toHaveAttribute("aria-current", "page");
});
