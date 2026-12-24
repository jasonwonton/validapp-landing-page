import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Save to Photos in the chat viewer (iOS ChatMediaViewer, ChatPhotoExport):
// the share sheet or a download, "Saved" after, and the chat is told once.

const viewer = (page) => page.locator("[data-chat-media-viewer]");
const phone = (page) => viewer(page).locator("[data-viewer-phone]");
const told = (page) => page.evaluate(() => (window.__demoSafetyCalls || []).filter((call) => call.kind === "recordChatCapture"));

/** Noah's photo with a caption open in the viewer. `share`: how the share sheet answers, or null for a browser without one. */
async function open(page, { share = null, label = "Save" } = {}) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&chat=chat-noah");
    await page.evaluate(async ({ path, share }) => {
        window.shared = [];
        navigator.canShare = () => share !== null;
        navigator.share = async ({ files }) => {
            window.shared.push({ name: files[0].name, type: files[0].type, size: files[0].size });
            if (window.shareAnswer) throw new DOMException("no", window.shareAnswer);
        };
        window.shareAnswer = share;
        const { DemoAPI } = await import(path);
        const { getChatMessages } = DemoAPI.prototype;
        DemoAPI.prototype.getChatMessages = function (...args) {
            Object.assign(this.chatMessages["chat-noah"][2], { kind: "photo", body: null, photo_image_url: "../assets/app/aura.webp", media_text_overlay: { text: "On my way", x: 0.5, y: 0.75 } });
            return getChatMessages.apply(this, args);
        };
    }, { path: modulePath("demo-api.js"), share });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.locator('[data-open-chat-media-message="msg-n3"]').click();
    await expect(phone(page)).toHaveText(label);
}

test("a kept photo saves with its caption, says Saved, and tells the chat once", async ({ page }) => {
    await open(page, { share: "" });
    // Under Save in chat, the same size and left edge.
    const chat = await viewer(page).locator("[data-viewer-save]").boundingBox(), own = await phone(page).boundingBox();
    expect(own.x).toBe(chat.x);
    expect(own.y).toBe(chat.y + chat.height + 8);
    await phone(page).click();
    await expect(phone(page)).toHaveText("Saved");
    await expect(phone(page)).toBeDisabled();
    const [file] = await page.evaluate(() => window.shared);
    expect(file.name).toMatch(/^valid-\d{4}-\d{2}-\d{2}\.jpg$/);
    expect(file.type).toBe("image/jpeg");
    const calls = await told(page);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ chatId: "chat-noah", capture_kind: "photo_save", target_message_id: "msg-n3" });
    expect(calls[0].client_request_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await page.evaluate(() => localStorage.getItem("valid:chat-save-notices"))).toBeNull();
});

test.describe("on an iPhone", () => {
    test.use({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1" });
    test("the button says Save to Photos", async ({ page }) => {
        await open(page, { share: "", label: "Save to Photos" });
        await phone(page).click();
        await expect(phone(page)).toHaveText("Saved");
    });
});

test("closing the share sheet saves nothing and tells nobody", async ({ page }) => {
    await open(page, { share: "AbortError" });
    await phone(page).click();
    await expect.poll(() => page.evaluate(() => window.shared.length)).toBe(1);
    await expect(phone(page)).toHaveText("Save");
    await expect(phone(page)).toBeEnabled();
    expect(await told(page)).toHaveLength(0);
});

test("a browser without a share sheet downloads the photo", async ({ page }) => {
    await open(page);
    const [download] = await Promise.all([page.waitForEvent("download"), phone(page).click()]);
    expect(download.suggestedFilename()).toMatch(/^valid-.*\.jpg$/);
    await expect(phone(page)).toHaveText("Saved");
});

test("a link that ran out is read again with a new one", async ({ page }) => {
    await open(page, { share: "" });
    await page.evaluate(() => {
        const { fetch } = window;
        let refused = false;
        window.fetch = (url, ...rest) => {
            if (refused || !String(url).includes("aura.webp")) return fetch(url, ...rest);
            refused = true;
            return Promise.resolve(new Response("", { status: 403 }));
        };
    });
    await phone(page).click();
    await expect(phone(page)).toHaveText("Saved");
    expect(await told(page)).toHaveLength(1);
});

test("a photo that can't be read says so in the iPhone's words", async ({ page }) => {
    await open(page, { share: "" });
    await page.evaluate(() => {
        const { fetch } = window;
        window.fetch = (url, ...rest) => String(url).includes("aura.webp") ? Promise.resolve(new Response("", { status: 500 })) : fetch(url, ...rest);
    });
    await phone(page).click();
    await expect(viewer(page).locator("[data-viewer-save-error]")).toHaveText("Couldn't save this photo. Open the photo fully and try again.");
    await expect(phone(page)).toHaveText("Save");
    expect(await told(page)).toHaveLength(0);
});

test("a notice that couldn't be sent goes the next time Chats opens", async ({ page }) => {
    await open(page, { share: "" });
    await page.evaluate(() => { window.__demoSafetyFailure = { recordChatCapture: { status: 503, message: "down" } }; });
    await phone(page).click();
    await expect(phone(page)).toHaveText("Saved");
    await expect.poll(() => told(page)).toHaveLength(1);
    const waiting = await page.evaluate(() => JSON.parse(localStorage.getItem("valid:chat-save-notices")));
    expect(waiting).toHaveLength(1);
    await page.evaluate(() => { window.__demoSafetyFailure = null; window.__demoSafetyCalls = []; });
    await viewer(page).getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: "Back to chats" }).click();
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect.poll(() => told(page)).toHaveLength(1);
    // The same notice, so the server counts it once.
    expect((await told(page))[0].client_request_id).toBe(waiting[0].requestId);
    await expect.poll(() => page.evaluate(() => localStorage.getItem("valid:chat-save-notices"))).toBeNull();
});
