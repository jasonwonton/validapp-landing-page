import { expect, test } from "@playwright/test";

// The Wave toast after Add (app/friends/wave.js), as the iPhone's
// WaveToast.swift / WaveNudgeModel.swift: "Requested Lena · 👋 Wave" on the
// surfaces that have it (a profile, Find friends, Quick Add), one 👋 into the
// request's room, "Waved 👋", a failure with the button back, and gone on its
// own, on a tap elsewhere or a swipe down. States: app/friends/demo.js.

async function openChats(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator(".chat-page-header")).toBeVisible();
}

async function openSuggestions(page, query = "") {
    await openChats(page, query);
    await page.locator("[data-open-friends]").click();
    const screen = page.locator("#friendsScreen");
    await expect(screen).toBeVisible();
    await screen.locator("[data-friends-action=see-suggestions]").click();
    await expect(screen.locator(".friends-suggestions .friends-suggestion")).toHaveCount(8);
    return screen;
}

const toast = (page) => page.locator("[data-wave-toast].visible");
const profile = (page) => page.locator("#classmateProfileDialog");
const sheet = (page) => page.locator("dialog.ui-sheet[open]");
const waves = (page) => page.evaluate(() => (window.__validFriendsDemo?.requests || [])
    .filter((item) => item.method === "POST" && /\/chats\/[^/]+\/messages$/.test(item.path)));

test("Find friends Add: Requested Lena · 👋 Wave, then one 👋 into the request's room and Waved", async ({ page }) => {
    const screen = await openSuggestions(page);
    await screen.locator("[data-friends-row='person-lena'] [data-friends-act=follow]").click();
    await expect(toast(page).locator("[data-wave-title]")).toHaveText("Requested Lena");
    const wave = toast(page).locator("[data-wave-send]");
    await expect(wave).toHaveText("👋 Wave");
    await expect(wave).toHaveAttribute("aria-label", "Wave at Lena");
    await expect(page.locator("[data-wave-announcer]")).toHaveText("Friend request sent to Lena. Wave available.");
    await wave.click();
    await expect(toast(page).locator("[data-wave-title]")).toHaveText("Waved 👋");
    await expect(toast(page).locator("[data-wave-send]")).toHaveCount(0);
    await expect(page.locator("[data-wave-announcer]")).toHaveText("Waved at Lena");
    const sent = await waves(page);
    expect(sent).toHaveLength(1);
    expect(sent[0].path).toBe("/users/demo-user/chats/chat-request-person-lena/messages");
    expect(sent[0].body).toMatchObject({ body: "👋" });
    expect(sent[0].body.client_request_id).toMatch(/^[0-9a-f-]{36}$/);
    // "Waved" goes 1.6 s after the pointer leaves it.
    await page.mouse.move(5, 5);
    await expect(toast(page)).toHaveCount(0, { timeout: 3_000 });
});

test("a held pair: Requested, no Wave; no room: no toast", async ({ page }) => {
    const screen = await openSuggestions(page);
    await screen.locator("[data-friends-row='person-ben'] [data-friends-act=follow]").click();
    await sheet(page).getByRole("button", { name: "Follow", exact: true }).click();
    await expect(toast(page).locator("[data-wave-title]")).toHaveText("Requested Ben");
    await expect(toast(page).locator("[data-wave-send]")).toHaveCount(0);
    await expect(page.locator("[data-wave-announcer]")).toHaveText("Friend request sent to Ben.");
    await screen.locator("[data-friends-row='person-omar'] [data-friends-act=follow]").click();
    await expect(screen.locator("[data-friends-row='person-omar']")).toHaveCount(0);
    // Omar's Add answered with no room: no toast (the tap took Ben's away).
    await page.waitForTimeout(400);
    await expect(toast(page)).toHaveCount(0);
});

test("a failed Wave says so, keeps the button, and the retry reuses the request id", async ({ page }) => {
    const screen = await openSuggestions(page, "&wave=fail");
    await screen.locator("[data-friends-row='person-lena'] [data-friends-act=follow]").click();
    await toast(page).locator("[data-wave-send]").click();
    await expect(toast(page).locator("[data-wave-title]")).toHaveText("Wave didn't send. Try again.");
    await expect(toast(page).locator(".wave-toast-icon.warning")).toBeVisible();
    await toast(page).locator("[data-wave-send]").click();
    await expect(toast(page).locator("[data-wave-title]")).toHaveText("Waved 👋");
    const sent = await waves(page);
    expect(sent).toHaveLength(2);
    expect(sent[1].body.client_request_id).toBe(sent[0].body.client_request_id);
});

test("it goes on its own after 4 s, and at a tap elsewhere", async ({ page }) => {
    const screen = await openSuggestions(page);
    await screen.locator("[data-friends-row='person-lena'] [data-friends-act=follow]").click();
    await expect(toast(page)).toBeVisible();
    await expect(toast(page)).toHaveCount(0, { timeout: 5_500 });
    await screen.locator("[data-friends-row='person-priya'] [data-friends-act=follow]").click();
    await expect(toast(page).locator("[data-wave-title]")).toHaveText("Requested Priya");
    await screen.locator("[data-friends-search]").click();
    await expect(toast(page)).toHaveCount(0);
});

