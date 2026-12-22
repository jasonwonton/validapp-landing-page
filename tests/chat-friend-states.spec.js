import { expect, test } from "@playwright/test";

// Friends v2 room states as iOS 1.6072 draws them (ChatRoomComposerMode,
// ChatRoomFriendshipLine, ChatRoomHeldComposer, ChatRoomEndedComposer,
// FriendsCopy): unfriended, asked again, held, and messages left.
async function openNoah(page, fields, { failSend = null } = {}) {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async ({ fields, failSend }) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        window.friendCalls = [];
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...a) { return { ...(await getConfig.apply(this, a)), friends_enabled: true }; };
        const patch = (chat) => (chat?.id === "chat-noah" ? Object.assign(chat, fields) : chat);
        const getChats = DemoAPI.prototype.getChats;
        DemoAPI.prototype.getChats = async function (...a) { const r = await getChats.apply(this, a); r.items.forEach(patch); return r; };
        const getChat = DemoAPI.prototype.getChat;
        DemoAPI.prototype.getChat = async function (...a) { const r = await getChat.apply(this, a); patch(r.chat || r); return r; };
        const request = DemoAPI.prototype.request;
        DemoAPI.prototype.request = async function (path, o = {}) {
            if (/\/people\/requests\/[^/]+\/accept/.test(String(path))) { window.friendCalls.push(["accept", String(path).split("/")[5]]); return { relation: "added", chat_id: "chat-noah" }; }
            return request.call(this, path, o);
        };
        const send = DemoAPI.prototype.sendChatMessage;
        DemoAPI.prototype.sendChatMessage = async function (...a) {
            if (failSend) throw new APIError(failSend.message, failSend.status, failSend);
            return send.apply(this, a);
        };
    }, { fields, failSend });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).first().click();
    await expect(page.locator(".chat-room-title strong")).toHaveText("Noah Williams");
}

const line = (page) => page.locator(".chat-friendship-line");

test("unfriended: the composer stays with the line; a message makes it Waiting", async ({ page }) => {
    await openNoah(page, { friendship: "ended" });
    await expect(line(page)).toHaveText("You're no longer friends. A message asks Noah to follow you back.");
    await expect(page.locator(".chat-composer textarea")).toBeVisible();
    await page.locator(".chat-composer textarea").fill("hey");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(line(page)).toHaveText("Waiting for Noah to follow you back");
});

test("unfriended and they asked again: Follow back in place of the composer", async ({ page }) => {
    await openNoah(page, { friendship: "ended", friend_request: "incoming" });
    const card = page.locator(".chat-ended-composer");
    await expect(card).toContainText("You're no longer friends");
    await expect(card).toContainText("Noah wants to be friends again. Follow back to message each other.");
    await expect(page.locator(".chat-composer")).toBeHidden();
    await card.getByRole("button", { name: "Follow back" }).click();
    await expect(page.locator(".chat-composer textarea")).toBeVisible();
    expect((await page.evaluate(() => window.friendCalls)).map(([kind]) => kind)).toEqual(["accept"]);
});

test("a held request: the lock line in place of the composer", async ({ page }) => {
    await openNoah(page, { accepted_count: 1, pending_count: 1, people_request: "requested", people_request_messages_held: true });
    await expect(page.locator(".chat-held-composer")).toHaveText("You can message Noah once they accept.");
    await expect(page.locator(".chat-composer")).toBeHidden();
});

test("messages left until they accept", async ({ page }) => {
    await openNoah(page, { accepted_count: 1, pending_count: 1, people_request: "requested", people_request_messages_left: 2 });
    await expect(line(page)).toHaveText("2 more messages until Noah accepts");
    await expect(page.locator(".chat-composer textarea")).toBeVisible();
});

test("friendship_ended on a send marks the room unfriended", async ({ page }) => {
    await openNoah(page, {}, { failSend: { status: 409, code: "friendship_ended", message: "You're no longer friends." } });
    await page.locator(".chat-composer textarea").fill("hi");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(line(page)).toHaveText("You're no longer friends. A message asks Noah to follow you back.");
});

test("a failed Follow back says it as the iPhone's room does", async ({ page }) => {
    await openNoah(page, { friendship: "ended", friend_request: "incoming" });
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const request = DemoAPI.prototype.request;
        DemoAPI.prototype.request = async function (path, o = {}) {
            if (/\/people\/requests\/[^/]+\/accept/.test(String(path))) { const error = new Error("x"); error.status = 503; throw error; }
            return request.call(this, path, o);
        };
    });
    await page.locator(".chat-ended-composer").getByRole("button", { name: "Follow back" }).click();
    const alert = page.getByRole("dialog", { name: "Couldn't update chat" });
    await expect(alert).toBeVisible();
    await expect(page.locator(".chat-ended-composer")).toBeVisible();
});
