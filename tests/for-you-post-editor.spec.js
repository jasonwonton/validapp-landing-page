import { expect, test } from "@playwright/test";
import path from "node:path";
import { modulePath } from "./fixtures/app-modules.js";

// The clip editor, texts and sounds of a For You post (app/for-you/post-editor*.js,
// post-text*.js, post-sound*.js) on the localhost demo: post-demo.js answers the
// routes and makes the sounds; window.__validForYouPost.demo() shows what was sent.

// Added to the project's own options: the DGX names a browser there that plays MP4.
test.use({ launchOptions: async ({ launchOptions, browserName }, use) => use(browserName === "chromium" ? { ...launchOptions, args: [...(launchOptions.args || []), "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } : launchOptions) });

const FIXTURES = path.resolve("tests/fixtures/for-you");
const clip = (name) => path.join(FIXTURES, name);
const demo = (page) => page.evaluate(() => window.__validForYouPost.demo());
const created = async (page) => (await demo(page)).requests.filter((request) => request.method === "POST" && request.path.endsWith("/posts")).at(-1).body;

async function openForYou(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&foryoudiscover=on&fypost=ingest${query}`);
    await page.evaluate(async (demoModule) => {
        const { DemoAPI } = await import(demoModule);
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) { return Object.assign(await getConfig.apply(this, args), { enable_web_media_ingest: true }); };
    }, modulePath("demo-api.js"));
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

async function openRecorder(page, query = "") {
    await openForYou(page, query);
    await page.getByRole("button", { name: "Post to For You" }).click();
    // Only Chromium has a fake camera; elsewhere the library is what's tested.
    if (page.context().browser().browserType().name() !== "chromium") return;
    await expect.poll(() => page.locator("[data-fy-rec-preview]").evaluate((video) => video.readyState >= 2)).toBe(true);
}

async function take(page, ms = 1300) {
    await page.getByRole("button", { name: "Record", exact: true }).click();
    const primer = page.getByRole("dialog", { name: "Sound for your videos" });
    await expect(primer.or(page.getByRole("button", { name: "Stop recording" }))).toBeVisible({ timeout: 10_000 });
    if (await primer.count()) await primer.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("button", { name: "Stop recording" })).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(ms);
    await page.getByRole("button", { name: "Stop recording" }).click();
}

async function post(page, caption = "x") {
    await expect(page.locator("[data-fy-step]")).toBeVisible({ timeout: 30_000 });
    await page.locator("[data-fy-step-caption]").click();
    await page.locator("[data-fy-cap-text]").fill(caption);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.locator("[data-fy-step-post]").click();
    await expect(page.locator(".fy-post-status")).toContainText("Posted", { timeout: 20_000 });
}

/** The middle row (0 to 1 down) of the picked red in the frame at `seconds` of the video on the post step; null when there is none. */
const redRow = (page, seconds) => page.locator("[data-fy-step] video").evaluate(async (video, seconds) => {
    video.pause();
    const landed = new Promise((resolve) => video.addEventListener("seeked", resolve, { once: true }));
    video.currentTime = seconds;
    await landed;
    const canvas = Object.assign(document.createElement("canvas"), { width: video.videoWidth, height: video.videoHeight });
    const context = canvas.getContext("2d");
    context.drawImage(video, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const rows = [];
    for (let at = 0; at < data.length; at += 4) if (Math.abs(data[at] - 255) < 30 && Math.abs(data[at + 1] - 59) < 35 && Math.abs(data[at + 2] - 92) < 40) rows.push(Math.floor(at / 4 / canvas.width));
    return rows.length > 500 ? rows[Math.floor(rows.length / 2)] / canvas.height : null;
}, seconds);

test("videos join as clips: trim, split, speed, order and delete, a timed text burned in, and the words sent to be checked", async ({ page }) => {
    await openRecorder(page);
    await page.locator("[data-fy-rec-file]").setInputFiles([clip("clip1-720.mp4"), clip("clip3-720.mp4")]);
    const clips = page.locator("[data-fy-ed-clip]");
    await expect(clips).toHaveCount(2, { timeout: 15_000 });
    await expect(page.locator("[data-fy-ed-length]")).toHaveText("0:12 of 60s");
    // Trim start, half a second at a time, while the strip's pictures are still arriving.
    const start = page.getByRole("slider", { name: "Trim start" });
    await start.focus();
    for (let press = 0; press < 4; press += 1) await page.keyboard.press("ArrowRight");
    await expect(page.locator("[data-fy-ed-trim-length]")).toHaveText("0:04 of this clip");
    // Split where the playhead is; at a clip's edge it says so.
    await clips.nth(1).click();
    await page.getByRole("button", { name: "Split", exact: true }).click();
    await expect(page.locator("[data-fy-ed-message]")).toHaveText("Move the playhead inside this clip to split it.");
    const line = page.getByRole("slider", { name: "Timeline" });
    await line.focus();
    for (let press = 0; press < 4; press += 1) await page.keyboard.press("ArrowRight");
    await page.getByRole("button", { name: "Split", exact: true }).click();
    await expect(clips).toHaveCount(3);
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("dialog", { name: "Delete this clip?" }).getByRole("button", { name: "Delete clip" }).click();
    await expect(clips).toHaveCount(2);
    await clips.nth(1).click();
    await page.getByRole("button", { name: "Speed, 1×" }).click();
    await page.getByRole("dialog", { name: "Speed" }).getByRole("button", { name: "2×" }).click();
    await expect(clips.nth(1)).toContainText("2×");
    await page.getByRole("button", { name: "Left", exact: true }).click();
    await expect(clips.first()).toContainText("2×");

    // A text: its block colour, dragged down, shown from 1 s.
    await page.getByRole("button", { name: "Text", exact: true }).click();
    await page.getByRole("textbox", { name: "Text on video" }).fill("<b>snow day</b>");
    await page.getByRole("button", { name: "Highlight: Shadow" }).click();
    await page.getByRole("button", { name: "Red", exact: true }).click();
    await page.getByRole("button", { name: "Font Strong" }).click();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    const text = page.getByRole("button", { name: "Text: <b>snow day</b>" });
    await expect(text).toBeInViewport({ ratio: 1 });
    const box = await text.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 2, y + 150, { steps: 5 });
    await expect(page.locator(".fy-placed-bin")).toBeVisible();
    await page.mouse.up();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    // A new text's own row opens, to set when it shows.
    await expect(page.getByText("Text selected · Drag its ends to adjust")).toBeVisible();
    await page.getByRole("slider", { name: /^Start of/ }).focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(text).toBeVisible();
    await page.locator("[data-fy-ed-track-done]").click();

    await page.locator("[data-fy-ed-next]").click();
    await expect(page.getByRole("progressbar", { name: "Getting your video ready…" })).toBeVisible();
    await expect(page.locator("[data-fy-step] video.fy-step-video")).toBeVisible({ timeout: 30_000 });
    // Burned in where it was put, and only from its start.
    expect(await redRow(page, 0.5)).toBeNull();
    const row = await redRow(page, 2);
    expect(row).not.toBeNull();

    await post(page, "clips");
    const body = await created(page);
    expect(body).toMatchObject({ kind: "video", text_overlays: [expect.objectContaining({ position: 0, text: "<b>snow day</b>", style: "background", color: "#FF3B5C", font: "strong", start_ms: 1000 })] });
    expect(body.text_overlays[0].y).toBeGreaterThan(0.6);
    expect(Math.abs(row - body.text_overlays[0].y)).toBeLessThan(0.02);
    expect(body).not.toHaveProperty("sound_id");
    // The words go to the server and nowhere else.
    expect((await demo(page)).requests.some((request) => /snow/i.test(decodeURIComponent(request.path)))).toBe(false);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain("snow");
});

test("a video that can't be made keeps every take: the camera says so, and Next works again", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "fake camera and microphone are Chromium's");
    await openRecorder(page);
    // Speed goes with the take; the last clip can go.
    await page.getByRole("button", { name: "Speed, 1×" }).click();
    await expect(page.getByRole("button", { name: "Speed, 2×" })).toBeVisible();
    const started = Date.now();
    await take(page, 2400);
    const longest = Date.now() - started;
    await take(page, 700);
    await expect(page.locator("[data-fy-rec-tick]")).toHaveCount(2);
    await page.getByRole("button", { name: "Delete last clip" }).click();
    await expect(page.locator("[data-fy-rec-tick]")).toHaveCount(1);
    // The browser's sound never starts: Close still leaves.
    await page.evaluate(() => {
        window.resumeSound = AudioContext.prototype.resume;
        AudioContext.prototype.resume = () => new Promise(() => {});
    });
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.locator("[data-fy-making-close]").click();
    await expect(page.locator("[data-fy-making]")).toHaveCount(0);
    await expect(page.locator("[data-fy-rec-tick]")).toHaveCount(1);
    await page.evaluate(() => { AudioContext.prototype.resume = window.resumeSound; });
    // The browser's recorder fails as the video is being made.
    await page.evaluate(() => {
        const start = MediaRecorder.prototype.start;
        MediaRecorder.prototype.start = function () { MediaRecorder.prototype.start = start; throw new DOMException("no encoder", "NotSupportedError"); };
    });
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.locator("[data-fy-rec-message]")).toHaveText("Something went wrong. Please try again.", { timeout: 20_000 });
    await expect(page.locator("[data-fy-rec-tick]")).toHaveCount(1);
    // Again, with the app hidden part way: it waits, then goes on.
    await page.getByRole("button", { name: "Next", exact: true }).click();
    const bar = page.getByRole("progressbar", { name: "Getting your video ready…" });
    await expect.poll(async () => Number(await bar.getAttribute("aria-valuenow"))).toBeGreaterThan(5);
    const hide = (hidden) => page.evaluate((value) => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
        document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
    await hide(true);
    const at = Number(await bar.getAttribute("aria-valuenow"));
    await page.waitForTimeout(1500);
    expect(Number(await bar.getAttribute("aria-valuenow"))).toBeLessThan(Math.min(100, at + 10));
    await hide(false);
    await expect(page.locator("[data-fy-step] video.fy-step-video")).toBeVisible({ timeout: 20_000 });
    // Back keeps the take, and Next with nothing changed doesn't make it again.
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page.locator("[data-fy-rec-tick]")).toHaveCount(1);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.locator("[data-fy-step] video.fy-step-video")).toBeVisible({ timeout: 3000 });
    await post(page);
    const ingest = (await demo(page)).requests.find((request) => request.path.endsWith("/media-ingests"));
    // At least 2.4 s, at twice the speed. A busy computer stops the take later, so its own time is the most it can be.
    expect(ingest.body.duration_ms).toBeGreaterThan(1000);
    expect(ingest.body.duration_ms).toBeLessThan(longest / 2 + 200);
});

test("Use this sound from its page: the take ends with it, the made video carries it, and the post names it", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "fake camera and microphone are Chromium's");
    await openForYou(page);
    await page.locator('.fy-page [data-fy-action="sound"]').first().evaluate((button) => button.click());
    const sound = page.locator(".fy-sound-screen:not(.hidden)");
    await sound.getByRole("button", { name: "Save sound" }).click();
    await expect(sound.getByRole("button", { name: "Saved" })).toHaveAttribute("aria-pressed", "true");
    await sound.getByRole("button", { name: "Use this sound" }).click();
    await expect(page.locator("[data-fy-rec-sound]")).toHaveText("Valid theme", { timeout: 10_000 });
    await expect(page.locator("[data-fy-rec-message]")).toBeHidden();
    // Shorter than the length chosen: said. A speed would drift from it.
    await page.getByRole("radio", { name: "60s" }).click();
    await expect(page.locator("[data-fy-rec-message]")).toHaveText("This sound is 20 s, so your video can be up to 20 s.");
    await page.getByRole("button", { name: "Speed, 1×" }).click();
    await expect(page.locator("[data-fy-rec-message]")).toHaveText("Speed stays 1× with a sound, so your video stays in time with it.");
    // The part that plays.
    await page.locator("[data-fy-rec-sound]").click();
    const sheet = page.getByRole("dialog", { name: "Record to this sound" });
    await sheet.getByRole("slider", { name: "Sound start" }).focus();
    await expect(sheet.locator("[data-fy-snd-times]")).toHaveText("0:00 – 0:20");
    await sheet.getByRole("button", { name: "Change sound" }).click();
    const picker = page.getByRole("dialog", { name: "Choose a sound" });
    await picker.getByRole("searchbox").fill("#hype");
    await expect(picker.getByRole("heading", { name: "Results" })).toBeVisible();
    await picker.getByRole("button", { name: "Play Hallway Hype", exact: true }).click();
    await expect(picker.getByRole("button", { name: "Pause Hallway Hype" })).toBeVisible();
    await picker.getByRole("button", { name: "Use Hallway Hype", exact: true }).click();
    await expect(page.locator("[data-fy-rec-sound]")).toHaveText("Hallway Hype");
    await expect.poll(() => page.locator("[data-fy-rec-preview]").evaluate((video) => video.readyState >= 2)).toBe(true);
    await take(page, 1500);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.locator("[data-fy-step-sound]")).toHaveText("Hallway Hype", { timeout: 20_000 });
    // The made video has the sound's track, not silence.
    const heard = await page.locator("[data-fy-step] video").evaluate(async (video) => {
        const context = new AudioContext();
        const audio = await context.decodeAudioData(await new Promise((resolve, reject) => {
            const request = new XMLHttpRequest();
            request.open("GET", video.src);
            request.responseType = "arraybuffer";
            request.onload = () => resolve(request.response);
            request.onerror = reject;
            request.send();
        }).catch(() => new ArrayBuffer(0))).catch(() => null);
        return audio ? Math.max(...audio.getChannelData(0).slice(0, 48_000)) : video.webkitAudioDecodedByteCount;
    });
    expect(heard).toBeGreaterThan(0);
    await post(page);
    expect(await created(page)).toMatchObject({ kind: "video", sound_id: "e2000000-0000-4000-8000-000000000001", sound_start_ms: 0, sound_pick: { source: "picker", section: "search" } });
});

test("a take to a sound starts on the camera's picture of the sound's start, however late that comes", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "fake camera and microphone are Chromium's");
    await page.addInitScript(() => {
        const heard = [];
        const { play } = HTMLMediaElement.prototype;
        HTMLMediaElement.prototype.play = function (...args) { if (this.tagName === "AUDIO") heard.push(this); return play.apply(this, args); };
        const { resume } = MediaRecorder.prototype;
        window.__takes = [];
        MediaRecorder.prototype.resume = function (...args) { window.__takes.push(heard.find((audio) => !audio.paused)?.currentTime ?? null); return resume.apply(this, args); };
        // A camera whose picture is 120 ms old when it shows.
        const { requestVideoFrameCallback } = HTMLVideoElement.prototype;
        HTMLVideoElement.prototype.requestVideoFrameCallback = function (run) {
            return requestVideoFrameCallback.call(this, (now, frame) => run(now, { ...frame, mediaTime: frame.mediaTime, captureTime: performance.now() - 120 }));
        };
    });
    await openRecorder(page);
    await page.locator("[data-fy-rec-sound]").click();
    const picker = page.getByRole("dialog", { name: "Choose a sound" });
    await picker.getByRole("searchbox").fill("#hype");
    await picker.getByRole("button", { name: "Use Hallway Hype", exact: true }).click();
    await expect(page.locator("[data-fy-rec-sound]")).toHaveText("Hallway Hype");
    await expect.poll(() => page.locator("[data-fy-rec-preview]").evaluate((video) => video.readyState >= 2)).toBe(true);
    await take(page, 900);
    await take(page, 900);
    const [first, second] = await page.evaluate(() => window.__takes);
    expect(first).toBeGreaterThan(0.11);
    // The recorder waits half a second for the sound at most.
    expect(first).toBeLessThan(0.7);
    // The next one goes on from where the first ended, the same way.
    expect(second).toBeGreaterThan(first + 0.9);
});

test("photos: a text on one, a random sound that × takes off, and a chosen one named on the post", async ({ page }) => {
    await openRecorder(page);
    await page.locator("[data-fy-rec-file]").setInputFiles([clip("photo1.jpg"), clip("photo2.jpg")]);
    await expect(page.locator("[data-fy-car-tile]")).toHaveCount(2, { timeout: 15_000 });
    // Never the trending one ("late night keys").
    await expect(page.locator("[data-fy-car-sound-open]")).toHaveAccessibleName(/^Sound: (Hallway Hype|Late bus)/);
    await page.getByRole("button", { name: "Remove sound" }).click();
    await expect(page.locator("[data-fy-car-sound-open]")).toHaveText("Add sound");
    await page.getByRole("button", { name: "Text", exact: true }).click();
    await page.getByRole("textbox", { name: "Text on photo" }).fill("one\ntwo");
    await expect(page.getByRole("button", { name: "Set when text appears" })).toHaveCount(0);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    // On the photo in view, in its middle (the second: the last one added).
    const [text, photo] = [page.getByRole("button", { name: "Text: one two" }), page.getByRole("img", { name: "Photo 2 of 2" })];
    await expect(text).toBeInViewport({ ratio: 1 });
    const middle = async (item) => { const box = await item.boundingBox(); return [box.x + box.width / 2, box.y + box.height / 2]; };
    const [[x, y], [photoX, photoY]] = [await middle(text), await middle(photo)];
    expect(Math.abs(x - photoX)).toBeLessThan(3);
    expect(Math.abs(y - photoY)).toBeLessThan(12);
    await page.locator("[data-fy-car-sound-open]").click();
    const picker = page.getByRole("dialog", { name: "Choose a sound" });
    await expect(picker.getByRole("heading", { name: "Trending sounds" })).toBeVisible();
    await picker.getByRole("button", { name: "Use late night keys", exact: true }).click();
    await expect(page.locator("[data-fy-car-sound-open]")).toHaveText("late night keys · @leo_on_keys");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.locator("[data-fy-step-sound]")).toHaveText("late night keys · @leo_on_keys");
    await post(page);
    const body = await created(page);
    expect(body).toMatchObject({ kind: "carousel", sound_id: "e1000000-0000-4000-8000-000000000001", sound_start_ms: 0, sound_pick: { source: "picker", section: "trending" } });
    expect(body.text_overlays).toEqual([expect.objectContaining({ position: 1, text: "one\ntwo" })]);
});

test("a video whose sound was refused goes to Drafts with its words, to be given another", async ({ page }) => {
    await openRecorder(page, ",soundgone");
    await page.locator("[data-fy-rec-file]").setInputFiles(clip("post/portrait.mp4"));
    await page.getByRole("button", { name: "Text", exact: true }).click({ timeout: 15_000 });
    await page.getByRole("textbox", { name: "Text on video" }).fill("kept");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    // A silent video gets a random sound.
    await expect(page.locator('[data-fy-ed-track="sound"]')).toBeVisible({ timeout: 10_000 });
    await page.locator("[data-fy-ed-next]").click();
    await expect(page.locator("[data-fy-step]")).toBeVisible({ timeout: 30_000 });
    await page.locator("[data-fy-step-post]").click();
    await page.getByRole("button", { name: "Post anyway" }).click();
    await expect(page.locator(".fy-post-status")).toContainText("That sound isn't available anymore. Pick another sound to post this video.", { timeout: 20_000 });
    expect((await demo(page)).posts).toEqual([]);
    await page.getByRole("button", { name: "Post to For You" }).click();
    await page.getByRole("button", { name: "Drafts: 1" }).click();
    await page.getByRole("button", { name: /^Video draft, 0:03, / }).click();
    await expect(page.locator("[data-fy-ed-message]")).toHaveText("That sound isn't available anymore. Pick another sound to post this video.", { timeout: 15_000 });
    await expect(page.locator("[data-fy-ed-clip]")).toHaveCount(1);
});

test("a sound search that fails says so, not that nothing matches", async ({ page }) => {
    await openRecorder(page, ",soundsearchfail");
    await page.locator("[data-fy-rec-file]").setInputFiles([clip("photo1.jpg"), clip("photo2.jpg")]);
    await page.getByRole("button", { name: "Remove sound" }).click({ timeout: 15_000 });
    await page.getByRole("button", { name: "Add sound" }).click();
    const picker = page.getByRole("dialog", { name: "Choose a sound" });
    await picker.locator("[data-fy-snd-search]").fill("keys");
    await expect(picker.getByRole("status")).toContainText(/try again/i);
    await expect(picker.getByText("No sounds match")).toHaveCount(0);
});

test("a sound this site can't read into a video is said so, and the video still posts without one", async ({ page }) => {
    await openRecorder(page, ",soundfail");
    await page.locator("[data-fy-rec-file]").setInputFiles(clip("post/portrait.mp4"));
    await expect(page.locator("[data-fy-ed-clip]")).toHaveCount(1, { timeout: 15_000 });
    await page.getByRole("button", { name: "Add sound" }).click();
    const picker = page.getByRole("dialog", { name: "Choose a sound" });
    await picker.getByRole("button", { name: "Use Hallway Hype", exact: true }).click();
    await expect(picker.getByText("Couldn't get this sound. Try again.")).toBeVisible();
    await picker.getByRole("button", { name: "Done" }).click();
    await page.locator("[data-fy-ed-next]").click();
    await post(page);
    expect(await created(page)).not.toHaveProperty("sound_id");
});
