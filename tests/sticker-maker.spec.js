import { expect, test } from "@playwright/test";

async function signInToDemo(page, suffix = "") {
    await page.goto(`/app/?demo=1&signin=1${suffix}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Chats", exact: true })).toBeVisible();
}

test("sticker preparation creates a bounded transparent PNG without persistent storage", async ({ page }) => {
    await page.goto("/app/");
    const result = await page.evaluate(async () => {
        const source = document.createElement("canvas");
        source.width = 1200;
        source.height = 900;
        const sourceContext = source.getContext("2d");
        sourceContext.fillStyle = "#1f61d1";
        sourceContext.fillRect(0, 0, source.width, source.height);
        sourceContext.fillStyle = "#ff7a45";
        sourceContext.fillRect(300, 180, 600, 540);
        const sourceBlob = await new Promise((resolve) => source.toBlob(resolve, "image/png"));
        const bitmap = await createImageBitmap(sourceBlob);
        try {
            const { centerStickerCut, prepareStickerPNG } = await import("/app/chat/sticker-maker.js");
            const before = { local: localStorage.length, session: sessionStorage.length };
            const sticker = await prepareStickerPNG(bitmap, centerStickerCut());
            const decoded = await createImageBitmap(sticker);
            const sample = document.createElement("canvas");
            sample.width = decoded.width;
            sample.height = decoded.height;
            const context = sample.getContext("2d");
            context.drawImage(decoded, 0, 0);
            const corner = context.getImageData(0, 0, 1, 1).data;
            const center = context.getImageData(Math.floor(decoded.width / 2), Math.floor(decoded.height / 2), 1, 1).data;
            decoded.close();
            return {
                name: sticker.name,
                type: sticker.type,
                size: sticker.size,
                width: sample.width,
                height: sample.height,
                cornerAlpha: corner[3],
                centerAlpha: center[3],
                storageUnchanged: before.local === localStorage.length && before.session === sessionStorage.length,
            };
        } finally {
            bitmap.close();
        }
    });

    expect(result.name).toBe("sticker.png");
    expect(result.type).toBe("image/png");
    expect(result.size).toBeGreaterThan(100);
    expect(result.size).toBeLessThanOrEqual(2 * 1024 * 1024);
    expect(Math.max(result.width, result.height)).toBeLessThanOrEqual(960);
    expect(Math.min(result.width, result.height)).toBeGreaterThanOrEqual(16);
    expect(result.cornerAlpha).toBe(0);
    expect(result.centerAlpha).toBe(255);
    expect(result.storageUnchanged).toBe(true);
});

test("sticker maker offers an accessible center cut and sends the saved sticker once", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.getByRole("button", { name: "Send a sticker" }).click();

    const media = page.getByRole("dialog", { name: "Send a sticker" });
    const fileChooserPromise = page.waitForEvent("filechooser");
    await media.getByRole("button", { name: "Make a sticker" }).click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles("assets/AppIconV2.png");

    const maker = page.getByRole("dialog", { name: "Make a sticker" });
    await expect(maker).toBeVisible();
    await expect(maker.getByText("A center cut is ready.")).toBeVisible();
    await expect(maker.getByRole("button", { name: "Save and send" })).toBeEnabled();
    await expect(maker.getByRole("button", { name: "Reset to center cut" })).toBeEnabled();
    await maker.getByRole("button", { name: "Save and send" }).click();

    await expect(maker).toBeHidden();
    await expect(page.locator(".chat-message.mine").last().getByRole("img", { name: "Sticker" })).toBeVisible();
    await expect(page.locator(".chat-message.mine").filter({ has: page.getByRole("img", { name: "Sticker" }) })).toHaveCount(1);

    await page.getByRole("button", { name: "Send a sticker" }).click();
    await expect(media.getByRole("button", { name: "Send saved sticker" })).toHaveCount(2);
});

test("touch and mouse users can replace the center cut with a bounded lasso", async ({ page }) => {
    const maker = await makeSticker(page, "assets/AppIconV2.png");
    await expect(maker.locator(".sticker-subject")).toHaveCount(0, { timeout: 20_000 });
    const canvas = maker.getByRole("img", { name: "Photo with selected sticker cutout" });
    const box = await canvas.boundingBox();
    const positions = [
        [0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75], [0.25, 0.25],
    ];
    await page.mouse.move(box.x + box.width * positions[0][0], box.y + box.height * positions[0][1]);
    await page.mouse.down();
    for (const [x, y] of positions.slice(1)) {
        await page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 8 });
    }
    await page.mouse.up();

    await expect(maker.getByText("Loop ready.")).toBeVisible();
    await expect(maker.getByRole("button", { name: "Save and send" })).toBeEnabled();
    await maker.getByRole("button", { name: "Cancel" }).click();
    await expect(maker).toBeHidden();
});

test("an ambiguous sticker save never retries automatically", async ({ page }) => {
    await signInToDemo(page, "&stickerfail=1");
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.getByRole("button", { name: "Send a sticker" }).click();
    const media = page.getByRole("dialog", { name: "Send a sticker" });
    const fileChooserPromise = page.waitForEvent("filechooser");
    await media.getByRole("button", { name: "Make a sticker" }).click();
    await (await fileChooserPromise).setFiles("assets/AppIconV2.png");
    const maker = page.getByRole("dialog", { name: "Make a sticker" });
    await maker.getByRole("button", { name: "Save and send" }).click();

    await expect(maker).toBeHidden();
    await expect(media).toBeVisible();
    await expect(media.getByText("Check your stickers before trying again")).toBeVisible();
    await expect(media.getByRole("button", { name: "Send saved sticker" })).toHaveCount(1);
    await page.waitForTimeout(500);
    await expect(media.getByRole("button", { name: "Send saved sticker" })).toHaveCount(1);
});

test("saved sticker deletion is confirmed and leaves existing chat messages intact", async ({ page }) => {
    await signInToDemo(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.getByRole("button", { name: "Send a sticker" }).click();
    const media = page.getByRole("dialog", { name: "Send a sticker" });
    const fileChooserPromise = page.waitForEvent("filechooser");
    await media.getByRole("button", { name: "Make a sticker" }).click();
    await (await fileChooserPromise).setFiles("assets/AppIconV2.png");
    await page.getByRole("dialog", { name: "Make a sticker" }).getByRole("button", { name: "Save and send" }).click();
    await expect(page.getByRole("dialog", { name: "Make a sticker" })).toBeHidden();

    await page.getByRole("button", { name: "Send a sticker" }).click();
    await expect(media.getByRole("button", { name: "Remove saved sticker" })).toHaveCount(0);
    await media.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(media.getByRole("button", { name: "Remove saved sticker" })).toHaveCount(2);
    await media.getByRole("button", { name: "Remove saved sticker" }).first().click();
    await page.getByRole("dialog", { name: "Remove from My Stickers?" }).getByRole("button", { name: "Remove" }).click();
    await expect(media.getByRole("button", { name: "Remove saved sticker" })).toHaveCount(1);
    await media.getByRole("button", { name: "Close" }).click();
    await expect(page.locator(".chat-message.mine").last().getByRole("img", { name: "Sticker" })).toBeVisible();
});

// ---- The subject, found and cut out ("We found the subject") -------------------
// tests/fixtures/lenses holds invented portraits, not real people.
const NO_MODEL = "The other test engines have no WebGL in a worker: there the photo is drawn around.";
async function makeSticker(page, file, query = "") {
    await signInToDemo(page, query);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.getByRole("button", { name: "Send a sticker" }).click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("dialog", { name: "Send a sticker" }).getByRole("button", { name: "Make a sticker" }).click();
    // The search is on once the face model is asked for: before that nothing is over the photo either.
    const searching = page.waitForRequest(/\/face_detector\.tflite$/);
    await (await chooser).setFiles(typeof file === "function" ? await file(page) : file);
    await searching;
    return page.getByRole("dialog", { name: "Make a sticker" });
}

// solo.jpg drawn at each [x, y, width, height] of a new picture.
const picture = (width, height, places) => async (page) => ({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from(await page.evaluate(async ([width, height, places]) => {
    const image = new Image();
    image.src = "/tests/fixtures/lenses/solo.jpg";
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    for (const place of places) canvas.getContext("2d").drawImage(image, ...place);
    return canvas.toDataURL("image/png").split(",")[1];
}, [width, height, places]), "base64") });

test("the person in the photo is found and cut out, and Use this cut sends the sticker once", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", NO_MODEL);
    const maker = await makeSticker(page, "tests/fixtures/lenses/solo.jpg");
    await expect(maker.getByText("We found the subject")).toBeVisible({ timeout: 20_000 });
    await expect(maker.getByText("Use this cut, or draw your own loop.")).toBeVisible();
    await maker.getByRole("button", { name: "Use this cut" }).click();
    await expect(maker).toBeHidden();
    await expect(page.locator(".chat-message.mine").filter({ has: page.getByRole("img", { name: "Sticker" }) })).toHaveCount(1);
});

test("a photo of any width is searched: the model itself stops at one that isn't a multiple of four", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", NO_MODEL);
    const maker = await makeSticker(page, picture(547, 729, [[0, 0, 547, 729]]));
    await expect(maker.getByText("We found the subject")).toBeVisible({ timeout: 20_000 });
});

test("Draw my own loop leaves the photo to draw on, and Cancel always works", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", NO_MODEL);
    const maker = await makeSticker(page, "tests/fixtures/lenses/solo.jpg");
    await maker.getByRole("button", { name: "Draw my own loop" }).click();
    await expect(maker.locator(".sticker-subject")).toHaveCount(0);
    await expect(maker.getByRole("button", { name: "Save and send" })).toBeEnabled();
    await maker.getByRole("button", { name: "Cancel" }).click();
    await expect(maker).toBeHidden();
});

test("with two people in the photo it goes straight to drawing, and never asks for the body model", async ({ page }) => {
    const models = [];
    page.on("request", (request) => { if (/\.(?:task|tflite)$/.test(request.url())) models.push(request.url().split("/").pop()); });
    const maker = await makeSticker(page, "tests/fixtures/lenses/group.jpg");
    await expect(maker.locator(".sticker-subject")).toHaveCount(0, { timeout: 20_000 });
    await expect(maker.getByText("A center cut is ready.")).toBeVisible();
    await expect(maker.getByRole("button", { name: "Save and send" })).toBeEnabled();
    expect(models).toEqual(["face_detector.tflite"]);
});

test("somebody small behind the person counts too", async ({ page }) => {
    const maker = await makeSticker(page, picture(720, 960, [[0, 0, 720, 960], [530, 20, 180, 240]]));
    await expect(maker.locator(".sticker-subject")).toHaveCount(0, { timeout: 20_000 });
    await expect(maker.getByText("A center cut is ready.")).toBeVisible();
});

test("with nobody in the photo, or a doubtful cut, it goes straight to drawing", async ({ page }) => {
    const maker = await makeSticker(page, "assets/AppIconV2.png");
    await expect(maker.locator(".sticker-subject")).toHaveCount(0, { timeout: 20_000 });
    await expect(maker.getByText("A center cut is ready.")).toBeVisible();
    const verdicts = await page.evaluate(async () => {
        const { clearSubject } = await import("/app/chat/sticker-subject.js");
        const mask = (value) => ({ values: Float32Array.from({ length: 1000 }, (_, i) => value(i)) });
        return { clear: clearSubject(mask((i) => (i < 400 ? 1 : 0))), doubtful: clearSubject(mask((i) => (i < 400 ? 1 : i < 500 ? .5 : 0))), speck: clearSubject(mask((i) => (i < 5 ? 1 : 0))) };
    });
    expect(verdicts).toEqual({ clear: true, doubtful: false, speck: false });
});

test("a cut is trimmed to the subject, on a white edge, with nothing around it", async ({ page }) => {
    await page.goto("/app/");
    const cut = await page.evaluate(async () => {
        const { cutSubject } = await import("/app/chat/sticker-subject.js");
        const photo = document.createElement("canvas");
        photo.width = 400; photo.height = 300;
        Object.assign(photo.getContext("2d"), { fillStyle: "#1f61d1" }).fillRect(0, 0, 400, 300);
        // A round subject, 160 across.
        const values = Float32Array.from({ length: 400 * 300 }, (_, i) => (Math.hypot(i % 400 - 200, Math.floor(i / 400) - 150) < 80 ? 1 : 0));
        const sticker = cutSubject(photo, { width: 400, height: 300, values }), context = sticker.getContext("2d");
        const at = (x, y) => [...context.getImageData(x, y, 1, 1).data];
        return { width: sticker.width, height: sticker.height, corner: at(1, 1)[3], edge: at(Math.floor(sticker.width / 2), 3), middle: at(Math.floor(sticker.width / 2), Math.floor(sticker.height / 2)) };
    });
    expect(cut).toEqual({ width: 171, height: 171, corner: 0, edge: [255, 255, 255, 255], middle: [31, 97, 209, 255] });
});
