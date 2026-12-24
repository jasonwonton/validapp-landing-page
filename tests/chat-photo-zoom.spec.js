// Zooming a chat photo (after iOS ZoomableChatMedia): only the photo moves.
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// The fingers' places below are a phone's: on a wide screen a photo narrower than
// it moves to the middle as it grows, and the spot under them with it.
test.use({ viewport: { width: 412, height: 839 } });

const viewer = page => page.locator("[data-chat-media-viewer]");
const photo = page => viewer(page).locator(".chat-viewer-media > img:not(.chat-viewer-placeholder)");
const box = locator => locator.evaluate(node => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
const settle = page => expect.poll(() => page.evaluate(() => document.querySelector(".chat-viewer-media").style.willChange)).toBe("");

async function open(page) {
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const { getChatMessages } = DemoAPI.prototype;
        // A tall phone photo, drawn here so its shape is known.
        const canvas = Object.assign(document.createElement("canvas"), { width: 900, height: 1200 });
        const paint = canvas.getContext("2d");
        for (let row = 0; row < 12; row++) for (let column = 0; column < 9; column++) {
            paint.fillStyle = `hsl(${row * 28} 70% ${35 + column * 5}%)`;
            paint.fillRect(column * 100, row * 100, 100, 100);
        }
        paint.fillStyle = "#fff"; paint.font = "700 54px sans-serif";
        paint.fillText("small words 123", 90, 190); paint.fillText("more of them", 480, 990);
        const url = URL.createObjectURL(await new Promise(done => canvas.toBlob(done, "image/png")));
        DemoAPI.prototype.getChatMessages = function (...args) {
            const rows = this.chatMessages["chat-noah"];
            for (const index of [0, 2]) Object.assign(rows[index], {
                kind: "photo", body: null, photo_image_url: url,
                media_text_overlay: { text: index ? "On my way" : "Ready?", x: 0.5, y: 0.75 },
            });
            return getChatMessages.apply(this, args);
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.locator('[data-open-chat-media-message="msg-n3"]').click();
    await expect(viewer(page).locator("[data-viewer-save]")).toBeVisible();
    await expect(viewer(page).locator(".chat-viewer-media")).toHaveAttribute("data-valid-runtime-style", "");
    await expect.poll(async () => (await box(photo(page))).width).toBeGreaterThan(200);
}

// Fingers as [x, y] pairs; `path` lists where each of them goes next.
async function fingers(page, type, places, ids = places.map((_, index) => index + 11)) {
    await page.evaluate(({ type, places, ids }) => {
        const stage = document.querySelector(".chat-viewer-stage");
        places.forEach(([clientX, clientY], index) => stage.dispatchEvent(new PointerEvent(type, {
            bubbles: true, cancelable: true, pointerType: "touch", pointerId: ids[index], isPrimary: !index, button: type === "pointermove" ? -1 : 0, clientX, clientY,
        })));
        return new Promise(requestAnimationFrame);
    }, { type, places, ids });
}

async function pinch(page, center, from, to, { hold = false, drift = 0 } = {}) {
    const at = (spread, shift = 0) => [[center[0] - spread + shift, center[1]], [center[0] + spread + shift, center[1]]];
    await fingers(page, "pointerdown", at(from));
    for (let step = 1; step <= 6; step++) await fingers(page, "pointermove", at(from + (to - from) * step / 6, drift * step / 6));
    if (!hold) await fingers(page, "pointerup", at(to, drift));
}

test("a pinch keeps the spot under the fingers and moves nothing else", async ({ page }, info) => {
    await open(page);
    const save = viewer(page).locator("[data-viewer-save]"), from = viewer(page).locator(":scope > p");
    const before = await box(photo(page)), saveBox = await box(save), nameBox = await box(from);
    await page.screenshot({ path: info.outputPath("zoom-1-fit.png"), scale: "css" });
    const center = [120, 300];
    const spot = b => [(center[0] - b.x) / b.width, (center[1] - b.y) / b.height];
    await pinch(page, center, 30, 80, { hold: true });
    const during = await box(photo(page));
    expect(during.width / before.width).toBeCloseTo(80 / 30, 2);
    spot(during).forEach((value, axis) => expect(value).toBeCloseTo(spot(before)[axis], 2));
    expect(await box(save)).toEqual(saveBox);
    expect(await box(from)).toEqual(nameBox);
    await expect(save).toHaveCSS("opacity", "0");
    await expect(from).toHaveCSS("opacity", "0");
    await expect(viewer(page).getByRole("button", { name: "Previous photo" })).toBeHidden();
    await fingers(page, "pointerup", [[40, 300], [200, 300]]);
    await settle(page);
    await page.screenshot({ path: info.outputPath("zoom-2-zoomed.png"), scale: "css" });

    // Pinched past either end it gives, then springs back.
    await pinch(page, center, 20, 110, { hold: true });
    expect((await box(photo(page))).width / before.width).toBeGreaterThan(5);
    await fingers(page, "pointerup", [[10, 300], [230, 300]]);
    await settle(page);
    expect((await box(photo(page))).width / before.width).toBeCloseTo(5, 2);
    await pinch(page, center, 150, 10);
    await settle(page);
    const after = await box(photo(page));
    for (const side of ["x", "y", "width", "height"]) expect(after[side]).toBeCloseTo(before[side], 0);
    await expect(viewer(page)).not.toHaveClass(/is-zoomed|is-pinching/);
    await expect(save).toHaveCSS("opacity", "1");
    expect(await box(save)).toEqual(saveBox);
});

test("a zoomed photo glides after a flick and stops at its own edges", async ({ page }, info) => {
    await open(page);
    const screen = await box(viewer(page));
    await pinch(page, [190, 380], 30, 90);
    await settle(page);
    const start = await box(photo(page));
    // Timed in the page: a finger that rests before it lifts doesn't flick.
    const lifted = await page.evaluate(async () => {
        const stage = document.querySelector(".chat-viewer-stage");
        const send = (type, at) => stage.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: "touch", pointerId: 11, clientX: at, clientY: at + 230 }));
        send("pointerdown", 150);
        for (let step = 1; step <= 5; step++) { await new Promise(requestAnimationFrame); send("pointermove", 150 + step * 14); }
        const y = stage.querySelector(".chat-viewer-media > img:not(.chat-viewer-placeholder)").getBoundingClientRect().y;
        send("pointerup", 220);
        return y;
    });
    expect(lifted).toBeGreaterThan(start.y);
    await settle(page);
    expect((await box(photo(page))).y).toBeGreaterThan(lifted + 20);

    // As far as it goes each way: the photo's corners meet the screen's.
    for (const [dx, dy, edges] of [[60, 60, b => [b.x, b.y]], [-60, -60, b => [b.x + b.width - screen.width, b.y + b.height - screen.height]]]) {
        for (let turn = 0; turn < 3; turn++) {
            await fingers(page, "pointerdown", [[190, 380]]);
            for (let step = 1; step <= 6; step++) await fingers(page, "pointermove", [[190 + dx * step, 380 + dy * step]]);
            await fingers(page, "pointerup", [[190 + dx * 6, 380 + dy * 6]]);
            await settle(page);
        }
        edges(await box(photo(page))).forEach(gap => expect(Math.abs(gap)).toBeLessThan(1));
    }
    await page.screenshot({ path: info.outputPath("zoom-3-corner.png"), scale: "css" });
});

