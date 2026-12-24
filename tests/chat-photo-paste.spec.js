import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const input = page => page.locator(".chat-composer textarea");
const send = page => page.getByRole("button", { name: "Send message", exact: true });
const ready = page => page.getByRole("button", { name: "Preview selected photo" });

async function room(page, textOnly = false) {
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    await page.evaluate(async ({ path, textOnly }) => {
        const { DemoAPI } = await import(path);
        const p = DemoAPI.prototype;
        window.uploads = [];
        window.sent = [];
        const upload = p.createChatMediaUpload, send = p.sendChatMessage;
        p.createChatMediaUpload = function (owner, options) {
            uploads.push(options);
            return upload.call(this, owner, options);
        };
        p.sendChatMessage = function (owner, id, payload) {
            sent.push({ id, ...payload });
            return send.call(this, owner, id, payload);
        };
        if (textOnly) {
            const get = p.getChat;
            p.getChat = async function (...args) {
                const result = await get.apply(this, args);
                Object.assign(result.chat, { accepted_count: 1, pending_count: 1, people_request: "requested", people_request_messages_left: 2 });
                return result;
            };
        }
    }, { path: modulePath("demo-api.js"), textOnly });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator('[data-message-id="msg-n4"]')).toBeVisible();
}

async function paste(page, kind = "photo") {
    return input(page).evaluate(async (field, kind) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", "plain text");
        if (kind !== "text") {
            const blob = await (await fetch("/assets/AppIconV2.png")).blob();
            clipboardData.items.add(new File([blob], "photo.png", { type: "image/png" }));
        }
        if (kind === "slow") {
            const original = window.createImageBitmap;
            window.createImageBitmap = async (...args) => {
                await new Promise(resolve => { window.resumeDecode = resolve; });
                return original(...args);
            };
        }
        const event = new ClipboardEvent("paste", { clipboardData, cancelable: true, bubbles: true });
        // Firefox gives a made-up paste an empty clipboard; a real one has the files.
        if (event.clipboardData?.files.length !== clipboardData.files.length) Object.defineProperty(event, "clipboardData", { value: clipboardData });
        field.dispatchEvent(event);
        return event.defaultPrevented;
    }, kind);
}

