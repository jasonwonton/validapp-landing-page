import { expect, test } from "@playwright/test";
import { openForYouInbox } from "./fixtures/chat-accounts.js";
import { modulePath } from "./fixtures/app-modules.js";

const actor = "d4000000-0000-4000-8000-000000000001";
const dm = page => page.locator(".fy-dm");
const panel = page => dm(page).locator("[data-controls]");
const action = (page, name) => panel(page).getByRole("button", { name, exact: true });
const writes = page => page.evaluate(() => window.__validForYou.debug().requests.filter(r =>
    r.path.includes("/for-you-chats/") && r.method !== "GET"));

async function open(page, theme = "light") {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await openForYouInbox(page);
    await dm(page).locator("[data-folder=requests]").click();
    await dm(page).locator(".dm-row").click();
    await expect(action(page, "Accept")).toBeVisible();
}

for (const theme of ["light", "dark"]) test("request panel previews the profile without reading in " + theme, async ({ page }, info) => {
    await open(page, theme);
    await expect(panel(page)).toContainText("Not a mutual · From For You", { timeout: 900 });
    await expect(panel(page)).toContainText("@maya.makes wants to message you.");
    await expect(panel(page)).toContainText("They won’t know you’ve seen it unless you accept.");
    const avatar = action(page, "@maya.makes’s profile");
    await expect(avatar).toBeVisible();
    await expect(dm(page).locator("textarea")).toBeHidden();
    for (const control of [avatar, ...["Block", "Report", "Decline", "Accept"].map(name => action(page, name))]) {
        await expect(control).toBeInViewport({ ratio: 1 });
        expect((await control.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    await expect(dm(page).locator(".dm-scroll")).toBeInViewport();
    expect(await panel(page).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("fy-request-panel-" + theme + ".png"), animations: "disabled", scale: "css" });
    await avatar.focus();
    await page.keyboard.press("Enter");
    const profile = page.locator(".fy-profile-screen:not(.hidden)");
    await expect(profile.locator(".fy-profile-handle")).toHaveText("@maya.makes");
    await profile.locator("[data-fy-close]").click();
    await expect(avatar).toBeFocused();
    expect(await writes(page)).toEqual([]);
    await dm(page).locator("[data-dm-back]").click();
    await expect(dm(page).locator(".dm-entry em")).toHaveText("1");
});

test("room actions never overlap the panel and access loss clears the preview", async ({ page }) => {
    await open(page);
    await dm(page).locator("[data-options]").click();
    await expect(dm(page).getByRole("button", { name: "Report", exact: true })).toHaveCount(1, { timeout: 900 });
    await dm(page).locator("[data-do=cancel]").click();
    await expect(action(page, "Report")).toBeVisible();
    await action(page, "@maya.makes’s profile").click();
    const profile = page.locator(".fy-profile-screen:not(.hidden)");
    await expect(profile.locator(".fy-profile-handle")).toHaveText("@maya.makes");
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        api.request = async (url, options) => {
            if (url.includes("/for-you-chats/")) throw Object.assign(new Error("denied"), { status: 403 });
            return request(url, options);
        };
        document.dispatchEvent(new Event("visibilitychange"));
    }, modulePath("for-you/profile-gate.js"));
    await expect(profile).toHaveCount(0);
    await expect(dm(page).locator("[data-do=retry]")).toBeVisible();
    await expect(panel(page)).toBeEmpty();
    await expect(dm(page).locator(".dm-line")).toHaveCount(0);
    expect(await writes(page)).toEqual([]);
});

test("request panel report targets the room, and Block needs separate confirmation", async ({ page }) => {
    await open(page);
    const cancel = page.locator("dialog[open] .ui-sheet-cancel");
    await action(page, "Block").click({ timeout: 1300 });
    await cancel.click();
    expect(await writes(page)).toEqual([]);
    await action(page, "Report").click();
    await page.locator('[data-report-category="harassment"]').click();
    await page.locator("[data-report-submit]").click();
    await expect(page.locator("dialog[open] .ui-sheet-confirm")).toHaveText("Block");
    await cancel.click();
    await expect(action(page, "Accept")).toBeEnabled();
    const report = await writes(page);
    expect(report.map(r => r.path.split("/").at(-1))).toEqual(["report"]);
    expect(report[0].body).toMatchObject({ identity_id: actor, category: "harassment" });
    expect(report[0].body).not.toHaveProperty("message_id");
    await action(page, "Block").click();
    await page.locator("dialog[open] .ui-sheet-confirm").click();
    await expect(dm(page)).toContainText("No message requests");
    expect((await writes(page)).map(r => r.path.split("/").at(-1))).toEqual(["report", "block"]);
});

test("a pending Accept disables request actions and a profile switch cancels further work", async ({ page }) => {
    await open(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        api.request = async (url, options) => {
            const result = await request(url, options);
            if (url.endsWith("/accept")) await new Promise(resolve => { window.finishAccept = resolve; });
            return result;
        };
    }, modulePath("for-you/profile-gate.js"));
    await action(page, "Accept").click();
    await page.waitForFunction(() => !!window.finishAccept);
    for (const label of ["Accept", "Decline", "Block", "Report"]) await expect(action(page, label)).toBeDisabled({ timeout: 900 });
    await page.evaluate(() => {
        window.dispatchEvent(new CustomEvent("valid:for-you-profiles"));
        window.finishAccept();
    });
    await expect(dm(page)).toHaveCount(0);
    expect((await writes(page)).map(r => r.path.split("/").at(-1))).toEqual(["accept"]);
});
