// The camera microphone (iOS CameraMicrophoneModel / CameraMicrophoneCopy): asked at the
// first hold, a primer before the browser's question, the off and busy sheets with
// "Record without sound", remembered on this device. A synthetic camera and recorder.
import { expect, test } from "@playwright/test";

async function setup(page, { permission = "prompt", audio = "ok" } = {}) {
    await page.addInitScript(({ permission, audio }) => {
        window.micLog = { permission, audioRequests: 0, audio };
        Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => ({ state: window.micLog.permission }) } });
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
            async getUserMedia(constraints) {
                if (!constraints.video) {
                    micLog.audioRequests += 1;
                    if (micLog.audio === "denied") { micLog.permission = "denied"; throw new DOMException("Denied", "NotAllowedError"); }
                    if (micLog.audio === "busy") throw new DOMException("Busy", "NotReadableError");
                    micLog.permission = "granted";
                    // Simulate a lost source. Calling stop() directly on
                    // the recorded track suppresses its own ended event.
                    if (audio === "interrupt" && typeof MediaStreamTrackGenerator === "function") {
                        const track = new MediaStreamTrackGenerator({ kind: "audio" });
                        micLog.disconnect = () => track.writable.close();
                        return new MediaStream([track]);
                    }
                    const context = new AudioContext();
                    const stream = context.createMediaStreamDestination().stream;
                    if (audio === "interrupt" && HTMLMediaElement.prototype.mozCaptureStream) {
                        // Firefox ignores synthetic ended events on a live
                        // track. Capture an upstream source it can actually lose.
                        const source = new Audio();
                        source.muted = true;
                        source.srcObject = stream;
                        await source.play();
                        micLog.disconnect = () => source.srcObject.getAudioTracks()[0].stop();
                        return source.mozCaptureStream();
                    }
                    micLog.disconnect = () => stream.getAudioTracks()[0].dispatchEvent(new Event("ended"));
                    return stream;
                }
                const canvas = document.createElement("canvas"); canvas.width = 640; canvas.height = 480;
                const ctx = canvas.getContext("2d"); ctx.fillStyle = "#6666ff"; ctx.fillRect(0, 0, 640, 480);
                const timer = setInterval(() => ctx.fillRect(0, 0, 640, 480), 40);
                const stream = canvas.captureStream(25);
                const track = stream.getVideoTracks()[0];
                track.getSettings = () => ({ facingMode: constraints.video.facingMode?.ideal || "user", width: 640, height: 480 });
                track.getCapabilities = () => ({});
                const stop = track.stop.bind(track); track.stop = () => { clearInterval(timer); stop(); };
                return stream;
            },
            async enumerateDevices() { return []; },
            addEventListener() {}, removeEventListener() {},
        } });
        window.recorderLog = [];
        window.MediaRecorder = class extends EventTarget {
            static isTypeSupported(type) { return type.startsWith("video/webm"); }
            constructor(stream, options) { super(); this.options = options; this.state = "inactive"; recorderLog.push({ tracks: stream.getTracks().map((t) => t.kind) }); }
            start() { this.state = "recording"; }
            stop() {
                if (this.state === "inactive") return;
                this.state = "inactive";
                setTimeout(() => { const event = new Event("dataavailable"); event.data = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]), new Uint8Array(4096)], { type: "video/webm" }); this.dispatchEvent(event); this.dispatchEvent(new Event("stop")); }, 10);
            }
        };
    }, { permission, audio });
}

async function openCamera(page) {
    await page.goto("/app/?demo=1&signin=1&ingest=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.getByRole("button", { name: "Open camera" }).click();
    const dialog = page.locator("[data-chat-media-dialog]");
    await expect(dialog.getByRole("button", { name: "Take photo", exact: true })).toBeEnabled();
    return dialog;
}

async function hold(page, dialog, ms = 700) {
    const box = await dialog.getByRole("button", { name: /Take photo|Stop recording/ }).first().boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(ms);
    await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
    const supported = await page.evaluate(() => typeof HTMLCanvasElement.prototype.captureStream === "function").catch(() => true);
    test.skip(!supported, "Recording from the preview needs canvas.captureStream");
});

