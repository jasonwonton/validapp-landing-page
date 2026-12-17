import { expect, test } from "@playwright/test";

// The Inbox's Ask Me card (app/asks/inbox-card.js) and the Ask Me settings
// wording, against the demo. iOS: Views/Ask/AskLinkInboxRow.swift,
// Views/Ask/AskInboxStoryActions.swift, Views/Ask/AskLinkCard.swift.

async function signIn(page, extra = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${extra}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("#feedPanel")).toBeVisible();
}
const card = (page) => page.locator("[data-ask-card]");

test("on All: the card with on/off, the prompt switch, Story buttons, Copy link and the gear; Ask a classmate alone on its last line", async ({ page }) => {
    await signIn(page);
    const askCard = card(page);
    await expect(askCard).toBeVisible();
    await expect(askCard.locator(".ask-card-copytext strong")).toHaveText("Ask Me");
    await expect(askCard).toContainText("On · people with your link can ask you anything, anonymously");
    await expect(askCard.getByRole("switch", { name: "Ask Me" })).toHaveAttribute("aria-checked", "true");
    await expect(askCard.locator(".ask-card-theme-label")).toHaveText("Ask me anything");
    await askCard.locator("[data-ask-card-theme]").click();
    await expect(askCard.locator(".ask-card-theme-label")).toHaveText("First impression?");
    await expect(askCard.getByRole("button", { name: "Instagram Story" })).toBeEnabled();
    await expect(askCard.getByRole("button", { name: "Snapchat Story" })).toBeEnabled();
    await expect(askCard.getByRole("button", { name: "Copy link" })).toBeVisible();
    await expect(askCard.getByRole("button", { name: "Ask Me settings" })).toBeVisible();
    await expect(askCard.getByRole("group", { name: "Ask Me messages" })).toHaveCount(0);
    await expect(askCard.getByRole("button", { name: "Ask classmates" })).toBeVisible();
    // Polls: no card.
    await page.locator('[data-inbox-filter="polls"]').click();
    await expect(askCard).toBeHidden();
});

test("on the Ask Me filter: Received | Sent and Ask a classmate on the last line, and no description line", async ({ page }) => {
    await signIn(page);
    await page.locator('[data-inbox-filter="ask_me"]').click();
    const askCard = card(page);
    await expect(askCard.getByRole("group", { name: "Ask Me messages" })).toBeVisible();
    await expect(askCard.getByRole("button", { name: "Ask classmates" })).toBeVisible();
    await expect(page.locator("#personalInboxDescription")).toBeHidden();
    await page.locator('[data-inbox-filter="all"]').click();
    await expect(page.locator("#personalInboxDescription")).toBeVisible();
});

test("the switch turns the link off and on; Settings' card agrees", async ({ page }) => {
    await signIn(page);
    const askCard = card(page);
    const toggle = askCard.getByRole("switch", { name: "Ask Me" });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(askCard).toContainText("Off · turn it on to get anonymous questions from your link");
    await expect(askCard.getByRole("button", { name: "Instagram Story" })).toHaveCount(0);
    await askCard.getByRole("switch", { name: "Ask Me" }).click();
    await expect(askCard.getByRole("switch", { name: "Ask Me" })).toHaveAttribute("aria-checked", "true");
    // The gear opens Settings' own card in a sheet, on.
    await askCard.getByRole("button", { name: "Ask Me settings" }).click();
    const sheet = page.getByRole("dialog", { name: "Ask Me" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("switch", { name: "Allow private questions" })).toHaveAttribute("aria-checked", "true");
    await expect(sheet.locator(".share-platform-label")).toHaveText("Open On:");
    // Off from Settings: the Inbox card follows when the sheet closes.
    await sheet.getByRole("switch", { name: "Allow private questions" }).click();
    await expect(sheet.getByText("Turn this on when you are ready. You can switch it off again anytime.")).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet).toBeHidden();
    await expect(askCard.getByRole("switch", { name: "Ask Me" })).toHaveAttribute("aria-checked", "false");
    // Settings' card went home.
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await expect(page.locator("#profilePanel #askLinkSection")).toHaveCount(1);
});

test("a switch that fails shows Couldn't update Ask Me and goes back", async ({ page }) => {
    await signIn(page, "&askcard=fail");
    const toggle = card(page).getByRole("switch", { name: "Ask Me" });
    await toggle.click();
    const alert = page.getByRole("dialog", { name: "Couldn't update Ask Me" });
    await expect(alert).toBeVisible();
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
});

test("restricted access: the switch and the Story buttons are off", async ({ page }) => {
    await signIn(page, "&askrestriction=timeout");
    const askCard = card(page);
    await expect(askCard.getByRole("switch", { name: "Ask Me" })).toBeDisabled();
    await expect(askCard.getByRole("button", { name: "Instagram Story" })).toHaveCount(0);
});

test("no link read: no switch, the card and Ask a classmate still show", async ({ page }) => {
    await signIn(page, "&askcard=nolink");
    const askCard = card(page);
    await expect(askCard.getByRole("button", { name: "Ask classmates" })).toBeVisible();
    await expect(askCard.getByRole("switch")).toHaveCount(0);
});

test("a Story button runs the Story share with the chosen prompt; Copy link says Copied", async ({ page }) => {
    await signIn(page);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => null);
    const askCard = card(page);
    await askCard.locator("[data-ask-card-theme]").click();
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
    await signIn(page);
    await card(page).getByRole("button", { name: "Ask Me settings" }).click();
    const sheet = page.getByRole("dialog", { name: "Ask Me" });
    await sheet.getByRole("button", { name: "Reset ask link" }).click();
    const confirm = page.getByRole("dialog", { name: "Reset ask link?" });
    await expect(confirm).toContainText("Your old link will stop working. Your Ask Me on/off setting will stay the same.");
    await expect(confirm.getByRole("button", { name: "Reset link" })).toBeVisible();
});

test("after the session expires in place, the next account never sees the last card's state", async ({ page }) => {
    await signIn(page);
    await card(page).getByRole("switch", { name: "Ask Me" }).click();
    await expect(card(page).getByRole("switch", { name: "Ask Me" })).toHaveAttribute("aria-checked", "false");
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(card(page)).toHaveCount(0);
});

test("signing out with the Ask Me settings sheet open closes it and puts Settings' card back", async ({ page }) => {
    await signIn(page);
    await card(page).getByRole("button", { name: "Ask Me settings" }).click();
    await expect(page.getByRole("dialog", { name: "Ask Me" })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(page.locator("#askLinkSettingsScreen")).toBeHidden();
    await expect(page.locator("#profilePanel #askLinkSection")).toHaveCount(1);
});

for (const [width, height] of [[320, 568], [360, 740], [390, 844], [412, 915]]) {
    test(`the card fits ${width}x${height} with 44 px targets`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await signIn(page);
        await page.locator('[data-inbox-filter="ask_me"]').click();
        const askCard = card(page);
        await expect(askCard.getByRole("button", { name: "Instagram Story" })).toBeVisible();
        const result = await askCard.evaluate((root) => ({
            overflow: root.scrollWidth - root.clientWidth,
            small: [...root.querySelectorAll("button:not([data-ask-segment])")].filter((button) => {
                const box = button.getBoundingClientRect();
                return box.width && Math.min(box.width, box.height) < 40;
            }).map((button) => button.outerHTML.slice(0, 70)),
        }));
        expect(result).toEqual({ overflow: 0, small: [] });
    });
}