test("a second finger takes over a drag: no page turn, no closing", async ({ page }) => {
    await open(page);
    const position = viewer(page).getByRole("status");
    await expect(position).toHaveText("Photo 2 of 2");
    for (const [dx, dy] of [[150, 0], [0, 170]]) {
        await fingers(page, "pointerdown", [[120, 300]], [21]);
        for (let step = 1; step <= 5; step++) await fingers(page, "pointermove", [[120 + dx * step / 5, 300 + dy * step / 5]], [21]);
        await fingers(page, "pointerdown", [[200, 520]], [22]);
        await expect(viewer(page)).toHaveClass(/is-pinching/);
        await expect(viewer(page)).not.toHaveClass(/is-dragging/);
        await fingers(page, "pointerup", [[200, 520]], [22]);
        // The finger left behind drags on, and still does neither.
        for (let step = 1; step <= 5; step++) await fingers(page, "pointermove", [[120 + dx + step * 20, 300 + dy + step * 20]], [21]);
        await fingers(page, "pointerup", [[220 + dx, 400 + dy]], [21]);
        await settle(page);
        await expect(viewer(page)).toBeVisible();
        await expect(position).toHaveText("Photo 2 of 2");
    }
});

test("a double tap zooms into the spot tapped, and back", async ({ page }) => {
    await open(page);
    const before = await box(photo(page));
    const target = [before.x + before.width * 0.4, before.y + before.height * 0.45];
    const tap = async () => {
        for (let count = 0; count < 2; count++) {
            await fingers(page, "pointerdown", [target]);
            await fingers(page, "pointerup", [target]);
        }
        await settle(page);
    };
    await tap();
    const zoomed = await box(photo(page));
    expect(zoomed.width / before.width).toBeCloseTo(2.5, 2);
    expect((target[0] - zoomed.x) / zoomed.width).toBeCloseTo(0.4, 2);
    expect((target[1] - zoomed.y) / zoomed.height).toBeCloseTo(0.45, 2);
    await tap();
    const back = await box(photo(page));
    for (const side of ["x", "y", "width", "height"]) expect(back[side]).toBeCloseTo(before[side], 0);
});
