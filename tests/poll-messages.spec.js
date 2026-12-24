import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// The Messages button at the end of a poll's share row (QuestionDetailShareRow,
// SocialShareRowLayout): `enable_share_on_imessage`, phones only, and what Send does.

const row = (page) => page.locator("#feedDetailDialog .detail-share-row");
const messages = (page) => row(page).getByRole("button", { name: "Share poll to Messages" });
const send = (page) => page.locator("#feedDetailDialog .detail-send-button");
const shown = (page) => row(page).locator("button:visible").evaluateAll((buttons) => buttons.map((button) => [
    button.getAttribute("aria-label").replace("Share poll to ", ""), button.classList.contains("expanded")]));

async function openPoll(page, query = "") {
    await page.addInitScript(() => {
        window.shares = [];
        Object.defineProperty(navigator, "share", { configurable: true, value: async (data) => { shares.push(data); } });
    });
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.locator('[data-feed-detail="9001"]').click();
    await expect(row(page)).toBeVisible();
}

test.describe("on a phone", () => {
    test.skip(({ isMobile }) => !isMobile, "phones only");

    test("Messages is the last icon and shares the poll's link alone, as Send does", async ({ page }) => {
        await openPoll(page);
        expect(await shown(page)).toEqual([["Snapchat", true], ["Instagram", false], ["TikTok", false], ["Messages", false]]);
        await messages(page).click();
        await expect.poll(() => page.evaluate(() => shares.length)).toBe(1);
        await expect(send(page)).toBeEnabled();
        await send(page).click();
        await expect.poll(() => page.evaluate(() => shares.length)).toBe(2);
        const link = { url: "https://validapp.lol/poll/demo-9001" };
        expect(await page.evaluate(() => shares)).toEqual([link, link]);
    });

    test("one link at a time between Messages and Send", async ({ page }) => {
        await openPoll(page);
        await page.evaluate(async (path) => {
            const { DemoAPI } = await import(path);
            const create = DemoAPI.prototype.createFeedShareLink;
            DemoAPI.prototype.createFeedShareLink = async function (...args) {
                await new Promise((resolve) => { window.finishLink = resolve; });
                return create.apply(this, args);
            };
        }, modulePath("demo-api.js"));
        await messages(page).click();
        await expect(messages(page)).toBeDisabled();
        await expect(send(page)).toBeDisabled();
        await page.evaluate(() => finishLink());
        await expect(messages(page)).toBeEnabled();
        await expect(send(page)).toBeEnabled();
        expect(await page.evaluate(() => shares.length)).toBe(1);
    });

    test("without Snapchat, Instagram is the wide button and Messages stays last", async ({ page }) => {
        await openPoll(page, "&snapchatshare=0");
        expect(await shown(page)).toEqual([["Instagram", true], ["TikTok", false], ["Messages", false]]);
    });

    test("switched off, the row is as it was", async ({ page }) => {
        await openPoll(page, "&imessageshare=0");
        expect(await shown(page)).toEqual([["Snapchat", true], ["Instagram", false], ["TikTok", false]]);
        await expect(row(page).locator(".snapchat")).toHaveText("Share on Snapchat");
        await openPoll(page, "&imessageshare=0&snapchatshare=0");
        expect(await shown(page)).toEqual([["Instagram", true], ["TikTok", true]]);
    });

    // ShareButtonLabel: the longest words that fit, or the logo alone.
    for (const [width, label] of [[320, ""], [360, "Snapchat"], [390, "Snapchat"], [440, "Share on Snapchat"]]) test(`the row fits ${width}px without clipped words`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await openPoll(page);
        await page.evaluate(() => document.fonts.ready.then(() => true));
        // Offsets, not boxes: the page may still be sliding in.
        const box = await row(page).evaluate((node) => {
            const words = node.querySelector(".snapchat > span"), icon = node.querySelector(".messages");
            return {
                fits: node.scrollWidth <= node.clientWidth, clipped: words.scrollWidth > words.clientWidth,
                text: getComputedStyle(words).display === "none" ? "" : words.innerText,
                icon: [icon.offsetWidth, icon.offsetHeight], atEnd: icon.offsetLeft + icon.offsetWidth === node.offsetLeft + node.offsetWidth,
            };
        });
        expect(box).toEqual({ fits: true, clipped: false, text: label, icon: [58, 58], atEnd: true });
    });
});

test("a computer has no Messages button", async ({ page, isMobile }) => {
    test.skip(isMobile, "computers only");
    await openPoll(page);
    expect(await shown(page)).toEqual([["Snapchat", true], ["Instagram", false], ["TikTok", false]]);
});
