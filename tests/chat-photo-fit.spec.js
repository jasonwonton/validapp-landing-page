// Every photo opened in a chat is whole and centred, whatever its shape. A photo can
// outgrow a grid row that has no height of its own: in Safari a phone screenshot
// started 68 px too low and, in a short wide window, off the screen; in Chrome it ran
// off the bottom. The two get it wrong in different ways, so run this in both.
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const viewer = page => page.locator("[data-chat-media-viewer]");
const media = page => viewer(page).locator(".chat-viewer-media > :is(img:not(.chat-viewer-placeholder), video):not([hidden])");
const box = locator => locator.evaluate(node => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
const settle = page => expect.poll(() => page.evaluate(() => document.querySelector(".chat-viewer-media").style.willChange)).toBe("");
const position = page => viewer(page).getByRole("status");

const SCREENS = { iPhone: { width: 390, height: 844 }, "a small iPhone": { width: 375, height: 667 }, "a short, wide window": { width: 1280, height: 600 } };
const SHAPES = { "tall screenshot": [1170, 2532], Memento: [1080, 1440], "wide photo": [1600, 900] };

/** The chat's photos, oldest first: a tall screenshot, a wide photo, another screenshot; a Memento and a video beside them. */
async function room(page) {
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    await page.evaluate(async ({ path, shapes }) => {
        const { DemoAPI } = await import(path);
        const { getChatMessages } = DemoAPI.prototype;
        // Drawn here, so the shape is known and nobody's in it.
        const draw = async ([width, height], hue) => {
            const canvas = Object.assign(document.createElement("canvas"), { width, height }), paint = canvas.getContext("2d");
            for (let row = 0; row < 12; row++) {
                paint.fillStyle = `hsl(${hue + row * 8} 70% ${72 - row * 4}%)`;
                paint.fillRect(0, row * height / 12, width, height / 12 + 1);
            }
            paint.fillStyle = "#fff"; paint.font = `700 ${width / 9}px sans-serif`; paint.textAlign = "center";
            paint.fillText("top", width / 2, height * .07 + width / 20);
            paint.fillText("bottom", width / 2, height * .97);
            return URL.createObjectURL(await new Promise(done => canvas.toBlob(done)));
        };
        const [first, wide, last, memento] = await Promise.all([draw(shapes["tall screenshot"], 200), draw(shapes["wide photo"], 90), draw(shapes["tall screenshot"], 20), draw(shapes.Memento, 280)]);
        DemoAPI.prototype.getChatMessages = function (...args) {
            const rows = this.chatMessages["chat-noah"], photo = { kind: "photo", body: null, media_text_overlay: null };
            Object.assign(rows[0], photo, { photo_image_url: first });
            Object.assign(rows[1], { memento_image_url: memento, memento_thumbnail_url: null, memento_swapped_image_url: null });
            Object.assign(rows[2], photo, { photo_image_url: wide });
            if (!rows.some(row => row.id === "fit-last")) {
                rows.push({ ...rows[2], id: "fit-last", room_sequence: 90, photo_image_url: last });
                rows.push({ ...rows[2], id: "fit-video", room_sequence: 91, kind: "video", media_text_overlay: null, photo_image_url: null, video_thumbnail_url: "../assets/AppIconV2.png", video_url: "/tests/fixtures/for-you/clip1-480.mp4", video_state: "ready", video_duration_ms: 4000 });
            }
            return getChatMessages.apply(this, args);
        };
    }, { path: modulePath("demo-api.js"), shapes: SHAPES });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator('[data-open-chat-media-message="fit-last"]')).toBeAttached();
}

async function open(page, id) {
    await page.locator(id === "msg-n2" ? '[data-message-id="msg-n2"] [data-view-memento]' : `[data-open-chat-media-message="${id}"]`).click();
    await expect(viewer(page)).toBeVisible();
    await expect(viewer(page).locator(".chat-viewer-media")).toHaveAttribute("data-valid-runtime-style", "");
    await expect.poll(async () => (await box(media(page))).width).toBeGreaterThan(100);
}

/** Whole, as big as the space allows, in its middle and in its own shape. */
async function expectFitted(page, locator, shape) {
    const space = await box(viewer(page).locator(".chat-viewer-stage"));
    const scale = shape ? Math.min(space.width / shape[0], space.height / shape[1], 1) : 0;
    const width = shape ? shape[0] * scale : space.width, height = shape ? shape[1] * scale : space.height;
    const fitted = { x: space.x + (space.width - width) / 2, y: space.y + (space.height - height) / 2, width, height };
    await expect.poll(async () => {
        const now = await box(locator);
        return Object.keys(fitted).filter(side => Math.abs(now[side] - fitted[side]) > 1).map(side => `${side} ${Math.round(now[side])}, not ${Math.round(fitted[side])}`);
    }).toEqual([]);
    return fitted;
}

async function fingers(page, type, places) {
    await page.evaluate(({ type, places }) => {
        const stage = document.querySelector(".chat-viewer-stage");
        places.forEach(([clientX, clientY], index) => stage.dispatchEvent(new PointerEvent(type, {
            bubbles: true, cancelable: true, pointerType: "touch", pointerId: index + 11, isPrimary: !index, button: type === "pointermove" ? -1 : 0, clientX, clientY,
        })));
        return new Promise(requestAnimationFrame);
    }, { type, places });
}

