import { test, expect } from "@playwright/test";

// A profile closed by Block or Report & Block (not Back) returns to where it
// was opened from, as iOS does (ClassmatesListView stays under the profile),
// so the history stack and the screen agree and the first tab tap works.

test.use({ viewport: { width: 390, height: 844 } });

async function signIn(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
}

const profile = (page) => page.locator("#classmateProfileDialog");
const directory = (page) => page.locator("#classmateDirectoryDialog");
const feedTabIsActive = (page) => page.locator('.nav-item[data-panel="feed"]').evaluate((tab) => tab.classList.contains("active"));

async function openFromClassmates(page) {
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#viewClassmatesButton").click();
    await expect(directory(page)).toHaveJSProperty("open", true);
    await page.locator("[data-directory-classmate='classmate-1']").click();
    await expect(profile(page)).toBeVisible();
    await expect(directory(page)).toHaveJSProperty("open", false);
}

/** The sheet's own close, then the very first Feed tap switches tabs. */
async function expectFirstFeedTapWorks(page) {
    await page.keyboard.press("Escape");
    await expect(directory(page)).toHaveJSProperty("open", false);
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    await expect.poll(() => feedTabIsActive(page)).toBe(true);
    await expect(page.locator("#feedPanel")).toBeVisible();
}

test("Block from a profile opened from Classmates returns to Classmates, without them, and Feed works first tap", async ({ page }) => {
    await signIn(page);
    await openFromClassmates(page);
    await profile(page).getByRole("button", { name: "More profile actions" }).click();
    await page.locator("dialog.safety-action-sheet[open]").getByRole("button", { name: "Block", exact: true }).click();
    await page.getByRole("dialog", { name: "Block Maya?" }).getByRole("button", { name: "Block" }).click();
    await expect(profile(page)).toBeHidden();
    // Back on the list it was opened from, with the blocked person gone.
    await expect(directory(page)).toHaveJSProperty("open", true);
    await expect(directory(page).locator("[data-directory-classmate='classmate-1']")).toHaveCount(0);
    expect(await page.evaluate(() => history.state?.sheet)).toBe("classmateDirectoryDialog");
    await expectFirstFeedTapWorks(page);
});

test("Report & Block from a profile opened from Classmates does the same", async ({ page }) => {
    await signIn(page);
    await openFromClassmates(page);
    await profile(page).getByRole("button", { name: "More profile actions" }).click();
    await page.locator("dialog.safety-action-sheet[open]").getByRole("button", { name: "Report", exact: true }).click();
    const sheet = page.locator("dialog.report-flow");
    await sheet.getByRole("button", { name: "Spam or scam" }).click();
    await sheet.getByRole("button", { name: "Report & Block" }).click();
    await expect(profile(page)).toBeHidden();
    await expect(directory(page)).toHaveJSProperty("open", true);
    await expectFirstFeedTapWorks(page);
});

test("Block from a profile opened from Pokes returns to Pokes, and Feed works first tap", async ({ page }) => {
    await signIn(page);
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.locator("[data-open-notifications]").click();
    await page.getByRole("dialog", { name: "Notifications" }).locator("[data-activity-row]").filter({ hasText: "poked you" }).click();
    const pokes = page.getByRole("dialog", { name: "Pokes" });
    await expect(pokes).toBeVisible();
    await pokes.locator("[data-poke-person]").first().click();
    await expect(profile(page)).toBeVisible();
    await profile(page).getByRole("button", { name: "More profile actions" }).click();
    await page.locator("dialog.safety-action-sheet[open]").getByRole("button", { name: "Block", exact: true }).click();
    await page.locator("dialog.ui-sheet").getByRole("button", { name: "Block" }).click();
    await expect(profile(page)).toBeHidden();
    await expect(pokes).toBeVisible();
    // Pokes owns the top entry again; its own Back and the bell's, then the first Feed tap switches tabs.
    expect(await page.evaluate(() => history.state?.detail)).toBe(await pokes.evaluate((screen) => screen.id));
    await pokes.locator('[data-pokes-action="close"]').click();
    await expect(pokes).toBeHidden();
    const bell = page.getByRole("dialog", { name: "Notifications" });
    await bell.locator('[data-activity-action="close"]').click();
    await expect(bell).toBeHidden();
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    await expect.poll(() => feedTabIsActive(page)).toBe(true);
});

test("Chat from a profile opened from Classmates, then Back: no stale Classmates entry, Feed works first tap", async ({ page }) => {
    await signIn(page);
    await openFromClassmates(page);
    await profile(page).getByRole("button", { name: /^Chat with / }).click();
    await expect(page.locator('.nav-item[data-panel="chats"]')).toHaveClass(/active/);
    await page.goBack();
    await expect.poll(() => page.evaluate(() => history.state?.sheet ?? null)).toBeNull();
    await expect(directory(page)).toHaveJSProperty("open", false);
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    await expect.poll(() => feedTabIsActive(page)).toBe(true);
});