test("a new Add replaces the toast", async ({ page }) => {
    const screen = await openSuggestions(page);
    await screen.locator("[data-friends-row='person-lena'] [data-friends-act=follow]").click();
    await expect(toast(page).locator("[data-wave-title]")).toHaveText("Requested Lena");
    await screen.locator("[data-friends-row='person-priya'] [data-friends-act=follow]").click();
    await expect(toast(page).locator("[data-wave-title]")).toHaveText("Requested Priya");
    await expect(page.locator("[data-wave-toast]")).toHaveCount(1);
});

test("Add on a profile: the toast over the profile", async ({ page }) => {
    const screen = await openSuggestions(page);
    await screen.locator("[data-friends-row='person-iris'] [data-friends-person]").click();
    await profile(page).locator("[data-friend-profile-act=add]").click();
    await expect(profile(page).locator("[data-friend-profile-act=cancel]")).toHaveText("Requested");
    await expect(toast(page).locator("[data-wave-title]")).toHaveText("Requested Iris");
    const box = await toast(page).boundingBox();
    const viewport = page.viewportSize();
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    expect(viewport.height - (box.y + box.height)).toBeLessThan(40);
});

test("Quick Add on Chats: the toast over the list", async ({ page }) => {
    await openChats(page);
    const strip = page.locator("[data-quick-add]");
    await strip.getByRole("button", { name: "Add Lena Ortiz", exact: true }).click();
    await expect(toast(page).locator("[data-wave-title]")).toHaveText("Requested Lena");
    // Above the tab bar.
    const box = await toast(page).boundingBox();
    const nav = await page.locator("#bottomNav").boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(nav.y);
});

test("a search row's Add has no toast (as on the iPhone)", async ({ page }) => {
    await openChats(page);
    await page.locator("[data-open-friends]").click();
    const screen = page.locator("#friendsScreen");
    await screen.locator("[data-friends-search]").fill("@lena.o");
    const row = screen.locator(".friends-search-results [data-friends-act=follow]").first();
    await expect(row).toHaveText("Add");
    await row.click();
    await page.waitForTimeout(600);
    await expect(toast(page)).toHaveCount(0);
});

test("session expiry takes the toast away", async ({ page }) => {
    const screen = await openSuggestions(page);
    await screen.locator("[data-friends-row='person-lena'] [data-friends-act=follow]").click();
    await expect(toast(page)).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(toast(page)).toHaveCount(0);
});

test("it stays while the pointer is on it, and goes 4 s after it leaves", async ({ page }) => {
    const screen = await openSuggestions(page);
    await screen.locator("[data-friends-row='person-lena'] [data-friends-act=follow]").click();
    await expect(toast(page)).toBeVisible();
    await toast(page).hover();
    await page.waitForTimeout(5_000);
    await expect(toast(page)).toBeVisible();
    await page.mouse.move(5, 5);
    await page.waitForTimeout(2_000);
    await expect(toast(page)).toBeVisible();
    await expect(toast(page)).toHaveCount(0, { timeout: 4_000 });
});

test("an Add from the keyboard puts focus on Wave; it stays while focused; Escape dismisses", async ({ page }) => {
    const screen = await openSuggestions(page);
    await screen.locator("[data-friends-row='person-lena'] [data-friends-act=follow]").press("Enter");
    const wave = toast(page).locator("[data-wave-send]");
    await expect(wave).toBeFocused();
    await page.waitForTimeout(5_000);
    await expect(toast(page)).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(toast(page).locator("[data-wave-title]")).toHaveText("Waved 👋");
    // Focus stays on the toast after Wave goes; it waits for the reader.
    await expect(page.locator("[data-wave-toast]")).toBeFocused();
    await page.waitForTimeout(2_000);
    await expect(toast(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(toast(page)).toHaveCount(0);
    // Escape was the toast's: the Friends page is still open.
    await expect(screen).toBeVisible();
});

test("cancelling the request while the toast shows takes it away", async ({ page }) => {
    const screen = await openSuggestions(page);
    await screen.locator("[data-friends-row='person-iris'] [data-friends-person]").click();
    await profile(page).locator("[data-friend-profile-act=add]").click();
    await expect(toast(page)).toBeVisible();
    await profile(page).locator("[data-friend-profile-act=cancel]").focus();
    await page.keyboard.press("Enter");
    await expect(sheet(page)).toBeVisible();
    await sheet(page).getByRole("button", { name: "Cancel request" }).focus();
    await page.keyboard.press("Enter");
    await expect(profile(page).locator("[data-friend-profile-act=add]")).toBeVisible();
    await expect(toast(page)).toHaveCount(0);
});
