import { expect, test } from "@playwright/test";
import os from "node:os";
import path from "node:path";
import { modulePath } from "./fixtures/app-modules.js";

// The Camera tab, Send to, Memento fan-out and Stories from the camera
// (iOS CameraTabItem, CaptureSendSheet, MementoAudiencePicker, StoryStrip).
// CAMERA_SHOTS=1 also saves 390×844 screenshots of each step.
// CAMERA_SHOTS_DARK=1 takes them in dark mode.
const SHOTS = process.env.CAMERA_SHOTS === "1";
const DARK = process.env.CAMERA_SHOTS_DARK === "1";
const shotDir = path.join(os.homedir(), "Desktop/validapp-flows/shots/camera");
async function shot(page, name) {
    if (!SHOTS || test.info().project.name !== "android") return;
    await page.waitForTimeout(400); // Sheets finish sliding in.
    await page.screenshot({ path: path.join(shotDir, `${name}${DARK ? "-dark" : ""}.png`) });
}

test.use({ viewport: { width: 390, height: 844 }, ...(DARK ? { colorScheme: "dark" } : {}) });

async function syntheticCamera(page) {
    await page.addInitScript(() => {
        const make = (facing) => {
            const canvas = document.createElement("canvas");
            canvas.width = 720; canvas.height = 960;
            const context = canvas.getContext("2d");
            let t = 0;
            const paint = () => {
                t += 0.03;
                const gradient = context.createLinearGradient(0, 0, 720, 960);
                gradient.addColorStop(0, facing === "user" ? "#ff9a8b" : "#4facfe");
                gradient.addColorStop(1, facing === "user" ? "#ffd86f" : "#43e97b");
                context.fillStyle = gradient; context.fillRect(0, 0, 720, 960);
                context.fillStyle = "rgba(255,255,255,.85)";
                context.beginPath(); context.arc(360 + Math.sin(t) * 120, 400, 120, 0, Math.PI * 2); context.fill();
            };
            paint();
            const timer = setInterval(paint, 40);
            const stream = canvas.captureStream(25);
            const track = stream.getVideoTracks()[0];
            track.getSettings = () => ({ facingMode: facing, width: 720, height: 960 });
            track.getCapabilities = () => ({});
            track.applyConstraints = async () => {};
            const stop = track.stop.bind(track);
            track.stop = () => { clearInterval(timer); stop(); };
            return stream;
        };
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
            async getUserMedia(constraints) { return constraints.video ? make(constraints.video.facingMode?.ideal || "user") : new MediaStream(); },
            async enumerateDevices() { return []; }, addEventListener() {}, removeEventListener() {},
        } });
    });
}

async function signIn(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&stories=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Chats", exact: true })).toBeVisible({ timeout: 20_000 });
}

// What the demo API was asked to do, recorded on its prototype.
async function recordSends(page) {
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.sends = { chats: [], stories: [], mementos: [], created: [] };
        const wrap = (name, record) => {
            const original = DemoAPI.prototype[name];
            DemoAPI.prototype[name] = async function (...args) { record(...args); return original.apply(this, args); };
        };
        wrap("sendChatMessage", (_user, chatId, payload) => { if (payload.media_asset_id) sends.chats.push({ chatId, viewOnce: payload.view_once }); });
        wrap("publishStory", (_user, _asset, payload) => sends.stories.push({ tags: payload.taggedUserIds || [] }));
        wrap("createStoryUpload", (_user, payload) => (window.storyUploads ||= []).push(payload));
        wrap("publishDailyHighlight", (_user, _asset, chatIds) => sends.mementos.push(chatIds));
        wrap("createChat", (_user, members) => sends.created.push(members));
    });
}