for (const [screen, size] of Object.entries(SCREENS)) test.describe(`on ${screen}`, () => {
    test.use({ viewport: size });

    for (const [name, id, shape] of [["tall screenshot", "msg-n1"], ["Memento", "msg-n2"], ["wide photo", "msg-n3"], ["video", "fit-video", null]]) {
        test(`a ${name} is whole and in the middle`, async ({ page }, info) => {
            await room(page);
            await open(page, id);
            // A video fills the space and fits its own picture inside.
            await expectFitted(page, media(page), shape === null ? null : SHAPES[name]);
            await page.screenshot({ path: info.outputPath("fit.png"), scale: "css" });
        });
    }

    test("the photos before and after are whole too, during a swipe and after it", async ({ page }) => {
        await room(page);
        await open(page, "msg-n3");
        await expect(position(page)).toHaveText("Photo 2 of 3");
        const y = size.height / 2, middle = size.width / 2, space = await box(viewer(page).locator(".chat-viewer-stage"));
        for (const [side, step, text] of [["previous", 1, "Photo 1 of 3"], ["next", -1, "Photo 3 of 3"]]) {
            const from = middle - step * size.width * .35, neighbour = viewer(page).locator(`.chat-photo-neighbour.${side} > img`);
            await page.mouse.move(from, y);
            await page.mouse.down();
            await page.mouse.move(from + step * size.width * .3, y, { steps: 6 });
            await expect(neighbour).toBeVisible();
            const beside = await box(neighbour);
            expect(Math.abs(beside.y - space.y)).toBeLessThan(1);
            expect(Math.abs(beside.height - space.height)).toBeLessThan(1);
            await page.mouse.move(from + step * size.width * .65, y, { steps: 6 });
            await page.mouse.up();
            await expect(position(page)).toHaveText(text);
            await expectFitted(page, media(page), SHAPES["tall screenshot"]);
            await page.keyboard.press(step > 0 ? "ArrowRight" : "ArrowLeft");
            await expect(position(page)).toHaveText("Photo 2 of 3");
            await expectFitted(page, media(page), SHAPES["wide photo"]);
        }
    });

    test("a tall photo pinches, double-taps, drags to its own ends and closes", async ({ page }) => {
        // No glides: where things end up is checked here, and Safari on a test
        // computer without a graphics chip takes seconds to draw one.
        await page.emulateMedia({ reducedMotion: "reduce" });
        await room(page);
        await open(page, "msg-n1");
        const before = await expectFitted(page, media(page), SHAPES["tall screenshot"]);
        const center = [before.x + before.width * .5, before.y + before.height * .3];
        const spot = now => [(center[0] - now.x) / now.width, (center[1] - now.y) / now.height];
        const held = (now, places = 2) => spot(now).forEach((value, axis) => expect(value).toBeCloseTo(spot(before)[axis], places));

        const at = spread => [[center[0] - spread, center[1]], [center[0] + spread, center[1]]];
        await fingers(page, "pointerdown", at(30));
        for (let step = 1; step <= 6; step++) await fingers(page, "pointermove", at(30 + step * 10));
        held(await box(media(page)));
        await fingers(page, "pointerup", at(90));
        await settle(page);
        expect((await box(media(page))).height / before.height).toBeCloseTo(3, 1);

        // As far as it goes up and down: its own top and bottom meet the screen's.
        for (const [step, gap] of [[60, now => now.y], [-60, now => now.y + now.height - size.height]]) {
            for (let turn = 0; turn < 6; turn++) {
                await fingers(page, "pointerdown", [center]);
                for (let move = 1; move <= 5; move++) await fingers(page, "pointermove", [[center[0], center[1] + step * move]]);
                await fingers(page, "pointerup", [[center[0], center[1] + step * 5]]);
                await settle(page);
            }
            expect(Math.abs(gap(await box(media(page))))).toBeLessThan(1);
        }
        const doubleTap = async () => {
            for (let count = 0; count < 2; count++) for (const type of ["pointerdown", "pointerup"]) await fingers(page, type, [center]);
            await settle(page);
        };
        await doubleTap();
        await expectFitted(page, media(page), SHAPES["tall screenshot"]);
        await page.waitForTimeout(400); // or the next tap would count as a third one
        await doubleTap();
        const zoomed = await box(media(page));
        expect(zoomed.height / before.height).toBeCloseTo(2.5, 1);
        expect(spot(zoomed)[1]).toBeCloseTo(spot(before)[1], 1);
        // Zoomed, a phone hides the Close button.
        await page.keyboard.press("Escape");
        await expect(viewer(page)).toBeHidden();

        // Opened again it starts fitted, not where the last one was left.
        await open(page, "msg-n1");
        await expectFitted(page, media(page), SHAPES["tall screenshot"]);
        await page.mouse.move(center[0], center[1]);
        await page.mouse.down();
        await page.mouse.move(center[0], center[1] + 240, { steps: 8 });
        await page.mouse.up();
        await expect(viewer(page)).toBeHidden();
    });
});
