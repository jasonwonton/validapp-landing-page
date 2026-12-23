import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const intro = page => page.locator("[data-friends-intro]");
async function signIn(page, { birth = "2004-02-01", enabled = true, mode = "normal", query = "" } = {}) {
    await page.goto("/app/?demo=1&signin=1&friends=" + mode + query);
    await page.evaluate(async ({ path, birth, enabled }) => {
        const { DemoAPI } = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await config.apply(this, args), friends_enabled: enabled, votes_are_in_enabled: false };
        };
        const profile = DemoAPI.prototype.getProfile;
        DemoAPI.prototype.getProfile = async function (...args) {
            return { ...await profile.apply(this, args), date_of_birth: birth };
        };
    }, { path: modulePath("demo-api.js"), birth, enabled });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("body")).toHaveClass(/authenticated/);
}
const previewReads = page => page.evaluate(() => window.__validFriendsDemo?.requests.filter(r => r.path.includes("friends?limit=8")).length || 0);

for (const theme of ["light", "dark"]) test("one-time friends preview opens a list in " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 320, height: 600 });
    await signIn(page);
    await expect(intro(page)).not.toBeVisible();
    await expect(intro(page)).toBeVisible({ timeout: 4700 });
    await expect(intro(page)).toContainText("Your friends are here");
    await expect(intro(page)).toContainText("Add more people you know.");
    expect(await previewReads(page)).toBe(1);
    await page.screenshot({path: info.outputPath("friends-intro-" + theme + ".png"), animations: "disabled", scale: "css"});
    await intro(page).getByRole("button", { name: "See friends" }).click();
    const screen = page.locator("#friendsScreen");
    await expect(screen).toBeVisible();
    await expect(screen.locator(".friends-suggestions .friends-suggestion")).toHaveCount(3);
    await expect(screen.locator("[data-friends-action=see-suggestions]")).toBeVisible();
    await page.goBack();
    await expect(page.locator("#friendsScreen")).toBeHidden();
    expect(await page.evaluate(() => history.state?.sheet || null)).toBeNull();
    await expect(intro(page)).toHaveCount(0);
});

test("no friends offers the existing Quick Add flow and never adds automatically", async ({ page }, info) => {
    await signIn(page);
    await page.waitForFunction(() => !!window.__validFriendsDemo);
    await page.evaluate(() => window.__validFriendsDemo.friends.clear());
    await expect(intro(page)).toContainText("Find your people");
    await expect(intro(page)).toContainText("Add people you know. Friends can message you without a request.");
    await expect(intro(page).locator("[data-quick-add-act=open], [data-quick-add-act=dismiss]")).toHaveCount(0);
    const writes = () => page.evaluate(() => window.__validFriendsDemo.requests.filter(r => r.method === "POST").length);
    expect(await writes()).toBe(0);
    const first = intro(page).locator("[data-quick-add-card]").first();
    const id = await first.getAttribute("data-quick-add-card");
    await page.screenshot({path: info.outputPath("friends-intro-discover.png"), animations: "disabled", scale: "css"});
    await expect(first.locator("[data-quick-add-act=follow]")).toHaveText("Add");
    await first.locator("[data-quick-add-act=follow]").click();
    await expect(intro(page).locator('[data-quick-add-card="' + id + '"]')).toHaveCount(0);
    await expect.poll(writes).toBe(1);
    const wave = intro(page).locator("[data-wave-send]");
    const bounds = await wave.boundingBox();
    const cta = await intro(page).locator("[data-see]").boundingBox();
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(cta.y);
    await wave.click();
    await expect.poll(writes).toBe(2);
    await expect(intro(page).locator("[data-wave-title]")).toContainText("Waved");
    await page.keyboard.press("Escape");
    await expect(intro(page)).toBeVisible();
    await intro(page).getByRole("button", { name: "See suggestions" }).click();
    const screen = page.locator("#friendsScreen");
    await expect(screen).toBeVisible();
    const suggestions = screen.locator(".friends-suggestions");
    await expect(suggestions.locator(".friends-suggestion")).toHaveCount(7);
    await expect(suggestions.locator('[data-friends-row="' + id + '"]')).toHaveCount(0);
    await expect(suggestions.locator("[data-friends-action=see-suggestions]")).toHaveCount(0);
});

