import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const photo = (n) => path.join(path.dirname(fileURLToPath(import.meta.url)), `fixtures/for-you/photo${n}.jpg`);
const block = (page, group) => page.locator(`[data-list-key="photos:${group}"]`);
const mine = (page) => page.locator(".chat-message.mine:has(.chat-group-block)").last();
const strip = (page) => page.locator(".chat-group-strip li");
const send = (page) => page.getByRole("button", { name: "Send message", exact: true });
const retry = (page) => page.getByRole("button", { name: "Not sent. Tap to retry" });

// `received` photos from Noah wait in the room; `answer` decides what the
// block route says to each request.
async function room(page, { flag = true, received = 0 } = {}) {
    await page.goto(`/app/?demo=1&signin=1&tab=chats&chat=chat-noah${flag ? "&photogroups=1" : ""}`);
    await page.evaluate(async ({ source, received }) => {
        const { DemoAPI } = await import(source);
        const p = DemoAPI.prototype;
        const { getChatMessages, sendChatPhotos, sendChatMessage, putDirectUpload } = p;
        Object.assign(window, { posts: [], singles: [], saves: [], answer: () => "ok", hold: null });
        p.getChatMessages = function (...args) {
            if (!window.demo) {
                window.demo = this;
                const rows = this.chatMessages["chat-noah"], first = rows[0];
                for (let index = 0; index < received; index++) rows.push({
                    ...first, id: `in-${index}`, room_sequence: rows.length + 1, kind: "photo", body: null, created_at: new Date(Date.now() - 60_000 + index).toISOString(),
                    photo_image_url: `/tests/fixtures/for-you/photo${index + 1}.jpg`, photo_group_id: "from-noah", photo_index: index, photo_count: received,
                });
            }
            return getChatMessages.apply(this, args);
        };
        p.putDirectUpload = async function (...args) { await window.hold; return putDirectUpload.apply(this, args); };
        p.sendChatPhotos = async function (...args) {
            window.posts.push(args[2]);
            const said = window.answer();
            if (said !== "ok") throw Object.assign(new Error("no"), { name: "APIError" }, said);
            return sendChatPhotos.apply(this, args);
        };
        p.sendChatMessage = async function (...args) { window.singles.push(args[2]); return sendChatMessage.apply(this, args); };
        for (const name of ["saveChatMessage", "unsendChatMessage", "setChatMessageReaction"]) {
            const original = p[name];
            p[name] = function (...args) { window.saves.push([name, args[2]]); return original.apply(this, args); };
        }
    }, { source: modulePath("demo-api.js"), received });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator('[data-message-id="msg-n4"]')).toBeVisible();
    await expect(page.locator(".chat-room-status")).toHaveText("");
}

async function pick(page, numbers) {
    await page.locator("[data-open-chat-media]").click();
    await expect(page.locator("[data-chat-media-dialog]")).toHaveJSProperty("open", true);
    await page.locator(".chat-media-file-input").setInputFiles(numbers.map(photo));
}

test("several photos are chosen, reviewed and sent as one block that stays in place", async ({ page }) => {
    await room(page);
    await pick(page, [1, 2, 3, 4, 5, 6]);
    await expect(page.locator("[data-chat-media-dialog]")).toHaveJSProperty("open", false);
    await expect(strip(page)).toHaveCount(6);
    await expect(page.getByRole("button", { name: /^Remove photo/ })).toHaveCount(6);
    await page.getByRole("button", { name: "Remove photo, Photo 2 of 6" }).click();
    await expect(strip(page)).toHaveCount(5);
    // More for the same send join them, up to eight; the rest are counted.
    await pick(page, [2, 1, 3, 4]);
    await expect(strip(page)).toHaveCount(8);
    await expect(page.getByText("1 couldn't be added.")).toBeVisible();
    await expect(send(page)).toBeEnabled();
    await page.locator(".chat-composer textarea").fill("from today");

    await page.evaluate(() => { window.hold = new Promise((resolve) => { window.release = resolve; }); });
    await send(page).click();
    // At once, before anything is uploaded: one row, its photos drawn.
    await expect(mine(page).locator(".chat-group-tile")).toHaveCount(4);
    await expect(mine(page).locator(".chat-group-more")).toHaveText("+4");
    await expect(strip(page)).toHaveCount(0);
    await expect(page.locator(".chat-composer textarea")).toHaveValue("");
    await expect.poll(() => mine(page).locator(".chat-media-image").evaluateAll((images) => images.length === 4 && images.every((image) => image.naturalWidth > 1))).toBe(true);
    await expect(page.locator(".chat-message.mine").last()).toContainText("from today");
    const before = await mine(page).evaluate((row) => {
        window.images = [...row.querySelectorAll(".chat-media-image")];
        const box = row.querySelector(".chat-group-block").getBoundingClientRect();
        return [box.width, box.height, row.dataset.listKey];
    });
    expect(await page.evaluate(() => [posts.length, singles.length])).toEqual([0, 0]);
    await page.evaluate(() => window.release());
    await expect.poll(() => page.evaluate(() => singles.length)).toBe(9);
    await expect(mine(page).locator("[data-group-progress]")).toHaveCount(0);
    const after = await mine(page).evaluate((row) => {
        const box = row.querySelector(".chat-group-block").getBoundingClientRect();
        return { place: [box.width, box.height, row.dataset.listKey], same: [...row.querySelectorAll(".chat-media-image")].every((image, index) => image === window.images[index]) };
    });
    expect(after).toEqual({ place: before, same: true });
    const { posts, words } = await page.evaluate(() => ({ posts: window.posts, words: singles.at(-1) }));
    expect(posts).toHaveLength(1);
    expect(posts[0].photos).toHaveLength(8);
    expect(new Set(posts[0].photos.flatMap((item) => [item.media_asset_id, item.client_request_id])).size).toBe(16);
    expect(words).toMatchObject({ body: "from today" });
    // One row for the block, one for the words, and nothing left to retry.
    await expect(page.locator(".chat-message.mine:has(.chat-group-block)")).toHaveCount(1);
    await expect(page.locator(".chat-timeline").getByText("from today")).toHaveCount(1);

    await mine(page).locator("[data-message-menu]").click({ force: true });
    await page.getByRole("button", { name: "Unsend for everyone" }).click();
    await page.getByRole("button", { name: "Unsend", exact: true }).click();
    await expect(page.locator(".chat-group-block")).toHaveCount(0);
    await expect(page.getByText("Message removed")).toHaveCount(1);
    expect(await page.evaluate(() => saves)).toHaveLength(1);
});

