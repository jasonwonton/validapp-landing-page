import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const viewer = page => page.locator("[data-chat-media-viewer]");
const shown = page => viewer(page).locator(".chat-viewer-media > img:not(.chat-viewer-placeholder)");
const save = page => viewer(page).locator("[data-viewer-save]");
const position = page => viewer(page).getByRole("status");

async function room(page, mode = "normal", initial = "msg-n3") {
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    await page.evaluate(async ({ path, mode }) => {
        const { DemoAPI } = await import(path);
        const { getChatMessages, saveChatMessage } = DemoAPI.prototype;
        window.writes = [];
        DemoAPI.prototype.getChatMessages = function (...args) {
            if (!window.testAPI) {
                window.testAPI = this;
                const rows = this.chatMessages["chat-noah"];
                const photo = (index, file, text) => Object.assign(rows[index], {
                    kind: "photo", body: null, photo_image_url: "../assets/app/" + file + ".webp",
                    media_text_overlay: { text, x: 0.5, y: 0.75 },
                });
                photo(0, "rocket", "Ready?");
                photo(2, "aura", "On my way");
                // Both outgoing and incoming one-time photos must be excluded, even if a URL exists.
                rows.push({ ...rows[2], id: "private", room_sequence: 5, view_once: true, photo_image_url: "../assets/private.jpg" });
                if (mode === "many") {
                    for (let n = 6; n <= 9; n++) {
                        rows.push({ ...rows[2], id: "new-" + n, room_sequence: n, photo_image_url: "../assets/app/aura.webp?" + n });
                    }
                }
                if (mode === "expired") {
                    rows[0].photo_thumbnail_url = rows[0].photo_image_url;
                    rows[0].photo_image_url = "../assets/revoked.jpg";
                }
            }
            if (mode === "expired" && args[2]?.limit === 1) {
                window.renewals = (window.renewals || 0) + 1;
                return { items: [] };
            }
            return getChatMessages.apply(this, args);
        };
        DemoAPI.prototype.saveChatMessage = function (...args) {
            window.writes.push(args.slice(1));
            if (mode === "delayed-save") {
                return new Promise((_, reject) => { window.failSave = () => reject(new Error("Offline")); });
            }
            return saveChatMessage.apply(this, args);
        };
    }, { path: modulePath("demo-api.js"), mode });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.locator(`[data-open-chat-media-message="${initial}"]`).click();
    await expect(save(page)).toBeVisible();
    await expect(viewer(page).locator(".chat-viewer-media")).toHaveAttribute("data-valid-runtime-style", "");
}

async function swipe(page, dx, dy = 0, hold = false) {
    const x = dx > 0 ? 55 : 320;
    await page.mouse.move(x, 330);
    await page.mouse.down();
    await page.mouse.move(x + dx, 330 + dy, { steps: 6 });
    if (!hold) await page.mouse.up();
}

for (const theme of ["light", "dark"]) test("swipe kept photos, matching caption, author and save · " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    await room(page);
    await swipe(page, 245, 125);
    await expect(shown(page)).toHaveAttribute("alt", "Noah · photo", { timeout: 1600 });
    await expect(shown(page)).toHaveAttribute("src", /rocket.webp$/);
    await expect(viewer(page).locator(".chat-viewer-media .chat-viewer-overlay")).toHaveText("Ready?");
    await expect(position(page)).toHaveText("Photo 1 of 2");
    await expect(viewer(page).getByRole("button", { name: "Previous photo" })).toBeDisabled();
    await save(page).click();
    await expect(save(page)).toHaveAttribute("aria-pressed", "true");
    expect(await page.evaluate(() => window.writes)).toEqual([["chat-noah", "msg-n1", true]]);
    await page.screenshot({ path: info.outputPath("photo-pager-" + theme + ".png"), scale: "css", animations: "disabled" });
    await swipe(page, -230);
    await expect(position(page)).toHaveText("Photo 2 of 2");
    await expect(shown(page)).toHaveAttribute("alt", "Jules · photo");
    await expect(save(page)).toHaveAttribute("aria-pressed", "false");
    await expect(viewer(page).locator(".chat-viewer-media .chat-viewer-overlay")).toHaveText("On my way");
    await expect(viewer(page).getByRole("button", { name: "Next photo" })).toBeDisabled();
    await expect(viewer(page).locator('[src*="private.jpg"]')).toHaveCount(0);
    await viewer(page).getByRole("button", { name: "Previous photo" }).click();
    await expect(position(page)).toHaveText("Photo 1 of 2");
    await page.keyboard.press("ArrowRight");
    await expect(position(page)).toHaveText("Photo 2 of 2");
});

