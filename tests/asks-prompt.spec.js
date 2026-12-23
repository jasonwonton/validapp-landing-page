import { expect, test } from "@playwright/test";

// The one-time Ask Me prompt (app/asks/prompt.js), against the demo fixtures
// in app/asks/prompt-demo.js. iOS: Views/Ask/AskMePromptScreen.swift.

const HEADLINES = [
    "send me anonymous messages",
    "be honest, first impression of me?",
    "3 words to describe me",
    "who do u ship me with?",
    "say something u never told me",
];

async function signIn(page, extra = "&askprompt=due") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${extra}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("#feedPanel")).toBeVisible();
}

const prompt = (page) => page.getByRole("dialog", { name: "What would people ask you?" });
const requests = (page) => page.evaluate(() => [...(window.__askPromptRequests || [])]);

test("due the day after sign-up: the iPhone's screen and words, the prompt switch, and the ✕", async ({ page }) => {
    await signIn(page);
    const screen = prompt(page);
    await expect(screen).toBeVisible({ timeout: 8000 });
    await expect(screen.getByRole("heading", { name: "What would people ask you?" })).toBeVisible();
    await expect(screen.getByText("Post your link to your Story. Friends send you anonymous messages.")).toBeVisible();
    await expect(screen.locator("[data-ask-prompt-headline]")).toHaveText(HEADLINES[0]);
    await expect(screen.locator(".ask-prompt-handle")).toHaveText(/^@\S+/);
    const instagram = screen.getByRole("button", { name: "Instagram Story" });
    const snapchat = screen.getByRole("button", { name: "Snapchat Story" });
    await expect(instagram).toBeEnabled();
    await expect(snapchat).toBeEnabled();
    // Nothing else is on it: no switch, settings, Not now or Ask classmates.
    await expect(screen.getByRole("button")).toHaveCount(4);
    await expect(screen).not.toContainText(/Not now|Settings|Ask a classmate/);

    for (let index = 1; index <= HEADLINES.length; index += 1) {
        await screen.getByRole("button", { name: `${HEADLINES[index - 1]}. Switch prompt` }).click();
        await expect(screen.locator("[data-ask-prompt-headline]")).toHaveText(HEADLINES[index % HEADLINES.length]);
    }
    // Switching the prompt makes no request: the two reads are the screen's load.
    expect((await requests(page)).sort()).toEqual([expect.stringMatching(/^GET \/users\/.+\/ask-link$/), expect.stringMatching(/^GET \/users\/.+\/ask-sender-access$/)]);

    await screen.getByRole("button", { name: "Close" }).click();
    await expect(screen).toBeHidden();
});

test("shown once per account on this browser, whatever the answer", async ({ page }) => {
    await signIn(page);
    await expect(prompt(page)).toBeVisible({ timeout: 8000 });
    // Leaving with Back spends it as much as the ✕.
    await page.goBack();
    await expect(prompt(page)).toBeHidden();
    await signIn(page);
    await page.waitForTimeout(3500);
    await expect(prompt(page)).toBeHidden();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("askMe.prompt.shown")))).toHaveLength(1);
});

test("an Inbox push without open= stays the Inbox", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&notification=inbox");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator('[data-inbox-filter="ask_me"]')).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(3000);
    await expect(prompt(page)).toBeHidden();
});

test("not due on the sign-up day", async ({ page }) => {
    await signIn(page, "");
    await page.waitForTimeout(3500);
    await expect(prompt(page)).toBeHidden();
    expect(await requests(page)).toEqual([]);
});

test("not shown where the Ask Me card isn't (Ask Me off)", async ({ page }) => {
    // The demo's /config is rewritten in the unbundled app only; the rule itself is node-tested (asks-prompt.test.mjs).
    test.skip(Boolean(process.env.PLAYWRIGHT_DIST), "demo-api.js is inside the bundle");
    await page.route("**/app/demo-api.js", async (route) => {
        const response = await route.fetch();
        const body = (await response.text()).replace("enable_tbh_requests: true,", "enable_tbh_requests: true, enable_ngl_link: false,");
        await route.fulfill({ response, body });
    });
    await signIn(page);
    await page.waitForTimeout(3500);
    await expect(prompt(page)).toBeHidden();
});

