import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const main = page => page.locator(".chat-page-header [data-chat-accounts]");
const inbox = page => page.locator(".fy-dm [data-dm-accounts]");
const dot = header => header.getByRole("img", { name: "Another account has something new" });
const requests = page => page.evaluate(() => window.__validForYou.debug().requests.filter(r =>
    r.path.includes("/for-you-chats?") || r.path.endsWith("/activity/for-you")).length);
const other = "d4000000-0000-4000-8000-000000000021";

async function start(page, width = 320, theme = "light", mainChats = "unread") {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&social=1&fysetup=two");
    await page.evaluate(async ({ path, mainChats }) => {
        const { DemoAPI } = await import(path);
        window.EventSource = class extends EventTarget {
            constructor() { super(); window.stream = this; }
            close() {}
        };
        DemoAPI.prototype.chatEventsURL = () => "/fixture";
        if (mainChats === "quiet") DemoAPI.prototype.getChats = async () => ({ items: [] });
        if (mainChats === "delay") {
            const get = DemoAPI.prototype.getChats;
            DemoAPI.prototype.getChats = async function (...args) {
                if (args[1] === 100) await new Promise(resolve => { window.releaseMain = resolve; });
                return get.apply(this, args);
            };
        }
    }, { path: modulePath("demo-api.js"), mainChats });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("[data-fy-inbox] .fy-unread-count")).toHaveText("1");
}

for (const [width, theme] of [[320, "light"], [390, "dark"]]) test("Chats and For You signal other accounts in " + theme, async ({ page }, info) => {
    await start(page, width, theme);
    await expect(dot(main(page))).toBeVisible({ timeout: 1500 });
    expect(await requests(page)).toBe(1);
    await page.locator("#chatsTabBadge").waitFor({ state: "visible" });
    for (const [name, header] of [["main", main(page)], ["inbox", inbox(page)]]) {
        if (name === "inbox") await page.locator("[data-fy-inbox]").click();
        await expect(dot(header)).toBeVisible({ timeout: 1500 });
        await expect(header).toHaveAccessibleName(/@jules.*Another account has something new/);
        expect(await dot(header).evaluate(el => {
            const { width, height } = el.getBoundingClientRect();
            return [width, height, getComputedStyle(el).backgroundColor, el.parentElement.scrollWidth <= el.parentElement.clientWidth];
        })).toEqual([9, 9, "rgb(255, 59, 48)", true]);
        await page.screenshot({ path: info.outputPath(name + "-" + theme + ".png"), scale: "css", animations: "disabled" });
    }
    await page.evaluate(() => dispatchEvent(new Event("valid:signed-out")));
    await expect(page.locator(".chat-account-dot")).toHaveCount(0);
});

test("the shown profile’s own requests do not count as another account", async ({ page }) => {
    await start(page, 320, "light", "quiet");
    await page.locator("[data-fy-inbox]").click();
    await expect(inbox(page)).toBeVisible();
    await expect(dot(inbox(page))).toHaveCount(0);
});

test("a late main Chats response updates the open For You header", async ({ page }) => {
    await start(page, 320, "light", "delay");
    await page.waitForFunction(() => !!window.releaseMain, null, { timeout: 1500 });
    await page.locator("[data-fy-inbox]").click();
    await expect(inbox(page)).toBeVisible();
    await expect(dot(inbox(page))).toHaveCount(0);
    await page.evaluate(() => window.releaseMain());
    await expect(dot(inbox(page))).toBeVisible({ timeout: 1600 });
});

for (const count of [0, 2]) test("only another owned profile’s Activity contributes to the dot, count " + count, async ({ page }) => {
    await start(page, 320, "light", "quiet");
    await page.locator("[data-fy-inbox]").click();
    await expect(inbox(page)).toBeVisible();
    await page.evaluate(async ({ path, other, count }) => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        api.request = (url, options) => {
            if (url.endsWith("/activity/for-you")) return { enabled: true, profiles: [
                { identity_id: "foreign", unread: 7 }, { identity_id: other, unread: count },
                { identity_id: "d4000000-0000-4000-8000-000000000001", unread: 2 },
            ] };
            if (url.includes("/for-you-chats?")) return { chats: [], requests: { unread: 0 } };
            return request(url, options);
        };
    }, { path: modulePath("for-you/profile-gate.js"), other, count });
    await inbox(page).click();
    await expect(page.locator('[data-switcher-use][aria-pressed="true"] .fy-unread-count')).toHaveText("3");
    await page.locator("[data-switcher=done]").click();
    await expect(dot(inbox(page))).toHaveCount(count ? 1 : 0);
    await page.evaluate(() => dispatchEvent(new CustomEvent("valid:for-you-profiles")));
    await expect(inbox(page)).toHaveCount(0);
});

test("only known other profiles can trigger coalesced reads and clear the dot", async ({ page }) => {
    await start(page, 320, "dark", "quiet");
    await page.locator("[data-fy-inbox]").click();
    await expect(page.locator(".fy-dm .dm-row").first()).toBeVisible();
    await page.evaluate(async ({ path, other }) => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        window.readIds = [];
        api.request = (url, options) => {
            if (!url.includes("/for-you-chats?")) return request(url, options);
            const id = new URL(url, location.origin).searchParams.get("identity_id");
            readIds.push(id);
            return { chats: [{ identity_id: "foreign", unread_count: 9 }], requests: { unread: readIds.length === 1 ? 1 : 0 } };
        };
        const send = (id, type = "for_you_chat_message") => stream.dispatchEvent(new MessageEvent("chat", {
            data: JSON.stringify({ type, identity_id: id, for_you_chat_id: "room" }),
        }));
        send("foreign");
        send(other, "for_you_chat_typing");
        window.burst = () => { for (let i = 0; i < 5; i++) send(other); };
        burst();
    }, { path: modulePath("for-you/profile-gate.js"), other });
    await expect(dot(inbox(page))).toBeVisible({ timeout: 1700 });
    expect(await page.evaluate(() => readIds)).toEqual([other]);
    await page.evaluate(() => burst());
    await expect.poll(() => page.evaluate(() => readIds), { timeout: 1800 }).toEqual([other, other]);
    await expect(dot(inbox(page))).toHaveCount(0);
});

for (const flag of ["enable_web_chats", "for_you_chat_enabled"]) test("turning off " + flag + " clears the dot", async ({ page }) => {
    await start(page);
    await page.locator("[data-fy-inbox]").click();
    await expect(dot(inbox(page))).toBeVisible();
    await page.evaluate(async ({ path, flag }) => {
        (await import(path)).forYouConfig()[flag] = false;
        dispatchEvent(new Event("valid:config-refreshed"));
    }, { path: modulePath("for-you/profile-gate.js"), flag });
    await expect(page.locator(".chat-account-dot")).toHaveCount(0, { timeout: 1300 });
});
