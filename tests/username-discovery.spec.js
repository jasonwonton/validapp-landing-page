import { test, expect } from "@playwright/test";

async function privacy(page, params = "") {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=profile" + params);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.locator("#privacyButton").click();
    await expect(page.locator("[data-privacy-blocked]")).toBeVisible();
    return page.getByRole("button", { name: /^Find me by username/ });
}
const writes = page => page.evaluate(() => (window.__demoSafetyCalls || []).filter(c => c.kind === "username-discovery"));
const sheet = page => page.getByRole("dialog", { name: "Find me by username" });
const choice = (page, name = /Anyone with my username/) => sheet(page).getByRole("radio", { name });

test("main profile discovery saves an explicit choice once and reopens from the server", async ({ page }) => {
    const row = await privacy(page, "&identities=1");
    await expect(row).toContainText("People who know me");
    await row.click();
    await expect(sheet(page)).toContainText("For You profiles can always be found by their handles.");
    const known = choice(page, /People who know me/);
    await expect(known).toContainText("Default for your age");
    await expect(known).toHaveAttribute("aria-checked", "true");
    await known.click();
    expect(await writes(page)).toHaveLength(0);
    await choice(page).click();
    await expect(choice(page)).toBeEnabled();
    await expect(choice(page)).toHaveAttribute("aria-checked", "true");
    await sheet(page).getByRole("button", { name: "Done" }).click();
    await expect(row).toContainText("Anyone with my username");
    await page.locator("[data-privacy-back]").click();
    await page.locator("#privacyButton").click();
    await expect(row).toContainText("Anyone with my username");
    expect(await writes(page)).toEqual([{ kind: "username-discovery", setting: "anyone" }]);
});

for (const [mode, message] of [
    ["&under13=1", "At your age, only people who know you can find you by username."],
    ["&parentlock=username", "A parent set this. Only they can change it."],
    ["&discovery=lock", "A parent set this. Only they can change it."],
]) test("server lock is authoritative " + mode, async ({ page }) => {
    await (await privacy(page, mode)).click();
    if (mode === "&discovery=lock") await choice(page).click();
    await expect(sheet(page)).toContainText(message);
    await expect(choice(page)).toBeDisabled();
    await expect(choice(page, /People who know me/)).toBeDisabled();
    await expect(sheet(page)).not.toContainText("For You profiles");
    await expect(sheet(page).getByRole("alert")).toHaveCount(0);
    expect(await writes(page)).toHaveLength(mode === "&discovery=lock" ? 1 : 0);
});

for (const mode of ["fail", "lost"]) test("read back a missing write response without replay " + mode, async ({ page }) => {
    await (await privacy(page, "&discovery=" + mode)).click();
    await choice(page).click();
    await expect(choice(page)).toBeEnabled();
    await expect(choice(page)).toHaveAttribute("aria-checked", String(mode === "lost"));
    await expect(sheet(page).getByRole("alert")).toHaveCount(mode === "fail" ? 1 : 0);
    expect(await writes(page)).toHaveLength(1);
});

test("server disabled discovery is hidden", async ({ page }) => {
    const row = await privacy(page, "&discovery=off");
    await expect(page.locator('[data-who-can="posts"]')).toBeVisible();
    await expect(row).toHaveCount(0);
});

for (const theme of ["light", "dark"]) test("readable privacy choices in " + theme, async ({ page }, info) => {
    await page.setViewportSize(theme === "dark" ? { width: 320, height: 640 } : { width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme });
    const row = await privacy(page, "&identities=1" + (theme === "dark" ? "&parentlock=username" : ""));
    await expect(row).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await row.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("privacy-" + theme + ".png"), animations: "disabled", scale: "css" });
    await row.click();
    await expect(sheet(page).getByRole("button", { name: "Done" })).toBeInViewport();
    await expect(sheet(page)).toContainText("Default for your age");
    expect(await sheet(page).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("discovery-" + theme + ".png"), animations: "disabled", scale: "css" });
});
