import { expect, test } from "@playwright/test";

// Contacts on the web (app/contacts/): the one Choose Friends flow, the
// Contacts screen and the Chrome card. Every state has a demo flag
// (?webcontacts=, app/contacts/demo.js).

async function signIn(page, webcontacts, extra = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&webcontacts=${webcontacts}${extra}`);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.locator("#appView")).toBeVisible();
}

async function openContacts(page) {
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#findContactsButton").click();
    const screen = page.getByRole("dialog", { name: "Contacts" });
    await expect(screen).toBeVisible();
    return screen;
}

/** The message in an address, as this browser hands it on. */
const textOf = (link) => decodeURIComponent(new URL(link).search.split("&body=")[1]);
/** What it says before the link, which is always whole and last. */
function wordsOf(link) {
    const [, words, url] = textOf(link).match(/^(.*?)(https:\/\/validapp\.lol\/invite\/[\w-]+)$/) || [];
    expect(url).toBeTruthy();
    return words.trimEnd();
}

test("Choose Friends: names at once, then Add and Invite, and everyone is in the app without a reload", async ({ page }) => {
    await signIn(page, "web");
    const screen = await openContacts(page);
    await expect(screen.getByRole("button", { name: "Choose Friends" })).toBeVisible();
    // Nothing to show or hide yet, so no switch.
    await expect(screen.getByRole("switch")).toHaveCount(0);
    await screen.getByRole("button", { name: "Choose Friends" }).click();
    const sheet = page.locator("#contactsSheet");
    await expect(sheet.getByRole("heading", { name: "Find your friends" })).toBeVisible();
    await expect(sheet).not.toContainText("text them");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();

    await expect(sheet.getByRole("heading", { name: "Friends Selected!" })).toBeVisible();
    await expect(sheet.getByRole("heading", { name: "Friends on Valid (3)" })).toBeVisible();
    await expect(sheet.getByRole("heading", { name: "Invite Friends" })).toBeVisible();
    // No number is in the page.
    expect(await sheet.innerHTML()).not.toMatch(/555-?01/);

    // The iPhone's Add rules: not a friend, already one, one who asked first.
    const row = (name) => sheet.getByRole("listitem").filter({ hasText: name });
    await expect(row("Noah Williams")).toContainText("Friends");
    await expect(row("Ava Patel").getByRole("button", { name: "Add back Ava Patel" })).toBeVisible();
    await row("Lena Ortiz").getByRole("button", { name: /^Add/ }).click();
    await expect(row("Lena Ortiz")).toContainText("Requested");

    // Messages to that person, from Jules, with the tracked link; the person sends it.
    await row("Zara Novak").getByRole("button", { name: "Invite Zara Novak" }).click();
    await expect(row("Zara Novak")).toContainText("Invited");
    const opened = await page.evaluate(() => window.__validOpenedMessages);
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatch(/^sms:\+14155550123\?&body=/);
    // Not on Valid hasn't been opened, so nobody's votes have been read: they aren't read for this.
    expect(wordsOf(opened[0])).toBe("Jules at Westview High School invited you to Valid!");
    await expect.poll(() => page.evaluate(() => window.__validDemoInviteSends?.length)).toBe(1);

    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(screen.getByRole("tab", { name: "Not on Valid (3)" })).toBeVisible();
    await expect(screen.getByRole("tab", { name: "On Valid (3)", exact: true })).toBeVisible();
    await expect(screen.getByRole("switch", { name: "Show all my contacts" })).toHaveAttribute("aria-checked", "true");

    // Explained once: the next tap goes straight to the picker.
    await page.evaluate(() => { window.__demoPickedContacts = [{ name: ["Casey Demo"], tel: ["4155550112"] }]; });
    await screen.getByRole("button", { name: "Choose More Friends" }).click();
    await expect(sheet.getByText("Casey Demo")).toBeVisible();
    await expect(sheet.getByRole("heading", { name: "Find your friends" })).toHaveCount(0);
    // Android Back closes the sheet, then the screen.
    await page.goBack();
    await expect(sheet).toHaveCount(0);
    await expect(screen).toBeVisible();
    await page.goBack();
    await expect(screen).toBeHidden();
    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
    expect(kept).not.toMatch(/555-?01/);

    // Who was invited is remembered for this account only.
    const invited = (count) => page.waitForFunction((count) => Object.keys(localStorage).filter((key) => key.startsWith("valid:play:suggested-invites:")).length === count, count, { timeout: 5000 });
    await invited(1);
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await invited(0);
    // Signing out reloads to the sign-in screen: closing the page mid-way hangs the run.
    await page.waitForURL(/\/app\/\?signin=1$/);
});

/** Three friends who aren't on Valid, picked in this tab: Zara, Mila and Theo, in the list's order. */
async function chooseThree(page) {
    const screen = await openContacts(page);
    await screen.getByRole("button", { name: /^Choose (More )?Friends$/ }).click();
    const sheet = page.locator("#contactsSheet");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();
    await expect(sheet.getByRole("heading", { name: "Friends on Valid (3)" })).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).click();
    await screen.getByRole("tab", { name: /^Not on Valid/ }).click();
    return screen;
}
const messages = (page) => page.evaluate(() => window.__validOpenedMessages || []);

test("Contacts: pick several, then Messages for one person at a time, each with their own link", async ({ page }) => {
    await actAs(page, CHROME_PHONE);
    await signIn(page, "web");
    const screen = await chooseThree(page);
    const row = (name) => screen.getByRole("checkbox", { name });
    await expect(screen.getByRole("checkbox")).toHaveCount(3);
    await expect(screen.getByRole("button", { name: /^Invite/ })).toHaveCount(0);
    // Anywhere on the row picks them, and again lets them go.
    await screen.getByText("Theo Lindqvist").click();
    await row("Mila Fontaine").click();
    await row("Zara Novak").click();
    await expect(row("Zara Novak")).toBeChecked();
    await expect(screen.getByRole("button", { name: "Invite 3" })).toBeInViewport();
    await row("Theo Lindqvist").click();
    await row("Theo Lindqvist").click();
    // The other tab and a new list change nothing.
    await screen.getByRole("tab", { name: /^On Valid/ }).click();
    await expect(screen.getByRole("button", { name: "Invite 3" })).toHaveCount(0);
    await screen.getByRole("tab", { name: /^Not on Valid/ }).click();
    await page.evaluate(() => window.dispatchEvent(new Event("valid:contacts-changed")));
    await expect(screen.getByRole("checkbox", { checked: true })).toHaveCount(3);

    await screen.getByRole("button", { name: "Invite 3" }).click();
    const next = screen.getByRole("button", { name: "Invite Mila Fontaine" });
    await expect(next).toBeVisible();
    await expect(screen.getByRole("listitem").filter({ hasText: "Zara Novak" })).toContainText("Invited");
    await expect(row("Zara Novak")).toHaveCount(0);
    // Mila's opens only from a tap.
    await page.waitForTimeout(400);
    expect(await messages(page)).toHaveLength(1);
    await next.click();
    await expect(screen.getByRole("button", { name: "Invite Theo Lindqvist" })).toBeVisible();

    // Stopped: whoever is left stays picked.
    await screen.getByRole("button", { name: "Not now" }).click();
    await expect(row("Theo Lindqvist")).toBeChecked();
    await screen.getByRole("button", { name: "Invite 1" }).click();
    await expect(screen.getByRole("button", { name: "Choose More Friends" })).toBeVisible();
    await expect(screen.getByText("Invited")).toHaveCount(3);
    const opened = await messages(page);
    expect(opened.map((link) => link.match(/^sms:\+1(\d{10})\?&body=/)?.[1])).toEqual(["4155550123", "4155550125", "4155550124"]);
    // Who it is from, never who it is to, and how many voted for them: not the row's own number (Zara's says 5).
    expect(opened.map(wordsOf).sort()).toEqual([
        "Jules at Westview High School invited you to Valid!",
        "Jules at Westview High School invited you to Valid! You have 1 vote.",
        "Jules at Westview High School invited you to Valid! You have 3 votes.",
    ]);
    expect(new Set(opened.map((link) => link.split("body=")[1])).size).toBe(3);
    await expect.poll(() => page.evaluate(() => window.__validDemoInviteSends?.length)).toBe(3);
});

/** Contacts with the viewer's own profile and the votes the server answers (a function run in the page). */
async function chooseThreeAs(page, { profile = {}, votes = () => ({ votes_waiting: [] }) } = {}) {
    await actAs(page, CHROME_PHONE);
    await page.goto("/app/?demo=1&signin=1&recap=off&webcontacts=web");
    await page.evaluate(`window.__votesAnswer = ${votes}`);
    await page.evaluate(async (profile) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { getProfile } = DemoAPI.prototype;
        DemoAPI.prototype.getProfile = async function (id) { return { ...(await getProfile.call(this, id)), ...(id === this.user.id && profile) }; };
        window.__votesReads = 0;
        window.__demoVotesWaiting = async () => {
            window.__votesReads += 1;
            const answer = await window.__votesAnswer();
            window.__votesAnswered = true;
            return answer;
        };
    }, profile);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    return chooseThree(page);
}
async function inviteMila(page, screen) {
    await screen.getByRole("checkbox", { name: "Mila Fontaine" }).click();
    await screen.getByRole("button", { name: "Invite 1" }).click();
    await expect.poll(async () => (await messages(page)).length).toBe(1);
    return wordsOf((await messages(page))[0]);
}

for (const [profile, words] of [
    [{ first_name: "  Mo & D'Arcy 🌸 ", school_name: "St. Mary's & Trinity" }, "Mo ＆ D'Arcy 🌸 at St. Mary's ＆ Trinity invited you to Valid!"],
    [{ first_name: "Maya", school_name: null }, "Maya invited you to Valid!"],
    [{ first_name: " " }, ""],
]) {
    test(`Contacts: the text of ${JSON.stringify(profile)}`, async ({ page }) => {
        const screen = await chooseThreeAs(page, { profile });
        expect(await inviteMila(page, screen)).toBe(words);
    });
}

for (const [name, votes] of [
    ["never comes", () => new Promise(() => {})],
    ["fails", () => Promise.reject(Object.assign(new Error("Unavailable"), { status: 503 }))],
    ["is switched off", () => ({})],
]) {
    test(`Contacts: when the count ${name}, the text goes at once without it`, async ({ page }) => {
        const screen = await chooseThreeAs(page, { votes });
        await expect.poll(() => page.evaluate(() => [window.__votesReads, Boolean(window.__votesAnswered)])).toEqual([1, name === "is switched off"]);
        expect(await inviteMila(page, screen)).toBe("Jules at Westview High School invited you to Valid!");
    });
}

test("Contacts: most mutuals first, then votes, then by name, and nothing about rewards", async ({ page }) => {
    await signIn(page, "web");
    await page.evaluate(() => {
        const people = [["Luke Moreau"], ["Noor Haddad", 1, 9, true], ["Mei Tanaka", 3, 5], ["Jalen Brooks", 3, 7], ["Ava Lindqvist"]];
        window.__demoPickedContacts = people.map(([name], index) => ({ name: [name], tel: [`415555013${index}`] }));
        window.__demoContactCounts = Object.fromEntries(people.map(([name, recommendation_strength = 0, vote_count = 0, invite_suggested = false]) => [name, { recommendation_strength, vote_count, invite_suggested }]));
    });
    const screen = await openContacts(page);
    await expect(screen.getByRole("button", { name: "Choose Friends" })).toBeVisible();
    await expect(screen).not.toContainText(/reward|aura|unlock/i);
    await screen.getByRole("button", { name: "Choose Friends" }).click();
    const sheet = page.locator("#contactsSheet");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(screen.getByRole("listitem").locator(".contacts-copy strong")).toHaveText(["Jalen Brooks", "Mei Tanaka", "Noor Haddad", "Ava Lindqvist", "Luke Moreau"]);
    await expect(screen.getByRole("listitem").first()).toContainText("3 mutuals · 7 votes");
    await expect(screen).not.toContainText(/reward|aura|unlock/i);
});

test("a contact's own Invite says the votes when Contacts has read them already", async ({ page }) => {
    const screen = await chooseThreeAs(page, { votes: () => ({ votes_waiting: [{ phone_number: "a4a1a5a5a5a5a0a1a2a3".padStart(64, "0"), voters: 2 }] }) });
    await expect.poll(() => page.evaluate(() => window.__votesAnswered)).toBe(true);
    await page.evaluate(() => { window.__demoPickedContacts = [{ name: ["Zara Novak"], tel: ["4155550123"] }]; });
    await screen.getByRole("button", { name: "Choose More Friends" }).click();
    await page.locator("#contactsSheet").getByRole("button", { name: "Invite Zara Novak" }).click();
    await expect.poll(async () => (await messages(page)).map(wordsOf)).toEqual(["Jules at Westview High School invited you to Valid! You have 2 votes."]);
    expect(await page.evaluate(() => window.__votesReads)).toBe(1);
});

test("Contacts: the votes are read once for the people there, and again only for somebody new", async ({ page }) => {
    const screen = await chooseThreeAs(page);
    const reads = () => page.evaluate(() => window.__votesReads);
    await expect.poll(reads).toBe(1);
    await screen.getByRole("checkbox", { name: "Mila Fontaine" }).click();
    await screen.getByRole("tab", { name: /^On Valid/ }).click();
    await screen.getByRole("tab", { name: /^Not on Valid/ }).click();
    await page.evaluate(() => window.dispatchEvent(new Event("valid:contacts-changed")));
    await page.waitForTimeout(300);
    expect(await reads()).toBe(1);
    await page.evaluate(() => { window.__demoPickedContacts = [{ name: ["Casey Demo"], tel: ["4155550112"] }]; });
    await screen.getByRole("checkbox", { name: "Mila Fontaine" }).click();
    await screen.getByRole("button", { name: "Choose More Friends" }).click();
    await expect(page.locator("#contactsSheet").getByText("Casey Demo")).toBeVisible();
    await expect.poll(reads).toBe(2);
});

test("Contacts: without a number to text there is nothing to pick, and Invite stays", async ({ page }) => {
    await actAs(page, CHROME_PHONE);
    await signIn(page, "iphone-on");
    const screen = await openContacts(page);
    await screen.getByRole("tab", { name: "Not on Valid (61)" }).click();
    await expect(screen.getByRole("button", { name: "Invite Zara Novak" })).toBeVisible();
    await expect(screen.getByRole("checkbox")).toHaveCount(0);
    // Picked in this tab: circles for those three, and Invite for everybody else.
    await page.goBack();
    await chooseThree(page);
    await screen.getByRole("button", { name: "Show more" }).click();
    await expect(screen.getByRole("checkbox")).toHaveCount(3);
    await expect(screen.getByRole("button", { name: /^Invite / })).toHaveCount(60);
});

test.describe("on a computer", () => {
    test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" });
    test("Contacts keeps an Invite for each person", async ({ page }) => {
        await signIn(page, "web");
        await page.evaluate(() => { window.__votesReads = 0; window.__demoVotesWaiting = () => { window.__votesReads += 1; return {}; }; });
        const screen = await chooseThree(page);
        await expect(screen.getByRole("button", { name: /^Invite / })).toHaveCount(3);
        await expect(screen.getByRole("checkbox")).toHaveCount(0);
        await expect(screen.getByRole("button", { name: "Choose More Friends" })).toBeVisible();
        // No text goes from here, so nothing is read for one.
        expect(await page.evaluate(() => window.__votesReads)).toBe(0);
    });
});

test("a failed upload keeps the picks with one Try again", async ({ page }) => {
    await signIn(page, "fail");
    const screen = await openContacts(page);
    await screen.getByRole("button", { name: "Choose Friends" }).click();
    const sheet = page.locator("#contactsSheet");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();
    await expect(sheet.getByText("Your contacts didn't sync. Check your connection and try again.")).toBeVisible();
    await expect(sheet.getByText("Zara Novak")).toBeVisible();
    await expect(sheet.getByRole("heading", { name: "Invite Friends" })).toHaveCount(0);
    await sheet.getByRole("button", { name: "Try again" }).click();
    await expect(sheet.getByRole("heading", { name: "Friends on Valid (3)" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("a server that says nothing about the picks is never read as nobody on Valid", async ({ page }) => {
    await signIn(page, "old");
    const screen = await openContacts(page);
    await expect(screen.getByRole("switch")).toHaveCount(0);
    await screen.getByRole("button", { name: "Choose Friends" }).click();
    const sheet = page.locator("#contactsSheet");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();
    await expect(sheet.getByRole("button", { name: "Invite Lena Ortiz" })).toBeVisible();
    await expect(sheet).not.toContainText("on Valid");
});

test("somebody the server leaves out looks exactly like somebody who isn't on Valid", async ({ page }) => {
    await signIn(page, "web");
    const screen = await openContacts(page);
    // Sol is uploaded and never listed. Zara is listed, with mutuals and votes.
    await page.evaluate(() => {
        window.__demoPickedContacts = [["Lena Ortiz", 120], ["Sol Reyes", 126], ["Zara Novak", 123], ["Theo Lindqvist", 124]].map(([name, last]) => ({ name: [name], tel: [`4155550${last}`] }));
    });
    await screen.getByRole("button", { name: "Choose Friends" }).click();
    const sheet = page.locator("#contactsSheet");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();
    const others = sheet.getByRole("region", { name: "Invite Friends" }).getByRole("listitem");
    await expect(others.locator("strong")).toHaveText(["Sol Reyes", "Zara Novak", "Theo Lindqvist"]);
    await expect(sheet.getByRole("region")).toHaveCount(2);
    const rows = () => others.evaluateAll((items) => items.map((item) => item.outerHTML
        .replaceAll(item.querySelector("strong").textContent, "NAME").replace(/pick-\d+/g, "ID").replace(/>[A-Z]{2}</, ">AB<")));
    expect(new Set(await rows()).size).toBe(1);
    for (const name of ["Sol Reyes", "Zara Novak", "Theo Lindqvist"]) {
        await sheet.getByRole("button", { name: `Invite ${name}` }).click();
        await expect(others.filter({ hasText: name })).toContainText("Invited");
    }
    expect(new Set(await rows()).size).toBe(1);
});

test("with the switch off only the picks show, everyone with it on, nobody after it is turned off", async ({ page }) => {
    await signIn(page, "iphone");
    const screen = await openContacts(page);
    const toggle = screen.getByRole("switch", { name: "Show all my contacts" });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(screen.getByRole("tab", { name: "Not on Valid (1)" })).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(screen.getByRole("tab", { name: "Not on Valid (61)" })).toBeVisible();
    await toggle.click();
    const confirm = page.getByRole("dialog", { name: "Turn this off?" });
    await expect(confirm).toContainText("This empties your contacts on the web, including the friends you picked.");
    await confirm.getByRole("button", { name: "Turn off" }).click();
    await expect(screen.getByRole("button", { name: "Choose Friends" })).toBeVisible();
    await expect(screen.getByRole("tab")).toHaveCount(0);
    // It can be turned back on, now or on the next visit.
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await page.goBack();
    await expect(screen).toBeHidden();
    await page.locator("#findContactsButton").click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await toggle.click();
    await expect(screen.getByRole("tab", { name: "Not on Valid (61)" })).toBeVisible();
});

test("a saved switch stays saved when the list can't be read after it", async ({ page }) => {
    await signIn(page, "iphone-on");
    const screen = await openContacts(page);
    const toggle = screen.getByRole("switch", { name: "Show all my contacts" });
    await expect(screen.getByRole("tab", { name: "Not on Valid (61)" })).toBeVisible();
    await page.evaluate(() => {
        window.__demoContactsReadError = true;
        window.addEventListener("valid:contacts-changed", () => { window.contactsChanged = true; });
    });
    await toggle.click();
    await page.getByRole("button", { name: "Turn off" }).click();
    // Everybody goes at once, here and in Play, invites, New Chat and Send To.
    await expect(screen.getByRole("tab")).toHaveCount(0);
    await expect(screen.getByRole("button", { name: "Choose Friends" })).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(screen).not.toContainText("save your change");
    expect(await page.evaluate(() => window.contactsChanged)).toBe(true);

    await toggle.click();
    await expect(screen.getByText("Couldn't load your contacts.")).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(screen).not.toContainText("save your change");
    await page.evaluate(() => { window.__demoContactsReadError = false; });
    await screen.getByRole("button", { name: "Try again" }).click();
    await expect(screen.getByRole("tab", { name: "Not on Valid (61)" })).toBeVisible();

    // A save that fails says so, and nothing moves.
    await page.evaluate(() => { window.__demoContactSettingsError = true; });
    await toggle.click();
    await page.getByRole("button", { name: "Turn off" }).click();
    await expect(screen).toContainText("save your change");
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(screen.getByRole("tab", { name: "Not on Valid (61)" })).toBeVisible();
});

test("turning the switch off stops an upload, and nobody in it comes back as picked", async ({ page }) => {
    await signIn(page, "iphone-on");
    const screen = await openContacts(page);
    // 300 people: two requests. The first is held open while the switch goes off.
    await page.evaluate(() => {
        window.uploads = 0;
        const held = new Promise((resolve) => { window.finishUpload = resolve; });
        window.__demoContactsUpload = () => { window.uploads += 1; return held; };
        window.__demoPickedContacts = ["415", "510", "650"].flatMap((area) => Array.from({ length: 100 }, (_, index) => ({ name: ["Riley Demo"], tel: [`${area}55501${String(index).padStart(2, "0")}`] })));
    });
    await screen.getByRole("button", { name: "Choose More Friends" }).click();
    const sheet = page.locator("#contactsSheet");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();
    await expect.poll(() => page.evaluate(() => window.uploads)).toBe(1);
    await sheet.getByRole("button", { name: "Done" }).click();
    await screen.getByRole("switch").click();
    await page.getByRole("button", { name: "Turn off" }).click();
    await page.waitForTimeout(300);
    await page.evaluate(() => window.finishUpload());

    const empty = async () => {
        await expect(screen.getByRole("button", { name: "Choose Friends" })).toBeVisible();
        await expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "false");
        await expect(screen.getByRole("tab")).toHaveCount(0);
    };
    await empty();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.uploads)).toBe(1);
    // The server has nobody marked as picked either.
    await page.goBack();
    await expect(screen).toBeHidden();
    await page.locator("#findContactsButton").click();
    await page.waitForTimeout(300);
    await empty();
});

// Jason, 12-24: a new account is made in Chrome on Android and in the app on an iPhone. Log in stays.
const elsewhere = (page) => page.locator("#signupElsewhere");
const APP_STORE = "https://apps.apple.com/us/app/valid-compliment-classmates/id6755367062";
test("Samsung: a new account is made in Chrome, with the invite, and Log in stays", async ({ page }) => {
    await page.goto("/app/?demo=1&signup=1&webcontacts=samsung&invite=demo-invite-token");
    await expect(elsewhere(page)).toContainText("Valid works best in Chrome");
    await expect(elsewhere(page).getByRole("link", { name: "Open in Chrome" })).toHaveAttribute("href", /^intent:\/\/validapp\.lol\/app\/\?signup=1&invite=demo-invite-token#Intent;scheme=https;package=com\.android\.chrome;/);
    await expect(page.getByRole("button", { name: "Not now" })).toHaveCount(0);
    await expect(page.locator("#signupAgeWheel")).toBeHidden();
    await expect(page.getByRole("button", { name: "Get Started!" })).toBeHidden();
    // Enter on the hidden step goes nowhere, with an age the browser put back.
    await page.evaluate(() => { document.querySelector("#signupAge").value = "16"; document.querySelector(".signup-age-step [data-signup-next]").disabled = false; document.querySelector("#signupForm").requestSubmit(); });
    await page.waitForTimeout(200);
    await expect(elsewhere(page)).toBeVisible();
    const login = page.getByRole("button", { name: /Log in/ });
    await expect(login).toBeInViewport();
    await login.click();
    // The demo signs in with the tap.
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
});

// Jason: every Android browser that isn't Chrome, and only those.
const ANDROID = "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const chromium = (name) => [{ brand: name, version: "131" }, { brand: "Chromium", version: "131" }, { brand: "Not_A Brand", version: "24" }];
const CHROME_PHONE = { userAgent: ANDROID, brands: chromium("Google Chrome") };
const BROWSERS = [
    ["Samsung Internet", true, { userAgent: ANDROID.replace("Chrome/", "SamsungBrowser/27.0 Chrome/") }],
    ["Firefox", true, { userAgent: "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0" }],
    ["Edge", true, { userAgent: `${ANDROID} EdgA/131.0.0.0`, brands: chromium("Microsoft Edge") }],
    ["Opera", true, { userAgent: `${ANDROID} OPR/86.0.0.0`, brands: chromium("Opera") }],
    ["Brave by its brand", true, { userAgent: ANDROID, brands: chromium("Brave") }],
    ["Brave by its own mark", true, { userAgent: ANDROID, brave: true }],
    ["DuckDuckGo", true, { userAgent: `${ANDROID} DuckDuckGo/5`, brands: chromium("DuckDuckGo") }],
    ["Chrome", false, CHROME_PHONE],
    ["the installed app", false, { userAgent: ANDROID.replace("Chrome/", "SamsungBrowser/27.0 Chrome/"), standalone: true }],
    ["Instagram's own browser", false, { userAgent: ANDROID.replace("; K)", "; K; wv)") + " Instagram 360.0.0.0", brands: chromium("Android WebView") }],
    ["Facebook's own browser", false, { userAgent: `${ANDROID} [FB_IAB/FB4A;FBAV/490.0.0.0;]` }],
    ["Firefox on an iPhone", false, { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15", platform: "iOS" }],
    ["Edge on a computer", false, { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0", brands: chromium("Microsoft Edge"), platform: "Windows" }],
];
const IPHONE = (os) => ({ userAgent: `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1`, platform: "iOS" });
const actAs = (page, browser, before = {}) => page.addInitScript(({ userAgent, brands, brave, standalone, touchPoints, platform = "Android", before }) => {
    const set = (key, value) => Object.defineProperty(navigator, key, { configurable: true, get: () => value });
    set("userAgent", userAgent);
    set("userAgentData", brands ? { brands, platform, mobile: platform === "Android" } : undefined);
    set("standalone", standalone === true);
    if (touchPoints) set("maxTouchPoints", touchPoints);
    if (brave) set("brave", { isBrave: async () => true });
    for (const [key, value] of Object.entries(before)) sessionStorage.setItem(key, value);
}, { ...browser, before });
const signsUpHere = async (page) => {
    await expect(page.locator("#signupAgeWheel")).toBeVisible();
    await page.waitForTimeout(400);
    await expect(elsewhere(page)).toBeHidden();
    await page.locator("[data-signup-age='16']").click();
    await page.getByRole("button", { name: "Get Started!" }).click();
    await expect(page.locator(".signup-age-step")).toBeHidden();
};
for (const [name, chrome, browser] of BROWSERS.filter(([name]) => name !== "Firefox on an iPhone")) {
    test(`a new account ${chrome ? "is made in Chrome, not in" : "can be made in"} ${name}`, async ({ page }) => {
        await actAs(page, browser);
        await page.goto("/app/?demo=1&signup=1");
        if (!chrome) return signsUpHere(page);
        await expect(elsewhere(page).getByRole("link", { name: "Open in Chrome" })).toHaveAttribute("href", /^intent:.*package=com\.android\.chrome;/);
        await expect(page.locator("#signupAgeWheel")).toBeHidden();
    });
}
for (const [name, browser] of [
    ["Safari", IPHONE("18_6")],
    ["the oldest iOS the app runs on", IPHONE("18_2")],
    ["Chrome", { userAgent: IPHONE("18_5").userAgent.replace("Version/18.0", "CriOS/131.0.0.0"), platform: "iOS" }],
    ["Firefox", { userAgent: IPHONE("18_1").userAgent.replace("18_1", "26_0").replace("Version/18.0", "FxiOS/133.0"), platform: "iOS" }],
    ["Instagram's own browser", { userAgent: `${IPHONE("18_6").userAgent} Instagram 360.0.0.0`, platform: "iOS" }],
    ["the Home Screen app", { ...IPHONE("18_6"), standalone: true }],
    ["an iPad that says it is a Mac", { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15", platform: "MacIntel", touchPoints: 5 }],
]) {
    test(`a new account on an iPhone is made in the app: ${name}`, async ({ page }) => {
        await actAs(page, browser);
        await page.goto("/app/?demo=1&signup=1&invite=demo-invite-token");
        await expect(elsewhere(page).getByRole("link", { name: "Download on the App Store" })).toHaveAttribute("href", APP_STORE);
        await expect(elsewhere(page).getByText("Valid works best in Chrome")).toBeHidden();
        await expect(page.locator("#signupAgeWheel")).toBeHidden();
        await page.getByRole("button", { name: /Log in/ }).click();
        await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
    });
}
test("an iPhone too old for the app signs up here", async ({ page }) => {
    await actAs(page, IPHONE("17_7"));
    await page.goto("/app/?demo=1&signup=1");
    await signsUpHere(page);
});
const heldScore = { "valid:quiz-claim": JSON.stringify({ key: "a".repeat(64) }) };
for (const [name, browser] of [["Samsung Internet", BROWSERS[0][2]], ["an iPhone too old for the app", IPHONE("18_1")]]) {
    test(`a Smartest School score waiting in this tab is not left behind: ${name}`, async ({ page }) => {
        await actAs(page, browser, heldScore);
        await page.goto("/app/?demo=1&signup=1&quiz=rankings");
        await signsUpHere(page);
    });
}
test("a Smartest School score does not keep an iPhone from the app", async ({ page }) => {
    await actAs(page, IPHONE("18_6"), heldScore);
    await page.goto("/app/?demo=1&signup=1&quiz=rankings");
    await expect(elsewhere(page).getByRole("link", { name: "Download on the App Store" })).toHaveAttribute("href", APP_STORE);
    await expect(page.locator("#signupAgeWheel")).toBeHidden();
});
