import { expect, test } from "@playwright/test";
import { syntheticCamera } from "./fixtures/synthetic-camera.js";

// The everyday camera's Library button and its review, as on the iPhone
// (VaultCameraButton, CameraReviewControls), for an account without Memories:
// camera-memories.spec.js has the rest. Demo people, a painted camera.

const camera = (page) => page.getByRole("dialog", { name: "Send media" });
const shutter = (page) => camera(page).getByRole("button", { name: "Take photo", exact: true });

async function openCamera(page) {
    await syntheticCamera(page);
    await page.goto("/app/?demo=1&signin=1&recap=off&stories=1&vault=0");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.locator("[data-camera-tab]").click();
    await page.getByRole("dialog", { name: "Today's Memento" }).getByRole("button", { name: "Camera", exact: true }).click();
    await expect(shutter(page)).toBeEnabled();
}

async function openLibrary(page) {
    const chooser = page.waitForEvent("filechooser");
    await camera(page).locator("[data-camera-library]").click();
    return chooser;
}

// Android's picker covers the page, which then reports itself hidden.
const setHidden = (page, hidden) => page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event("visibilitychange"));
}, hidden);

test("Library, then nothing picked: the camera is still there and takes a photo", async ({ page }) => {
    await openCamera(page);
    await openLibrary(page);
    await expect(camera(page).locator(".chat-media-editor")).toBeHidden();
    await expect(camera(page).getByText("Choose a photo or video.")).toBeHidden();
    await shutter(page).click();
    await expect(camera(page).getByRole("img", { name: "Photo preview" })).toBeVisible();
});

test("a picker that hides the page gives the camera back without asking", async ({ page }) => {
    await openCamera(page);
    await openLibrary(page);
    await setHidden(page, true);
    expect(await page.evaluate(() => window.cameraStreams.every((stream) => stream.getTracks().every((track) => track.readyState === "ended")))).toBe(true);
    await setHidden(page, false);
    await expect(shutter(page)).toBeEnabled();
    await expect(camera(page).getByRole("button", { name: /try camera again/i })).toBeHidden();
    // Leaving without the picker still asks.
    await setHidden(page, true);
    await setHidden(page, false);
    await expect(camera(page).getByRole("button", { name: /try camera again/i })).toBeVisible();
    await expect(camera(page).locator(".lens-carousel-slot")).toBeHidden();
});

test("a picked photo opens its review and the camera stops", async ({ page }) => {
    await openCamera(page);
    await (await openLibrary(page)).setFiles("assets/AppIconV2.png");
    await expect(camera(page).getByRole("img", { name: "Photo preview" })).toBeVisible();
    await expect(shutter(page)).toBeHidden();
    expect(await page.evaluate(() => window.cameraStreams.every((stream) => stream.getTracks().every((track) => track.readyState === "ended")))).toBe(true);
});

test("the tools and the bottom row make way while a caption is typed", async ({ page }) => {
    await openCamera(page);
    await shutter(page).click();
    const tool = camera(page).getByRole("button", { name: "Add or edit caption" });
    const send = camera(page).locator(".chat-media-publish");
    await expect(send).toBeEnabled();
    await tool.click();
    await camera(page).getByRole("textbox", { name: "Caption" }).fill("last day before break");
    await expect(tool).toBeHidden();
    await expect(send).toBeHidden();
    await expect(camera(page).getByRole("button", { name: "Retake" })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(tool).toBeVisible();
    await expect(send).toBeVisible();
});

test("the camera's words are in the app's font", async ({ page }) => {
    await openCamera(page);
    const font = (locator) => locator.evaluate((node) => getComputedStyle(node).fontFamily);
    const app = await font(page.locator("body"));
    expect(await font(camera(page).locator(".lens-title").first())).toBe(app);
    await camera(page).locator(".live-camera-message").evaluate((node) => { node.textContent = "Camera access is off."; });
    expect(await font(camera(page).locator(".live-camera-message"))).toBe(app);
});
