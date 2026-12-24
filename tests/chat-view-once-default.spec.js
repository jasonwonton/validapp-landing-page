import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// A photo from the library, or pasted, stays in the chat; one just taken with
// the camera opens once. Videos keep opening once (CaptureReviewItem.startsViewOnce).
// Added to the project's own options: the DGX names a browser there that plays MP4.
test.use({ launchOptions: async ({ launchOptions, browserName }, use) => use(browserName === "chromium" ? { ...launchOptions, args: [...(launchOptions.args || []), "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } : launchOptions) });
test.skip(({ browserName }) => browserName !== "chromium", "Synthetic hardware capture is Chromium-only.");

const PHOTO = "assets/AppIconV2.png";
const camera = (page) => page.locator("[data-chat-media-dialog]");
const shoot = async (page) => {
    const shutter = camera(page).getByRole("button", { name: "Take photo", exact: true });
    await expect(shutter).toBeEnabled();
    await shutter.click();
};
const pick = (page, file = PHOTO) => camera(page).locator(".chat-media-file-input").setInputFiles(file);
const retake = (page) => camera(page).locator("[data-retake-chat-photo]").click();
const toggle = (page) => camera(page).getByRole("switch", { name: "View once" });
const send = (page) => camera(page).locator(".chat-media-publish");
const sends = (page) => page.evaluate(() => window.sends);

async function starts(page, once) {
    await expect(send(page)).toBeEnabled();
    await expect(toggle(page)).toHaveAttribute("aria-checked", String(once));
    await expect(camera(page).locator(".send-pill-subtitle")).toHaveText(once ? "View once" : "Keep in chat");
}

async function signIn(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&tab=chats${query}`);
    await page.evaluate(async (source) => {
        const { DemoAPI } = await import(source);
        const original = DemoAPI.prototype.sendChatMessage;
        window.sends = [];
        DemoAPI.prototype.sendChatMessage = async function (user, chat, payload) {
            if (window.offline) throw Object.assign(new Error("offline"), { status: 503 });
            if (payload.media_asset_id) window.sends.push({ once: payload.view_once, reply: payload.reply_to_message_id || null });
            return original.call(this, user, chat, payload);
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
}

async function room(page, query = "") {
    await signIn(page, `&chat=chat-noah${query}`);
    await expect(page.locator('[data-message-id="msg-n1"]')).toBeVisible();
}
const openCamera = (page) => page.getByRole("button", { name: "Open camera" }).click();

test("the room's camera: a shot opens once, a library photo stays, and a retake starts from its own default", async ({ page }) => {
    await room(page);
    await openCamera(page);
    await shoot(page);
    await starts(page, true);
    await toggle(page).click();
    await starts(page, false);
    // Shot again: the last choice is not carried over.
    await retake(page);
    await shoot(page);
    await starts(page, true);
    // A pick after a shot is a pick.
    await retake(page);
    await pick(page);
    await starts(page, false);
    await toggle(page).click();
    await starts(page, true);
    // Another pick, then a shot after a pick, which is a shot.
    await retake(page);
    await pick(page);
    await starts(page, false);
    await retake(page);
    await shoot(page);
    await starts(page, true);
    await send(page).click();
    await expect.poll(() => sends(page)).toEqual([{ once: true, reply: null }]);
    await openCamera(page);
    await pick(page);
    await starts(page, false);
    await send(page).click();
    await expect.poll(() => sends(page)).toEqual([{ once: true, reply: null }, { once: false, reply: null }]);
});

test("a photo that replies to a message keeps the same defaults", async ({ page }) => {
    await room(page);
    for (const [take, once] of [[pick, false], [shoot, true]]) {
        await page.locator('[data-message-menu="msg-n1"]').click({ force: true });
        await page.locator('[data-reply-message="msg-n1"]:visible').click();
        await openCamera(page);
        await take(page);
        await starts(page, once);
        await send(page).click();
        await expect.poll(() => sends(page).then((all) => all.at(-1))).toEqual({ once, reply: "msg-n1" });
    }
});

test("a pasted photo stays in the chat", async ({ page }) => {
    await room(page);
    await page.locator(".chat-composer textarea").evaluate(async (input) => {
        const blob = await (await fetch("/assets/AppIconV2.png")).blob(), data = new DataTransfer();
        data.items.add(new File([blob], "photo.png", { type: "image/png" }));
        // Firefox gives a made-up paste an empty clipboard; a real one has the files.
        const paste = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
        if (!paste.clipboardData?.files.length) Object.defineProperty(paste, "clipboardData", { value: data });
        input.dispatchEvent(paste);
    });
    await page.locator(".chat-send-button").click();
    await expect.poll(() => sends(page)).toEqual([{ once: false, reply: null }]);
});

test("the main camera and Send to follow the photo, not the last choice", async ({ page }) => {
    await signIn(page);
    for (const [take, once, caption] of [[shoot, true, "Chats open once"], [pick, false, "Stays in the chats"]]) {
        await page.evaluate(() => localStorage.setItem("valid.mementoPosted.demo-user", JSON.stringify({ date: new Date().toLocaleDateString("en-CA"), chatIds: ["chat-friends", "chat-mateo"] })));
        await page.getByRole("button", { name: "Camera", exact: true }).click();
        await take(page);
        await starts(page, once);
        await send(page).click();
        const sheet = page.getByRole("dialog", { name: "Send to" });
        await sheet.getByRole("button", { name: "Noah Williams", exact: true }).click();
        await expect(sheet.locator(".send-to-caption")).toHaveText(caption);
        await sheet.locator(".send-to-send").click();
        await expect(camera(page)).toBeHidden();
        await expect.poll(() => sends(page).then((all) => all.at(-1))).toEqual({ once, reply: null });
    }
});

test("a photo that failed to send keeps the choice it was sent with after a reload", async ({ page }) => {
    await room(page);
    await page.evaluate(() => { window.offline = true; });
    await openCamera(page);
    await pick(page);
    await toggle(page).click();
    await starts(page, true);
    await send(page).click();
    await expect(page.locator(".chat-message.mine.failed .chat-view-once-card")).toHaveCount(1);
    await room(page);
    await expect.poll(() => sends(page), { timeout: 15_000 }).toEqual([{ once: true, reply: null }]);
});

test("a video from the library still opens once", async ({ page }) => {
    await room(page, "&ingest=1");
    await openCamera(page);
    await camera(page).locator(".chat-media-file-input").evaluate(async (input) => {
        const canvas = Object.assign(document.createElement("canvas"), { width: 64, height: 96 }), context = canvas.getContext("2d");
        const recorder = new MediaRecorder(canvas.captureStream(20), { mimeType: "video/webm" }), chunks = [];
        recorder.ondataavailable = (event) => chunks.push(event.data);
        const paint = setInterval(() => { context.fillStyle = `hsl(${performance.now() % 360} 80% 50%)`; context.fillRect(0, 0, 64, 96); }, 40);
        recorder.start();
        await new Promise((resolve) => setTimeout(resolve, 900));
        await new Promise((resolve) => { recorder.onstop = resolve; recorder.stop(); });
        clearInterval(paint);
        const data = new DataTransfer();
        data.items.add(new File(chunks, "clip.webm", { type: "video/webm" }));
        input.files = data.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await starts(page, true);
});

test("without our camera, a photo just taken in the phone's own menu opens once and an older one stays", async ({ page }) => {
    await page.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("denied", "NotAllowedError"); };
    });
    await room(page);
    const library = camera(page).getByRole("button", { name: "Photo library", exact: true });
    const choose = async (age) => {
        await expect(camera(page).getByRole("button", { name: /try camera again/i })).toBeVisible();
        const chooser = page.waitForEvent("filechooser");
        await library.click();
        await chooser;
        await camera(page).locator(".chat-media-file-input").evaluate(async (input, [source, age]) => {
            const data = new DataTransfer();
            data.items.add(new File([await (await fetch(source)).blob()], "photo.png", { type: "image/png", lastModified: Date.now() - age }));
            input.files = data.files;
            input.dispatchEvent(new Event("change", { bubbles: true }));
        }, [`../${PHOTO}`, age]);
    };
    await openCamera(page);
    await choose(0);
    await starts(page, true);
    await retake(page);
    await choose(86_400_000);
    await starts(page, false);
});
