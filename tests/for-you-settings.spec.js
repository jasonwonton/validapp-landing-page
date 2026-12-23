import { expect, test } from "@playwright/test";

// For You's settings as the iPhone has them (ForYouFeedSection,
// ForYouRefreshRow): the For You feed switch, a parent's lock, and Refresh
// your For You. Localhost demo (for-you/demo.js).

async function signIn(page, query = "foryou=1") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
}

const settings = (page) => page.locator("#forYouSettings");
const activity = (page) => page.locator("#forYouActivity");

async function openSettings(page) {
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("[data-profile-settings]").click();
    await expect(settings(page).getByRole("switch", { name: /For You feed/ })).toBeVisible({ timeout: 20_000 });
}

test("the For You feed switch: on, then off hides For You in the Feed tab, then on brings it back", async ({ page }) => {
    await signIn(page);
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    await openSettings(page);
    const toggle = settings(page).getByRole("switch", { name: /For You feed/ });
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(toggle).toContainText("Watch For You next to Feed");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(toggle).toContainText("Off: Valid opens on Feed");
    await page.locator("[data-close-settings]").click();
    await page.locator("#bottomNav [data-panel=feed]").click();
    await expect(page.locator(".fy-layer")).toBeHidden();
    await expect(page.locator(".fy-switch-host")).toHaveCount(0);
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("[data-profile-settings]").click();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await page.locator("[data-close-settings]").click();
    await page.locator("#bottomNav [data-panel=feed]").click();
    // The switch is back; For You is a tap away, as it was left (FeedModeContainer keeps the mode).
    await page.locator(".fy-switch-host [data-fy-mode=for-you]").click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
});

test("the ⓘ says what the switch does", async ({ page }) => {
    await signIn(page);
    await openSettings(page);
    await settings(page).getByRole("button", { name: "About For You feed" }).click();
    await expect(page.getByText("When this is off, the Feed tab shows only your Feed, and Valid opens there.", { exact: false })).toBeVisible();
});

test("held off by a parent: off, can't be changed, and says who", async ({ page }) => {
    await signIn(page, "foryou=parentlocked");
    await openSettings(page);
    const toggle = settings(page).getByRole("switch", { name: /For You feed/ });
    await expect(toggle).toBeDisabled();
    await expect(toggle).toContainText("Off: no For You on this account");
    await expect(settings(page).getByText("Turned off by your parent.")).toBeVisible();
    await expect(activity(page).getByRole("button", { name: /Refresh your For You/ })).toHaveCount(0);
});

test("a parent's lock that lands on save (for_you_feed_locked_by_parent) shows the locked state, not an error", async ({ page }) => {
    await signIn(page, "foryou=1&foryoufeed=lockonsave");
    await openSettings(page);
    const toggle = settings(page).getByRole("switch", { name: /For You feed/ });
    await toggle.click();
    await expect(toggle).toBeDisabled();
    await expect(toggle).toContainText("Off: no For You on this account");
    await expect(settings(page).getByText("Turned off by your parent.")).toBeVisible();
    await expect(settings(page).locator(".fy-settings-error")).toHaveCount(0);
});

test("a failed save shows the server's words as text", async ({ page }) => {
    await signIn(page, "foryou=1&foryoufeed=failmarkup");
    await openSettings(page);
    await settings(page).getByRole("switch", { name: /For You feed/ }).click();
    await expect(settings(page).locator(".fy-settings-error")).toHaveText("<img src=x data-injected>");
    await expect(settings(page).locator("[data-injected]")).toHaveCount(0);
});

test("Refresh your For You asks first, then says it's fresh; a limit says so", async ({ page }) => {
    await signIn(page);
    await openSettings(page);
    await activity(page).getByRole("button", { name: /Refresh your For You/ }).click();
    await expect(page.getByText("For You forgets what it learned about you and shows you new posts. Your likes, saves and follows stay.")).toBeVisible();
    await page.getByRole("button", { name: "Start fresh", exact: true }).last().click();
    await expect(page.getByText("Your For You is fresh")).toBeVisible();
    const refresh = (await page.evaluate(() => window.__validForYou.debug())).requests.find((item) => item.path.endsWith("/for-you-refresh"));
    expect(refresh.body.request_id).toMatch(/^[0-9a-f-]{36}$/);
});

