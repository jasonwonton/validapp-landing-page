import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Friends v2 room states as iOS 1.6072 draws them (ChatRoomComposerMode,
// ChatRoomFriendshipLine, ChatRoomHeldComposer, ChatRoomEndedComposer,
// FriendsCopy): unfriended, asked again, held, and messages left.
async function openNoah(page, fields, { failSend = null } = {}) {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async ({ fields, failSend }) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        window.friendCalls = [];
        window.roomFields = fields;
        const notPosted = fields.people_request === "requested";
        const getDaily = DemoAPI.prototype.getChatDailyRow;
        DemoAPI.prototype.getChatDailyRow = async function (...args) {
            const row = await getDaily.apply(this,args);
            if (row && args[1] === "chat-noah" && notPosted) row.viewer_has_shared = false;
            return row;
        };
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

for (const [theme,left] of [["light",2],["dark",1]]) test("pending text-only request restricts capture and restores after acceptance, "+theme, async ({page},info)=>{
    await page.emulateMedia({colorScheme:theme});
    await page.setViewportSize({width:theme==="light"?320:390,height:810});
    await page.addInitScript(() => {
        window.deviceRequests = 0;
        Object.defineProperty(navigator,"mediaDevices",{configurable:true,value:{
            getUserMedia:async()=>{window.deviceRequests++; throw new Error("Unexpected recording");},
        }});
        Object.defineProperty(window,"MediaRecorder",{configurable:true,value:class {static isTypeSupported(type){return type.startsWith("audio/mp4");}}});
    });
    await openNoah(page,{accepted_count:1,pending_count:1,people_request:"requested",people_request_messages_left:left});
    const input = page.locator(".chat-composer textarea");
    const camera = page.locator("[data-open-chat-media]");
    const voice = page.locator("[data-record-voice]");
    const memento = page.locator(".chat-memento-capture");
    await expect(input).toBeVisible();
    await expect(camera).toBeHidden({timeout:750});
    await expect(voice).toBeHidden();
    await expect(memento).toBeHidden();
    await expect(page.locator(".chat-composer [data-open-stickers]")).toBeVisible();
    await input.fill("Hi");
    expect((await input.boundingBox()).width).toBeGreaterThan(140);
    await expect(page.getByRole("button",{name:"Send message",exact:true})).toBeVisible();
    await page.screenshot({path:info.outputPath("request-"+theme+".png"),scale:"css",animations:"disabled"});
    await input.fill("");
    await input.blur();
    for (const button of [camera,voice,memento.locator("button")]) await button.evaluate(el=>el.click());
    await expect(page.locator("[data-chat-media-dialog],[data-memento-dialog]").filter({visible:true})).toHaveCount(0);
    expect(await page.evaluate(()=>window.deviceRequests)).toBe(0);
    await page.evaluate(async path=>{
        Object.assign(window.roomFields,{accepted_count:2,pending_count:0,people_request:null,people_request_messages_left:null});
        await (await import(path)).refresh();
    },modulePath("routes/chats.js"));
    await expect(camera).toBeVisible();
    await expect(voice).toBeVisible();
    await expect(memento).toBeVisible();
});
