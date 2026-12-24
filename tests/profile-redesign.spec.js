import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function profile(page, mode = "1", enabled = true) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=${mode}`);
    await page.evaluate(async ({ module, enabled }) => {
        const { DemoAPI } = await import(module);
        const original = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function () {
            return { ...await original.call(this), profile_redesign_enabled: enabled };
        };
    }, { module: modulePath("demo-api.js"), enabled });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Profile", exact: true }).click();
}
test("main profile switches to the viewer's For You page and opens Known for", async ({ page }) => {
    await profile(page);
    await expect(page.locator("#profileCard h3")).toHaveText("Jules Rivera");
    await expect(page.locator("[data-profile-friends] strong")).toHaveText("4");
    await page.locator("#profileCard [data-profile-fy]").click({timeout:4000});
    const screen = page.locator(".fy-profile-screen:not(.hidden)");
    await expect(screen.getByRole("button", { name: "Edit profile" })).toBeVisible();
    await screen.locator("[data-fy-close]").click();
    await expect(page.locator("#profileKnownFor [data-top-poll]").first()).toBeVisible();
    await page.locator("#profileKnownFor [data-top-poll]").first().click();
    await expect(page.locator("#pollSummaryDialog")).toBeVisible();
});
test("watch only and a disabled redesign never offer an account switch", async ({ page }) => {
    for (const [mode, enabled] of [["watch", true], ["1", false]]) {
        await profile(page, mode, enabled);
        await expect(page.locator("#profileCard [data-profile-fy]")).toBeHidden();
        await expect(page.locator("#profileCard [data-edit-profile]")).toBeVisible();
    }
});

test("a shared question opens with the classmate's all-time count", async ({ page }) => {
    await profile(page);
    await expect(page.locator("#profileKnownFor [data-top-poll]").first()).toBeVisible();
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const original = DemoAPI.prototype.getTopQuestions;
        DemoAPI.prototype.getTopQuestions = async function (...args) {
            return (await original.apply(this, args)).map(q => ({ ...q, vote_count: args[1] === "weekly" ? 22 : 321 }));
        };
    }, modulePath("demo-api.js"));
    await page.locator("[data-school-classmate]").first().click();
    await page.locator("#classmateAllTimePolls [data-top-poll]").first().click();
    await expect(page.locator("#pollSummaryBody")).toContainText("321 votes", { timeout: 1500 });
    await expect(page.locator("#classmateAllTimePollsHeading")).toHaveText("Known for");
});

test("Request a TBH opens the eligible classmate's prompt before any spending", async ({ page }) => {
    await profile(page);
    await page.locator("[data-school-classmate]").first().click();
    await page.locator("[data-classmate-tbh]").click({ timeout: 5000 });
    await expect(page.locator("#tbhRequestBody")).toContainText("Asking Maya");
    await expect(page.locator("[data-send-tbh-request]")).toContainText("aura");
});

test("the Ask Me prompt cycles and keeps the Story confirmation", async ({ page }) => {
    await profile(page);
    const prompt = page.locator("#askLinkCard [data-profile-prompt]");
    const preview = page.locator("#askLinkCard [data-ask-preview]");
    await expect(prompt).toHaveText("Switch prompt");
    await expect(preview).toHaveAccessibleName("send me anonymous messages");
    await expect(preview.locator("canvas")).toHaveCount(1);
    const image = await preview.locator("canvas").evaluate(el => el.toDataURL());
    await prompt.click();
    await expect(preview).toHaveAccessibleName("be honest, first impression of me?");
    await expect.poll(() => preview.locator("canvas").evaluate((el, previous) => el.toDataURL() !== previous, image)).toBe(true);
    await page.locator('#askLinkCard [data-share-link="instagram"]').click();
    await expect(page.locator("#askStoryConfirmDialog")).toBeVisible();
    await expect(page.locator("#askStoryConfirmMessage")).toContainText("be honest, first impression of me?");
    if (test.info().project.name === "android") {
        await expect(page.locator("#askStoryConfirmMessage")).not.toContainText("iPhone");
        await expect(page.locator("#askStoryConfirmMessage")).toContainText("Link sticker");
    }
});

test("Ask Me settings keep reset separate and cancel leaves the link off", async ({ page }) => {
    await profile(page);
    const card = page.locator("#askLinkCard");
    await card.getByRole("button", { name: "Ask Me settings" }).click({timeout:4000});
    const settings = page.locator("#askLinkSettingsScreen");
    await expect(settings.getByText("Reset ask link")).toBeVisible();
    await settings.getByRole("button", { name: "Done" }).click();
    await expect(card.getByText("Reset ask link")).toHaveCount(0);
    const toggle = card.getByRole("switch");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(card.getByRole("button", { name: "Copy link" })).toBeDisabled();
    await card.getByRole("button", { name: "Snapchat Story" }).click();
    const confirm = page.locator("#askStoryConfirmDialog");
    await expect(confirm).toContainText("Turn on Ask Me");
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
});

for (const width of [320, 390]) test(`profile and navigation fit ${width}px with reachable Ask Me actions`, async ({ page }) => {
    await page.setViewportSize({width, height:720});
    await profile(page);
    await expect(page.locator("#askLinkCard canvas")).toBeVisible();
    const targets = page.locator("#askLinkCard button, #bottomNav .nav-item:visible");
    await expect(page.locator("#askLinkCard button")).toHaveCount(7);
    expect(await targets.evaluateAll(nodes => nodes.filter(node => {
        const rect = node.getBoundingClientRect();
        return rect.width < 44 || rect.height < 44 || rect.left < 0 || rect.right > innerWidth;
    }).map(node => node.outerHTML.slice(0,120)))).toEqual([]);
    await expect(page.locator("#bottomNav [data-panel=profile]")).toHaveAttribute("aria-current", "page");
    await expect(page.locator("#bottomNav")).toHaveClass(/floating-tabs/);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator("#profileCard [data-profile-settings]").click();
    await expect(page.locator("#devicePreferencesHeading")).toBeInViewport();
});

test("Instagram Story hands off one image file, no text or URL, and retries with a fresh tap", async ({ page }) => {
    await page.addInitScript(() => {
        window.attempts = [];
        Object.defineProperty(navigator, "canShare", {value: ({files}) => files.length === 1});
        Object.defineProperty(navigator, "share", {value: async (payload) => {
            window.attempts.push([Object.keys(payload), payload.files[0].name, payload.files[0].type]);
            if (window.attempts.length === 1) throw new DOMException("Gesture expired", "NotAllowedError");
        }});
    });
    await profile(page);
    const card = page.locator("#askLinkCard");
    await expect(card.locator("[data-share-link]")).toHaveCount(2);
    await expect(card.locator('[data-share-link="tiktok"]')).toHaveCount(0);
    await card.getByRole("button", { name: "Instagram Story" }).click();
    await page.locator("#confirmAskStoryShare").click();
    await expect(page.locator("#askStoryInstructionsDialog")).toBeVisible();
    await page.locator("#saveAskStoryImage").click();
    const image = [["files"], "valid-ask-instagram.png", "image/png"];
    await expect.poll(() => page.evaluate(() => window.attempts)).toEqual([image, image]);
});

test("iOS school ranks, Known for artwork and visitor disclosures stay readable on a small phone", async ({ page }) => {
    await page.setViewportSize({width:320,height:640});
    await profile(page);
    await expect(page.locator(".school-card-heading")).toContainText("classmates on Valid", {timeout:2500});
    const tiles = page.locator(".school-rank-card");
    await expect(tiles.first().locator("strong")).toHaveText("Maya");
    // ClassmateChip is 120 wide on every phone.
    expect((await tiles.first().boundingBox()).width).toBeCloseTo(120, 1);
    await expect(page.locator("#profileKnownFor .known-rank").first()).toHaveText("#1");
    await page.locator("[data-school-classmate]").first().click();
    await expect(page.locator(".visitor-cards")).toContainText("Maya sees your name");
    await expect(page.locator(".visitor-cards")).toContainText("Maya won’t see your name.");
    await expect(page.locator("#classmateAllTimePolls .known-rank").first()).toHaveText("#1");
    await expect.poll(() => page.locator("#classmateProfileDialog").evaluate(el=>el.scrollWidth <= el.clientWidth)).toBe(true);
});

for (const colorScheme of ["light", "dark"]) test("profile Story actions stay put through five prompts in " + colorScheme, async ({ page }, info) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.emulateMedia({ colorScheme });
    await profile(page);
    const card = page.locator("#askLinkCard");
    const picture = card.locator("[data-ask-preview]");
    const change = card.getByRole("button", { name: "Switch prompt" });
    const story = card.getByRole("button", { name: "Instagram Story" });
    await expect(picture.locator("canvas")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await card.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
    await card.screenshot({ path: info.outputPath("ask-on-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    const bounds = () => card.evaluate(node => {
        const top = node.getBoundingClientRect().top;
        return [...node.querySelectorAll("[data-ask-preview], [data-profile-prompt], [data-share-link]")].map(item => {
            const rect = item.getBoundingClientRect();
            return [Math.round(rect.x), Math.round(rect.top - top)];
        });
    });
    const initial = await bounds();
    const seen = new Set();
    for (let i = 0; i < 5; i++) {
        const name = await picture.getAttribute("aria-label");
        expect(name).toBeTruthy();
        seen.add(name);
        const canvas = await picture.locator("canvas").elementHandle();
        await change.click();
        await expect.poll(() => canvas.evaluate(node => node.isConnected)).toBe(false);
        await canvas.dispose();
        await expect(picture.locator("canvas")).toBeVisible();
        expect(await bounds()).toEqual(initial);
    }
    expect(seen.size).toBe(5);
    expect(initial[1][1]).toBe(initial[0][1]);
    await expect(story).toBeEnabled();
    await card.getByRole("switch").click();
    await expect(card.getByRole("switch")).toHaveAttribute("aria-checked", "false");
    await expect(picture.locator("canvas")).toBeVisible();
    await expect(story).toBeEnabled();
    await card.screenshot({ path: info.outputPath("ask-off-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
});
