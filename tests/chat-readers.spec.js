import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const sheet = page => page.getByRole("dialog", { name: "Read receipts" });
const done = page => sheet(page).getByRole("button", { name: "Done" }).click();
async function openReaders(page) {
    const item = page.locator('[data-message-id="msg-n3"]');
    await item.getByRole("button", { name: "Message actions" }).click();
    await item.getByRole("button", { name: "Read receipts", exact: true }).click();
}
async function room(page, mode = "ok") {
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    await page.evaluate(async ({ path, mode }) => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype;
        const detail = api.getChat;
        const messages = api.getChatMessages;
        if (mode === "latest") api.getChatMessages = function (...args) {
            const last = this.chatMessages["chat-noah"].find(item => item.id === "msg-n5");
            Object.assign(last, { view_once: false, kind: "text", body: "Are you coming?" });
            return messages.apply(this, args);
        };
        if (mode === "live") {
            window.EventSource = class extends EventTarget { constructor() { super(); window.stream = this; } close() {} };
            api.chatEventsURL = () => "/fixture";
        }
        if (mode === "live") api.getChatMessages = function (...args) {
            window.api = this;
            Object.assign(this.chatMessages["chat-noah"].at(-1), { view_once_consumed: false, view_once_opened_count: 0, view_once_opened_by: [], view_once_opened_at: null });
            return messages.apply(this, args);
        };
        api.getBlockedUsers = async () => {
            if (mode === "offline") throw new Error("offline");
            return [{ user_id: "blocked" }];
        };
        api.getChat = async function (...args) {
            const result = await detail.apply(this, args);
            if (args[1] !== "chat-noah") return result;
            result.members.push(
                { user_id: "classmate-1", first_name: "Maya", last_name: "Chen", status: "accepted", last_read_sequence: 3, profile_picture_url: "/assets/app/anonymous.webp" },
                { user_id: "waiting", first_name: "Pending", status: "invited", last_read_sequence: 3 },
                { user_id: "blocked", first_name: "Hidden", status: "accepted", last_read_sequence: 3, profile_picture_url: "/assets/blocked.jpg" },
                { user_id: "local", first_name: "Roomblocked", status: "accepted", last_read_sequence: 3, is_blocked_by_viewer: true },
                { user_id: "unread", first_name: "Unseen", status: "accepted", last_read_sequence: 2 },
            );
            if (mode === "latest") for (const member of result.members) {
                if (member.last_read_sequence >= 3) member.last_read_sequence = 5;
            }
            if (mode === "live") result.members.find(member => member.user_id === "classmate-2").last_read_sequence = 5;
            if (mode === "many") result.members.push(...Array.from({ length: 35 }, (_, index) => ({
                user_id: "classmate-extra-" + index, first_name: "Reader " + index, status: "accepted", last_read_sequence: 3,
            })));
            return result;
        };
    }, { path: modulePath("demo-api.js"), mode });
    await page.getByRole("button", { name: /^sign in$/i }).click();
}

for (const colorScheme of ["light","dark"]) test("seen readers count only eligible people and open a profile in " + colorScheme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await room(page);
    await openReaders(page);
    const list = sheet(page);
    await expect(list).toContainText("Seen by 2", { timeout: 1800 });
    await expect(list).not.toContainText(/Hidden|Pending|Unseen|Jules|Roomblocked/);
    const row = list.getByRole("button", { name: /Maya Chen/ });
    await expect.poll(() => row.locator("img").evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await page.screenshot({ path: info.outputPath("readers-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    await row.click();
    await expect(list).toBeHidden();
    await expect(page.locator("#classmateProfileDialog")).toContainText("Maya");
});

test("unavailable block data cannot expose names", async ({ page }) => {
    await room(page, "offline");
    await expect(page.locator('[data-message-id="msg-n5"]')).toBeVisible();
    await expect(page.locator(".chat-status-avatar")).toHaveCount(0);
    await page.locator('[data-message-id="msg-n3"]').getByRole("button", { name: "Message actions" }).click();
    await expect(page.getByRole("button", { name: "Read receipts", exact: true })).toHaveCount(0);
});

test("a later block dismisses a visible reader sheet", async ({ page }) => {
    await room(page);
    await openReaders(page);
    await expect(sheet(page)).toContainText("Maya Chen");
    await page.evaluate(() => dispatchEvent(new CustomEvent("valid:block-change", {
        detail: { viewerId: "demo-user", personId: "classmate-1", blocked: true },
    })));
    await expect(sheet(page)).toHaveCount(0);
});

test("the last reader in a large group stays reachable on a short phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 480 });
    await room(page, "many");
    await openReaders(page);
    await expect(sheet(page)).toContainText("Seen by 37");
    const reader = sheet(page).getByRole("button", { name: "Reader 34, seen" });
    await reader.scrollIntoViewIfNeeded();
    await expect(reader).toBeInViewport();
    await done(page);
    await expect(sheet(page)).toHaveCount(0);
});

const seen = page => page.locator('[data-view-readers="msg-n5"]');
for (const theme of ["light", "dark"]) test("photos of who saw the last message exclude blocks and open the list in " + theme, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await room(page, "latest");
    await expect(seen(page)).toHaveAccessibleName("Seen by 2 people: Noah Williams, Maya Chen");
    await expect(seen(page).locator(".chat-status-avatar")).toHaveCount(2);
    await expect(seen(page)).toHaveCSS("height", "18px");
    await page.screenshot({ path: `artifacts/room/seen-${theme}.png`, scale: "css" });
    await page.evaluate(() => dispatchEvent(new CustomEvent("valid:block-change", {
        detail: { viewerId: "demo-user", personId: "classmate-1", blocked: true },
    })));
    await expect(seen(page)).toHaveAccessibleName("Seen by Noah Williams");
    await seen(page).click();
    await expect(sheet(page)).toContainText("Seen by 1");
    await expect(sheet(page)).not.toContainText("Maya");
});

test("a read or an open that arrives live updates the photos in place", async ({ page }) => {
    await room(page, "live");
    await expect(seen(page)).toHaveAccessibleName("Seen by Noah Williams");
    const send = event => page.evaluate(event => stream.dispatchEvent(new MessageEvent("chat", { data: JSON.stringify({ chat_id: "chat-noah", ...event }) })), event);
    await send({ type: "read_advanced", actor_user_id: "classmate-1", read_through_sequence: 5 });
    await expect(seen(page)).toHaveAccessibleName("Seen by 2 people: Noah Williams, Maya Chen");
    await send({ type: "read_advanced", actor_user_id: "blocked", read_through_sequence: 5 });
    await expect(seen(page).locator(".chat-status-avatar")).toHaveCount(2);
    await page.evaluate(() => { api.chatMessages["chat-noah"].at(-1).view_once_opened_count = 1; });
    await send({ type: "message_media_viewed", actor_user_id: "classmate-2", message_id: "msg-n5" });
    await expect(page.getByRole("group", { name: "Opened by Noah Williams" })).toContainText("Opened 0 sec. ago");
});