test("it waits while something else covers the app, then rises", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&askprompt=due");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("#feedPanel")).toBeVisible();
    // A sheet up before the offer: the prompt waits for it to go.
    await page.evaluate(() => {
        const dialog = document.createElement("dialog");
        dialog.id = "askPromptTestBlocker";
        document.body.append(dialog);
        dialog.showModal();
    });
    // Covered for well over a minute of checks: it keeps waiting (iOS waits as long as it is covered).
    await page.clock.install();
    await page.clock.runFor(120_000);
    await expect(prompt(page)).toBeHidden();
    await page.evaluate(() => document.getElementById("askPromptTestBlocker").close());
    await page.clock.runFor(3_000);
    await expect(prompt(page)).toBeVisible({ timeout: 5000 });
});

test("the app behind the prompt is inert while it is up, and live again after", async ({ page }) => {
    await signIn(page);
    await expect(prompt(page)).toBeVisible({ timeout: 8000 });
    expect(await page.evaluate(() => [document.getElementById("appView").closest("[inert]") !== null || document.getElementById("appView").inert, document.getElementById("bottomNav").inert])).toEqual([true, true]);
    // Tab stays inside the prompt.
    for (let index = 0; index < 8; index += 1) {
        await page.keyboard.press("Tab");
        expect(await page.evaluate(() => Boolean(document.activeElement?.closest("#askMePromptScreen")) || document.activeElement === document.body)).toBe(true);
    }
    await prompt(page).getByRole("button", { name: "Close" }).click();
    expect(await page.evaluate(() => [document.getElementById("appView").closest("[inert]") !== null || document.getElementById("appView").inert, document.getElementById("bottomNav").inert])).toEqual([false, false]);
});

test("a Story tap with the link off turns it on, then starts the Story share with the chosen prompt", async ({ page }) => {
    await signIn(page, "&askprompt=off");
    const screen = prompt(page);
    await expect(screen).toBeVisible({ timeout: 8000 });
    await screen.getByRole("button", { name: `${HEADLINES[0]}. Switch prompt` }).click();
    await page.evaluate(() => {
        // Record the card's headline (the canvas text) and skip the share sheet.
        const original = CanvasRenderingContext2D.prototype.fillText;
        window.__askStoryTexts = [];
        CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
            window.__askStoryTexts.push(String(text));
            return original.call(this, text, ...rest);
        };
        navigator.canShare = () => false;
    });
    const download = page.waitForEvent("download");
    await screen.getByRole("button", { name: "Instagram Story" }).click();
    await download;
    await expect(page.locator("#askStoryInstructionsDialog")).toBeVisible();
    await expect(page.locator("#askStoryInstructionsDialog")).toContainText("Open Instagram");
    const calls = await requests(page);
    expect(calls.filter((line) => line.startsWith("PATCH ") && line.endsWith("/ask-link"))).toHaveLength(1);
    const texts = (await page.evaluate(() => window.__askStoryTexts)).join(" ");
    expect(texts).toContain("first impression");
    // The prompt stays until its ✕, as on iOS.
    await page.locator("#askStoryInstructionsDialog").evaluate((dialog) => dialog.close());
    await expect(screen).toBeVisible();
});

