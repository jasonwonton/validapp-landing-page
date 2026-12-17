import { expect, test } from "@playwright/test";

// A Story shared into a chat asks the Stories view first (iOS opens it in the
// Story viewer at that person's run): `valid:open-story-message`, cancelable.
// Cancelled, the chat's media viewer stays shut; not, it opens as before.
async function sharedStoryRoom(page) {
    await page.goto("/app/?demo=1&signin=1&stories=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("region", { name: "Stories" })).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await viewer.getByRole("button", { name: "Send Story" }).click();
    const share = page.getByRole("dialog", { name: "Share Story" });
    await share.getByRole("checkbox", { name: /Maya Chen/ }).check();
    await share.getByRole("button", { name: "Send Story" }).click();
    await expect(share).toBeHidden();
    await viewer.getByRole("button", { name: "Close Story" }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Maya Chen/ }).first().click();
    await expect(page.getByText(/Shared Story/)).toBeVisible();
    return page.locator(".chat-message").filter({ hasText: "Shared Story" }).locator("[data-open-media], .chat-media-box, img").first();
}

test("a shared Story asks the Stories view first; cancelled, the chat viewer stays shut", async ({ page }) => {
    const media = await sharedStoryRoom(page);
    await page.evaluate(() => {
        window.storyMessages = [];
        window.addEventListener("valid:open-story-message", (event) => { window.storyMessages.push(event.detail.message.kind); event.preventDefault(); });
    });
    await media.click();
    await expect.poll(() => page.evaluate(() => window.storyMessages)).toEqual(["story"]);
    await expect(page.locator("[data-chat-media-viewer]")).not.toHaveAttribute("open", "");
});

test("with nobody listening, the shared Story opens in today's viewer", async ({ page }) => {
    const media = await sharedStoryRoom(page);
    await media.click();
    await expect(page.locator("[data-chat-media-viewer]")).toHaveAttribute("open", "");
});
