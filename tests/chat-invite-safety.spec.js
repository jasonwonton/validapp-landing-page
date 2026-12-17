import { expect, test } from "@playwright/test";

// A friend request in Chats as iOS 1.6072 draws it (ChatInvitationReviewView,
// ChatInvitationReviewModel.isFriendRequest): "Friend request" with a "…" that
// opens Report and Block (PersonActionsSheet, relation addedYou); either ends
// the request and closes the screen. Groups and a friend's wave have no "…".
const REQUEST = {
    id: "chat-request", display_name: "Riley Park", name: null, status: "pending",
    owner_user_id: "stranger-1", membership_id: "membership-request", membership_status: "invited", role: "member",
    accepted_count: 1, pending_count: 1, moment_streak: 0, unread_count: 0, last_room_sequence: 1, last_read_sequence: 0,
    notification_level: "all", member_previews: [], pair_display_name: "Riley Park",
    invited_by_first_name: "Riley", invited_by_last_name: "Park", people_request: "added_you", friend_request: "incoming",
};

async function openChatsWithRequest(page) {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async (request) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.demoCalls = [];
        const getChats = DemoAPI.prototype.getChats;
        DemoAPI.prototype.getChats = async function (...args) {
            if (!this.requestSeeded) { this.requestSeeded = true; this.chats.unshift({ ...request, last_message_at: new Date().toISOString(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() }); }
            return getChats.apply(this, args);
        };
        for (const name of ["blockUser", "reportUser", "declineChatInvitation"]) {
            const original = DemoAPI.prototype[name];
            DemoAPI.prototype[name] = async function (...args) {
                window.demoCalls.push([name, structuredClone(args.slice(1))]);
                if (name !== "declineChatInvitation") this.chats = this.chats.filter((chat) => chat.id !== "chat-request");
                return original?.apply(this, args);
            };
        }
    }, REQUEST);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
}

async function openRequest(page) {
    await page.locator('[data-list-key="chat-request"] .chat-row-main').click();
    const screen = page.locator('[data-chat-screen="invite"]');
    await expect(screen.locator("[data-invite-title]")).toHaveText("Friend request");
    return screen;
}

test("a friend request reads like iOS: title, wants to be friends, No message, Remove / Follow back", async ({ page }) => {
    await openChatsWithRequest(page);
    const screen = await openRequest(page);
    await expect(screen).toContainText("Riley wants to be friends");
    await expect(screen).toContainText("Accept to be friends and chat.");
    await expect(screen.locator(".chat-invite-no-message")).toHaveText("No message");
    const remove = screen.getByRole("button", { name: "Remove" });
    const follow = screen.getByRole("button", { name: "Follow back" });
    expect((await remove.boundingBox()).x).toBeLessThan((await follow.boundingBox()).x);
    const more = screen.getByRole("button", { name: "More" });
    await expect(more).toBeVisible();
    const box = await more.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
});

test("Block from the …: confirms, blocks, closes the request and drops its row", async ({ page }) => {
    await openChatsWithRequest(page);
    const screen = await openRequest(page);
    await screen.getByRole("button", { name: "More" }).click();
    const sheet = page.getByRole("dialog", { name: "Riley Park" });
    await expect(sheet.getByRole("button", { name: "Report" })).toBeVisible();
    await sheet.getByRole("button", { name: "Block" }).click();
    const confirm = page.getByRole("dialog", { name: "Block Riley?" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Block" }).click();
    await expect(page.locator('[data-chat-screen="list"]')).toBeVisible();
    await expect(page.locator('[data-list-key="chat-request"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.demoCalls)).toEqual([["blockUser", ["stranger-1"]]]);
});

test("Report from the …: the report steps, then the request is gone", async ({ page }) => {
    await openChatsWithRequest(page);
    const screen = await openRequest(page);
    await screen.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "Riley Park" }).getByRole("button", { name: "Report" }).click();
    await expect(page.getByRole("dialog", { name: "Report Riley" })).toBeVisible();
    const sheet = page.locator("dialog.report-flow");
    await sheet.getByRole("button", { name: "Spam or scam" }).click();
    await sheet.getByRole("button", { name: "Report & Block" }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator('[data-chat-screen="list"]')).toBeVisible();
    await expect(page.locator('[data-list-key="chat-request"]')).toHaveCount(0);
    expect((await page.evaluate(() => window.demoCalls)).map(([name]) => name)).toContain("reportUser");
});

test("cancelling the … changes nothing; a group invite and a friend's wave have no …", async ({ page }) => {
    await openChatsWithRequest(page);
    const screen = await openRequest(page);
    await screen.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "Riley Park" }).getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog", { name: "Riley Park" })).toHaveCount(0);
    await expect(screen).toBeVisible();
    await expect(screen.locator("[data-invite-title]")).toHaveText("Friend request");
    expect(await page.evaluate(() => window.demoCalls)).toEqual([]);
    await screen.getByRole("button", { name: "Back to chats" }).click();
    await page.getByRole("button", { name: /Art Club/ }).click();
    await expect(screen.locator("[data-invite-title]")).toHaveText("Chat invite");
    await expect(screen.getByRole("button", { name: "More" })).toBeHidden();
    await expect(screen.getByRole("button", { name: "Decline" })).toBeVisible();
    await expect(screen.getByRole("button", { name: "Join" })).toBeVisible();
    await screen.getByRole("button", { name: "Back to chats" }).click();
    await page.locator('[data-list-key="chat-wave"] .chat-row-main').click();
    await expect(screen.locator("[data-invite-title]")).toHaveText("Chat invite");
    await expect(screen.getByRole("button", { name: "More" })).toBeHidden();
});
