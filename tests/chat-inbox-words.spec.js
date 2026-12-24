import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Chats list lines in the iPhone's words (ChatInboxRowModel.status).

test("a request you sent reads Requested with a clock, and a new friend's empty chat Say hi", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats");
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const { getChats } = DemoAPI.prototype;
        DemoAPI.prototype.getChats = async function (...args) {
            const answer = await getChats.apply(this, args);
            const noah = answer.items.find((chat) => chat.id === "chat-noah");
            const pair = { ...noah, unread_count: 0, regular_unread_count: 0, unopened_view_once_count: 0, next_view_once_room_sequence: null, unacknowledged_missed_call_id: null, last_message_body: null, last_message_kind: null, last_regular_message_kind: null, last_regular_message_body: null };
            answer.items = [
                { ...pair, id: "chat-asked", display_name: "Priya Shah", pair_display_name: "Priya Shah", accepted_count: 1, pending_count: 1 },
                { ...pair, id: "chat-new", display_name: "Sam Lee", pair_display_name: "Sam Lee", accepted_count: 2, pending_count: 0 },
            ];
            return answer;
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const line = (id) => page.locator(`.chat-row[data-list-key="${id}"] .chat-status-line`);
    await expect(line("chat-asked").locator(".chat-status-visual")).toHaveText("Requested");
    await expect(line("chat-asked").locator('[data-ui-icon="clock"]')).toBeVisible();
    await expect(line("chat-asked").locator(".visually-hidden")).toHaveText("Requested. Waiting for Priya to accept.");
    await expect(line("chat-new")).toHaveText("Say hi 👋");
});
