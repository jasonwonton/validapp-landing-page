import { expect, test } from "@playwright/test";

// A Chats row's long-press menu as iOS 1.6072 draws it (ChatInboxRowMenu):
// Mark as unread / read, Mute / Unmute, Report, Block (a 1:1), Delete chat
// (a group: Leave group); a long press on touch, a right-click on desktop.
async function openChats(page, { failLeave = false } = {}) {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async (failLeave) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.demoCalls = [];
        const request = DemoAPI.prototype.request;
        DemoAPI.prototype.request = async function (path, options = {}) {
            const match = String(path).match(/\/chats\/([^/]+)\/unread\?timezone=/);
            if (match && options.method === "PUT") {
                window.demoCalls.push(["markChatUnread", match[1]]);
                const chat = this.chats.find((item) => item.id === match[1]);
                Object.assign(chat, { marked_unread: true, unread_count: Math.max(1, chat.unread_count || 0), regular_unread_count: Math.max(1, chat.regular_unread_count || 0) });
                return structuredClone(chat);
            }
            return request.call(this, path, options);
        };
        for (const name of ["markChatRead", "updateChatNotificationLevel", "leaveChat", "blockUser"]) {
            const original = DemoAPI.prototype[name];
            DemoAPI.prototype[name] = async function (...args) {
                window.demoCalls.push([name, ...structuredClone(args.slice(1))]);
                if (name === "leaveChat" && window.failLeave) { const { APIError } = await import("/app/api.js"); throw new APIError("Couldn't leave right now.", 409, { code: "chat_not_active", message: "Couldn't leave right now." }); }
                return original.apply(this, args);
            };
        }
        window.failLeave = failLeave;
    }, failLeave);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
}

const row = (page, id) => page.locator(`.chat-list [data-list-key="${id}"]`);
const menu = (page, title) => page.getByRole("dialog", { name: title });

async function longPress(page, id) {
    const box = await row(page, id).locator(".chat-row-main").boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await row(page, id).locator(".chat-row-main").evaluate((element, { x, y }) => {
        const init = { bubbles: true, cancelable: true, isPrimary: true, pointerId: 7, pointerType: "touch", button: 0, clientX: x, clientY: y };
        element.dispatchEvent(new PointerEvent("pointerdown", init));
    }, { x, y });
    await page.waitForTimeout(500);
    await row(page, id).locator(".chat-row-main").evaluate((element, { x, y }) => {
        const init = { bubbles: true, cancelable: true, isPrimary: true, pointerId: 7, pointerType: "touch", button: 0, clientX: x, clientY: y };
        element.dispatchEvent(new PointerEvent("pointerup", init));
        element.click();
    }, { x, y });
}

test("a right-click on a group opens its menu in iOS's order; Cancel opens nothing", async ({ page }) => {
    await openChats(page);
    await row(page, "chat-friends").locator(".chat-row-main").click({ button: "right" });
    const sheet = menu(page, "Weekend Crew");
    await expect(sheet.locator("[data-sheet-action]")).toHaveText(["Mark as read", "Mute", "Report", "Leave group"]);
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.locator('[data-chat-screen="list"]')).toBeVisible();
    expect(await page.evaluate(() => window.demoCalls)).toEqual([]);
});

test("a long press on a 1:1 opens its menu with Block and Delete chat, and never opens the room", async ({ page }) => {
    await openChats(page);
    await longPress(page, "chat-noah");
    const sheet = menu(page, "Noah Williams");
    await expect(sheet.locator("[data-sheet-action]")).toHaveText(["Mark as unread", "Mute", "Report", "Block", "Delete chat"]);
    for (const box of await sheet.locator("[data-sheet-action]").evaluateAll((rows) => rows.map((item) => item.getBoundingClientRect().height))) expect(box).toBeGreaterThanOrEqual(44);
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator('[data-chat-screen="list"]')).toBeVisible();
    await expect(page.locator('[data-chat-screen="room"]')).toBeHidden();
});

