import { expect, test } from "@playwright/test";

// The Chats tab draws only the leading rows of a long inbox and adds more as
// the list scrolls. Everything that reads the list must keep working for the
// chats that are not drawn yet.
const TOTAL = 300;

async function mountLongInbox(page, { search = "" } = {}) {
    await page.goto(`/app/?signin=1${search}`);
    await page.evaluate(async (total) => {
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
        const user = { id: "inbox-user", first_name: "Jules" };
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
            getChats: async () => ({ items: structuredClone(chats) }),
            getChat: async (_userId, chatId) => ({ chat: structuredClone(chats.find((chat) => chat.id === chatId)), members: [] }),
            getChatMessages: async (_userId, chatId) => ({ items: [message(chatId)], next_before_sequence: null, latest_sequence: 1 }),
            markChatRead: async () => ({}),
        };
        const root = document.createElement("div");
        root.id = "inbox-test-root";
        document.body.replaceChildren(root);
        const unread = [];
        const view = createChatsView({
            root, api, getUser: () => user,
            getConfig: () => ({ enable_chats: true, enable_web_chats: true, enable_chat_daily_ledger: false, enable_web_mementos: false, enable_web_calls: false }),
            showToast: () => {},
            onUnreadChange: (count) => unread.push(count),
        });
        window.__inbox = { view, chats, unread, events: FakeEventSource };
        await view.activate({ isCurrent: () => true });
    }, TOTAL);
    if (!search) await expect(page.locator(".chat-list > .chat-row").first()).toBeVisible();
}

const rowCount = (page) => page.locator(".chat-list > .chat-row").count();
const rowTop = (page, id) => page.evaluate((key) => Math.round(document.querySelector(`.chat-list > [data-list-key="${key}"]`).getBoundingClientRect().top), id);
// The page scrolls, as the app's Chats tab does.
const scrollPage = (page, top) => page.evaluate(async (value) => {
    window.scrollTo(0, value);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}, top);

test("a long inbox draws its first rows only, and totals still count every chat", async ({ page }) => {
    await mountLongInbox(page);
    const drawn = await rowCount(page);
    expect(drawn).toBeGreaterThanOrEqual(8);
    expect(drawn).toBeLessThan(60);
    // The tab badge counts all 300 chats, not the drawn ones.
    const expected = Array.from({ length: TOTAL }, (_, index) => index % 4).reduce((sum, value) => sum + value, 0);
    expect(await page.evaluate(() => window.__inbox.unread.at(-1))).toBe(expected);
    // The rows not drawn yet keep their room, so the page is as long as the full list.
    const metrics = await page.evaluate(() => ({ height: document.querySelector(".chat-list").getBoundingClientRect().height, row: document.querySelector(".chat-list > .chat-row").getBoundingClientRect().height }));
    expect(metrics.height).toBeGreaterThan(TOTAL * metrics.row);
});

test("scrolling adds rows without moving the ones on screen", async ({ page }) => {
    await mountLongInbox(page);
    const before = await rowCount(page);
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    // Stop where the last drawn rows are on screen, then let more arrive.
    const anchor = `inbox-chat-${before - 3}`;
    await page.evaluate((key) => document.querySelector(`[data-list-key="${key}"]`).scrollIntoView({ block: "start" }), anchor);
    const top = await rowTop(page, anchor);
    await expect.poll(() => rowCount(page)).toBeGreaterThan(before);
    expect(Math.abs(await rowTop(page, anchor) - top)).toBeLessThanOrEqual(1);
    // The room kept for undrawn rows is an estimate; it is corrected by a few pixels a row at most.
    expect(Math.abs(await page.evaluate(() => document.documentElement.scrollHeight) - height)).toBeLessThanOrEqual(TOTAL * 3);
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
    await scrollPage(page, 9_000);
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
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.dataset.openChat)).toBe(`inbox-chat-${before}`);
});
