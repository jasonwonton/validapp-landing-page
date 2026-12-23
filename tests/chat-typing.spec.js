import { expect, test } from "@playwright/test";

// Typing as iOS 1.6072 shows it: a capsule on the Chats row ("{name} is
// typing…", "{a} and {b} are typing…", "Several people are typing…",
// ChatInboxRowContent) and named in the room ("Maya is typing", "…and N
// more are typing", ChatRoomTypingIndicator), each gone 6 s after the last event.
async function openChats(page) {
    await page.addInitScript(() => {
        class FakeEventSource {
            static CLOSED = 2;
            constructor(url) { this.url = url; this.readyState = 1; this.listeners = {}; window.__chatEvents = this; }
            addEventListener(type, callback) { this.listeners[type] = callback; }
            close() { this.readyState = 2; }
            emit(payload) { this.listeners.chat?.({ data: JSON.stringify(payload), lastEventId: "" }); }
        }
        window.EventSource = FakeEventSource;
    });
    // Before the page: a clock installed under a running app reads 1970 for a moment.
    await page.clock.install({ time: new Date() });
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        DemoAPI.prototype.chatEventsURL = () => "/demo-chat-events";
    });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean(window.__chatEvents))).toBe(true);
}

const typing = (page, chatId, userId, started = true) => page.evaluate(({ chatId, userId, started }) => window.__chatEvents.emit({ type: started ? "typing_started" : "typing_stopped", chat_id: chatId, actor_user_id: userId }), { chatId, userId, started });
const row = (page, id) => page.locator(`.chat-list [data-list-key="${id}"]`);

test("a row says who is typing, two by name, then several, and stops", async ({ page }) => {
    await openChats(page);
    await typing(page, "chat-friends", "classmate-1");
    await expect(row(page, "chat-friends").locator(".chat-typing-capsule")).toHaveText("Maya is typing…");
    await typing(page, "chat-friends", "classmate-2");
    await expect(row(page, "chat-friends").locator(".chat-typing-capsule")).toHaveText("Maya and Noah are typing…");
    await typing(page, "chat-friends", "classmate-3");
    await expect(row(page, "chat-friends").locator(".chat-typing-capsule")).toHaveText("Several people are typing…");
    for (const id of ["classmate-1", "classmate-2", "classmate-3"]) await typing(page, "chat-friends", id, false);
    await expect(row(page, "chat-friends").locator(".chat-typing-capsule")).toHaveCount(0);
    await expect(row(page, "chat-friends").locator(".chat-status-line")).toBeVisible();
});

test("a 1:1 row names the other person; typing ends by itself after 6 s", async ({ page }) => {
    await openChats(page);
    await typing(page, "chat-noah", "classmate-2");
    await expect(row(page, "chat-noah").locator(".chat-typing-capsule")).toHaveText("Noah is typing…");
    await page.clock.runFor(6_100);
    await expect(row(page, "chat-noah").locator(".chat-typing-capsule")).toHaveCount(0);
});

test("the room names who is typing", async ({ page }) => {
    await openChats(page);
    await row(page, "chat-friends").locator(".chat-row-main").click();
    await expect(page.locator(".chat-room-title strong")).toHaveText("Weekend Crew");
    const indicator = page.locator(".chat-typing");
    await typing(page, "chat-friends", "classmate-1");
    await expect(indicator).toHaveText("Maya is typing");
    await typing(page, "chat-friends", "classmate-3");
    await expect(indicator).toHaveText("Ava and Maya are typing");
    await typing(page, "chat-friends", "classmate-2");
    await expect(indicator).toHaveText("Ava, Maya, and 1 more are typing");
    for (const id of ["classmate-1", "classmate-2", "classmate-3"]) await typing(page, "chat-friends", id, false);
    await expect(indicator).toBeHidden();
});

test("two people typing are named by id order, as on the iPhone, not by who came first", async ({ page }) => {
    await page.goto("/app/?signin=1");
    const text = await page.evaluate(async () => {
        const { typingPreviewText } = await import("/app/chat/inbox-status.js");
        const chat = { name: "Crew", member_previews: [{ user_id: "b-user", first_name: "Ava" }, { user_id: "a-user", first_name: "Maya" }] };
        return [typingPreviewText(chat, ["b-user", "a-user"]), typingPreviewText(chat, ["a-user", "b-user"])];
    });
    expect(text).toEqual(["Maya and Ava are typing…", "Maya and Ava are typing…"]);
});
