import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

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

async function openChatsWithRequest(page, { card = null, chat = {}, failBlock = false } = {}) {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async ({ request, card, failBlock, demo }) => {
        const { DemoAPI } = await import(demo);
        window.demoCalls = [];
        const getChats = DemoAPI.prototype.getChats;
        DemoAPI.prototype.getChats = async function (...args) {
            if (!this.requestSeeded) { this.requestSeeded = true; this.chats.unshift({ ...request, last_message_at: new Date().toISOString(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() }); }
            return getChats.apply(this, args);
        };
        window.blockEvents = [];
        window.addEventListener("valid:block-change", (event) => window.blockEvents.push(event.detail));
        const demoRequest = DemoAPI.prototype.request;
        DemoAPI.prototype.request = async function (path, options) {
            if (String(path).endsWith("/people/requests")) return { can_add_people: true, incoming: card ? [card] : [], outgoing: [] };
            return demoRequest.call(this, path, options);
        };
        for (const name of ["blockUser", "reportUser", "declineChatInvitation", "acceptChatInvitation"]) {
            const original = DemoAPI.prototype[name];
            DemoAPI.prototype[name] = async function (...args) {
                window.demoCalls.push([name, structuredClone(args.slice(1))]);
                if (name === "blockUser" && window.failBlock) throw new Error("offline");
                if (name === "acceptChatInvitation") return { ...structuredClone(this.chats.find((chat) => chat.id === "chat-request")), membership_status: "accepted", status: "active" };
                if (name !== "declineChatInvitation") this.chats = this.chats.filter((chat) => chat.id !== "chat-request");
                return original?.apply(this, args);
            };
        }
        window.failBlock = failBlock;
    }, { request: { ...REQUEST, ...chat }, card, failBlock, demo: modulePath("demo-api.js") });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
}

// Chats → Requests → the request (ChatRequestsView).
async function openRequestRow(page, name) {
    const requests = page.locator('[data-chat-screen="requests"]');
    if (!await requests.isVisible()) await page.locator("[data-open-requests]").click();
    await requests.locator("article.friends-request").filter({ hasText: name }).first().locator(".friends-request-person").click();
}

