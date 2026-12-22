// The camera's zoom control (iOS CameraZoomControl): stops per camera, the
// selfie's wide toggle, or one 1×/2× chip, as far as the browser reaches.
// A synthetic camera stands in for the phone's; real lenses are checked on phones.
import { expect, test } from "@playwright/test";

async function camera(page, { devices = [], back = {}, front = {} } = {}) {
    await page.addInitScript(({ devices, back, front }) => {
        window.cameraLog = { requests: [], constraints: [] };
        const make = (facing, deviceId) => {
            const canvas = document.createElement("canvas");
            canvas.width = 640; canvas.height = 480;
            const context = canvas.getContext("2d");
            const paint = () => { context.fillStyle = deviceId ? "#33aa33" : facing === "user" ? "#ff6666" : "#6666ff"; context.fillRect(0, 0, 640, 480); };
            paint();
            const timer = setInterval(paint, 40);
            const stream = canvas.captureStream(25);
            const track = stream.getVideoTracks()[0];
            const capabilities = deviceId ? (back.ultraWideCapabilities || {}) : facing === "user" ? front : back.capabilities || {};
            let zoom = capabilities.zoom?.min || 1;
            track.getSettings = () => ({ facingMode: facing, width: 640, height: 480, zoom, deviceId: deviceId || `${facing}-default` });
            track.getCapabilities = () => capabilities;
            track.applyConstraints = async (constraints) => {
                cameraLog.constraints.push(JSON.parse(JSON.stringify(constraints)));
                if (constraints?.advanced?.[0]?.zoom) zoom = constraints.advanced[0].zoom;
            };
            const stop = track.stop.bind(track);
            track.stop = () => { clearInterval(timer); stop(); };
            return stream;
        };
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
            async getUserMedia(constraints) {
                cameraLog.requests.push(JSON.parse(JSON.stringify(constraints)));
                if (!constraints.video) return new MediaStream();
                const deviceId = constraints.video.deviceId?.exact || null;
                const named = devices.find((device) => device.deviceId === deviceId);
                const facing = named ? (/front/i.test(named.label) ? "user" : "environment") : constraints.video.facingMode?.ideal || "user";
                return make(facing, deviceId);
            },
            async enumerateDevices() { return devices; },
            addEventListener() {}, removeEventListener() {},
        } });
    }, { devices, back, front });
}

async function openChatCamera(page) {
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).click();
    await page.getByRole("button", { name: "Open camera" }).click();
    const dialog = page.locator("[data-chat-media-dialog]");
    await expect(dialog.getByRole("button", { name: "Take photo", exact: true })).toBeEnabled();
    return dialog;
}

async function toRear(dialog) {
    await dialog.getByRole("button", { name: "Switch front and rear camera" }).click();
    await expect(dialog.getByRole("button", { name: "Take photo", exact: true })).toBeEnabled();
}

const SAFARI_DEVICES = [
    { kind: "videoinput", deviceId: "back", label: "Back Camera", groupId: "g" },
    { kind: "videoinput", deviceId: "ultra", label: "Back Ultra Wide Camera", groupId: "g" },
    { kind: "videoinput", deviceId: "front", label: "Front Camera", groupId: "g" },
];

test("a browser that names the rear ultra-wide gets the .5 and 1 stops, and .5 opens that camera", async ({ page }) => {
    await camera(page, { devices: SAFARI_DEVICES, back: { capabilities: {} } });
    const dialog = await openChatCamera(page);
    await toRear(dialog);
    const stops = dialog.locator(".live-camera-zoom-stops");
    await expect(stops).toBeVisible();
    await expect(stops.getByRole("button", { name: "Zoom .5" })).toHaveText(".5");
    const one = stops.getByRole("button", { name: "Zoom 1" });
    await expect(one).toHaveText("1×");
    await expect(one).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.locator("[data-camera-zoom]")).toBeHidden();
    await stops.getByRole("button", { name: "Zoom .5" }).click();
    await expect.poll(() => page.evaluate(() => cameraLog.requests.at(-1)?.video?.deviceId?.exact)).toBe("ultra");
    await expect(stops.getByRole("button", { name: "Zoom .5" })).toHaveText(".5×");
    await expect(stops.getByRole("button", { name: "Zoom .5" })).toHaveAttribute("aria-pressed", "true");
    await stops.getByRole("button", { name: "Zoom 1" }).click();
    await expect.poll(() => page.evaluate(() => cameraLog.requests.at(-1)?.video?.facingMode?.ideal)).toBe("environment");
    await expect(stops.getByRole("button", { name: "Zoom 1" })).toHaveText("1×");
    // A flip starts the selfie camera on its own default again.
    await dialog.getByRole("button", { name: "Switch front and rear camera" }).click();
    await expect.poll(() => page.evaluate(() => cameraLog.requests.at(-1)?.video?.facingMode?.ideal)).toBe("user");
    await expect(stops).toBeHidden();
});

test("a rear camera whose zoom reaches below 1 opens at 1× and .5 zooms out to its widest", async ({ page }) => {
    await camera(page, { back: { capabilities: { zoom: { min: 0.5, max: 10, step: 0.1 } } } });
    const dialog = await openChatCamera(page);
    await toRear(dialog);
    const stops = dialog.locator(".live-camera-zoom-stops");
    await expect(stops.getByRole("button", { name: "Zoom 1" })).toHaveText("1×");
    await expect.poll(() => page.evaluate(() => cameraLog.constraints.some((c) => c.advanced?.[0]?.zoom === 1))).toBe(true);
    await stops.getByRole("button", { name: "Zoom .5" }).click();
    await expect.poll(() => page.evaluate(() => cameraLog.constraints.at(-1)?.advanced?.[0]?.zoom)).toBe(0.5);
    await expect(stops.getByRole("button", { name: "Zoom .5" })).toHaveText(".5×");
});

test("a selfie camera that reaches wider shows the wide toggle", async ({ page }) => {
    await camera(page, { front: { zoom: { min: 0.6, max: 4, step: 0.1 } } });
    const dialog = await openChatCamera(page);
    const wide = dialog.getByRole("button", { name: "Wide selfie" });
    await expect(wide).toBeVisible();
    await expect(wide).toHaveAttribute("aria-pressed", "false");
    await wide.click();
    await expect(wide).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => page.evaluate(() => cameraLog.constraints.at(-1)?.advanced?.[0]?.zoom)).toBe(0.6);
    await wide.click();
    await expect.poll(() => page.evaluate(() => cameraLog.constraints.at(-1)?.advanced?.[0]?.zoom)).toBe(1);
});

test("one camera with zoom gets the 1×/2× chip; one without zoom gets nothing", async ({ page }) => {
    await camera(page, { back: { capabilities: { zoom: { min: 1, max: 8, step: 0.1 } } } });
    const dialog = await openChatCamera(page);
    await expect(dialog.locator("[data-camera-zoom]")).toBeHidden();
    await expect(dialog.locator(".live-camera-zoom-stops")).toBeHidden();
    await expect(dialog.getByRole("button", { name: "Wide selfie" })).toBeHidden();
    await toRear(dialog);
    const chip = dialog.getByRole("button", { name: "Camera zoom, 1×" });
    await expect(chip).toHaveText("1×");
    await chip.click();
    await expect(dialog.getByRole("button", { name: "Camera zoom, 2×" })).toHaveText("2×");
});
