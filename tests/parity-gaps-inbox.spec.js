import { expect, test } from "@playwright/test";

// The Inbox, a poll's page and the God Mode paywall, held to the iPhone's layout and words.

async function signIn(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("#feedList [data-feed-detail]").first()).toBeVisible();
}

test.describe("poll page", () => {
    test.use({ viewport: { width: 390, height: 664 }, reducedMotion: "reduce" });

    const open = async (page, id) => {
        await signIn(page, "&nominations=1");
        if (id === "9010") await page.locator('.segment[data-feed="school"]').click();
        await page.locator(`[data-feed-detail="${id}"] .feed-question`).click();
        await page.evaluate(() => document.fonts.ready);
        return page.locator("#feedDetailDialog");
    };
    const top = async (locator) => (await locator.boundingBox()).y;

    // QuestionDetailView.pollPage: the question sits above the scroll.
    test("the question and who asked it stay put while the poll scrolls", async ({ page }) => {
        const detail = await open(page, "9001");
        const question = detail.locator(".feed-detail-prompt");
        const art = detail.locator(".feed-detail-art");
        await expect(question).toBeInViewport({ ratio: 1 });
        const [questionTop, artTop] = [await top(question), await top(art)];
        await detail.getByRole("button", { name: "Send poll" }).scrollIntoViewIfNeeded();
        await expect(detail.getByRole("button", { name: "Send poll" })).toBeInViewport({ ratio: 1 });
        expect(await top(art)).toBeLessThan(artTop - 40);
        expect(await top(question)).toBeCloseTo(questionTop, 0);
        await expect(question).toBeInViewport({ ratio: 1 });
        // The next poll opens at its top.
        await detail.getByRole("button", { name: "Back" }).click();
        await page.locator('[data-feed-detail="9001"] .feed-question').click();
        await expect.poll(() => top(art)).toBeCloseTo(artTop, 0);
    });

    test("a nomination's question scrolls with its card", async ({ page }) => {
        const detail = await open(page, "9010");
        const question = detail.locator(".feed-detail-prompt");
        const questionTop = await top(question);
        await detail.getByRole("button", { name: "Send poll" }).scrollIntoViewIfNeeded();
        expect(await top(question)).toBeLessThan(questionTop - 40);
    });

    test("very large text leaves half the page to the poll", async ({ page }) => {
        const detail = await open(page, "9001");
        await detail.locator(".feed-detail-prompt > h3").evaluate((node) => { node.style.fontSize = "120px"; });
        const share = detail.getByRole("button", { name: "Share poll to Snapchat" });
        await share.scrollIntoViewIfNeeded();
        await expect(share).toBeInViewport({ ratio: 1 });
    });
});
