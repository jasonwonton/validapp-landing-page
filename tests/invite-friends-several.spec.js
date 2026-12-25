import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Invite Friends: each friend's own Invite, one tap to Messages, and a circle
// to pick several (app/contacts/pick-list.js), whom Valid texts at once when it
// can. ?contactinvites= is a server that can (contacts-valid-texts.spec.js).

const ANDROID = "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const COMPUTER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ZARA = "Zara Novak", MILA = "Mila Fontaine", THEO = "Theo Lindqvist";
const PHONES = { [ZARA]: "4155550123", [THEO]: "4155550124", [MILA]: "4155550125" };

async function start(page, { query = "&webcontacts=web&contactinvites=now", server = null, config = {}, userAgent = ANDROID, platform = "Android" } = {}) {
    await page.addInitScript(({ userAgent, platform }) => {
        Object.defineProperty(navigator, "userAgent", { configurable: true, get: () => userAgent });
        const brands = [{ brand: "Google Chrome", version: "131" }, { brand: "Chromium", version: "131" }];
        Object.defineProperty(navigator, "userAgentData", { configurable: true, get: () => ({ brands, platform, mobile: platform === "Android" }) });
        window.__shares = [];
        Object.defineProperty(navigator, "share", { configurable: true, value: async (data) => { window.__shares.push(data); } });
    }, { userAgent, platform });
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.evaluate(async ({ path, config }) => {
        const { DemoAPI } = await import(path);
        const demo = DemoAPI.prototype, before = demo.getConfig, create = demo.createInvite;
        demo.getConfig = async function (...args) { return { ...await before.apply(this, args), enable_invite_friends_banner: true, ...config }; };
        demo.getSayHiSuggestions = async () => ({ items: [] });
        window.__links = [];
        demo.createInvite = async function (...args) { window.__links.push(args[2]); return create.apply(this, args); };
    }, { path: modulePath("demo-api.js"), config });
    if (server) await page.evaluate(`window.__demoContactInvites = ${server}`);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
}

/** Zara, Mila and Theo, picked in this tab on Contacts, which asks the server for itself. */
async function pickFriends(page) {
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#findContactsButton").click();
    const screen = page.getByRole("dialog", { name: "Contacts" });
    await screen.getByRole("button", { name: "Choose Friends" }).click();
    const sheet = page.locator("#contactsSheet");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();
    await expect(sheet.getByRole("heading", { name: "Friends Selected!" })).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).click();
    await screen.getByRole("tab", { name: /^Not on Valid/ }).click();
    await expect(screen.getByRole("checkbox")).toHaveCount(3);
    return screen;
}

/** The Invite Friends sheet from the Feed's banner. */
async function fromFeed(page, options) {
    await start(page, options);
    const screen = await pickFriends(page);
    await screen.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    await page.locator('[data-feed="school"]').click();
    await page.locator("#feedList [data-school-invite]").click();
    const sheet = page.getByRole("dialog", { name: "Invite Friends" });
    await expect(sheet.getByRole("listitem")).toHaveCount(3);
    return sheet;
}

async function playRound(page) {
    await page.getByRole("button", { name: "Play", exact: true }).click();
    for (let answered = 0; answered < 4; answered += 1) {
        const choice = page.locator("#playCard .play-card:not(.play-card-leaving) [data-choice]").first();
        await expect(choice).toBeEnabled();
        await choice.evaluate(async (button) => {
            button.click();
            while (button.isConnected && !button.closest(".play-card").querySelector(".play-actions.answered")) await new Promise((resolve) => setTimeout(resolve, 5));
        });
        const cancel = page.locator(".ui-sheet .ui-sheet-cancel");
        if (await cancel.isVisible().catch(() => false)) await cancel.click();
    }
    await page.getByRole("button", { name: "w aura" }).click();
}

