import { expect, test } from "@playwright/test";

// Privacy → School and grade (SchoolDetailsRow.swift, SchoolDetailsModel.swift).
const SERVER = (setting, options = {}) => `(async () => {
    const { DemoAPI } = await import("/app/demo-api.js");
    window.schoolSetting = ${JSON.stringify(setting)};
    window.schoolPuts = [];
    window.failSchoolPut = ${options.fail ? "true" : "false"};
    const request = DemoAPI.prototype.request;
    DemoAPI.prototype.request = async function (path, init = {}) {
        if (path !== "/users/demo-user/school-details") return request.call(this, path, init);
        if (window.schoolSetting === null) { const error = new Error("Not found"); error.status = 404; throw error; }
        if ((init.method || "GET") === "PUT") {
            const body = JSON.parse(init.body);
            window.schoolPuts.push(body);
            await new Promise((resolve) => setTimeout(resolve, 150));
            if (window.failSchoolPut) throw new Error("offline");
            window.schoolSetting = body.setting;
        }
        return { setting: window.schoolSetting };
    };
})()`;

async function signIn(page, server) {
    await page.goto("/app/?demo=1&signin=1&tab=profile");
    if (server) await page.evaluate(server);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("#privacyButton")).toBeVisible();
}

async function openPrivacy(page) {
    await page.locator("#privacyButton").click();
    const privacy = page.getByRole("dialog", { name: "Privacy", exact: true });
    await expect(privacy).toBeVisible();
    return privacy;
}

test("Privacy shows School and grade above Appear in polls with the current choice", async ({ page }) => {
    await signIn(page, SERVER("connections"));
    const privacy = await openPrivacy(page);
    const row = privacy.getByRole("button", { name: /School and grade/ });
    await expect(row).toContainText("Friends, classmates and contacts");
    const [rowBox, pollsBox] = await Promise.all([row.boundingBox(), privacy.getByRole("switch", { name: /Appear in polls/ }).boundingBox()]);
    expect(rowBox.y).toBeLessThan(pollsBox.y);
});

test("the sheet offers the iPhone's two choices; a pick saves at once and No one hides school on your profile", async ({ page }) => {
    await signIn(page, SERVER("connections"));
    await expect(page.locator("#profileCard .profile-school-meta")).toContainText("Westview High School");
    const privacy = await openPrivacy(page);
    await privacy.getByRole("button", { name: /School and grade/ }).click();
    const sheet = page.getByRole("dialog", { name: "School and grade" });
    const choices = sheet.getByRole("radio");
    await expect(choices).toHaveCount(2);
    await expect(choices.nth(0)).toContainText("Friends, classmates and contacts");
    await expect(choices.nth(0)).toContainText("Your friends, people at your school and your contacts see your school and grade. People you don’t know never do.");
    await expect(choices.nth(1)).toContainText("No one");
    await expect(choices.nth(1)).toContainText("Your school and grade are hidden from everyone, on your profile too.");
    await expect(choices.nth(0)).toHaveAttribute("aria-checked", "true");
    await choices.nth(1).click();
    // Shown at once, and the sheet waits for the server.
    await expect(choices.nth(1)).toHaveAttribute("aria-checked", "true");
    await expect(choices.nth(0)).toBeDisabled();
    await expect(choices.nth(0)).toBeEnabled();
    expect(await page.evaluate(() => window.schoolPuts)).toEqual([{ setting: "nobody" }]);
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(privacy.getByRole("button", { name: /School and grade/ })).toContainText("No one");
    await privacy.getByRole("button", { name: "Back to profile" }).click();
    await expect(page.locator("#profileCard .profile-school-meta")).toHaveCount(0);
});

test("a failed save puts the choice back and says the iPhone's line", async ({ page }) => {
    await signIn(page, SERVER("connections", { fail: true }));
    const privacy = await openPrivacy(page);
    await privacy.getByRole("button", { name: /School and grade/ }).click();
    const sheet = page.getByRole("dialog", { name: "School and grade" });
    await sheet.getByRole("radio", { name: /No one/ }).click();
    await expect(sheet.getByRole("alert")).toHaveText("Couldn’t save your change. Try again.");
    await expect(sheet.getByRole("radio", { name: /Friends, classmates and contacts/ })).toHaveAttribute("aria-checked", "true");
});

test("a server without the setting shows no row and keeps school on the profile", async ({ page }) => {
    await signIn(page, SERVER(null));
    await expect(page.locator("#profileCard .profile-school-meta")).toContainText("Westview High School");
    const privacy = await openPrivacy(page);
    await expect(privacy.getByRole("switch", { name: /Appear in polls/ })).toBeVisible();
    await expect(privacy.getByRole("button", { name: /School and grade/ })).toHaveCount(0);
});

test("an account set to No one hides school and grade from its own profile on sign-in", async ({ page }) => {
    await signIn(page, SERVER("nobody"));
    await expect(page.locator("#profileCard .profile-school-meta")).toHaveCount(0);
});

test("the choice is kept per account and forgotten on sign-out", async () => {
    const module = await import("../app/settings/school-details.js");
    const api = { request: async () => ({ setting: "nobody" }) };
    await module.loadSchoolDetails(api, "a");
    expect(module.showsSchoolOnProfile("a")).toBe(false);
    expect(module.showsSchoolOnProfile("b")).toBe(true);
    module.forgetSchoolDetails();
    expect(module.showsSchoolOnProfile("a")).toBe(true);
});

test("a classmate's profile shows only the school the server sent: none when it was withheld", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&tab=profile");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const read = DemoAPI.prototype.getProfile;
        // The server withholds a classmate's school when they chose No one.
        DemoAPI.prototype.getProfile = async function (userId) {
            const profile = await read.call(this, userId);
            if (userId && userId !== "demo-user") { delete profile.school_name; delete profile.grade; }
            return profile;
        };
    });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Classmates", exact: true }).click();
    await page.locator("#classmateDirectoryDialog [data-directory-classmate]").first().click();
    const card = page.getByRole("dialog", { name: "Profile", exact: true }).locator("#classmateProfileCard");
    await expect(card.locator("h3")).not.toHaveText("");
    await expect(card.locator(".profile-stat-card").first()).toBeVisible();
    await expect(card.locator(".profile-school-meta")).toHaveCount(0);
    await expect(card).not.toContainText("Westview High School");
    await expect(card).not.toContainText("Your school");
});
