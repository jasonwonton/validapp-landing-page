import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// "History cleared" and "2 unread · Open chat" in the chat list
// (ChatInboxRowModel.status on iPhone), and in a room with nothing left.

const row = (page, id) => page.locator(`.chat-list .chat-row:has([data-open-chat="${id}"])`);

async function openChats(page) {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const list = DemoAPI.prototype.getChats;
        DemoAPI.prototype.getChats = async function (...args) {
            // Texts only: a Memento never clears.
            this.chatMessages["chat-noah"] = this.chatMessages["chat-noah"].filter(message => message.kind === "text");
            return list.apply(this, args);
        };
        // "Clear after leaving": the leaving receipt clears what everyone has seen.
        DemoAPI.prototype.recordChatHistoryViews = async function (_userId, chatId, _sequences, ended) {
            if (chatId !== "chat-noah" || !ended) return { ok: true, history_changed: false };
            for (const message of this.chatMessages[chatId]) message.history_cleared_at = new Date().toISOString();
            return { ok: true, history_changed: true };
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(row(page, "chat-noah")).toBeVisible();
}

test("a chat that clears after leaving reads History cleared in the list and in the room", async ({ page }) => {
    await openChats(page);
    await expect(row(page, "chat-noah").locator(".chat-status-line")).toContainText("Opened");
    await row(page, "chat-noah").locator("[data-open-chat]").click();
    await expect(page.locator("[data-message-id=msg-n3]")).toBeVisible();
    await page.getByRole("button", { name: "Back to chats" }).click();
    const status = row(page, "chat-noah").locator(".chat-status-line");
    await expect(status).toHaveText("History cleared");
    await expect(status).toHaveClass(/plain/);

    await row(page, "chat-noah").locator("[data-open-chat]").click();
    const empty = page.locator(".chat-room-empty");
    await expect(empty.locator("strong")).toHaveText("History cleared");
    await expect(empty).toContainText("You’re still in the chat. Send a message to keep talking.");
});

test("a cleared chat with unread messages says how many", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("valid:chat-history-cleared:v1:demo-user",
        JSON.stringify({ "chat-friends": { at: Date.now(), due: [] } })));
    await openChats(page);
    await expect(row(page, "chat-friends").locator(".chat-status-line")).toHaveText("2 unread · Open chat");
    await expect(row(page, "chat-friends").locator(".chat-unread")).toHaveText("2");
    // Another chat's row is untouched.
    await expect(row(page, "chat-noah").locator(".chat-status-line")).toContainText("Opened");
});