const row = (sheet, name) => sheet.getByRole("listitem").filter({ hasText: name });
const circle = (sheet, name) => sheet.getByRole("checkbox", { name });
const inviteOne = (sheet, name) => sheet.getByRole("button", { name: `Invite ${name}`, exact: true });
const calls = (page, step) => page.evaluate((step) => (window.__demoContactInviteCalls || []).filter((call) => call.step === step), step);
const messages = (page) => page.evaluate(() => (window.__validOpenedMessages || []).map((link) => link.match(/^sms:\+1(\d+)/)[1]));
const texts = (page, count) => page.getByRole("dialog", { name: `Invite ${count} people?` });

/** Picks them and taps the button at the bottom. A tap in the next sheet's first moment is part of the tap that opened it. */
async function inviteSeveral(page, sheet, names) {
    for (const name of names) await circle(sheet, name).click();
    await sheet.getByRole("button", { name: `Invite ${names.length}`, exact: true }).click();
    await page.waitForTimeout(450);
    return texts(page, names.length);
}

test("one friend is one tap to Messages, whether or not others can be picked", async ({ page }) => {
    const sheet = await fromFeed(page);
    await expect(sheet.getByRole("checkbox")).toHaveCount(3);
    await expect(sheet.getByRole("checkbox", { checked: true })).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: /select all/i })).toHaveCount(0);
    await inviteOne(sheet, MILA).click();
    await expect(row(sheet, MILA)).toContainText("Invited");
    await expect(circle(sheet, MILA)).toHaveCount(0);
    expect(await messages(page)).toEqual([PHONES[MILA]]);
    expect(await page.evaluate(() => window.__links)).toEqual([{ surface: "feed" }]);
    // Just the link, as from every invite but Contacts'.
    expect(await page.evaluate(() => decodeURIComponent(window.__validOpenedMessages[0].split("body=")[1]))).toMatch(/^https:\S+$/);
    expect(await calls(page, "preview")).toEqual([]);
    await expect(sheet).toBeVisible();
});

test("several friends: the exact words first, then one Send, and nobody else is touched", async ({ page }) => {
    const sheet = await fromFeed(page);
    const valid = await inviteSeveral(page, sheet, [ZARA, MILA]);
    await expect(valid.getByText("Valid will text Zara this:")).toBeVisible();
    await expect(valid.locator(".contacts-text")).toHaveText(/You have 2 votes\. validapp\.lol\/… Reply STOP to opt out$/);
    expect(await calls(page, "send")).toEqual([]);
    await valid.getByRole("button", { name: "Send", exact: true }).click();
    await expect(sheet.getByText("Invited", { exact: true })).toHaveCount(2);
    await expect(row(sheet, THEO)).not.toContainText("Invited");
    await expect(circle(sheet, THEO)).not.toBeChecked();
    await expect(sheet.locator("[data-contacts-bar]")).toBeHidden();
    expect(await messages(page)).toEqual([]);
    expect(await page.evaluate(() => window.__links)).toEqual([]);
});

test("each screen asks the server for itself, and says which one sent", async ({ page }) => {
    const sheet = await fromFeed(page, { server: '(step, body, answer) => ({ ...answer(), ...(step === "offer" && { can_send: window.__demoContactInviteCalls.at(-1).screen === "invite_friends" }) })' });
    // Contacts was on the way here, and asked without a screen.
    expect(await calls(page, "offer")).toEqual([{ step: "offer" }, { step: "offer", screen: "invite_friends" }]);
    await (await inviteSeveral(page, sheet, [ZARA, MILA])).getByRole("button", { name: "Send", exact: true }).click();
    await expect(sheet.getByText("Invited", { exact: true })).toHaveCount(2);
    const [sent] = await calls(page, "send");
    expect(sent.screen).toBe("invite_friends");
    expect(sent.recipient_phone_numbers).toEqual([PHONES[ZARA], PHONES[MILA]]);
    expect((await calls(page, "preview"))[0]).toEqual({ step: "preview", recipient_phone_numbers: [PHONES[ZARA], PHONES[MILA]] });
});

test("the answer for Contacts is not the answer for this sheet", async ({ page }) => {
    const sheet = await fromFeed(page, { server: '(step, body, answer) => ({ ...answer(), ...(step === "offer" && { can_send: !window.__demoContactInviteCalls.at(-1).screen }) })' });
    await inviteSeveral(page, sheet, [ZARA, MILA]);
    await expect.poll(() => messages(page)).toEqual([PHONES[ZARA]]);
    await expect(texts(page, 2)).toHaveCount(0);
});

