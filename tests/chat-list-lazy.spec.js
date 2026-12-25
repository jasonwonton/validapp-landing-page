import { expect, test } from "@playwright/test";
import { moduleRoute, moduleText, withExports } from "./fixtures/app-modules.js";

// The Chats tab draws only the leading rows of a long inbox and adds more as
// the list scrolls. Everything that reads the list must keep working for the
// chats that are not drawn yet.
const TOTAL = 300;
// A row that was never on screen has a placeholder height (content-visibility), a few pixels off the real one.
const PLACEHOLDER_SLACK = 4;

async function mountLongInbox(page, { search = "", paging = "" } = {}) {
    await page.goto(`/app/?signin=1${search}`);
    await page.evaluate(async ({ total, paging }) => {
        class FakeEventSource {
            static CLOSED = 2;
            static instance = null;
            constructor(url) { this.url = url; this.readyState = 1; this.listeners = {}; FakeEventSource.instance = this; }
            addEventListener(type, callback) { this.listeners[type] = callback; }
            close() { this.readyState = 2; }
            emit(payload) { this.listeners.chat?.({ data: JSON.stringify(payload), lastEventId: payload.id || "" }); }
        }
        window.EventSource = FakeEventSource;
        const { createChatsView } = await import("/app/chat/index.js");
        const users = { first: { id: "inbox-user", first_name: "Jules" }, second: { id: "other-user", first_name: "Robin" } };
        const base = Date.parse("2026-12-01T12:00:00Z");
        const chats = Array.from({ length: total }, (_, index) => ({
            id: `inbox-chat-${index}`,
            display_name: `Friend number ${index}`,
            pair_display_name: `Friend number ${index}`,
            membership_status: "accepted",
            status: "active",
            role: "member",
            accepted_count: 2,
            pending_count: 0,
            unread_count: index % 4,
            regular_unread_count: index % 4,
            notification_level: "all",
            last_message_body: `Last words ${index}`,
            last_message_at: new Date(base - index * 60_000).toISOString(),
            updated_at: new Date(base - index * 60_000).toISOString(),
        }));
        const message = (chatId) => ({ id: `${chatId}-m1`, chat_id: chatId, room_sequence: 1, sender_user_id: "peer", sender_first_name: "Maya", viewer_is_sender: false,
            kind: "text", body: `Hello from ${chatId}`, status: "active", reaction_count: 0, reaction_summary: {}, created_at: new Date(base).toISOString(), updated_at: new Date(base).toISOString() });
        const api = {
            assetURL: (value) => value,
            chatEventsURL: () => "/chat-events",
            // The second account has its own, shorter inbox.
            getChats: async (userId) => ({ items: structuredClone(userId === users.second.id
                ? chats.slice(0, 40).map((chat, index) => ({ ...chat, id: `other-chat-${index}`, display_name: `Other friend ${index}` })) : chats) }),
            getChat: async (_userId, chatId) => ({ chat: structuredClone(chats.find((chat) => chat.id === chatId)), members: [] }),
            getChatMessages: async (_userId, chatId) => ({ items: [message(chatId)], next_before_sequence: null, latest_sequence: 1 }),
            markChatRead: async () => ({}),
        };
        if (paging) {
            chats.length = 217;
            Object.assign(chats[102], { membership_status: "invited", id: "late-request", name: "New group", accepted_count: 3 });
            api.acceptChatInvitation = async () => {
                chats.find(c => c.id === "late-request").membership_status = "accepted";
                return null;
            };
            api.declineChatInvitation = async () => chats.splice(chats.findIndex(c => c.id === "late-request"), 1);
            api.leaveChat = async () => new Promise((_, reject) => { window.rejectLeave = () => reject(new Error("Refused")); });
            if (paging === "requests") chats.slice(0, 100).forEach(chat => { chat.membership_status = "invited"; });
            if (paging === "revoke") api.getChat = async () => { throw { status: 403 }; };
            api.getChats = async (viewer, limit, offset) => {
                const state = window.__inbox;
                state.pages.push([viewer, limit, offset]);
                if (viewer === users.second.id) return { items: [{ ...chats[0], id: "new-account", display_name: "New account" }] };
                const items = structuredClone(chats.slice(offset, offset + limit));
                if (offset === 100 && state.pages.length === 4) {
                    if (paging === "repair-failure") throw new Error("Offline");
                    if (paging === "repair-hold") await new Promise(resolve => { state.releaseRepair = resolve; });
                }
                if (offset > 0 && !state.didPause) {
                    state.didPause = true;
                    if (paging === "retry") throw new Error("Offline");
                    if (paging === "hold") await new Promise(resolve => { state.resume = resolve; });
                }
                return { items };
            };
        }
        const root = document.createElement("div");
        root.id = "inbox-test-root";
        // The side margins <main> gives the app's tabs: without them the recents rail makes the page wider than the screen.
        root.style.cssText = "width: calc(100% - 32px); margin: 0 auto;";
        document.body.replaceChildren(root);
        const unread = [];
        // Presence as app.js provides it, with the active chats chosen by the test.
        const presence = { watched: [], active: new Set(), listener: null,
            setWatched(ids) { this.watched = [...ids]; }, subscribe(listener) { this.listener = listener; },
            status(chatId) { const active = this.active.has(chatId); return { active, label: active ? "Active now" : "" }; },
            members: () => [], serverNow: () => Date.now() / 1000, invalidate() {} };
        const view = createChatsView({
            root, api, presence, getUser: () => window.__inbox.user,
            getConfig: () => ({ enable_chats: true, enable_web_chats: true, enable_chat_daily_ledger: false, enable_web_mementos: false, enable_web_calls: false }),
            showToast: () => {},
            onUnreadChange: (count) => unread.push(count),
        });
        window.__inbox = { view, chats, unread, users, user: users.first, presence, events: FakeEventSource, pages: [] };
        await view.activate({ isCurrent: () => !window.__inbox.elsewhere });
    }, { total: TOTAL, paging });
    if (!search) await expect(page.locator(".chat-list > .chat-row").first()).toBeVisible();
}

