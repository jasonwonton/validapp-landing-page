import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const picker = page => page.locator('[data-chat-screen="create"]');
const select = (page, id) => picker(page).locator(`[data-pick-person="${id}"]`).click();
const results = page => picker(page).locator("[data-create-results]");
const calls = page => page.evaluate(() => window.deliveries);

async function start(page, mode = "", config = "") {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&friends=" + config);
    await page.evaluate(async ({ path, mode }) => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype;
        window.deliveries = [];
        const { request, getConfig } = api;
        api.getConfig = async function (...args) { window.chatFlags = { ...await getConfig.apply(this, args), friends_enabled: true }; return window.chatFlags; };
        const roster = [["ben", "Ben"], ["chris", "Chris"], ["lena", "Lena"], ["jordan", "Jordan"], ["noah", "Noah"]]
            .map(([id, first_name]) => ({ user_id: id === "noah" ? "classmate-2" : "person-" + id, first_name }));
        const { getClassmatesStatus } = api;
        api.getClassmatesStatus = async function (...args) {
            return { ...await getClassmatesStatus.apply(this, args), total_classmates: roster.length, is_unlocked: true, lock_reasons: [] };
        };
        api.getClassmates = async () => roster;
        api.getClassmatesWithMetadata = async () => ({ classmates: roster, headers: new Headers({ "X-Classmates-Unlocked": "true" }) });
        api.getBlockedUsers = async () => [];
        api.getAllContacts = async () => [];
        api.createChat = async (_, [id]) => {
            window.deliveries.push({ kind: "legacy", id });
            return { id: "chat-" + id };
        };
        api.sendChatMessage = async (_, room, message) => {
            window.deliveries.push({ kind: "text", room, message });
            return { ...message, chat_id: room, id: "msg-" + room };
        };
        const reject = (code, status, message) => { throw Object.assign(new Error(message), { detail: { code, message }, status }); };
        api.request = async function (path, opts = {}) {
            if (!path.endsWith("/chats") || opts.method !== "POST") return request.call(this, path, opts);
            const body = JSON.parse(opts.body);
            const id = body.member_user_ids[0];
            window.deliveries.push({ kind: "open", id, body });
            const first = window.deliveries.filter(c => c.id === id).length === 1;
            if (mode === "hold-success" && id === "person-chris") await new Promise(resolve => { window.releaseSend = resolve; });
            if (id === "person-ben") {
                if (mode === "delay") await new Promise(resolve => { window.releaseSend = resolve; });
                if (mode === "cap") reject("people_daily_limit", 429, "Limit");
                reject("chat_awaiting_acceptance", 403, "Wait");
            }
            if (id === "person-lena") reject("friends_reach_unavailable", 403, "You can only chat with people you know.");
            if (id === "person-chris" && first && mode === "retry") throw new Error("offline");
            const room = "pair-" + id;
            return { id: room, membership_status: "accepted", member_previews: roster.filter(p => p.user_id === id),
                friendship: "requested", initial_message: { id: "msg-" + id, chat_id: room, ...body.initial_message } };
        };
    }, { path: modulePath("demo-api.js"), mode });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "New chat", exact: true }).click();
    await expect(picker(page).locator('[data-pick-person="person-ben"]')).toBeVisible();
}

async function send(page, body = "after school?") {
    const bar = picker(page).locator(".chat-create-bar");
    if (body) await bar.locator("[data-separate-message]").fill(body);
    await bar.locator("[data-create-send]").click();
    await page.getByRole("button", { name: "Send anyway" }).click();
}

