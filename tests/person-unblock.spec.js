import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Someone the viewer blocked, on their profile (iOS PersonSafetyAction.available
// and ProfileFriendActions): Unblock in place of Add and Chat, and in place of
// Block in the "…" menu. The demo's blocked person is @dana_f.

const profile = (page) => page.locator("#classmateProfileDialog");
const sheet = (page) => page.locator("dialog.ui-sheet[open]");
const button = (page) => profile(page).locator("[data-friend-profile-slot]").getByRole("button", { name: "Unblock", exact: true });

async function openBlocked(page) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.locator("[data-open-friends]").click();
    const screen = page.locator("#friendsScreen");
    await screen.locator("[data-friends-search]").fill("@dana_f");
    await screen.locator(".friends-search-results [data-friends-person]").first().click();
    await expect(profile(page)).toBeVisible();
    await expect(button(page)).toBeVisible();
}

test("a blocked person's profile offers Unblock, then Add once they are unblocked", async ({ page }) => {
    await openBlocked(page);
    await expect(profile(page).locator("[data-friend-profile-act], [data-poke-profile-slot] button, .classmate-ask-button, [data-classmate-tbh]")).toHaveCount(0);
    await profile(page).locator("[data-classmate-menu]").click();
    const menu = page.locator("dialog.safety-action-sheet[open]");
    await expect(menu.locator(".safety-action-label")).toHaveText(["Report", "Unblock"]);
    // Only Block is red.
    const ink = await page.evaluate(() => { const probe = document.body.appendChild(document.createElement("i")); probe.style.color = "var(--ink)"; const { color } = getComputedStyle(probe); probe.remove(); return color; });
    await expect(menu.getByRole("button", { name: "Unblock" })).toHaveCSS("color", ink);
    await menu.getByRole("button", { name: "Unblock" }).click();
    await expect(sheet(page)).toContainText("Unblock Dana?");
    await expect(sheet(page)).toContainText("They can find and message you again, based on your privacy settings. They won’t be told.");
    await sheet(page).getByRole("button", { name: "Cancel" }).click();
    await expect(button(page)).toBeVisible();

    await button(page).click();
    await sheet(page).getByRole("button", { name: "Unblock", exact: true }).click();
    // The profile stays, read again: Add is back, and the menu says Block.
    await expect(profile(page).locator("[data-friend-profile-act=add]")).toBeVisible();
    await expect(button(page)).toHaveCount(0);
    await expect(profile(page).locator("#classmateProfileStatus")).toHaveText("");
    await profile(page).locator("[data-classmate-menu]").click();
    await expect(menu.locator(".safety-action-label").last()).toHaveText("Block");
});

test("an Unblock that fails says so, and the profile still offers it", async ({ page }) => {
    await openBlocked(page);
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.unblockUser = async () => { throw new Error("refused"); };
    }, modulePath("demo-api.js"));
    await button(page).click();
    await sheet(page).getByRole("button", { name: "Unblock", exact: true }).click();
    await expect(profile(page).locator("#classmateProfileStatus")).toHaveText("The user could not be unblocked. Please try again.");
    await expect(button(page)).toBeVisible();
});