const seenKey = "friends.introSeen.demo-user";
const emptyKey = "friends.introEmptyCheckedAt.demo-user";
const stored = (page, key) => page.evaluate(k => localStorage.getItem(k), key);
const clearFriends = async page => {
    await page.waitForFunction(() => !!window.__validFriendsDemo);
    await page.evaluate(() => window.__validFriendsDemo.friends.clear());
};

test("Back dismisses once, including unknown age without the add prompt", async ({ page }) => {
    await signIn(page, { birth: null });
    await expect(intro(page)).toBeVisible();
    await expect(intro(page)).not.toContainText("Add more people you know.");
    await page.goBack();
    await expect(intro(page)).toHaveCount(0);
    expect(await stored(page, seenKey)).toBe("1");
    await signIn(page);
    await page.waitForTimeout(2600);
    expect(await previewReads(page)).toBe(0);
    await expect(intro(page)).toHaveCount(0);
});

for (const mode of ["under13", "nosuggest"]) test(mode + " with no friends waits a day and never marks seen", async ({ page }) => {
    await signIn(page, { mode });
    await clearFriends(page);
    await expect.poll(() => stored(page, emptyKey)).toBeTruthy();
    expect(await stored(page, seenKey)).toBeNull();
    await expect(intro(page)).toHaveCount(0);
    await signIn(page);
    await page.waitForTimeout(2600);
    expect(await previewReads(page)).toBe(0);
    await page.evaluate(key => localStorage.setItem(key, String(Date.now() - 86400001)), emptyKey);
    await signIn(page);
    await expect(intro(page)).toContainText("Your friends are here");
});

for (const reason of ["off", "busy", "signed out"]) test("skips an interrupted launch · " + reason, async ({ page }) => {
    await signIn(page, { enabled: reason !== "off" });
    if (reason === "busy") await page.getByRole("button", { name: "Chats", exact: true }).click();
    if (reason === "signed out") {
        await page.waitForFunction(() => !!window.__validFriendsDemo);
        await page.evaluate(() => window.dispatchEvent(new Event("valid:signed-out")));
    }
    await page.waitForTimeout(2600);
    expect(await previewReads(page)).toBe(0);
    expect(await stored(page, seenKey)).toBeNull();
    await expect(intro(page)).toHaveCount(0);
});

test("a safety confirmation cannot add after dismissal of the intro", async ({ page }) => {
    await signIn(page);
    await clearFriends(page);
    await intro(page).locator('[data-quick-add-card="person-ben"] [data-quick-add-act=follow]').click();
    const confirm = page.locator("dialog.ui-sheet[open]").getByRole("button", { name: "Follow", exact: true });
    await expect(confirm).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("valid:signed-out")));
    await expect(intro(page)).toHaveCount(0);
    await expect(confirm).toBeHidden({timeout: 1200});
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.__validFriendsDemo.requests.filter(r => r.method === "POST"))).toEqual([]);
});

test("today's add limit disables discovery without sending an extra request", async ({ page }) => {
    await signIn(page, { mode: "limit" });
    await clearFriends(page);
    await expect(intro(page)).toBeVisible();
    await expect(intro(page).locator("[data-quick-add-act=follow]").first()).toBeDisabled();
    await expect(intro(page).locator("[role=status]")).not.toBeEmpty();
    await intro(page).locator("[data-later]").click();
    await expect(intro(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.__validFriendsDemo.requests.filter(r => r.method === "POST"))).toEqual([]);
});

for (const theme of ["light", "dark"]) test("a Wave never covers the next Add or navigation in " + theme, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 560 });
    await page.emulateMedia({ colorScheme: theme });
    await signIn(page);
    await clearFriends(page);
    const cta = intro(page).locator("[data-see]");
    await expect(cta).toBeFocused();
    await intro(page).locator("[data-quick-add-act=follow]").first().click();
    const toast = intro(page).locator("[data-wave-toast]");
    await expect(toast).toBeVisible();
    await page.screenshot({path: info.outputPath("friends-intro-wave-" + theme + ".png"), animations: "disabled", scale: "css"});
    const box = await toast.boundingBox();
    const rail = await intro(page).locator(".quick-add-rail").boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(rail.y);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    await cta.click();
    await expect(page.locator("#friendsScreen")).toBeVisible();
    await expect(page.locator("[data-wave-toast].visible")).toHaveCount(0);
    expect(await page.evaluate(() => window.__validFriendsDemo.requests.filter(r => r.method === "POST").length)).toBe(1);
});
