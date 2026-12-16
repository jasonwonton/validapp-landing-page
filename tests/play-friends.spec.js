import { expect, test } from "@playwright/test";

// Friends in Play, as the iOS app plays it (PlayViewModel+Friends.swift,
// docs/play-friends-weighting.md): the friends arm adds friends to the choices,
// a Friends round deals four friends with the "Friends" pill, and the vote says
// what the chosen option was weighted as. Demo params: app/play-friends/demo.js.

async function signIn(page, query) {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.__answers = [];
        const original = DemoAPI.prototype.answerQuestion;
        DemoAPI.prototype.answerQuestion = function (...args) {
            window.__answers.push(structuredClone(args[1]));
            return original.apply(this, args);
        };
    });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
}

const card = (page) => page.locator("#playCard .play-card:not(.play-card-leaving)");
const choiceNames = (page) => card(page).locator("[data-choice]").allTextContents();
const lastAnswer = (page) => page.evaluate(() => window.__answers.at(-1));

async function openPlay(page) {
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(card(page).locator("[data-choice]")).toHaveCount(4);
}

/** Shuffles until `name` is among the choices (weights are random, so a few tries). */
async function shuffleUntil(page, name) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
        if ((await choiceNames(page)).includes(name)) return;
        await card(page).getByRole("button", { name: /Shuffle/ }).click();
    }
    throw new Error(`${name} never appeared`);
}

const FRIEND_NAMES = ["Maya Chen", "Ava Patel", "Jordan Hayes", "Riley Park", "Lena Ford", "Omar Haddad", "Tess Nguyen", "Caleb Reyes", "Sam Ortiz", "Nia Brooks", "Wes Carter", "June Ellis"];
const OUTSIDERS = ["Jordan Hayes", "Riley Park"];

test("friends arm: a friend who is not in the roster is a choice, voted for by account id as a friend", async ({ page }) => {
    await signIn(page, "&playfriends=friends&playfriendsweight=10000");
    await openPlay(page);
    await shuffleUntil(page, "Jordan Hayes");
    const names = await choiceNames(page);
    // Never duplicated: a friend who is also a classmate is one option.
    expect(new Set(names).size).toBe(4);
    // At most two friends on a normal card.
    expect(names.filter((name) => FRIEND_NAMES.includes(name)).length).toBeLessThanOrEqual(2);
    // A shuffled card is never tagged.
    await expect(card(page).locator("[data-play-friends-tag]")).toHaveCount(0);
    await card(page).getByRole("button", { name: "Jordan Hayes" }).click();
    await expect.poll(() => page.evaluate(() => window.__answers.length)).toBe(1);
    const answer = await lastAnswer(page);
    expect(answer.selected_source).toBe("friend");
    expect(answer.friends_round).toBe(false);
    expect(answer.selected_contact_user_id).toBe("friend-jordan");
    expect(answer.selected_contact_phone).toBeUndefined();
    expect(answer.presented_options.find((option) => option.name === "Jordan Hayes")).toEqual({ phone: "", name: "Jordan Hayes" });
});

test("a friend at another school is sent as account_only and cross_school_friend", async ({ page }) => {
    await signIn(page, "&playfriends=cross&playfriendsweight=10000");
    await openPlay(page);
    await shuffleUntil(page, "Riley Park");
    await card(page).getByRole("button", { name: "Riley Park" }).click();
    await expect.poll(() => page.evaluate(() => window.__answers.length)).toBe(1);
    const answer = await lastAnswer(page);
    expect(answer.selected_source).toBe("cross_school_friend");
    expect(answer.selected_contact_user_id).toBe("friend-riley");
    expect(answer.presented_options.find((option) => option.name === "Riley Park")).toEqual({ phone: "", name: "Riley Park", account_only: true });
    for (const option of answer.presented_options.filter((item) => !["Riley Park", "Sam Ortiz"].includes(item.name))) expect(option.account_only).toBeUndefined();
});

