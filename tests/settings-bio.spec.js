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
