import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// The Inbox's Ask Me card (app/asks/picture-card.js, inbox-card.js), its
// picture full screen (story-picture.js) and the Ask Me settings wording,
// against the demo. iOS: Views/Ask/AskMePictureCard.swift,
// Views/Ask/AskStoryPicturePreview.swift, Views/Ask/AskLinkInboxRow.swift.

async function signIn(page, extra = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${extra}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("#feedPanel")).toBeVisible();
}
const card = (page) => page.locator("[data-ask-card]");

async function openAskMe(page, extra = "") {
    await signIn(page, extra);
    await page.locator('[data-inbox-filter="ask_me"]').click();
    await expect(card(page)).toBeVisible();
    return card(page);
}

/** An account nobody has sent anything to; `hold` keeps the polls loading until window.__loadPolls(). */
async function signInEmpty(page, { hold = false } = {}) {
    await page.goto("/app/?demo=1&signin=1&recap=off&asks=empty");
    await page.evaluate(async ({ path, hold }) => {
        const { DemoAPI } = await import(path);
        const polls = new Promise((resolve) => { window.__loadPolls = () => resolve([]); });
        if (!hold) window.__loadPolls();
        DemoAPI.prototype.getPersonalFeed = () => polls;
        DemoAPI.prototype.getTbhOverview = async () => ({ pending: { items: [] }, inbox: { items: [] }, sent: { items: [] }, school_feed: { items: [] } });
    }, { path: modulePath("demo-api.js"), hold });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("#feedPanel")).toBeVisible();
}

test("All with something in it is only what people sent: no card", async ({ page }) => {
    await signIn(page);
    await expect(page.locator("#feedList [data-anonymous-question]")).toHaveCount(2);
    await expect(page.locator("#feedList [data-feed-detail]").first()).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    // Ask Me shows it; All and Polls hide it again.
    for (const [filter, shown] of [["ask_me", true], ["all", false], ["ask_me", true], ["polls", false]]) {
        await page.locator(`[data-inbox-filter="${filter}"]`).click();
        await expect(card(page)).toBeVisible({ visible: shown });
    }
});

test("an empty All offers the card above Nothing in your Inbox yet, with neither Received | Sent nor Ask a classmate", async ({ page }) => {
    await signInEmpty(page);
    const askCard = card(page);
    await expect(askCard).toBeVisible();
    await expect(page.locator(".feed-empty-state strong")).toHaveText("Nothing in your Inbox yet");
    expect((await askCard.boundingBox()).y).toBeLessThan((await page.locator(".feed-empty-state").boundingBox()).y);
    await expect(askCard.getByRole("button", { name: "Instagram Story" })).toBeEnabled();
    await expect(askCard.getByRole("group", { name: "Ask Me messages" })).toHaveCount(0);
    await expect(askCard.getByRole("button", { name: "Ask classmates" })).toHaveCount(0);
});

test("All shows no card while it is still loading", async ({ page }) => {
    await signInEmpty(page, { hold: true });
    await expect.poll(() => page.evaluate(() => (window.__asksDemoRequests || []).some((line) => line.includes("/anonymous-inbox?")))).toBe(true);
    await page.waitForTimeout(300);
    await expect(card(page)).toHaveCount(0);
    await page.evaluate(() => window.__loadPolls());
    await expect(card(page)).toBeVisible();
});

