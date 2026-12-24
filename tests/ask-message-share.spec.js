// An Ask Me message can be shared before it is answered (iOS
// AnonymousQuestionDetailView's share bar, AskInboxModel.shareStory).
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const TIP = "On Snapchat or Instagram, paste your link on the Story so friends can reply.";
const screen = (page) => page.locator("#anonymousQuestionDialog");
const share = (page, name) => screen(page).getByRole("button", { name: `Share answer to ${name}` });
const log = (page) => page.evaluate(() => window.asked);
/** What the picture shows where a reply's card goes, and where the Link sticker's slot goes. */
const card = (page) => page.evaluate(() => window.sharedCard);

async function openMessage(page, { access = "allowed", save = "ok", holdLink = false } = {}) {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async ({ path, access, save, holdLink }) => {
        const { DemoAPI } = await import(path);
        const asked = window.asked = { copied: [], links: [], saved: [], events: [] };
        const api = DemoAPI.prototype, answer = api.answerAnonymousQuestion;
        api.getAnonymousAskAccess = async () => ({ status: access });
        api.trackAskShare = async (_id, platform) => {
            asked.links.push(platform);
            if (holdLink) await new Promise((resolve) => { window.releaseLink = resolve; });
            return { share_url: `https://validapp.lol/a/tracked-${platform}` };
        };
        api.answerAnonymousQuestion = async function (...args) {
            if (save === "fails") throw new Error("Offline");
            asked.saved.push(args[2]);
            return answer.apply(this, args);
        };
        api.recordAnonymousReplyShare = async (_id, _question, body) => { asked.events.push([body.platform, body.event_stage, body.client_event_id]); };
        // Like Safari and Chrome: the write takes a promise for the text.
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
            writeText: async (text) => { asked.copied.push(text); },
            write: async ([item]) => { asked.copied.push(await (await item.getType("text/plain")).text()); },
        } });
        window.ClipboardItem = class { constructor(items) { this.items = items; } getType(type) { return this.items[type]; } };
        navigator.canShare = () => true;
        navigator.share = async ({ files }) => {
            const bitmap = await createImageBitmap(files[0]);
            const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
            context.drawImage(bitmap, 0, 0);
            const color = (x, y) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)].join();
            window.sharedCard = { size: [bitmap.width, bitmap.height], reply: color(100, 900), slot: color(300, 1210) };
            asked.shared = (asked.shared || 0) + 1;
        };
    }, { path: modulePath("demo-api.js"), access, save, holdLink });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.locator('[data-anonymous-question="ask-demo-1"]').click();
    await expect(screen(page)).toBeVisible();
}

const PEACH = "255,177,94";
const BLACK = "0,0,0";