const keptRoom = (page) => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".chat-list")).paddingBottom));
const rowCount = (page) => page.locator(".chat-list > .chat-row").count();
const rowTop = (page, id) => page.evaluate((key) => Math.round(document.querySelector(`.chat-list > [data-list-key="${key}"]`).getBoundingClientRect().top), id);
// The page scrolls, as the app's Chats tab does.
const scrollPage = (page, top) => page.evaluate(async (value) => {
    window.scrollTo(0, value);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}, top);

test("a long inbox draws its first rows only, and totals still count every chat", async ({ page }) => {
    await mountLongInbox(page);
    // Settled: the drawn rows reach past the 1,200 px kept ready under the screen.
    await expect.poll(() => page.evaluate(() => document.querySelector(".chat-list > .chat-row:last-child").getBoundingClientRect().bottom - innerHeight)).toBeGreaterThan(1_200);
    const drawn = await rowCount(page);
    const first = await page.evaluate(() => {
        const rows = document.querySelectorAll(".chat-list > .chat-row");
        return { pitch: rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().top, lastBottom: rows[rows.length - 1].getBoundingClientRect().bottom, screen: innerHeight };
    });
    // Enough rows for the screen and the 1,200 px ahead, and at most one batch (16 rows) more.
    expect(drawn).toBeGreaterThanOrEqual(12);
    expect(first.lastBottom).toBeLessThanOrEqual(first.screen + 1_200 + 17 * first.pitch);
    expect(drawn).toBeLessThanOrEqual(Math.ceil((first.screen + 1_200) / first.pitch) + 17);
    // The tab badge counts all 300 chats, not the drawn ones.
    const expected = Array.from({ length: TOTAL }, (_, index) => index % 4).reduce((sum, value) => sum + value, 0);
    expect(await page.evaluate(() => window.__inbox.unread.at(-1))).toBe(expected);
    // The rows not drawn yet keep their room, so the page is as long as the full list.
    // The rows not drawn yet keep exactly their room under the drawn ones.
    expect(Math.abs(await keptRoom(page) - (TOTAL - drawn) * first.pitch)).toBeLessThanOrEqual(1);
});

test("coming back to the app on another tab refreshes the unread number", async ({ page }) => {
    await mountLongInbox(page);
    const before = await page.evaluate(() => window.__inbox.unread.at(-1));
    await page.evaluate(() => {
        window.__inbox.elsewhere = true;
        window.__inbox.chats.unshift({ ...window.__inbox.chats[0], id: "brand-new-chat", display_name: "New friend", unread_count: 5, regular_unread_count: 5, last_message_at: new Date().toISOString() });
    });
    // Events were missed while the stream was closed in the background.
    await page.evaluate(() => window.__inbox.events.instance.emit({ type: "resync", chat_id: null, id: "user:resync" }));
    await expect.poll(() => page.evaluate(() => window.__inbox.unread.at(-1))).toBe(before + 5);
});

test("scrolling adds rows without moving the ones on screen", async ({ page }) => {
    await mountLongInbox(page);
    const before = await rowCount(page);
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    const pitch = await page.evaluate(() => { const rows = document.querySelectorAll(".chat-list > .chat-row"); return rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().top; });
    // Stop where the last drawn rows are on screen, then let more arrive.
    const anchor = `inbox-chat-${before - 3}`;
    await page.evaluate((key) => document.querySelector(`[data-list-key="${key}"]`).scrollIntoView({ block: "start" }), anchor);
    const top = await rowTop(page, anchor);
    await expect.poll(() => rowCount(page)).toBeGreaterThan(before);
    expect(Math.abs(await rowTop(page, anchor) - top)).toBeLessThanOrEqual(1);
    // The room kept under the list shrinks by exactly the rows that arrived, so the
    // page keeps its height (but for rows that had only a placeholder height so far).
    const after = await rowCount(page);
    expect(Math.abs(await keptRoom(page) - (TOTAL - after) * pitch)).toBeLessThanOrEqual(1);
    expect(Math.abs(await page.evaluate(() => document.documentElement.scrollHeight) - height)).toBeLessThanOrEqual(after * PLACEHOLDER_SLACK);
    // Rows are in inbox order with no gap, and every drawn row is a real one.
    const keys = await page.locator(".chat-list > .chat-row").evaluateAll((rows) => rows.map((row) => row.dataset.listKey));
    expect(keys).toEqual(keys.map((_, index) => `inbox-chat-${index}`));
});