async function openRequest(page) {
    await openRequestRow(page, "Riley");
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
    // Back to Requests, where it came from.
    await expect(page.locator('[data-chat-screen="requests"]')).toBeVisible();
    await expect(page.locator('[data-list-key="chat-request"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.demoCalls)).toEqual([["blockUser", ["stranger-1"]]]);
    expect(await page.evaluate(() => window.blockEvents)).toEqual([expect.objectContaining({ personId: "stranger-1", blocked: true })]);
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
    // Back to Requests, where it came from.
    await expect(page.locator('[data-chat-screen="requests"]')).toBeVisible();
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
    await openRequestRow(page, "Art Club");
    await expect(screen.locator("[data-invite-title]")).toHaveText("Chat invite");
    await expect(screen.getByRole("button", { name: "More" })).toBeHidden();
    await expect(screen.getByRole("button", { name: "Decline" })).toBeVisible();
    await expect(screen.getByRole("button", { name: "Join" })).toBeVisible();
    await screen.getByRole("button", { name: "Back to chats" }).click();
    await openRequestRow(page, "Ava");
    await expect(screen.locator("[data-invite-title]")).toHaveText("Chat invite");
    await expect(screen.getByRole("button", { name: "More" })).toBeHidden();
});

const CARD = {
    user_id: "stranger-1", first_name: "Riley", last_name: "Park", name: "Riley Park", chat_id: "chat-request",
    held: true, messages_held: false, latest_message_kind: "text", latest_message_body: "hey it's riley from bio",
    connection: { known_outside_school: false, mutual_friend_count: 0 }, requester_is_adult: false,
};

test("a request's first message is quoted", async ({ page }) => {
    await openChatsWithRequest(page, { card: CARD });
    const screen = await openRequest(page);
    await expect(screen.locator(".chat-invite-request-preview")).toHaveText("hey it's riley from bio");
    await expect(screen.locator(".chat-invite-no-message")).toHaveCount(0);
});

test("held messages say No message", async ({ page }) => {
    await openChatsWithRequest(page, { card: { ...CARD, messages_held: true } });
    const held = await openRequest(page);
    await expect(held.locator(".chat-invite-no-message")).toHaveText("No message");
    await expect(held.locator(".chat-invite-request-preview")).toHaveCount(0);
});

test("the room's own preview is quoted while the card is missing, unless held", async ({ page }) => {
    await openChatsWithRequest(page, { chat: { invitation_preview: null, people_request_messages_held: true } });
    const screen = await openRequest(page);
    await expect(screen.locator(".chat-invite-no-message")).toHaveText("No message");
});

test("the warning box shows for someone with no connection, and an adult; not for someone known", async ({ page }) => {
    await openChatsWithRequest(page, { card: { ...CARD, requester_is_adult: true } });
    const screen = await openRequest(page);
    const box = screen.locator(".chat-invite-warning");
    await expect(box).toContainText("Valid can't check your contacts, and you and Riley don't have friends in common. Only follow back if you know them in real life.");
    await expect(box).toContainText("They're 18 or older. Are you sure you know them? Don't talk to strangers.");
    // Above the buttons.
    expect((await box.boundingBox()).y).toBeLessThan((await screen.getByRole("button", { name: "Follow back" }).boundingBox()).y);
});

test("no warning box for someone the server counts as known", async ({ page }) => {
    await openChatsWithRequest(page, { card: { ...CARD, held: false, connection: { known_outside_school: true } } });
    const known = await openRequest(page);
    await expect(known.locator(".chat-invite-request-preview")).toBeVisible();
    await expect(known.locator(".chat-invite-warning")).toHaveCount(0);
});

test("a known request with a warning asks Do you know them? before Follow back", async ({ page }) => {
    await openChatsWithRequest(page, { card: { ...CARD, held: false } });
    const screen = await openRequest(page);
    await expect(screen.locator(".chat-invite-warning")).toBeVisible();
    await screen.getByRole("button", { name: "Follow back" }).click();
    const check = page.getByRole("dialog", { name: "Do you know Riley?" });
    await expect(check).toContainText("Only follow back if you know them in real life.");
    await check.getByRole("button", { name: "Cancel" }).click();
    expect(await page.evaluate(() => window.demoCalls)).toEqual([]);
});

test("a known request without a warning accepts in one tap", async ({ page }) => {
    await openChatsWithRequest(page, { card: { ...CARD, held: false, connection: { known_outside_school: true } } });
    const known = await openRequest(page);
    await known.getByRole("button", { name: "Follow back" }).click();
    await expect.poll(() => page.evaluate(() => window.demoCalls.map(([name]) => name))).toEqual(["acceptChatInvitation"]);
    await expect(page.getByRole("dialog", { name: /Do you know/ })).toHaveCount(0);
});

test("a failed block (offline) keeps the confirm sheet open with the iPhone's error; nothing is announced", async ({ page }) => {
    await openChatsWithRequest(page, { failBlock: true });
    const screen = await openRequest(page);
    await screen.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog", { name: "Riley Park" }).getByRole("button", { name: "Block" }).click();
    const confirm = page.getByRole("dialog", { name: "Block Riley?" });
    await confirm.getByRole("button", { name: "Block" }).click();
    await expect(confirm.getByRole("alert")).toHaveText("The user could not be blocked. Please try again.");
    await expect(confirm).toBeVisible();
    expect(await page.evaluate(() => window.blockEvents)).toEqual([]);
    // Back online: the same sheet blocks, announces it and closes the request.
    await page.evaluate(() => { window.failBlock = false; });
    await confirm.getByRole("button", { name: "Block" }).click();
    // Back to Requests, where it came from.
    await expect(page.locator('[data-chat-screen="requests"]')).toBeVisible();
    expect(await page.evaluate(() => window.blockEvents)).toEqual([expect.objectContaining({ personId: "stranger-1", blocked: true })]);
});

test("a double tap on … opens one sheet, and the buttons wait while it is open", async ({ page }) => {
    await openChatsWithRequest(page);
    const screen = await openRequest(page);
    await screen.getByRole("button", { name: "More" }).evaluate((button) => { button.click(); button.click(); });
    await expect(page.locator("dialog.safety-action-sheet")).toHaveCount(1);
    await expect(screen.getByRole("button", { name: "Follow back" })).toBeDisabled();
    await expect(screen.getByRole("button", { name: "Remove" })).toBeDisabled();
    await page.getByRole("dialog", { name: "Riley Park" }).getByRole("button", { name: "Cancel" }).click();
    await expect(screen.getByRole("button", { name: "Follow back" })).toBeEnabled();
});

test("a request card that fails to load is read again when the app is back online", async ({ page }) => {
    await openChatsWithRequest(page, { card: { ...CARD, requester_is_adult: true } });
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const request = DemoAPI.prototype.request;
        let failures = 1;
        DemoAPI.prototype.request = async function (path, options) {
            if (String(path).endsWith("/people/requests") && failures-- > 0) throw new TypeError("Failed to fetch");
            return request.call(this, path, options);
        };
    });
    const screen = await openRequest(page);
    await expect(screen.locator(".chat-invite-warning")).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(screen.locator(".chat-invite-warning")).toContainText("They're 18 or older.");
});