for (const [name, options] of [
    ["an older server", { query: "&webcontacts=web" }],
    ["the server says it can't", { server: '(step, body, answer) => ({ ...answer(), can_send: false })' }],
    ["the words can't be read", { server: '(step, body, answer) => step === "preview" ? Promise.reject(Object.assign(new Error("Unavailable"), { status: 500 })) : answer()' }],
]) test(`Messages for one friend after another: ${name}`, async ({ page }) => {
    const sheet = await fromFeed(page, options);
    await inviteSeveral(page, sheet, [ZARA, MILA]);
    await expect.poll(() => messages(page)).toEqual([PHONES[ZARA]]);
    await expect(row(sheet, ZARA)).toContainText("Invited");
    await sheet.locator("[data-contacts-bar]").getByRole("button", { name: `Invite ${MILA}` }).click();
    await expect.poll(() => messages(page)).toEqual([PHONES[ZARA], PHONES[MILA]]);
    await expect(sheet.locator("[data-contacts-bar]")).toBeHidden();
    expect(await calls(page, "send")).toEqual([]);
    expect(await page.evaluate(() => window.__links)).toEqual([{ surface: "feed" }, { surface: "feed" }]);
});

test("somebody Valid couldn't text stays picked, for Messages", async ({ page }) => {
    const sheet = await fromFeed(page);
    await (await inviteSeveral(page, sheet, [ZARA, MILA, THEO])).getByRole("button", { name: "Send", exact: true }).click();
    await expect(sheet.getByText("Couldn't text 1 person. Tap Invite to text them yourself.")).toBeVisible();
    await expect(sheet.getByText("Invited", { exact: true })).toHaveCount(2);
    await expect(circle(sheet, THEO)).toBeChecked();
    await expect(sheet.getByRole("button", { name: /^Invite / })).toHaveText(["Invite 1"]);
    await sheet.getByRole("button", { name: "Invite 1", exact: true }).click();
    await expect.poll(() => messages(page)).toEqual([PHONES[THEO]]);
    await expect(row(sheet, THEO)).toContainText("Invited");
});

test("a Send lost here is the same request from Contacts", async ({ page }) => {
    const sheet = await fromFeed(page, { server: '(step, body, answer) => { const value = answer(); if (step === "send" && !window.__back) throw Object.assign(new Error("Lost"), { status: 0 }); return value; }' });
    let valid = await inviteSeveral(page, sheet, [ZARA, MILA]);
    await valid.getByRole("button", { name: "Send", exact: true }).click();
    await expect(valid.getByRole("status")).toHaveText("Couldn't send. Try again.");
    await valid.getByRole("button", { name: "Cancel" }).click();
    await sheet.getByRole("button", { name: "Done" }).click();
    await page.evaluate(() => { window.__back = true; });
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#findContactsButton").click();
    const screen = page.getByRole("dialog", { name: "Contacts" });
    await screen.getByRole("tab", { name: /^Not on Valid/ }).click();
    valid = await inviteSeveral(page, screen, [ZARA, MILA]);
    await valid.getByRole("button", { name: "Send", exact: true }).click();
    await expect(screen.getByText("Invited", { exact: true })).toHaveCount(2);
    const sent = await calls(page, "send");
    expect(sent).toHaveLength(3);
    expect(sent[2]).toEqual(sent[0]);
});

