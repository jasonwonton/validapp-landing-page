import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Settings > Privacy > Devices, matched to iOS DevicesView: where the account
// is logged in, logging a device out, and what a login ended elsewhere leaves
// behind here. Demo states: app/safety/devices-demo.js.

async function openPrivacy(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=profile${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.locator("#privacyButton").click();
    const privacy = page.getByRole("dialog", { name: "Privacy", exact: true });
    await expect(privacy.getByRole("heading", { name: "Who can…" })).toBeVisible();
    return privacy;
}

async function openDevices(page, state) {
    const privacy = await openPrivacy(page, `&devices=${state}`);
    await privacy.locator("[data-privacy-devices]").click();
    return page.getByRole("dialog", { name: "Devices", exact: true });
}

const logouts = (page) => page.evaluate(() => (window.__demoDevicesCalls || []).filter((call) => call.method === "POST").map(({ path, body }) => ({ path, body })));
const rows = (screen) => screen.locator(".device-row");
const button = (scope, name) => scope.getByRole("button", { name, exact: true });

test("the row is in the iPhone's place, and only while the server offers it", async ({ page }) => {
    let privacy = await openPrivacy(page);
    await expect(privacy.getByRole("button", { name: /^Blocked/ })).toBeVisible();
    await expect(privacy.locator("[data-privacy-devices]")).toHaveCount(0);
    privacy = await openPrivacy(page, "&devices=1");
    await expect(privacy.locator("[data-privacy-devices]")).toContainText("Devices");
    await expect(privacy.locator("[data-privacy-devices]")).toContainText("See where you’re logged in");
    expect(await privacy.locator(".privacy-row, .privacy-toggle").evaluateAll((all) => {
        const names = all.map((row) => row.querySelector("strong").textContent);
        return names[names.indexOf("Devices") - 1];
    })).toMatch(/^Blocked/);
});

test("this device first, each with when it was last used; one is logged out", async ({ page }) => {
    const screen = await openDevices(page, "1");
    await expect(rows(screen)).toHaveCount(4);
    await expect(rows(screen).locator("strong")).toHaveText(["Web · Chrome", "iPhone", "Web · Safari", "Older logins"]);
    await expect(rows(screen).locator("small")).toHaveText(["This device", "Last used today", "Last used yesterday", "Not used lately"]);
    await expect(rows(screen).first().getByRole("button")).toHaveCount(0);
    await expect(screen).toContainText("Don’t know a device? Log it out.");

    await button(screen, "Log out, iPhone").click();
    const confirm = page.getByRole("dialog", { name: "Log out this device?" });
    await expect(confirm).toContainText("iPhone. Last used today.");
    await button(confirm, "Cancel").click();
    expect(await logouts(page)).toEqual([]);
    await button(screen, "Log out, iPhone").click();
    await button(confirm, "Log out").click();
    await expect(rows(screen).locator("strong")).toHaveText(["Web · Chrome", "Web · Safari", "Older logins"]);
    expect(await logouts(page)).toEqual([{ path: "/auth/devices/logout", body: { device_id: "d-phone" } }]);

    await button(screen, "Log out all other devices").click();
    const all = page.getByRole("dialog", { name: "Log out all other devices?" });
    await expect(all).toContainText("Only this device stays logged in.");
    await button(all, "Log out").click();
    await expect(rows(screen)).toHaveCount(1);
    await expect(screen).toContainText("You’re only logged in here.");
    await expect(button(screen, "Log out all other devices")).toHaveCount(0);

    await button(screen, "Back to Privacy").click();
    await expect(page.locator("[data-privacy-devices]")).toBeFocused();
});

test("a phone that let computers in: said before the tap, and they go with it", async ({ page }) => {
    const screen = await openDevices(page, "let-in");
    await button(screen, "Log out, iPhone").click();
    const confirm = page.getByRole("dialog", { name: "Log out this device?" });
    await expect(confirm).toContainText("iPhone. Last used today. This also logs out the computers it let in.");
    await button(confirm, "Log out").click();
    await expect(rows(screen)).toHaveCount(1);
});

test("a logout the server refuses in its own words says them, and keeps the list", async ({ page }) => {
    const screen = await openDevices(page, "short");
    const words = "Sign in here again with a text code to log out other devices, or use your phone.";
    for (const [tap, title] of [["Log out, iPhone", "Log out this device?"], ["Log out all other devices", "Log out all other devices?"]]) {
        await button(screen, tap).click();
        await button(page.getByRole("dialog", { name: title }), "Log out").click();
        const alert = page.getByRole("dialog", { name: "Couldn’t log out" });
        await expect(alert).toContainText(words);
        await alert.getByRole("button").click();
    }
    await expect(rows(screen)).toHaveCount(4);
});

test("one other device has only its own Log out", async ({ page }) => {
    const screen = await openDevices(page, "one");
    await expect(rows(screen)).toHaveCount(2);
    await expect(button(screen, "Log out all other devices")).toHaveCount(0);
});

test("a login that never entered a code gets one by text first", async ({ page }) => {
    const screen = await openDevices(page, "code");
    await button(screen, "Log out, Older logins").click();
    const confirm = page.getByRole("dialog", { name: "Log out older logins?" });
    await expect(confirm).toContainText("Phones and browsers you haven’t used lately.");
    await expect(confirm).toContainText("First, we’ll text a code to your number ending in 0100.");
    await button(confirm, "Text me a code").click();

    const code = page.getByRole("dialog", { name: "Enter your code" });
    await expect(code).toContainText("We texted it to your number ending in 0100.");
    await expect(code.getByLabel("Code", { exact: true })).toBeFocused();
    await expect(code.getByRole("button", { name: /^Text me again in \d+s$/ })).toBeDisabled();
    await code.getByLabel("Code", { exact: true }).fill("12a3");
    await expect(code.getByLabel("Code", { exact: true })).toHaveValue("123");
    await expect(button(code, "Log out")).toBeDisabled();
    await code.getByLabel("Code", { exact: true }).fill("999999");
    await button(code, "Log out").click();
    await expect(code.getByRole("alert")).toHaveText("That code didn't work. Check it, or get a new one.");
    await code.getByLabel("Code", { exact: true }).fill("123456");
    await button(code, "Log out").click();
    await expect(code).toHaveCount(0);
    await expect(rows(screen)).toHaveCount(3);
    // Once per login: the next one is logged out at once.
    await button(screen, "Log out, iPhone").click();
    await button(page.getByRole("dialog", { name: "Log out this device?" }), "Log out").click();
    await expect(rows(screen)).toHaveCount(2);
});

test("a list that can't load offers Try again; a refused logout says so and keeps the list", async ({ page }) => {
    let screen = await openDevices(page, "fail");
    await expect(screen.getByRole("alert")).toHaveText("Couldn’t load your devices.");
    await button(screen, "Try again").click();
    await expect(rows(screen)).toHaveCount(4);

    screen = await openDevices(page, "refuse");
    await button(screen, "Log out, iPhone").click();
    await button(page.getByRole("dialog", { name: "Log out this device?" }), "Log out").click();
    const alert = page.getByRole("dialog", { name: "Couldn’t log out" });
    await expect(alert).toContainText("Couldn’t log it out. Try again.");
    await button(alert, "OK").click();
    await expect(rows(screen)).toHaveCount(4);
    await expect(button(screen, "Log out, iPhone")).toBeEnabled();
});

test.describe("a real session", () => {
    test.use({ serviceWorkers: "block" });

    test("this browser logged out from another device lands on the signed-out screen with nothing left behind", async ({ page }) => {
        const server = { live: true };
        await page.route("**/api/v1/**", (route) => {
            const path = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, "");
            const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body),
                headers: status === 401 ? { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" } : {} });
            if (path === "/config") return json({ devices_page_enabled: true });
            if (!server.live) return json({ detail: "Invalid or expired session token" }, 401);
            if (path === "/auth/session") return json({ user: { id: "user-alpha" } });
            if (path === "/auth/passkey/status") return json({ registered: true, credentialCount: 1 });
            if (path === "/users/user-alpha") return json({ id: "user-alpha", first_name: "Alphonse" });
            if (path === "/users/user-alpha/profile") return json({ user_id: "user-alpha", first_name: "Alphonse", last_name: "Test", username: "alpha", aura_points: 10 });
            if (path === "/users/user-alpha/feed" || path === "/users/user-alpha/classmates") return json([]);
            if (path === "/auth/devices") return json({ needs_code: false, phone_last4: "0100", devices: [
                { id: "this", name: "Web · Chrome", kind: "web", last_used_at: new Date().toISOString(), this_device: true },
                { id: "phone", name: "iPhone", kind: "phone", last_used_at: new Date().toISOString(), this_device: false },
            ] });
            return json({ detail: "not mocked" }, 404);
        });
        await page.goto("/app/?tab=profile");
        await page.locator("#privacyButton").click();
        await page.locator("[data-privacy-devices]").click();
        const screen = page.getByRole("dialog", { name: "Devices", exact: true });
        await expect(rows(screen)).toHaveCount(2);
        const outbox = modulePath("chat/outbox.js");
        const unsent = () => page.evaluate(async (path) => (await (await import(path)).listChatTextOutbox("user-alpha")).length, outbox);
        await page.evaluate(async (path) => (await import(path)).putChatTextOutbox({ userId: "user-alpha", chatId: "chat-1", clientRequestId: "r-1", body: "not sent yet" }), outbox);
        expect(await unsent()).toBe(1);
        await page.evaluate(() => { document.querySelector("#questionText").value = "half a question"; });

        // The phone logged this browser out; the next request finds out.
        server.live = false;
        await button(screen, "Log out, iPhone").click();
        await button(page.getByRole("dialog", { name: "Log out this device?" }), "Log out").click();
        const signIn = page.getByRole("dialog", { name: "Welcome Back" });
        await expect(signIn).toBeVisible();
        await expect(signIn).toContainText("You were signed out. Log in again.");
        await expect(page.locator("dialog.privacy-screen")).toHaveCount(0);
        await expect(page.locator("#appView")).toBeHidden();
        await expect.poll(unsent).toBe(0);
        expect(await page.evaluate(() => document.querySelector("#questionText").value)).toBe("");
        expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes("user-alpha")))).toEqual([]);
    });
});
