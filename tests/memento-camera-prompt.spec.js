import { expect, test } from "@playwright/test";
import { syntheticCamera } from "./fixtures/synthetic-camera.js";

// The Memento camera's header (MementoCameraPromptHeader). Demo people.

async function openCamera(page, feed) {
    await syntheticCamera(page);
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    if (feed) await page.evaluate(async (feed) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        DemoAPI.prototype.getMementoWidgetFeed = async () => { if (feed === "fails") throw new Error("offline"); return feed; };
    }, feed);
    await page.locator("[data-camera-tab]").click();
    return page.getByRole("dialog", { name: "Today's Memento" });
}
const title = (camera) => camera.locator(".live-camera-title");

test("the Camera tab's Memento camera says who posted, clear of the buttons beside it", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const camera = await openCamera(page);
    await expect(title(camera).locator("strong")).toHaveText("Ava and Maya posted");
    await expect(title(camera).locator("small")).toHaveText("Send yours to see them");
    await expect(title(camera).locator(".memento-prompt-faces i")).toHaveText(["A", "M"]);
    const box = (locator) => locator.boundingBox();
    const friends = camera.getByRole("button", { name: /^Add friends/ });
    const clear = async () => {
        const [pill, close, add] = await Promise.all([box(title(camera)), box(camera.locator(".memento-close")), box(friends)]);
        return pill.x >= close.x + close.width && pill.x + pill.width <= add.x;
    };
    await expect(friends).toBeVisible();
    await expect.poll(clear).toBe(true);
    // The front camera has a flash, and Add friends moves in for it.
    await camera.locator(".live-camera-flip").click();
    await expect(camera.locator(".live-camera-flash")).toBeVisible();
    await expect.poll(clear).toBe(true);
    await expect(title(camera).locator("strong")).toBeVisible();
});

test("no answer from the server: the streak it keeps", async ({ page }) => {
    const camera = await openCamera(page, "fails");
    // Today's went to Noah: the chats still waiting come first.
    await expect(title(camera).locator("strong")).toHaveText("2 chats still waiting");
    await expect(title(camera).locator("small")).toHaveText("Keep your 6-day streak");
    await expect(title(camera).locator(".memento-prompt-streak")).toHaveText("6");
});

test("from a chat the camera keeps its title", async ({ page }) => {
    await openCamera(page);
    await page.getByRole("dialog", { name: "Today's Memento" }).getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Mateo Lee/ }).first().click();
    await page.getByRole("button", { name: "Take a Memento" }).click();
    await expect(title(page.getByRole("dialog", { name: "Today's Memento" }))).toHaveText("Memento");
});