test("paste previews a kept photo with no upload until Send, then sends the accompanying text", async ({ page }, info) => {
    await room(page);
    expect(await paste(page, "text")).toBe(false);
    await input(page).fill("see this");
    expect(await paste(page)).toBe(true);
    await expect(ready(page)).toBeVisible();
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await page.screenshot({ path: info.outputPath("chat-paste-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    }
    await ready(page).click();
    const viewer = page.locator("[data-chat-media-viewer]");
    await expect(viewer).toBeVisible();
    await viewer.locator("[data-close-media]").click();
    expect(await page.evaluate(() => [uploads.length, sent.length])).toEqual([0, 0]);
    await send(page).click();
    await expect.poll(() => page.evaluate(() => sent.length)).toBe(2);
    const { photos, messages } = await page.evaluate(() => ({ photos: uploads, messages: sent }));
    expect(photos).toHaveLength(1);
    expect(photos[0]).toMatchObject({ contentType: "image/jpeg", viewOnce: false, previewHash: expect.any(String), thumbnailSizeBytes: expect.any(Number) });
    expect(messages[0]).toMatchObject({ id: "chat-noah", view_once: false, media_asset_id: expect.any(String) });
    expect(messages[1]).toMatchObject({ id: "chat-noah", body: "see this" });
    await expect(input(page)).toHaveValue("");
    await expect(ready(page)).toBeHidden();
});

test("remove paste preserves the text draft and releases the preview", async ({ page }) => {
    await room(page);
    await paste(page);
    await expect(send(page)).toBeVisible();
    const src = await ready(page).locator("img").getAttribute("src");
    await input(page).fill("still here");
    await page.getByRole("button", { name: "Remove photo" }).click();
    await expect(ready(page)).toBeHidden();
    await expect(input(page)).toHaveValue("still here");
    expect(await page.evaluate(url => fetch(url).then(() => true, () => false), src)).toBe(false);
    expect(await page.evaluate(() => [uploads.length, sent.length])).toEqual([0, 0]);
});

for (const action of ["cancel", "leave", "expire"]) test("an unfinished photo paste cannot return after " + action, async ({ page }) => {
    await room(page);
    await paste(page, "slow");
    await page.waitForFunction(() => !!window.resumeDecode);
    await expect(send(page)).toBeDisabled();
    if (action === "cancel") await page.getByRole("button", { name: "Cancel photo paste" }).click();
    else if (action === "leave") {
        await page.locator(".chat-room-screen [data-chat-list]").click();
        await page.getByRole("button", { name: /Noah Williams/ }).first().click();
    } else await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await page.evaluate(() => window.resumeDecode());
    await expect(page.locator(".chat-composer")).not.toContainText("Preparing photo…");
    await expect(ready(page)).toHaveCount(0);
    expect(await page.evaluate(() => [uploads.length, sent.length])).toEqual([0, 0]);
});

test("text-only requests reject photo paste but keep normal text", async ({ page }) => {
    await room(page, true);
    await expect(page.locator(".chat-friendship-line")).toContainText("2 more messages");
    expect(await paste(page)).toBe(true);
    await expect(ready(page)).toHaveCount(0);
    await expect(send(page)).toBeHidden();
    expect(await paste(page, "text")).toBe(false);
    expect(await page.evaluate(() => [uploads.length, sent.length])).toEqual([0, 0]);
});

test("changes made while a pasted photo sends stay in the composer and a double submit uploads once", async ({ page }) => {
    await room(page);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const send = DemoAPI.prototype.sendChatMessage;
        DemoAPI.prototype.sendChatMessage = async function (...args) {
            if (args[2].media_asset_id) await new Promise(resolve => { window.resumePhoto = resolve; });
            return send.apply(this, args);
        };
    }, modulePath("demo-api.js"));
    await input(page).fill("before");
    await paste(page);
    await expect(ready(page)).toBeVisible();
    await page.locator(".chat-composer").evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
    await page.waitForFunction(() => !!window.resumePhoto);
    await input(page).fill("next message");
    await page.evaluate(() => window.resumePhoto());
    await expect(ready(page)).toBeHidden();
    await expect(input(page)).toHaveValue("next message");
    expect(await page.evaluate(() => [uploads.length, sent.length])).toEqual([1, 1]);
});

test("a ready pasted photo and full-screen preview are released at session expiry", async ({ page }) => {
    await room(page);
    await paste(page);
    await ready(page).click();
    await expect(page.locator("[data-chat-media-viewer]")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(ready(page)).toHaveCount(0);
    await expect(page.locator("[data-chat-media-viewer]")).toBeHidden();
    expect(await page.evaluate(() => [uploads.length, sent.length])).toEqual([0, 0]);
});

// Delay the housekeeping read after a real IndexedDB commit, without
// delaying a simultaneous connection-restored sweep of that same database.
async function interceptStorage(page, mode) {
    await page.evaluate(mode => {
        const { put, getAll } = IDBObjectStore.prototype;
        window.attemptedIds = [];
        window.sweepReads = 0;
        let pending = false;
        IDBObjectStore.prototype.put = function (row, ...args) {
            if (this.name === "chat-media-outbox" && row.chat_id === "chat-noah") {
                attemptedIds.push([row.upload_request_id, row.send_request_id]);
                if (mode === "promotion") {
                    if (attemptedIds.length === 2) throw new DOMException("full", "QuotaExceededError");
                    return put.call(this, row, ...args);
                }
                if (attemptedIds.length === 1) {
                    if (mode === "full") throw new DOMException("full", "QuotaExceededError");
                    const request = put.call(this, row, ...args);
                    request.addEventListener("success", () => { pending = true; });
                    return request;
                }
            }
            return put.call(this, row, ...args);
        };
        IDBObjectStore.prototype.getAll = function (...args) {
            if (this.name !== "chat-media-outbox") return getAll.apply(this, args);
            if (pending) {
                pending = false;
                if (mode === "prune") throw new Error("could not prune");
                const paused = { result: [] };
                window.resumeCleanup = () => paused.onsuccess();
                return paused;
            }
            const read = getAll.apply(this, args);
            if (window.sweeping) read.addEventListener("success", () => { window.sweepReads++; });
            return read;
        };
    }, mode);
}

test("failed cleanup after commit never offers a duplicate paste", async ({ page }) => {
    await room(page);
    await paste(page);
    await expect(ready(page)).toBeVisible();
    await interceptStorage(page, "prune");
    await send(page).click();
    await expect.poll(() => page.evaluate(() => sent.length), { timeout: 2100 }).toBe(1);
    await expect(ready(page)).toHaveCount(0);
    expect(await page.evaluate(() => new Set(attemptedIds.map(ids => ids[1])).size)).toBe(1);
});

test("a real storage retry reuses both paste request IDs", async ({ page }) => {
    await room(page);
    await paste(page);
    await expect(ready(page)).toBeVisible();
    await interceptStorage(page, "full");
    await send(page).click();
    await expect(page.locator("#toast")).toContainText("safe retry");
    expect(await page.evaluate(() => uploads.length)).toBe(0);
    await send(page).click();
    await expect.poll(() => page.evaluate(() => sent.length)).toBe(1);
    const attempts = await page.evaluate(() => attemptedIds);
    expect(attempts[1]).toEqual(attempts[0]);
});

test("a failed final storage write leaves no abandoned photo in the outbox", async ({ page }) => {
    await room(page);
    await paste(page);
    await expect(ready(page)).toBeVisible();
    await interceptStorage(page, "promotion");
    await send(page).click();
    await expect(page.locator("#toast")).toContainText("safe retry");
    await page.getByRole("button", { name: "Remove photo" }).click();
    expect(await page.evaluate(async path => {
        const { listChatMediaOutbox } = await import(path);
        return (await listChatMediaOutbox("demo-user")).length;
    }, modulePath("chat/outbox.js"))).toBe(0);
    expect(await page.evaluate(() => [uploads.length, sent.length])).toEqual([0, 0]);
});

test("text sent with a pasted photo waits in its room when the room is left before the photo finishes", async ({ page }) => {
    await room(page);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const send = DemoAPI.prototype.sendChatMessage;
        DemoAPI.prototype.sendChatMessage = async function (...args) {
            if (args[2].media_asset_id) await new Promise(resolve => { window.resumePhoto = resolve; });
            return send.apply(this, args);
        };
    }, modulePath("demo-api.js"));
    await input(page).fill("look at this");
    await paste(page);
    await expect(ready(page)).toBeVisible();
    await send(page).click();
    await page.waitForFunction(() => !!window.resumePhoto);
    await page.locator(".chat-room-screen [data-chat-list]").click();
    await expect(page.locator(".chat-list-screen")).toBeVisible();
    await page.evaluate(() => window.resumePhoto());
    await expect.poll(() => page.evaluate(() => sent.length)).toBe(1);
    await page.locator('.chat-list [data-list-key="chat-noah"]').click();
    await expect(input(page)).toHaveValue("look at this");
    expect(await page.evaluate(() => sent.filter(message => message.body).length)).toBe(0);
});

