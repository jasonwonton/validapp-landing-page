import { expect, test } from "@playwright/test";

// BioSafetyHint.swift: the iPhone's line, word for word.
const SAFETY = "For your safety, don't put your age, last name, school, phone number or where you live. No curse words, and leave out \"single\".";

async function signInToProfile(page, patch) {
    await page.goto("/app/?demo=1&signin=1&tab=profile");
    if (patch) await page.evaluate(patch);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("[data-edit-bio]")).toBeVisible();
}

test("bio sheet shows the iPhone's safety line beside the count and reads it with the field", async ({ page }) => {
    await signInToProfile(page);
    await page.locator("[data-edit-bio]").click();
    const dialog = page.getByRole("dialog", { name: "Bio" });
    const field = dialog.getByRole("textbox", { name: "Bio" });
    await expect(dialog.locator("#profileBioSafety")).toHaveText(SAFETY);
    await expect(dialog.locator("#profileBioSafety")).toBeVisible();
    // VoiceOver hears it as the field's hint (bioSafetyHint()); the line itself is skipped.
    await expect(field).toHaveAccessibleDescription(new RegExp(`^${SAFETY.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    await expect(dialog.locator("#profileBioSafety")).toHaveAttribute("aria-hidden", "true");
    // Same row as the count: the line on the left, the count on the right.
    const [hint, count] = await Promise.all([
        dialog.locator("#profileBioSafety").boundingBox(),
        dialog.locator("#profileBioCount").boundingBox(),
    ]);
    expect(count.x).toBeGreaterThan(hint.x + hint.width - 1);
    expect(Math.abs(count.y - hint.y)).toBeLessThan(6);
});

test("Save Bio waits for a change, and a failed save shows the iPhone's words and keeps the draft", async ({ page }) => {
    await signInToProfile(page);
    await page.locator("[data-edit-bio]").click();
    const dialog = page.getByRole("dialog", { name: "Bio" });
    const save = dialog.getByRole("button", { name: "Save Bio" });
    await expect(save).toBeDisabled();
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        DemoAPI.prototype.updateBio = async () => { throw new Error("offline"); };
    });
    await dialog.getByRole("textbox", { name: "Bio" }).fill("Band and bad puns.");
    await expect(save).toBeEnabled();
    await save.click();
    await expect(dialog.locator("#bioEditStatus")).toHaveText("Failed to update bio. Please try again.");
    await expect(dialog.getByRole("textbox", { name: "Bio" })).toHaveValue("Band and bad puns.");
    // Back to the saved text: nothing to save.
    await dialog.getByRole("textbox", { name: "Bio" }).fill("Trying to make senior year unforgettable ✨");
    await expect(save).toBeDisabled();
});

test("a bio the rules hid opens with the hidden text and the server's notice", async ({ page }) => {
    await signInToProfile(page, async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const original = DemoAPI.prototype.getProfile;
        DemoAPI.prototype.getProfile = async function (userId) {
            const profile = await original.call(this, userId);
            if (userId && userId !== "demo-user") return profile;
            return { ...profile, bio: null, bio_review: { state: "hidden", categories: ["personal_info"], message: "Server notice text.", hidden_bio: "Old hidden bio" } };
        };
    });
    await page.locator("[data-edit-bio]").click();
    const dialog = page.getByRole("dialog", { name: "Bio" });
    await expect(dialog.getByRole("textbox", { name: "Bio" })).toHaveValue("Old hidden bio");
    await expect(dialog.locator("#bioReviewNotice")).toHaveText("Server notice text.");
    await expect(dialog.getByRole("button", { name: "Save Bio" })).toBeEnabled();
});

test("a bio with no review shows no notice", async ({ page }) => {
    await signInToProfile(page);
    await page.locator("[data-edit-bio]").click();
    await expect(page.locator("#bioReviewNotice")).toBeHidden();
});

function reviewPatch(review) {
    return `(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const original = DemoAPI.prototype.getProfile;
        DemoAPI.prototype.getProfile = async function (userId) {
            const profile = await original.call(this, userId);
            if (userId && userId !== "demo-user") return profile;
            return { ...profile, bio_review: ${JSON.stringify(review)} };
        };
    })()`;
}

test("a bio the rules asked to edit keeps the bio and shows the notice; a good save clears it", async ({ page }) => {
    await signInToProfile(page, reviewPatch({ state: "asked", categories: ["personal_info"], message: "Server asked-to-edit text.", hide_after: "2026-12-20T00:00:00Z" }));
    await page.locator("[data-edit-bio]").click();
    const dialog = page.getByRole("dialog", { name: "Bio" });
    await expect(dialog.getByRole("textbox", { name: "Bio" })).toHaveValue("Trying to make senior year unforgettable ✨");
    await expect(dialog.locator("#bioReviewNotice")).toHaveText("Server asked-to-edit text.");
    // Nothing changed yet: Save waits, as on the iPhone.
    await expect(dialog.getByRole("button", { name: "Save Bio" })).toBeDisabled();
    await dialog.getByRole("textbox", { name: "Bio" }).fill("Band and bad puns.");
    await dialog.getByRole("button", { name: "Save Bio" }).click();
    await expect(dialog).toBeHidden();
    // The saved profile has no review: the next open shows no notice.
    await page.locator("[data-edit-bio]").click();
    await expect(page.locator("#bioReviewNotice")).toBeHidden();
    await expect(page.locator("#bioReviewNotice")).toHaveText("");
});

test("typing while a save runs never sends a second save", async ({ page }) => {
    await signInToProfile(page, `(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.bioSaves = 0;
        DemoAPI.prototype.updateBio = function (_userId, bio) {
            window.bioSaves += 1;
            return new Promise((resolve) => { window.finishBioSave = () => { this.profile.bio = bio; resolve({ ...this.profile }); }; });
        };
    })()`);
    await page.locator("[data-edit-bio]").click();
    const dialog = page.getByRole("dialog", { name: "Bio" });
    const field = dialog.getByRole("textbox", { name: "Bio" });
    await field.fill("First draft.");
    await dialog.locator("#saveBioButton").click();
    await expect(dialog.locator("#saveBioButton")).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await field.pressSequentially(" More");
    await expect(dialog.locator("#saveBioButton")).toBeDisabled();
    await dialog.locator("#saveBioButton").click({ force: true });
    await page.evaluate(() => document.querySelector("#bioForm").requestSubmit());
    expect(await page.evaluate(() => window.bioSaves)).toBe(1);
    await page.evaluate(() => window.finishBioSave());
    await expect(dialog).toBeHidden();
    expect(await page.evaluate(() => window.bioSaves)).toBe(1);
});

for (const [status, detail, shown] of [
    // A server sentence is shown as written, on both apps.
    [429, "You've changed your bio too often. Try again tomorrow.", "You've changed your bio too often. Try again tomorrow."],
    [401, "Please sign in again.", "Please sign in again."],
    // No sentence: the web's app-wide line for the status (user-message.js);
    // the iPhone's differ (UserFacingError.swift:53-56), see the PR.
    [429, null, "Too many requests. Please try again shortly."],
    [401, null, "Your session expired. Sign in again to continue."],
]) {
    test(`a ${status} refusal ${detail ? "with" : "without"} a server sentence says "${shown}" and keeps the draft`, async ({ page }) => {
        await signInToProfile(page, `(async () => {
            const { DemoAPI } = await import("/app/demo-api.js");
            const { APIError } = await import("/app/api.js");
            DemoAPI.prototype.updateBio = async () => { throw new APIError(${JSON.stringify(detail || `Request failed (${status})`)}, ${status}, ${JSON.stringify(detail)}); };
        })()`);
        await page.locator("[data-edit-bio]").click();
        const dialog = page.getByRole("dialog", { name: "Bio" });
        await dialog.getByRole("textbox", { name: "Bio" }).fill("Band and bad puns.");
        await dialog.getByRole("button", { name: "Save Bio" }).click();
        await expect(dialog.locator("#bioEditStatus")).toHaveText(shown);
        await expect(dialog.getByRole("textbox", { name: "Bio" })).toHaveValue("Band and bad puns.");
        await expect(dialog.getByRole("button", { name: "Save Bio" })).toBeEnabled();
    });
}
