import { expect, test } from "@playwright/test";

// "Allow Valid to text friends you vote for?" (app/play-extras/text-question.js):
// once, after the first vote for a friend who isn't on Valid, in place of any
// invite for that vote, when the server says to ask.
// ?contacts=1 has friends who aren't on Valid; ?textquestion=1 is that server.

async function play(page, query = "&textquestion=1", config = {}, { contacts = true } = {}) {
    await page.goto(`/app/?demo=1&signin=1&recap=off${contacts ? "&contacts=1" : ""}${query}`);
    await page.evaluate(async ({ extra, contacts }) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { getConfig, getClassmates, createInvite, getTextSettings } = DemoAPI.prototype;
        // One classmate and the three friends who aren't on Valid: every card has all four.
        if (contacts) DemoAPI.prototype.getClassmates = async function (...args) { return (await getClassmates.apply(this, args)).filter((person) => person.user_id !== this.user.id).slice(0, 1); };
        DemoAPI.prototype.getConfig = async function (...args) { return { ...(await getConfig.apply(this, args)), ...extra }; };
        window.__invites = 0;
        DemoAPI.prototype.createInvite = function (...args) { window.__invites += 1; return createInvite.apply(this, args); };
        // The read ahead, for tests to wait for.
        DemoAPI.prototype.getTextSettings = async function (...args) {
            const settings = await getTextSettings.apply(this, args);
            window.__textReads = (window.__textReads || 0) + 1;
            return settings;
        };
    }, { extra: config, contacts });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    if (contacts) await expect.poll(() => page.evaluate(() => window.__textReads)).toBe(1);
}

const card = (page) => page.locator("#playCard .play-card:not(.play-card-leaving)");
const progress = (page) => page.locator("#playProgress");
const question = (page) => page.getByRole("dialog", { name: "Allow Valid to text friends you vote for?" });
const invite = (page) => page.getByRole("dialog", { name: "Invite Maya Lopez?" });
const saves = (page) => page.evaluate(() => (window.__demoSafetyCalls || []).filter((call) => call.kind === "setTextSettings"));

const voteFor = (page, name) => card(page).locator("[data-choice]", { hasText: name }).click();
const voteForMaya = (page) => voteFor(page, "Maya Lopez");

/** The tap that voted can't also answer: the sheet takes one after a moment. */
async function answer(page, name) {
    await expect(question(page)).toBeVisible();
    await page.waitForTimeout(450);
    await question(page).getByRole("button", { name, exact: true }).click();
    await expect(question(page)).toHaveCount(0);
}

async function openPrivacy(page) {
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#privacyButton").click();
    return page.getByRole("dialog", { name: "Privacy", exact: true }).getByRole("switch", { name: /Text people I pick/ });
}

test("the first time it takes the invite's place; Allow is saved, shows in Privacy and sends nothing", async ({ page }) => {
    await play(page);
    await voteForMaya(page);
    const sheet = question(page);
    await expect(sheet.locator("h2, p, small, button")).toHaveText([
        "Allow Valid to text friends you vote for?", "We won't name you.", "What they get",
        "A classmate at Lincoln High voted for you on Valid! You have 1 vote. validapp.lol/…",
        "Don't Allow", "Allow", "Change it any time in Privacy.",
    ]);
    await expect(sheet.getByRole("link")).toHaveCount(0);
    // Nothing is chosen for them: Enter answers nothing, and the next question waits.
    await expect(sheet.getByRole("heading")).toBeFocused();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1_000);
    await expect(sheet).toBeVisible();
    await expect(progress(page)).toHaveText("Question 1 of 4");
    await answer(page, "Allow");
    await expect(progress(page)).toHaveText("Question 2 of 4");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    expect(await saves(page)).toEqual([{ kind: "setTextSettings", pick_texts: true, source: "vote_question", copy: "vote-2026-12-24" }]);
    expect(await page.evaluate(() => [window.__invites, window.__validOpenedMessages?.length || 0])).toEqual([0, 0]);

    // Once: the next vote asks what it always did.
    await voteForMaya(page);
    await expect(invite(page)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await invite(page).getByRole("button", { name: "Cancel" }).click();
    await expect(progress(page)).toHaveText("Question 3 of 4");
    await expect(await openPrivacy(page)).toHaveAttribute("aria-checked", "true");
});

