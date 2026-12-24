import { expect, test } from "@playwright/test";
import { syntheticCamera } from "./fixtures/synthetic-camera.js";

async function signIn(page, width, height) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/app/?demo=1&signin=1&recap=off&stories=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("region", { name: "Stories" })).toBeVisible();
}

for (const [width, height] of [[320, 568], [390, 844]]) {
    test(`the Story reply arrow remains reachable at ${width}px`, async ({ page }) => {
        await signIn(page, width, height);
        await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
        const reply = page.locator(".story-reply");
        await reply.locator("input").fill("A long local draft ".repeat(5));
        const arrow = reply.locator("[type=submit]");
        await expect(arrow).toBeEnabled();
        const stage = await page.locator(".story-stage").boundingBox();
        const bounds = await arrow.boundingBox();
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(stage.x + stage.width - 14);
        expect(bounds.width).toBeGreaterThanOrEqual(44);
        expect(await arrow.evaluate(el => {
            const rect = el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(rect.right - 2, rect.top + rect.height / 2));
        })).toBe(true);
    });

    test(`Camera, Memento and review tools share the same control grid at ${width}px`, async ({ page }) => {
        await syntheticCamera(page);
        await signIn(page, width, height);
        await page.locator("[data-camera-tab]").click();
        const memento = page.getByRole("dialog", { name: "Today's Memento" });
        const box = async (locator, x, y) => {
            await expect(locator).toBeVisible();
            await expect.poll(() => locator.boundingBox()).toEqual({ x, y, width: 44, height: 44 });
        };
        await box(memento.locator(".memento-close"), 16, 12);
        const mode = memento.getByRole("button", { name: "Camera", exact: true });
        expect.soft((await mode.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await mode.click();
        const camera = page.getByRole("dialog", { name: "Send media" });
        await box(camera.locator("header [data-close-chat-media]"), 16, 12);
        await box(camera.locator(".live-camera-flip"), width - 60, 12);
        // The Camera tab: Add friends left of the flip, the flash under it (CameraTopRightControls).
        await box(camera.getByRole("button", { name: /^Add friends/ }), width - 116, 12);
        await box(camera.locator(".live-camera-flash"), width - 60, 68);
        const shutter = camera.getByRole("button", { name: "Take photo", exact: true });
        const rail = camera.locator(".lens-carousel-slot");
        await expect(rail).toBeVisible();
        const lens = await rail.boundingBox();
        expect(lens.y + lens.height + 8).toBeLessThanOrEqual((await shutter.boundingBox()).y);
        await shutter.click();
        await box(camera.locator(".chat-photo-tools [data-close-chat-media]"), width - 60, 12);
        await box(camera.locator(".chat-review-tools button:visible").first(), width - 60, 68);
    });
}
