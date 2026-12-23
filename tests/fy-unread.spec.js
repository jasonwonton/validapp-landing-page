import { openForYouInbox } from "./fixtures/chat-accounts.js";
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function start(page, query) {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/app/?demo=1&signin=1&recap=off&" + query);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
}

const inbox = page => page.locator("[data-chat-accounts]");
const unread = page => inbox(page).locator(".chat-account-dot");
const requests = page => page.evaluate(() => window.__validForYou.debug().requests.filter(r => r.path.includes("/for-you-chats?") || r.path.endsWith("/activity/for-you")));

test("Chats only counts the selected profile and clears the dot after a request is accepted", async ({ page }, info) => {
    await start(page, "tab=chats&social=1");
    await expect(unread(page)).toBeVisible({ timeout: 3000 });
    expect(await requests(page)).toHaveLength(1);
    for (const theme of ["light", "dark"]) {
        await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
        await page.screenshot({ path: info.outputPath("chats-unread-" + theme + ".png"), animations: "disabled" });
        expect(await inbox(page).evaluate(el => el.scrollWidth <= el.clientWidth && el.offsetHeight >= 44)).toBe(true);
    }
    await openForYouInbox(page);
    await page.locator(".fy-dm [data-folder=requests]").click();
    await page.locator(".fy-dm .dm-row").click();
    await page.locator(".fy-dm").getByRole("button", { name: "Accept", exact: true }).click();
    await expect(page.locator(".fy-dm textarea")).toBeVisible();
    await page.locator(".fy-dm [data-dm-back]").click();
    await expect(page.locator(".fy-dm")).toContainText("No message requests");
    await page.locator(".fy-dm [data-dm-back]").click();
    await expect(inbox(page)).toBeVisible();
    await expect(unread(page)).toHaveCount(0);
});

test("switcher counts unread rooms plus requests and Activity per owned identity, reuses fresh counts", async ({ page }, info) => {
    await start(page, "tab=feed&fychat=1&foryou=1&fysetup=two");
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    const launch = page.locator(".fy-profile-screen:not(.hidden) [data-fy-switcher]");
    await expect(launch).toBeVisible();
    expect(await requests(page)).toHaveLength(0);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const original = api.request;
        window.countReads = [];
        api.request = (url, options) => {
            const me = "d4000000-0000-4000-8000-000000000001";
            if (url.endsWith("/activity/for-you")) {
                window.countReads.push(url);
                return { enabled: true, profiles: [{ identity_id: me, unread: 3 }, { identity_id: "other", unread: 9 }] };
            }
            if (url.includes("/for-you-chats?")) {
                window.countReads.push(url);
                const id = new URL(url, location.origin).searchParams.get("identity_id");
                return { chats: [{identity_id: id, unread_count: 5}, {identity_id:"other", unread_count:7}],
                    requests: {count: 8, unread: id === me ? 1 : 0} };
            }
            return original(url, options);
        };
    }, modulePath("for-you/profile-gate.js"));
    const badges = page.locator("dialog[data-for-you-switcher] .fy-unread-count");
    await launch.click();
    await expect(badges).toHaveText(["5", "1"]);
    for (const theme of ["light", "dark"]) {
        await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
        await page.screenshot({ path: info.outputPath("switcher-unread-" + theme + ".png"), animations: "disabled" });
        expect(await badges.evaluateAll(nodes => nodes.every(n => n.parentElement.scrollWidth <= n.parentElement.clientWidth))).toBe(true);
    }
    await page.evaluate(async path => {
        window.profiles = (await import(path)).switcherStore();
        window.previous = window.profiles.loading;
    }, modulePath("for-you/profile-switcher.js"));
    await page.locator('[data-switcher="done"]').click();
    await page.waitForFunction(() => window.previous !== window.profiles.loading);
    await page.evaluate(() => window.profiles.loading);
    await launch.click();
    await expect(badges).toHaveText(["5", "1"]);
    expect(await page.evaluate(() => window.countReads)).toHaveLength(3);
});

test("badge shares the account stream, ignores other identities and coalesces refreshes", async ({ page }) => {
    await page.addInitScript(() => {
        window.EventSource = class extends EventTarget {
            constructor() { super(); window.fyInboxStream = this; }
            close() {}
        };
    });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.chatEventsURL = () => "/fixture";
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(unread(page)).toBeVisible();
    const send = (type, same = true) => page.evaluate(({ type, same }) => {
        const detail = { type, identity_id: same ? "d4000000-0000-4000-8000-000000000001" : "other", for_you_chat_id: "room-1" };
        window.fyInboxStream.dispatchEvent(new MessageEvent("chat", { data: JSON.stringify(detail) }));
    }, { type, same });
    await send("ready");
    await send("resync");
    await send("for_you_chat_message", false);
    await send("for_you_chat_typing");
    await send("for_you_chat_reaction");
    await page.waitForTimeout(650);
    expect(await requests(page)).toHaveLength(1);
    for (let i = 0; i < 3; i++) await send("for_you_chat_message");
    await expect.poll(async () => (await requests(page)).length).toBe(2);
    await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, value: true });
    });
    await send("for_you_chat_read");
    await page.waitForTimeout(650);
    expect(await requests(page)).toHaveLength(2);
    await page.evaluate(() => {
        delete document.hidden;
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(async () => (await requests(page)).length).toBe(3);
});

test("profile changes and signed-out sessions discard in-flight totals", async ({ page }) => {
    await start(page, "tab=feed&fychat=1&foryou=1&fysetup=two");
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const original = api.request;
        window.badgePending = [];
        api.request = (url, options) => {
            if (url.endsWith("/activity/for-you") || url.includes("/for-you-chats?")) {
                return new Promise(resolve => window.badgePending.push({ signal: options.signal, resolve }));
            }
            return original(url, options);
        };
    }, modulePath("for-you/profile-gate.js"));
    await page.locator(".fy-profile-screen:not(.hidden) [data-fy-switcher]").click();
    await page.waitForFunction(() => window.badgePending.length > 1);
    expect(await page.evaluate(() => {
        window.dispatchEvent(new CustomEvent("valid:for-you-profiles"));
        window.dispatchEvent(new Event("valid:signed-out"));
        window.badgePending.forEach(p => p.resolve({ enabled: true, profiles: [], chats: [], requests: { unread: 7 } }));
        return window.badgePending.every(p => p.signal.aborted);
    })).toBe(true);
    await expect(page.locator(".fy-unread-count")).toHaveCount(0);
});

test("watch only never reads unread totals", async ({ page }) => {
    await start(page, "tab=chats&fychat=1&foryou=watch");
    await expect(page.locator(".chat-list-screen")).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__validForYou?.debug().requests.some(r => r.path.endsWith("for-you-profile-selection")))).toBe(true);
    await expect(inbox(page)).toBeHidden();
    expect(await requests(page)).toHaveLength(0);
});
