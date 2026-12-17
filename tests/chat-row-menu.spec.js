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

test("an invitation has no menu: it waits in Requests, not as a row", async ({ page }) => {
    await openChats(page);
    await expect(row(page, "chat-invite")).toHaveCount(0);
    await expect(page.locator("[data-open-requests]")).toBeVisible();
    await page.locator("[data-open-requests]").click({ button: "right" });
    await page.waitForTimeout(300);
    await expect(page.locator("dialog.chat-row-menu")).toHaveCount(0);
});
    await page.waitForTimeout(300);
    await expect(page.locator("dialog.chat-row-menu")).toHaveCount(0);
});

// An answer that arrives after the account changed belongs to nobody on
// screen: no patch, no undo, no alert (review of #124).
async function holdAndSwitch(page, method) {
    await page.evaluate((method) => {
        window.__held = null;
        return import("/app/demo-api.js").then(({ DemoAPI }) => {
            const { APIError } = window.__apiModule || {};
            const original = DemoAPI.prototype[method];
            const request = DemoAPI.prototype.request;
            const hold = function () {
                window.__demo = this;
                return new Promise((_, reject) => { window.__held = () => reject(Object.assign(new Error("Couldn't update right now."), { status: 409, detail: { message: "Couldn't update right now." } })); });
            };
            if (method === "unread") DemoAPI.prototype.request = function (path, options = {}) { return String(path).includes("/unread") ? hold.call(this) : request.call(this, path, options); };
            else DemoAPI.prototype[method] = hold;
            const getChats = DemoAPI.prototype.getChats;
            DemoAPI.prototype.getChats = async function (...args) { return this.user?.id === "second-account" ? { items: [] } : getChats.apply(this, args); };
            void original;
        });
    }, method);
}

async function switchAccount(page) {
    await expect.poll(() => page.evaluate(() => typeof window.__held === "function")).toBe(true);
    await page.evaluate(() => { window.__demo.user = { ...window.__demo.user, id: "second-account", first_name: "Robin" }; });
    // The tab activates again for the next account (resetForUser), then A's answer arrives.
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator(".chat-list .chat-row")).toHaveCount(0);
    await page.evaluate(() => window.__held());
    await page.waitForTimeout(400);
    await expect(page.locator(".chat-list .chat-row")).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "Couldn't update chat" })).toHaveCount(0);
}

for (const [label, method, rowName] of [["Mark as unread", "unread", "Mark as unread"], ["Mute", "updateChatNotificationLevel", "Mute"], ["Delete chat", "leaveChat", "Delete chat"]]) {
    test(`a failing ${label} answered after an account switch leaves the next account's list alone`, async ({ page }) => {
        await openChats(page);
        await holdAndSwitch(page, method);
        await row(page, "chat-noah").locator(".chat-row-main").click({ button: "right" });
        await menu(page, "Noah Williams").getByRole("button", { name: rowName }).click();
        if (method === "leaveChat") await menu(page, "Leave & delete this chat?").getByRole("button", { name: "Leave & Delete" }).click();
        await switchAccount(page);
    });
}

test("an open row menu goes with the account", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const getChats = DemoAPI.prototype.getChats;
        DemoAPI.prototype.getChats = async function (...args) { window.__demo = this; return this.user?.id === "second-account" ? { items: [] } : getChats.apply(this, args); };
    });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await row(page, "chat-noah").locator(".chat-row-main").click({ button: "right" });
    await expect(menu(page, "Noah Williams")).toBeVisible();
    // The next account reaches Chats (its activation resets the view).
    await page.evaluate(() => {
        window.__demo.user = { ...window.__demo.user, id: "second-account" };
        history.pushState({ validApp: true, panel: "chats" }, "", "/app/?demo=1&tab=chats");
        window.dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
    });
    await expect(page.locator("dialog.chat-row-menu")).toHaveCount(0);
});

test("keyboard: More actions appears only on focus, Enter opens the menu, Escape returns to it", async ({ page }) => {
    await openChats(page);
    const more = row(page, "chat-noah").getByRole("button", { name: "More actions" });
    expect((await more.boundingBox()).width).toBeLessThanOrEqual(1);
    // Invitations have no menu, so no button.
    await expect(page.locator('[data-list-key="chat-invite"] [data-row-more]')).toHaveCount(0);
    await row(page, "chat-noah").locator(".chat-row-main").focus();
    await page.keyboard.press("Tab");
    await expect(more).toBeFocused();
    const box = await more.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press("Enter");
    await expect(menu(page, "Noah Williams")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu(page, "Noah Williams")).toHaveCount(0);
    await expect(more).toBeFocused();
});

test("the focused More actions holds inside the row at 320 px and 150% text", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openChats(page);
    await page.locator("html").evaluate((el) => { el.style.fontSize = "150%"; });
    const rowBox = await row(page, "chat-noah").boundingBox();
    await row(page, "chat-noah").locator(".chat-row-main").focus();
    await page.keyboard.press("Tab");
    const more = row(page, "chat-noah").getByRole("button", { name: "More actions" });
    await expect(more).toBeFocused();
    const box = await more.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(rowBox.x);
    expect(box.x + box.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 1);
    expect(box.height).toBeGreaterThanOrEqual(44);
    // The row itself didn't move or grow.
    expect(Math.round((await row(page, "chat-noah").boundingBox()).height)).toBe(Math.round(rowBox.height));
});

test("the Block sheet a row menu opened goes with the account too", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const getChats = DemoAPI.prototype.getChats;
        DemoAPI.prototype.getChats = async function (...args) { window.__demo = this; return this.user?.id === "second-account" ? { items: [] } : getChats.apply(this, args); };
    });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await row(page, "chat-noah").locator(".chat-row-main").click({ button: "right" });
    await menu(page, "Noah Williams").getByRole("button", { name: "Block" }).click();
    await expect(page.locator("dialog.chat-block-sheet")).toBeVisible();
    await page.evaluate(() => {
        window.__demo.user = { ...window.__demo.user, id: "second-account" };
        history.pushState({ validApp: true, panel: "chats" }, "", "/app/?demo=1&tab=chats");
        window.dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
    });
    await expect(page.locator("dialog.chat-block-sheet")).toHaveCount(0);
});