test("separate delivery distinguishes a message, request only and a refusal", async ({ page }, info) => {
    await start(page);
    for (const id of ["person-chris", "person-ben", "person-lena"]) await select(page, id);
    await send(page);
    await expect(results(page)).toContainText("Sent to 1 · 1 request only · 1 couldn’t be added");
    const writes = await calls(page);
    expect(writes.map(c => c.kind)).toEqual(["open", "open", "open"]);
    for (const { body } of writes) {
        expect(body.initial_message.body).toBe("after school?");
        expect(body.initial_message.client_request_id).toBeTruthy();
        expect(body.client_request_id).toBeTruthy();
    }
    await results(page).click();
    const names = picker(page).locator(".chat-create-results-names");
    await expect(names).toContainText("Ben");
    await expect(names).toContainText("Chris");
    await expect(names).toContainText("You can only chat with people you know.");
    await expect(picker(page).locator("[data-separate-message]")).toHaveCount(0);
    for (const [colorScheme, width] of [["light", 390], ["dark", 320]]) {
        await page.setViewportSize({ width, height: 740 });
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await expect(picker(page).locator("[data-create-results-done]")).toBeInViewport();
        await page.screenshot({ path: info.outputPath("delivery-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    }
    await picker(page).locator("[data-create-results-done]").click();
    await expect(picker(page)).toBeHidden();
});

test("one retry stays in the composer and reuses both IDs without resending successes", async ({ page }) => {
    await start(page, "retry");
    await select(page, "person-jordan");
    await select(page, "person-chris");
    await send(page);
    await expect(results(page)).toContainText("Sent to 1");
    await expect(picker(page).locator("[data-separate-message]")).toHaveValue("after school?");
    await expect(picker(page).locator("[data-create-send]")).toContainText("Send to Chris");
    await send(page, "");
    await expect(picker(page)).toBeHidden();
    const sent = await calls(page);
    expect(sent.map(c => c.id)).toEqual(["person-jordan", "person-chris", "person-chris"]);
    expect(sent[1]).toEqual(sent[2]);
});

test("daily cap stops other adds while a writable pair and group use the outbox", async ({ page }) => {
    await start(page, "cap", "limit");
    for (const id of ["person-ben", "person-chris", "classmate-2"]) await select(page, id);
    await picker(page).locator('[data-pick-group="chat-friends"]').click();
    await send(page);
    await expect(results(page)).toContainText("2 people not added");
    await expect(results(page)).toContainText("Sent to 2");
    await expect.poll(async () => (await calls(page)).filter(c => c.kind === "text").map(c => c.room).sort()).toEqual(["chat-friends", "chat-noah"]);
    expect((await calls(page)).filter(c => c.kind === "open").map(c => c.id)).toEqual(["person-ben"]);
});

test("blocking a pending recipient stops the request-only fallback and pending adds", async ({ page }) => {
    await start(page, "delay", "limit");
    for (const id of ["person-ben", "person-chris", "person-jordan"]) await select(page, id);
    await send(page);
    await page.waitForFunction(() => window.releaseSend);
    await page.evaluate(() => {
        for (const personId of ["person-ben", "person-chris"]) window.dispatchEvent(new CustomEvent("valid:block-change", {
            detail: { viewerId: "demo-user", personId, blocked: true },
        }));
        window.releaseSend();
    });
    await expect(picker(page)).toBeHidden();
    expect((await calls(page)).map(c => c.id)).toEqual(["person-ben", "person-jordan"]);
    expect(await page.evaluate(() => window.__validFriendsDemo.requests.filter(r => r.method === "POST"))).toEqual([]);
});

test("closing during an open stops follow-up writes and explains an incomplete send", async ({ page }) => {
    await start(page, "delay", "limit");
    await select(page, "person-ben");
    await select(page, "person-chris");
    await send(page);
    await page.waitForFunction(() => window.releaseSend);
    await picker(page).locator("[data-create-back]").click();
    await expect(picker(page)).toBeHidden();
    await page.evaluate(() => window.releaseSend());
    await expect(page.getByText(/Not sent to Ben and Chris/).first()).toBeVisible();
    expect((await calls(page)).map(c => c.id)).toEqual(["person-ben"]);
});

test("existing messages survive offline and reconnect without a new chat request", async ({ page, context }) => {
    await start(page);
    await select(page, "classmate-2");
    await picker(page).locator('[data-pick-group="chat-friends"]').click();
    await page.evaluate(async ({ delivery, outbox }) => {
        await import(delivery);
        window.pending = (await import(outbox)).listChatTextOutbox;
    }, { delivery: modulePath("chat/creation-delivery.js"), outbox: modulePath("chat/outbox.js") });
    await context.setOffline(true);
    await send(page);
    await expect(picker(page)).toBeHidden();
    expect(await calls(page)).toEqual([]);
    const before = await page.evaluate(() => window.pending("demo-user"));
    expect(before.map(r => r.chat_id).sort()).toEqual(["chat-friends", "chat-noah"]);
    expect(await page.evaluate(() => window.pending("another-viewer"))).toEqual([]);
    await context.setOffline(false);
    await expect.poll(async () => (await calls(page)).filter(c => c.kind === "text").length).toBe(2);
    expect((await calls(page)).map(c => c.message.client_request_id).sort()).toEqual(before.map(r => r.client_request_id).sort());
    await expect.poll(() => page.evaluate(() => window.pending("demo-user"))).toEqual([]);
});

test("switching Friends off during a send cannot replay it as a legacy chat", async ({ page }) => {
    await start(page, "hold-success", "limit");
    await select(page, "person-chris");
    await select(page, "person-jordan");
    await send(page);
    await page.waitForFunction(() => window.releaseSend);
    await page.evaluate(() => {
        window.chatFlags.friends_enabled = false;
        window.dispatchEvent(new Event("valid:config-refreshed"));
        window.releaseSend();
    });
    await expect(picker(page)).toBeHidden();
    expect((await calls(page)).map(c => c.id)).toEqual(["person-chris"]);
});

test("a revoked group goes away without losing the remaining draft or sending it", async ({ page }) => {
    await start(page);
    await select(page, "person-jordan");
    await select(page, "person-chris");
    await picker(page).locator('[data-pick-group="chat-friends"]').click();
    await picker(page).locator("[data-separate-message]").fill("still here");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const { getChat } = DemoAPI.prototype;
        DemoAPI.prototype.getChat = async function (...args) {
            const detail = await getChat.apply(this, args);
            detail.chat.has_viewer_blocked_member = true;
            return detail;
        };
        window.dispatchEvent(new CustomEvent("valid:capture-sent", { detail: { chatId: "chat-friends" } }));
    }, modulePath("demo-api.js"));
    await expect(picker(page).locator("[data-create-send]")).toHaveText("Send to 2");
    await expect(picker(page).locator("[data-separate-message]")).toHaveValue("still here");
    expect(await calls(page)).toEqual([]);
});
