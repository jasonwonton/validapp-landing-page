import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

test("chat text outbox is user-scoped, bounded, and preserves idempotent retry data", async ({ page }) => {
    await page.goto("/app/?signin=1");
    const result = await page.evaluate(async () => {
        const outbox = await import("/app/chat/outbox.js");
        const userA = "outbox-user-a";
        const userB = "outbox-user-b";
        await outbox.clearChatTextOutbox(userA);
        await outbox.clearChatTextOutbox(userB);
        for (let index = 0; index < 55; index += 1) {
            await outbox.putChatTextOutbox({
                userId: userA,
                chatId: "chat-one",
                clientRequestId: `request-${String(index).padStart(2, "0")}`,
                body: `Message ${index}`,
                replyToMessageId: index === 54 ? "reply-target" : null,
            });
        }
        await outbox.putChatTextOutbox({
            userId: userB,
            chatId: "chat-two",
            clientRequestId: "request-b",
            body: "Private to B",
        });
        await outbox.putChatTextOutbox({
            userId: userB,
            chatId: "chat-two",
            clientRequestId: "memento-b",
            body: "",
            dailyEntryId: "entry-authoritative",
        });
        const beforeAttempt = await outbox.listChatTextOutbox(userA);
        const attempted = await outbox.markChatTextOutboxAttempt(userA, "request-54", 1_000);
        await outbox.removeChatTextOutbox(userA, "request-53");
        const afterRemove = await outbox.listChatTextOutbox(userA);
        const userBRecords = await outbox.listChatTextOutbox(userB);
        await outbox.clearChatTextOutbox(userA);
        await outbox.clearChatTextOutbox(userB);
        return {
            count: beforeAttempt.length,
            newest: beforeAttempt.at(-1),
            oldestRequest: beforeAttempt[0]?.client_request_id,
            attempted,
            afterRemoveCount: afterRemove.length,
            userBRecords,
            retryable: [
                outbox.chatTextSendIsRetryable({}),
                outbox.chatTextSendIsRetryable({ status: 503 }),
                outbox.chatTextSendIsRetryable({ status: 400 }),
            ],
        };
    });

    expect(result.count).toBe(50);
    expect(result.oldestRequest).toBe("request-05");
    expect(result.newest).toMatchObject({
        user_id: "outbox-user-a",
        chat_id: "chat-one",
        client_request_id: "request-54",
        body: "Message 54",
        reply_to_message_id: "reply-target",
    });
    expect(result.attempted).toMatchObject({ attempts: 1, next_attempt_at: 3_000 });
    expect(result.afterRemoveCount).toBe(49);
    expect(result.userBRecords).toHaveLength(2);
    expect(result.userBRecords[0].body).toBe("Private to B");
    expect(result.userBRecords[1]).toMatchObject({
        body: "",
        daily_entry_id: "entry-authoritative",
        client_request_id: "memento-b",
    });
    expect(result.retryable).toEqual([true, true, false]);
});

test("private media recovery is bounded, survives refresh, and clears all user chat data", async ({ page }) => {
    await page.goto("/app/?signin=1");
    await page.evaluate(async () => {
        const outbox = await import("/app/chat/outbox.js");
        await outbox.clearChatOutboxes("media-user-a");
        await outbox.clearChatOutboxes("media-user-b");
        for (let index = 0; index < 14; index += 1) {
            await outbox.putChatMediaOutbox({
                id: `media-user-a:chat-media:upload-${index}`,
                user_id: "media-user-a",
                kind: "chat_media",
                file: new File([`private-${index}`], `private-${index}.jpg`, { type: "image/jpeg" }),
                chat_id: "chat-private",
                content_type: "image/jpeg",
                view_once: index === 4,
                upload_request_id: `upload-${index}`,
                send_request_id: `send-${index}`,
            });
        }
        await outbox.putChatMediaOutbox({
            id: "media-user-b:memento:upload-b",
            user_id: "media-user-b",
            kind: "memento",
            file: new File(["private-b"], "private-b.jpg", { type: "image/jpeg" }),
            secondary: new File(["private-b-swapped"], "private-b-swapped.jpg", { type: "image/jpeg" }),
            chat_ids: ["chat-b"],
            request_id: "upload-b",
        });
        await outbox.putChatTextOutbox({
            userId: "media-user-a",
            chatId: "chat-private",
            clientRequestId: "text-a",
            body: "also private",
        });
    });

    await page.reload();
    const result = await page.evaluate(async () => {
        const outbox = await import("/app/chat/outbox.js");
        const userA = await outbox.listChatMediaOutbox("media-user-a");
        const userB = await outbox.listChatMediaOutbox("media-user-b");
        const attempted = await outbox.markChatMediaOutboxAttempt(userA[0].id, 10_000);
        const cacheURLs = (await Promise.all((await caches.keys()).map(async (name) => {
            const cache = await caches.open(name);
            return (await cache.keys()).map((request) => request.url);
        }))).flat();
        await outbox.clearChatOutboxes("media-user-a");
        const afterClear = {
            media: await outbox.listChatMediaOutbox("media-user-a"),
            text: await outbox.listChatTextOutbox("media-user-a"),
        };
        await outbox.clearChatOutboxes("media-user-b");
        return {
            userACount: userA.length,
            userBCount: userB.length,
            file: { size: userA[0].file.size, type: userA[0].file.type },
            secondary: { size: userB[0].secondary.size, type: userB[0].secondary.type, name: userB[0].secondary.name },
            attempted,
            privateCacheEntries: cacheURLs.filter((url) => url.includes("/api/") || url.startsWith("blob:")),
            afterClear,
        };
    });

    expect(result.userACount).toBe(12);
    expect(result.userBCount).toBe(1);
    expect(result.file).toEqual({ size: 9, type: "image/jpeg" });
    expect(result.secondary).toEqual({ size: 17, type: "image/jpeg", name: "private-b-swapped.jpg" });
    expect(result.attempted).toMatchObject({ attempts: 1, next_attempt_at: 14_000 });
    expect(result.privateCacheEntries).toEqual([]);
    expect(result.afterClear).toEqual({ media: [], text: [] });
});

