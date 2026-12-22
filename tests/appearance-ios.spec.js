import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function open(page, {width=390, colorScheme="light"}={}) {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
    await page.emulateMedia({colorScheme});
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=profile&foryou=1");
    await page.getByRole("button", {name: /^sign in$/i}).first().click();
    await page.locator("[data-profile-settings]").click();
    const settings = page.getByRole("dialog", {name:"Settings", exact:true});
    await expect(settings).toBeVisible({timeout:2500});
    return settings;
}

for (const width of [320,390]) for (const colorScheme of ["light","dark"]) {
    test(`Settings opens from the gear and returns to the profile · ${width} ${colorScheme}`, async ({page}) => {
        const settings = await open(page, {width, colorScheme});
        await expect(settings.locator("[data-app-color]")).toHaveCount(13);
        await expect(settings.locator("[data-app-font]")).toHaveCount(5);
        await expect(settings.getByRole("button", {name:"Account",exact:true})).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await expect.poll(() => settings.evaluate(n => n.scrollWidth <= n.clientWidth)).toBe(true);
        expect(await settings.locator("[data-app-font], [data-app-color], [data-appearance]").evaluateAll(nodes =>
            nodes.every(n => n.offsetHeight >= 44 && n.offsetWidth >= 44 && n.scrollWidth <= n.clientWidth))).toBe(true);
        await page.screenshot({scale:'css',path:test.info().outputPath(`settings-${width}-${colorScheme}.png`)});
        await settings.locator("#privacyButton").click();
        const privacy = page.getByRole("dialog", {name:"Privacy",exact:true});
        await expect(privacy).toBeVisible();
        await privacy.evaluate(d => d.close());
        await expect(privacy).toBeHidden();
        await expect(settings).toBeVisible();
        await settings.getByRole("button",{name:"Back",exact:true}).click();
        await expect(settings).toBeHidden();
        await expect(page.locator("[data-profile-settings]")).toBeInViewport();
        await expect(page.locator("#profileSignOutButton")).toBeHidden();
    });
}

test("color sync is account-bound and font is device-only", async ({page})=>{
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=profile&foryou=1");
    await page.evaluate(async path => {
        const {DemoAPI}=await import(path);
        window.saved = [];
        DemoAPI.prototype.getAppTheme = async () => ({app_theme:{v:1,preset:"blue"}});
        DemoAPI.prototype.saveAppTheme = async (id, choice) => {
            window.saved.push([id,choice]);
            return {app_theme:choice};
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await page.locator("[data-profile-settings]").click();
    await expect(page.locator("[data-app-color=blue]")).toHaveAttribute("aria-pressed","true");
    await page.locator("[data-app-color=purple]").click();
    await expect.poll(() => page.evaluate(() => window.saved)).toEqual([["demo-user",{v:1,preset:"purple"}]]);
    await expect(page.locator("html")).toHaveCSS("--peach","#bb8aef");
    await page.locator("[data-app-font=mono]").click();
    await expect(page.locator("#profileCard h3")).toHaveCSS("font-family",/monospace/);
    await page.locator("[data-app-color=custom]").click();
    await page.getByRole("slider",{name:"Hue"}).press("ArrowRight");
    await expect.poll(() => page.evaluate(() => window.saved.at(-1)[1].hue)).toBe(201);
    await page.locator("[data-app-color=valid]").click();
    await expect.poll(() => page.evaluate(() => window.saved.at(-1)[1])).toBeNull();
    await page.goBack();
    await expect(page.locator("#profileSettingsScreen")).toBeHidden();
    await page.reload();
    await page.getByRole("button",{name:/^sign in$/i}).first().click();
    await expect(page.locator("html")).toHaveAttribute("data-app-font","mono");
});

test("settings survive account edits and clear on sign out", async ({page}) => {
    const settings = await open(page);
    await settings.locator("[data-app-color=red]").click();
    await settings.getByRole("button", {name:"Account",exact:true}).click();
    await expect(page.locator("#profileDialog")).toBeVisible();
    await page.locator("#profileDialog").evaluate(d => d.close());
    await expect(settings).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(settings).toBeHidden();
    await expect(page.locator("html")).not.toHaveCSS("--peach","#f4514f");
    await expect(page.locator(".app-look")).toHaveCount(0);
});

test("iPhone users can test light feedback and silence it, including a queued second tick", async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, "userAgent", {configurable: true, value: "iPhone Safari"});
        Object.defineProperty(HTMLInputElement.prototype, "switch", {configurable: true, get() { return this.hasAttribute("switch"); }});
        window.ticks = 0;
        const click = HTMLLabelElement.prototype.click;
        HTMLLabelElement.prototype.click = function () {
            if (this.querySelector("input[switch]")) window.ticks++;
            return click.call(this);
        };
    });
    const settings = await open(page);
    const toggle = settings.locator("#hapticsToggle");
    await expect(toggle).toBeVisible({timeout:2000});
    await settings.locator("#testHaptics").click();
    await expect(settings.locator("#hapticsStatus")).toContainText("requested");
    await page.evaluate(() => {
        window.ticks = 0;
        document.getElementById("testHaptics").click();
        document.getElementById("hapticsToggle").click();
    });
    await expect(toggle).not.toBeChecked();
    await expect(settings.locator("#testHaptics")).toBeDisabled();
    await page.waitForTimeout(160);
    await settings.locator("[data-app-font=mono]").click();
    expect(await page.evaluate(() => window.ticks)).toBe(1);
});

test("late theme reads never undo a tap and a failed save can be retried", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=profile&foryou=1");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        window.writes = [];
        DemoAPI.prototype.getAppTheme = () => new Promise(resolve => { window.finishRead = resolve; });
        DemoAPI.prototype.saveAppTheme = async (id, choice) => {
            window.writes.push(choice);
            if (window.writes.length === 1) throw new Error("offline");
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", {name:/^sign in$/i}).first().click();
    await page.locator("[data-profile-settings]").click();
    const button = page.locator("[data-app-color=pink]");
    await button.click();
    await expect(page.locator(".app-look [role=status]")).toBeVisible();
    await page.evaluate(() => window.finishRead({app_theme:{v:1,preset:"blue"}}));
    await expect(button).toHaveAttribute("aria-pressed","true");
    await button.click();
    await expect(page.locator(".app-look [role=status]")).toBeHidden();
    expect(await page.evaluate(() => window.writes.map(item=>item.preset))).toEqual(["pink","pink"]);
});
