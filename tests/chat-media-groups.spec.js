// Photos and videos sent together as one message (app/chat/photo-groups.js, photo-group-send.js, photo-pager.js).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const fixture = (name) => path.join(path.dirname(fileURLToPath(import.meta.url)), `fixtures/for-you/${name}`);
const from = (page) => page.locator('[data-list-key="photos:noah-mix"]');
const tile = (page, name) => from(page).getByRole("button", { name, exact: true });
const menu = (page) => page.getByRole("dialog", { name: "Message actions", exact: true });
const viewer = (page) => page.locator("[data-chat-media-viewer]");
const position = (page) => viewer(page).getByRole("status");
const picture = (page, name, options = {}) => page.screenshot({ path: `artifacts/chat-media-groups/${name}.png`, scale: "css", animations: "disabled", ...options });
const drawn = (block) => expect.poll(() => block.locator(".chat-media-image").evaluateAll((images) => images.length > 0 && images.every((image) => image.naturalWidth > 1))).toBe(true);

test.use({ viewport: { width: 390, height: 844 } });

// ?mediagroups=1: a photo, a 25 s video (two clips), a photo, a video and a photo wait from Noah.
async function room(page, { theme = "light", query = "&mediagroups=1" } = {}) {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(`/app/?demo=1&signin=1&tab=chats&chat=chat-noah${query}`);
    await page.evaluate(async (source) => {
        const { DemoAPI } = await import(source);
        const p = DemoAPI.prototype, getChatMessages = p.getChatMessages;
        window.calls = [];
        p.getChatMessages = function (...args) { window.demo = this; return getChatMessages.apply(this, args); };
        for (const name of ["saveChatMessage", "deleteChatMessageForMe", "unsendChatMessage", "setChatMessageReaction"]) {
            const original = p[name];
            p[name] = function (...args) { window.calls.push([name, args[2]]); return original.apply(this, args); };
        }
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator('[data-message-id="msg-n4"]')).toBeVisible();
    await expect(page.locator(".chat-room-status")).toHaveText("");
}
const hold = async (page) => {
    const box = await from(page).locator(".chat-bubble").boundingBox();
    await page.mouse.move(box.x + 30, box.y + 30);
    await page.mouse.down();
    await expect(menu(page)).toBeVisible();
    await page.waitForTimeout(700);
    await page.mouse.up();
};

for (const theme of ["light", "dark"]) test(`a mixed message is one block, as on the iPhone · ${theme}`, async ({ page }) => {
    await room(page, { theme });
    await expect(page.locator(".chat-group-block")).toHaveCount(1);
    await expect(from(page).locator(".chat-group-tile")).toHaveCount(4);
    await expect(tile(page, "Video 2 of 5").locator(".chat-group-length")).toHaveText("0:25");
    await expect(tile(page, "Photo 3 of 5").locator(".chat-group-play")).toHaveCount(0);
    await expect(tile(page, "Video 4 of 5").locator(".chat-group-more")).toHaveText("+1");
    await expect(from(page).locator(".chat-group-play")).toHaveCount(1);
    const box = await from(page).locator(".chat-group-block").boundingBox();
    expect([box.width, box.height]).toEqual([218, 218]);
    const mark = await from(page).locator(".chat-group-play").boundingBox();
    expect([mark.width, mark.height]).toEqual([40, 40]);
    await drawn(from(page));
    await picture(page, `arrived-${theme}`);

    // Two, three and four of them, a video that isn't ready, and one the web can't play.
    await page.evaluate(() => {
        const rows = window.demo.chatMessages["chat-noah"], fixtures = "/tests/fixtures/for-you";
        const photo = (n) => ({ kind: "photo", photo_image_url: `${fixtures}/photo${n}.jpg` });
        const video = (n, ms, more) => ({ kind: "video", video_url: `${fixtures}/clip${n}-480.mp4`, video_thumbnail_url: `${fixtures}/clip${n}-poster.jpg`, video_state: "ready", video_duration_ms: ms, ...more });
        const add = (group, things) => things.forEach((thing, index) => rows.push({ ...rows[0], body: null, id: `${group}-${index}`, room_sequence: rows.length + 1, created_at: new Date().toISOString(), photo_group_id: group, photo_index: index, photo_count: things.length, ...thing }));
        add("two", [video(1, 8_000), photo(4)]);
        add("three", [video(2, 59_000), video(3, 3_100), photo(5)]);
        add("four", [photo(6), video(4, 14_899), video(5, 9_000, { video_url: null, video_state: "processing" }), video(1, 9_000, { video_url: null, video_state: "unavailable" })]);
    });
    await page.locator(".chat-room-screen [data-chat-list]").click();
    await page.locator('[data-open-chat="chat-noah"]').first().click();
    await expect(page.locator(".chat-group-block")).toHaveCount(4);
    await expect(page.locator('[data-list-key="photos:four"]').getByRole("button", { name: "Video 3 of 4" })).toHaveAttribute("aria-description", "Processing…");
    await expect(page.locator('[data-list-key="photos:four"] .chat-group-note')).toHaveText("Open in the app to watch");
    await drawn(page.locator(".chat-timeline"));
    await picture(page, `shapes-${theme}`);
});

test("hold, react, reply, save and delete act on the whole block", async ({ page }) => {
    await room(page);
    await hold(page);
    await picture(page, "held");
    // It is lifted as it looks, marks and all, with one set of actions.
    await expect(page.locator(".chat-message-actions[open] > .chat-lift .chat-group-play")).toHaveCount(1);
    await menu(page).getByRole("button", { name: "React love" }).click();
    await expect(from(page).locator(".chat-reaction-count")).toHaveText("1");

    await hold(page);
    await menu(page).getByRole("button", { name: "Save in chat" }).click();
    await expect(from(page).locator(".chat-saved-label")).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => demo.chatMessages["chat-noah"].filter((row) => row.photo_group_id === "noah-mix").every((row) => row.saved_in_chat))).toBe(true);

    await hold(page);
    await menu(page).getByRole("button", { name: "Reply", exact: true }).click();
    await page.locator(".chat-composer textarea").fill("the second one!");
    await picture(page, "reply");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const answer = page.locator(".chat-message.mine").last();
    await expect(answer).toContainText("the second one!");
    await expect(answer.locator(".chat-reply-preview")).toContainText("Photo");
    expect(await page.evaluate(() => demo.chatMessages["chat-noah"].at(-1).reply_to_message_id)).toBe("msg-mix-0");

    await hold(page);
    await menu(page).getByRole("button", { name: "Delete for me" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.locator(".chat-group-block")).toHaveCount(0);
    await expect(page.locator('.chat-timeline [data-message-id^="msg-mix"]')).toHaveCount(0);
    expect(await page.evaluate(() => calls)).toEqual([["setChatMessageReaction", "msg-mix-0"], ["saveChatMessage", "msg-mix-0"], ["deleteChatMessageForMe", "msg-mix-0"]]);
});

