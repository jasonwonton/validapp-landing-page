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