test("a jump far down the list draws the rows under the screen", async ({ page }) => {
    await mountLongInbox(page);
    await scrollPage(page, 15_000);
    await expect.poll(() => page.evaluate(() => {
        const rows = [...document.querySelectorAll(".chat-list > .chat-row")].filter((row) => { const box = row.getBoundingClientRect(); return box.bottom > 0 && box.top < innerHeight; });
        return rows.length;
    })).toBeGreaterThan(2);
    // No empty band: rows cover the screen from top to bottom.
    const covered = await page.evaluate(() => {
        const last = document.querySelector(".chat-list > .chat-row:last-child").getBoundingClientRect();
        return last.top > innerHeight;
    });
    expect(covered).toBe(true);
});

test("a deep link opens a chat that is not drawn", async ({ page }) => {
    await mountLongInbox(page, { search: "&chat=inbox-chat-250" });
    await expect(page.locator('[data-chat-screen="room"]')).toBeVisible();
    await expect(page.locator(".chat-room-title strong")).toHaveText("Friend number 250");
    await expect(page.locator(".chat-timeline")).toContainText("Hello from inbox-chat-250");
    expect(await page.locator('.chat-list > [data-list-key="inbox-chat-250"]').count()).toBe(0);
});

test("search finds a chat that is not drawn and opens it", async ({ page }) => {
    await mountLongInbox(page);
    expect(await page.locator('.chat-list > [data-list-key="inbox-chat-271"]').count()).toBe(0);
    await page.locator("[data-focus-chat-search]").click();
    await page.locator(".chat-search-form input").fill("number 271");
    const result = page.locator('.chat-search-results [data-open-chat="inbox-chat-271"]');
    await expect(page.locator(".chat-search-results .chat-row")).toHaveCount(1);
    await expect(result).toBeVisible();
    await result.click();
    await expect(page.locator(".chat-room-title strong")).toHaveText("Friend number 271");
});

test("a message for a chat that is not drawn moves it to the top", async ({ page }) => {
    await mountLongInbox(page);
    const drawn = await rowCount(page);
    expect(await page.locator('.chat-list > [data-list-key="inbox-chat-260"]').count()).toBe(0);
    await page.evaluate(() => {
        const chat = window.__inbox.chats.find((item) => item.id === "inbox-chat-260");
        Object.assign(chat, { last_message_at: new Date().toISOString(), last_message_body: "Just arrived", unread_count: 5, regular_unread_count: 5 });
        window.__inbox.events.instance.emit({ id: "event-1", type: "message_created", chat_id: "inbox-chat-260" });
    });
    const first = page.locator(".chat-list > .chat-row").first();
    await expect(first).toHaveAttribute("data-list-key", "inbox-chat-260");
    await expect(first).toContainText("Friend number 260");
    await expect(first.locator(".chat-unread")).toHaveText("5");
    // It takes a drawn place; the row that was last drawn waits below again.
    expect(await rowCount(page)).toBe(drawn);
    expect(await page.locator(".chat-list > .chat-row").nth(1).getAttribute("data-list-key")).toBe("inbox-chat-0");
});

test("leaving a room returns to the same place in the list", async ({ page }) => {
    await mountLongInbox(page);
    await scrollPage(page, 11_000);
    const target = page.locator('.chat-list > [data-list-key="inbox-chat-100"]');
    await expect(target).toBeVisible();
    await target.scrollIntoViewIfNeeded();
    await scrollPage(page, await page.evaluate(() => Math.round(window.scrollY)));
    const place = { top: await rowTop(page, "inbox-chat-100"), scroll: await page.evaluate(() => Math.round(window.scrollY)), rows: await rowCount(page) };
    expect(place.scroll).toBeGreaterThan(3_000);
    await target.locator(".chat-row-main").click();
    await expect(page.locator(".chat-room-title strong")).toHaveText("Friend number 100");
    await page.locator('[data-chat-screen="room"] [data-chat-list]').click();
    await expect(target).toBeVisible();
    await expect.poll(() => rowTop(page, "inbox-chat-100")).toBe(place.top);
    expect(Math.abs(await page.evaluate(() => Math.round(window.scrollY)) - place.scroll)).toBeLessThanOrEqual(1);
    expect(await rowCount(page)).toBeGreaterThanOrEqual(place.rows);
});

test("a focused row keeps focus while more rows arrive, and Tab reaches the new ones", async ({ page }) => {
    await mountLongInbox(page);
    const before = await rowCount(page);
    const last = page.locator(".chat-list > .chat-row").nth(before - 1).locator(".chat-row-main");
    await last.focus();
    await expect.poll(() => rowCount(page)).toBeGreaterThan(before);
    expect(await page.evaluate(() => document.activeElement?.dataset.openChat)).toBe(`inbox-chat-${before - 1}`);
    // The row's keyboard-only "More actions" comes first (ChatInboxListRow's accessibility action).
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.dataset.rowMore)).toBe(`inbox-chat-${before - 1}`);
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.dataset.openChat)).toBe(`inbox-chat-${before}`);
});