test("on the Ask Me filter: the picture, link, settings, switch, Switch prompt, both Stories, then Received | Sent and Ask a classmate", async ({ page }) => {
    const askCard = await openAskMe(page);
    await expect(askCard.getByRole("heading", { name: "Ask Me" })).toBeVisible();
    await expect(askCard).toContainText("On · people with your link can ask you anything, anonymously");
    await expect(askCard.getByRole("switch", { name: "Ask Me" })).toHaveAttribute("aria-checked", "true");
    for (const name of ["Copy link", "Ask Me settings", "Switch prompt", "Instagram Story", "Snapchat Story", "Ask classmates"]) {
        await expect(askCard.getByRole("button", { name, exact: true })).toBeEnabled();
    }
    await expect(askCard.getByRole("group", { name: "Ask Me messages" })).toBeVisible();
    await expect(page.locator("#personalInboxDescription")).toBeHidden();
    const picture = askCard.locator("[data-ask-preview]");
    await expect(picture.locator("canvas")).toBeVisible();
    // The picture is on the left of the buttons.
    expect((await picture.boundingBox()).x).toBeLessThan((await askCard.getByRole("button", { name: "Switch prompt" }).boundingBox()).x);
    await expect(picture).toHaveAccessibleName("send me anonymous messages");
    await askCard.getByRole("button", { name: "Switch prompt" }).click();
    await expect(picture).toHaveAccessibleName("be honest, first impression of me?");
    await askCard.getByRole("button", { name: "Sent", exact: true }).click();
    await expect(page.locator("#feedList [data-ask-sent-row]")).toHaveCount(1);
    await expect(picture.locator("canvas")).toBeVisible();
});

test("the picture opens full screen; Switch and a Story work there; Back returns to the same place in the list", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    const askCard = await openAskMe(page, "&asks=paged");
    await askCard.getByRole("button", { name: "Sent", exact: true }).click();
    await page.evaluate(() => { window.scrollTo(0, 150); navigator.canShare = () => false; });
    const place = await page.evaluate(() => window.scrollY);
    expect(place).toBeGreaterThan(50);
    await askCard.locator("[data-ask-preview]").click();
    const full = page.locator("#askStoryPictureScreen");
    await expect(full).toBeVisible();
    await expect(full.locator("canvas")).toBeVisible();
    await full.getByRole("button", { name: "Switch", exact: true }).click();
    await expect(full).toHaveAttribute("aria-label", "be honest, first impression of me?");
    await expect(askCard.locator("[data-ask-preview]")).toHaveAccessibleName("be honest, first impression of me?");
    const download = page.waitForEvent("download");
    await full.getByRole("button", { name: "Snapchat Story" }).click();
    expect((await download).suggestedFilename()).toBe("valid-ask-snapchat.png");
    const steps = page.locator("#askStoryInstructionsDialog");
    await expect(steps).toBeVisible();
    // Back closes the steps, then the picture.
    await page.goBack();
    await expect(steps).toBeHidden();
    await expect(full).toBeVisible();
    await page.goBack();
    await expect(full).toBeHidden();
    await expect(askCard).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(place);
});

test("the ✕, a tap on the picture and a drag down close it; a short drag does not", async ({ page }) => {
    const askCard = await openAskMe(page);
    const full = page.locator("#askStoryPictureScreen");
    const open = async () => {
        await askCard.locator("[data-ask-preview]").click();
        await expect(full).toBeVisible();
        // The zoom out of the card is over.
        await full.evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)));
    };
    const drag = async (distance) => {
        const box = await full.locator(".ask-picture-frame").boundingBox();
        const x = box.x + box.width / 2, y = box.y + box.height / 3;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y + distance / 2, { steps: 4 });
        await page.mouse.move(x, y + distance, { steps: 4 });
        await page.waitForTimeout(80);
        await page.mouse.move(x, y + distance);
        await page.mouse.up();
    };
    await open();
    await full.getByRole("button", { name: "Close" }).click();
    await expect(full).toBeHidden();
    await open();
    await full.locator(".ask-picture-art").click();
    await expect(full).toBeHidden();
    await open();
    await drag(40);
    await expect(full).toBeVisible();
    await drag(200);
    await expect(full).toBeHidden();
});

