import { expect, test } from "@playwright/test";
import { syntheticCamera } from "./fixtures/synthetic-camera.js";

// six7 ios MainTabCamera (CameraAddFriendsButton): Add friends and its red
// count on the Camera tab's two cameras, before a picture is taken.
const memento = (page) => page.getByRole("dialog", { name: "Today's Memento" });
const camera = (page) => page.getByRole("dialog", { name: "Send media" });
const add = (sheet) => sheet.getByRole("button", { name: /^Add friends/ });
const friends = (page) => page.locator("#friendsScreen");
const live = (page) => page.evaluate(() => window.cameraStreams.filter((stream) => stream.getTracks().some((track) => track.readyState === "live")).length);

async function signIn(page, query = "") {
    await syntheticCamera(page);
    await page.goto(`/app/?demo=1&signin=1&recap=off&stories=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("[data-camera-tab]")).toBeVisible();
}

async function openTab(page) {
    await page.locator("[data-camera-tab]").click();
    await expect(memento(page)).toBeVisible();
}

async function toCamera(page) {
    await memento(page).getByRole("button", { name: "Camera", exact: true }).click();
    await expect(camera(page).locator(".live-camera-flip")).toBeVisible();
}

for (const [width, height] of [[393, 852], [320, 568]]) {
    test(`both cameras show Add friends with the request count at ${width}px`, async ({ page }, info) => {
        await page.setViewportSize({ width, height });
        await signIn(page);
        await openTab(page);
        const overlaps = (sheet) => sheet.evaluate((dialog) => {
            const box = (item) => item.getBoundingClientRect();
            const all = [...dialog.querySelectorAll("button")].filter((item) => item.getClientRects().length && getComputedStyle(item).visibility === "visible");
            const mine = dialog.querySelector(".camera-friends"), a = box(mine);
            return all.filter((item) => item !== mine).filter((item) => {
                const b = box(item);
                return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
            }).map((item) => item.getAttribute("aria-label") || item.textContent.trim());
        });
        for (const [name, sheet] of [["memento", memento(page)], ["camera", camera(page)]]) {
            if (name === "camera") await toCamera(page);
            await expect(add(sheet)).toHaveAccessibleName("Add friends, 2 requests");
            await expect(add(sheet).locator("[data-friends-badge]")).toHaveText("2");
            // This back camera has no flash, so on the Memento camera the corner is free.
            await expect.poll(() => add(sheet).boundingBox()).toEqual({ x: width - (name === "memento" ? 60 : 116), y: 12, width: 44, height: 44 });
            expect(await overlaps(sheet)).toEqual([]);
            for (const colorScheme of ["light", "dark"]) {
                await page.emulateMedia({ colorScheme });
                await page.screenshot({ path: info.outputPath(`${name}-friends-${colorScheme}.png`), animations: "disabled", scale: "css" });
            }
        }
        // The front camera has one: left of it.
        await camera(page).getByRole("button", { name: "Memento", exact: true }).click();
        await memento(page).locator(".live-camera-flip").click();
        await expect(memento(page).locator(".live-camera-flash")).toBeVisible();
        await expect.poll(() => add(memento(page)).boundingBox()).toEqual({ x: width - 116, y: 12, width: 44, height: 44 });
        expect(await overlaps(memento(page))).toEqual([]);
        // It is gone once there is a picture to look at.
        await toCamera(page);
        await camera(page).getByRole("button", { name: "Take photo", exact: true }).click();
        await expect(camera(page).locator(".chat-photo-tools")).toBeVisible();
        await expect(add(camera(page))).toBeHidden();
    });
}

for (const back of ["the page's Back", "the browser's Back"]) {
    test(`the Friends page pauses the camera, and ${back} returns to the same one`, async ({ page }) => {
        await signIn(page);
        await openTab(page);
        for (const [name, sheet] of [["memento", memento(page)], ["camera", camera(page)]]) {
            if (name === "camera") await toCamera(page);
            await expect.poll(() => live(page)).toBeGreaterThan(0);
            await add(sheet).click();
            await expect(friends(page).getByRole("heading", { name: "Friends", exact: true })).toBeVisible();
            await expect(sheet).toBeHidden();
            await expect.poll(() => live(page)).toBe(0);
            if (back === "the page's Back") await friends(page).getByRole("button", { name: "Back", exact: true }).click();
            else await page.goBack();
            await expect(sheet).toBeVisible();
            await expect(friends(page)).toBeHidden();
            await expect(add(sheet)).toBeVisible();
            await expect.poll(() => live(page)).toBeGreaterThan(0);
        }
        // Closing the camera still lands on the tab under it, and it stays closed.
        await camera(page).getByRole("button", { name: "Close camera" }).first().click();
        await expect(camera(page)).toBeHidden();
        await expect(page.locator("#feedPanel")).toBeVisible();
        await page.waitForTimeout(300);
        await expect(camera(page)).toBeHidden();
        await expect(memento(page)).toBeHidden();
    });
}

test("a profile opened from the Friends page comes back to it, not to the camera", async ({ page }) => {
    await signIn(page);
    await openTab(page);
    await add(memento(page)).click();
    await friends(page).locator("[data-friends-person]").first().click();
    await expect(page.locator("#classmateProfileDialog")).toBeVisible();
    await page.goBack();
    await expect(page.locator("#classmateProfileDialog")).toBeHidden();
    await expect(friends(page)).toBeVisible();
    await expect(memento(page)).toBeHidden();
    await page.goBack();
    await expect(memento(page)).toBeVisible();
});

test("a chat opened from the Friends page leaves the camera", async ({ page }) => {
    await signIn(page);
    await openTab(page);
    await add(memento(page)).click();
    await friends(page).getByRole("button", { name: /^Chat with/ }).first().click();
    await expect(page.locator(".chat-room-screen .chat-composer")).toBeVisible();
    await expect(memento(page)).toBeHidden();
    await expect(camera(page)).toBeHidden();
    // The room's own camera has no Add friends.
    await page.getByRole("button", { name: "Open camera" }).click();
    await expect(camera(page).locator(".live-camera-flip")).toBeVisible();
    await expect(add(camera(page))).toBeHidden();
});

test("the Story + camera has none, nor an account that can't add people, nor one with Friends off", async ({ page }) => {
    await signIn(page);
    await page.getByRole("region", { name: "Stories" }).getByRole("button", { name: "Add another Story" }).click();
    await expect(camera(page).locator(".live-camera-flip")).toBeVisible();
    await expect(add(camera(page))).toBeHidden();
    for (const state of ["under13", "off"]) {
        await page.goto(`/app/?demo=1&signin=1&recap=off&friends=${state}`);
        await page.getByRole("button", { name: /^sign in$/i }).click();
        await openTab(page);
        await expect(memento(page).locator("[data-camera-shutter]")).toBeEnabled();
        await page.waitForTimeout(400);
        await expect(add(memento(page))).toBeHidden();
    }
});