test("the viewer opens at the one tapped and pages through the block; a long video plays through its clips", async ({ page }) => {
    await room(page);
    test.skip(!await page.evaluate(() => document.createElement("video").canPlayType('video/mp4; codecs="avc1.42E01E"')), "this browser plays no MP4");
    const video = viewer(page).locator("video");
    await tile(page, "Video 2 of 5").click();
    await expect(position(page)).toHaveText("Video 2 of 5");
    await expect(video).toHaveAttribute("src", /clip1-480\.mp4$/);
    await expect(viewer(page).locator("[data-viewer-save]")).toBeVisible();
    await picture(page, "viewer-video");
    // Saving it keeps every clip, not only the one that opened.
    await page.evaluate(() => { window.kept = []; navigator.canShare = () => true; navigator.share = async ({ files }) => { kept.push(files[0].size); }; });
    await viewer(page).locator("[data-viewer-phone]").click();
    await expect.poll(() => page.evaluate(() => new Set(kept).size)).toBe(2);
    await expect(viewer(page).locator("[data-viewer-phone]")).toHaveText("Saved");
    // As one video: its second clip follows the first, and then it starts over.
    // (Played fast: the test server has no byte ranges, so nothing can be skipped.)
    await video.evaluate((element) => { element.muted = true; element.defaultPlaybackRate = element.playbackRate = 12; return element.play(); });
    await expect(video).toHaveAttribute("src", /clip2-480\.mp4$/);
    await expect.poll(() => video.evaluate((element) => !element.paused && element.currentTime > 0)).toBe(true);
    await expect(video).toHaveAttribute("src", /clip1-480\.mp4$/);
    // The page beside it is the photo, and no sound goes on under it.
    await viewer(page).getByRole("button", { name: "Next photo" }).click();
    await expect(position(page)).toHaveText("Photo 3 of 5");
    await expect(video).toBeHidden();
    expect(await video.evaluate((element) => [element.paused, element.currentSrc && element.getAttribute("src")])).toEqual([true, null]);
    await page.keyboard.press("ArrowLeft");
    await expect(position(page)).toHaveText("Video 2 of 5");
    await page.keyboard.press("ArrowRight");
    await expect(position(page)).toHaveText("Photo 3 of 5");
    // A swipe brings the next video, which is whole in one clip and loops.
    await page.mouse.move(320, 330);
    await page.mouse.down();
    await page.mouse.move(90, 330, { steps: 6 });
    await page.mouse.up();
    await expect(position(page)).toHaveText("Video 4 of 5");
    await expect(video).toHaveAttribute("src", /clip3-480\.mp4$/);
    await expect(video).toHaveJSProperty("loop", true);
    // A finger along the video's own controls moves through the video, not the pages.
    const box = await video.boundingBox();
    await page.mouse.move(box.x + 300, box.y + box.height - 30);
    await page.mouse.down();
    await page.mouse.move(box.x + 40, box.y + box.height - 30, { steps: 6 });
    await page.mouse.up();
    await expect(position(page)).toHaveText("Video 4 of 5");
    await viewer(page).getByRole("button", { name: "Next photo" }).click();
    await expect(position(page)).toHaveText("Photo 5 of 5");
    await page.keyboard.press("Escape");
    await expect(viewer(page)).toHaveJSProperty("open", false);
    // The one tapped, not the first of the block.
    await tile(page, "Photo 3 of 5").click();
    await expect(position(page)).toHaveText("Photo 3 of 5");
});