test("Refresh at its daily limit says so", async ({ page }) => {
    await signIn(page, "foryou=1&foryourefresh=limited");
    await openSettings(page);
    await activity(page).getByRole("button", { name: /Refresh your For You/ }).click();
    await page.getByRole("button", { name: "Start fresh", exact: true }).last().click();
    await expect(page.getByText("You've refreshed For You a few times today. Try again tomorrow.")).toBeVisible();
});

test("a sign-out leaves no For You settings drawn", async ({ page }) => {
    await signIn(page);
    await openSettings(page);
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(settings(page)).toBeHidden();
    await expect(settings(page).locator("*")).toHaveCount(0);
    await expect(activity(page).locator("*")).toHaveCount(0);
});

test("Privacy's Blocked For You profiles opens Manage profiles' blocked list (profiles-manage.js)", async ({ page }) => {
    await signIn(page, "foryou=1");
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("[data-profile-settings]").click();
    await page.locator("#privacyButton").click();
    const row = page.getByRole("button", { name: /Blocked For You profiles/ });
    await expect(row).toContainText("See and unblock For You profiles");
    await row.click();
    await expect(page.locator(".fy-blocks-screen:not(.hidden)").locator(".fy-blocks-row").filter({ hasText: "@not.nice" })).toBeVisible();
});

test("Watch history (behind its readiness switch): days, the only-you line, a tile plays, Clear asks first, then empty", async ({ page }) => {
    await signIn(page, "foryou=1&foryouwatch=1");
    await openSettings(page);
    await activity(page).getByRole("button", { name: /Watch history/ }).click();
    const screen = page.locator(".fy-watch-screen:not(.hidden)");
    await expect(screen.getByText("Only you can see your watch history")).toBeVisible();
    await expect(screen.getByRole("heading", { name: "Today" })).toBeVisible();
    await expect(screen.getByRole("heading", { name: "Yesterday" })).toBeVisible();
    await expect(screen.locator(".fy-tile")).toHaveCount(5);
    await screen.locator(".fy-tile").first().click();
    await expect(page.locator(".fy-list-screen:not(.hidden) .fy-page").first()).toBeVisible();
    await page.locator(".fy-list-screen:not(.hidden) [data-fy-close]").click();
    await screen.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(page.getByText("This removes the list. It doesn't change what For You shows you.")).toBeVisible();
    await page.getByRole("button", { name: "Clear watch history" }).click();
    await expect(screen.getByText("No watch history yet")).toBeVisible();
    await expect(screen.getByText("Videos and photos you watch in For You show up here for 180 days. Only you can see them.")).toBeVisible();
});

test("Watch history is not offered until its server route is ready", async ({ page }) => {
    await signIn(page);
    await openSettings(page);
    await expect(activity(page).getByRole("button", { name: /Watch history/ })).toHaveCount(0);
});

test("Watch history removes dismissed posts from both player and list", async ({page}) => {
    await signIn(page, "foryou=1&foryouwatch=1");
    await openSettings(page);
    await activity(page).getByRole("button", { name: /Watch history/ }).click();
    const screen = page.locator(".fy-watch-screen:not(.hidden)");
    await screen.locator(".fy-tile").first().click();
    const player = page.locator(".fy-list-screen:not(.hidden)");
    await player.locator(".fy-page").first().locator("[data-fy-action=share]").click();
    await page.getByRole("button", { name: "Not interested" }).click();
    await expect(player.locator(".fy-page")).toHaveCount(4, { timeout: 2500 });
    await player.locator("[data-fy-close]").click();
    await expect(screen.locator(".fy-tile")).toHaveCount(4);
});
