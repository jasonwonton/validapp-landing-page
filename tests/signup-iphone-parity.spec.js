import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Sign-up and the sheets after it, next to the iPhone's: PhoneNumberEntryForm,
// FirstNameEntryView, ProfilePhotoSelectionView, MutualContactsSection,
// InviteFriendsView and SessionRecoveryPolicy. Made-up people.

/** Signs in the demo as a new account: Friends & Classmates opens. */
async function openFriendsSheet(page, query = "", patch = null) {
    await page.goto(`/app/?demo=1&signin=1&postauth=1&recap=off${query}`);
    if (patch) await page.evaluate(patch, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const sheet = page.locator("#friendsClassmatesDialog");
    await expect(sheet.getByRole("button", { name: "Continue" })).toBeVisible();
    return sheet;
}
const known = (sheet) => sheet.locator("[data-quick-add]");
const requests = (page) => page.evaluate(() => window.__validFriendsDemo.requests.filter(({ method, path }) => method === "POST" && path.endsWith("/people/requests")).map(({ body }) => body.user_id));

test("the phone and name headings, the warning and the photo step look like the iPhone's", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app/?demo=1&signup=1");
    const look = (selector) => page.evaluate((target) => {
        const element = document.querySelector(target);
        for (const step of document.querySelectorAll("[data-signup-step]")) step.classList.toggle("hidden", !step.contains(element));
        const { fontSize, color } = getComputedStyle(element);
        return { fontSize, color, fits: element.scrollWidth <= element.clientWidth };
    }, selector);
    for (const step of [4, 6, 7]) expect(await look(`[data-signup-step="${step}"] h2`)).toMatchObject({ fontSize: "32px", fits: true });
    expect(await look('[data-signup-step="6"] .signup-name-warning')).toMatchObject({ fontSize: "18px", color: "rgb(255, 59, 48)" });
    expect(await look(".signup-photo-benefit")).toMatchObject({ fontSize: "18px", color: "rgb(242, 71, 186)" });
    await expect(page.locator('[data-signup-step="10"]').getByAltText("Valid")).toBeVisible();
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    expect((await look('[data-signup-step="7"] .signup-name-warning')).color).toBe("rgb(255, 122, 120)");
    expect((await look(".signup-photo-benefit")).color).toBe("rgb(255, 102, 204)");
});

test("the install steps' one button is as wide as the sheet", async ({ page }) => {
    await page.goto("/app/?demo=1&signup=1");
    await page.evaluate((path) => import(path).then(({ openIOSInstallSheet }) => { openIOSInstallSheet(); }), modulePath("ios-install.js"));
    const sheet = page.getByRole("dialog", { name: "Add Valid to your Home Screen" });
    const [button, steps] = await Promise.all([sheet.getByRole("button", { name: "Got it" }).boundingBox(), sheet.locator(".ios-install-steps").boundingBox()]);
    // 3px of the width is the raised button's drop, like the iPhone's.
    expect(Math.abs(button.width + 3 - steps.width)).toBeLessThan(1);
});

for (const [reason, words] of [
    ["User for session not found", "This account was deleted, so you were signed out. You can sign up again with your number."],
    ["Invalid or expired session token", "You were signed out. Log in again."],
]) test(`a session the server ended says why: ${reason}`, async ({ page }) => {
    let user = { id: "user-alpha", first_name: "Alpha" };
    await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, "");
        const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body),
            headers: status === 401 ? { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" } : {} });
        if (path === "/config") return json({});
        if (!user) return json({ detail: reason }, 401);
        if (path === "/auth/session") return json({ user });
        if (path.endsWith("/profile")) return json({ user_id: user.id, first_name: "Alpha", last_name: "Test", username: "alpha" });
        return json({ detail: "not mocked" }, 404);
    });
    await page.goto("/app/");
    await expect(page.locator("#bottomNav")).toBeVisible();
    const signIn = page.getByRole("dialog", { name: "Welcome Back" });
    // While Valid is open: the next answer says so.
    const expire = () => { user = null; };
    expire();
    await page.evaluate(() => document.querySelector('#bottomNav [data-panel="profile"]').click());
    await expect(signIn.locator("#authStatus")).toHaveText(words);
    // While it was closed: said once, then the sign-up opens as for anyone.
    user = { id: "user-alpha", first_name: "Alpha" };
    await page.reload();
    await expect(page.locator("#bottomNav")).toBeVisible();
    // Not while the start is still asking: that answer would say it before the reload.
    await page.waitForLoadState("networkidle");
    expire();
    await page.reload();
    await expect(signIn.locator("#authStatus")).toHaveText(words);
    await page.reload();
    await expect(page.getByRole("button", { name: "Get Started!" })).toBeVisible();
    await expect(signIn).toBeHidden();
});

