import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// People you know in the God Mode card's empty invite slots
// (ProfileInviteTrackerView). Demo people only.

const card = (page) => page.locator("#profileInviteCard");
const slots = (page) => card(page).locator(".invite-slots > *");
const friend = (page, name) => card(page).getByRole("button", { name: `Invite ${name}`, exact: true });
const list = (page) => page.locator("#earnGodModeDialog");
const log = (page) => page.evaluate(() => invites);
const profile = (page) => page.getByRole("button", { name: "Profile", exact: true }).click();
const reward = { surface: "profile_invite", godMode: true };

const person = (digit, name, extra = {}) => ({
    phone_number: digit.repeat(64), name, is_six7_user: false, user_id: null,
    recommendation_strength: 0, vote_count: 0, invite_suggested: false, ...extra,
});
const PEOPLE = [
    person("a", "Onda Valid", { is_six7_user: true, user_id: "classmate-9", recommendation_strength: 99 }),
    person("b", "Bea Sample", { recommendation_strength: 8, vote_count: 9 }),
    person("c", "Cam Tester", { invite_suggested: true, vote_count: 3 }),
    person("d", "Dee Example 🎈", { invite_suggested: true, vote_count: 6 }),
    person("e", "Eden Fixture", { recommendation_strength: 2 }),
];

async function open(page, { query = "", people = null, config = {}, status = {}, ...options } = {}) {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.evaluate(async ({ path, people, config, status, options }) => {
        const api = (await import(path)).DemoAPI.prototype;
        const { getConfig, getInviteStatus, createInvite, getAllContacts } = api;
        window.invites = { created: [], shared: [], reads: 0 };
        window.failContacts = options.failContacts;
        api.getConfig = async function () { return { ...await getConfig.call(this), profile_redesign_enabled: true, ...config }; };
        api.getInviteStatus = async function (...args) { return { ...await getInviteStatus.apply(this, args), ...status }; };
        api.createInvite = async function (...args) { invites.created.push(args.slice(1)); return createInvite.apply(this, args); };
        api.getAllContacts = async function (...args) {
            invites.reads++;
            if (window.failContacts) throw new Error("Offline");
            return people || getAllContacts.apply(this, args);
        };
        Object.defineProperty(navigator, "share", { configurable: true, value: async (data) => {
            if (options.cancel) throw new DOMException("Cancelled", "AbortError");
            invites.shared.push(data);
        } });
    }, { path: modulePath("demo-api.js"), people, config, status, options });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await profile(page);
    await expect(card(page)).toContainText("of 5 friends");
}

test("empty slots name people you know, most likely to join first, without opening Play", async ({ page }) => {
    await open(page, { people: PEOPLE, status: { god_mode_invite_progress: 0, god_mode_invite_pending: 1 } });
    await expect(friend(page, "Dee")).toBeVisible();
    expect(await slots(page).evaluateAll((all) => all.map((slot) => slot.className || slot.textContent))).toEqual([
        "invite-waiting", "invite-suggested", "invite-suggested", "invite-suggested", "invite-suggested",
    ]);
    // Suggested by votes, then connections; never someone on Valid.
    await expect(card(page).locator(".invite-suggested")).toHaveText(["DEDeeInvite", "CTCamInvite", "BSBeaInvite", "EFEdenInvite"]);
    await expect(card(page).getByRole("button", { name: "pick someone else" })).toBeVisible();
    await expect(card(page).getByRole("group")).toHaveAccessibleName("0 counted, 1 waiting, 4 empty");
    expect((await log(page)).reads).toBe(1);
});

test("with suggestions switched off the slots keep the plain order", async ({ page }) => {
    await open(page, { people: PEOPLE, config: { enable_invite_suggestions: false }, status: { god_mode_invite_progress: 0 } });
    await expect(card(page).locator(".invite-suggested em:first-of-type")).toHaveText(["Bea", "Eden", "Dee", "Cam"]);
    // One place left over: an open slot.
    await expect(slots(page).last()).toHaveText("+Invite");
});

test("a tap shares a link that counts, and the slot says Invited", async ({ page }) => {
    await open(page, { people: PEOPLE });
    await friend(page, "Dee").click();
    const invited = card(page).getByRole("button", { name: "Dee, Invited" });
    await expect(invited).toBeDisabled();
    await expect(invited).toHaveText("DEDeeInvited");
    const { created, shared } = await log(page);
    expect(created).toEqual([["web", reward]]);
    expect(shared).toEqual([{ title: "Join me on Valid", text: "Join me on Valid — it’s more fun with classmates.", url: expect.stringContaining("/invite/") }]);
    // It holds its place while this page is up, and names someone new after a reload.
    await page.locator('[data-panel="feed"].nav-item').click();
    await profile(page);
    await expect(card(page).locator(".invite-suggested em:first-of-type")).toHaveText(["Dee", "Cam", "Bea", "Eden"]);
    await open(page, { people: PEOPLE });
    await expect(card(page).locator(".invite-suggested em:first-of-type")).toHaveText(["Cam", "Bea", "Eden"]);
});