// What is on screen in the first frame after a scroll: the rows, top to bottom, with no empty stretch.
const emptyStretch = () => {
    const list = document.querySelector(".chat-list").getBoundingClientRect();
    const rows = [...document.querySelectorAll(".chat-list > .chat-row")].map((row) => row.getBoundingClientRect()).filter((box) => box.bottom > 0 && box.top < innerHeight);
    let cursor = Math.max(0, list.top), worst = 0;
    for (const box of rows) { worst = Math.max(worst, box.top - cursor); cursor = Math.max(cursor, box.bottom); }
    return Math.round(Math.max(worst, Math.min(innerHeight, list.bottom) - cursor));
};

test("a far jump is drawn in the frame it lands in", async ({ page }) => {
    await mountLongInbox(page);
    for (const top of [15_000, 26_000, 4_000]) {
        // Read in the first animation frame after the jump, before anything is painted.
        await page.evaluate((top) => new Promise((resolve) => {
            window.scrollTo(0, top);
            requestAnimationFrame(() => { window.__firstFrame = document.querySelectorAll(".chat-list > .chat-row").length; resolve(); });
        }), top);
        // The rows were there in that first frame (none arrived after it), and they cover the screen.
        expect(await rowCount(page)).toBe(await page.evaluate(() => window.__firstFrame));
        const stretch = await page.evaluate(emptyStretch);
        expect(stretch).toBeLessThanOrEqual(16);
    }
});

test("the place in the list survives a browser that puts the page back at the top", async ({ page }) => {
    await mountLongInbox(page);
    // As iPhone Safari can: nothing restores the scroll position for us.
    await page.evaluate(() => { history.scrollRestoration = "manual"; });
    await scrollPage(page, 11_000);
    const target = page.locator('.chat-list > [data-list-key="inbox-chat-100"]');
    await target.scrollIntoViewIfNeeded();
    await scrollPage(page, await page.evaluate(() => Math.round(window.scrollY)));
    const place = { top: await rowTop(page, "inbox-chat-100"), scroll: await page.evaluate(() => Math.round(window.scrollY)), rows: await rowCount(page) };
    await target.locator(".chat-row-main").click();
    await expect(page.locator(".chat-room-title strong")).toHaveText("Friend number 100");
    // The page is at the top while the room is open, and again right after going back.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('[data-chat-screen="room"] [data-chat-list]').click();
    await expect(target).toBeVisible();
    await page.evaluate(async () => {
        window.scrollTo(0, 0);
        await window.__inbox.view.activate({ isCurrent: () => true }); // app.js re-enters the route on the way back
    });
    await expect.poll(() => rowTop(page, "inbox-chat-100")).toBe(place.top);
    expect(Math.abs(await page.evaluate(() => Math.round(window.scrollY)) - place.scroll)).toBeLessThanOrEqual(1);
    expect(await rowCount(page)).toBeGreaterThanOrEqual(place.rows);
    // A later visit that starts at the top draws the first rows only again.
    await page.evaluate(async () => {
        window.scrollTo(0, 0);
        await new Promise((resolve) => setTimeout(resolve, 2_100));
        await window.__inbox.view.activate({ isCurrent: () => true });
    });
    expect(await rowCount(page)).toBeLessThan(place.rows);
});

test("a list that gets shorter gives its room back", async ({ page }) => {
    await mountLongInbox(page);
    await scrollPage(page, 6_000);
    await expect.poll(() => rowCount(page)).toBeGreaterThan(60);
    await page.evaluate(async () => { window.__inbox.chats.length = 5; await window.__inbox.view.refresh(); });
    await expect(page.locator(".chat-list > .chat-row")).toHaveCount(5);
    const short = await page.evaluate(() => ({ padding: getComputedStyle(document.querySelector(".chat-list")).paddingBottom, last: document.querySelector(".chat-list > .chat-row:last-child").dataset.listKey }));
    expect(short).toEqual({ padding: "0px", last: "inbox-chat-4" });
    await page.evaluate(async () => { window.__inbox.chats.length = 0; await window.__inbox.view.refresh(); });
    await expect(page.locator(".chat-list > .chat-row")).toHaveCount(0);
    await expect(page.locator(".chat-list .chat-empty")).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".chat-list")).paddingBottom)).toBe("0px");
});

test("another account starts from its own first rows", async ({ page }) => {
    await mountLongInbox(page);
    await scrollPage(page, 12_000);
    await expect.poll(() => rowCount(page)).toBeGreaterThan(100);
    await page.evaluate(async () => {
        window.scrollTo(0, 0);
        window.__inbox.user = window.__inbox.users.second;
        await window.__inbox.view.activate({ isCurrent: () => true });
    });
    await expect(page.locator(".chat-list > .chat-row").first()).toHaveAttribute("data-list-key", "other-chat-0");
    // None of the first account's rows, and not the 100-odd rows it had drawn.
    expect(await page.locator('.chat-list > [data-list-key^="inbox-chat-"]').count()).toBe(0);
    expect(await rowCount(page)).toBeLessThanOrEqual(40);
    // Its 40 chats are all reachable, and then nothing is kept under the list.
    await scrollPage(page, 99_999);
    await expect(page.locator(".chat-list > .chat-row")).toHaveCount(40);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".chat-list")).paddingBottom)).toBe("0px");
});

