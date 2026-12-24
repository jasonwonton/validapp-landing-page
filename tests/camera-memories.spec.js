import { expect, test } from "@playwright/test";
import { syntheticCamera } from "./fixtures/synthetic-camera.js";

// The everyday camera and Memories (VaultCameraButton, CaptureReviewSaves):
// the Library button opens the camera roll over Memories and the Vault, and
// Save keeps the capture in Memories. Demo people, a painted camera.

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
    // Its title is the open tab's.
    const vault = page.getByRole("dialog", { name: "Vault" }).first();
    await vault.getByRole("button", { name: "Close" }).first().click();
    await expect(vault).toBeHidden();
    await expect(shutter(page)).toBeEnabled();
    await expect.poll(live).toBe(true);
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

test("Save keeps the photo, its caption beside it, in Memories and on the device", async ({ page }) => {
    await openCamera(page, "&vaultempty=1");
    await expect(library(page).locator("img")).toHaveCount(0);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.saved = [];
        const vault = DemoAPI.prototype.demoVault;
        DemoAPI.prototype.demoVault = function (action, ...args) { if (action === "create") window.saved.push(args[1]); return vault.call(this, action, ...args); };
    });
    await shutter(page).click();
    await camera(page).getByRole("button", { name: "Add or edit caption" }).click();
    await camera(page).getByRole("textbox", { name: "Caption" }).fill("last day before break");
    await page.keyboard.press("Enter");
    const [download] = await Promise.all([page.waitForEvent("download"), camera(page).getByRole("button", { name: "Save", exact: true }).click()]);
    expect(download.suggestedFilename()).toMatch(/\.jpg$/);
    await expect(camera(page).getByRole("button", { name: "Saved" })).toBeVisible();
    // "Saved" comes first, the upload after it.
    await expect.poll(() => page.evaluate(() => window.saved.length)).toBe(1);
    const saved = await page.evaluate(() => window.saved);
    expect(saved[0].text_overlays[0].text).toBe("last day before break");
    expect(saved[0].capture_id).toBeTruthy();
    // It is the newest Memory the next time the camera opens.
    await camera(page).getByRole("button", { name: "Retake" }).click();
    await expect(library(page).locator("img")).toBeVisible();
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

test("a share sheet that needs a fresh tap asks for it, as in a chat's viewer", async ({ page }) => {
    await openCamera(page, "&vault=0");
    await page.evaluate(() => {
        window.shared = [];
        Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
        Object.defineProperty(navigator, "share", { configurable: true, value: async ({ files }) => {
            window.shared.push(files[0].name);
            if (window.shared.length === 1) throw new DOMException("too late", "NotAllowedError");
        } });
    });
    await shutter(page).click();
    await camera(page).getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("dialog", { name: "Your photo is ready" }).getByRole("button", { name: "Save", exact: true }).click();
    await expect(camera(page).getByRole("button", { name: "Saved" })).toBeVisible();
    expect(await page.evaluate(() => window.shared.length)).toBe(2);
});

test("a Memento's Save keeps it in Memories too", async ({ page }) => {
    await syntheticCamera(page);
    await page.goto("/app/?demo=1&signin=1&recap=off&stories=1&vaultempty=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.evaluate(() => { Object.defineProperty(navigator, "canShare", { configurable: true, value: () => false }); });
    await page.locator("[data-camera-tab]").click();
    const memento = page.getByRole("dialog", { name: "Today's Memento" });
    await memento.getByRole("button", { name: "Take the back photo", exact: true }).click();
    await memento.getByRole("button", { name: "Take the front photo", exact: true }).click();
    await expect(memento.locator(".memento-publish")).toBeEnabled();
    await Promise.all([page.waitForEvent("download"), memento.getByRole("button", { name: "Save", exact: true }).click()]);
    await expect(memento.getByRole("button", { name: "Saved" })).toBeVisible();
    await memento.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await expect(page.locator("#memoriesEntry")).toContainText("1 saved");
});

test("a Save that reached neither place is taken back and can be tried again", async ({ page }) => {
    await openCamera(page, "&vaultempty=1&vaultsavefail=1");
    // The phone's share sheet, closed without saving.
    await page.evaluate(() => {
        Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
        Object.defineProperty(navigator, "share", { configurable: true, value: async () => { throw new DOMException("closed", "AbortError"); } });
    });
    await shutter(page).click();
    await camera(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(camera(page).getByText("Couldn't save this. Try again.")).toBeVisible();
    await camera(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(camera(page).getByRole("button", { name: "Saved" })).toBeVisible();
    await expect(camera(page).getByRole("button", { name: "Saved" })).toBeDisabled();
});
