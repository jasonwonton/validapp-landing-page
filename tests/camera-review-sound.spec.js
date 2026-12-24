import { expect, test } from "@playwright/test";

// Add sound on a clip under review (app/camera/review-sound.js, after iOS
// CaptureReviewSound / CaptureSoundSheet), and the random sound a photo gets
// for For You in Send to (CaptureSendSheet+Sound). The microphone hums at
// 1000 Hz and the demo's sounds play other notes, so a sent file says whose
// audio is in it. Clips are really recorded, mixed and uploaded (to the demo).

const MIC = 1000;
const HALLWAY = [330, 415, 494]; // post-demo.js "Hallway Hype"
const LATE_BUS = [294, 349]; // "Late bus"

test.beforeEach(async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Records with Chromium's canvas camera");
    test.slow();
    await page.addInitScript((hum) => {
        const picture = (facing) => {
            const canvas = Object.assign(document.createElement("canvas"), { width: 720, height: 1280 });
            const context = canvas.getContext("2d");
            let turn = 0;
            const paint = () => {
                turn += 0.05;
                const sky = context.createLinearGradient(0, 0, 720, 1280);
                sky.addColorStop(0, "#ff9a8b"); sky.addColorStop(1, "#6a82fb");
                context.fillStyle = sky; context.fillRect(0, 0, 720, 1280);
                context.fillStyle = "rgba(255,255,255,.85)";
                context.beginPath(); context.arc(360 + Math.sin(turn) * 160, 560, 130, 0, Math.PI * 2); context.fill();
            };
            paint();
            const timer = setInterval(paint, 40);
            const stream = canvas.captureStream(25);
            const [track] = stream.getVideoTracks();
            track.getSettings = () => ({ facingMode: facing, width: 720, height: 1280 });
            track.getCapabilities = () => ({});
            track.applyConstraints = async () => {};
            const stop = track.stop.bind(track);
            track.stop = () => { clearInterval(timer); stop(); };
            return stream;
        };
        const microphone = () => {
            const audio = new AudioContext();
            const tone = new OscillatorNode(audio, { frequency: hum });
            const output = audio.createMediaStreamDestination();
            tone.connect(new GainNode(audio, { gain: 0.3 })).connect(output);
            tone.start();
            return output.stream;
        };
        Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => ({ state: "granted" }) } });
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
            getUserMedia: async (constraints) => (constraints.video ? picture(constraints.video.facingMode?.ideal || "user") : microphone()),
            enumerateDevices: async () => [], addEventListener() {}, removeEventListener() {},
        } });
        // Every file shown by an object URL, to compare with what is sent.
        window.shown = new Map();
        const createObjectURL = URL.createObjectURL.bind(URL);
        URL.createObjectURL = (blob) => { const url = createObjectURL(blob); shown.set(url, blob); return url; };
    }, MIC);
});

async function signIn(page, query, { forYou = true } = {}) {
    await page.goto(`/app/?demo=1&signin=1&stories=1&recap=off&ingest=1&fypost=ingest${query}`);
    await page.evaluate(async (forYou) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) { return { ...(await getConfig.apply(this, args)), enable_web_for_you: forYou, for_you_enabled: forYou }; };
        Object.assign(window, { uploaded: [], sent: [], stories: [] });
        DemoAPI.prototype.putDirectUpload = async (file) => { uploaded.push(file); };
        const send = DemoAPI.prototype.sendChatMessage;
        DemoAPI.prototype.sendChatMessage = function (...args) { sent.push(args[2]); return send.apply(this, args); };
        const publish = DemoAPI.prototype.publishStory;
        DemoAPI.prototype.publishStory = function (...args) { stories.push(args[1]); return publish.apply(this, args); };
    }, forYou);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.getByRole("button", { name: "Chats", exact: true })).toBeVisible({ timeout: 20_000 });
}