test("Instagram Story keeps the tapped card while enabling the link and shares one image", async ({ page }) => {
    await signIn(page, "&askprompt=off");
    const screen = prompt(page);
    await expect(screen).toBeVisible({ timeout: 8000 });
    await expect(screen.getByRole("button", { name: /TikTok/i })).toHaveCount(0);
    await screen.getByRole("button", { name: `${HEADLINES[0]}. Switch prompt` }).click();
    await expect(screen.getByRole("button", { name: "Instagram Story" })).toBeEnabled();
    const pending = await screen.evaluate(root => {
        window.__askSharedFiles = [];
        navigator.canShare = () => true;
        navigator.share = async data => window.__askSharedFiles.push({
            keys: Object.keys(data),
            files: data.files.map(file => [file.name, file.type, file.size > 0]),
        });
        // Attempt a second tap before the link PATCH can resolve.
        root.querySelector('[data-ask-prompt-story="instagram"]').click();
        const theme = root.querySelector("[data-ask-prompt-theme]");
        theme.click();
        return { locked: theme.disabled, headline: root.querySelector("[data-ask-prompt-headline]").textContent };
    });
    expect(pending).toEqual({ locked: true, headline: HEADLINES[1] });
    await expect(page.locator("#askStoryInstructionsDialog")).toContainText("Open Instagram");
    expect(await page.evaluate(() => window.__askSharedFiles)).toEqual([
        { keys: ["files"], files: [["valid-ask-instagram.png", "image/png", true]] },
    ]);
    expect((await requests(page)).filter(line => line.startsWith("PATCH "))).toHaveLength(1);
    await page.locator("#askStoryInstructionsDialog").evaluate(dialog => dialog.close());
    await expect(screen.locator("[data-ask-prompt-theme]")).toBeEnabled();
    await expect(screen.locator("[data-ask-prompt-headline]")).toHaveText(HEADLINES[1]);
});

test("a link that can't be turned on shows the iPhone's alert and shares nothing", async ({ page }) => {
    await signIn(page, "&askprompt=fail");
    const screen = prompt(page);
    await expect(screen).toBeVisible({ timeout: 8000 });
    await screen.getByRole("button", { name: "Snapchat Story" }).click();
    const alert = page.getByRole("dialog", { name: "Couldn't update Ask Me" });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText("Valid is having trouble right now. Please try again in a moment.");
    await expect(page.locator("#askStoryInstructionsDialog")).toBeHidden();
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(screen.getByRole("button", { name: "Snapchat Story" })).toBeEnabled();
});

test("restricted Ask Me access keeps both Story buttons off", async ({ page }) => {
    await signIn(page, "&askprompt=due&askrestriction=ban");
    const screen = prompt(page);
    await expect(screen).toBeVisible({ timeout: 8000 });
    await expect.poll(() => requests(page).then((calls) => calls.length)).toBe(2);
    await expect(screen.getByRole("button", { name: "Instagram Story" })).toBeDisabled();
    await expect(screen.getByRole("button", { name: "Snapchat Story" })).toBeDisabled();
});

test("an ask_me_prompt push (notification=inbox&open=ask_me_prompt) opens it over the Inbox even when not due, and spends it", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&notification=inbox&open=ask_me_prompt");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(prompt(page)).toBeVisible({ timeout: 8000 });
    await expect(page.locator('[data-inbox-filter="ask_me"]')).toHaveAttribute("aria-pressed", "true");
    expect(new URL(page.url()).searchParams.has("open")).toBe(false);
    await prompt(page).getByRole("button", { name: "Close" }).click();
    await signIn(page);
    await page.waitForTimeout(3500);
    await expect(prompt(page)).toBeHidden();
});

test("a session that expires in place closes the prompt, and its late answers draw nothing", async ({ page }) => {
    await signIn(page, "&askprompt=slow");
    const screen = page.locator("#askMePromptScreen");
    await expect(screen).toBeVisible({ timeout: 8000 });
    await expect(screen.getByRole("button", { name: "Instagram Story" })).toBeDisabled();
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(screen).toBeHidden();
    await page.evaluate(() => window.__askPromptRelease?.());
    await page.waitForTimeout(300);
    await expect(screen).toBeHidden();
    expect(await screen.innerHTML()).toBe("");
});

for (const [width, height] of [[320, 568], [360, 740], [390, 844], [412, 915]]) {
    test(`fits ${width}x${height} with 44 px targets and no sideways scroll`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await signIn(page);
        const screen = prompt(page);
        await expect(screen).toBeVisible({ timeout: 8000 });
        const metrics = await screen.evaluate((root) => ({
            overflow: root.scrollWidth - root.clientWidth,
            targets: [...root.querySelectorAll("button")].map((button) => {
                const box = button.getBoundingClientRect();
                return Math.min(box.width, box.height);
            }),
        }));
        expect(metrics.overflow).toBeLessThanOrEqual(0);
        for (const size of metrics.targets) expect(size).toBeGreaterThanOrEqual(43.5);
    });
}
