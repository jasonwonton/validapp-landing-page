import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const card = page => page.locator("[data-fy-friend-ask]");
const action = (page, name) => card(page).getByRole("button", { name, exact: true });
const requests = page => page.evaluate(() => window.__validForYou.debug().requests.filter(r => r.path.endsWith("/friend-suggestion-consent")));
const puts = async page => (await requests(page)).filter(r => r.method === "PUT");

async function open(page, setup, privacy = "ask") {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=" + setup + "&fyprivacy=" + privacy);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-layer .fy-page").first()).toBeVisible();
    await expect(page.locator("[data-fy-header-profile]")).toBeVisible();
}

for (const [setup, colorScheme, width] of [["auto", "light", 320], ["private", "dark", 390]]) {
    test("discoverability follows the profile banner, Not now is local and remembered " + colorScheme, async ({ page }, info) => {
        await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
        await page.emulateMedia({ colorScheme });
        await open(page, setup);
        if (setup === "auto") {
            await expect(card(page)).toHaveCount(0);
            await page.locator("[data-auto-dismiss]").click();
            await expect(card(page)).toContainText("Friends on For You can follow @user4829103746. They’ll see it’s you.");
        } else {
            await expect(card(page)).toContainText("Friends on For You can ask to follow @jules.fy. They’ll see it’s you.");
        }
        await expect(card(page)).toContainText("Let your friends find you?");
        await expect(action(page, "Suggest to friends")).toBeInViewport();
        await expect(action(page, "Not now")).toBeInViewport();
        await page.screenshot({ path: info.outputPath("friend-ask-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
        await action(page, "Not now").click();
        await expect(card(page)).toHaveCount(0);
        expect(await puts(page)).toEqual([]);
        await open(page, setup);
        await expect(card(page)).toHaveCount(0);
        expect(await requests(page)).toEqual([]);
    });
}

for (const privacy of ["ask", "ask-lost", "ask-fail"]) {
    test("Suggest to friends requires confirmation of the setting " + privacy, async ({ page }) => {
        await open(page, "two", privacy);
        await action(page, "Suggest to friends").click();
        if (privacy === "ask-fail") {
            await expect(card(page)).toContainText("Couldn't turn this on. Try again.");
            await expect(action(page, "Not now")).toBeEnabled();
        } else {
            await expect(card(page)).toContainText("Your friends can now find @jules.fy.");
        }
        expect((await puts(page)).map(r => r.body)).toEqual([{ enabled: true }]);
    });
}

for (const privacy of ["old", "ask-unknown"]) test("already on or unknown never asks " + privacy, async ({ page }) => {
    await open(page, "two", privacy);
    await expect.poll(async () => (await requests(page)).length).toBeGreaterThan(0);
    await expect(card(page)).toHaveCount(0);
    expect(await puts(page)).toEqual([]);
});

test("a stale prompt cannot grant consent on a newly selected identity", async ({ page }) => {
    await open(page, "two");
    await expect(card(page)).toContainText("@jules.fy");
    await page.evaluate(async path => {
        window.oldButton = document.querySelector("[data-fy-friend-ask] button");
        const { switcherStore } = await import(path);
        const store = switcherStore();
        store.selection = { ...store.selection, identity_id: store.profiles[1].id };
        window.oldButton.click();
    }, modulePath("for-you/profile-switcher.js"));
    expect(await puts(page)).toEqual([]);
});

const gate = modulePath("for-you/profile-gate.js");

for (const [privacy, colorScheme] of [["ask-lost", "light"], ["ask-fail", "dark"]]) test("a lost write response and lost read allow only a read-only check " + privacy, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 320, height: 640 });
    await open(page, "two", privacy);
    await expect(card(page)).toContainText("@jules.fy");
    await page.evaluate(async path => {
        const setup = await (await import(path)).forYouSetupAPI();
        const read = setup.friendSuggestionConsent;
        setup.friendSuggestionConsent = async id => {
            setup.friendSuggestionConsent = read;
            await read(id);
            throw new Error("offline");
        };
    }, gate);
    await action(page, "Suggest to friends").click();
    await expect(card(page).getByRole("alert")).toHaveText("Couldn't confirm this setting. Try again.", { timeout: 1500 });
    await expect(action(page, "Not now")).toHaveCount(0);
    await expect(action(page, "Suggest to friends")).toHaveCount(0);
    await expect(action(page, "Load setting")).toBeInViewport();
    await page.screenshot({ path: info.outputPath("friend-ask-review-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    await action(page, "Load setting").click();
    if (privacy === "ask-lost") {
        await expect(card(page)).toContainText("Your friends can now find @jules.fy.");
    } else {
        await expect(action(page, "Suggest to friends")).toBeEnabled();
        await action(page, "Not now").click();
    }
    expect((await requests(page)).map(r => r.method)).toEqual(["GET", "PUT", "GET", "GET"]);
    await page.evaluate(async path => (await import(path)).profilesChanged(), gate);
    await expect(card(page)).toHaveCount(0);
});

test("Edit profile waits for the banner's opt-in before showing the privacy switch", async ({ page }) => {
    await open(page, "two");
    await expect(card(page)).toContainText("@jules.fy");
    await page.evaluate(async path => {
        const setup = await (await import(path)).forYouSetupAPI();
        const save = setup.setFriendSuggestionConsent;
        setup.setFriendSuggestionConsent = async (...args) => {
            await new Promise(resolve => { window.releaseConsent = resolve; });
            setup.setFriendSuggestionConsent = save;
            return save(...args);
        };
    }, gate);
    await action(page, "Suggest to friends").click();
    await page.locator("[data-fy-header-profile]").click();
    await page.getByRole("button", { name: "Edit profile", exact: true }).click();
    const editor = page.locator("dialog[data-for-you-edit][open]");
    await expect(editor).toBeVisible();
    const setting = editor.getByRole("switch", { name: "Suggest this profile to my friends" });
    await expect(editor.getByText("Friends may see this profile is yours", { exact: false })).toBeVisible();
    await expect(setting).toHaveCount(0, { timeout: 1000 });
    await page.evaluate(() => window.releaseConsent());
    await expect(setting).toBeChecked();
    await setting.uncheck();
    await expect(setting).not.toBeChecked();
    await expect(card(page)).toHaveCount(0);
    expect((await puts(page)).map(r => r.body)).toEqual([{ enabled: true }, { enabled: false }]);
});

test("a replaced session cannot reuse the pending choice or retry its failed write", async ({ page }) => {
    await open(page, "two", "ask-fail");
    await expect(card(page)).toContainText("@jules.fy");
    await page.evaluate(async path => {
        const { forYouSetupAPI, forYouScreens } = await import(path);
        const setup = await forYouSetupAPI();
        const save = setup.setFriendSuggestionConsent;
        setup.setFriendSuggestionConsent = async (...args) => {
            const api = forYouScreens().getAPI();
            api.sessionRevision = (api.sessionRevision || 0) + 1;
            return save(...args);
        };
    }, gate);
    await action(page, "Suggest to friends").click();
    await expect.poll(async () => (await puts(page)).length).toBe(1);
    await expect(card(page)).toHaveCount(0, { timeout: 1000 });
    expect((await requests(page)).map(r => r.method)).toEqual(["GET", "PUT"]);
});