test("a saved media upload resumes idempotently when the app is reopened", async ({ page }) => {
    await page.goto("/app/?signin=1");
    await page.evaluate(async () => {
        const outbox = await import("/app/chat/outbox.js");
        await outbox.clearChatOutboxes("demo-user");
        await outbox.putChatMediaOutbox({
            id: "demo-user:chat-media:reopen-upload",
            user_id: "demo-user",
            kind: "chat_media",
            file: new File(["reopen-photo"], "reopen.jpg", { type: "image/jpeg" }),
            thumbnail: null,
            chat_id: "chat-noah",
            content_type: "image/jpeg",
            duration_ms: null,
            view_once: false,
            overlay: null,
            reply_to_message_id: null,
            upload_request_id: "reopen-upload",
            send_request_id: "reopen-send",
        });
    });

    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator(".chat-room-title")).toContainText("Noah Williams");
    await expect(page.getByRole("button", { name: "Photo", exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(async () => {
        const outbox = await import("/app/chat/outbox.js");
        return (await outbox.listChatMediaOutbox("demo-user")).length;
    })).toBe(0);
});

test("saved uploads stop when someone else signs in: the rest wait for their owner", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&tab=chats");
    await page.evaluate(async (source) => {
        const { DemoAPI } = await import(source);
        window.uploads = [];
        DemoAPI.prototype.createChatMediaUpload = async function (user, options) {
            window.api = this;
            window.uploads.push([user, options.clientRequestId]);
            await new Promise((resolve) => { window.release = resolve; });
            throw Object.assign(new Error("gone"), { status: 422 });
        };
        DemoAPI.prototype.sendChatPhotos = async function (user) { window.uploads.push([user, "block"]); return { items: [] }; };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
    const saved = () => page.evaluate(async () => {
        const { listChatMediaOutbox } = await import("/app/chat/outbox.js");
        return (await listChatMediaOutbox("demo-user")).map((record) => record.id).sort();
    });
    await page.evaluate(async () => {
        const { putChatMediaOutbox } = await import("/app/chat/outbox.js");
        const file = new File(["photo"], "photo.jpg", { type: "image/jpeg" });
        for (const name of ["one", "two"]) {
            await putChatMediaOutbox({
                id: `demo-user:chat-media:${name}`, user_id: "demo-user", kind: "chat_media", chat_id: "chat-noah", file,
                content_type: "image/jpeg", view_once: true, upload_request_id: name, send_request_id: `send-${name}`, attempts: 0, next_attempt_at: 0,
            });
        }
        dispatchEvent(new Event("online"));
    });
    await expect.poll(() => page.evaluate(() => window.uploads)).toEqual([["demo-user", "one"]]);
    await page.evaluate(() => {
        window.api.user = { ...window.api.user, id: "someone-else" };
        window.api.sessionRevision += 1;
        window.release();
    });
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => window.uploads)).toEqual([["demo-user", "one"]]);
    // Neither was sent as them, and neither was thrown away.
    expect(await saved()).toEqual(["demo-user:chat-media:one", "demo-user:chat-media:two"]);
});