test("the first vote for a friend asks, at 1 vote and with the invite prompts off", async ({ page }) => {
    await play(page, "&textquestion=1", { enable_invite_after_vote: false, enable_invite_suggestions: false });
    await voteFor(page, "Priya Shah");
    await answer(page, "Allow");
    await expect(progress(page)).toHaveText("Question 2 of 4");
    expect(await saves(page)).toHaveLength(1);
    // Answered, and with no invite prompt to show, play just goes on.
    await voteFor(page, "Priya Shah");
    await expect(progress(page)).toHaveText("Question 3 of 4");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("the first vote asks at 1 vote with the invite prompts on, where no invite would show", async ({ page }) => {
    await play(page);
    await voteFor(page, "Priya Shah");
    await answer(page, "Don't Allow");
    await expect(progress(page)).toHaveText("Question 2 of 4");
    await voteFor(page, "Priya Shah");
    await expect(progress(page)).toHaveText("Question 3 of 4");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("a vote for someone on Valid never asks", async ({ page }) => {
    await play(page);
    await card(page).locator("[data-choice]").filter({ hasNotText: /Maya Lopez|Diego Ramos|Priya Shah/ }).first().click();
    await expect(progress(page)).toHaveText("Question 2 of 4");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    // Still to be asked, at the first vote it fits.
    await voteForMaya(page);
    await expect(question(page)).toBeVisible();
});

test("a swipe down or a tap outside doesn't close it, and it has no grab bar", async ({ page }) => {
    await play(page);
    await voteForMaya(page);
    const sheet = question(page);
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(450);
    expect(await sheet.locator(".ui-sheet-content").evaluate((form) => ["::before", "::after"].map((part) => getComputedStyle(form, part).content))).toEqual(["none", "none"]);
    const box = await sheet.boundingBox();
    const x = box.x + box.width / 2;
    for (const from of [box.y + 8, box.y + 40]) {
        await page.mouse.move(x, from);
        await page.mouse.down();
        await page.mouse.move(x, from + 200, { steps: 8 });
        await page.mouse.up();
        await expect(sheet).toBeVisible();
        expect((await sheet.boundingBox()).y).toBe(box.y);
    }
    await page.mouse.click(x, box.y / 2);
    await page.mouse.click(4, 4);
    await page.waitForTimeout(400);
    await expect(sheet).toBeVisible();
    await expect(progress(page)).toHaveText("Question 1 of 4");
    expect(await saves(page)).toEqual([]);
    await answer(page, "Allow");
    await expect(progress(page)).toHaveText("Question 2 of 4");
});

test("with every friend on Valid, the settings aren't read", async ({ page }) => {
    await play(page, "&textquestion=1", {}, { contacts: false });
    await expect(card(page)).toBeVisible();
    await card(page).locator("[data-choice]").first().click();
    await expect(progress(page)).toHaveText("Question 2 of 4");
    expect(await page.evaluate(() => window.__textReads || 0)).toBe(0);
});

test("Don't Allow is saved as a no, and not asked again", async ({ page }) => {
    await play(page);
    await voteForMaya(page);
    await answer(page, "Don't Allow");
    await expect(progress(page)).toHaveText("Question 2 of 4");
    expect(await saves(page)).toEqual([{ kind: "setTextSettings", pick_texts: false, source: "vote_question", copy: "vote-2026-12-24" }]);
    await voteForMaya(page);
    await expect(invite(page)).toBeVisible();
    await invite(page).getByRole("button", { name: "Cancel" }).click();
    await expect(await openPrivacy(page)).toHaveAttribute("aria-checked", "false");
});

test("closed without an answer, nothing is saved and play goes on", async ({ page }) => {
    await play(page);
    await voteForMaya(page);
    await expect(question(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(question(page)).toHaveCount(0);
    await expect(progress(page)).toHaveText("Question 2 of 4");
    expect(await saves(page)).toEqual([]);
});

test("a save that fails never stops play and never shows as saved", async ({ page }) => {
    await play(page);
    await page.evaluate(() => { window.__demoSafetyFailure = { setTextSettings: { status: 500 } }; });
    await voteForMaya(page);
    await answer(page, "Allow");
    await expect(progress(page)).toHaveText("Question 2 of 4");
    expect(await saves(page)).toHaveLength(1);
    await expect(await openPrivacy(page)).toHaveAttribute("aria-checked", "false");
});

test("a server that doesn't ask changes nothing", async ({ page }) => {
    await play(page, "");
    await voteForMaya(page);
    await expect(invite(page)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
});

test("one sheet for one vote: the mid-round invite waits for the next card", async ({ page }) => {
    await play(page, "&textquestion=1", { play_midround_invite_after: 1 });
    await voteForMaya(page);
    await answer(page, "Allow");
    await expect(progress(page)).toHaveText("Question 2 of 4");
    await page.waitForTimeout(1_500);
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await card(page).locator("[data-skip]").click();
    await expect(page.locator("#playInviteDialog")).toBeVisible();
});

test("a switch turned on in Privacy first is the answer", async ({ page }) => {
    await play(page);
    const picks = await openPrivacy(page);
    await picks.click();
    await expect(picks).toHaveAttribute("aria-checked", "true");
    await page.getByRole("button", { name: "Back to profile" }).click();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await voteForMaya(page);
    await expect(invite(page)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
});