async function openChatCamera(page, query = "", options = {}) {
    await signIn(page, query, options);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.getByRole("button", { name: "Open camera" }).click();
    return page.getByRole("dialog", { name: "Send media" });
}

/** Holds the shutter for `ms`, and waits for the clip's review. */
async function record(page, camera, ms = 2600) {
    const shutter = camera.getByRole("button", { name: "Take photo", exact: true });
    await expect(shutter).toBeEnabled();
    const box = await shutter.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(camera.locator(".live-camera-timer")).toBeVisible();
    await page.waitForTimeout(ms);
    await page.mouse.up();
    await expect(camera.getByLabel("Video preview")).toBeVisible({ timeout: 15_000 });
}

const picker = (page) => page.getByRole("dialog", { name: "Choose a sound" });
const editor = (page) => page.getByRole("dialog", { name: "Sound", exact: true });

async function choose(page, title = "Hallway Hype") {
    const use = picker(page).getByRole("button", { name: `Use ${title}`, exact: true });
    await expect(use).toBeVisible({ timeout: 15_000 });
    await use.click();
    await expect(editor(page)).toBeVisible({ timeout: 15_000 });
}
/** ✓, then the clip played once more while it is made. */
async function finish(page) {
    await editor(page).getByRole("button", { name: "Done", exact: true }).click();
    await expect(editor(page).getByRole("status")).toHaveText("Adding sound…");
    await expect(editor(page)).toHaveCount(0, { timeout: 40_000 });
}

/** How much of a file's audio is at each note (0...1 of what it holds), and its length. */
const heard = (page, name, notes) => page.evaluate(async ({ name, notes }) => {
    const blob = name === "review" ? shown.get(document.querySelector(".review-stage video").src) : uploaded.at(-1);
    const audio = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(await blob.arrayBuffer());
    const samples = audio.getChannelData(0);
    const size = 4800;
    const levels = notes.map(() => 0);
    let all = 0;
    for (let from = 0; from + size <= samples.length; from += size) {
        const part = samples.subarray(from, from + size);
        all += part.reduce((sum, value) => sum + value * value, 0) / size;
        notes.forEach((note, index) => {
            let sine = 0, cosine = 0;
            part.forEach((value, at) => { const angle = (2 * Math.PI * note * at) / audio.sampleRate; sine += value * Math.sin(angle); cosine += value * Math.cos(angle); });
            levels[index] += (2 * (sine * sine + cosine * cosine)) / (size * size);
        });
    }
    return { seconds: audio.duration, levels: levels.map((level) => (all ? level / all : 0)), loudness: all / Math.floor(samples.length / size) };
}, { name, notes });
/** What each For You post was created with. */
const posted = (page) => page.evaluate(async () => (await window.__validForYouPost.demo()).requests.filter((request) => request.method === "POST" && request.path.endsWith("/posts")).map((request) => request.body));
const sum = (list) => list.reduce((total, value) => total + value, 0);

/** One file's fingerprint, to tell it from another. */
const digest = (page, name) => page.evaluate(async (name) => {
    const blob = name === "review" ? shown.get(document.querySelector(".review-stage video").src) : uploaded.at(-1);
    const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return `${blob.size}:${[...new Uint8Array(hash)].map((byte) => byte.toString(16)).join("")}`;
}, name);

