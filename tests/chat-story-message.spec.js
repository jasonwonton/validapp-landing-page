import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// A Story shared into a chat asks the Stories view first (iOS opens it in the
// Story viewer at that person's run): `valid:open-story-message`, cancelable.
// Cancelled, the chat's media viewer stays shut; not, it opens as before.
async function sharedStoryRoom(page) {
    await page.goto("/app/?demo=1&signin=1&stories=1");
    await page.evaluate(async module => {
        const { DemoAPI } = await import(module);
        const send = DemoAPI.prototype.recordStoryViews;
        window.viewBatches = [];
        DemoAPI.prototype.recordStoryViews = function (owner, ids) {
            window.viewBatches.push(ids);
            return send.call(this, owner, ids);
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("region", { name: "Stories" })).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Noah Williams's Story, new" }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await viewer.getByRole("button", { name: "Send Story" }).click();
    const share = page.getByRole("dialog", { name: "Share Story" });
    await share.getByRole("checkbox", { name: /Maya Chen/ }).check();
    await share.getByRole("button", { name: "Send to Maya Chen" }).click();
    await expect(share).toBeHidden();
    await viewer.getByRole("button", { name: "Close Story" }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Maya Chen/ }).first().click();
    await expect(page.getByText(/Shared Story/)).toBeVisible();
    return page.locator(".chat-message").filter({ hasText: "Shared Story" }).locator("[data-open-media], .chat-media-box, img").first();
}

test("a shared Story asks the Stories view first; cancelled, the chat viewer stays shut", async ({ page }, testInfo) => {
    const media = await sharedStoryRoom(page);
    await page.evaluate(() => {
        window.storyMessages = [];
        window.addEventListener("valid:open-story-message", (event) => { window.storyMessages.push(event.detail.message.kind); event.preventDefault(); });
    });
    await media.click();
    await expect.poll(() => page.evaluate(() => window.storyMessages)).toEqual(["story"]);
    await expect(page.locator("[data-chat-media-viewer]")).not.toHaveAttribute("open", "");
    await expect(page.getByRole("dialog", { name: "Story viewer" }).getByRole("img", { name: /Story/ })).toBeVisible();
    expect(await page.evaluate(() => window.viewBatches)).toEqual([["story-noah"]]);
    if (testInfo.project.name === "android") {
        for (const colorScheme of ["light", "dark"]) {
            await page.emulateMedia({ colorScheme });
            await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
            await page.screenshot({ path: testInfo.outputPath(`chat-story-${colorScheme}.png`) });
        }
    }
});

test("with nobody listening, the shared Story opens in today's viewer", async ({ page }) => {
    // Register before the app to simulate a build without a Stories listener.
    await page.addInitScript(() => window.addEventListener("valid:open-story-message",
        event => event.stopImmediatePropagation(), { once: true }));
    const media = await sharedStoryRoom(page);
    await media.click();
    await expect(page.locator("[data-chat-media-viewer]")).toHaveAttribute("open", "");
});

test("a shared Story says whose it is; an expired one says it is gone", async ({ page }) => {
    await sharedStoryRoom(page);
    const row = page.locator(".chat-message").filter({ hasText: "Shared Story" });
    await expect(row).toContainText("Noah");
    await expect(row).toContainText("View Story");
    await page.goBack();
    await page.evaluate(async (module) => {
        const { DemoAPI } = await import(module);
        const read = DemoAPI.prototype.getChatMessages;
        DemoAPI.prototype.getChatMessages = async function (...args) {
            const answer = await read.apply(this, args);
            for (const item of answer.items) if (item.kind === "story") item.story_expires_at = "2020-01-01T00:00:00Z";
            return answer;
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /Maya Chen/ }).first().click();
    await expect(page.getByText("Story unavailable")).toBeVisible();
    await expect(page.getByText("It expired or was removed")).toBeVisible();
    await expect(page.locator(".chat-message [data-open-chat-media-message]")).toHaveCount(0);
});