for (const width of [390, 320]) test(`while somebody is picked, the button at the bottom is the only Invite, and no row moves: ${width} wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    // One name takes two lines beside its Invite, and would fit in one without it.
    await page.addInitScript((phones) => {
        window.__demoPickedContacts = ["Zara Novak", "Theo Winterbourne", "Mila Fontaine"].map((name, index) => ({ name: [name], tel: [phones[index]] }));
    }, Object.values(PHONES));
    const sheet = await fromFeed(page);
    const boxes = () => sheet.locator(".play-invite-row, .play-invite-copy strong, .play-invite-copy small").evaluateAll((items) => items.map((item) => {
        const { x, y, width, height } = item.getBoundingClientRect();
        return [x, y, width, height];
    }));
    const invites = sheet.getByRole("button", { name: /^Invite / });
    // The sheet has opened.
    await sheet.evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)));
    const before = await boxes();
    await expect(invites).toHaveCount(3);
    await circle(sheet, ZARA).click();
    await expect(invites).toHaveText(["Invite 1"]);
    expect(await boxes()).toEqual(before);
    // Where a row's Invite was is the row now.
    const place = await row(sheet, MILA).boundingBox();
    await page.mouse.click(place.x + place.width - 40, place.y + place.height / 2);
    await expect(circle(sheet, MILA)).toBeChecked();
    await expect(invites).toHaveText(["Invite 2"]);
    expect(await boxes()).toEqual(before);
    expect(await messages(page)).toEqual([]);
    await circle(sheet, ZARA).click();
    await circle(sheet, MILA).click();
    await expect(invites).toHaveText(["Invite", "Invite", "Invite"]);
    expect(await boxes()).toEqual(before);
});

test("the focus on an Invite that goes away moves to its row's circle", async ({ page }) => {
    const sheet = await fromFeed(page);
    await inviteOne(sheet, THEO).focus();
    // A screen reader can press a circle without moving the focus there.
    await circle(sheet, ZARA).evaluate((node) => node.click());
    await expect(inviteOne(sheet, THEO)).toBeHidden();
    await expect(circle(sheet, THEO)).toBeFocused();
    await page.keyboard.press("Space");
    await expect(sheet.getByRole("button", { name: "Invite 2", exact: true })).toBeVisible();
    await page.keyboard.press("Space");
    await circle(sheet, ZARA).evaluate((node) => node.click());
    await expect(inviteOne(sheet, THEO)).toBeVisible();
    await expect(circle(sheet, THEO)).toBeFocused();
});

test("all of a row but its Invite picks, and the names, numbers and Invite still fit a small phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const sheet = await fromFeed(page);
    const tapName = async () => {
        const box = await row(sheet, ZARA).getByText(ZARA).boundingBox();
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };
    await tapName();
    await expect(circle(sheet, ZARA)).toBeChecked();
    await tapName();
    await expect(circle(sheet, ZARA)).not.toBeChecked();
    await circle(sheet, MILA).focus();
    await page.keyboard.press("Space");
    await expect(circle(sheet, MILA)).toBeChecked();
    expect(await sheet.evaluate((node) => [node, ...node.querySelectorAll(".play-invite-scroll, .play-invite-row, .play-invite-copy")].every((item) => item.scrollWidth <= item.clientWidth))).toBe(true);
    // A number is never in the page.
    expect(await page.content()).not.toMatch(/415555012\d/);
});

test("after a round, then the lock: several at once, and the polls are asked for again", async ({ page }) => {
    await start(page);
    const screen = await pickFriends(page);
    await screen.getByRole("button", { name: "Back", exact: true }).click();
    await playRound(page);
    const sheet = page.getByRole("dialog", { name: "Invite Friends" });
    await expect(sheet.getByRole("checkbox")).toHaveCount(3);
    await sheet.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Choose someone else" }).or(page.locator("[data-invite-unlock]")).first().click();
    const lock = page.getByRole("dialog", { name: "Unlock More Polls" });
    await (await inviteSeveral(page, lock, [ZARA, THEO])).getByRole("button", { name: "Send", exact: true }).click();
    // Theo couldn't be texted: the sheet waits for him.
    await expect(row(lock, ZARA)).toContainText("Invited");
    await expect(lock.getByText("Couldn't text 1 person. Tap Invite to text them yourself.")).toBeVisible();
    await lock.getByRole("button", { name: "Invite 1", exact: true }).click();
    await expect(lock).toHaveCount(0);
    expect(await messages(page)).toEqual([PHONES[THEO]]);
    expect(await page.evaluate(() => window.__links)).toEqual([{ surface: "play_lock" }]);
});

test("part way through a round", async ({ page }) => {
    await start(page, { config: { play_midround_invite_after: 1 } });
    const screen = await pickFriends(page);
    await screen.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Skip (3)" }).click();
    const sheet = page.getByRole("dialog", { name: "Invite Friends" });
    await (await inviteSeveral(page, sheet, [ZARA, MILA])).getByRole("button", { name: "Send", exact: true }).click();
    await expect(sheet.getByText("Invited", { exact: true })).toHaveCount(2);
    await sheet.getByRole("button", { name: "Not now" }).click();
    await expect(page.getByRole("button", { name: "Skip (2)" })).toBeEnabled();
});

test("friends chosen over the sheet can be picked at once", async ({ page }) => {
    await start(page, { query: "&webcontacts=iphone-on&contactinvites=now" });
    await expect(page.getByRole("button", { name: "Profile", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#findContactsButton").click();
    const screen = page.getByRole("dialog", { name: "Contacts" });
    await expect(screen.getByRole("tab", { name: /^Not on Valid/ })).toBeVisible();
    await screen.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    await page.locator('[data-feed="school"]').click();
    await page.locator("#feedList [data-school-invite]").click();
    const sheet = page.getByRole("dialog", { name: "Invite Friends" });
    // Contacts from another device: this tab has no numbers.
    await expect(inviteOne(sheet, ZARA)).toBeVisible();
    await expect(sheet.getByRole("checkbox")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Choose More Friends" }).click();
    const picker = page.locator("#contactsSheet");
    await picker.getByRole("button", { name: "Choose Friends" }).click();
    await expect(picker.getByRole("heading", { name: "Friends Selected!" })).toBeVisible();
    await picker.getByRole("button", { name: "Done" }).click();
    await expect(circle(sheet, ZARA)).toBeVisible();
    await expect(sheet.getByRole("checkbox")).toHaveCount(3);
    // Whoever this tab has no number for can't be picked, so their own Invite stays.
    await circle(sheet, ZARA).click();
    await expect(inviteOne(sheet, MILA)).toBeHidden();
    await inviteOne(sheet, "Alex Demo").click();
    await expect(row(sheet, "Alex Demo")).toContainText("Invited");
    expect(await page.evaluate(() => window.__shares.length)).toBe(1);
    expect(await messages(page)).toEqual([]);
    await expect(circle(sheet, ZARA)).toBeChecked();
    await expect(sheet.getByRole("button", { name: "Invite 1", exact: true })).toBeVisible();
});

test("God Mode's list stays one friend at a time", async ({ page }) => {
    await start(page);
    const screen = await pickFriends(page);
    await screen.getByRole("button", { name: "Back", exact: true }).click();
    const asked = (await calls(page, "offer")).length;
    await page.locator("#godModeCard").getByRole("button", { name: "Start God Mode" }).click();
    await page.locator("[data-earn-god-mode]").click();
    await page.locator('[data-earn-option="invite"]').click();
    const sheet = page.locator("#earnGodModeDialog");
    await expect(sheet.getByRole("listitem")).toHaveCount(3);
    await inviteOne(sheet, ZARA).click();
    await expect(row(sheet, ZARA)).toContainText("Invited");
    await expect(sheet.getByRole("checkbox")).toHaveCount(0);
    expect(await messages(page)).toEqual([PHONES[ZARA]]);
    expect(await page.evaluate(() => window.__links)).toEqual([{ godMode: true, surface: "god_mode_earn" }]);
    expect(await calls(page, "offer")).toHaveLength(asked);
});

test("a computer has no numbers to text: Invite on every row, and the server isn't asked", async ({ page }) => {
    await start(page, { query: "&contacts=1&contactinvites=now", userAgent: COMPUTER, platform: "Windows" });
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(page.locator("#playCard [data-choice]").first()).toBeVisible();
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    await page.locator('[data-feed="school"]').click();
    await page.locator("#feedList [data-school-invite]").click();
    const sheet = page.getByRole("dialog", { name: "Invite Friends" });
    await expect(sheet.getByRole("button", { name: /^Invite / })).toHaveCount(3);
    await expect(sheet.getByRole("checkbox")).toHaveCount(0);
    expect(await calls(page, "offer")).toEqual([]);
});
