import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function profile(page, enabled = true, empty = true) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1" + (empty ? "&fysetup=noposts" : ""));
    await page.evaluate(async ({ path, enabled }) => {
        const { DemoAPI } = await import(path);
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return Object.assign(await getConfig.apply(this, args), {
                enable_web_for_you: true, for_you_enabled: true, for_you_saves_enabled: true,
                for_you_reposts_public: true, for_you_tiktok_import_enabled: enabled,
            });
        };
    }, { path: modulePath("demo-api.js"), enabled });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    const screen = page.locator(".fy-profile-screen:not(.hidden)");
    await expect(screen.locator("[data-fy-grid-tab]").first()).toBeVisible();
    return screen;
}

for (const [width, colorScheme] of [[320, "light"], [390, "dark"]]) {
    test(`TikTok empty Posts and Edit profile · ${width} ${colorScheme}`, async ({ page }) => {
        await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
        await page.emulateMedia({ colorScheme });
        const screen = await profile(page);
        const title = screen.getByText("Have TikToks? Bring them here.");
        const entry = screen.locator("[data-fy-import]");
        await expect(title).toBeVisible();
        await expect(entry).toHaveCount(1);
        await expect(screen.getByText("No posts yet.")).toHaveCount(0);
        await entry.scrollIntoViewIfNeeded();
        expect(Math.round((await entry.boundingBox()).height)).toBeGreaterThanOrEqual(50);
        await page.screenshot({ path: test.info().outputPath(`import-profile-${colorScheme}.png`) });
        await screen.getByRole("tab", { name: "Reposts", exact: true }).click();
        await expect(title).toBeHidden();
        await screen.getByRole("tab", { name: "Posts", exact: true }).click();
        await expect(title).toBeVisible();
        await entry.click();
        const sheet = page.getByRole("dialog", { name: "Import from TikTok" });
        await sheet.getByRole("button", { name: "Cancel" }).click();
        await screen.locator("[data-fy-edit-profile]").click();
        const editor = page.locator("[data-for-you-edit]");
        const row = editor.locator("[data-edit=import]");
        await expect(row).toContainText("Bring over your videos, and your name, photo and bio if you want.");
        await row.click({ trial: true });
        await page.screenshot({ path: test.info().outputPath(`import-editor-${colorScheme}.png`) });
        await editor.locator("[data-edit-input=bio]").fill("Unsaved bio");
        await row.evaluate(button => { button.click(); button.click(); });
        await expect(sheet).toHaveCount(1);
        await sheet.getByRole("button", { name: "Cancel" }).click();
        await expect(editor.locator("[data-edit-input=bio]")).toHaveValue("Unsaved bio");
        await expect(editor.locator("[data-edit=save]")).toBeEnabled();
    });
}

test("disabled import leaves the original empty state and editor", async ({ page }) => {
    const screen = await profile(page, false);
    await expect(screen.getByText("No posts yet.")).toBeVisible();
    await expect(screen.locator("[data-fy-import]")).toHaveCount(0);
    await screen.locator("[data-fy-edit-profile]").click();
    await expect(page.locator("[data-for-you-edit]")).toBeVisible();
    await expect(page.locator("[data-edit=import]")).toHaveCount(0);
});

test("populated profile keeps a single import button in the header", async ({ page }) => {
    const screen = await profile(page, true, false);
    await expect(screen.locator(".fy-tile").first()).toBeVisible();
    await expect(screen.locator("[data-fy-import]")).toHaveCount(1);
    await expect(screen.locator(".fy-profile-header [data-fy-import]")).toBeVisible();
});

test("after a match, Save keeps drafted fields and applies refreshed defaults even after a failed read", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async (path) => {
        const { openProfileEditor } = await import(path);
        const identity = { id: "demo", username: "original", bio: "old", has_avatar: false };
        const fresh = { ...identity, username: "matched", bio: "matched bio" };
        const setupAPI = {
            friendSuggestionConsent: async () => false,
            profiles: async () => [fresh],
            edit: async (id, changes) => { window.savedProfile = { id, ...changes }; return fresh; },
        };
        void openProfileEditor({ identity, setupAPI, onImport: async () => ({ identity: null }) });
    }, modulePath("for-you/profile-edit.js"));
    const editor = page.locator("[data-for-you-edit]");
    await editor.locator("[data-edit-input=bio]").fill("My draft");
    await editor.locator("[data-edit=import]").click();
    await expect(editor.locator("[data-edit=save]")).toBeDisabled();
    await editor.locator("[data-edit=refresh]").click();
    await expect(editor.locator("[data-edit-input=username]")).toHaveValue("matched");
    await expect(editor.locator("[data-edit-input=bio]")).toHaveValue("My draft");
    await editor.locator("[data-edit=save]").click();
    await expect.poll(() => page.evaluate(() => window.savedProfile)).toEqual({ id: "demo", username: "matched", bio: "My draft" });
});