test("Back while the … sheet is open closes it and blocks nobody", async ({ page }) => {
    await openChatsWithRequest(page);
    const screen = await openRequest(page);
    await screen.getByRole("button", { name: "More" }).click();
    await expect(page.getByRole("dialog", { name: "Riley Park" })).toBeVisible();
    await page.goBack();
    await expect(page.locator("dialog.safety-action-sheet")).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.demoCalls)).toEqual([]);
});

// ChatInvitationReviewModel.openingPreview reads the requester's preview,
// never the accepted chat's messages or its media-view sessions.
const previewPath = "/users/demo-user/people/requests/stranger-1/messages";
const timeline = page => page.locator('[data-chat-screen="invite"] .chat-request-timeline');
const reads = page => page.evaluate(() => window.previewReads);
const previewMessage = (room_sequence, kind, body = null) => ({
    id: "125ab66e-2502-4960-800b-" + String(room_sequence).padStart(12, "0"),
    sender_user_id: REQUEST.owner_user_id, room_sequence, kind, body,
    created_at: new Date(Date.UTC(2026, 11, 2, 14, room_sequence)).toISOString(),
    view_once: kind === "photo",
});
const firstMessage = "Hi, it's Riley from biology";
const lastMessage = "Study group https://example.test/notes";
const requestMessages = [
    previewMessage(4, "text", lastMessage),
    previewMessage(2, "photo"),
    previewMessage(1, "text", firstMessage),
    previewMessage(3, "audio"),
];

async function requestTimeline(page, { card = {}, response = {}, delay = false } = {}) {
    await openChatsWithRequest(page, { card: { ...CARD, request_message_count: 4, ...card } });
    await page.evaluate(async ({ demo, response, delay }) => {
        const { DemoAPI } = await import(demo);
        const original = DemoAPI.prototype.request;
        window.previewReads = [];
        window.roomSideEffects = [];
        DemoAPI.prototype.request = async function (path, options = {}) {
            if (/\/people\/requests\/[^/]+\/messages/.test(path)) {
                window.previewReads.push([options.method || "GET", path]);
                if (delay && window.previewReads.length === 1) {
                    await new Promise(resolve => { window.releasePreview = resolve; });
                }
                return structuredClone(response);
            }
            if (path.includes("/chats/chat-request/")) window.roomSideEffects.push(path);
            return original.call(this, path, options);
        };
        for (const name of ["getChatMessages", "markChatRead", "setChatTyping", "beginChatMediaViewSession", "startChatMediaViewSession"]) {
            const method = DemoAPI.prototype[name];
            DemoAPI.prototype[name] = async function (user, id, ...rest) {
                if (id !== "chat-request") return method?.call(this, user, id, ...rest);
                window.roomSideEffects.push(name);
                throw new Error("The request must stay read-only");
            };
        }
    }, { demo: modulePath("demo-api.js"), delay, response: { chat_id: REQUEST.id, held: false, messages: requestMessages, ...response } });
    return openRequest(page);
}

async function expectReadOnly(page) {
    expect(await page.evaluate(() => [...window.roomSideEffects, ...window.demoCalls])).toEqual([]);
}