test("a dealt Friends round shows four friends and the Friends pill; a shuffle keeps the round but drops the pill", async ({ page }) => {
    await signIn(page, "&playfriends=many&playfriendsrate=1");
    await openPlay(page);
    const names = await choiceNames(page);
    expect(names.every((name) => FRIEND_NAMES.includes(name))).toBe(true);
    const tag = card(page).getByRole("img", { name: "Friends round" });
    await expect(tag).toBeVisible();
    await expect(tag).toHaveText("Friends");
    await card(page).locator("[data-choice]").first().click();
    await expect.poll(() => page.evaluate(() => window.__answers.length)).toBe(1);
    expect((await lastAnswer(page)).friends_round).toBe(true);
    expect(["friend", "cross_school_friend"]).toContain((await lastAnswer(page)).selected_source);
    // Next card: dealt as a Friends round too; a shuffle lands on another, untagged.
    await expect(card(page).getByRole("img", { name: "Friends round" })).toBeVisible();
    await card(page).getByRole("button", { name: /Shuffle/ }).click();
    await expect(card(page).locator("[data-play-friends-tag]")).toHaveCount(0);
    expect((await choiceNames(page)).every((name) => FRIEND_NAMES.includes(name))).toBe(true);
    await card(page).locator("[data-choice]").first().click();
    await expect.poll(() => page.evaluate(() => window.__answers.length)).toBe(2);
    expect((await lastAnswer(page)).friends_round).toBe(true);
});

test("control arm: no friends among choices; the vote still says its source and friends_round false", async ({ page }) => {
    await signIn(page, "&playfriends=control&playfriendsweight=10000&playfriendsrate=1");
    await openPlay(page);
    for (let shuffle = 0; shuffle < 8; shuffle += 1) {
        const names = await choiceNames(page);
        expect(names.some((name) => OUTSIDERS.includes(name))).toBe(false);
        await expect(card(page).locator("[data-play-friends-tag]")).toHaveCount(0);
        await card(page).getByRole("button", { name: /Shuffle/ }).click();
    }
    await card(page).locator("[data-choice]").first().click();
    await expect.poll(() => page.evaluate(() => window.__answers.length)).toBe(1);
    const answer = await lastAnswer(page);
    expect(answer.selected_source).toBe("classmate");
    expect(answer.friends_round).toBe(false);
    expect(answer.presented_options.some((option) => "account_only" in option)).toBe(false);
});

for (const query of ["&playfriends=off", ""]) {
    test(`switch off${query ? "" : " (no demo param)"}: no friends and today's vote body`, async ({ page }) => {
        await signIn(page, `${query}&playfriendsweight=10000&playfriendsrate=1`);
        await openPlay(page);
        for (let shuffle = 0; shuffle < 8; shuffle += 1) {
            expect((await choiceNames(page)).some((name) => OUTSIDERS.includes(name))).toBe(false);
            await card(page).getByRole("button", { name: /Shuffle/ }).click();
        }
        await card(page).locator("[data-choice]").first().click();
        await expect.poll(() => page.evaluate(() => window.__answers.length)).toBe(1);
        const answer = await lastAnswer(page);
        expect("selected_source" in answer).toBe(false);
        expect("friends_round" in answer).toBe(false);
    });
}

test("a failing read still plays, without friends", async ({ page }) => {
    await signIn(page, "&playfriends=fail&playfriendsweight=10000");
    await openPlay(page);
    expect((await choiceNames(page)).some((name) => OUTSIDERS.includes(name))).toBe(false);
    await card(page).locator("[data-choice]").first().click();
    await expect.poll(() => page.evaluate(() => window.__answers.length)).toBe(1);
    const answer = await lastAnswer(page);
    expect(answer.selected_source).toBe("classmate");
    expect(answer.friends_round).toBe(false);
});

test("a slow read never holds Play past its short wait", async ({ page }) => {
    await signIn(page, "&playfriends=slow&playfriendsweight=10000");
    const started = Date.now();
    await openPlay(page);
    expect(Date.now() - started).toBeLessThan(7_000);
    expect((await choiceNames(page)).some((name) => OUTSIDERS.includes(name))).toBe(false);
});