for (const colorScheme of ["light", "dark"]) test(`a message offers its three Stories and the link before a reply, ${colorScheme}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await page.emulateMedia({ colorScheme });
    await openMessage(page);
    for (const name of ["Snapchat", "Instagram", "TikTok"]) {
        await expect(share(page, name)).toBeInViewport({ ratio: 1 });
        await expect(share(page, name)).toBeEnabled();
    }
    await expect(screen(page).getByText(TIP)).toBeVisible();
    await expect(screen(page).getByRole("button", { name: "Copy my Ask Me link" })).toBeVisible();
    await expect(screen(page).getByPlaceholder("Type your answer, or share straight to your Story…")).toBeVisible();
    await expect(screen(page).getByText("Share your reply")).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath(`ask-message-${colorScheme}.png`), scale: "css", animations: "disabled" });
});

test("Instagram takes the question alone, with this Story's own link copied", async ({ page }) => {
    await openMessage(page);
    await share(page, "Instagram").click();
    await expect(screen(page).getByText("Link copied — go back to Instagram and paste it as a Link Sticker.")).toBeVisible();
    await expect(screen(page).getByText(TIP)).toBeHidden();
    // Nothing is saved, and only a saved reply's shares are counted.
    expect(await log(page)).toEqual({ copied: ["https://validapp.lol/a/tracked-instagram"], links: ["instagram"], saved: [], events: [], shared: 1 });
    const picture = await card(page);
    expect(picture.size).toEqual([900, 1600]);
    expect(picture.reply).not.toBe(PEACH);
    expect(picture.slot).toBe(BLACK);
    // The copy button gives the same Story's link again.
    await screen(page).getByRole("button", { name: "Copy my Ask Me link" }).click();
    await expect.poll(async () => (await log(page)).copied).toHaveLength(2);
    expect((await log(page)).copied[1]).toBe("https://validapp.lol/a/tracked-instagram");
});

test("Snapchat saves what you typed, shares it, then shows the posting steps", async ({ page }) => {
    await openMessage(page);
    await screen(page).getByLabel("Your reply").fill("  Finishing   the book ");
    await share(page, "Snapchat").click();
    const steps = page.locator("#askStoryInstructionsDialog");
    await expect(steps).toBeVisible();
    await expect(steps).toContainText("Add your link to the story");
    await expect(steps).toContainText("Open Snapchat");
    await steps.getByRole("button", { name: "Done" }).click();
    await expect(screen(page).getByText("Your Ask Me link is copied — paste it as a Link Sticker.")).toBeVisible();
    const { saved, copied, events } = await log(page);
    expect(saved).toEqual(["Finishing the book"]);
    expect(copied).toEqual(["https://validapp.lol/a/tracked-snapchat"]);
    expect(events.map(([platform, stage]) => [platform, stage])).toEqual([["snapchat", "tapped"], ["snapchat", "handoff_succeeded"]]);
    expect(events[0][2]).toBe(events[1][2]);
    expect(await card(page)).toMatchObject({ reply: PEACH, slot: BLACK });
});

test("TikTok's picture has no link slot, and no link is made or copied", async ({ page }) => {
    await openMessage(page);
    await share(page, "TikTok").click();
    await expect.poll(async () => (await log(page)).shared).toBe(1);
    await expect(screen(page).getByText(TIP)).toBeVisible();
    expect(await log(page)).toMatchObject({ copied: [], links: [] });
    expect((await card(page)).slot).not.toBe(BLACK);
});

test("Copy my Ask Me link says so for two seconds", async ({ page }) => {
    await openMessage(page);
    await screen(page).getByRole("button", { name: "Copy my Ask Me link" }).click();
    await expect(screen(page).getByRole("button", { name: "Ask Me link copied!" })).toBeVisible();
    await expect(screen(page).getByText("Your Ask Me link is copied — paste it as a Link Sticker.")).toBeVisible();
    await expect(screen(page).getByRole("button", { name: "Copy my Ask Me link" })).toBeVisible({ timeout: 4000 });
    const { copied, links } = await log(page);
    expect(copied).toHaveLength(1);
    expect(copied[0]).toMatch(/^https:\/\/validapp\.lol\//);
    expect(links).toEqual([]);
    // Another message starts over.
    await screen(page).getByRole("button", { name: "Done" }).click();
    await page.locator('[data-anonymous-question="ask-demo-2"]').click();
    await expect(screen(page).getByText(TIP)).toBeVisible();
});

test("a reply that can't be saved is neither shared nor linked", async ({ page }) => {
    await openMessage(page, { save: "fails" });
    await screen(page).getByLabel("Your reply").fill("Finishing the book");
    await share(page, "Instagram").click();
    await expect(page.locator("#anonymousAnswerStatus")).not.toBeEmpty();
    await expect(share(page, "Instagram")).toBeEnabled();
    await expect(screen(page).getByRole("button", { name: "Send reply" })).toBeEnabled();
    expect(await log(page)).toEqual({ copied: [], links: [], saved: [], events: [] });
});

test("leaving the message while its link is made copies and shares nothing", async ({ page }) => {
    await openMessage(page, { holdLink: true });
    await share(page, "Instagram").click();
    await page.waitForFunction(() => !!window.releaseLink);
    await screen(page).getByRole("button", { name: "Done" }).click();
    await page.evaluate(() => window.releaseLink());
    await page.waitForTimeout(300);
    expect(await log(page)).toEqual({ copied: [], links: ["instagram"], saved: [], events: [] });
});

test("a paused account has no way to share or copy", async ({ page }) => {
    await openMessage(page, { access: "suspended" });
    await expect(screen(page).getByText("Ask Me access paused")).toBeVisible();
    await expect(screen(page).locator("[data-share-anonymous]:visible")).toHaveCount(0);
    await expect(screen(page).getByRole("button", { name: "Copy my Ask Me link" })).toBeHidden();
});