// ---- picking and sending ----------------------------------------------------
const strip = (page) => page.locator(".chat-group-strip li");
const send = (page) => page.getByRole("button", { name: "Send message", exact: true });
const retry = (page) => page.getByRole("button", { name: "Not sent. Tap to retry" });
const mine = (page) => page.locator(".chat-message.mine");
const line = (page) => page.locator(".chat-group-strip small");
const pick = async (page, names) => {
    await page.locator("[data-open-chat-media]").click();
    await expect(page.locator("[data-chat-media-dialog]")).toHaveJSProperty("open", true);
    await page.locator(".chat-media-file-input").setInputFiles(names.map(fixture));
};
const together = "&photogroups=1&mediagroups=1&ingest=1", separate = "&photogroups=1&ingest=1";
const WEBM = "post/clip.webm";

/** What the app asks of the server. `answer(kind, body)` may refuse; `lengths` are the next videos' seconds. */
async function sending(page, { query = together, theme, lengths = [] } = {}) {
    await room(page, { query, theme });
    await page.evaluate(async ({ source, lengths }) => {
        const p = (await import(source)).DemoAPI.prototype;
        Object.assign(window, { sent: [], refuse: () => null, lengths });
        const refused = (kind, body) => { const no = window.refuse(kind, body); if (no) throw Object.assign(new Error("no"), { name: "APIError" }, no); };
        const { sendChatMedia, sendChatPhotos, sendChatMessage, putDirectUpload, createMediaIngest } = p;
        p.sendChatMedia = async function (...args) { sent.push(["block", args[2]]); refused("block", args[2]); window.inside = true; try { return await sendChatMedia.apply(this, args); } finally { window.inside = false; } };
        p.sendChatPhotos = async function (...args) { sent.push(["photos", args[2]]); refused("photos", args[2]); window.inside = true; try { return await sendChatPhotos.apply(this, args); } finally { window.inside = false; } };
        p.sendChatMessage = async function (...args) { if (!window.inside) { sent.push([args[2].body ? "text" : "one", args[2]]); refused("one", args[2]); } return sendChatMessage.apply(this, args); };
        p.putDirectUpload = async function (...args) { refused("upload", args[0]); await window.hold; return putDirectUpload.apply(this, args); };
        p.createMediaIngest = function (...args) { (window.ingests ||= []).push(args[1]); return createMediaIngest.apply(this, args); };
        const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "duration").get;
        const known = new WeakMap();
        Object.defineProperty(HTMLVideoElement.prototype, "duration", { configurable: true, get() {
            if (!known.has(this) && window.lengths.length) known.set(this, window.lengths.shift());
            return known.get(this) ?? real.call(this);
        } });
    }, { source: modulePath("demo-api.js"), lengths });
}
const sent = (page) => page.evaluate(() => window.sent);
const kinds = async (page) => (await sent(page)).map(([kind]) => kind);

