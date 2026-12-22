import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const banner = page => page.locator("[data-fy-auto-profile]");
const editor = page => page.locator("dialog[data-for-you-edit][open]");
const sheet = page => page.getByRole("dialog", { name: "Import from TikTok" });
const requests = page => page.evaluate(() => window.__validForYou.debug().requests);
const action = (locator, name) => locator.getByRole("button", { name, exact: true });

async function open(page, enabled = true, setup = "auto") {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=" + setup);
    await page.evaluate(async ({ path, enabled }) => {
        const { DemoAPI } = await import(path);
        const base = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await base.apply(this, args), for_you_tiktok_import_enabled: enabled };
        };
    }, { path: modulePath("demo-api.js"), enabled });
    await action(page, "Sign in").first().click();
    if (setup === "auto") await expect(banner(page)).toBeVisible();
    else await expect(page.locator(".fy-page").first()).toBeVisible();
}

async function toggle(page, enabled) {
    await page.evaluate(async ({ path, enabled }) => {
        const { forYouConfig } = await import(path);
        forYouConfig().for_you_tiktok_import_enabled = enabled;
        window.dispatchEvent(new Event("valid:config-refreshed"));
    }, { path: modulePath("for-you/profile-gate.js"), enabled });
}

for (const [width, colorScheme] of [[320, "light"], [390, "dark"]]) test("Edit from the banner keeps import and unsaved fields in " + colorScheme, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
    await page.emulateMedia({ colorScheme });
    await open(page);
    const capture = name => page.screenshot({ path: info.outputPath(name + "-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    await page.evaluate(() => document.fonts.ready);
    await capture("banner");
    await action(banner(page), "Edit").click();
    const row = editor(page).locator("[data-edit=import]");
    await expect(row).toBeVisible({ timeout: 1400 });
    const bio = editor(page).locator("[data-edit-input=bio]");
    await bio.fill("A draft");
    await row.scrollIntoViewIfNeeded();
    await capture("editor");
    await row.click();
    await expect(sheet(page).getByRole("textbox")).toBeEditable();
    await capture("paste");
    await action(sheet(page), "Cancel").click();
    await expect(bio).toHaveValue("A draft");
    expect((await requests(page)).filter(r => r.path.includes("tiktok-imports")).map(r => r.method)).toEqual(["GET"]);
    await toggle(page, false);
    await expect(row).toBeHidden();
    await expect(bio).toHaveValue("A draft");
});

test("a foreground switch updates the existing banner and closes a retired import", async ({ page }) => {
    await open(page, false);
    const button = action(banner(page), "Use my TikTok");
    await expect(button).toHaveCount(0);
    await toggle(page, true);
    await expect(button).toBeVisible({ timeout: 1200 });
    await button.click();
    await sheet(page).getByRole("textbox").fill("demo");
    await toggle(page, false);
    await expect(sheet(page)).toHaveCount(0);
    await expect(button).toBeHidden();
    await expect(action(banner(page), "Edit")).toBeVisible();
    expect((await requests(page)).filter(r => r.path.includes("tiktok-imports")).map(r => r.method)).toEqual(["GET"]);
});

test("a finished import reports a taken name only for its bound profile", async ({ page }, info) => {
    await open(page);
    await page.evaluate(() => {
        const clone = window.structuredClone;
        window.structuredClone = (value, ...rest) => {
            const copy = clone(value, ...rest);
            if (copy?.import_id === "demo" && copy.state === "done") {
                copy.profile.state = "partial";
                copy.profile.notes = { name: "taken" };
            }
            return copy;
        };
    });
    await action(banner(page), "Use my TikTok").click({ timeout: 3000 });
    const d = sheet(page);
    await d.getByRole("textbox").fill("test.demo");
    await action(d, "Find my TikToks").click();
    const start = action(d, "Import 2 videos");
    await expect(start).toBeEnabled();
    await start.click();
    await expect(d).toContainText("2 posted");
    await expect(d).toContainText("@test.demo was taken on Valid, so you’re still @user4829103746.", { timeout: 1200 });
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await page.screenshot({ path: info.outputPath("result-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    }
    expect((await requests(page)).filter(r => r.path.includes("tiktok-imports") && r.method === "POST")).toHaveLength(2);
});

for (const empty of [true, false]) test("config refresh updates the open " + (empty ? "empty" : "populated") + " grid", async ({ page }) => {
    await open(page, false, empty ? "noposts" : "auto");
    await page.locator(".fy-layer [data-fy-header-profile]").click();
    const screen = page.locator(".fy-profile-screen:not(.hidden)");
    await expect(empty ? screen.getByText("No posts yet.") : screen.locator(".fy-tile").first()).toBeVisible();
    const button = screen.locator("[data-fy-import]");
    await expect(button).toHaveCount(0);
    await toggle(page, true);
    await expect(button).toHaveCount(1);
    await toggle(page, false);
    await expect(button).toHaveCount(0);
    await expect(empty ? screen.getByText("No posts yet.") : screen.locator(".fy-tile").first()).toBeVisible();
});

test("a past import without a destination never attributes a rejected handle to this profile", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async path => {
        const { importTikTok } = await import(path);
        const api = {
            userId: () => "owner",
            request: async () => ({
                import_id: "earlier", handle: "sample", state: "done", counts: { posted: 1 }, items: [],
                profile: { state: "partial", use_profile: true, handle: "sample", notes: { name: "taken" } },
            }),
        };
        void importTikTok({ api, identity: { id: "active", username: "unrelated" }, current: () => true });
    }, modulePath("for-you/tiktok-import.js"));
    const d = sheet(page);
    await expect(d).toContainText("another For You profile");
    await expect(d).not.toContainText("@unrelated");
    await expect(d).not.toContainText("was taken");
});

test("a different server selection blocks a banner editor import before loading the import history", async ({ page }) => {
    await open(page);
    await action(banner(page), "Edit").click();
    const row = editor(page).locator("[data-edit=import]");
    await expect(row).toBeVisible();
    await page.evaluate(async path => {
        const { forYouSetupAPI } = await import(path);
        const setup = await forYouSetupAPI();
        setup.selection = async () => ({ for_you_mode: "profile", identity_id: "other" });
    }, modulePath("for-you/profile-gate.js"));
    await row.click();
    await expect(page.getByText("Couldn’t load your import. Try again.")).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
    expect((await requests(page)).filter(r => r.path.includes("tiktok-imports"))).toEqual([]);
});