test("edges, zoomed pan and vertical dismissal do not turn pages", async ({ page }) => {
    await room(page);
    await swipe(page, -210, 130);
    await expect(position(page)).toHaveText("Photo 2 of 2");
    await page.mouse.dblclick(182, 310);
    await expect(viewer(page)).toHaveClass(/is-zoomed/);
    await swipe(page, 240);
    await page.keyboard.press("ArrowLeft");
    await expect(shown(page)).toHaveAttribute("alt", "Jules · photo");
    await page.mouse.dblclick(182, 310);
    await expect(viewer(page)).not.toHaveClass(/is-zoomed/);
    await swipe(page, 110, 235);
    await expect(viewer(page)).toBeHidden();
    await expect(viewer(page).locator("img[src]")).toHaveCount(0);
    await page.getByRole("button", { name: "Photo · Tap to view", exact: true }).click();
    await expect(viewer(page)).toBeVisible();
    await expect(position(page)).toHaveCount(0);
    await expect(viewer(page).locator('[src*="rocket.webp"], [src*="aura.webp"]')).toHaveCount(0);
});

test("expiry during a drag removes the adjacent photo and cancels the turn", async ({ page }) => {
    await room(page);
    await swipe(page, 190, 0, true);
    await expect(viewer(page).locator('[src*="rocket.webp"]')).toHaveCount(1);
    await page.evaluate(() => {
        const row = window.testAPI.chatMessages["chat-noah"].find(item => item.id === "msg-n1");
        row.history_expires_at = new Date(Date.now() - 1000).toISOString();
        window.dispatchEvent(new Event("online"));
    });
    await expect(viewer(page).locator('[src*="rocket.webp"]')).toHaveCount(0);
    await page.mouse.up();
    await expect(position(page)).toHaveCount(0);
    await expect(shown(page)).toHaveAttribute("alt", "Jules · photo");
});

test("session replacement during a swipe closes the viewer without revealing another photo", async ({ page }) => {
    await room(page);
    await swipe(page, 210, 0, true);
    await page.evaluate(() => { window.testAPI.sessionRevision = 99; });
    await page.mouse.up();
    await expect(viewer(page)).toBeHidden();
    await expect(viewer(page).locator("img[src]")).toHaveCount(0);
});

test("a long sequence only mounts immediate neighbours, one turn per swipe", async ({ page }) => {
    await room(page, "many");
    await expect(position(page)).toHaveText("Photo 2 of 6");
    await expect(viewer(page).locator("img[src]")).toHaveCount(3);
    await expect(viewer(page).locator('[src$="?6"]')).toHaveCount(1);
    await expect(viewer(page).locator('[src$="?7"]')).toHaveCount(0);
    await swipe(page, -270);
    await expect(position(page)).toHaveText("Photo 3 of 6");
    await expect(shown(page)).toHaveAttribute("src", /\?6$/);
    await expect(viewer(page).locator('[src$="?7"]')).toHaveCount(1);
    await expect(viewer(page).locator("img[src]")).toHaveCount(3);
    await expect(viewer(page).locator('[src*="rocket.webp"]')).toHaveCount(0);
});

test("returning to the original photo shows a pending save failure on that photo", async ({ page }) => {
    await room(page, "delayed-save");
    await save(page).click();
    await expect(save(page)).toBeDisabled();
    await viewer(page).getByRole("button", { name: "Previous photo" }).click();
    await expect(shown(page)).toHaveAttribute("alt", "Noah · photo");
    await expect(save(page)).toBeEnabled();
    await viewer(page).getByRole("button", { name: "Next photo" }).click();
    await expect(shown(page)).toHaveAttribute("alt", "Jules · photo");
    await expect(save(page)).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await page.evaluate(() => window.failSave());
    await expect(save(page)).toBeEnabled();
    await expect(viewer(page).locator("[data-viewer-save-error]")).toBeVisible();
    await expect(viewer(page).locator("[data-viewer-save-error]")).toHaveText("Couldn't save this in chat. Try again.");
    expect(await page.evaluate(() => window.writes)).toEqual([["chat-noah", "msg-n3", true]]);
});

for (const entry of ["original", "paged"]) test("a new block closes the " + entry + " photo from the blocked sender", async ({ page }) => {
    await room(page, "normal", entry === "original" ? "msg-n1" : "msg-n3");
    if (entry === "paged") await swipe(page, 230);
    await expect(position(page)).toHaveText("Photo 1 of 2");
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:block-change", {
        detail: { viewerId: "demo-user", personId: "classmate-2", blocked: true },
    })));
    await expect(viewer(page)).toBeHidden();
    await expect(viewer(page).locator("img[src]")).toHaveCount(0);
});

test("an unavailable photo gets only one refresh on selection, then clears the dialog", async ({ page }) => {
    await page.route("**/assets/revoked.jpg", route => route.fulfill({ status: 403, body: "" }));
    await room(page, "expired");
    await expect(position(page)).toHaveText("Photo 2 of 2");
    expect(await page.evaluate(() => window.renewals || 0)).toBe(0);
    await swipe(page, 235);
    await expect(viewer(page)).toBeHidden();
    await expect(viewer(page).locator("img[src]")).toHaveCount(0);
    expect(await page.evaluate(() => window.renewals)).toBe(1);
});