test("the camera never asks for the microphone when it opens; the first hold shows the primer, then the browser's question", async ({ page }) => {
    await setup(page, { permission: "prompt" });
    const dialog = await openCamera(page);
    expect(await page.evaluate(() => micLog.audioRequests)).toBe(0);
    await hold(page, dialog);
    const primer = page.getByRole("dialog", { name: "Sound for your videos" });
    await expect(primer).toContainText("Valid uses your microphone so friends can hear your videos.");
    expect(await page.evaluate(() => recorderLog.length)).toBe(0);
    await primer.getByRole("button", { name: "Continue" }).click();
    await expect.poll(() => page.evaluate(() => micLog.audioRequests)).toBe(1);
    // Now on: the next hold records with sound.
    await hold(page, dialog, 900);
    await expect.poll(() => page.evaluate(() => [...(recorderLog[0]?.tracks || [])].sort())).toEqual(["audio", "video"]);
});

test("a microphone that is off offers Record without sound, remembered with the mark on the shutter", async ({ page }) => {
    await setup(page, { permission: "denied", audio: "denied" });
    const dialog = await openCamera(page);
    await expect(dialog.locator(".live-camera-mic-off")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Take photo", exact: true })).toHaveAttribute("aria-description", "Tap for a photo, or hold to record a video without sound.");
    await hold(page, dialog);
    const sheet = page.getByRole("dialog", { name: "Your microphone is off" });
    await expect(sheet).toContainText("Videos won't have sound.");
    // The iPhone's fix is "Open Settings", which a browser cannot do: only Record without sound.
    await expect(sheet.getByRole("button", { name: "Retry microphone" })).toHaveCount(0);
    await sheet.getByRole("button", { name: "Record without sound" }).click();
    await hold(page, dialog, 900);
    await expect.poll(() => page.evaluate(() => recorderLog[0]?.tracks)).toEqual(["video"]);
    expect(await page.evaluate(() => localStorage.getItem("valid.camera.recordWithoutSound"))).toBe("1");
    // Remembered: the camera opened again goes straight to a clip without sound, mark still on.
    await page.reload();
    const again = await openCamera(page);
    await expect(again.locator(".live-camera-mic-off")).toBeVisible();
    await hold(page, again, 900);
    await expect(page.getByRole("dialog", { name: "Your microphone is off" })).toHaveCount(0);
});

test("a busy microphone stops the hold and says so instead of recording without sound", async ({ page }) => {
    await setup(page, { permission: "granted", audio: "busy" });
    const dialog = await openCamera(page);
    await hold(page, dialog);
    const sheet = page.getByRole("dialog", { name: "Your microphone is busy" });
    await expect(sheet).toContainText("Another app might be using it. Videos won't have sound.");
    await expect(sheet.getByRole("button", { name: "Retry microphone" })).toBeVisible();
    expect(await page.evaluate(() => recorderLog.length)).toBe(0);
});

test("a tap for a photo always works with the microphone off", async ({ page }) => {
    await setup(page, { permission: "denied", audio: "denied" });
    const dialog = await openCamera(page);
    await dialog.getByRole("button", { name: "Take photo", exact: true }).click();
    await expect(dialog.getByRole("img", { name: "Photo preview" })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Your microphone is off" })).toHaveCount(0);
});

for (const accessStillOn of [true, false]) {
    test(`a microphone lost mid-clip stops it unsaved; access ${accessStillOn ? "still on offers Retry" : "turned off offers only Record without sound"}`, async ({ page }) => {
        await setup(page, { permission: "granted", audio: "interrupt" });
        const dialog = await openCamera(page);
        const box = await dialog.getByRole("button", { name: "Take photo", exact: true }).boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await expect.poll(() => page.evaluate(() => recorderLog.length)).toBe(1);
        await page.evaluate((on) => {
            if (!on) micLog.permission = "denied";
            return micLog.disconnect();
        }, accessStillOn);
        const sheet = page.getByRole("dialog", { name: "Your microphone turned off" });
        await expect(sheet).toBeVisible();
        await page.mouse.up();
        await expect(sheet).toContainText("Recording stopped so the video wouldn't be missing sound. It wasn't saved.");
        await expect(sheet.getByRole("button", { name: "Retry microphone" })).toHaveCount(accessStillOn ? 1 : 0);
        await expect(sheet.getByRole("button", { name: "Record without sound" })).toBeVisible();
        await expect(dialog.getByLabel("Video preview")).toHaveCount(0);
    });
}

test("a camera closed while the primer is up never asks for the microphone", async ({ page }) => {
    await setup(page, { permission: "prompt" });
    const dialog = await openCamera(page);
    await hold(page, dialog);
    const primer = page.getByRole("dialog", { name: "Sound for your videos" });
    await expect(primer).toBeVisible();
    await page.evaluate(() => document.querySelector("[data-chat-media-dialog]").close());
    await primer.getByRole("button", { name: "Continue" }).click();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => micLog.audioRequests)).toBe(0);
});