test("a Memento recovery expires instead of publishing on a later day", async ({ page }) => {
    await page.goto("/app/?signin=1");
    await page.evaluate(async () => {
        const outbox = await import("/app/chat/outbox.js");
        await outbox.clearChatOutboxes("demo-user");
        await outbox.putChatMediaOutbox({
            id: "demo-user:memento:expired-upload",
            user_id: "demo-user",
            kind: "memento",
            file: new File(["expired-memento"], "expired.jpg", { type: "image/jpeg" }),
            chat_ids: ["chat-noah"],
            caption: "Yesterday",
            ledger_date: "2000-01-01",
            request_id: "expired-upload",
        });
    });

    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByText("An unsent Memento expired at the end of its day.", { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(async () => {
        const outbox = await import("/app/chat/outbox.js");
        return (await outbox.listChatMediaOutbox("demo-user")).length;
    })).toBe(0);
});

test.describe("New Chat separate text outbox", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto("/app/?demo=1&signin=1");
        await page.evaluate(async path => {
            window.box = await import(path);
            window.send = options => box.queueSeparateText({
                userId: "one", chatId: "room", body: "  hello  ", clientRequestId: "request",
                current: () => true, ...options,
            });
        }, modulePath("chat/outbox.js"));
    });

    test("commits a single replayable record, preserves its retry state and never overrides a hold", async ({ page }) => {
        const result = await page.evaluate(async () => {
            const saved = await send();
            await box.markChatTextOutboxAttempt("one", "request", 1_000);
            const duplicate = await send();
            const collision = await send({ chatId: "other" });
            const different = await send({ body: "changed" });
            const before = await box.listChatTextOutbox("one");
            await box.holdChatTextOutbox("one", "request");
            const held = await send();
            return { saved, duplicate, collision, different, before, held };
        });
        expect(result).toMatchObject({ saved: true, duplicate: true, collision: false, different: false, held: false });
        expect(result.before).toHaveLength(1);
        expect(result.before[0]).toMatchObject({
            id: "one:request", user_id: "one", chat_id: "room", client_request_id: "request", body: "hello",
            attempts: 1, next_attempt_at: 3000, phone_number_confirmed: null, daily_entry_id: null, reply_to_message_id: null,
        });
        await page.reload();
        const after = await page.evaluate(async path => (await import(path)).listChatTextOutbox("one"), modulePath("chat/outbox.js"));
        expect(after).toEqual([{ ...result.before[0], attempts: 8 }]);
    });

    test("concurrent writers cannot evict the oldest send at either cap", async ({ page }) => {
        const result = await page.evaluate(async () => {
            const fill = (userId, count) => Promise.all(Array.from({ length: count }, (_, i) =>
                send({ userId, clientRequestId: String(i) })));
            const first = await fill("one", 56);
            const others = await Promise.all(["two", "three", "four"].map(id => fill(id, 50)));
            const overflow = await send({ userId: "five" });
            const repeat = await send({ clientRequestId: "0" });
            const records = await box.listChatTextOutbox("one");
            const fifth = await box.listChatTextOutbox("five");
            return { count: first.filter(Boolean).length, others: others.flat().filter(Boolean).length,
                overflow, repeat, ids: records.map(record => record.client_request_id), fifth };
        });
        expect(result).toEqual({ count: 50, others: 150, overflow: false, repeat: true,
            ids: Array.from({ length: 50 }, (_, i) => String(i)), fifth: [] });
    });

    test("room warnings, confirmations and replies cannot become separate sends", async ({ page }) => {
        const result = await page.evaluate(async () => {
            const flags = [{ phoneNumberConfirmed: false }, { phoneNumberConfirmed: true }, { replyToMessageId: "older" }];
            for (const [i, options] of flags.entries()) {
                await box.putChatTextOutbox({ userId: "one", chatId: "room", clientRequestId: String(i), body: "hello", ...options });
            }
            const original = await box.listChatTextOutbox("one");
            const accepted = await Promise.all(flags.map((_, i) => send({ clientRequestId: String(i) })));
            return { accepted, original, after: await box.listChatTextOutbox("one") };
        });
        expect(result.accepted).toEqual([false, false, false]);
        expect(result.after).toEqual(result.original);
    });

    for (const phase of ["before open", "after open", "during capacity read", "during write", "write abort", "commit abort"]) {
        test("refuses stale or uncommitted sends: " + phase, async ({ page }) => {
            const result = await page.evaluate(async phase => {
                let live = phase !== "before open";
                let writes = 0;
                const count = IDBObjectStore.prototype.count;
                IDBObjectStore.prototype.count = function (...args) {
                    const request = count.apply(this, args);
                    if (phase === "during capacity read") request.addEventListener("success", () => { live = false; });
                    return request;
                };
                const original = IDBObjectStore.prototype.add;
                IDBObjectStore.prototype.add = function (...args) {
                    const request = original.apply(this, args);
                    if (this.name === "chat-text-outbox") {
                        writes++;
                        if (phase === "write abort") this.transaction.abort();
                        request.addEventListener("success", () => {
                            if (phase === "during write") live = false;
                            if (phase === "commit abort") this.transaction.abort();
                        });
                    }
                    return request;
                };
                const saved = send({ current: () => live });
                if (phase === "after open") live = false;
                const accepted = await saved;
                return { accepted, writes, rows: await box.listChatTextOutbox("one") };
            }, phase);
            const reachedWrite = ["during write", "write abort", "commit abort"].includes(phase);
            expect(result).toEqual({ accepted: false, writes: reachedWrite ? 1 : 0, rows: [] });
        });
    }

    test("no database means no queue, even though legacy room delivery can continue", async ({ page }) => {
        const result = await page.evaluate(async () => {
            Object.defineProperty(window, "indexedDB", { value: undefined });
            const queued = await send();
            const fallback = await box.putChatTextOutbox({ userId: "one", chatId: "room", clientRequestId: "request", body: "legacy" });
            return { queued, legacy: fallback?.body };
        });
        expect(result).toEqual({ queued: false, legacy: "legacy" });
    });
});
