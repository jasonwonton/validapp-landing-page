import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function room(page) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&chat=chat-noah");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const original = DemoAPI.prototype.getChat;
        DemoAPI.prototype.getChat = function (...args) {
            window.viewer = this;
            return original.apply(this, args);
        };
        // Explicitly start the drain after the room's startup reads finish.
        Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator(".chat-composer textarea")).toBeVisible();
    await page.evaluate(async ([outbox, chats]) => {
        window.box = await import(outbox);
        window.store = (await import(chats)).ensureView().store;
        window.sent = [];
        window.startDrain = () => {
            Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
            window.dispatchEvent(new Event("online"));
        };
        window.change = kind => {
            if (kind === "revision") viewer.sessionRevision = (viewer.sessionRevision || 0) + 1;
            else viewer.user = { id: "other-viewer" };
            window.changed = true;
        };
        viewer.sendChatMessage = async (owner, room, payload) => {
            sent.push([owner, payload.body]);
            return { id: "test-response", chat_id: room, room_sequence: 101, kind: "text", ...payload };
        };
    }, [modulePath("chat/outbox.js"), modulePath("routes/chats.js")]);
    await page.waitForFunction(() => window.viewer && !store.state.loadingRoom);
}

async function drain(page, phase, kind) {
    await page.evaluate(async ({ phase, kind }) => {
        const entry = { chatId: "chat-noah", clientRequestId: "reused-id" };
        await box.putChatTextOutbox({ ...entry, userId: "demo-user", body: "first account" });
        await box.putChatTextOutbox({ ...entry, userId: "other-viewer", body: "other account" });
        if (phase === "removed") {
            store.mergeMessages(entry.chatId, [{ id: "pending:reused-id", client_request_id: "reused-id",
                body: "removed text", room_sequence: 42, delivery_state: "failed" }]);
        }
        if (phase === "success" || phase === "failure") {
            const send = viewer.sendChatMessage;
            viewer.sendChatMessage = async (...args) => {
                const sent = await send(...args);
                change(kind);
                store.replaceMessages(entry.chatId, []);
                if (phase === "failure") throw Object.assign(new Error("Offline"), { status: 503 });
                return sent;
            };
        } else {
            let reads = 0;
            const original = IDBObjectStore.prototype.getAll;
            IDBObjectStore.prototype.getAll = function (...args) {
                const request = original.apply(this, args);
                // listChatTextOutbox reads once for pruning, then returns a
                // snapshot. Switch after that snapshot, or its retry reread.
                if (this.name === "chat-text-outbox" && ++reads === (phase === "reread" ? 4 : 2)) {
                    request.addEventListener("success", () => {
                        if (phase === "removed") {
                            void box.removeChatTextOutbox("demo-user", entry.clientRequestId);
                            window.changed = true;
                        } else change(kind);
                    });
                }
                return request;
            };
        }
        startDrain();
    }, { phase, kind });
}

async function inspect(page) {
    await page.waitForFunction(() => window.changed);
    // Allow the delivery triggered by the intercepted request to settle.
    await page.waitForTimeout(200);
    return page.evaluate(async () => ({
        sent,
        first: (await box.listChatTextOutbox("demo-user")).map(record => [record.body, record.attempts]),
        other: (await box.listChatTextOutbox("other-viewer")).map(record => [record.body, record.attempts]),
        painted: store.messages("chat-noah").filter(m => m.client_request_id === "reused-id").map(m => m.delivery_state),
    }));
}

for (const kind of ["account", "revision"]) {
    for (const phase of ["list", "reread", "success", "failure"]) test("text drain stops after " + kind + " change during " + phase, async ({ page }) => {
        await room(page);
        await drain(page, phase, kind);
        expect(await inspect(page)).toEqual({
            sent: ["success", "failure"].includes(phase) ? [["demo-user", "first account"]] : [],
            first: [["first account", 0]], other: [["other account", 0]], painted: [],
        });
    });

    test("a composer save crossing a new " + kind + " cannot send or paint", async ({ page }) => {
        await room(page);
        await page.evaluate(kind => {
            const put = IDBObjectStore.prototype.put;
            IDBObjectStore.prototype.put = function (record, ...args) {
                const request = put.call(this, record, ...args);
                if (this.name === "chat-text-outbox" && record.body === "queued privately") {
                    request.addEventListener("success", () => change(kind));
                }
                return request;
            };
        }, kind);
        await page.locator(".chat-composer textarea").fill("queued privately");
        await page.getByRole("button", { name: "Send message", exact: true }).click();
        const result = await inspect(page);
        expect(result.sent).toEqual([]);
        expect(result.other).toEqual([]);
        await expect(page.locator(".chat-message").filter({ hasText: "queued privately" })).toHaveCount(0);
    });
}

test("automatic delivery never recreates a removed record from an open room", async ({ page }) => {
    await room(page);
    await drain(page, "removed");
    const result = await inspect(page);
    expect(result.sent).toEqual([]);
    expect(result.first).toEqual([]);
});

test("a retry timer cannot start the next account's outbox", async ({ page }) => {
    await room(page);
    await page.evaluate(async () => {
        const message = { clientRequestId: "timer", chatId: "chat-noah" };
        await box.putChatTextOutbox({ ...message, userId: "demo-user", body: "old" });
        await box.markChatTextOutboxAttempt("demo-user", "timer", Date.now() - 700);
        await box.putChatTextOutbox({ ...message, userId: "other-viewer", body: "new" });
        startDrain();
    });
    await page.waitForTimeout(250);
    await page.evaluate(() => change("account"));
    await page.waitForTimeout(1450);
    expect((await inspect(page)).sent).toEqual([]);
});

test("Send anyway cannot confirm a phone warning in a new session", async ({ page }) => {
    await room(page);
    await page.evaluate(async path => {
        const { APIError } = await import(path);
        viewer.sendChatMessage = async (owner, room, payload) => {
            sent.push([owner, payload.confirm_phone_number]);
            throw new APIError("Warning", 409, { code: "phone_number_warning" });
        };
    }, modulePath("api.js"));
    await page.locator(".chat-composer textarea").fill("408 555 0134");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const anyway = page.getByRole("button", { name: "Send anyway" });
    await expect(anyway).toBeVisible();
    await page.evaluate(() => change("revision"));
    await anyway.click();
    expect((await inspect(page)).sent).toEqual([["demo-user", false]]);
});

test("a stale inbox activation cannot launch a drain for the next viewer", async ({ page }) => {
    await room(page);
    await page.evaluate(async path => {
        const view = (await import(path)).ensureView();
        await view.beforeSessionEnd();
        await box.putChatTextOutbox({ userId: "other-viewer", chatId: "chat-noah", clientRequestId: "next", body: "other account" });
        const original = IDBObjectStore.prototype.getAll;
        IDBObjectStore.prototype.getAll = function (...args) {
            const request = original.apply(this, args);
            if (this.name === "chat-text-outbox") {
                IDBObjectStore.prototype.getAll = original;
                request.addEventListener("success", () => change("account"));
            }
            return request;
        };
        Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
        await view.activate({ isCurrent: () => true });
    }, modulePath("routes/chats.js"));
    const result = await inspect(page);
    expect(result.sent).toEqual([]);
    expect(result.other).toEqual([["other account", 0]]);
});
