import { expect, test } from "@playwright/test";

// A chat with someone who isn't a friend yet, as iOS 1.6072 does it
// (ChatDraftView, ChatDraftModel, NewChatOpener): New Chat with one person
// asks GET /direct-chats first; a draft creates nothing until the first send,
// which goes with the request (POST /chats initial_message).
async function openChats(page, preview, { failSend = null } = {}) {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async ({ preview, failSend }) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        window.draftCalls = [];
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) { return { ...(await getConfig.apply(this, args)), friends_enabled: true }; };
        const request = DemoAPI.prototype.request;
        DemoAPI.prototype.request = async function (path, options = {}) {
            window.__demo = this;
            const url = String(path);
            if (url.includes("/direct-chats/")) { window.draftCalls.push(["preview", url.split("/").pop()]); return preview; }
            if (url.endsWith("/chats") && options.method === "POST") {
                const body = JSON.parse(options.body);
                window.draftCalls.push(["create", body]);
                if (failSend) throw new APIError(failSend.message, failSend.status, failSend);
                const chat = { id: "chat-draft-new", display_name: "Sofia Kim", name: null, status: "active", membership_status: "accepted", role: "owner", accepted_count: 1, pending_count: 1,
                    owner_user_id: "demo-user", member_previews: [], notification_level: "all", unread_count: 0, last_room_sequence: 1, last_read_sequence: 1, people_request: "requested",
                    created_at: new Date().toISOString(), updated_at: new Date().toISOString(), last_message_at: new Date().toISOString() };
                this.chats.unshift(chat);
                this.chatMessages[chat.id] = [{ id: "m-first", client_request_id: body.initial_message.client_request_id, chat_id: chat.id, room_sequence: 1, sender_user_id: "demo-user", sender_first_name: "Jules", kind: "text", body: body.initial_message.body, status: "active", viewer_is_sender: true, reaction_count: 0, reaction_summary: {}, created_at: new Date().toISOString() }];
                return structuredClone(chat);
            }
            if (url.endsWith("/people/requests") && options.method === "POST") {
                window.draftCalls.push(["request", JSON.parse(options.body)]);
                const chat = { id: "chat-held", display_name: "Sofia Kim", name: null, status: "pending", membership_status: "accepted", role: "owner", accepted_count: 1, pending_count: 1, owner_user_id: "demo-user", member_previews: [], notification_level: "all", unread_count: 0, last_room_sequence: 0, last_read_sequence: 0, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
                this.chats.unshift(chat); this.chatMessages[chat.id] = [];
                return { relation: "requested", chat_id: "chat-held" };
            }
            return request.call(this, path, options);
        };
    }, { preview, failSend });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
    await page.getByRole("button", { name: "New chat" }).click();
    await page.getByRole("button", { name: /Sofia Kim/ }).click();
    await page.locator(".chat-create-bar .chat-create-start, .chat-create-bar [data-create-send], .chat-create-bar button").first().click();
}

const draft = (page) => page.locator('[data-chat-screen="draft"]');

test("a person who isn't a friend opens a draft: Say hi, the note, and nothing is created until the first send", async ({ page }) => {
    await openChats(page, { state: "message" });
    await expect(draft(page)).toBeVisible();
    await expect(draft(page).locator("[data-draft-title]")).toHaveText("Sofia Kim");
    await expect(draft(page).locator("[data-draft-headline]")).toHaveText("Say hi to Sofia");
    await expect(draft(page)).toContainText("Sofia will see this when they accept.");
    const send = draft(page).getByRole("button", { name: "Send" });
    await expect(send).toBeDisabled();
    expect((await page.evaluate(() => window.draftCalls)).map(([kind]) => kind)).toEqual(["preview"]);
    await draft(page).getByPlaceholder("Send a chat").fill("hey! it's jules from bio");
    await send.click();
    await expect(page.locator(".chat-room-title strong")).toHaveText("Sofia Kim");
    await expect(page.locator(".chat-message.mine")).toContainText("hey! it's jules from bio");
    const create = (await page.evaluate(() => window.draftCalls)).find(([kind]) => kind === "create")[1];
    expect(create).toMatchObject({ member_user_ids: ["classmate-5"], created_from: "new_chat_draft", initial_message: { body: "hey! it's jules from bio" } });
    expect(create.initial_message.client_request_id).toBeTruthy();
});

test("request only: Add {name} to chat, then Send friend request opens the held room", async ({ page }) => {
    await openChats(page, { state: "request_only" });
    await expect(draft(page).locator("[data-draft-headline]")).toHaveText("Add Sofia to chat");
    await expect(draft(page)).toContainText("You can message Sofia once they accept.");
    await expect(draft(page).getByPlaceholder("Send a chat")).toHaveCount(0);
    await draft(page).getByRole("button", { name: "Send friend request" }).click();
    await expect(page.locator('[data-chat-screen="room"]')).toBeVisible();
    expect((await page.evaluate(() => window.draftCalls)).map(([kind]) => kind)).toEqual(["preview", "request"]);
});

test("a send the server holds turns the draft into a request, the text kept", async ({ page }) => {
    await openChats(page, { state: "message" }, { failSend: { status: 403, code: "chat_awaiting_acceptance", message: "Sofia needs to accept first." } });
    await draft(page).getByPlaceholder("Send a chat").fill("hi");
    await draft(page).getByRole("button", { name: "Send" }).click();
    await expect(draft(page).locator("[data-draft-headline]")).toHaveText("Add Sofia to chat");
    await expect(draft(page).getByRole("alert")).toContainText("Sofia needs to accept first.");
    await expect(draft(page).getByRole("button", { name: "Send friend request" })).toBeVisible();
});

test("an existing room opens as it is", async ({ page }) => {
    await openChats(page, { state: "open", chat_id: "chat-noah" });
    await expect(page.locator(".chat-room-title strong")).toHaveText("Noah Williams");
});

test("unreachable: the server's sentence, no draft", async ({ page }) => {
    await openChats(page, { state: "unavailable", message: "You can only chat with people you know." });
    await expect(page.getByText("You can only chat with people you know.")).toBeVisible();
    await expect(draft(page)).toBeHidden();
});

test("a draft and its typed text never outlive the account", async ({ page }) => {
    await openChats(page, { state: "message" });
    await draft(page).getByPlaceholder("Send a chat").fill("my private words");
    await page.evaluate(() => {
        window.__demo.user = { ...window.__demo.user, id: "second-account" };
        history.pushState({ validApp: true, panel: "chats" }, "", "/app/?demo=1&tab=chats");
        window.dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
    });
    await expect(draft(page)).toBeHidden();
    await expect(page.locator(".chat-draft-body textarea")).toHaveCount(0);
});