test("rows drawn later are watched for presence and show their dot", async ({ page }) => {
    await mountLongInbox(page);
    const later = "inbox-chat-90";
    expect(await page.locator(`.chat-list > [data-list-key="${later}"]`).count()).toBe(0);
    await scrollPage(page, 9_500);
    const row = page.locator(`.chat-list > [data-list-key="${later}"]`);
    await expect(row).toHaveCount(1);
    await row.scrollIntoViewIfNeeded();
    await expect.poll(() => page.evaluate(() => window.__inbox.presence.watched)).toContain(later);
    // Rows far off screen are not watched.
    expect(await page.evaluate(() => window.__inbox.presence.watched)).not.toContain("inbox-chat-0");
    await expect(row.locator("[data-presence-dot]")).toBeHidden();
    await page.evaluate((id) => { window.__inbox.presence.active.add(id); window.__inbox.presence.listener(); }, later);
    await expect(row.locator("[data-presence-dot]")).toBeVisible();
});

test("a chat that arrives while a room is open: the list comes back at the same pixel", async ({ page }) => {
    await mountLongInbox(page);
    await scrollPage(page, 11_000);
    const target = page.locator('.chat-list > [data-list-key="inbox-chat-100"]');
    await target.scrollIntoViewIfNeeded();
    await scrollPage(page, await page.evaluate(() => Math.round(window.scrollY)));
    const place = { top: await rowTop(page, "inbox-chat-100"), scroll: await page.evaluate(() => Math.round(window.scrollY)) };
    const pitch = await page.evaluate(() => { const rows = document.querySelectorAll(".chat-list > .chat-row"); return Math.round(rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().top); });
    await target.locator(".chat-row-main").click();
    await expect(page.locator(".chat-room-title strong")).toHaveText("Friend number 100");
    // A message for a chat far down arrives: it moves above everything the reader had passed.
    await page.evaluate(() => {
        const chat = window.__inbox.chats.find((item) => item.id === "inbox-chat-260");
        Object.assign(chat, { last_message_at: new Date().toISOString(), last_message_body: "Just arrived" });
        window.__inbox.events.instance.emit({ id: "event-1", type: "message_created", chat_id: "inbox-chat-260" });
    });
    await expect.poll(() => page.evaluate(() => window.__inbox.view.store.state.chats[0].id)).toBe("inbox-chat-260");
    await page.locator('[data-chat-screen="room"] [data-chat-list]').click();
    await expect(target).toBeVisible();
    // Today's rule is "same pixel": the page is where it was, so the row that
    // was tapped sits one row lower. "Same row" (the tapped row back under the
    // finger) would be the better rule; this pins what the app does now.
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(place.scroll);
    // (The new row has not been on screen yet, so it still has its placeholder height, a few pixels off.)
    expect(Math.abs(await rowTop(page, "inbox-chat-100") - (place.top + pitch))).toBeLessThanOrEqual(6);
    await expect(page.locator(".chat-list > .chat-row").first()).toHaveAttribute("data-list-key", "inbox-chat-260");
});

// The same return, in the real app shell: the in-app Back button goes back in
// history, and app.js answers the popstate by re-entering the Chats route.
// `whileOpen` changes something while the room covers the list; `shift` is how
// far that moved the list down the page.
async function backFromRoomReturnsToPlace(page, { whileOpen = async () => {}, shift = 0 } = {}) {
    const source = moduleText("demo-api.js");
    // A long demo inbox: 120 more chats behind the demo's own.
    await page.route(moduleRoute("demo-api.js"), (route) => route.fulfill({ contentType: "text/javascript", body: source + withExports("demo-api.js", ["DemoAPI"], `
const longInboxGetChats = DemoAPI.prototype.getChats;
DemoAPI.prototype.getChats = function (...args) {
    if (!this.longInbox) {
        this.longInbox = true;
        const template = this.chats.find((chat) => chat.id === "chat-friends");
        for (let index = 0; index < 120; index++) {
            const at = new Date(Date.now() - (index + 3) * 3_600_000).toISOString();
            this.chats.push({ ...structuredClone(template), id: "long-chat-" + index, display_name: "Long group " + index, name: "Long group " + index,
                membership_id: "long-member-" + index, unread_count: 0, regular_unread_count: 0, last_message_at: at, updated_at: at });
        }
    }
    return longInboxGetChats.apply(this, args);
};`) }));
    // Registered before the app's own popstate listener, so the page is already
    // at the top when app.js hears of the traversal and re-enters the route.
    await page.addInitScript(() => {
        window.addEventListener("popstate", () => {
            if (window.__resetAtPopstate !== "armed") return;
            window.__resetAtPopstate = "done";
            window.scrollTo(0, 0);
        });
    });
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator(".chat-list > .chat-row").first()).toBeVisible();
    // As iPhone Safari can: the browser restores nothing, and the page is at the top when history goes back.
    await page.evaluate(() => { history.scrollRestoration = "manual"; window.__resetAtPopstate = "armed"; });
    await scrollPage(page, 7_500);
    const target = page.locator('.chat-list > [data-list-key="long-chat-70"]');
    await expect(target).toHaveCount(1);
    await target.scrollIntoViewIfNeeded();
    await scrollPage(page, await page.evaluate(() => Math.round(window.scrollY)));
    const place = { top: await rowTop(page, "long-chat-70"), scroll: await page.evaluate(() => Math.round(window.scrollY)), rows: await rowCount(page) };
    expect(place.scroll).toBeGreaterThan(3_000);
    await target.locator(".chat-row-main").click();
    await expect(page.locator('[data-chat-screen="room"]')).toBeVisible();
    await expect(page).toHaveURL(/chat=long-chat-70/);
    await page.evaluate(() => window.scrollTo(0, 0));
    await whileOpen(page);
    await page.locator('[data-chat-screen="room"] [data-chat-list]').click();
    await expect(page).not.toHaveURL(/chat=/);
    await expect(target).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__resetAtPopstate)).toBe("done");
    await expect.poll(() => rowTop(page, "long-chat-70")).toBe(place.top);
    expect(Math.abs(await page.evaluate(() => Math.round(window.scrollY)) - place.scroll - shift)).toBeLessThanOrEqual(1);
    expect(await rowCount(page)).toBeGreaterThanOrEqual(place.rows);
}