test("a chat clip gets a sound: chosen, cut, heard in the review, and in the file that is sent", async ({ page }, info) => {
    await page.setViewportSize({ width: 393, height: 852 });
    const camera = await openChatCamera(page);
    await record(page, camera);
    const tool = camera.getByRole("button", { name: "Add sound", exact: true });
    await expect(tool).toHaveAttribute("aria-description", "Choose a sound on Valid or from a video");
    // The clip just taken is heard as it is, with no player's bar over it (camera-video-review.spec.js).
    await expect.poll(() => camera.getByLabel("Video preview").evaluate((video) => [video.controls, video.muted, video.paused])).toEqual([false, false, false]);
    // Last of the editing tools, over ①/∞.
    const order = await camera.locator("[data-review-tools] > button:visible").evaluateAll((buttons) => buttons.map((button) => Object.keys(button.dataset)[0]));
    expect(order).toEqual(["photoText", "photoSound", "chatViewOnce"]);
    await expect(camera.locator(".review-sound-added")).toBeHidden();
    await camera.getByRole("button", { name: "Add or edit caption" }).click();
    await camera.getByRole("textbox", { name: "Caption" }).fill("On the bus");
    // The tools step aside while a caption is typed.
    await expect(tool).toBeHidden();
    await camera.getByRole("textbox", { name: "Caption" }).press("Enter");
    const before = await digest(page, "review");
    const mine = await heard(page, "review", [MIC, ...HALLWAY]);
    expect(mine.levels[0]).toBeGreaterThan(0.8);

    await tool.click();
    await expect(picker(page).getByRole("button", { name: "Cancel" })).toBeVisible();
    await expect(picker(page).getByRole("heading", { name: "Trending sounds" })).toBeVisible({ timeout: 15_000 });
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await page.screenshot({ path: info.outputPath(`picker-${colorScheme}.png`), scale: "css", animations: "disabled" });
    }
    await choose(page);
    const sheet = editor(page);
    // As long as the clip: how long the button was really held is up to the machine.
    await expect(sheet.locator("[data-sound-times]")).toHaveText(/^0:00 – 0:0\d$/);
    const length = Number((await sheet.locator("[data-sound-times]").textContent()).at(-1));
    expect(Math.abs(length + 0.5 - mine.seconds)).toBeLessThan(0.7);
    await expect(sheet.locator("[data-sound-length]")).toHaveText(`0:0${length} of 0:12`);
    await expect(sheet).toContainText("Drag the sound to pick the part you want");
    await expect(sheet.getByRole("slider", { name: "Volume" })).toHaveAttribute("aria-valuetext", "My audio 0%, sound 100%");
    // The clip plays with the sound; a tap pauses it and plays it again.
    const clip = sheet.getByRole("button", { name: "Your clip with the sound" });
    await expect.poll(() => clip.locator("video.is-front").evaluate((video) => !video.paused && video.currentTime > 0.2)).toBe(true);
    await clip.click();
    await expect(clip).toHaveAttribute("aria-description", "Plays it");
    await clip.click();
    await expect(clip).toHaveAttribute("aria-description", "Pauses it");
    // Another part of it.
    await sheet.getByRole("slider", { name: "Sound start" }).focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(sheet.locator("[data-sound-times]")).toHaveText(`0:02 – 0:0${length + 2}`);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await page.waitForTimeout(400);
        await page.screenshot({ path: info.outputPath(`editor-${colorScheme}.png`), scale: "css" });
    }
    await finish(page);

    // The review is the clip with the sound from now on; what was written on it stays.
    const added = camera.getByRole("img", { name: "Sound added" });
    await expect(added).toBeVisible();
    // Beside the length, under Retake.
    const retake = await camera.getByRole("button", { name: "Retake" }).boundingBox();
    const duration = await camera.locator(".review-duration").boundingBox();
    expect(duration.x).toBeCloseTo(retake.x, 0);
    expect(duration.y).toBeGreaterThan(retake.y + retake.height);
    expect((await added.boundingBox()).x).toBeGreaterThan(duration.x + duration.width);
    await expect(camera.getByRole("button", { name: "Sound options" })).toHaveAttribute("aria-description", "Edit, change or remove the sound");
    await expect(camera.locator(".review-caption")).toContainText("On the bus");
    await expect.poll(() => camera.getByLabel("Video preview").evaluate((video) => !video.paused && !video.muted && video.currentTime > 0.1)).toBe(true);
    expect(await digest(page, "review")).not.toBe(before);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await page.screenshot({ path: info.outputPath(`review-${colorScheme}.png`), scale: "css" });
    }
    const reviewed = await digest(page, "review");
    await camera.locator(".chat-media-publish").click();
    await expect(camera).toBeHidden();
    await expect.poll(() => page.evaluate(() => sent.length)).toBe(1);
    expect(await digest(page, "uploaded")).toBe(reviewed);
    const file = await heard(page, "uploaded", [MIC, ...HALLWAY]);
    expect(file.loudness).toBeGreaterThan(0.0005);
    expect(sum(file.levels.slice(1))).toBeGreaterThan(0.7);
    expect(file.levels[0]).toBeLessThan(0.02);
    expect(file.seconds).toBeGreaterThan(mine.seconds - 0.7);
    expect(file.seconds).toBeLessThan(mine.seconds + 0.7);
    expect(await page.evaluate(() => sent[0].media_text_overlay.text)).toBe("On the bus");
    expect(await page.evaluate(() => JSON.stringify(sent[0]))).not.toContain("sound");
});

