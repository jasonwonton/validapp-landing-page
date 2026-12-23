import { expect, test } from "@playwright/test";

// A Memento says which camera is big (front_is_primary), so a share card of it
// leads with the back camera and checks the right photo for faces.

async function openMemento(page, { reports = true } = {}) {
    await page.addInitScript(({ reports }) => {
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
            async getUserMedia(constraints) {
                const facing = constraints?.video?.facingMode?.ideal || "environment";
                const canvas = document.createElement("canvas");
                canvas.width = 640; canvas.height = 480;
                const context = canvas.getContext("2d");
                const paint = () => { context.fillStyle = facing === "user" ? "#ff6666" : "#6666ff"; context.fillRect(0, 0, 640, 480); };
                paint();
                const timer = setInterval(paint, 40);
                const stream = canvas.captureStream(25), track = stream.getVideoTracks()[0], stop = track.stop.bind(track);
                track.getSettings = () => ({ ...(reports ? { facingMode: facing } : {}), width: 640, height: 480 });
                track.getCapabilities = () => ({});
                track.stop = () => { clearInterval(timer); stop(); };
                return stream;
            },
            async enumerateDevices() { return []; },
            addEventListener() {}, removeEventListener() {},
        } });
    }, { reports });
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Weekend Crew/ }).click();
    await page.getByRole("button", { name: "Take a Memento" }).click();
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const create = DemoAPI.prototype.createDailyHighlightUpload;
        DemoAPI.prototype.createDailyHighlightUpload = function (...args) { window.sentFront = args[5]; return create.apply(this, args); };
    });
}

for (const [name, { selfieFirst = false, swap = false, reports = true, front }] of Object.entries({
    "back first": { front: false },
    "back first, then swapped": { swap: true, front: true },
    "selfie first": { selfieFirst: true, front: true },
    "selfie first, then swapped": { selfieFirst: true, swap: true, front: false },
    "a camera that doesn't say which it is": { reports: false, front: null },
})) test(`Memento says which photo is big: ${name}`, async ({ page }) => {
    await openMemento(page, { reports });
    const dialog = page.locator("[data-memento-dialog]");
    const back = dialog.getByRole("button", { name: "Take the back photo", exact: true });
    const selfie = dialog.getByRole("button", { name: "Take the front photo", exact: true });
    if (selfieFirst) {
        await expect(back).toBeEnabled();
        await dialog.locator("[data-camera-flip]").click();
    }
    for (const shutter of selfieFirst ? [selfie, back] : [back, selfie]) await shutter.click();
    await expect(page.locator(".memento-publish")).toBeEnabled();
    if (swap) await page.locator("[data-swap-memento-capture]").click();
    await page.locator(".memento-publish").click();
    await expect.poll(() => page.evaluate(() => window.sentFront)).toBe(front);
});
