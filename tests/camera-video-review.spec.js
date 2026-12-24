import { expect, test } from "@playwright/test";
import { syntheticCamera } from "./fixtures/synthetic-camera.js";

// A video under review, as on the iPhone (CaptureReviewSurface: the looping
// ChatCaptureVideoPreview under its length, "Sound" and "No sound" chips), for
// one picked with the chat's camera and one it records. No player's controls,
// its own sound at once, and a tap for the sound where the browser wants one.

test.beforeEach(async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Makes its clips with Chromium's recorder");
    test.slow();
    await page.setViewportSize({ width: 393, height: 852 });
    await syntheticCamera(page);
    await page.addInitScript(() => {
        // `refuse`: "sound", no sound before the next tap; "all", nothing plays before it.
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            if (window.refuse === "all" || (window.refuse === "sound" && !this.muted)) return Promise.reject(new DOMException("Tap first", "NotAllowedError"));
            return play.call(this);
        };
        for (const kind of ["click", "keydown"]) addEventListener(kind, () => { window.refuse = null; }, true);
    });
});

async function openCamera(page) {
    await page.goto("/app/?demo=1&signin=1&recap=off&ingest=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.getByRole("button", { name: "Open camera" }).click();
    return page.getByRole("dialog", { name: "Send media" });
}

/** Picks a clip from the library: a painted picture, with a tone or no audio track. */
async function pick(page, camera, { audio = true, width = 360, height = 640, refuse = null } = {}) {
    await page.evaluate(async ({ audio, width, height, refuse }) => {
        const canvas = Object.assign(document.createElement("canvas"), { width, height });
        const context = canvas.getContext("2d");
        let turn = 0;
        const paint = () => {
            context.fillStyle = "#6a82fb"; context.fillRect(0, 0, width, height);
            context.fillStyle = "#ff9a8b"; context.fillRect((turn += 6) % width, height / 3, 90, 90);
        };
        paint();
        const timer = setInterval(paint, 40);
        const stream = canvas.captureStream(25);
        const sound = audio ? new AudioContext() : null;
        if (sound) {
            const tone = new OscillatorNode(sound, { frequency: 440 });
            const output = sound.createMediaStreamDestination();
            tone.connect(new GainNode(sound, { gain: 0.1 })).connect(output);
            tone.start();
            stream.addTrack(output.stream.getAudioTracks()[0]);
        }
        const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
        const chunks = [];
        recorder.ondataavailable = ({ data }) => chunks.push(data);
        recorder.start();
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await new Promise((resolve) => { recorder.onstop = resolve; recorder.stop(); });
        clearInterval(timer);
        await sound?.close();
        window.refuse = refuse;
        const input = document.querySelector(".chat-media-file-input");
        const transfer = new DataTransfer();
        transfer.items.add(new File(chunks, "clip.webm", { type: "video/webm" }));
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
    }, { audio, width, height, refuse });
    await expect(camera.locator(".chat-media-publish")).toBeEnabled();
}

const video = (camera) => camera.getByLabel("Video preview");
const state = (camera) => video(camera).evaluate((clip) => ({ controls: clip.controls, muted: clip.muted, paused: clip.paused }));
const PLAYING = { controls: false, muted: false, paused: false };

test("a picked clip loops with its sound and no player over it, its length in the app's own type", async ({ page }, info) => {
    const camera = await openCamera(page);
    await pick(page, camera);
    await expect.poll(() => state(camera)).toEqual(PLAYING);
    await expect(camera.getByRole("button", { name: /^Tap to/ })).toHaveCount(0);
    await expect(camera.getByRole("img", { name: "This video has no sound" })).toHaveCount(0);

    // This recording doesn't say its length: "…" until it has played through once, and it goes on from the start.
    const length = camera.locator(".review-duration");
    await expect(length).toHaveText(/^1\.\ds$/, { timeout: 15_000 });
    await expect(length).toHaveAccessibleName(/^Video is 1\.\d seconds$/);
    await expect.poll(() => state(camera)).toEqual(PLAYING);
    await expect(length).toHaveCSS("font-family", /^"?Jua/);
    await expect(length).toHaveCSS("font-size", "14px");
    await expect(length).toHaveCSS("padding", "6px 12px");
    const retake = await camera.getByRole("button", { name: "Retake" }).boundingBox();
    const chip = await length.boundingBox();
    expect(chip.x).toBeCloseTo(retake.x, 0);
    expect(chip.y).toBeCloseTo(retake.y + retake.height + 12, 0);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await page.screenshot({ path: info.outputPath(`clip-${colorScheme}.png`), scale: "css" });
    }

    // A tap low on the clip, where the player's bar was, starts a caption like anywhere else.
    const frame = await camera.locator(".review-stage").boundingBox();
    await page.mouse.click(frame.x + frame.width / 2, frame.y + frame.height - 90);
    await expect(camera.getByRole("textbox", { name: "Caption" })).toBeVisible();
});

test("a clip with no audio track says No sound; a sound added to it says Sound, and Remove says No sound again", async ({ page }, info) => {
    const camera = await openCamera(page);
    // Wide: its frame is lower than the screen's top, the chips are not.
    await pick(page, camera, { audio: false, width: 640, height: 360, refuse: "sound" });
    const silent = camera.getByRole("img", { name: "This video has no sound" });
    await expect(silent).toHaveText("No sound");
    await expect(silent).toHaveCSS("font-family", /^"?Jua/);
    // Nothing to hear, so nothing to tap for.
    await expect(camera.getByRole("button", { name: "Tap to unmute" })).toHaveCount(0);
    const retake = await camera.getByRole("button", { name: "Retake" }).boundingBox();
    expect((await silent.boundingBox()).y).toBeCloseTo(retake.y + retake.height + 12, 0);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await page.screenshot({ path: info.outputPath(`silent-${colorScheme}.png`), scale: "css" });
    }

    await camera.getByRole("button", { name: "Add sound", exact: true }).click();
    const picker = page.getByRole("dialog", { name: "Choose a sound" });
    await expect(picker).toBeVisible();
    expect((await state(camera)).paused).toBe(true);
    const own = Buffer.from(await page.evaluate(async () => {
        // One second of a tone.
        const view = new DataView(new ArrayBuffer(44 + 16_000));
        const text = (at, value) => [...value].forEach((letter, index) => view.setUint8(at + index, letter.charCodeAt(0)));
        text(0, "RIFF"); view.setUint32(4, 36 + 16_000, true); text(8, "WAVEfmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
        view.setUint32(24, 8000, true); view.setUint32(28, 16_000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, 16_000, true);
        for (let at = 0; at < 8000; at += 1) view.setInt16(44 + at * 2, Math.sin(at * 0.35) * 8000, true);
        return [...new Uint8Array(view.buffer)];
    }));
    await picker.locator("[data-fy-snd-file]").setInputFiles({ name: "tone.wav", mimeType: "video/mp4", buffer: own });
    const editor = page.getByRole("dialog", { name: "Sound", exact: true });
    await expect(editor).toBeVisible({ timeout: 15_000 });
    await editor.getByRole("button", { name: "Done", exact: true }).click();
    await expect(editor).toHaveCount(0, { timeout: 40_000 });
    await expect(camera.getByRole("img", { name: "Sound added" })).toHaveText("Sound");
    await expect(silent).toHaveCount(0);
    await expect.poll(() => state(camera)).toEqual(PLAYING);
    await camera.getByRole("button", { name: "Sound options" }).click();
    await page.getByRole("dialog", { name: "Sound options" }).getByRole("button", { name: /Remove sound/ }).click();
    await expect(silent).toBeVisible();
    await expect(camera.getByRole("img", { name: "Sound added" })).toHaveCount(0);
});

test("a browser that wants a tap before sound plays the clip muted and offers it, in the Story viewer's words", async ({ page }, info) => {
    const camera = await openCamera(page);
    await pick(page, camera, { refuse: "sound" });
    const unmute = camera.getByRole("button", { name: "Tap to unmute", exact: true });
    await expect(unmute).toBeVisible();
    await expect.poll(() => state(camera)).toEqual({ ...PLAYING, muted: true });
    await page.screenshot({ path: info.outputPath("unmute.png"), scale: "css" });
    await unmute.click();
    await expect(unmute).toHaveCount(0);
    await expect.poll(() => state(camera)).toEqual(PLAYING);
    // That tap was for the sound, not a caption.
    await expect(camera.getByRole("textbox", { name: "Caption" })).toHaveCount(0);

    // One that plays nothing at all; a tap on the clip itself starts it too.
    await camera.getByRole("button", { name: "Retake" }).click();
    await expect(video(camera)).toHaveCount(0);
    await pick(page, camera, { refuse: "all" });
    await expect(camera.getByRole("button", { name: "Tap to play", exact: true })).toBeVisible();
    await camera.locator(".review-stage").click({ position: { x: 180, y: 500 } });
    await expect.poll(() => state(camera)).toEqual(PLAYING);
    await expect(camera.getByRole("button", { name: /^Tap to/ })).toHaveCount(0);
});

test("the keyboard and screen readers can pause it, and it stops while the page is away", async ({ page }) => {
    const camera = await openCamera(page);
    await pick(page, camera);
    await expect.poll(() => state(camera)).toEqual(PLAYING);
    const pause = camera.getByRole("button", { name: "Pause", exact: true });
    await expect(pause).toHaveCSS("opacity", "0");
    await camera.getByRole("button", { name: "Close camera" }).focus();
    await page.keyboard.press("Tab");
    await expect(pause).toBeFocused();
    await expect(pause).toHaveCSS("opacity", "1");
    await page.keyboard.press("Enter");
    const play = camera.getByRole("button", { name: "Play", exact: true });
    await expect(play).toBeFocused();
    expect((await state(camera)).paused).toBe(true);

    const away = (hidden) => page.evaluate((value) => {
        Object.defineProperty(document, "hidden", { configurable: true, value });
        document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
    // A pause of one's own stays when the page comes back.
    await away(true);
    await away(false);
    expect((await state(camera)).paused).toBe(true);
    await page.keyboard.press("Enter");
    await expect.poll(() => state(camera)).toEqual(PLAYING);
    await away(true);
    expect((await state(camera)).paused).toBe(true);
    await away(false);
    await expect.poll(() => state(camera)).toEqual(PLAYING);

    // Closed, nothing goes on being heard.
    const clip = await video(camera).elementHandle();
    await camera.getByRole("button", { name: "Close camera" }).click();
    await expect(camera).toBeHidden();
    expect(await clip.evaluate((element) => element.paused)).toBe(true);
});