test("both can be heard, another sound taken, and Remove goes back to the clip as it was", async ({ page }, info) => {
    await page.setViewportSize({ width: 393, height: 852 });
    const camera = await openChatCamera(page);
    await record(page, camera, 1800);
    const before = await digest(page, "review");
    await camera.getByRole("button", { name: "Add sound", exact: true }).click();
    await choose(page);
    const volume = editor(page).getByRole("slider", { name: "Volume" });
    await volume.fill("50");
    await expect(volume).toHaveAttribute("aria-valuetext", "My audio 100%, sound 100%");
    await finish(page);
    const both = await heard(page, "review", [MIC, ...HALLWAY]);
    expect(both.levels[0]).toBeGreaterThan(0.05);
    expect(sum(both.levels.slice(1))).toBeGreaterThan(0.05);

    // What is on, and what can be done with it.
    const options = page.getByRole("dialog", { name: "Sound options" });
    await camera.getByRole("button", { name: "Sound options" }).click();
    await expect(options).toContainText("Sound 100% · My audio 100%");
    await expect(options.locator("[data-sound-option]")).toHaveText([/^Edit sound\s*Pick another part, or change the volume$/, /^Change sound\s*Choose another sound$/, /^Remove sound\s*Go back to your own audio$/]);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await page.waitForTimeout(300);
        await page.screenshot({ path: info.outputPath(`options-${colorScheme}.png`), scale: "css" });
    }
    // Edit starts from the clip itself and the volumes last set; × changes nothing.
    await options.getByRole("button", { name: /Edit sound/ }).click();
    await expect(volume).toHaveValue("50");
    const mixed = await digest(page, "review");
    await editor(page).getByRole("button", { name: "Cancel" }).click();
    await expect(editor(page)).toHaveCount(0);
    expect(await digest(page, "review")).toBe(mixed);
    await camera.getByRole("button", { name: "Sound options" }).click();
    await options.getByRole("button", { name: /Change sound/ }).click();
    await choose(page, "Late bus");
    await finish(page);
    const other = await heard(page, "review", [MIC, ...LATE_BUS, 415, 494]);
    expect(other.levels[0]).toBeLessThan(0.02);
    expect(sum(other.levels.slice(1, 3))).toBeGreaterThan(0.6);
    expect(sum(other.levels.slice(3))).toBeLessThan(0.1);

    await camera.getByRole("button", { name: "Sound options" }).click();
    await options.getByRole("button", { name: /Remove sound/ }).click();
    await expect(camera.getByRole("button", { name: "Add sound", exact: true })).toBeVisible();
    await expect(camera.locator(".review-sound-added")).toBeHidden();
    expect(await digest(page, "review")).toBe(before);
    await camera.locator(".chat-media-publish").click();
    await expect.poll(() => page.evaluate(() => sent.length)).toBe(1);
    expect(await digest(page, "uploaded")).toBe(before);
});

