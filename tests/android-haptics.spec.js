import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";
import { captureMemento } from "./fixtures/synthetic-camera.js";

// Vibrations an Android phone is asked for, counted at navigator.vibrate: the
// places the iPhone app plays a haptic, one per tap and none while scrolling.
// preferences.js keeps every value at 40 ms or less.
const KINDS = { "15": "light", "22": "medium", "25": "heavy", "16,40,24": "success", "24,40,24": "warning", "30,40,30": "error" };

test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== "android", "Android vibration");
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, "userAgent", { configurable: true, get: () => "Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36" });
        window.vibrations = [];
        Object.defineProperty(navigator, "vibrate", { configurable: true, value: (pattern) => { vibrations.push(String(pattern)); return true; } });
    });
});

const kinds = async (page) => (await page.evaluate(() => vibrations)).map((pattern) => KINDS[pattern] || pattern);
/** Let an earlier tick's 80 ms quiet window pass, then forget it. */
const clear = async (page) => { await page.waitForTimeout(150); await page.evaluate(() => { vibrations.length = 0; }); };
/** What was felt, once anything late (a second buzz) has had time to arrive. */
async function felt(page, expected) {
    await expect.poll(() => kinds(page)).toEqual(expected);
    await page.waitForTimeout(400);
    expect(await kinds(page)).toEqual(expected);
}
async function open(page, query) {
    await page.goto(`/app/?demo=1&signin=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).tap();
}
async function room(page) {
    await open(page, "&tab=chats&chat=chat-noah");
    await expect(page.locator('[data-message-id="msg-n4"]')).toBeVisible();
    await page.evaluate(async (path) => { await import(path); }, modulePath("chat/room-tools.js"));
}
/** A finger drawn over the page: `distance` below 0 scrolls down. */
async function scroll(page, distance, from) {
    const session = await page.context().newCDPSession(page);
    const touch = (type, y) => session.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x: 180, y }] });
    await touch("touchStart", from);
    for (let step = 1; step <= 12; step += 1) { await touch("touchMove", from + (distance * step) / 12); await page.waitForTimeout(16); }
    await touch("touchEnd");
    await session.detach();
}

test("data-haptic names the kind, gives a link or row its tick, and manual gives none", async ({ page }) => {
    await open(page, "");
    await expect(page.getByRole("button", { name: "Chats", exact: true })).toBeVisible();
    await page.evaluate(() => {
        const host = document.createElement("div");
        host.id = "hapticProbe";
        // Above the app, so the taps land on it.
        host.popover = "manual";
        host.innerHTML = `<button>plain</button><button data-haptic="medium">medium</button><button data-haptic="success">success</button><button data-haptic="manual">manual</button><a href="#probe" data-haptic="light">link</a><div role="button" data-haptic="selection">row</div><a href="#probe">quiet link</a>`;
        host.addEventListener("click", (event) => event.preventDefault());
        document.body.append(host);
        host.showPopover();
    });
    const probe = page.locator("#hapticProbe");
    for (const [name, expected] of [["plain", ["light"]], ["medium", ["medium"]], ["success", ["success"]], ["manual", []], ["link", ["light"]], ["row", ["light"]], ["quiet link", []]]) {
        await clear(page);
        await probe.getByText(name, { exact: true }).tap();
        await felt(page, expected);
    }
});

test("a confirm sheet's own button is a medium, Cancel a light", async ({ page }) => {
    await open(page, "");
    await expect(page.getByRole("button", { name: "Chats", exact: true })).toBeVisible();
    for (const [name, expected] of [["Remove", ["medium"]], ["Cancel", ["light"]]]) {
        await page.evaluate(async (path) => { const { confirmSheet } = await import(path); void confirmSheet({ title: "Remove it?", confirmLabel: "Remove" }); }, modulePath("ui-dialogs.js"));
        await clear(page);
        await page.getByRole("dialog", { name: "Remove it?" }).getByRole("button", { name, exact: true }).tap();
        await felt(page, expected);
    }
});

test("chats: a recent chat ticks once, and scrolling the list or the room never does", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 560 });
    await open(page, "&tab=chats");
    const recent = page.locator(".chat-recent-link").first();
    await expect(recent).toBeVisible();
    await clear(page);
    const list = page.locator(".chat-list");
    const top = (await list.boundingBox()).y;
    await scroll(page, -160, 460);
    await expect.poll(async () => (await list.boundingBox()).y).toBeLessThan(top - 40);
    await scroll(page, 160, 260);
    await felt(page, []);
    await recent.tap();
    await expect(page.locator('[data-chat-screen="room"]')).toBeVisible();
    await felt(page, ["light"]);
    await page.setViewportSize({ width: 360, height: 420 });
    const timeline = page.locator(".chat-timeline");
    await clear(page);
    const before = await timeline.evaluate((node) => node.scrollTop);
    await scroll(page, 160, 160);
    await expect.poll(() => timeline.evaluate((node) => node.scrollTop)).not.toBe(before);
    await scroll(page, -160, 320);
    await felt(page, []);
});

test("room: saving and replying to a message are felt once each", async ({ page }) => {
    await room(page);
    const message = page.locator('[data-message-id="msg-n3"]');
    await clear(page);
    await message.locator(".chat-bubble p").first().tap();
    await expect(message.locator(".chat-saved-label")).toBeVisible();
    await felt(page, ["light"]);

    await clear(page);
    const bubble = message.locator(".chat-bubble");
    const send = (type, clientX) => bubble.dispatchEvent(type, { pointerType: "touch", isPrimary: true, button: 0, pointerId: 88, clientX, clientY: 200 });
    await send("pointerdown", 110);
    await send("pointermove", 180);
    await send("pointerup", 180);
    await expect(page.locator(".chat-reply-draft")).toBeVisible();
    await felt(page, ["light"]);
});

test("room: a text is one light at the tap, and an error only when it fails", async ({ page }) => {
    // A slow phone: each read or write of the unsent-message store takes 100 ms.
    await page.addInitScript(() => {
        const { get, set } = Object.getOwnPropertyDescriptor(IDBRequest.prototype, "onsuccess");
        Object.defineProperty(IDBRequest.prototype, "onsuccess", { configurable: true, get, set(done) { set.call(this, done && ((event) => setTimeout(() => done.call(this, event), 100))); } });
    });
    await room(page);
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const send = DemoAPI.prototype.sendChatMessage;
        DemoAPI.prototype.sendChatMessage = async function (...args) {
            await new Promise((done) => setTimeout(done, 200));
            if (window.sendFails) throw Object.assign(new Error("Offline"), { status: 503 });
            return send.apply(this, args);
        };
    }, modulePath("demo-api.js"));
    const box = page.locator(".chat-composer textarea"), button = page.getByRole("button", { name: "Send message", exact: true });

    await box.fill("sent once");
    await clear(page);
    await button.tap();
    await expect(page.locator(".chat-message.mine", { hasText: "sent once" })).toBeVisible();
    await page.waitForTimeout(700);
    await felt(page, ["light"]);

    await page.evaluate(() => { window.sendFails = true; });
    await box.fill("not sent");
    await clear(page);
    await button.tap();
    await expect(page.locator(".chat-message.failed", { hasText: "not sent" })).toBeVisible();
    await felt(page, ["light", "error"]);

    // The failed bubble itself retries, and is felt like a button.
    await page.evaluate(() => { window.sendFails = false; });
    await clear(page);
    await page.locator(".chat-message.failed", { hasText: "not sent" }).locator("[data-message-bubble] p").first().tap();
    await expect(page.locator(".chat-message.failed")).toHaveCount(0);
    await page.waitForTimeout(700);
    await felt(page, ["light"]);
});

test("room: a held replay is one heavy, and letting go adds nothing", async ({ page }) => {
    await room(page);
    await page.getByRole("button", { name: "Photo · Tap to view", exact: true }).tap();
    const viewer = page.getByRole("dialog", { name: "Chat media", exact: true });
    await viewer.getByRole("button", { name: "Close", exact: true }).tap();
    const card = page.getByRole("button", { name: "Photo · Hold to replay", exact: true });
    await expect(card).toBeVisible();
    await clear(page);
    const box = await card.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(page.getByRole("button", { name: "Photo · Tap to replay", exact: true })).toBeVisible();
    await page.waitForTimeout(150);
    await page.mouse.up();
    await felt(page, ["heavy"]);
});

test("a voice note let go of is felt as it stops", async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
        class Recorder extends EventTarget {
            static isTypeSupported(type) { return type.startsWith("audio/mp4"); }
            constructor(stream) { super(); Object.assign(this, { stream, state: "inactive" }); }
            start() { this.state = "recording"; }
            stop() { this.state = "inactive"; this.dispatchEvent(new MessageEvent("dataavailable", { data: new Blob(["voice"], { type: "audio/mp4" }) })); this.dispatchEvent(new Event("stop")); }
        }
        Object.defineProperty(window, "MediaRecorder", { configurable: true, value: Recorder });
    });
    await room(page);
    for (const end of ["release", "cancel"]) {
        const mic = page.locator(".chat-mic-button");
        await expect(mic).toBeEnabled();
        const box = await mic.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await expect(page.getByRole("button", { name: "Stop recording and preview" })).toBeVisible();
        if (end === "cancel") await page.mouse.move(box.x + box.width / 2 - 100, box.y + box.height / 2);
        await clear(page);
        await page.mouse.up();
        await felt(page, ["light"]);
        if (end === "release") await page.getByRole("button", { name: "Delete", exact: true }).tap();
    }
});

test("the reaction picker opens with one medium", async ({ page }) => {
    await open(page, "");
    await page.getByRole("button", { name: "School", exact: true }).tap();
    const poll = page.locator("[data-feed-detail='9003']");
    await expect(poll.locator("[data-reaction-picker]")).toBeVisible();
    await clear(page);
    await poll.locator("[data-reaction-picker]").tap();
    await expect(page.getByRole("dialog", { name: "Choose a reaction" })).toBeVisible();
    await felt(page, ["medium"]);
});

test("a burst of chat banners is felt once, any other banner not at all", async ({ page }) => {
    await open(page, "");
    await expect(page.getByRole("button", { name: "Chats", exact: true })).toBeVisible();
    const push = (type) => page.evaluate((type) => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", {
        data: { type: "VALID_PUSH_FOREGROUND", payload: { title: "Maya Chen", body: "New message", type, url: "/app/?tab=chats" } },
    })), type);
    await clear(page);
    await push("poll_vote");
    await expect(page.locator("#inAppPushBanner")).toBeVisible();
    await felt(page, []);
    for (let index = 0; index < 3; index += 1) { await push("chat_message"); await page.waitForTimeout(300); }
    await felt(page, ["light"]);
});

test("a For You post is one success as Post hands it over, and nothing more when it goes out", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fypost=slowput");
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) { return Object.assign(await getConfig.apply(this, args), { enable_web_for_you: true, for_you_enabled: true }); };
    }, modulePath("demo-api.js"));
    await page.locator("#signInDialog[open]").getByRole("button", { name: /^sign in$/i }).first().tap();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Post to For You" }).dispatchEvent("click");
    await page.locator("[data-fy-rec-file]").setInputFiles("tests/fixtures/for-you/photo1.jpg");
    await page.getByRole("button", { name: "Next", exact: true }).tap();
    await expect(page.getByRole("button", { name: /^Posting as, @skatebird/ })).toBeVisible();
    await clear(page);
    await page.locator("[data-fy-step-post]").tap();
    await expect(page.getByText("Add a caption first?")).toBeVisible();
    await felt(page, ["light"]);
    await clear(page);
    await page.getByRole("button", { name: "Post anyway" }).tap();
    await expect(page.locator(".fy-post-status")).toContainText("Posting…");
    await felt(page, ["success"]);
    await expect(page.locator(".fy-post-status")).toContainText("Posted", { timeout: 20_000 });
    await felt(page, ["success"]);
});

test.describe("camera", () => {
    test.beforeEach(async ({ page }) => {
        test.slow();
        await page.addInitScript(() => {
            const make = (facing) => {
                const canvas = document.createElement("canvas");
                canvas.width = 480; canvas.height = 640;
                const context = canvas.getContext("2d");
                const paint = () => { context.fillStyle = "#ff9a8b"; context.fillRect(0, 0, 480, 640); };
                paint();
                const timer = setInterval(paint, 40);
                const stream = canvas.captureStream(25);
                const track = stream.getVideoTracks()[0];
                // The rear camera reaches the ultra-wide by zoom: chips at .5 and 1.
                let zoom = 1;
                track.getSettings = () => ({ facingMode: facing, width: 480, height: 640, zoom });
                track.getCapabilities = () => facing === "user" ? {} : { zoom: { min: 0.5, max: 8, step: 0.1 } };
                track.applyConstraints = async (constraints) => { zoom = constraints?.advanced?.[0]?.zoom || zoom; };
                const stop = track.stop.bind(track);
                track.stop = () => { clearInterval(timer); stop(); };
                return stream;
            };
            Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
                async getUserMedia(constraints) { return constraints.video ? make(constraints.video.facingMode?.ideal || "user") : new MediaStream(); },
                async enumerateDevices() { return []; }, addEventListener() {}, removeEventListener() {},
            } });
        });
    });

    test("chat camera: one light for the shutter, one tick to send, one per zoom stop crossed", async ({ page }) => {
        await room(page);
        await page.getByRole("button", { name: "Open camera" }).tap();
        const dialog = page.locator("[data-chat-media-dialog]");
        const shutter = dialog.getByRole("button", { name: "Take photo", exact: true });
        await expect(shutter).toBeEnabled();
        await clear(page);
        await shutter.tap();
        await expect(dialog.getByRole("img", { name: "Photo preview" })).toBeVisible();
        await felt(page, ["light"]);
        await dialog.locator("[data-retake-chat-photo]").tap();
        await expect(shutter).toBeEnabled();

        await dialog.getByRole("button", { name: "Switch front and rear camera" }).tap();
        const stops = dialog.locator(".live-camera-zoom-stops");
        await expect(stops).toBeVisible();
        await clear(page);
        // Out from 1 to about 2 (nothing is passed), then in below 1 and back over it.
        await dialog.locator(".live-camera-stage").evaluate((node) => {
            node.setPointerCapture = () => {};
            const box = node.getBoundingClientRect(), y = box.y + box.height / 2, x = box.x + box.width / 2;
            const fire = (type, id, clientX) => node.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX, clientY: y, bubbles: true, pointerType: "touch", isPrimary: id === 1 }));
            fire("pointerdown", 1, x - 50); fire("pointerdown", 2, x + 50);
            window.pinchTo = (half) => { fire("pointermove", 1, x - half); fire("pointermove", 2, x + half); };
            window.pinchEnd = (half) => { fire("pointerup", 1, x - half); fire("pointerup", 2, x + half); };
        });
        await page.evaluate(() => { for (const half of [60, 75, 90]) pinchTo(half); });
        await felt(page, []);
        await page.evaluate(() => { for (const half of [70, 40, 36]) pinchTo(half); });
        await felt(page, ["light"]);
        await page.evaluate(() => { for (const half of [40, 60]) pinchTo(half); pinchEnd(60); });
        await felt(page, ["light", "light"]);

        await expect(shutter).toBeEnabled();
        await shutter.tap();
        await expect(dialog.locator(".chat-media-publish")).toBeEnabled();
        await clear(page);
        await dialog.locator(".chat-media-publish").tap();
        await expect(dialog).toBeHidden();
        await felt(page, ["light"]);
    });

    test("Memento: a medium per photo, a success for the pair, and one success at Send to", async ({ page }) => {
        await open(page, "&stories=1");
        await page.getByRole("button", { name: "Camera", exact: true }).tap();
        const memento = page.getByRole("dialog", { name: "Today's Memento" });
        await expect(memento.getByRole("button", { name: "Take the back photo" })).toBeEnabled();
        await clear(page);
        await memento.getByRole("button", { name: "Take the back photo" }).tap();
        await expect(memento.getByRole("button", { name: "Take the front photo" })).toBeEnabled();
        await felt(page, ["medium"]);
        await clear(page);
        // A real camera's still takes longer than this one's frame.
        await page.evaluate(() => { const make = window.createImageBitmap; window.createImageBitmap = async (...args) => { await new Promise((done) => setTimeout(done, 200)); return make(...args); }; });
        await memento.getByRole("button", { name: "Take the front photo" }).tap();
        const send = memento.locator(".memento-publish");
        await expect(send).toBeEnabled();
        await felt(page, ["medium", "success"]);
        await clear(page);
        await send.tap();
        const sheet = page.getByRole("dialog", { name: "Send to" });
        await expect(sheet).toBeVisible();
        await felt(page, ["light"]);
        await sheet.getByRole("button", { name: "Mateo Lee", exact: true }).first().tap();
        await clear(page);
        await sheet.locator(".send-to-send").tap();
        await expect(memento).toBeHidden();
        await felt(page, ["success"]);
    });

    test("a room's own Memento is felt at Send, once", async ({ page }) => {
        await open(page, "&tab=chats&chat=chat-friends");
        const memento = await captureMemento(page);
        const send = memento.locator(".memento-publish");
        await clear(page);
        await send.tap();
        await expect(memento).toBeHidden();
        await felt(page, ["success"]);
    });
});
