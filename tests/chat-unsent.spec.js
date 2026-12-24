import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Messages that haven't been sent: what the person typed or chose stays until
// it is sent or they remove it, and never goes anywhere else.
const composer = (page) => page.locator(".chat-composer textarea");
const bubble = (page, text) => page.locator(".chat-message.mine").filter({ hasText: text });

async function signIn(page) {
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(composer(page)).toBeVisible();
    await page.evaluate(async ([outbox, chats]) => {
        window.box = await import(outbox);
        window.view = (await import(chats)).ensureView();
        window.store = view.store;
    }, [modulePath("chat/outbox.js"), modulePath("routes/chats.js")]);
    await page.waitForFunction(() => window.viewer && !store.state.loadingRoom);
}

// `window.viewer` is the demo server, once the room has read from it.
async function hook(page) {
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const original = DemoAPI.prototype.getChat;
        DemoAPI.prototype.getChat = function (...args) {
            window.viewer = this;
            return original.apply(this, args);
        };
    }, modulePath("demo-api.js"));
}

async function room(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=chats&chat=chat-noah${query}`);
    await hook(page);
    await signIn(page);
}

async function reload(page) {
    await page.reload();
    await hook(page);
    await signIn(page);
}

async function open(page, name) {
    await page.locator('[data-chat-screen="room"]').getByRole("button", { name: "Back to chats" }).click();
    await page.getByRole("button", { name }).first().click();
    await expect(composer(page)).toBeVisible();
    await page.waitForFunction(() => !store.state.loadingRoom);
}

const savedText = (page) => page.evaluate(() => JSON.stringify(sessionStorage));

test("typed text and its reply stay through a reload until they are sent", async ({ page }) => {
    await room(page);
    await page.locator('[data-message-menu="msg-n4"]').click();
    await page.locator('[data-reply-message="msg-n4"]').click();
    await composer(page).fill("only for Noah\nline two\nline three");
    const tall = await composer(page).evaluate((field) => field.offsetHeight);
    await reload(page);
    await expect(composer(page)).toHaveValue("only for Noah\nline two\nline three");
    await expect(page.locator(".chat-reply-draft")).toBeVisible();
    expect(await composer(page).evaluate((field) => field.offsetHeight)).toBe(tall);
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(composer(page)).toHaveValue("");
    await expect(bubble(page, "only for Noah")).toHaveCount(1);
    expect(await page.evaluate(() => store.messages().at(-1).reply_to_message_id)).toBe("msg-n4");
    await reload(page);
    await expect(composer(page)).toHaveValue("");
});

// ChatRoomView holds the text on iPhone, and goes with it.
test("leaving a room forgets its typed text and reply, and no other room gets them", async ({ page }) => {
    await room(page);
    await page.locator('[data-message-menu="msg-n4"]').click();
    await page.locator('[data-reply-message="msg-n4"]').click();
    await composer(page).fill("only for Noah\nline two\nline three");
    const tall = await composer(page).evaluate((field) => field.offsetHeight);
    // Saved the way a phone does it when the app goes to the background.
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    expect(await savedText(page)).toContain("only for Noah");
    await open(page, /Weekend Crew/);
    await expect(composer(page)).toHaveValue("");
    await expect(page.locator(".chat-reply-draft")).toBeHidden();
    expect(await composer(page).evaluate((field) => field.offsetHeight)).toBeLessThan(tall);
    expect(await savedText(page)).not.toContain("only for Noah");
    await open(page, /Noah Williams/);
    await expect(composer(page)).toHaveValue("");
    await expect(page.locator(".chat-reply-draft")).toBeHidden();
});

for (const how of ["another account", "sign-out"]) test("a draft is gone after " + how, async ({ page }) => {
    await room(page);
    await composer(page).fill("private words");
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).toContain("private words");
    await page.evaluate(async (how) => {
        if (how === "sign-out") await view.beforeSessionEnd();
        else {
            viewer.user = { id: "other-viewer" };
            await view.activate({ isCurrent: () => true });
        }
    }, how);
    await expect(composer(page)).toHaveValue("");
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain("private words");
});

async function pastePhoto(page) {
    await composer(page).evaluate(async (field) => {
        const clipboardData = new DataTransfer();
        const blob = await (await fetch("/assets/AppIconV2.png")).blob();
        clipboardData.items.add(new File([blob], "photo.png", { type: "image/png" }));
        // Firefox gives a made-up paste an empty clipboard; a real one has the files.
        const paste = new ClipboardEvent("paste", { clipboardData, cancelable: true, bubbles: true });
        if (!paste.clipboardData?.files.length) Object.defineProperty(paste, "clipboardData", { value: clipboardData });
        field.dispatchEvent(paste);
    });
    await expect(page.getByRole("button", { name: "Preview selected photo" })).toBeVisible();
    await page.getByRole("button", { name: "Send message", exact: true }).click();
}

const savedUploads = (page) => page.evaluate(async () => (await box.listChatMediaOutbox("demo-user")).length);
const remove = (page) => page.getByRole("button", { name: "Remove unsent media" });

for (const inFlight of [false, true]) test("Delete takes an unsent photo back for good" + (inFlight ? ", also while a retry is uploading it" : ""), async ({ page }) => {
    await room(page);
    await page.evaluate(() => {
        window.sent = [];
        window.uploads = 0;
        const { createChatMediaUpload, sendChatMessage } = Object.getPrototypeOf(viewer);
        viewer.sendChatMessage = function (owner, chatId, payload) { sent.push(payload); return sendChatMessage.call(this, owner, chatId, payload); };
        viewer.createChatMediaUpload = async function (...args) {
            uploads += 1;
            if (uploads === 1) throw Object.assign(new Error("Offline"), { status: 503 });
            await new Promise((resolve) => { window.resumeUpload = resolve; });
            return createChatMediaUpload.apply(this, args);
        };
    });
    await pastePhoto(page);
    await expect(remove(page)).toBeVisible();
    expect(await savedUploads(page)).toBe(1);
    if (inFlight) {
        await page.evaluate(async () => {
            const [record] = await box.listChatMediaOutbox("demo-user");
            await box.patchChatMediaOutbox(record.id, { next_attempt_at: 0 });
            await view.activate({ isCurrent: () => true });
        });
        await page.waitForFunction(() => !!window.resumeUpload);
    }
    await remove(page).click();
    await expect(remove(page)).toHaveCount(0);
    await expect.poll(() => savedUploads(page)).toBe(0);
    await page.evaluate(() => window.resumeUpload?.());
    await page.waitForTimeout(500);
    expect(await savedUploads(page)).toBe(0);
    expect(await page.evaluate(() => sent)).toEqual([]);
});

test("a refused text says why instead of offering a retry; one that can still go offers it", async ({ page }) => {
    await room(page);
    await page.evaluate(() => {
        viewer.sendChatMessage = async (owner, chatId, { body }) => {
            throw Object.assign(new Error("You can't message this person."), { name: "APIError", status: body === "refused" ? 403 : 503 });
        };
    });
    for (const text of ["refused", "try later"]) {
        await composer(page).fill(text);
        await page.getByRole("button", { name: "Send message", exact: true }).click();
    }
    await expect(bubble(page, "refused").locator(".chat-send-failure")).toHaveText("Can't send · You can't message this person.");
    await expect(bubble(page, "refused").getByRole("button", { name: /Tap to retry/ })).toHaveCount(0);
    await expect(bubble(page, "try later").getByRole("button", { name: "Not sent. Tap to retry" })).toBeVisible();
    await bubble(page, "refused").locator("[data-message-menu]").click();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(bubble(page, "refused")).toHaveCount(0);
});

const retry = (page) => page.getByRole("button", { name: "Not sent. Tap to retry" });

test("an unsent photo is still there after leaving and a reload, and a tap sends it once", async ({ page }) => {
    await room(page);
    await page.evaluate(() => { viewer.createChatMediaUpload = async () => { throw Object.assign(new Error("Offline"), { status: 503 }); }; });
    await pastePhoto(page);
    await expect(retry(page)).toBeVisible();
    await open(page, /Weekend Crew/);
    await expect(retry(page)).toHaveCount(0);
    await open(page, /Noah Williams/);
    await expect(retry(page)).toHaveCount(1);

    // Its own retries are over, so only the person's tap sends it.
    await page.evaluate(async () => {
        const [record] = await box.listChatMediaOutbox("demo-user");
        await box.patchChatMediaOutbox(record.id, { attempts: 4, created_at: record.created_at - 60_000 });
    });
    await reload(page);
    await expect(retry(page)).toHaveCount(1);
    await expect(page.locator(".chat-message.failed img").first()).toHaveJSProperty("complete", true);
    expect(await page.locator(".chat-message.failed img").first().evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
    await page.evaluate(() => {
        window.sent = [];
        const { sendChatMessage } = Object.getPrototypeOf(viewer);
        const held = new Promise((resolve) => { window.release = resolve; });
        viewer.sendChatMessage = async function (owner, chatId, payload) { sent.push(payload); await held; return sendChatMessage.call(this, owner, chatId, payload); };
    });
    await retry(page).click();
    await expect(retry(page)).toHaveCount(0);
    // A minute old, but this try has only just begun.
    await expect(page.locator(".chat-message.sending")).toHaveCount(1);
    await expect(page.getByText("Still sending photo…")).toHaveCount(0);
    await page.evaluate(() => release());
    await expect(page.locator(".chat-message.failed, .chat-message.sending")).toHaveCount(0);
    await expect.poll(() => savedUploads(page)).toBe(0);
    expect(await page.evaluate(() => sent.length)).toBe(1);
    expect(await page.evaluate(() => store.messages().filter((message) => message.client_request_id === sent[0].client_request_id).length)).toBe(1);
});

test("Delete on an unsent Memento gives today's Memento back", async ({ page }) => {
    await room(page);
    await page.evaluate(async () => {
        const now = new Date(), two = (value) => String(value).padStart(2, "0");
        await box.putChatMediaOutbox({
            id: "demo-user:memento:kept", user_id: "demo-user", kind: "memento", request_id: "kept", chat_id: "chat-friends", chat_ids: ["chat-friends"],
            file: new File([await (await fetch("/assets/AppIconV2.png")).blob()], "memento.jpg", { type: "image/jpeg" }), caption: null, attempts: 4,
            ledger_date: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`,
        });
    });
    await open(page, /Weekend Crew/);
    await expect(retry(page)).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Take a Memento" })).toHaveCount(0);
    await remove(page).click();
    await expect(remove(page)).toHaveCount(0);
    await expect.poll(() => savedUploads(page)).toBe(0);
    await expect(page.getByRole("button", { name: "Take a Memento" })).toBeVisible();
});