for (const colorScheme of ["light", "dark"]) {
    test("request timeline shows ordered text and locked media at 320px in " + colorScheme, async ({ page }, info) => {
        await page.setViewportSize({ width: 320, height: 760 });
        await page.emulateMedia({ colorScheme });
        const screen = await requestTimeline(page);
        const rows = timeline(page);
        await expect(rows).toBeVisible();
        expect(await reads(page)).toEqual([["GET", previewPath]]);
        await expect(rows).toContainText(firstMessage);
        await expect(rows).toContainText("Accept to view");
        await expect(rows).toContainText("Accept to listen");
        await expect(rows).toContainText(lastMessage);
        const text = await rows.innerText();
        const order = [firstMessage, "Accept to view", "Accept to listen", lastMessage].map(part => text.indexOf(part));
        expect(order.every((n, index) => n >= 0 && (!index || n > order[index - 1]))).toBe(true);
        await expect(rows.locator("a, audio, video, textarea, [contenteditable=true]")).toHaveCount(0);
        await expect(screen.locator(".chat-invite-request-preview, .chat-invite-no-message")).toHaveCount(0);
        await expect(screen.locator("[data-invite-accept]")).toBeEnabled();
        await expect(screen.locator("[data-invite-decline]")).toBeEnabled();
        expect(await rows.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await page.screenshot({ path: info.outputPath("request-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
        await expectReadOnly(page);
    });
}

for (const [name, card] of [["held", { messages_held: true }], ["empty", { request_message_count: 0 }]]) {
    test("request timeline skips the message read for a " + name + " card", async ({ page }) => {
        const screen = await requestTimeline(page, { card });
        await expect(screen.locator(".chat-invite-warning")).toBeVisible();
        await expect(screen.locator(".chat-invite-no-message")).toHaveText("No message");
        await expect(screen).not.toContainText(CARD.latest_message_body);
        await expect(timeline(page)).toBeHidden();
        expect(await reads(page)).toEqual([]);
        await expectReadOnly(page);
    });
}

for (const [name, response] of [
    ["held response", { held: true }],
    ["other room", { chat_id: "different-chat" }],
    ["other sender", { messages: [{ ...requestMessages[0], sender_user_id: "someone-else" }] }],
]) {
    test("request timeline suppresses private text on a " + name, async ({ page }) => {
        const screen = await requestTimeline(page, { response });
        await expect.poll(() => reads(page)).toEqual([["GET", previewPath]]);
        await expect(screen.locator(".chat-invite-no-message")).toHaveText("No message");
        await expect(screen).not.toContainText(lastMessage);
        await expect(screen).not.toContainText(CARD.latest_message_body);
        await expectReadOnly(page);
    });
}

test("request timeline cannot reopen the invitation after Back", async ({ page }) => {
    const screen = await requestTimeline(page, { delay: true });
    await expect.poll(() => reads(page)).toEqual([["GET", previewPath]]);
    await screen.getByRole("button", { name: "Back to chats" }).click();
    const requests = page.locator('[data-chat-screen="requests"]');
    await expect(requests).toBeVisible();
    await page.evaluate(async () => {
        window.releasePreview();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await expect(requests).toBeVisible();
    await expect(screen).toBeHidden();
    await expect(screen).not.toContainText(firstMessage);
    await expectReadOnly(page);
});

test("request timeline clears on a block without restoring the old quote", async ({ page }) => {
    const screen = await requestTimeline(page);
    await expect(timeline(page)).toContainText(firstMessage);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:block-change", {
        detail: { viewerId: "demo-user", personId: "stranger-1", blocked: true },
    })));
    await expect(screen).not.toContainText(firstMessage);
    await expect(screen).not.toContainText(CARD.latest_message_body);
    await expect(screen.locator("[data-invite-accept]")).toBeDisabled();
    await expectReadOnly(page);
});

test("request timeline keeps adult warnings and Remove available during a slow read", async ({ page }) => {
    const screen = await requestTimeline(page, { delay: true, card: { requester_is_adult: true } });
    await expect.poll(() => reads(page)).toEqual([["GET", previewPath]]);
    await expect(screen.locator(".chat-invite-warning")).toContainText("They're 18 or older.");
    await screen.locator("[data-invite-decline]").click();
    await expect(screen).toBeHidden();
    await page.evaluate(() => window.releasePreview());
    await expect(screen).not.toContainText(firstMessage);
});

test("Follow back comes back by itself after failed reads of who is blocked", async ({ page }) => {
    const screen = await requestTimeline(page);
    await page.evaluate(async demo => {
        const { DemoAPI } = await import(demo);
        const read = DemoAPI.prototype.getBlockedUsers;
        window.blockReads = 0;
        DemoAPI.prototype.getBlockedUsers = async function (...args) {
            if (++window.blockReads < 3) throw new TypeError("offline");
            return read.apply(this, args);
        };
        window.dispatchEvent(new CustomEvent("valid:block-change", { detail: { viewerId: "demo-user", personId: null } }));
    }, modulePath("demo-api.js"));
    const accept = screen.locator("[data-invite-accept]");
    await expect(accept).toBeDisabled();
    await expect(accept).toBeEnabled({ timeout: 15_000 });
    await expect(timeline(page)).toContainText(firstMessage);
    // Answered: nothing keeps asking.
    await page.waitForTimeout(6_000);
    expect(await page.evaluate(() => window.blockReads)).toBe(3);
});

test("request timeline stays closed on a failed block check and recovers online", async ({ page }) => {
    const screen = await requestTimeline(page);
    await expect(timeline(page)).toContainText(firstMessage);
    await page.evaluate(async demo => {
        const { DemoAPI } = await import(demo);
        const read = DemoAPI.prototype.getBlockedUsers;
        DemoAPI.prototype.getBlockedUsers = async function (...args) {
            if (!window.backOnline) throw new TypeError("offline");
            return read.apply(this, args);
        };
        window.dispatchEvent(new CustomEvent("valid:block-change", { detail: { viewerId: "demo-user", personId: null } }));
    }, modulePath("demo-api.js"));
    await expect(timeline(page)).toBeHidden();
    await expect(screen.locator("[data-invite-accept]")).toBeDisabled();
    await page.evaluate(() => {
        window.backOnline = true;
        window.dispatchEvent(new Event("online"));
    });
    await expect(timeline(page)).toContainText(firstMessage);
    await expect(screen.locator("[data-invite-accept]")).toBeEnabled();
    await expectReadOnly(page);
});