test("in the app, Back from a room returns to the place although the page was put back at the top", ({ page }) => backFromRoomReturnsToPlace(page));

// In the last four hours before a Memento streak breaks, an at-risk row's
// hourglass drains: its markup changes every few seconds, so the list redraws
// those rows when it comes back. A row above the screen keeps the height it was
// drawn at (a new element would fall back to content-visibility's placeholder,
// a few pixels taller, and push the place down by that for every row).
test("in the app, rows redrawn while a room is open keep their height: Back returns to the place", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-16T22:55:00") });
    const hourglass = () => page.locator('.chat-list > [data-list-key="long-chat-0"] .streak-hourglass clipPath').getAttribute("id");
    let before = null;
    await backFromRoomReturnsToPlace(page, { whileOpen: async () => { before = await hourglass(); await page.clock.fastForward(15_000); } });
    expect(before).toMatch(/^hourglass-\d+$/);
    expect(await hourglass()).not.toBe(before);
});

test("in the app, content above the list that grows while a room is open moves no row", async ({ page }) => {
    await backFromRoomReturnsToPlace(page, { shift: 150, whileOpen: (page) => page.evaluate(() => {
        const taller = document.createElement("div");
        taller.style.height = "150px";
        document.querySelector(".chat-list").before(taller);
    }) });
});

const pageOffsets = page => page.evaluate(() => window.__inbox.pages.map(row => row[2]));
const loadedIds = page => page.evaluate(() => window.__inbox.view.store.state.chats.map(chat => chat.id));
const scrollToLast = page => scrollPage(page, 999999);

test("server pages update requests and unread totals, survive refresh and stop on a short page", async ({ page }) => {
    await mountLongInbox(page, { paging: "normal" });
    expect(await pageOffsets(page)).toEqual([0]);
    await scrollToLast(page);
    await expect.poll(() => pageOffsets(page)).toEqual([0, 100]);
    await expect(page.locator("[data-open-requests]")).toBeVisible();
    await expect(page.locator('.chat-list [data-list-key="late-request"]')).toHaveCount(0);
    const expected = await page.evaluate(() => window.__inbox.chats.slice(0, 200).reduce((sum, item) => sum + (item.membership_status === "invited" ? 1 : item.unread_count), 0));
    expect(await page.evaluate(() => window.__inbox.unread.at(-1))).toBe(expected);
    await page.evaluate(async () => {
        const { chats, view } = window.__inbox;
        chats.unshift({ ...chats[0], id: "new-head", last_message_at: "2026-12-03T12:00:00Z" });
        await view.refresh();
    });
    expect(await loadedIds(page)).toContain("inbox-chat-199");
    await scrollToLast(page);
    await expect.poll(async () => (await loadedIds(page)).length).toBe(218);
    await scrollToLast(page);
    await expect(page.locator('.chat-list [data-list-key="inbox-chat-216"]')).toBeVisible();
    expect(new Set(await loadedIds(page)).size).toBe(218);
    await expect(page.locator("[data-more-chats]")).toBeHidden();
    expect(await pageOffsets(page)).toEqual([0, 100, 0, 100, 200, 201]);
    await page.evaluate(async () => {
        window.__inbox.chats.length = 3;
        await window.__inbox.view.refresh();
    });
    expect(await loadedIds(page)).toHaveLength(3);
    await expect(page.locator("[data-open-requests]")).toHaveCount(0);
});