for (const leave of [true, false]) test("connection retry cannot race paste storage " + (leave ? "after leaving" : "before delivery"), async ({ page }) => {
    await room(page);
    await paste(page);
    await expect(ready(page)).toBeVisible();
    await interceptStorage(page, "pause");
    await send(page).click();
    await page.waitForFunction(() => !!window.resumeCleanup, null, { timeout: 2500 });
    if (leave) await page.locator(".chat-room-screen [data-chat-list]").click();
    await page.evaluate(() => {
        window.sweeping = true;
        window.dispatchEvent(new Event("online"));
    });
    await page.waitForFunction(() => window.sweepReads >= 4, null, { timeout: 3000 });
    expect(await page.evaluate(() => [uploads.length, sent.length])).toEqual([0, 0]);
    await page.evaluate(() => window.resumeCleanup());
    if (leave) {
        await expect.poll(() => page.evaluate(async path => {
            const { listChatMediaOutbox } = await import(path);
            return (await listChatMediaOutbox("demo-user")).length;
        }, modulePath("chat/outbox.js"))).toBe(0);
    } else {
        await expect(ready(page)).toHaveCount(0);
    }
    expect(await page.evaluate(() => [uploads.length, sent.length])).toEqual(leave ? [0, 0] : [1, 1]);
});