test("Mark as unread shows one unread at once; Mark as read clears it", async ({ page }) => {
    await openChats(page);
    const noah = row(page, "chat-noah");
    await expect(noah.locator(".chat-unread")).toHaveCount(0);
    await noah.locator(".chat-row-main").click({ button: "right" });
    await menu(page, "Noah Williams").getByRole("button", { name: "Mark as unread" }).click();
    await expect(noah.locator(".chat-unread")).toHaveText("1");
    await noah.locator(".chat-row-main").click({ button: "right" });
    await menu(page, "Noah Williams").getByRole("button", { name: "Mark as read" }).click();
    await expect(noah.locator(".chat-unread")).toHaveCount(0);
    const calls = await page.evaluate(() => window.demoCalls.map(([name, id]) => [name, id]));
    expect(calls).toEqual([["markChatUnread", "chat-noah"], ["markChatRead", "chat-noah"]]);
});

test("Mute then Unmute", async ({ page }) => {
    await openChats(page);
    const noah = row(page, "chat-noah");
    await noah.locator(".chat-row-main").click({ button: "right" });
    await menu(page, "Noah Williams").getByRole("button", { name: "Mute" }).click();
    await expect.poll(() => page.evaluate(() => window.demoCalls)).toEqual([["updateChatNotificationLevel", "chat-noah", "muted"]]);
    await noah.locator(".chat-row-main").click({ button: "right" });
    await menu(page, "Noah Williams").getByRole("button", { name: "Unmute" }).click();
    await expect.poll(() => page.evaluate(() => window.demoCalls.at(-1))).toEqual(["updateChatNotificationLevel", "chat-noah", "all"]);
});

test("Delete chat confirms in the sheet with Chat details' words, then the row goes", async ({ page }) => {
    await openChats(page);
    await row(page, "chat-noah").locator(".chat-row-main").click({ button: "right" });
    await menu(page, "Noah Williams").getByRole("button", { name: "Delete chat" }).click();
    const confirm = menu(page, "Leave & delete this chat?");
    await expect(confirm).toContainText("This removes the chat from your Chats. Other people keep their copy.");
    await confirm.getByRole("button", { name: "Leave & Delete" }).click();
    await expect(row(page, "chat-noah")).toHaveCount(0);
    expect(await page.evaluate(() => window.demoCalls)).toEqual([["leaveChat", "chat-noah"]]);
});

test("Leave group says the group's words; a refused leave puts the row back and says why", async ({ page }) => {
    await openChats(page, { failLeave: true });
    await row(page, "chat-friends").locator(".chat-row-main").click({ button: "right" });
    await menu(page, "Weekend Crew").getByRole("button", { name: "Leave group" }).click();
    const confirm = menu(page, "Leave this group?");
    await expect(confirm).toContainText("It leaves your Chats and you stop getting its messages. Everyone else stays in it.");
    await confirm.getByRole("button", { name: "Leave Group" }).click();
    const alert = page.getByRole("dialog", { name: "Couldn't update chat" });
    await expect(alert).toContainText("Couldn't leave right now.");
    await expect(row(page, "chat-friends")).toHaveCount(1);
});

test("Block on a 1:1 confirms, blocks and drops the row", async ({ page }) => {
    await openChats(page);
    await row(page, "chat-noah").locator(".chat-row-main").click({ button: "right" });
    await menu(page, "Noah Williams").getByRole("button", { name: "Block" }).click();
    const confirm = page.getByRole("dialog", { name: /^Block .+\?$/ });
    await confirm.getByRole("button", { name: "Block" }).click();
    await expect(row(page, "chat-noah")).toHaveCount(0);
    expect((await page.evaluate(() => window.demoCalls))[0][0]).toBe("blockUser");
});

test("an invitation row has no menu", async ({ page }) => {
    await openChats(page);
    await row(page, "chat-invite").locator(".chat-row-main").click({ button: "right" });
    await page.waitForTimeout(300);
    await expect(page.locator("dialog.chat-row-menu")).toHaveCount(0);
});
