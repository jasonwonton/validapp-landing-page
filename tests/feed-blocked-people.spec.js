import { test, expect } from "@playwright/test";

// Feed rows and the people on them: a row opens its person's profile by id
// (the server decides, not the first 500 classmates), rows about someone
// this account blocked leave the feed until they're unblocked, and a refused
// reactions read never shows the server's sentence.

async function signIn(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
}

async function openSchool(page) {
    await page.getByRole("button", { name: "School", exact: true }).click();
    await expect(page.locator("[data-feed-detail='9003']")).toBeVisible();
}

test("a row for someone outside the loaded classmates opens their profile", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        // A large school: this person isn't in the classmate list the app loads.
        DemoAPI.prototype.getClassmates = async () => [];
    });
    await openSchool(page);
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    const profile = page.locator("#classmateProfileDialog");
    await expect(profile).toBeVisible();
    await expect(profile).toContainText("Maya");
    await expect(page.getByText("This person doesn’t have an available profile yet.")).toHaveCount(0);
});

test("the toast shows only when the server says the profile is unavailable", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        DemoAPI.prototype.getClassmates = async () => [];
        DemoAPI.prototype.getProfile = async function (userId) {
            if (userId === "classmate-1") throw new APIError("User not found", 404, "User not found");
            return { ...this.profile };
        };
    });
    await openSchool(page);
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    await expect(page.getByText("This person doesn’t have an available profile yet.")).toBeVisible();
    await expect(page.locator("#classmateProfileDialog")).toBeHidden();
    await expect(page.getByText("User not found")).toHaveCount(0);
});

test("a blocked person's rows leave the feed and come back after unblock", async ({ page }) => {
    await signIn(page);
    await openSchool(page);
    await expect(page.locator("[data-feed-detail='9004']")).toBeVisible();

    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    const profile = page.locator("#classmateProfileDialog");
    await profile.getByRole("button", { name: "More profile actions" }).click();
    await profile.getByRole("menuitem", { name: "Block" }).click();
    await page.getByRole("dialog", { name: "Block Maya?" }).getByRole("button", { name: "Block" }).click();
    await expect(profile).toBeHidden();
    await expect(page.locator("[data-feed-detail='9003']")).toHaveCount(0);
    await expect(page.locator("[data-feed-detail='9004']")).toBeVisible();

    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#privacyButton").click();
    await page.getByRole("dialog", { name: "Privacy", exact: true }).getByRole("button", { name: /^Blocked/ }).click();
    const blocked = page.getByRole("dialog", { name: "Blocked", exact: true });
    await blocked.getByRole("button", { name: "Unblock Maya Chen" }).click();
    await page.getByRole("dialog", { name: "Unblock Maya?" }).getByRole("button", { name: "Unblock" }).click();
    await expect(blocked.getByText("No one blocked")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(blocked).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Privacy", exact: true })).toBeHidden();
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    await expect(page.locator("[data-feed-detail='9003']")).toBeVisible();
});

test("a refused reactions read shows the web's own wording", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        DemoAPI.prototype.getFeedReactors = async () => { throw new APIError("Poll is not visible", 403, "Poll is not visible"); };
    });
    await openSchool(page);
    await page.locator("[data-feed-detail='9003'] [data-reactors]").click();
    const sheet = page.locator("#reactorListDialog");
    await expect(sheet).toContainText("Couldn't load reactions");
    await expect(sheet).toContainText("Please try again.");
    await expect(sheet).not.toContainText("Poll is not visible");
});

test("a refused reactions read closes the sheet when its row is gone", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        DemoAPI.prototype.getFeedReactors = async function () {
            // The person is blocked while the read is out (through the app's
            // own client, as any block this session), so the row is gone.
            await this.blockUser(this.user.id, "classmate-1");
            throw new APIError("Poll is not visible", 403, "Poll is not visible");
        };
    });
    await openSchool(page);
    await page.locator("[data-feed-detail='9003'] [data-reactors]").click();
    await expect(page.locator("#reactorListDialog")).toBeHidden();
    await expect(page.locator("[data-feed-detail='9003']")).toHaveCount(0);
    await expect(page.locator("[data-feed-detail='9004']")).toBeVisible();
});