for (const theme of ["light", "dark"]) test(`photos and videos are picked in order and go as one message · ${theme}`, async ({ page }) => {
    await sending(page, { theme, lengths: [25, 6.2] });
    await pick(page, ["photo1.jpg", WEBM, "photo2.jpg", WEBM]);
    await expect(page.locator("[data-chat-media-dialog]")).toHaveJSProperty("open", false);
    await expect(strip(page)).toHaveCount(4);
    await expect(send(page)).toBeEnabled();
    await expect(strip(page).locator("img")).toHaveCount(4);
    expect(await strip(page).locator("img").evaluateAll((images) => images.map((image) => image.alt))).toEqual(["Photo 1 of 4", "Video 2 of 4", "Photo 3 of 4", "Video 4 of 4"]);
    await expect(page.getByRole("button", { name: "Remove video, Video 2 of 4" })).toBeVisible();
    await expect(page.locator(".chat-strip-length")).toHaveText(["0:25", "0:07"]);
    await expect(line(page)).toHaveText("Add a message or send it now");
    await page.locator(".chat-composer textarea").fill("from today");
    await picture(page, `strip-${theme}`);

    await page.evaluate(() => { window.hold = new Promise((resolve) => { window.release = resolve; }); });
    await send(page).click();
    // At once, before anything is uploaded.
    const row = mine(page).filter({ has: page.locator(".chat-group-block") });
    await expect(row.locator(".chat-group-tile")).toHaveCount(4);
    await expect(row.getByRole("button", { name: "Video 2 of 4" }).locator(".chat-group-length")).toHaveText("0:25");
    await expect(row.getByRole("progressbar", { name: "Sending photos and videos…" })).toHaveCount(1);
    await expect(strip(page)).toHaveCount(0);
    await expect(mine(page).last()).toContainText("from today");
    await drawn(row);
    const key = await row.getAttribute("data-list-key");
    await picture(page, `sending-${theme}`);
    expect(await kinds(page)).toEqual([]);
    await page.evaluate(() => window.release());
    await expect.poll(() => kinds(page)).toEqual(["block", "text"]);
    await expect(row.locator("[data-group-progress]")).toHaveCount(0);
    expect(await row.getAttribute("data-list-key")).toBe(key);
    const [[, body], [, words]] = await sent(page);
    expect(body.items.map((item) => item.parts.length)).toEqual([1, 2, 1, 1]);
    expect(new Set(body.items.flatMap((item) => item.parts).flatMap(Object.values)).size).toBe(10);
    expect(words).toMatchObject({ body: "from today" });
    expect(await page.evaluate(() => ingests.map((item) => [item.purpose, item.content_type, item.duration_ms, item.view_once]))).toEqual([["chat", "video/webm", 25_000, false], ["chat", "video/webm", 6_200, false]]);
    await expect(row.locator(".chat-group-tile")).toHaveCount(4);
    await expect(row.getByRole("button", { name: "Video 2 of 4" }).locator(".chat-group-length")).toHaveText("0:25");
    await expect(page.locator(".chat-timeline").getByText("from today")).toHaveCount(1);
    await picture(page, `sent-${theme}`);

    await row.locator("[data-message-menu]").click({ force: true });
    await page.getByRole("button", { name: "Unsend for everyone" }).click();
    await page.getByRole("button", { name: "Unsend", exact: true }).click();
    await expect(page.getByText("Message removed")).toHaveCount(1);
    await expect(mine(page).locator(".chat-group-block")).toHaveCount(0);
    expect((await page.evaluate(() => calls)).map(([name]) => name)).toEqual(["unsendChatMessage"]);
});

