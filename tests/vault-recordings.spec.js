import { expect, test } from "@playwright/test";

// A long recording is saved as several Memories items; the iPhone shows one
// (VaultItem.collapsingRecordings). Fixture: ?vaultrecording=1 in app/vault/demo.js.
async function openMemories(page) {
    await page.route("**/assets/demo.mp4*", (route) => route.fulfill({ path: "tests/fixtures/view-once.mp4", contentType: "video/mp4" }));
    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto("/app/?demo=1&signin=1&vaultrecording=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    const entry = page.locator("#memoriesEntry").getByRole("button", { name: /^Memories/ });
    await expect(entry).toContainText("44 saved");
    await entry.click();
    return page.getByRole("dialog", { name: /^(Memories|Vault)$/ });
}

for (const theme of ["light", "dark"]) test(`a recording saved in parts is one Memory, played through and deleted whole, ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    const screen = await openMemories(page);
    const recording = screen.locator('[data-vault-open^="vault-demo-003"]');
    await expect(recording).toHaveCount(1);
    await expect(recording).toContainText("0:39");
    await page.screenshot({ path: `artifacts/leftovers/2-memories-recording-${theme}.png` });

    await recording.click();
    const viewer = page.getByRole("dialog", { name: "Memory viewer" });
    const video = viewer.locator('[data-vault-page^="vault-demo-003"] video');
    for (const part of [1, 2, 3, 1]) {
        await expect(video).toHaveAttribute("src", new RegExp(`part=${part}$`));
        await video.evaluate((element) => element.dispatchEvent(new Event("ended")));
    }

    await viewer.getByRole("button", { name: "Delete from Memories" }).click();
    await page.getByRole("dialog", { name: "Delete from Memories?" }).getByRole("button", { name: "Delete" }).click();
    await expect(video).toHaveCount(0);
    await viewer.getByRole("button", { name: "Close" }).click();
    await expect(recording).toHaveCount(0);
    await screen.getByRole("button", { name: "Close" }).click();
    await expect(page.locator("#memoriesEntry")).toContainText("43 saved");
});