test("People you know on Valid: Add takes the row away, once each on the screen", async ({ page }) => {
    const sheet = await openFriendsSheet(page, "&mutuals=person-lena,person-omar,person-sam");
    await expect(sheet.locator(".friends-classmates-header").first()).toHaveText("People you know on Valid");
    await expect(known(sheet)).toHaveCount(3);
    await expect(sheet.locator(".friends-classmates-row").first()).toContainText("Lena Ortiz");
    await expect(sheet.locator(".friends-classmates-row").first()).toContainText("@lena.o");
    await sheet.getByRole("button", { name: "Add Omar Haddad" }).click();
    await expect(known(sheet)).toHaveCount(2);
    await expect(sheet.getByText("Omar Haddad")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Add all" }).click();
    await expect(known(sheet)).toHaveCount(0);
    await expect(sheet.getByText("People you know on Valid")).toHaveCount(0);
    await expect.poll(() => requests(page)).toEqual(["person-omar", "person-lena", "person-sam"]);
});

test("People you know on Valid: listed there, not below; then Requested below", async ({ page }) => {
    const sheet = await openFriendsSheet(page, "&mutuals=person-lena", async (path) => {
        const { DemoAPI } = await import(path);
        const lena = { phone_number: "a".repeat(64), name: "Lena Ortiz", is_six7_user: true, user_id: "person-lena", recommendation_strength: 1 };
        DemoAPI.prototype.getAllContacts = DemoAPI.prototype.getContacts = async () => [lena];
    });
    await expect(known(sheet)).toHaveCount(1);
    await expect(sheet.getByText("Lena Ortiz")).toHaveCount(1);
    await expect(sheet.getByText("Friends on Valid (1)")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Add Lena Ortiz" }).click();
    await expect(sheet.getByText("Friends on Valid (1)")).toBeVisible();
    await expect(sheet.locator('[data-add-slot="person-lena"]')).toHaveText("Requested");
});

test("People you know on Valid: an Add that didn't go puts the row back and says why", async ({ page }) => {
    const sheet = await openFriendsSheet(page, "&mutuals=person-lena,person-sam&friends=ratelimited");
    await expect(sheet.locator("[data-add-slot]:not([hidden])").first()).toBeVisible();
    await sheet.getByRole("button", { name: "Add Lena Ortiz" }).click();
    await expect.poll(() => requests(page)).toEqual(["person-lena"]);
    await expect(known(sheet)).toHaveCount(2);
    await expect(known(sheet).first()).toHaveAccessibleName("Add Lena Ortiz");
    await expect(sheet.locator(".add-notices")).toContainText(/Too many|Wait/);
});

test("nobody you know: no section, and the sheet is as it was", async ({ page }) => {
    const sheet = await openFriendsSheet(page);
    await expect(sheet.getByText(/Classmates on Valid \(/)).toBeVisible();
    await expect(sheet.getByText("People you know on Valid")).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: "Add all" })).toHaveCount(0);
});

test("after sign-up: Invite Friends with Snapchat on top and each friend's mutuals and votes", async ({ page }) => {
    await page.goto("/app/?demo=1&signup=1");
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const add = DemoAPI.prototype.addContacts;
        DemoAPI.prototype.addContacts = async function (...args) {
            const saved = await add.apply(this, args);
            Object.assign(this.contacts.find((row) => row.name === "Riley Demo") || {}, { recommendation_strength: 2, vote_count: 1 });
            return saved;
        };
    }, modulePath("demo-api.js"));
    const dialog = page.locator("#signupDialog");
    await dialog.locator('[data-signup-age="16"]').click();
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await dialog.getByPlaceholder("School, city, or ZIP").fill("west");
    await dialog.getByRole("option", { name: /Westbrook/ }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: /Senior/ }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Phone number").fill("4155550123");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("First name").fill("Taylor");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Last name").fill("Jordan");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.getByLabel("Username")).toHaveValue("taylorjordan");
    await dialog.locator("#signupUsernameContinue").click();
    await dialog.getByRole("radio", { name: "Non-binary" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("button", { name: "Skip for now" }).click();
    await dialog.getByRole("button", { name: "Create passkey" }).click();
    await dialog.getByRole("button", { name: "Let's Go!" }).click();
    const friends = page.locator("#friendsClassmatesDialog");
    await friends.getByRole("button", { name: "Continue" }).click();
    await friends.getByRole("button", { name: "Get Started!" }).click();

    const invite = page.getByRole("dialog", { name: "Invite Friends" });
    await expect(invite.locator(".play-invite-scroll > :first-child")).toContainText("Share on Snapchat");
    await expect(invite.getByText("Invite your friends to join", { exact: true })).toBeVisible();
    const riley = invite.locator(".play-invite-row", { hasText: "Riley Demo" });
    await expect(riley).toContainText("2 mutuals");
    await expect(riley).toContainText(/1 vote|voted for Riley/);
    await expect(invite.getByRole("button", { name: "Share", exact: true })).toBeVisible();
    // The friends just picked have numbers here: several can be invited at once from a phone.
    await expect(invite.getByRole("checkbox")).toHaveCount(await page.evaluate(() => /Android/.test(navigator.userAgent)) ? 2 : 0);
    await invite.getByRole("button", { name: "Done" }).click();
    await expect(page.locator("#playPanel")).toBeVisible();
});
