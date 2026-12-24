import { expect, test } from "@playwright/test";

// Naming your own sound on its page (SoundPageScreen.swift, SoundPageModel.rename).
const MINE = "e1000000-0000-4000-8000-000000000004";
const THEIRS = "e1000000-0000-4000-8000-000000000001";

async function openSound(page, id) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&foryoudiscover=on");
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    await page.evaluate((sound) => void window.__validForYou.openSound(sound), id);
    const screen = page.locator(".fy-sound-screen:not(.hidden)");
    await expect(screen.getByRole("button", { name: "Save sound" })).toBeVisible();
    return screen;
}
const renames = (page) => page.evaluate(() => window.__validForYou.debug().requests.filter((item) => item.method === "PATCH" && item.path.includes("/sounds/")));

test("an unnamed sound of yours can be named, then renamed", async ({ page }) => {
    const screen = await openSound(page, MINE);
    await expect(screen.getByRole("heading", { name: "original sound" })).toBeVisible();
    await screen.getByRole("button", { name: "Name your sound" }).click();
    let sheet = page.getByRole("dialog", { name: "Name your sound" });
    await expect(sheet.getByText("It shows wherever your sound is used, and people can search for it.")).toBeVisible();
    const field = sheet.getByRole("textbox", { name: "Sound name" });
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("");
    // Nothing to save until there is a name.
    await expect(sheet.getByRole("button", { name: "Save" })).toBeDisabled();
    await field.fill("   ");
    await expect(sheet.getByRole("button", { name: "Save" })).toBeDisabled();
    await field.fill("  porch   light ");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(screen.getByRole("heading", { name: "porch light", exact: true })).toBeVisible();
    await expect(screen.getByRole("button", { name: "Name your sound", exact: true })).toHaveCount(0);

    await screen.getByRole("button", { name: "Rename your sound" }).click();
    sheet = page.getByRole("dialog", { name: "Rename your sound" });
    await expect(sheet.getByRole("textbox", { name: "Sound name" })).toHaveValue("porch light");
    await sheet.getByRole("textbox", { name: "Sound name" }).fill("back porch");
    await page.keyboard.press("Enter");
    await expect(screen.getByRole("heading", { name: "back porch", exact: true })).toBeVisible();
    expect(await renames(page)).toHaveLength(2);
});

test("a name stops at 40 characters", async ({ page }) => {
    const screen = await openSound(page, MINE);
    await screen.getByRole("button", { name: "Name your sound" }).click();
    const field = page.getByRole("textbox", { name: "Sound name" });
    await field.pressSequentially("a".repeat(45));
    await expect(field).toHaveValue("a".repeat(40));
});

test("Cancel keeps the old name and asks the server nothing", async ({ page }) => {
    const screen = await openSound(page, MINE);
    await screen.getByRole("button", { name: "Name your sound" }).click();
    await page.getByRole("textbox", { name: "Sound name" }).fill("porch light");
    await page.getByRole("dialog", { name: "Name your sound" }).getByRole("button", { name: "Cancel" }).click();
    await expect(screen.getByRole("button", { name: "Name your sound" })).toBeVisible();
    await expect(screen.getByRole("heading", { name: "original sound" })).toBeVisible();
    expect(await renames(page)).toHaveLength(0);
});

test("a name the server refuses says why and changes nothing", async ({ page }) => {
    const screen = await openSound(page, MINE);
    await screen.getByRole("button", { name: "Name your sound" }).click();
    await page.getByRole("textbox", { name: "Sound name" }).fill("refused words");
    await page.getByRole("dialog", { name: "Name your sound" }).getByRole("button", { name: "Save" }).click();
    const alert = page.locator("dialog.ui-sheet[open]", { has: page.getByRole("heading", { name: "Sound", exact: true }) });
    await expect(alert.getByText("Try a different name.")).toBeVisible();
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(screen.getByRole("heading", { name: "original sound" })).toBeVisible();
    await expect(screen.getByRole("button", { name: "Name your sound" })).toBeVisible();
});

test("nobody else's sound can be named", async ({ page }) => {
    const screen = await openSound(page, THEIRS);
    await expect(screen.getByRole("heading", { name: "late night keys" })).toBeVisible();
    await expect(screen.getByRole("button", { name: /your sound/ })).toHaveCount(0);
});
