import { expect, test } from "@playwright/test";
const OUT = "/Users/jasonwong/Desktop/Six7 Files/Reports/pwa-parity-2026-12-16/camera/shots";
const SIZES = [[320, 568], [360, 740], [390, 844], [412, 915]];
for (const [width, height] of SIZES) for (const scheme of ["light", "dark"]) {
    test(`stories ${width}x${height} ${scheme}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto("/app/?demo=1&signin=1&stories=1");
        await page.evaluate(async () => {
            const { DemoAPI } = await import("/app/demo-api.js");
            const original = DemoAPI.prototype.getStories;
            DemoAPI.prototype.getStories = async function (...args) {
                const result = await original.apply(this, args);
                const noah = result.authors.find((a) => a.user_id === "classmate-2");
                Object.assign(noah.items[0], { text_overlay: "with @Maya Chen tonight", text_overlay_x: 0.5, text_overlay_y: 0.3, tags: [{ user_id: "classmate-1", first_name: "Maya", last_name: "Chen", username: "maya_c" }, { user_id: "classmate-3", first_name: "Ava", last_name: "Patel", username: "ava" }] });
                return result;
            };
            DemoAPI.prototype.getAllContacts = async () => [{ id: "c1", name: "Zed Contact", is_six7_user: true, user_id: "contact-9", school_name: "Elsewhere High" }];
        });
        await page.getByRole("button", { name: /^sign in$/i }).click();
        const tag = `${width}x${height}-${scheme}`;
        await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
        const viewer = page.getByRole("dialog", { name: "Story viewer" });
        await expect(viewer.locator(".story-tags")).toBeVisible();
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${OUT}/story-tags-${tag}.png` });
        await viewer.getByRole("button", { name: "Close Story" }).click();
        await page.getByRole("button", { name: "Open Your Story", exact: true }).click();
        await viewer.locator(".story-owner-bar").getByRole("button", { name: "Send Story" }).click();
        const share = page.getByRole("dialog", { name: "Share Story" });
        await share.locator("input[value='classmate-1']").check();
        await share.locator("input[value='contact-9']").check();
        await page.screenshot({ path: `${OUT}/story-share-own-${tag}.png` });
        await share.getByRole("button", { name: "Close" }).click();
        await viewer.getByRole("button", { name: /views/ }).click();
        await expect(page.getByRole("dialog", { name: "Story viewers" }).getByRole("button", { name: /Chat with/ })).toBeVisible();
        await page.screenshot({ path: `${OUT}/story-viewers-${tag}.png` });
        await page.getByRole("dialog", { name: "Story viewers" }).getByRole("button", { name: "Done" }).click();
        await viewer.getByRole("button", { name: "Close Story" }).click();
        await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:open-story-message", { cancelable: true, detail: { message: { id: "m", kind: "story", story_id: "gone", story_owner_user_id: "nobody", story_is_available: false } } })));
        await expect(page.locator("dialog.story-sequence-placeholder")).toContainText("Story unavailable");
        await page.screenshot({ path: `${OUT}/story-unavailable-${tag}.png` });
    });
}
for (const [width, height] of SIZES) for (const scheme of ["light", "dark"]) {
    test(`mentions ${width}x${height} ${scheme}`, async ({ page }) => {
        await page.addInitScript(() => {
        Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => ({ state: "denied" }) } });
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
            async getUserMedia(c) { if (!c.video) throw new DOMException("Denied", "NotAllowedError"); const cv = document.createElement("canvas"); cv.width = 640; cv.height = 480; const x = cv.getContext("2d"); const g = x.createLinearGradient(0, 0, 640, 480); g.addColorStop(0, "#3366cc"); g.addColorStop(1, "#ffcc66"); x.fillStyle = g; x.fillRect(0, 0, 640, 480); setInterval(() => x.fillRect(0, 0, 640, 480), 40); const s = cv.captureStream(25); const t = s.getVideoTracks()[0]; const facing = c.video.facingMode?.ideal || "environment"; t.getSettings = () => ({ facingMode: facing, width: 640, height: 480 }); t.getCapabilities = () => ({}); t.applyConstraints = async () => {}; return s; },
            async enumerateDevices() { return [{ kind: "videoinput", deviceId: "b", label: "Back Camera" }, { kind: "videoinput", deviceId: "u", label: "Back Ultra Wide Camera" }]; },
            addEventListener() {}, removeEventListener() {},
        } });
        window.MediaRecorder = class extends EventTarget { static isTypeSupported(t) { return t.startsWith("video/webm"); } start() {} stop() {} };
    });
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto("/app/?demo=1&signin=1");
        await page.getByRole("button", { name: /^sign in$/i }).click();
        await page.getByRole("button", { name: "Chats", exact: true }).click();
        await page.getByRole("button", { name: /Noah Williams/ }).click();
        await page.getByRole("button", { name: "Open camera" }).click();
        const dialog = page.locator("[data-chat-media-dialog]");
        await dialog.getByRole("button", { name: "Take photo", exact: true }).click();
        await dialog.getByRole("button", { name: "Add or edit caption" }).click();
        await dialog.getByRole("textbox", { name: "Caption" }).pressSequentially("with @a");
        await expect(dialog.locator(".review-mention-strip button").first()).toBeVisible();
        await page.screenshot({ path: `${OUT}/caption-mention-strip-${width}x${height}-${scheme}.png` });
    });
}
