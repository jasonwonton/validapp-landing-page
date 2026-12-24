import { expect, test } from "@playwright/test";
import { syntheticCamera } from "./fixtures/synthetic-camera.js";

// The everyday camera and Memories (VaultCameraButton): the Library button
// opens the camera roll over Memories and the Vault. Demo people, a painted camera.

const camera = (page) => page.getByRole("dialog", { name: "Send media" });
const shutter = (page) => camera(page).getByRole("button", { name: "Take photo", exact: true });
const library = (page) => camera(page).getByRole("button", { name: "Camera roll and Memories" });
const memories = (page) => page.getByRole("dialog", { name: "Memories" }).first();

async function openCamera(page, query = "") {
    await syntheticCamera(page);
    await page.goto(`/app/?demo=1&signin=1&recap=off&stories=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    // No share sheet here: Save downloads, as desktop browsers do.
    await page.evaluate(() => { Object.defineProperty(navigator, "canShare", { configurable: true, value: () => false }); });
    await page.locator("[data-camera-tab]").click();
    await page.getByRole("dialog", { name: "Today's Memento" }).getByRole("button", { name: "Camera", exact: true }).click();
    await expect(shutter(page)).toBeEnabled();
}

async function openLibrary(page) {
    const chooser = page.waitForEvent("filechooser");
    await library(page).click();
    return chooser;
}

test("Library shows the newest Memory, and opens the camera roll over Memories and the Vault", async ({ page }) => {
    await openCamera(page);
    await expect(library(page).locator("img")).toBeVisible();
    await openLibrary(page);
    await expect(memories(page).getByRole("tab", { name: "Memories" })).toHaveAttribute("aria-selected", "true");
    await expect(memories(page).locator(".vault-cell").first()).toBeVisible();
    // The camera rests under it, and is back when Memories close.
    const live = () => page.evaluate(() => window.cameraStreams.some((stream) => stream.getTracks().some((track) => track.readyState === "live")));
    expect(await live()).toBe(false);
    await memories(page).getByRole("tab", { name: "Vault" }).click();
    await memories(page).getByRole("button", { name: "Close" }).first().click();
    await expect(memories(page)).toBeHidden();
    await expect(shutter(page)).toBeEnabled();
    expect(await live()).toBe(true);
});

test("Camera Roll over the camera picks for the camera", async ({ page }) => {
    await openCamera(page);
    await openLibrary(page);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), memories(page).getByRole("button", { name: "Camera Roll" }).click()]);
    await chooser.setFiles("assets/AppIconV2.png");
    await expect(camera(page).getByRole("img", { name: "Photo preview" })).toBeVisible();
    await expect(memories(page)).toBeHidden();
});

test("Back closes a Memory, then Memories, then the camera stays", async ({ page }) => {
    await openCamera(page);
    await openLibrary(page);
    await memories(page).locator(".vault-cell").first().click();
    await expect(page.locator("[data-vault-viewer]")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-vault-viewer]")).toBeHidden();
    await expect(memories(page)).toBeVisible();
    await page.goBack();
    await expect(memories(page)).toBeHidden();
    await expect(shutter(page)).toBeEnabled();
});

test("with Memories off, Save and Library are the device's alone", async ({ page }) => {
    await openCamera(page, "&vault=0");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), camera(page).getByRole("button", { name: "Photo library", exact: true }).click()]);
    await expect(page.locator(".vault-sheet")).toHaveCount(0);
    await chooser.setFiles("assets/AppIconV2.png");
    await expect(camera(page).getByRole("img", { name: "Photo preview" })).toBeVisible();
    await Promise.all([page.waitForEvent("download"), camera(page).getByRole("button", { name: "Save", exact: true }).click()]);
    await expect(camera(page).getByRole("button", { name: "Saved" })).toBeVisible();
});