test.describe("Camera tab and Send to", () => {
    test.beforeEach(async ({ page }) => {
        const supported = await page.evaluate(() => typeof HTMLCanvasElement.prototype.captureStream === "function").catch(() => true);
        test.skip(!supported, "Synthetic camera needs canvas.captureStream");
        test.slow();
        await syntheticCamera(page);
    });

    test("the camera tab uses a 9:16 picture and keeps Memento and chrome independent", async ({ page }, info) => {
        await page.setViewportSize({ width: 360, height: 820 });
        await signIn(page);
        await page.getByRole("button", { name: "Camera", exact: true }).click();
        const memento = page.getByRole("dialog", { name: "Today's Memento" });
        await expect(memento.getByRole("button", { name: "Take the back photo" })).toBeEnabled();
        const old = await memento.locator(".live-camera-stage video").boundingBox();
        await memento.getByRole("button", { name: "Camera", exact: true }).click();
        const camera = page.getByRole("dialog", { name: "Send media" });
        const shutter = camera.locator("[data-camera-shutter]");
        await expect(shutter).toBeEnabled();
        const preview = camera.locator(".live-camera-stage video");
        const picture = await preview.boundingBox();
        expect(picture.height).toBe(640);
        expect((await shutter.boundingBox()).y).toBeGreaterThan(640);
        const overlay = camera.locator(".lens-overlay");
        await expect(overlay).toBeAttached();
        expect(await overlay.boundingBox()).toEqual(picture);
        for (const colorScheme of ["light", "dark"]) {
            await page.emulateMedia({ colorScheme });
            await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
            await page.screenshot({ path: info.outputPath("tab-frame-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
        }
        await page.setViewportSize({ width: 360, height: 600 });
        await expect.poll(async () => (await preview.boundingBox()).height).toBeCloseTo(600, 1);
        await page.setViewportSize({ width: 360, height: 820 });
        await expect.poll(async () => (await preview.boundingBox()).height).toBeCloseTo(640, 1);
        await camera.getByRole("button", { name: "Memento", exact: true }).click();
        await expect(memento.getByRole("button", { name: "Take the back photo" })).toBeEnabled();
        expect(await memento.locator(".live-camera-stage video").boundingBox()).toEqual(old);
    });

    test("late in the evening an at-risk group moves to Save your streaks", async ({ page }) => {
        // 22:00: inside the last 4 hours before midnight (send-to.js streak sections).
        const evening = new Date();
        evening.setHours(22, 0, 0, 0);
        await page.clock.setFixedTime(evening);
        await signIn(page);
        await page.getByRole("button", { name: "Camera", exact: true }).click();
        const memento = page.getByRole("dialog", { name: "Today's Memento" });
        await memento.getByRole("button", { name: "Take the back photo" }).click();
        await memento.getByRole("button", { name: "Take the front photo" }).click();
        await memento.locator(".memento-publish").click();
        const sheet = page.getByRole("dialog", { name: "Send to" });
        const streaks = sheet.getByRole("region", { name: "Save your streaks" });
        await expect(streaks.getByRole("button", { name: "Weekend Crew", exact: true })).toBeVisible();
        await expect(streaks.getByRole("button", { name: "Mateo Lee", exact: true })).toBeVisible();
        await expect(sheet.getByRole("region", { name: "Best friends" }).getByRole("button", { name: "Weekend Crew", exact: true })).toHaveCount(0);
    });

    test("the tab opens the Memento camera while one is due, and Send to fans one Memento out to several chats", async ({ page }) => {
        // Midday: in the last 4 hours before midnight (STREAK_WARNING_WINDOW_MS) an
        // at-risk group moves from Best friends to Save your streaks, as on iOS.
        const midday = new Date();
        midday.setHours(12, 0, 0, 0);
        await page.clock.setFixedTime(midday);
        await signIn(page);
        await recordSends(page);
        const tab = page.getByRole("button", { name: "Camera", exact: true });
        await expect(tab).toBeVisible();
        await expect(page.locator("#cameraTabDot")).toBeVisible();
        await expect(tab).toHaveAttribute("aria-description", "2 chats are still waiting for today's Memento");
        await shot(page, "01-camera-tab-dot");
        await tab.click();
        const memento = page.getByRole("dialog", { name: "Today's Memento" });
        await expect(memento.getByRole("group", { name: "Camera mode" })).toBeVisible();
        await expect(memento.getByRole("button", { name: "Memento", exact: true })).toHaveAttribute("aria-pressed", "true");
        await expect(memento.getByRole("button", { name: "Take the back photo" })).toBeEnabled();
        await shot(page, "02-memento-camera");
        await memento.getByRole("button", { name: "Take the back photo" }).click();
        await expect(memento.getByRole("button", { name: "Take the front photo" })).toBeEnabled();
        await memento.getByRole("button", { name: "Take the front photo" }).click();
        const send = memento.locator(".memento-publish");
        await expect(send).toBeEnabled();
        await expect(send).toHaveText("Send");
        await shot(page, "03-memento-review");
        await send.click();

        const sheet = page.getByRole("dialog", { name: "Send to" });
        await expect(sheet.getByRole("button", { name: "My Story", exact: true })).toHaveCount(0);
        await expect(sheet.getByRole("region", { name: "Save your streaks" }).getByRole("button", { name: "Mateo Lee", exact: true })).toBeVisible();
        await expect(sheet.getByRole("region", { name: "Best friends" }).getByRole("button", { name: "Weekend Crew", exact: true })).toBeVisible();
        const noah = sheet.getByRole("button", { name: "Noah Williams", exact: true });
        await expect(noah).toBeDisabled();
        await expect(noah).toContainText("Already shared today");
        await expect(sheet.locator(".send-to-send")).toHaveText("Choose where to send");
        await expect(sheet.locator(".send-to-send")).toBeDisabled();
        await shot(page, "04-memento-send-to");
        // The row waits for a Memento that went to several chats.
        await expect(sheet.getByRole("button", { name: "Same as last time" })).toHaveCount(0);
        await expect(sheet.getByRole("button", { name: "Select all" })).toContainText("All 2 chats");
        await sheet.getByRole("button", { name: "Select all" }).click();
        await expect(sheet.getByRole("button", { name: "Deselect all" })).toBeVisible();
        await expect(sheet.locator(".send-to-send")).toHaveText("Send to 2");
        await expect(sheet.locator(".send-to-summary")).toHaveText("Mateo Lee, Weekend Crew");
        await shot(page, "05-memento-select-all");
        await sheet.locator(".send-to-send").click();
        await expect(sheet).toBeHidden();
        await expect(memento).toBeHidden();
        await expect.poll(() => page.evaluate(() => sends.mementos)).toEqual([["chat-mateo", "chat-friends"]]);
        await expect(page.locator("#cameraTabDot")).toBeHidden();
        await expect(tab).toHaveAttribute("aria-description", "Take a photo or video and choose who gets it");

        // No Memento due: the everyday camera, without the mode bar.
        await tab.click();
        const camera = page.getByRole("dialog", { name: "Send media" });
        await expect(camera.getByRole("button", { name: "Take photo", exact: true })).toBeEnabled();
        await expect(camera.getByRole("group", { name: "Camera mode" })).toBeHidden();
    });

    test("Same as last time names and ticks this account's last chats, only the ones still open today", async ({ page }) => {
        await signIn(page);
        const open = (user, last) => page.evaluate(async ({ url, user, last }) => {
            const { openSendTo } = await import(url);
            document.querySelector(".send-to-sheet")?.remove();
            if (last) localStorage.setItem("valid:memento-last-audience:me", JSON.stringify(last));
            const chat = (id, extra = {}) => ({ id, display_name: `Chat ${id.toUpperCase()}`, status: "active", membership_status: "accepted", accepted_count: 2, ...extra });
            const api = { sessionRevision: 1, user: { id: user }, getChats: async () => [chat("a"), chat("b"), chat("c", { has_posted_today_memento: true }), chat("d")], getAllContacts: async () => [], getBlockedUsers: async () => [] };
            window.choice = null;
            void openSendTo({ api, userId: user, config: {}, mode: "memento" }).then((value) => { window.choice = value; });
        }, { url: modulePath("camera/send-to.js"), user, last });
        const sheet = page.getByRole("dialog", { name: "Send to" });
        const row = sheet.getByRole("button", { name: "Same as last time" });
        await open("me", ["a", "b", "c", "gone"]);
        await expect(row).toContainText("Chat A, Chat B");
        await expect(row).not.toContainText("Chat C");
        await expect(sheet.getByRole("button", { name: "Select all" })).toContainText("All 3 chats");
        await expect(sheet.locator(".send-to-send")).toBeDisabled();
        await row.click();
        await expect(row).toHaveAttribute("aria-pressed", "true");
        await sheet.locator(".send-to-send").click();
        await expect.poll(() => page.evaluate(() => window.choice?.chatIds)).toEqual(["a", "b"]);
        // Another account on this browser sees nothing of it.
        await open("other");
        await expect(sheet.getByRole("button", { name: "Select all" })).toBeVisible();
        await expect(row).toHaveCount(0);
    });

    test("rows, search and the send button fit the sheet at 320, 360 and 412", async ({ page }) => {
        await signIn(page);
        await page.evaluate(async ({ url, styles }) => {
            const { openSendTo } = await import(url);
            await (await import(styles)).ensureCameraStyles();
            const chat = (id, name) => ({ id, display_name: name, status: "active", membership_status: "accepted", accepted_count: 2 });
            const api = { sessionRevision: 1, user: { id: "me" }, getChats: async () => [chat("a", "Weekend Crew"), chat("b", "The whole Westview marching band")], getAllContacts: async () => [], getBlockedUsers: async () => [] };
            void openSendTo({ api, userId: "me", config: {}, mode: "memento" });
        }, { url: modulePath("camera/send-to.js"), styles: modulePath("live-camera.js") });
        const sheet = page.getByRole("dialog", { name: "Send to" });
        const title = sheet.locator(".send-to-send-title");
        await expect(title).toHaveText("Choose where to send");
        for (const [width, height] of [[320, 568], [360, 740], [412, 915]]) {
            await page.setViewportSize({ width, height });
            for (const part of [".send-to-search", ".send-to-row", ".send-to-send"]) {
                const box = await sheet.locator(part).first().boundingBox();
                // The raised button leaves 3px on the right for its drop, like the iPhone's.
                expect([part, box.x, box.x + box.width]).toEqual([part, 16, width - (part === ".send-to-send" ? 19 : 16)]);
            }
            expect(await title.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
        }
    });

    test("the Memento cap comes from /config and the mode bar switches to the everyday camera", async ({ page }) => {
        await signIn(page, "&mementocap=1");
        await page.getByRole("button", { name: "Camera", exact: true }).click();
        const memento = page.getByRole("dialog", { name: "Today's Memento" });
        await memento.getByRole("button", { name: "Camera", exact: true }).click();
        const camera = page.getByRole("dialog", { name: "Send media" });
        await expect(camera.getByRole("button", { name: "Camera", exact: true })).toHaveAttribute("aria-pressed", "true");
        await camera.getByRole("button", { name: "Memento", exact: true }).click();
        await expect(memento.getByRole("button", { name: "Take the back photo" })).toBeEnabled();
        await memento.getByRole("button", { name: "Take the back photo" }).click();
        await expect(memento.getByRole("button", { name: "Take the front photo" })).toBeEnabled();
        await memento.getByRole("button", { name: "Take the front photo" }).click();
        await memento.locator(".memento-publish").click();
        const sheet = page.getByRole("dialog", { name: "Send to" });
        await sheet.getByRole("button", { name: "Weekend Crew", exact: true }).click();
        await expect(sheet.getByText("You can send to 1 at a time.")).toBeVisible();
        await expect(sheet.getByRole("button", { name: "Mateo Lee", exact: true })).toBeDisabled();
        await expect(sheet.locator(".send-to-send")).toHaveText("Send to Weekend Crew");
    });

    test("shoot-first: Save and Send, then My Story, a new chat and the bar copy, queued so the camera closes at once", async ({ page }) => {
        await signIn(page);
        await page.evaluate(() => localStorage.setItem(`valid.mementoPosted.demo-user`, JSON.stringify({ date: (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })(), chatIds: ["chat-friends", "chat-mateo"] })));
        await page.reload();
        await page.getByRole("button", { name: /^sign in$/i }).click().catch(() => null);
        await expect(page.getByRole("button", { name: "Camera", exact: true })).toBeVisible({ timeout: 20_000 });
        await recordSends(page);
        await expect(page.locator("#cameraTabDot")).toBeHidden();
        await page.getByRole("button", { name: "Camera", exact: true }).click();
        const camera = page.getByRole("dialog", { name: "Send media" });
        await expect(camera.getByRole("button", { name: "Take photo", exact: true })).toBeEnabled();
        await shot(page, "06-everyday-camera");
        await camera.getByRole("button", { name: "Take photo", exact: true }).click();
        const send = camera.locator(".chat-media-publish");
        await expect(send).toBeEnabled();
        await expect(camera.locator("[data-send-to-chip]")).toBeHidden();
        await expect(camera.getByRole("button", { name: "Save" })).toBeVisible();
        // Stickers open with no chat behind the camera.
        await camera.getByRole("button", { name: "Open My Stickers" }).click();
        const stickers = page.getByRole("dialog", { name: "My Stickers" });
        await expect(stickers).toBeVisible();
        await expect(stickers.getByText("Choose a sticker to add to this photo.")).toBeVisible();
        await stickers.getByRole("button", { name: "Close" }).click();
        await expect(stickers).toBeHidden();
        // ①/∞ is on this camera too: Keep in chat sends chats that stay.
        const viewOnce = camera.getByRole("switch", { name: "View once" });
        await expect(viewOnce).toHaveAttribute("aria-checked", "true");
        await expect(send).toContainText("View once");
        await viewOnce.click();
        await expect(viewOnce).toHaveAttribute("aria-checked", "false");
        await expect(send).toContainText("Keep in chat");
        await shot(page, "07-shoot-first-review");
        // Words and arrow sit together in the middle of the pill; Save lines up with it.
        const pill = await send.boundingBox(), title = await send.locator(".send-pill-copy").boundingBox(), arrow = await send.locator("svg").boundingBox();
        expect(Math.abs((title.x + arrow.x + arrow.width) / 2 - (pill.x + pill.width / 2))).toBeLessThan(3);
        const circle = await camera.locator("[data-save-chat-media] .review-save-circle").boundingBox();
        expect(Math.abs((circle.y + circle.height / 2) - (pill.y + pill.height / 2))).toBeLessThan(2);
        await send.click();

        const sheet = page.getByRole("dialog", { name: "Send to" });
        const story = sheet.getByRole("button", { name: "My Story", exact: true });
        await expect(story).toContainText("Your school sees it for 24 hours");
        await expect(story).toHaveAttribute("aria-pressed", "false");
        await expect(sheet.getByRole("searchbox", { name: "Search chats and people" })).toBeVisible();
        await expect(sheet.getByRole("region", { name: "Start a chat with" })).toBeVisible();
        await expect(sheet.locator(".send-to-send")).toHaveText("Choose where to send");
        await shot(page, "08-send-to");
        await story.click();
        await expect(sheet.locator(".send-to-send")).toHaveText("Post to My Story");
        await expect(sheet.getByRole("button", { name: "Tag classmates" })).toBeVisible();
        await sheet.getByRole("searchbox", { name: "Search chats and people" }).fill("maya");
        await sheet.getByRole("button", { name: "Maya Chen", exact: true }).click();
        await expect(sheet.locator(".send-to-send")).toHaveText("Post + send to Maya Chen");
        await shot(page, "09-post-and-send-to-maya");
        await sheet.getByRole("searchbox", { name: "Search chats and people" }).fill("");
        await sheet.getByRole("button", { name: "Noah Williams", exact: true }).click();
        await sheet.getByRole("button", { name: "Weekend Crew", exact: true }).click();
        await expect(sheet.locator(".send-to-send")).toHaveText("Post + send to 3");
        await expect(sheet.locator(".send-to-summary")).toHaveText("My Story, Maya Chen +2");
        await expect(sheet.locator(".send-to-caption")).toHaveText("Stays in the chats");
        const bar = await sheet.locator(".send-to-send").boundingBox(), label = await sheet.locator(".send-to-send-title").evaluate((node) => {
            const range = document.createRange(); range.selectNodeContents(node); const box = range.getBoundingClientRect(); return { x: box.x, width: box.width };
        });
        expect(Math.abs(label.x + label.width / 2 - (bar.x + bar.width / 2))).toBeLessThan(3);
        await shot(page, "10-post-and-send-to-3");
        await sheet.locator(".send-to-send").click();
        await expect(sheet).toBeHidden();
        await expect(camera).toBeHidden();
        await expect.poll(() => page.evaluate(() => sends.created)).toEqual([["classmate-1"]]);
        await expect.poll(() => page.evaluate(() => sends.stories.length)).toBe(1);
        await expect.poll(() => page.evaluate(() => sends.chats.length)).toBe(3);
        expect(await page.evaluate(() => sends.chats.every((send) => send.viewOnce === false))).toBe(true);
    });

    test("the Story rail + opens the camera with My Story ticked, tags classmates, and shows Posting… then Tap to retry", async ({ page }) => {
        await signIn(page);
        await recordSends(page);
        await page.evaluate(async () => {
            const { DemoAPI } = await import("/app/demo-api.js");
            const publish = DemoAPI.prototype.publishStory;
            window.storyGate = null;
            DemoAPI.prototype.publishStory = async function (...args) {
                if (window.refuseStory) { const error = new Error("Story refused"); error.status = 422; throw error; }
                if (window.holdStory) await new Promise((resolve) => { window.storyGate = resolve; });
                return publish.apply(this, args);
            };
            window.holdStory = true;
        });
        await page.getByRole("button", { name: "Add another Story" }).click();
        const camera = page.getByRole("dialog", { name: "Send media" });
        await expect(camera.getByRole("group", { name: "Camera mode" })).toBeHidden();
        await expect(camera.getByRole("button", { name: "Take photo", exact: true })).toBeEnabled();
        await camera.getByRole("button", { name: "Take photo", exact: true }).click();
        await camera.locator(".chat-media-publish").click();
        const sheet = page.getByRole("dialog", { name: "Send to" });
        await expect(sheet.getByRole("button", { name: "My Story", exact: true })).toHaveAttribute("aria-pressed", "true");
        await expect(sheet.locator(".send-to-send")).toHaveText("Post to My Story");
        await sheet.getByRole("button", { name: "Tag classmates" }).click();
        const tags = page.getByRole("dialog", { name: "Tag classmates" });
        await expect(tags).toContainText("They'll get a notification when your Story posts.");
        await expect(tags.locator(".send-to-send")).toHaveText("No tags");
        await tags.getByRole("button", { name: /Ava Patel/ }).click();
        await tags.getByRole("button", { name: /Eli Brooks/ }).click();
        await expect(tags.locator(".send-to-send")).toHaveText("Tag 2");
        await shot(page, "11-tag-classmates");
        await tags.locator(".send-to-send").click();
        await expect(sheet.getByRole("button", { name: "Tagged 2" })).toBeVisible();
        await shot(page, "12-story-send-to");
        await sheet.locator(".send-to-send").click();
        await expect(camera).toBeHidden();
        const own = page.locator(".own-story .story-author-button");
        await expect(own).toContainText("Posting…");
        await expect(own).toHaveAttribute("aria-label", "Your Story, Posting…");
        await shot(page, "13-rail-posting");
        await page.evaluate(() => { window.holdStory = false; window.storyGate?.(); });
        await expect(own).toContainText("Your Story");
        await expect.poll(() => page.evaluate(() => sends.stories)).toEqual([{ tags: ["classmate-3", "classmate-4"] }]);
        // A photo Story carries no poster or duration (the API refuses them).
        expect(await page.evaluate(() => storyUploads.map(({ contentType, thumbnailSizeBytes, durationMs }) => ({ contentType, thumbnailSizeBytes, durationMs }))))
            .toEqual([{ contentType: "image/jpeg", thumbnailSizeBytes: null, durationMs: null }]);

        // A refused post waits for "Tap to retry", then Try again posts it.
        await page.evaluate(() => { window.refuseStory = true; });
        await page.getByRole("button", { name: "Add another Story" }).click();
        await expect(camera.getByRole("button", { name: "Take photo", exact: true })).toBeEnabled();
        await camera.getByRole("button", { name: "Take photo", exact: true }).click();
        await camera.locator(".chat-media-publish").click();
        await sheet.locator(".send-to-send").click();
        await expect(own).toContainText("Tap to retry");
        await shot(page, "14-rail-tap-to-retry");
        await own.click();
        const failed = page.getByRole("dialog", { name: "Your Story didn't post" });
        await expect(failed.getByRole("button", { name: "Try again" })).toBeVisible();
        await expect(failed.getByRole("button", { name: "Discard" })).toBeVisible();
        await shot(page, "15-story-didnt-post");
        await page.evaluate(() => { window.refuseStory = false; });
        await failed.getByRole("button", { name: "Try again" }).click();
        await expect(own).toContainText("Your Story");
        await expect.poll(() => page.evaluate(() => sends.stories.length)).toBe(2);
    });

    test("the chat review chip's + keeps this chat ticked and adds My Story and other chats", async ({ page }) => {
        await signIn(page);
        await recordSends(page);
        await page.getByRole("button", { name: "Chats", exact: true }).click();
        await page.getByRole("button", { name: /Noah Williams/ }).first().click();
        await page.getByRole("button", { name: "Open camera" }).click();
        const camera = page.getByRole("dialog", { name: "Send media" });
        await expect(camera.getByRole("button", { name: "Take photo", exact: true })).toBeEnabled();
        await camera.getByRole("button", { name: "Take photo", exact: true }).click();
        const chip = camera.getByRole("button", { name: "Sending to Noah Williams" });
        await expect(chip).toHaveAttribute("aria-description", "Add My Story or more people");
        await shot(page, "16-chat-review-chip");
        await chip.click();
        const sheet = page.getByRole("dialog", { name: "Send to" });
        const noah = sheet.getByRole("button", { name: "Noah Williams", exact: true });
        await expect(noah).toHaveAttribute("aria-pressed", "true");
        await expect(noah).toContainText("You’re here");
        await expect(sheet.locator(".send-to-caption")).toHaveText("Chats open once");
        await expect(sheet.locator(".send-to-send")).toHaveText("Send to Noah Williams");
        await noah.click();
        await expect(noah).toHaveAttribute("aria-pressed", "true");
        await sheet.getByRole("button", { name: "My Story", exact: true }).click();
        await sheet.getByRole("button", { name: "Weekend Crew", exact: true }).click();
        await expect(sheet.locator(".send-to-send")).toHaveText("Post + send to 2");
        await shot(page, "17-chip-send-to");
        await sheet.locator(".send-to-send").click();
        await expect(camera).toBeHidden();
        await expect.poll(() => page.evaluate(() => sends.chats.map((send) => send.chatId).sort())).toEqual(["chat-friends", "chat-noah"]);
        await expect.poll(() => page.evaluate(() => sends.stories.length)).toBe(1);
    });
});

// A caption's @mentions become the Story's tags, mentions first, at most five
// (StoryTags.merged, CaptureFlowModel.swift:344-346).
test.describe("caption mentions tag the Story", () => {
    test.beforeEach(async ({ page }) => {
        const supported = await page.evaluate(() => typeof HTMLCanvasElement.prototype.captureStream === "function").catch(() => true);
        test.skip(!supported, "Synthetic camera needs canvas.captureStream");
    });

    async function storyWithCaption(page, names) {
        await page.getByRole("button", { name: "Add another Story" }).click();
        const camera = page.getByRole("dialog", { name: "Send media" });
        await camera.getByRole("button", { name: "Take photo", exact: true }).click();
        await camera.getByRole("button", { name: "Add or edit caption" }).click();
        const field = camera.getByRole("textbox", { name: "Caption" });
        for (const name of names) {
            await field.pressSequentially(`@${name.slice(0, 3).toLowerCase()}`);
            await camera.locator(".review-mention-strip").getByRole("option", { name: `Mention ${name}` }).click();
        }
        await field.press("Enter");
        await camera.locator(".chat-media-publish").click();
        return { camera, sheet: page.getByRole("dialog", { name: "Send to" }) };
    }

    test("a mention alone tags its person", async ({ page }) => {
        await syntheticCamera(page);
        await signIn(page);
        await recordSends(page);
        const { sheet } = await storyWithCaption(page, ["Maya Chen"]);
        await sheet.locator(".send-to-send").click();
        await expect.poll(() => page.evaluate(() => sends.stories)).toEqual([{ tags: ["classmate-1"] }]);
    });

    test("mentions come before picked tags, each once", async ({ page }) => {
        await syntheticCamera(page);
        await signIn(page);
        await recordSends(page);
        const { sheet } = await storyWithCaption(page, ["Maya Chen"]);
        await sheet.getByRole("button", { name: "Tag classmates" }).click();
        const tags = page.getByRole("dialog", { name: "Tag classmates" });
        await tags.getByRole("button", { name: /Ava Patel/ }).click();
        await tags.locator(".send-to-send").click();
        await sheet.locator(".send-to-send").click();
        await expect.poll(() => page.evaluate(() => sends.stories)).toEqual([{ tags: ["classmate-1", "classmate-3"] }]);
    });

    test("the tags stop at five, mentions kept", async ({ page }) => {
        await syntheticCamera(page);
        await signIn(page);
        await recordSends(page);
        const { sheet } = await storyWithCaption(page, ["Maya Chen", "Noah Williams"]);
        await sheet.getByRole("button", { name: "Tag classmates" }).click();
        const tags = page.getByRole("dialog", { name: "Tag classmates" });
        for (const button of await tags.locator("button[aria-pressed]").all()) {
            if ((await tags.locator("button[aria-pressed=true]").count()) >= 5) break;
            await button.click();
        }
        await tags.locator(".send-to-send").click();
        await sheet.locator(".send-to-send").click();
        await expect.poll(() => page.evaluate(() => sends.stories.length)).toBe(1);
        const sent = await page.evaluate(() => sends.stories[0].tags);
        expect(sent.length).toBe(5);
        expect(sent.slice(0, 2)).toEqual(["classmate-1", "classmate-2"]);
    });
});

test.describe("Large school Send to", () => {
    async function open(page, failure = "") {
        await syntheticCamera(page);
        await signIn(page);
        await page.getByRole("button", { name: "Add another Story" }).click();
        const camera = page.getByRole("dialog", { name: "Send media" });
        await camera.getByRole("button", { name: "Take photo", exact: true }).click();
        await page.evaluate(async (failure) => {
            const { DemoAPI } = await import("/app/demo-api.js");
            const roster = Array.from({ length: 630 }, (_, i) => ({
                user_id: "school-" + i, first_name: "Sam", last_name: i >= 628 ? "Cruz" : "Lee", username: "student" + i,
            }));
            window.directoryReads = 0;
            DemoAPI.prototype.getAllContacts = async () => [{ user_id: "outside", name: "Alex Other" }];
            DemoAPI.prototype.getClassmatesStatus = async () => ({ is_unlocked: failure !== "locked" });
            DemoAPI.prototype.getClassmates = async (_, q, limit) => roster.slice(0, limit);
            DemoAPI.prototype.getClassmatesWithMetadata = async (_, q, limit) => {
                window.directoryReads++;
                if (failure === "roster" && window.directoryReads === 1) throw new Error("offline");
                if (failure === "no-school") throw Object.assign(new Error("User has no school"), { status: 400 });
                return { classmates: limit == null ? roster : roster.slice(0, limit), headers: new Headers({ "X-Classmates-Unlocked": String(failure !== "locked") }) };
            };
            DemoAPI.prototype.getBlockedUsers = async () => {
                if (failure === "offline") { failure = ""; throw new Error("offline"); }
                return [{ user_id: "school-628" }];
            };
        }, failure);
        await camera.locator(".chat-media-publish").click();
        return page.getByRole("dialog", { name: "Send to", exact: true });
    }

    for (const colorScheme of ["light", "dark"]) test("finds and tags an eligible classmate past 500 in " + colorScheme, async ({ page }, info) => {
        await page.emulateMedia({ colorScheme });
        const sheet = await open(page);
        const input = sheet.getByRole("searchbox");
        await input.fill("Sam Cruz");
        const match = sheet.locator("[data-send-to-person]");
        await expect(match).toHaveCount(1, { timeout: 2500 });
        await expect(match).toHaveAttribute("data-send-to-person", "school-629");
        await match.click();
        await input.fill("Sam Lee");
        await expect(match).toHaveCount(50);
        await sheet.getByRole("button", { name: "Load more" }).click();
        await expect(match).toHaveCount(100);
        await input.fill("@student629");
        await expect(match).toHaveAttribute("aria-pressed", "true");
        await sheet.getByRole("button", { name: "Tag classmates" }).click();
        const tags = page.getByRole("dialog", { name: "Tag classmates" });
        await expect(tags.locator("[data-tag-person]")).toHaveCount(50);
        await tags.getByRole("button", { name: "Load more" }).click();
        await expect(tags.locator("[data-tag-person]")).toHaveCount(100);
        await tags.getByRole("searchbox").fill("Sam Cruz");
        await expect(tags.locator("[data-tag-person]")).toHaveCount(1);
        await tags.locator('[data-tag-person="school-629"]').click();
        await tags.locator("[data-tags-confirm]").click();
        await expect(sheet.locator("[data-send-to-tags]")).toHaveText("Tagged 1");
        expect(await page.evaluate(() => window.directoryReads)).toBe(1);
        await page.screenshot({ path: info.outputPath("school-send-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
        await sheet.locator("[data-send-to-tags]").click();
        await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
        await expect(tags).toHaveCount(0);
        await expect(sheet).toHaveCount(0);
    });

    test("hides people when the block list fails and keeps accepted chats", async ({ page }) => {
        const sheet = await open(page, "offline");
        await expect(sheet.locator("[data-send-to-chat]").first()).toBeVisible();
        await expect(sheet.locator("[data-send-to-person]")).toHaveCount(0, { timeout: 1500 });
        await expect(sheet.locator("[data-send-to-tags]")).toBeDisabled();
        await sheet.getByRole("button", { name: "Try again" }).click();
        await expect(sheet.locator('[data-send-to-person="outside"]')).toBeVisible();
        await expect(sheet.locator("[data-send-to-tags]")).toBeEnabled();
    });

    test("a roster outage keeps checked contacts and their selection across retry", async ({ page }) => {
        const sheet = await open(page, "roster");
        const contact = sheet.locator('[data-send-to-person="outside"]');
        await contact.click({ timeout: 2500 });
        await sheet.getByRole("button", { name: "Try again" }).click();
        await expect(sheet.locator("[data-send-to-tags]")).toBeEnabled();
        await expect(contact).toHaveAttribute("aria-pressed", "true");
        await sheet.getByRole("searchbox").fill("Sam Cruz");
        await expect(sheet.locator("[data-send-to-person]")).toHaveCount(1);
    });

    test("chosen people stay chosen when the list can't be read again, and go when they're blocked", async ({ page }) => {
        const sheet = await open(page);
        const contact = sheet.locator('[data-send-to-person="outside"]');
        await contact.click();
        await expect(contact).toHaveAttribute("aria-pressed", "true");
        /** What Choose Friends does over the sheet; `failing` and `blocked` are what the server answers now. */
        const readAgain = (failing, blocked = ["school-628"]) => page.evaluate(async ({ failing, blocked }) => {
            const { DemoAPI } = await import("/app/demo-api.js");
            const answer = (name, rows) => async () => { if (failing.includes(name)) throw new Error("offline"); return rows; };
            DemoAPI.prototype.getAllContacts = answer("contacts", [{ user_id: "outside", name: "Alex Other" }]);
            DemoAPI.prototype.getBlockedUsers = answer("blocks", blocked.map((user_id) => ({ user_id })));
            window.dispatchEvent(new Event("valid:contacts-changed"));
            await new Promise((resolve) => setTimeout(resolve, 250));
        }, { failing, blocked });
        await readAgain(["contacts"]);
        await expect(contact).toHaveAttribute("aria-pressed", "true");
        await readAgain(["blocks"]);
        await expect(contact).toHaveAttribute("aria-pressed", "true");
        await expect(sheet.getByText("Couldn't load people.")).toBeVisible();
        await readAgain(["contacts"], ["outside"]);
        await expect(contact).toHaveCount(0);
        await expect(sheet.getByText("Couldn't load people.")).toHaveCount(0);
    });

    test("offers the school before the day's votes unlock Classmates", async ({ page }) => {
        const sheet = await open(page, "locked");
        await sheet.getByRole("searchbox").fill("@student629");
        await expect(sheet.locator('[data-send-to-person="school-629"]')).toBeVisible();
    });

    test("an account with no school sends to contacts, without an error", async ({ page }) => {
        const sheet = await open(page, "no-school");
        await expect(sheet.locator('[data-send-to-person="outside"]')).toBeVisible();
        await expect(sheet.locator("[data-send-to-person]")).toHaveCount(1);
        await expect(sheet.getByRole("button", { name: "Try again" })).toHaveCount(0);
    });
});