test("a Story clip carries the sound, and a For You post of it credits Valid's sound", async ({ page }) => {
    await signIn(page, "");
    await page.getByRole("button", { name: "Camera", exact: true }).click();
    const memento = page.getByRole("dialog", { name: "Today's Memento" });
    await memento.getByRole("button", { name: "Camera", exact: true }).click();
    const camera = page.getByRole("dialog", { name: "Send media" });
    await record(page, camera);
    await camera.getByRole("button", { name: "Add sound", exact: true }).click();
    await choose(page);
    await editor(page).getByRole("slider", { name: "Sound start" }).focus();
    await page.keyboard.press("ArrowRight");
    await finish(page);
    const reviewed = await digest(page, "review");
    await camera.locator(".chat-media-publish").click();
    const sheet = page.getByRole("dialog", { name: "Send to" });
    await sheet.getByRole("button", { name: "My Story", exact: true }).click();
    await sheet.locator("[data-fy-send-toggle] strong").click();
    // A clip keeps its own audio, or this sound: no random one.
    await expect(sheet.locator("[data-fy-send-caption]")).toBeVisible();
    await expect(sheet.locator(".fy-send-sound")).toHaveCount(0);
    await sheet.locator(".send-to-send").click();
    await expect(camera).toBeHidden();
    await expect.poll(() => page.evaluate(() => stories.length), { timeout: 20_000 }).toBe(1);
    expect(await digest(page, "uploaded")).toBe(reviewed);
    const file = await heard(page, "uploaded", [MIC, ...HALLWAY]);
    expect(sum(file.levels.slice(1))).toBeGreaterThan(0.7);
    expect(file.levels[0]).toBeLessThan(0.02);
    await expect.poll(async () => (await posted(page)).length, { timeout: 20_000 }).toBe(1);
    expect((await posted(page))[0]).toMatchObject({ kind: "video", sound_id: "e2000000-0000-4000-8000-000000000001", sound_start_ms: 1000, sound_pick: { source: "picker" } });
});

test("a sound that can't be read, or a clip that can't be made, is said and leaves the clip as it was", async ({ page }) => {
    const camera = await openChatCamera(page, ",soundfail");
    await record(page, camera, 1500);
    const before = await digest(page, "review");
    await camera.getByRole("button", { name: "Add sound", exact: true }).click();
    await picker(page).getByRole("button", { name: "Use Hallway Hype", exact: true }).click();
    await expect(picker(page).getByRole("status")).toContainText("Couldn't get this sound. Try again.");
    // A video of the person's own: nothing is asked of the server.
    const own = Buffer.from(await page.evaluate(async () => {
        const { webmWithDuration } = await import("/app/for-you/post-editor-sources.js");
        const clip = shown.get(document.querySelector(".review-stage video").src);
        const { head, skip } = webmWithDuration(new Uint8Array(await clip.arrayBuffer()), 1.5);
        const bytes = new Uint8Array(await new Blob([head, clip.slice(skip)]).arrayBuffer());
        return btoa(bytes.reduce((text, byte) => text + String.fromCharCode(byte), ""));
    }), "base64");
    await picker(page).locator("[data-fy-snd-file]").setInputFiles({ name: "clip.webm", mimeType: "video/webm", buffer: own });
    await expect(editor(page)).toBeVisible({ timeout: 15_000 });
    await expect(editor(page)).toContainText("The whole sound plays once");
    await page.evaluate(() => { window.RealRecorder = MediaRecorder; window.MediaRecorder = class { static isTypeSupported() { return true; } constructor() { throw new DOMException("no", "NotSupportedError"); } }; });
    await editor(page).getByRole("button", { name: "Done", exact: true }).click();
    await expect(editor(page).getByRole("alert")).toHaveText("The sound couldn't be added. Try again.");
    await expect(editor(page).getByRole("button", { name: "Done", exact: true })).toBeEnabled();
    // Stopped while it is made: back to the clip.
    await page.evaluate(() => { window.MediaRecorder = RealRecorder; });
    await editor(page).getByRole("button", { name: "Done", exact: true }).click();
    await expect(editor(page).getByRole("status")).toHaveText("Adding sound…");
    await editor(page).getByRole("button", { name: "Cancel" }).click();
    await expect(editor(page)).toHaveCount(0);
    await expect(camera.getByRole("button", { name: "Add sound", exact: true })).toBeEnabled();
    expect(await digest(page, "review")).toBe(before);
    await camera.locator(".chat-media-publish").click();
    await expect.poll(() => page.evaluate(() => sent.length)).toBe(1);
    expect(await digest(page, "uploaded")).toBe(before);
});