test("without the switch each video is its own message, and photos next to each other are a block", async ({ page }) => {
    await sending(page, { query: separate, lengths: [6, 20] });
    const before = await mine(page).count();
    await pick(page, ["photo1.jpg", WEBM, "photo2.jpg", "photo3.jpg", WEBM]);
    await expect(send(page)).toBeEnabled();
    await expect(strip(page)).toHaveCount(5);
    await page.locator(".chat-composer textarea").fill("all of it");
    await page.evaluate(() => { window.hold = new Promise((resolve) => { window.release = resolve; }); });
    await send(page).click();
    // Drawn as what they will be, while they wait.
    await expect(mine(page)).toHaveCount(before + 5);
    await expect(mine(page).nth(before + 1).locator(".chat-message-media.video")).toHaveCount(1);
    await expect(mine(page).nth(before + 2).locator(".chat-group-block.tiles-2")).toHaveCount(1);
    await drawn(mine(page).nth(before + 2));
    await picture(page, "separate-sending");
    await page.evaluate(() => window.release());
    await expect.poll(() => kinds(page)).toEqual(["one", "one", "photos", "one", "one", "text"]);
    await expect(mine(page)).toHaveCount(before + 6);
    await expect(page.locator(".chat-message.mine.sending")).toHaveCount(0);
    await expect(mine(page).last()).toContainText("all of it");
    const order = await mine(page).evaluateAll((rows) => rows.map((row) => row.querySelector(".chat-group-block") ? "photos" : row.querySelector(".chat-message-media.video") ? "video" : row.querySelector(".chat-message-media.photo") ? "photo" : "text"));
    expect(order.slice(before)).toEqual(["photo", "video", "photos", "video", "video", "text"]);
    expect(await page.evaluate(() => demo.chatMessages["chat-noah"].filter((row) => row.photo_group_id).map((row) => row.kind))).toEqual(["photo", "photo"]);
});

test("a server that takes no such block gets them separately, with the same ids", async ({ page }) => {
    await sending(page, { lengths: [6] });
    await page.evaluate(() => { window.refuse = (kind) => (kind === "block" ? { status: 404, detail: "Not found" } : null); });
    await pick(page, ["photo1.jpg", "photo2.jpg", WEBM]);
    await expect(send(page)).toBeEnabled();
    await send(page).click();
    await expect.poll(() => kinds(page)).toEqual(["block", "photos", "one"]);
    const [[, block], [, photos], [, video]] = await sent(page);
    expect([...photos.photos, { media_asset_id: video.media_asset_id, client_request_id: video.client_request_id }]).toEqual(block.items.flatMap((item) => item.parts));
    await expect(page.locator(".chat-message.mine.sending, .chat-message.mine.failed")).toHaveCount(0);
    await expect(mine(page).last().locator(".chat-message-media.video")).toHaveCount(1);
});

test("what couldn't be added is said in the strip, and one too long takes no one's place", async ({ page }) => {
    await sending(page, { lengths: [75] });
    await pick(page, [WEBM, "photo1.jpg", "photo2.jpg", "photo3.jpg", "photo4.jpg", "photo5.jpg", "photo6.jpg", "photo1.jpg", "photo2.jpg", "photo3.jpg"]);
    await expect(line(page)).toHaveText("2 couldn't be added. Videos can be up to 60 seconds.", { timeout: 20_000 });
    await expect(strip(page)).toHaveCount(8);
    await expect(page.getByRole("button", { name: /^Remove video/ })).toHaveCount(0);
    await picture(page, "notice");
    await expect(line(page)).toHaveText("Add a message or send it now", { timeout: 12_000 });
    // Nothing left to send: only the reason stays, and the microphone is back.
    await page.locator(".chat-room-screen [data-chat-list]").click();
    await page.locator('[data-open-chat="chat-noah"]').first().click();
    await expect(strip(page)).toHaveCount(0);
    await page.evaluate(() => { window.lengths = [75, 90]; });
    await pick(page, [WEBM, WEBM]);
    await expect(line(page)).toHaveText("2 couldn't be added. Videos can be up to 60 seconds.");
    await expect(strip(page)).toHaveCount(0);
    await expect(send(page)).toBeHidden();
    await picture(page, "notice-alone");
});

