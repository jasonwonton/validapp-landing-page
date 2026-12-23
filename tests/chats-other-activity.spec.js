import { openForYouInbox } from "./fixtures/chat-accounts.js";
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const main = page => page.locator(".chat-page-header [data-chat-accounts]");
const inbox = page => page.locator(".fy-dm [data-dm-accounts]");
const dot = header => header.getByRole("img", { name: "Another account has something new" });
const requests = page => page.evaluate(() => window.__validForYou.debug().requests.filter(r =>
    r.path.includes("/for-you-chats?") || r.path.endsWith("/activity/for-you")).length);
const other = "d4000000-0000-4000-8000-000000000021";

async function start(page, width = 320, theme = "light", mainChats = "unread", setup = "two") {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=chats&social=1&fysetup=${setup}`);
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
    await expect(dot(main(page))).toBeVisible();
}

for (const [width, theme] of [[320, "light"], [390, "dark"]]) test("Chats and For You signal other accounts in " + theme, async ({ page }, info) => {
    await start(page, width, theme);
    await expect(dot(main(page))).toBeVisible({ timeout: 1500 });
    expect(await requests(page)).toBe(1);
    await page.locator("#chatsTabBadge").waitFor({ state: "visible" });
    for (const [name, header] of [["main", main(page)], ["inbox", inbox(page)]]) {
        if (name === "inbox") await openForYouInbox(page);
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
    await openForYouInbox(page);
    await expect(inbox(page)).toBeVisible();
    await expect(dot(inbox(page))).toHaveCount(0);
});

test("a late main Chats response updates the open For You header", async ({ page }) => {
    await start(page, 320, "light", "delay");
    await page.waitForFunction(() => !!window.releaseMain, null, { timeout: 1500 });
    await openForYouInbox(page);
    await expect(inbox(page)).toBeVisible();
    await expect(dot(inbox(page))).toHaveCount(0);
    await page.evaluate(() => window.releaseMain());
    await expect(dot(inbox(page))).toBeVisible({ timeout: 1600 });
});

for (const count of [0, 2]) test("only another owned profile’s Activity contributes to the dot, count " + count, async ({ page }) => {
    await start(page, 320, "light", "quiet");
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
    await openForYouInbox(page);
    await expect(inbox(page)).toBeVisible();
    await inbox(page).click();
    await expect(page.locator('[data-switcher-use][aria-pressed="true"] .fy-unread-count')).toHaveText("3");
    await page.locator("[data-switcher=done]").click();
    await expect(dot(inbox(page))).toHaveCount(count ? 1 : 0);
    await page.evaluate(() => dispatchEvent(new CustomEvent("valid:for-you-profiles")));
    await expect(inbox(page)).toHaveCount(0);
});

test("only known other profiles can trigger coalesced reads and clear the dot", async ({ page }) => {
    await start(page, 320, "dark", "quiet");
    await openForYouInbox(page);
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

for (const mode of ["return", "session", "expired", "profiles", "off"]) test("other account hint just before background: " + mode, async ({ page }) => {
    await start(page, 320, "light", "quiet", "five");
    await openForYouInbox(page);
    await expect(page.locator(".fy-dm .dm-row").first()).toBeVisible();
    await expect(dot(inbox(page))).toHaveCount(0);
    await page.evaluate(async ({ path, other, mode }) => {
        const gate = await import(path);
        const host = gate.forYouScreens();
        const actor = (await gate.currentForYouSelection()).identity_id;
        const request = host.api.request;
        window.otherReads = [];
        host.api.request = (url, options) => {
            const id = url.endsWith("/activity/for-you") ? "activity" : url.includes("/for-you-chats?")
                ? new URL(url, location.origin).searchParams.get("identity_id") : null;
            if (!id || id === actor) return request(url, options);
            otherReads.push({ id, hidden: document.hidden });
            return { chats: [], requests: { unread: 1 } };
        };
        const hide = value => {
            Object.defineProperty(document, "hidden", { configurable: true, value });
            document.dispatchEvent(new Event("visibilitychange"));
        };
        for (const id of [other, "foreign", other]) stream.dispatchEvent(new MessageEvent("chat", {
            data: JSON.stringify({ type: "for_you_chat_message", identity_id: id, for_you_chat_id: "room" }),
        }));
        hide(true);
        // Let the 500 ms batch expire while the app is in the background.
        await new Promise(resolve => setTimeout(resolve, 600));
        if (mode === "session") host.getAPI().sessionRevision = (host.getAPI().sessionRevision || 0) + 1;
        if (mode === "expired") dispatchEvent(new Event("valid:session-expired"));
        if (mode === "profiles") dispatchEvent(new CustomEvent("valid:for-you-profiles"));
        if (mode === "off") {
            gate.forYouConfig().enable_web_chats = false;
            dispatchEvent(new Event("valid:config-refreshed"));
        }
        hide(false);
    }, { path: modulePath("for-you/profile-gate.js"), other, mode });
    if (mode === "return") await expect(dot(inbox(page))).toBeVisible({ timeout: 1500 });
    else await expect(page.locator(".chat-account-dot")).toHaveCount(0);
    expect(await page.evaluate(() => otherReads)).toEqual(mode === "return" ? [{ id: other, hidden: false }] : []);
});

for (const flag of ["enable_web_chats", "for_you_chat_enabled"]) test("turning off " + flag + " clears the dot", async ({ page }) => {
    await start(page);
    await openForYouInbox(page);
    await expect(dot(inbox(page))).toBeVisible();
    await page.evaluate(async ({ path, flag }) => {
        (await import(path)).forYouConfig()[flag] = false;
        dispatchEvent(new Event("valid:config-refreshed"));
    }, { path: modulePath("for-you/profile-gate.js"), flag });
    await expect(page.locator(".chat-account-dot")).toHaveCount(0, { timeout: 1300 });
});

// Seed the real picker cache, then observe only the header's reads. The
// visible inbox has its own existing foreground refresh for the active ID.
async function seedOther(page, source) {
    await start(page, 320, "light", "quiet", "five");
    expect(await requests(page)).toBe(1);
    await page.evaluate(async ({ path, source, other }) => {
        const gate = await import(path);
        const { api } = gate.forYouScreens();
        const request = api.request;
        const actor = (await gate.currentForYouSelection()).identity_id;
        const now = Date.now;
        let drift = 0;
        Date.now = () => now() + drift;
        window.resumeReads = [];
        window.resume = (ms, mode, onHidden) => {
            Object.defineProperty(document, "hidden", { configurable: true, value: true });
            document.dispatchEvent(new Event("visibilitychange"));
            drift += ms;
            window.mode = mode;
            onHidden?.();
            if (mode === "session") {
                const client = gate.forYouScreens().getAPI();
                client.sessionRevision = (client.sessionRevision || 0) + 1;
            }
            if (mode === "off") {
                gate.forYouConfig().enable_web_chats = false;
                dispatchEvent(new Event("valid:config-refreshed"));
            }
            Object.defineProperty(document, "hidden", { configurable: true, value: false });
            document.dispatchEvent(new Event("visibilitychange"));
        };
        api.request = async (url, options) => {
            const id = url.endsWith("/activity/for-you") ? "activity" : url.includes("/for-you-chats?")
                ? new URL(url, location.origin).searchParams.get("identity_id") : null;
            if (!id || id === actor) return request(url, options);
            resumeReads.push(id);
            if (window.mode === "fail") throw new Error("Offline");
            if (window.mode === "wait") await new Promise(resolve => { window.finishRead = resolve; });
            const unread = window.mode === "read" ? 0 : 1;
            if (id === "activity") return { enabled: true, profiles: [
                { identity_id: actor, unread: 1 }, { identity_id: "foreign", unread: 2 },
                { identity_id: other, unread: source === "activity" ? unread : 0 },
            ] };
            return { chats: [], requests: { unread: source === "activity" || (source !== "many" && id !== other) ? 0 : unread } };
        };
    }, { path: modulePath("for-you/profile-gate.js"), source, other });
    await main(page).click();
    await expect.poll(() => page.evaluate(() => resumeReads.length)).toBe(5);
    await expect(page.locator(`[data-switcher-use="${other}"] .fy-unread-count`)).toHaveText("1");
    await page.locator('[data-switcher-use="d4000000-0000-4000-8000-000000000001"]').click();
    await expect(page.locator(".fy-dm .dm-row").first()).toBeVisible();
    await expect(dot(inbox(page))).toBeVisible();
    await page.evaluate(() => { resumeReads.length = 0; });
}

for (const mode of ["unread", "read"]) test("active call delivers a hidden hint for another account: " + mode, async ({ page }) => {
    await seedOther(page, "inbox");
    const hidden = await page.evaluate(async ({ gatePath, callsPath, other, mode }) => {
        const api = (await import(gatePath)).forYouScreens().getAPI();
        const { calls, realtime } = (await import(callsPath)).callService({ api });
        calls.isActive = () => true;
        const result = {};
        resume(5_000, mode, () => {
            result.connected = realtime.connected;
            for (const id of [other, "foreign", other]) stream.dispatchEvent(new MessageEvent("chat", {
                data: JSON.stringify({ type: "for_you_chat_message", identity_id: id, for_you_chat_id: "room" }),
            }));
            result.reads = resumeReads.slice();
        });
        return result;
    }, { gatePath: modulePath("for-you/profile-gate.js"), callsPath: modulePath("calls/service.js"), other, mode });
    expect(hidden).toEqual({ connected: true, reads: [] });
    await expect.poll(() => page.evaluate(() => resumeReads), { timeout: 1300 }).toEqual([other]);
    await expect(dot(inbox(page))).toHaveCount(mode === "unread" ? 1 : 0);
});

for (const source of ["activity", "inbox", "many"]) test("foreground rechecks a stale positive from " + source + " without loading quiet profiles", async ({ page }) => {
    await seedOther(page, source);
    await page.evaluate(() => resume(5_000));
    expect(await page.evaluate(() => resumeReads)).toEqual([]);
    await page.evaluate(() => resume(30_000));
    const target = source === "activity" ? "activity" : other;
    await expect.poll(() => page.evaluate(() => resumeReads), { timeout: 1200 }).toEqual([target]);
    await expect(dot(inbox(page))).toBeVisible();
    await page.evaluate(() => resume(31_000, "read"));
    await expect(dot(inbox(page))).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => resumeReads.length)).toBe(source === "many" ? 5 : 2);
});

for (const mode of ["fail", "session", "off"]) test("foreground drops stale evidence on " + mode, async ({ page }) => {
    await seedOther(page, "inbox");
    await page.evaluate(mode => resume(31_000, mode), mode);
    await expect(dot(inbox(page))).toHaveCount(0, { timeout: 1300 });
    expect(await page.evaluate(() => resumeReads)).toEqual(mode === "fail" ? [other] : []);
});

test("a pending foreground read is shared and cannot restore another session’s dot", async ({ page }) => {
    await seedOther(page, "many");
    await page.evaluate(() => { resume(31_000, "wait"); resume(500, "wait"); });
    await page.waitForFunction(() => !!window.finishRead);
    await expect(dot(inbox(page))).toBeVisible();
    expect(await page.evaluate(() => resumeReads)).toEqual([other]);
    await page.evaluate(async path => {
        const client = (await import(path)).forYouScreens().getAPI();
        client.sessionRevision = (client.sessionRevision || 0) + 1;
        finishRead();
    }, modulePath("for-you/profile-gate.js"));
    await expect(dot(inbox(page))).toHaveCount(0, { timeout: 1300 });
    expect(await page.evaluate(() => resumeReads)).toEqual([other]);
});

// The same response that draws this inbox's four Activity groups also
// carries the unread totals of all profiles. A picker opened seconds ago
// can have the opposite answer.
async function withActivity(page, unread, width = 320, theme = "light") {
    await start(page, width, theme, "quiet");
    await page.evaluate(async ({ path, other, unread }) => {
        const gate = await import(path);
        gate.forYouConfig().activity_log_enabled = true;
        const { api } = gate.forYouScreens();
        const request = api.request;
        window.summaryReads = [];
        window.scopedUnread = unread;
        api.request = (url, options) => {
            const { pathname, searchParams } = new URL(url, location.origin);
            const actor = searchParams.get("identity_id");
            if (pathname.endsWith("/activity/for-you")) {
                summaryReads.push(actor);
                if (actor && window.failGroups) throw new Error("Group summary unavailable");
                const summary = { enabled: true, profiles: [
                    { identity_id: "foreign", unread: 4 }, { identity_id: actor, unread: 1 },
                    { identity_id: other, unread: actor ? scopedUnread : unread ? 0 : 2 },
                ], groups: actor ? [{ group: "likes", unread: 1 }] : [] };
                if (actor && window.waitForGroups) return new Promise(resolve => { window.finishGroups = () => resolve(summary); });
                if (!actor && window.waitForPicker) return new Promise(resolve => {
                    window.pickerSignal = options.signal;
                    window.finishPicker = () => resolve(summary);
                });
                return summary;
            }
            if (url.includes("/for-you-chats?") && actor === other) return { chats: [], requests: { unread: 0 } };
            return request(url, options);
        };
    }, { path: modulePath("for-you/profile-gate.js"), other, unread });
}

for (const [width, theme, unread] of [[320, "light", 3], [390, "dark", 0]]) test("the visible inbox shares its Activity totals with Chats in " + theme, async ({ page }, info) => {
    await withActivity(page, unread, width, theme);
    const actor = "d4000000-0000-4000-8000-000000000001";
    const count = page.locator(`[data-switcher-use="${other}"] .fy-unread-count`);
    await main(page).click();
    await expect.poll(() => page.evaluate(() => summaryReads)).toEqual([null]);
    await page.locator(`[data-switcher-use="${actor}"]`).click();
    await expect(page.locator('.fy-dm [data-group="likes"]')).toBeVisible();
    await expect(dot(inbox(page))).toHaveCount(unread ? 1 : 0, { timeout: 1200 });
    await expect(page.locator(".fy-dm .dm-row").first()).toBeVisible();
    await page.screenshot({ path: info.outputPath("inbox-activity-" + theme + ".png"), scale: "css", animations: "disabled" });
    await inbox(page).click();
    await expect(page.locator(`[data-switcher-use="${other}"]`)).toBeVisible();
    if (unread) await expect(count).toHaveText(String(unread));
    else await expect(count).toHaveCount(0);
    expect(await page.evaluate(() => summaryReads)).toEqual([null, actor]);
    await page.locator("[data-switcher=done]").click();
    await page.evaluate(() => {
        window.scopedUnread = scopedUnread ? 0 : 2;
        for (let i = 0; i < 4; i++) stream.dispatchEvent(new MessageEvent("chat", { data: JSON.stringify({ type: "activity_changed" }) }));
    });
    await expect.poll(() => page.evaluate(() => summaryReads), { timeout: 3800 }).toEqual([null, actor, actor]);
    await expect(dot(inbox(page))).toHaveCount(unread ? 0 : 1);
    await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, value: true });
        document.dispatchEvent(new Event("visibilitychange"));
        window.scopedUnread = scopedUnread ? 0 : 3;
        const now = Date.now;
        Date.now = () => now() + 31_000;
        delete document.hidden;
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(dot(inbox(page))).toHaveCount(unread ? 1 : 0, { timeout: 1600 });
    expect(await page.evaluate(() => summaryReads)).toEqual([null, actor, actor, actor]);
});

test("a stale positive on return falls back once if the shared Activity refresh fails", async ({ page }) => {
    await withActivity(page, 2);
    await openForYouInbox(page);
    await expect(dot(inbox(page))).toBeVisible({ timeout: 1200 });
    await page.evaluate(() => {
        window.summaryReads.length = 0;
        window.failGroups = true;
        const now = Date.now;
        Date.now = () => now() + 31_000;
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(dot(inbox(page))).toHaveCount(0, { timeout: 1800 });
    expect(await page.evaluate(() => summaryReads)).toEqual(["d4000000-0000-4000-8000-000000000001", null]);
});

test("a delayed Activity response cannot restore a dot after leaving the profile", async ({ page }) => {
    await withActivity(page, 3);
    await page.evaluate(() => { window.waitForGroups = true; });
    await openForYouInbox(page);
    await page.waitForFunction(() => !!window.finishGroups);
    await page.locator(".fy-dm [data-dm-back]").click();
    await expect(main(page)).toBeVisible();
    await page.evaluate(() => window.finishGroups());
    await main(page).click();
    const row = page.locator(`[data-switcher-use="${other}"]`);
    await expect(row).toBeVisible();
    await expect(row.locator(".fy-unread-count")).toHaveCount(0);
    expect(await page.evaluate(() => summaryReads)).toHaveLength(2);
});

for (const order of ["cancel", "picker first", "inbox first"]) test("overlapping Activity reads keep the newest completed total: " + order, async ({ page }) => {
    await withActivity(page, 3);
    await page.evaluate(() => { window.waitForGroups = true; });
    await openForYouInbox(page);
    await page.waitForFunction(() => !!window.finishGroups);
    await page.evaluate(() => {
        // The previous picker's zero has expired while the inbox is loading.
        const now = Date.now;
        Date.now = () => now() + 31_000;
        window.waitForPicker = true;
    });
    await inbox(page).click();
    await page.waitForFunction(() => !!window.finishPicker, null, { timeout: 4000 });
    const done = page.locator("[data-switcher=done]");
    if (order === "cancel") {
        await done.click();
        await page.waitForFunction(() => pickerSignal.aborted, null, { timeout: 4000 });
    }
    if (order === "picker first") await page.evaluate(() => finishPicker());
    await page.evaluate(() => finishGroups());
    await expect(page.locator('.fy-dm [data-group="likes"]')).toBeAttached();
    if (order === "inbox first") {
        const count = page.locator(`[data-switcher-use="${other}"] .fy-unread-count`);
        await expect(count).toHaveText("3");
        expect(await page.evaluate(() => pickerSignal.aborted)).toBe(false);
        await page.evaluate(() => finishPicker());
        await expect(count).toHaveCount(0);
    }
    if (order === "cancel") {
        await expect(dot(inbox(page))).toBeVisible({ timeout: 1500 });
        await page.evaluate(() => finishPicker());
    } else await done.click();
    await expect(dot(inbox(page))).toHaveCount(order === "cancel" ? 1 : 0, { timeout: 1500 });
    expect(await page.evaluate(() => summaryReads)).toHaveLength(3);
});

// A room covers the inbox without backgrounding the tab. Back recreates
// its header, so visibilitychange cannot trigger the usual freshness check.
async function returnFromRoom(page, elapsed, mode) {
    await page.locator(".fy-dm .dm-row").first().click();
    await expect(page.locator(".fy-dm textarea")).toBeVisible();
    await page.evaluate(({ elapsed, mode }) => {
        const now = Date.now;
        Date.now = () => now() + elapsed;
        window.mode = mode;
    }, { elapsed, mode });
    await page.locator(".fy-dm [data-dm-back]").click();
    await expect(page.locator(".fy-dm .dm-row").first()).toBeVisible();
}

test("Back from a room rechecks only the previous positive when stale", async ({ page }, info) => {
    await seedOther(page, "inbox");
    await returnFromRoom(page, 5000);
    await expect(dot(inbox(page))).toBeVisible();
    expect(await page.evaluate(() => resumeReads)).toEqual([]);
    await returnFromRoom(page, 31000);
    await expect.poll(() => page.evaluate(() => resumeReads), { timeout: 1300 }).toEqual([other]);
    await expect(dot(inbox(page))).toBeVisible();
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await page.screenshot({ path: info.outputPath("unread-back-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    }
    await returnFromRoom(page, 31000, "read");
    await expect(dot(inbox(page))).toHaveCount(0);
    expect(await page.evaluate(() => resumeReads)).toEqual([other, other]);
});

test("Back from a room shares the stale positive with the visible Activity read", async ({ page }) => {
    await withActivity(page, 2);
    await openForYouInbox(page);
    await expect(dot(inbox(page))).toBeVisible();
    await page.evaluate(() => { window.summaryReads.length = 0; window.scopedUnread = 0; });
    await returnFromRoom(page, 31000);
    await expect(dot(inbox(page))).toHaveCount(0);
    expect(await page.evaluate(() => summaryReads)).toEqual(["d4000000-0000-4000-8000-000000000001"]);
});

test("Back from a room cannot restore a late unread dot after sign-out", async ({ page }) => {
    await seedOther(page, "many");
    await returnFromRoom(page, 31000, "wait");
    await page.waitForFunction(() => !!window.finishRead, null, { timeout: 1300 });
    await page.evaluate(() => { dispatchEvent(new Event("valid:signed-out")); finishRead(); });
    await expect(page.locator(".chat-account-dot")).toHaveCount(0);
    expect(await page.evaluate(() => resumeReads)).toEqual([other]);
});

for (const theme of ["light", "dark"]) test("switching profiles keeps the previous profile's known unread request in " + theme, async ({ page }, info) => {
    await start(page, theme === "light" ? 320 : 390, theme, "quiet");
    await page.evaluate(async ({ path, other }) => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        window.inboxReads = [];
        api.request = (url, options) => {
            if (url.endsWith("/activity/for-you")) return { enabled: true, profiles: [], groups: [] };
            if (!url.includes("/for-you-chats?")) return request(url, options);
            const id = new URL(url, location.origin).searchParams.get("identity_id");
            window.inboxReads.push(id);
            return { chats: [], requests: { unread: id === other ? 0 : 1 } };
        };
    }, { path: modulePath("for-you/profile-gate.js"), other });
    await main(page).click();
    const previous = page.locator('[data-switcher-use="d4000000-0000-4000-8000-000000000001"]');
    await expect(previous.locator(".fy-unread-count")).toHaveText("1");
    const id = await previous.getAttribute("data-switcher-use");
    await page.locator(`[data-switcher-use="${other}"]`).click();
    await expect(inbox(page)).toBeVisible();
    await expect(dot(inbox(page))).toBeVisible({ timeout: 1600 });
    expect(await page.evaluate(other => window.inboxReads.filter(v => v !== other), other)).toEqual([]);
    await page.screenshot({path: info.outputPath("fy-unread-switch-" + theme + ".png"), animations: "disabled", scale: "css"});
    await inbox(page).click();
    await expect(page.locator(`[data-switcher-use="${id}"] .fy-unread-count`)).toHaveText("1");
    await page.locator(`[data-switcher-use="${id}"]`).click();
    await expect(inbox(page)).toBeVisible();
    await expect(dot(inbox(page))).toHaveCount(0);
});

test("a switch never carries a stale, changed-roster, reset or different session badge", async ({ page }) => {
    await start(page, 320, "light", "quiet");
    await main(page).click();
    const id = "d4000000-0000-4000-8000-000000000001";
    await expect(page.locator(`[data-switcher-use="${id}"] .fy-unread-count`)).toBeVisible();
    const results = await page.evaluate(async ({ gatePath, path, id, other }) => {
        const gate = await import(gatePath);
        const unread = await import(path);
        const { api, getAPI } = gate.forYouScreens();
        const now = Date.now;
        let drift = 0;
        Date.now = () => now() + drift;
        const values = {};
        api.request = async url => url.endsWith("/activity/for-you") ? { enabled: true, profiles: [] }
            : { chats: [], requests: { unread: new URL(url, location.href).searchParams.get("identity_id") === id ? 1 : 0 } };
        for (const mode of ["fresh", "expired", "roster", "reset", "session", "foreign", "off"]) {
            dispatchEvent(new Event(gate.PROFILES_CHANGED));
            const button = document.createElement("button");
            const picker = unread.watchProfiles(new Map([[id, button], [other, null]]), () => true);
            await new Promise(resolve => setTimeout(resolve, 0));
            if (button.textContent !== "1") throw Error("Missing initial count");
            picker.stop();
            if (mode === "expired") drift += 31000;
            if (mode === "session") getAPI().sessionRevision = (getAPI().sessionRevision || 0) + 1;
            if (mode === "off") gate.forYouConfig().enable_web_chats = false;
            dispatchEvent(new CustomEvent(gate.PROFILES_CHANGED, { detail: mode === "reset" ? { reset: true } :
                { switchedTo: mode === "foreign" ? "unknown" : other } }));
            gate.forYouConfig().enable_web_chats = true;
            const title = document.createElement("button");
            const header = unread.watchOtherAccounts(title, other, mode === "roster" ? [id, other, "new"] : [id, other],
                () => 0, () => true, "requests");
            values[mode] = !!title.querySelector(".chat-account-dot");
            header.stop();
        }
        return values;
    }, { gatePath: modulePath("for-you/profile-gate.js"), path: modulePath("for-you-chat/unread.js"), id, other });
    expect(results).toEqual({fresh:true, expired:false, roster:false, reset:false, session:false, foreign:false, off:false});
});

test("a read that completes after switching profiles clears the previous dot without a realtime echo", async ({ page }) => {
    await start(page, 320, "light", "quiet");
    await page.evaluate(async ({ path, other }) => {
        const gate = await import(path);
        const { api } = gate.forYouScreens();
        const request = api.request;
        let read = false;
        window.afterRead = [];
        api.request = async (url, options) => {
            if (url.endsWith("/activity/for-you")) return { enabled: true, profiles: [], groups: [] };
            if (url.endsWith("/read")) {
                await new Promise(resolve => { window.releaseRead = resolve; });
                read = true;
                return {};
            }
            if (url.includes("/for-you-chats?")) {
                const id = new URL(url, location.href).searchParams.get("identity_id");
                if (read) window.afterRead.push(id);
                if (id === other || read) return { chats: [], requests: { unread: 0 } };
            }
            return request(url, options);
        };
    }, { path: modulePath("for-you/profile-gate.js"), other });
    await openForYouInbox(page);
    await page.locator(".fy-dm .dm-row").first().click();
    await page.waitForFunction(() => !!window.releaseRead);
    await page.locator(".fy-dm [data-dm-back]").click();
    await inbox(page).click();
    await expect(page.locator('[data-switcher-use][aria-pressed="true"] .fy-unread-count')).toHaveText("1");
    await page.locator(`[data-switcher-use="${other}"]`).click();
    await expect(dot(inbox(page))).toBeVisible();
    await page.evaluate(() => window.releaseRead());
    await expect(dot(inbox(page))).toHaveCount(0, {timeout: 2500});
    await expect.poll(() => page.evaluate(() => window.afterRead)).toEqual(["d4000000-0000-4000-8000-000000000001"]);
});
