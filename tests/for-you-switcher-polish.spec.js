import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function openProfile(page, query, enableImport = false) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    if (enableImport) {
        await page.evaluate(async (path) => {
            const { DemoAPI } = await import(path);
            const getConfig = DemoAPI.prototype.getConfig;
            DemoAPI.prototype.getConfig = async function (...args) {
                return Object.assign(await getConfig.apply(this, args), {
                    enable_web_for_you: true, for_you_enabled: true, for_you_tiktok_import_enabled: true,
                });
            };
        }, modulePath("demo-api.js"));
    }
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    await page.evaluate(() => document.fonts.ready);
}

async function openPicker(page, setup, enableImport = false) {
    await openProfile(page, `foryou=1&fysetup=${setup}`, enableImport);
    if (enableImport) await expect(page.locator(".fy-profile-screen:not(.hidden) [data-fy-import]")).toBeVisible();
    await page.locator(".fy-profile-screen:not(.hidden) [data-fy-switcher]").click();
    const dialog = page.locator("dialog[data-for-you-switcher][open]");
    await expect(dialog).toBeVisible();
    await dialog.evaluate(el => Promise.allSettled(el.getAnimations().map(animation => animation.finished)));
    return dialog;
}

for (const [width, colorScheme] of [[320, "dark"], [390, "light"]]) {
    test.describe(`${width} ${colorScheme}`, () => {
        test.use({ viewport: { width, height: width === 320 ? 568 : 844 }, colorScheme });
        const capture = (page, name) => page.screenshot({ path: test.info().outputPath(`fy-${name}-${width}-${colorScheme}.png`), scale: "css" });

        test("empty profile reviews all three photo options in a single row", async ({ page }) => {
            await openProfile(page, "foryou=noprofile");
            const setup = page.locator("dialog[data-for-you-setup][open]");
            await expect(setup.getByRole("button", { name: "Use this photo" })).toHaveAttribute("aria-pressed", "true");
            await capture(page, "first-profile");
            const pills = setup.locator(".fy-setup-pill");
            await expect(pills).toHaveCount(3);
            const tops = await pills.evaluateAll(els => els.map(el => el.offsetTop));
            expect.soft(new Set(tops).size).toBe(1);
            await setup.getByRole("button", { name: "No photo" }).click();
            await expect(setup.getByRole("button", { name: "No photo" })).toHaveAttribute("aria-pressed", "true");
            await setup.locator("[data-setup-input=handle]").fill("a".repeat(30));
            const create = setup.locator("[data-setup=create]");
            await create.scrollIntoViewIfNeeded();
            await capture(page, "create-profile");
            expect(await create.locator("span").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
            expect((await create.boundingBox()).height).toBeLessThanOrEqual(58);
        });

        test("unselected profiles offer a choice and an empty new profile", async ({ page }) => {
            await openProfile(page, "foryou=noprofile&fysetup=many");
            const setup = page.locator("dialog[data-for-you-setup][open]");
            const another = setup.getByRole("button", { name: "Create another profile" });
            await expect(another).toBeVisible();
            await capture(page, "chooser");
            expect.soft((await another.boundingBox()).height).toBeGreaterThanOrEqual(48);
            await another.click();
            await expect(setup.locator("[data-setup-input=handle]")).toHaveValue("");
            await expect(setup.locator("[data-setup-input=bio]")).toHaveValue("");
            await expect(setup.getByRole("button", { name: "Use this photo" })).toHaveCount(0);
            await expect(setup.locator("[data-setup=create]")).toBeDisabled();
        });

        test("the switcher returns to the edited profile without changing the active one", async ({ page }) => {
            const picker = await openPicker(page, "two");
            await capture(page, "switcher");
            const active = picker.getByRole("button", { name: "@jules.fy", exact: true });
            await expect(active).toHaveAttribute("aria-pressed", "true");
            await picker.getByRole("button", { name: "Edit @jules.plays" }).click();
            const editor = page.locator("dialog[data-for-you-edit][open]");
            await editor.locator("[data-edit-input=username]").fill("jules.renamed");
            await editor.locator("[data-edit=save]").click();
            await expect(editor).toHaveCount(0);
            await expect(picker.getByRole("button", { name: "Edit @jules.renamed" })).toBeVisible();
            await expect(active).toHaveAttribute("aria-pressed", "true");
            await picker.getByRole("button", { name: "@jules.renamed", exact: true }).click();
            await expect(picker).toHaveCount(0);
            await expect(page.locator(".fy-profile-screen:not(.hidden) [data-fy-switcher]")).toContainText("@jules.renamed");
        });
    });
}

test("the active pencil keeps import scoped and refreshes the profile after Done", async ({ page }) => {
    const picker = await openPicker(page, "two", true);
    const editor = page.locator("dialog[data-for-you-edit][open]");
    await picker.getByRole("button", { name: "Edit @jules.plays" }).click();
    await expect(editor).toBeVisible();
    await expect(editor.locator("[data-edit=import]")).toHaveCount(0);
    await editor.locator("[data-edit=cancel]").click();
    await picker.getByRole("button", { name: "Edit @jules.fy" }).click();
    await editor.locator("[data-edit-input=username]").fill("jules.active");
    await editor.locator("[data-edit=import]").click();
    const sheet = page.getByRole("dialog", { name: "Import from TikTok" });
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(editor.locator("[data-edit-input=username]")).toHaveValue("jules.active");
    await editor.locator("[data-edit=save]").click();
    await expect(picker.getByRole("button", { name: "@jules.active", exact: true })).toHaveAttribute("aria-pressed", "true");
    await picker.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.locator(".fy-profile-screen:not(.hidden) [data-fy-switcher]")).toContainText("@jules.active");
});

test("Manage profiles offers TikTok import only for the new active profile and keeps its draft", async ({ page }) => {
    const picker = await openPicker(page, "two", true);
    await picker.getByRole("button", { name: "Manage profiles" }).click();
    const manage = page.locator(".fy-manage-screen");
    await manage.getByRole("button", { name: /Make @jules.plays active/ }).click();
    await expect(manage.locator("[data-manage=friends]")).toContainText("@jules.plays");
    const editor = page.locator("dialog[data-for-you-edit][open]");
    for (const handle of ["jules.fy", "jules.plays"]) {
        await manage.getByRole("button", { name: "Options for @" + handle }).click();
        await page.locator(".fy-options-sheet [data-choice=edit]").click();
        await expect(editor).toBeVisible();
        if (handle === "jules.fy") {
            await expect(editor.locator("[data-edit=import]")).toHaveCount(0);
        } else {
            await editor.locator("[data-edit-input=bio]").fill("keep this draft");
            await editor.locator("[data-edit=import]").click();
            await page.getByRole("dialog", {name:"Import from TikTok"}).getByRole("button", {name:"Cancel"}).click();
            await expect(editor.locator("[data-edit-input=bio]")).toHaveValue("keep this draft");
        }
        await editor.locator("[data-edit=cancel]").click();
    }
});