test("a cancelled share leaves the slot as it was", async ({ page }) => {
    await open(page, { people: PEOPLE, cancel: true });
    await friend(page, "Dee").click();
    await expect.poll(async () => (await log(page)).created.length).toBe(1);
    await expect(friend(page, "Dee")).toBeEnabled();
    await expect(friend(page, "Dee")).toHaveText("DEDeeInvite");
    expect(await page.evaluate(() => window.__validDemoInviteSends)).toBeUndefined();
});

test("someone picked on this phone is invited in Messages, and no number is kept", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phones only");
    await open(page, { query: "&webcontacts=web" });
    await expect(slots(page).last()).toHaveText("+Invite");
    await expect(card(page).locator(".invite-pick")).toHaveCount(0);
    await page.locator("#findContactsButton").click();
    const screen = page.getByRole("dialog", { name: "Contacts" });
    await screen.getByRole("button", { name: "Choose Friends" }).click();
    const sheet = page.locator("#contactsSheet");
    await sheet.getByRole("button", { name: "Choose Friends" }).click();
    await expect(sheet.getByRole("heading", { name: "Invite Friends" })).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).click();
    await page.goBack();
    // The card has the new friends at once.
    await expect(card(page).locator(".invite-suggested em:first-of-type")).toHaveText(["Zara", "Mila", "Theo"]);
    await friend(page, "Zara").click();
    await expect(card(page).getByRole("button", { name: "Zara, Invited" })).toBeVisible();
    const opened = await page.evaluate(() => window.__validOpenedMessages);
    expect(opened).toEqual([expect.stringMatching(/^sms:\+14155550123\?&body=https%3A%2F%2Fvalidapp\.lol%2Finvite%2F[^%]+$/)]);
    expect((await log(page)).created).toEqual([["other", reward]]);
    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.body.innerHTML]));
    expect(kept).not.toMatch(/555-?01/);
});

test("without contacts the slots stay open and lead to the invite list", async ({ page }) => {
    await open(page, { people: [] });
    await expect.poll(async () => (await log(page)).reads).toBe(1);
    await expect(slots(page).filter({ hasText: "Invite" })).toHaveText(["+Invite", "+Invite", "+Invite", "+Invite"]);
    await expect(card(page).locator(".invite-suggested, .invite-pick")).toHaveCount(0);
    await slots(page).last().click();
    await expect(list(page)).toContainText("No contacts to invite");
    await list(page).getByRole("button", { name: "Share invite link" }).click();
    await expect.poll(async () => (await log(page)).created).toEqual([["other", reward]]);
});

test("pick someone else opens the list, and its invites count too", async ({ page }) => {
    await open(page, { people: PEOPLE });
    await card(page).getByRole("button", { name: "pick someone else" }).click();
    await expect(list(page).locator(".play-invite-row strong")).toHaveText(["Dee Example", "Cam Tester", "Bea Sample", "Eden Fixture"]);
    await list(page).getByRole("button", { name: "Invite Cam Tester" }).click();
    await expect(list(page).locator(".play-invite-row").nth(1)).toContainText("Invited");
    expect((await log(page)).created).toEqual([["other", reward]]);
    await list(page).getByRole("button", { name: "Close" }).click();
    await expect(card(page).locator(".invite-suggested em:first-of-type")).toHaveText(["Dee", "Bea", "Eden"]);
});

test("nobody left to suggest: open slots and pick from your contacts", async ({ page }) => {
    await open(page, { people: PEOPLE.slice(0, 1) });
    await expect(card(page).locator(".invite-suggested")).toHaveCount(0);
    await card(page).getByRole("button", { name: "pick from your contacts" }).click();
    await expect(list(page)).toContainText("No contacts to invite");
});

test("a failed read is tried again on the next visit", async ({ page }) => {
    await open(page, { people: PEOPLE, failContacts: true });
    await expect.poll(async () => (await log(page)).reads).toBe(1);
    await expect(slots(page).last()).toHaveText("+Invite");
    await page.evaluate(() => { window.failContacts = false; });
    await page.locator('[data-panel="feed"].nav-item').click();
    await profile(page);
    await expect(friend(page, "Dee")).toBeVisible();
});

for (const width of [320, 390]) for (const colorScheme of ["light", "dark"]) test(`the slots fit ${width}px · ${colorScheme}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme });
    await open(page, { people: [...PEOPLE, person("f", "Maximiliana Longname", { invite_suggested: true, vote_count: 9 })], status: { god_mode_invite_progress: 0 } });
    await expect(friend(page, "Maximiliana")).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const boxes = await slots(page).evaluateAll((all) => all.map((slot) => { const { left, right } = slot.getBoundingClientRect(); return [left, right]; }));
    for (let index = 1; index < boxes.length; index++) expect(boxes[index][0]).toBeGreaterThanOrEqual(boxes[index - 1][1] - 0.5);
    expect(await card(page).evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await card(page).evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.screenshot({ path: info.outputPath(`slots-${width}-${colorScheme}.png`), animations: "disabled" });
});