test("the switch turns the link off and on; Settings' card agrees", async ({ page }) => {
    const askCard = await openAskMe(page);
    const toggle = askCard.getByRole("switch", { name: "Ask Me" });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(askCard).toContainText("Off · turn it on to get anonymous questions from your link");
    await expect(askCard.getByRole("button", { name: "Copy link" })).toBeDisabled();
    await expect(askCard.locator("[data-ask-preview] canvas")).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    // The gear opens Settings' own card in a sheet, on.
    await askCard.getByRole("button", { name: "Ask Me settings" }).click();
    const sheet = page.locator("#askLinkSettingsScreen");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("switch", { name: "Allow private questions" })).toHaveAttribute("aria-checked", "true");
    await expect(sheet.locator(".share-platform-label")).toHaveText("Open On:");
    // Off from Settings: the Inbox card follows when the sheet closes.
    await sheet.getByRole("switch", { name: "Allow private questions" }).click();
    await expect(sheet.getByText("Turn this on when you are ready. You can switch it off again anytime.")).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    // Settings' card went home.
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await expect(page.locator("#profilePanel #askLinkSection")).toHaveCount(1);
});

test("the posted picture is a 1080 × 1920 PNG with the iPhone's words and the account's own link; the card's has no link", async ({ page }) => {
    // The picture is a canvas: keep what is written on each one.
    await page.addInitScript(() => {
        window.__written = [];
        const fillText = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
            window.__written.push(String(text));
            return fillText.call(this, text, ...rest);
        };
    });
    const askCard = await openAskMe(page);
    await expect(askCard.locator("[data-ask-preview] canvas")).toBeVisible();
    const card = await page.evaluate(() => { navigator.canShare = () => false; return window.__written.splice(0); });
    expect(card).toContain("paste your link sticker here");
    expect(card.join("|")).not.toMatch(/validapp\.lol|ADD LINK/);
    for (const [name, platform, words] of [["Instagram Story", "instagram", "paste your link sticker here"], ["Snapchat Story", "snapchat", "paste your link here"]]) {
        const waiting = page.waitForEvent("download");
        await askCard.getByRole("button", { name }).click();
        const download = await waiting;
        expect(download.suggestedFilename()).toBe(`valid-ask-${platform}.png`);
        const png = await readFile(await download.path());
        expect(png.subarray(1, 4).toString()).toBe("PNG");
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1920]);
        const written = await page.evaluate(() => window.__written.splice(0));
        // The plain link, never the tracked one that was copied.
        expect(written).toEqual(expect.arrayContaining([words, "validapp.lol/a/jules-demo"]));
        await expect(page.locator("#askStoryInstructionsDialog")).toBeVisible();
        await page.goBack();
        await expect(page.locator("#askStoryInstructionsDialog")).toBeHidden();
    }
});

test("a Story button while Ask Me is off turns it on first, then shares", async ({ page }) => {
    const askCard = await openAskMe(page);
    await page.evaluate(() => { navigator.canShare = () => false; });
    const toggle = askCard.getByRole("switch", { name: "Ask Me" });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    const download = page.waitForEvent("download");
    await askCard.getByRole("button", { name: "Instagram Story" }).click();
    expect((await download).suggestedFilename()).toBe("valid-ask-instagram.png");
    await expect(page.locator("#askStoryInstructionsDialog")).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
});

test("a switch that fails shows Couldn't update Ask Me and goes back", async ({ page }) => {
    const toggle = (await openAskMe(page, "&askcard=fail")).getByRole("switch", { name: "Ask Me" });
    await toggle.click();
    const alert = page.getByRole("dialog", { name: "Couldn't update Ask Me" });
    await expect(alert).toBeVisible();
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
});

test("restricted access: the switch and the Story buttons are off", async ({ page }) => {
    const askCard = await openAskMe(page, "&askrestriction=timeout");
    await expect(askCard.getByRole("switch", { name: "Ask Me" })).toBeDisabled();
    await expect(askCard.getByRole("button", { name: "Instagram Story" })).toBeDisabled();
});