test("one video left goes as an ordinary message, and a video picked alone opens in the editor", async ({ page }) => {
    await sending(page, { lengths: [6] });
    await pick(page, [WEBM, "photo1.jpg"]);
    await expect(send(page)).toBeEnabled();
    await page.getByRole("button", { name: "Remove photo, Photo 2 of 2" }).click();
    await expect(strip(page)).toHaveCount(1);
    // One more video has its own editor, as on the iPhone.
    await pick(page, [WEBM]);
    await expect(page.locator(".chat-media-publish")).toBeEnabled();
    await expect(strip(page)).toHaveCount(1);
    await page.keyboard.press("Escape");
    if (await page.locator("[data-chat-media-dialog]").evaluate((dialog) => dialog.open)) await page.keyboard.press("Escape");
    await expect(page.locator("[data-chat-media-dialog]")).toHaveJSProperty("open", false);
    await page.locator(".chat-composer textarea").fill("look");
    await send(page).click();
    await expect.poll(() => kinds(page)).toEqual(["one", "text"]);
    await expect(mine(page).nth(-2).locator(".chat-message-media.video")).toHaveCount(1);
    await expect(page.locator(".chat-message.mine.sending")).toHaveCount(0);
});

test("one that fails holds the block, which waits through leaving the room and a reload, and one retry sends it", async ({ page }) => {
    await sending(page, { lengths: [6] });
    const refuse = () => page.evaluate(() => { window.refuse = (kind, body) => (kind === "upload" && body.type.startsWith("video/") ? { status: 400 } : null); });
    await refuse();
    await pick(page, ["photo1.jpg", WEBM, "photo2.jpg"]);
    await expect(send(page)).toBeEnabled();
    await send(page).click();
    await expect(retry(page)).toHaveCount(1);
    await expect(mine(page).locator(".chat-group-block.tiles-3")).toHaveCount(1);
    await picture(page, "failed");
    expect(await sent(page)).toEqual([]);
    // It can still be watched, from this device's own copy.
    await mine(page).getByRole("button", { name: "Video 2 of 3" }).click();
    await expect(viewer(page).locator("video")).toHaveAttribute("src", /^blob:/);
    await expect.poll(() => viewer(page).locator("video").evaluate((video) => video.videoWidth)).toBeGreaterThan(0);
    await page.keyboard.press("Escape");
    await expect(viewer(page)).toHaveJSProperty("open", false);
    await page.locator(".chat-room-screen [data-chat-list]").click();
    await page.locator('[data-open-chat="chat-noah"]').first().click();
    await expect(retry(page)).toHaveCount(1);
    // The app starts again.
    await sending(page);
    await expect(retry(page)).toHaveCount(1);
    const row = mine(page).filter({ has: page.locator(".chat-group-block") });
    await expect(row.getByRole("button", { name: "Video 2 of 3" }).locator(".chat-group-length")).toHaveText("0:06");
    await drawn(row);
    await retry(page).click();
    await expect.poll(() => kinds(page)).toEqual(["block"]);
    await expect(retry(page)).toHaveCount(0);
    await expect(row.locator(".chat-group-tile")).toHaveCount(3);
    expect(await page.evaluate(async (source) => (await (await import(source)).listChatMediaOutbox("demo-user")).length, modulePath("chat/outbox.js"))).toBe(0);
});