const rowsOnScreen = (page) => page.locator(".chat-message.mine").evaluateAll((rows) => rows.slice(-3).map((row) => row.querySelector(".chat-group-block") ? "block" : row.textContent.includes("words with them") ? "words" : row.textContent.includes("after the photos") ? "after" : "other"));

async function sendBlock(page) {
    await page.locator("[data-open-chat-media]").click();
    await page.locator(".chat-media-file-input").setInputFiles([1, 2, 3].map((number) => `tests/fixtures/for-you/photo${number}.jpg`));
    await expect(page.locator(".chat-group-strip li img")).toHaveCount(3);
    await composer(page).fill("words with them");
    // Saved as a draft, as when the app goes to the background.
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(retry(page)).toBeVisible();
}

test("an unsent block of photos stays once and in place through a resync and a reload, and Delete removes it for good", async ({ page }) => {
    await room(page, "&photogroups=1");
    await page.evaluate(() => {
        window.posts = 0;
        viewer.sendChatPhotos = async () => { posts += 1; throw Object.assign(new Error("Offline"), { status: 503 }); };
        const { sendChatMessage } = Object.getPrototypeOf(viewer);
        viewer.sendChatMessage = function (owner, chatId, payload) {
            if (payload.body === "after the photos") throw Object.assign(new Error("Offline"), { status: 503 });
            return sendChatMessage.call(this, owner, chatId, payload);
        };
    });
    await sendBlock(page);
    // The words went with the photos, so no draft of them is left to come back.
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain("words with them");
    await composer(page).fill("after the photos");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(retry(page)).toHaveCount(2);
    expect(await rowsOnScreen(page)).toEqual(["block", "words", "after"]);
    await page.evaluate(() => view.openChat("chat-noah", { updateHistory: false, force: true }));
    await expect(retry(page)).toHaveCount(2);
    expect(await rowsOnScreen(page)).toEqual(["block", "words", "after"]);
    expect(await savedUploads(page)).toBe(1);

    await reload(page);
    await expect(page.locator(".chat-group-block.tiles-3")).toHaveCount(1);
    await expect(composer(page)).toHaveValue("");
    // Deleted while the outbox is busy with the upload before it.
    const uploads = await page.evaluate(async () => {
        const [block] = await box.listChatMediaOutbox("demo-user");
        await box.putChatMediaOutbox({
            id: "demo-user:chat-media:before", user_id: "demo-user", kind: "chat_media", chat_id: "chat-friends", content_type: "image/jpeg", created_at: block.created_at - 1000,
            file: new File(["photo"], "before.jpg", { type: "image/jpeg" }), upload_request_id: "before", send_request_id: "before",
        });
        await box.patchChatMediaOutbox(block.id, { attempts: 1, next_attempt_at: 0 });
        window.posts = 0;
        viewer.sendChatPhotos = async () => { posts += 1; return { items: [] }; };
        const { createChatMediaUpload } = Object.getPrototypeOf(viewer);
        viewer.createChatMediaUpload = async function (...args) { await new Promise((resolve) => { window.resumeUpload = resolve; }); return createChatMediaUpload.apply(this, args); };
        await view.activate({ isCurrent: () => true });
        return (await box.listChatMediaOutbox("demo-user")).length;
    });
    expect(uploads).toBe(2);
    await page.waitForFunction(() => !!window.resumeUpload);
    await remove(page).click();
    await expect(page.locator(".chat-group-block")).toHaveCount(0);
    // The words were never sent: they are back to be sent or changed.
    await expect(composer(page)).toHaveValue("words with them");
    await page.evaluate(() => window.resumeUpload());
    await expect.poll(() => savedUploads(page)).toBe(0);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => posts)).toBe(0);
    await expect(page.locator(".chat-group-block")).toHaveCount(0);
});