test("no link read: no switch, the card and Ask a classmate still show", async ({ page }) => {
    const askCard = await openAskMe(page, "&askcard=nolink");
    await expect(askCard.getByRole("button", { name: "Ask classmates" })).toBeVisible();
    await expect(askCard.getByRole("switch")).toHaveCount(0);
});

test("a Story button runs the Story share with the chosen prompt; Copy link says Copied", async ({ page }) => {
    const askCard = await openAskMe(page);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => null);
    await askCard.getByRole("button", { name: "Switch prompt" }).click();
    await page.evaluate(() => {
        const original = CanvasRenderingContext2D.prototype.fillText;
        window.__askStoryTexts = [];
        CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) { window.__askStoryTexts.push(String(text)); return original.call(this, text, ...rest); };
        navigator.canShare = () => false;
    });
    const download = page.waitForEvent("download");
    await askCard.getByRole("button", { name: "Snapchat Story" }).click();
    await download;
    await expect(page.locator("#askStoryInstructionsDialog")).toBeVisible();
    await expect(page.locator("#askStoryInstructionsSteps li")).toHaveText(["1Open Snapchat", "2Go to Camera Roll", "3Edit Photo + Add Link", "4Tap the blue “Attach to Snap” button at the bottom"]);
    expect((await page.evaluate(() => window.__askStoryTexts)).join(" ")).toContain("first impression");
    await page.locator("#askStoryInstructionsDialog").evaluate((dialog) => dialog.close());
    await askCard.getByRole("button", { name: "Copy link" }).click();
    await expect(askCard.getByRole("button", { name: "Copied" })).toBeVisible();
});

test("Reset ask link uses the iPhone's confirmation", async ({ page }) => {
    await (await openAskMe(page)).getByRole("button", { name: "Ask Me settings" }).click();
    const sheet = page.locator("#askLinkSettingsScreen");
    await sheet.getByRole("button", { name: "Reset ask link" }).click();
    const confirm = page.getByRole("dialog", { name: "Reset ask link?" });
    await expect(confirm).toContainText("Your old link will stop working. Your Ask Me on/off setting will stay the same.");
    await expect(confirm.getByRole("button", { name: "Reset link" })).toBeVisible();
});

test("after the session expires in place, the next account never sees the last card's state", async ({ page }) => {
    await (await openAskMe(page)).getByRole("switch", { name: "Ask Me" }).click();
    await expect(card(page).getByRole("switch", { name: "Ask Me" })).toHaveAttribute("aria-checked", "false");
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(card(page)).toHaveCount(0);
});

test("signing out with the picture full screen closes it", async ({ page }) => {
    await (await openAskMe(page)).locator("[data-ask-preview]").click();
    await expect(page.locator("#askStoryPictureScreen")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(page.locator("#askStoryPictureScreen")).toBeHidden();
});

test("signing out with the Ask Me settings sheet open closes it and puts Settings' card back", async ({ page }) => {
    await (await openAskMe(page)).getByRole("button", { name: "Ask Me settings" }).click();
    await expect(page.locator("#askLinkSettingsScreen")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(page.locator("#askLinkSettingsScreen")).toBeHidden();
    await expect(page.locator("#profilePanel #askLinkSection")).toHaveCount(1);
});

for (const [width, height] of [[320, 568], [360, 740], [390, 844], [412, 915]]) {
    test(`the card fits ${width}x${height} with 44 px targets`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        const askCard = await openAskMe(page);
        await expect(askCard.getByRole("button", { name: "Instagram Story" })).toBeVisible();
        const result = await askCard.evaluate((root) => ({
            overflow: root.scrollWidth - root.clientWidth,
            small: [...root.querySelectorAll("button:not([data-ask-segment])")].filter((button) => {
                const box = button.getBoundingClientRect();
                return box.width && Math.min(box.width, box.height) < 44;
            }).map((button) => button.outerHTML.slice(0, 70)),
        }));
        expect(result).toEqual({ overflow: 0, small: [] });
    });
}
