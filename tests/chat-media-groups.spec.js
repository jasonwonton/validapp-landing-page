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
async function room(page, { theme = "light", query = "" } = {}) {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(`/app/?demo=1&signin=1&tab=chats&chat=chat-noah&mediagroups=1${query}`);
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