test("sent separately, a failed video waits with what follows it; deleting it lets the rest go", async ({ page }) => {
    await sending(page, { query: separate, lengths: [6] });
    await page.evaluate(() => { window.refuse = (kind, body) => (kind === "upload" && body.type.startsWith("video/") ? { status: 400 } : null); });
    await pick(page, ["photo1.jpg", WEBM, "photo2.jpg", "photo3.jpg"]);
    await expect(send(page)).toBeEnabled();
    await send(page).click();
    // The photo before it went; the video and the two photos after it wait.
    await expect(retry(page)).toHaveCount(2);
    expect(await kinds(page)).toEqual(["one"]);
    await picture(page, "separate-failed");
    await page.locator(".chat-message.mine.failed").filter({ has: page.locator(".chat-message-media.video") }).getByRole("button", { name: "Remove unsent media" }).click();
    await expect(retry(page)).toHaveCount(1);
    await sending(page, { query: separate });
    await expect(retry(page)).toHaveCount(1);
    await expect(page.locator(".chat-message.mine.failed .chat-group-block.tiles-2")).toHaveCount(1);
    await retry(page).click();
    await expect.poll(() => kinds(page)).toEqual(["photos"]);
    await expect(retry(page)).toHaveCount(0);
});

test("a block of photos saved by the version before this one still goes out", async ({ page }) => {
    await sending(page);
    await page.evaluate(async ({ source, urls }) => {
        const files = await Promise.all(urls.map(async (url) => (await fetch(url)).blob()));
        // The record exactly as it was written then: no kind, no run_id, no together.
        await (await import(source)).putChatMediaOutbox({
            id: "demo-user:chat-photos:old-block", user_id: "demo-user", kind: "chat_photo_group", chat_id: "chat-noah", photo_group_id: "old-block",
            reply_to_message_id: null, sent_at: Date.now() - 60_000, caption: { body: "from before", client_request_id: "old-words" }, attempts: 4,
            file: new Blob(files, { type: "application/octet-stream" }),
            photos: files.map((file, index) => ({ preview_hash: null, upload_request_id: `old-up-${index}`, send_request_id: `old-${index}`, size: file.size, thumbnail_size: 0 })),
        });
    }, { source: modulePath("chat/outbox.js"), urls: [1, 2, 3].map((n) => `/tests/fixtures/for-you/photo${n}.jpg`) });
    await sending(page);
    const row = page.locator('[data-list-key="photos:old-block"]');
    await expect(row.locator(".chat-group-block.tiles-3")).toHaveCount(1);
    await expect(row.locator(".chat-group-play")).toHaveCount(0);
    await drawn(row);
    await retry(page).click();
    await expect.poll(() => kinds(page)).toEqual(["photos", "text"]);
    const [[, body], [, words]] = await sent(page);
    expect(body.photos.map((photo) => photo.client_request_id)).toEqual(["old-0", "old-1", "old-2"]);
    expect(words).toMatchObject({ body: "from before", client_request_id: "old-words" });
    await expect(retry(page)).toHaveCount(0);
    await expect(row.locator(".chat-group-tile")).toHaveCount(3);
});

test("short MP4s go up as they are, with a cover and a length no app takes for part of a longer one", async ({ page }) => {
    await sending(page, { query: "&photogroups=1&mediagroups=1", lengths: [15, 4] });
    test.skip(!await page.evaluate(() => document.createElement("video").canPlayType('video/mp4; codecs="avc1.42E01E"')), "this browser plays no MP4");
    await pick(page, ["clip1-480.mp4", "photo1.jpg", "clip2-480.mp4"]);
    await expect(send(page)).toBeEnabled();
    await expect(page.locator(".chat-strip-length")).toHaveText(["0:15", "0:04"]);
    await send(page).click();
    await expect.poll(() => kinds(page)).toEqual(["block"]);
    const uploads = await page.evaluate(() => demo.chatMediaUploads.map((upload) => [upload.contentType, upload.durationMs ?? null, upload.thumbnailSizeBytes > 0]));
    expect(uploads.sort()).toEqual([["image/jpeg", null, true], ["video/mp4", 14_899, true], ["video/mp4", 4_000, true]].sort());
    expect((await sent(page))[0][1].items.map((item) => item.parts.length)).toEqual([1, 1, 1]);
});