test("with For You off for the account, a sound still comes from a video of one's own", async ({ page }) => {
    const camera = await openChatCamera(page, "", { forYou: false });
    await record(page, camera, 1200);
    await camera.getByRole("button", { name: "Add sound", exact: true }).click();
    await expect(picker(page).getByRole("button", { name: "Use a sound from a video" })).toBeVisible();
    await expect(picker(page).getByRole("searchbox")).toBeHidden();
    await expect(picker(page).getByRole("heading")).toHaveText(["From your videos"]);
    await picker(page).getByRole("button", { name: "Cancel" }).click();
    await expect(picker(page)).toHaveCount(0);
    await expect.poll(() => camera.getByLabel("Video preview").evaluate((video) => !video.paused)).toBe(true);
});

test("a photo has no sound tool; posted to For You it gets a random sound that × takes off", async ({ page }, info) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await signIn(page, "");
    const shoot = async () => {
        await page.getByRole("button", { name: "Camera", exact: true }).click();
        const memento = page.getByRole("dialog", { name: "Today's Memento" });
        await memento.getByRole("button", { name: "Camera", exact: true }).click();
        const camera = page.getByRole("dialog", { name: "Send media" });
        await camera.getByRole("button", { name: "Take photo", exact: true }).click();
        await expect(camera.getByRole("img", { name: "Photo preview" })).toBeVisible();
        await expect(camera.locator("[data-photo-sound]")).toBeHidden();
        await camera.locator(".chat-media-publish").click();
        await page.getByRole("dialog", { name: "Send to" }).locator("[data-fy-send-toggle] strong").click();
        return page.getByRole("dialog", { name: "Send to" });
    };
    let sheet = await shoot();
    const line = sheet.locator(".fy-send-sound");
    await expect(line).toContainText("Random sound for your photo", { timeout: 15_000 });
    // It plays as soon as it's found, and a tap pauses it.
    const play = line.getByRole("button", { name: /^Sound: / });
    await expect(play).toHaveAttribute("aria-description", "Pause the sound");
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await page.screenshot({ path: info.outputPath(`random-${colorScheme}.png`), scale: "css" });
    }
    await play.click();
    await expect(play).toHaveAttribute("aria-description", "Play the sound");
    await sheet.locator(".send-to-send").click();
    await expect.poll(async () => (await posted(page)).length, { timeout: 20_000 }).toBe(1);
    const [first] = await posted(page);
    expect(first).toMatchObject({ kind: "carousel", sound_start_ms: 0, sound_pick: { source: "auto" } });
    expect(first.sound_id).toBeTruthy();

    sheet = await shoot();
    await expect(line).toBeVisible({ timeout: 15_000 });
    await line.getByRole("button", { name: "Post without a sound" }).click();
    await expect(line).toHaveCount(0);
    await sheet.locator(".send-to-send").click();
    await expect.poll(async () => (await posted(page)).length, { timeout: 20_000 }).toBe(2);
    const second = (await posted(page))[1];
    expect(second.auto_sound_skipped).toBe("removed");
    expect(second.sound_id).toBeUndefined();
});