test("a block that could not be sent waits with one retry, then goes one by one where the server can't take it", async ({ page }) => {
    await room(page);
    await pick(page, [1, 2, 3]);
    await expect(strip(page)).toHaveCount(3);
    await expect(send(page)).toBeEnabled();
    await page.evaluate(() => { window.answer = () => ({ status: 409, detail: { code: "chat_not_active" } }); });
    await send(page).click();
    await expect(retry(page)).toHaveCount(1);
    await expect(page.locator(".chat-group-block.tiles-3")).toHaveCount(1);
    // Still there after leaving the room and after the app starts again.
    await page.locator(".chat-room-screen [data-chat-list]").click();
    await page.locator('[data-open-chat="chat-noah"]').first().click();
    await expect(retry(page)).toHaveCount(1);
    const [first] = await page.evaluate(() => posts);
    // Even when choosing several has been turned off since.
    await room(page, { flag: false });
    await expect(retry(page)).toHaveCount(1);
    await room(page);
    await expect(retry(page)).toHaveCount(1);
    await expect.poll(() => page.locator(".chat-group-block .chat-media-image").evaluateAll((images) => images.length === 3 && images.every((image) => image.naturalWidth > 1))).toBe(true);
    await page.evaluate(() => { window.answer = () => ({ status: 404, detail: "Not found" }); });
    await retry(page).click();
    await expect.poll(() => page.evaluate(() => singles.length)).toBe(3);
    await expect(retry(page)).toHaveCount(0);
    await expect(page.locator(".chat-group-block")).toHaveCount(0);
    await expect(page.locator(".chat-message.mine .chat-message-media.photo")).toHaveCount(3);
    const { posts, singles } = await page.evaluate(() => ({ posts: window.posts, singles: window.singles }));
    expect(posts).toEqual([first]);
    expect(singles.map((item) => item.client_request_id)).toEqual(first.photos.map((item) => item.client_request_id));
});

test("with the switch off one photo is chosen as before, and a block that arrives is one message", async ({ page }) => {
    await room(page, { flag: false, received: 5 });
    const row = block(page, "from-noah");
    await expect(row.locator(".chat-group-tile")).toHaveCount(4);
    await expect(row.locator(".chat-group-more")).toHaveText("+1");
    const size = await row.locator(".chat-group-block").evaluate((element) => [element.offsetWidth, element.offsetHeight]);
    expect(size).toEqual([218, 218]);
    // Tapping one opens the viewer there, and it pages on through the block.
    await row.getByRole("button", { name: "Photo 2 of 5" }).click();
    const viewer = page.locator("[data-chat-media-viewer]");
    await expect(viewer.getByRole("status")).toHaveText("Photo 2 of 5");
    await page.keyboard.press("ArrowRight");
    await expect(viewer.getByRole("status")).toHaveText("Photo 3 of 5");
    await viewer.locator("[data-close-media]").click();
    // One request on its first photo saves all of it.
    await row.locator("[data-message-menu]").click({ force: true });
    await row.locator("[data-save-message]").click();
    await expect(row.locator(".chat-saved-label")).toHaveCount(1);
    await row.locator("[data-message-menu]").click({ force: true });
    await row.getByRole("button", { name: "React love" }).click();
    await expect(row.locator(".chat-reaction-count")).toHaveText("1");
    expect(await page.evaluate(() => saves)).toEqual([["saveChatMessage", "in-0"], ["setChatMessageReaction", "in-0"]]);

    await page.locator("[data-open-chat-media]").click();
    await expect(page.locator(".chat-media-file-input")).toHaveJSProperty("multiple", false);
    await page.locator(".chat-media-file-input").setInputFiles(photo(1));
    await expect(page.locator(".chat-media-publish")).toBeEnabled();
    await expect(page.locator(".chat-group-strip")).toHaveCount(0);
});