for (const colorScheme of ["light", "dark"]) test("server pages retry once in " + colorScheme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await mountLongInbox(page, { paging: "retry" });
    await scrollToLast(page);
    const more = page.locator("[data-more-chats]");
    await expect(more).toHaveText("Try again");
    await scrollToLast(page);
    expect(await pageOffsets(page)).toEqual([0, 100]);
    await page.screenshot({ path: info.outputPath("chat-more-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    await more.evaluate(button => { button.click(); button.click(); });
    await expect.poll(async () => (await loadedIds(page)).length).toBe(200);
    expect(await pageOffsets(page)).toEqual([0, 100, 100]);
});

test("server pages cannot cross a user switch", async ({ page }) => {
    await mountLongInbox(page, { paging: "hold" });
    await scrollToLast(page);
    await page.waitForFunction(() => !!window.__inbox.resume);
    await page.evaluate(async () => {
        const state = window.__inbox;
        state.user = state.users.second;
        await state.view.activate({ isCurrent: () => true });
        state.resume();
    });
    await expect(page.locator('.chat-list [data-list-key="new-account"]')).toBeVisible();
    expect(await loadedIds(page)).toEqual(["new-account"]);
    await expect(page.locator("[data-open-requests]")).toHaveCount(0);
});

test("server pages keep the second page on quiet refresh and retire a removed head row", async ({ page }) => {
    await mountLongInbox(page, { paging: "normal" });
    await scrollToLast(page);
    await expect.poll(async () => (await loadedIds(page)).length).toBe(200);
    await page.evaluate(() => {
        const { chats, events } = window.__inbox;
        chats.splice(3, 1);
        events.instance.emit({ id: "quiet", type: "message_created", chat_id: "other" });
    });
    await expect.poll(() => pageOffsets(page)).toEqual([0, 100, 0]);
    expect(await loadedIds(page)).not.toContain("inbox-chat-3");
    expect(await loadedIds(page)).toContain("inbox-chat-199");
    await scrollToLast(page);
    await expect.poll(async () => (await loadedIds(page)).length).toBe(216);
    expect(await loadedIds(page)).toContain("inbox-chat-200");
});

test("server pages retain the room and its place on Back", async ({ page }) => {
    await mountLongInbox(page, { paging: "normal" });
    await scrollToLast(page);
    await expect.poll(async () => (await loadedIds(page)).length).toBe(200);
    const target = page.locator('.chat-list > [data-list-key="inbox-chat-101"]');
    await target.scrollIntoViewIfNeeded();
    await scrollPage(page, await page.evaluate(() => Math.round(window.scrollY)));
    const top = await rowTop(page, "inbox-chat-101");
    await target.locator(".chat-row-main").click();
    await expect(page.locator(".chat-room-title strong")).toHaveText("Friend number 101");
    await page.locator('[data-chat-screen="room"] [data-chat-list]').click();
    await expect(target).toBeVisible();
    await expect.poll(() => rowTop(page, "inbox-chat-101")).toBe(top);
    expect(await pageOffsets(page)).toEqual([0, 100]);
});

test("server pages discard a late page after the list shrinks", async ({ page }) => {
    await mountLongInbox(page, { paging: "hold" });
    await scrollToLast(page);
    await page.waitForFunction(() => !!window.__inbox.resume);
    await page.evaluate(async () => {
        const state = window.__inbox;
        state.chats.length = 2;
        await state.view.refresh();
        state.resume();
    });
    await expect(page.locator(".chat-list > .chat-row")).toHaveCount(2);
    expect(await loadedIds(page)).toEqual(["inbox-chat-0", "inbox-chat-1"]);
    await expect(page.locator("[data-open-requests]")).toHaveCount(0);
});

test("server pages reach accepted chats beyond an invitations-only first page", async ({ page }) => {
    await mountLongInbox(page, { paging: "requests" });
    await expect(page.locator("[data-open-requests]")).toBeVisible();
    await expect(page.locator('.chat-list > .chat-row').first()).toHaveAttribute("data-list-key", "inbox-chat-100");
    expect(await pageOffsets(page)).toEqual([0, 100]);
});

test("server pages drop a later request when its room denies access", async ({ page }) => {
    await mountLongInbox(page, { paging: "revoke" });
    await scrollToLast(page);
    await expect(page.locator("[data-open-requests]")).toBeVisible();
    await page.evaluate(() => {
        const { chats, events } = window.__inbox;
        chats.splice(102, 1);
        events.instance.emit({ id: "quiet", type: "message_created", chat_id: "late-request" });
    });
    await expect(page.locator("[data-open-requests]")).toHaveCount(0);
    await expect.poll(() => pageOffsets(page)).toEqual([0, 100, 0]);
    expect(await loadedIds(page)).not.toContain("late-request");
    await scrollToLast(page);
    await expect.poll(async () => (await loadedIds(page)).length).toBe(216);
    expect(await loadedIds(page)).toContain("inbox-chat-200");
});

test("server pages reuse a held page while an unchanged head refreshes", async ({ page }) => {
    await mountLongInbox(page, { paging: "hold" });
    await scrollToLast(page);
    await page.waitForFunction(() => !!window.__inbox.resume);
    await page.evaluate(async () => {
        const state = window.__inbox;
        await state.view.refresh();
        state.resume();
    });
    await expect.poll(async () => (await loadedIds(page)).length).toBe(200);
    expect(await pageOffsets(page)).toEqual([0, 100, 0]);
});

async function mountTwoPages(page, paging = "normal") {
    await mountLongInbox(page, { paging });
    await scrollToLast(page);
    await expect.poll(async () => (await loadedIds(page)).length).toBe(200);
}

for (const mode of ["refresh", "resync"]) test("a missed removal on page two is reconciled by " + mode, async ({ page }) => {
    await mountTwoPages(page);
    await page.evaluate(async mode => {
        const { chats, view, events } = window.__inbox;
        chats.splice(102, 1);
        if (mode === "refresh") await view.refresh();
        else events.instance.emit({ id: "missed", type: "resync" });
    }, mode);
    await expect(page.locator("[data-open-requests]")).toHaveCount(0, { timeout: 1800 });
    expect(await pageOffsets(page)).toEqual([0, 100, 0, 100]);
    expect(await loadedIds(page)).toContain("inbox-chat-200");
    expect(await page.evaluate(() => window.__inbox.unread.at(-1))).toBe(298);
    await scrollToLast(page);
    await expect.poll(async () => (await loadedIds(page)).length).toBe(216);
});

test("a hint for an unknown room retires its pending page", async ({ page }) => {
    await mountLongInbox(page, { paging: "hold" });
    await scrollToLast(page);
    await page.waitForFunction(() => !!window.__inbox.resume);
    await page.evaluate(() => {
        const { chats, events } = window.__inbox;
        chats.splice(102, 1);
        events.instance.emit({ id: "withdrawn", type: "message_created", chat_id: "late-request" });
    });
    await expect.poll(() => pageOffsets(page)).toEqual([0, 100, 0]);
    await page.evaluate(() => window.__inbox.resume());
    await expect.poll(async () => (await loadedIds(page)).length).toBe(200);
    expect(await loadedIds(page)).not.toContain("late-request");
    expect(await loadedIds(page)).toContain("inbox-chat-200");
});

test("promotions on both sides of the page boundary keep the displaced row", async ({ page }) => {
    await mountTwoPages(page);
    await page.evaluate(() => {
        const { chats, events } = window.__inbox;
        chats.unshift(...chats.splice(99, 2));
        events.instance.emit({ id: "promoted", type: "message_created", chat_id: "unknown" });
    });
    await expect.poll(() => pageOffsets(page)).toEqual([0, 100, 0]);
    expect(await loadedIds(page)).toContain("inbox-chat-98");
    await scrollToLast(page);
    await expect.poll(async () => (await loadedIds(page)).length).toBe(217);
});

test("declining a request beyond the first page cannot skip the next room", async ({ page }) => {
    await mountTwoPages(page);
    await page.locator("[data-open-requests]").click();
    await page.getByRole("button", { name: /^Decline / }).click({ timeout: 2500 });
    await expect.poll(() => pageOffsets(page)).toEqual([0, 100, 0]);
    await page.evaluate(() => {
        history.replaceState(null, "", "/app/?signin=1");
        return window.__inbox.view.activate({ isCurrent: () => true });
    });
    await scrollToLast(page);
    await expect.poll(async () => (await pageOffsets(page)).length).toBe(4);
    expect(await loadedIds(page)).toContain("inbox-chat-200");
});

test("a refused leave restores just its own row after another page arrived", async ({ page }) => {
    await mountLongInbox(page, { paging: "normal" });
    await page.locator('[data-list-key="inbox-chat-3"] .chat-row-main').click({button: "right"});
    await page.getByRole("button", { name: "Delete chat" }).click({ timeout: 2500 });
    await page.getByRole("button", { name: "Leave & Delete" }).click();
    await page.waitForFunction(() => !!window.rejectLeave);
    await scrollToLast(page);
    await expect.poll(async () => (await loadedIds(page)).length).toBeGreaterThan(180);
    await page.evaluate(() => window.rejectLeave());
    await expect(page.getByRole("dialog", { name: "Couldn't update chat" })).toBeVisible();
    expect(await loadedIds(page)).toContain("inbox-chat-3");
    expect(await loadedIds(page)).toContain("inbox-chat-150");
});

test("a later acceptance without a chat payload refreshes its exact room", async ({ page }) => {
    await mountTwoPages(page);
    await page.locator("[data-open-requests]").click();
    await page.getByRole("button", { name: /^Join / }).click();
    await expect.poll(() => page.evaluate(() => window.__inbox.view.store.state.chats.find(chat => chat.id === "late-request")?.membership_status)).toBe("accepted");
    expect(await pageOffsets(page)).toEqual([0, 100, 0]);
});

test("an interrupted refresh offers a retry from the last verified page", async ({ page }) => {
    await mountTwoPages(page, "repair-failure");
    await page.evaluate(() => window.__inbox.view.refresh());
    expect(await loadedIds(page)).toHaveLength(100);
    await expect(page.locator("[data-open-requests]")).toHaveCount(0);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.locator("[data-open-requests]")).toBeVisible();
    expect(await pageOffsets(page)).toEqual([0, 100, 0, 100, 100]);
});

test("a delayed range refresh cannot restore the prior account", async ({ page }) => {
    await mountTwoPages(page, "repair-hold");
    await page.evaluate(() => { window.repairDone = window.__inbox.view.refresh(); });
    await page.waitForFunction(() => !!window.__inbox.releaseRepair);
    await page.evaluate(async () => {
        const state = window.__inbox;
        state.user = state.users.second;
        await state.view.activate({ isCurrent: () => true });
        state.releaseRepair();
        await window.repairDone;
    });
    expect(await loadedIds(page)).toEqual(["new-account"]);
    await expect(page.locator("[data-open-requests]")).toHaveCount(0);
});
