// "Invite 5 friends" lists your contacts, each with an Invite (iOS
// InviteFriendsView from GodModeEarnView and the God Mode card's open slot).
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const page5 = (page) => page.locator("#earnGodModeDialog");
const row = (page, name) => page5(page).getByRole("listitem").filter({ hasText: name });
const log = (page) => page.evaluate(() => window.inviteLog);
const credit = (surface) => ({ invite_origin: "god_mode_pitch", invite_surface: surface, share_channel: "other" });

async function signIn(page, query, { redesign = false, share = "ok" } = {}) {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.evaluate(async ({ demo, adapter, redesign, share }) => {
        const { DemoAPI } = await import(demo);
        const ValidAPI = Object.values(await import(adapter)).find((value) =>
            typeof value?.prototype?.createInvite === "function" && typeof value.prototype.recordInviteSent === "function");
        const create = DemoAPI.prototype.createInvite, config = DemoAPI.prototype.getConfig;
        window.inviteLog = { links: [], shared: [], copied: [], sent: 0 };
        if (redesign) DemoAPI.prototype.getConfig = async function () { return { ...await config.call(this), profile_redesign_enabled: true }; };
        // The real request body, with the demo's answer.
        DemoAPI.prototype.createInvite = async function (...args) {
            const client = Object.create(ValidAPI.prototype);
            client.request = async (_path, { body }) => { window.inviteLog.links.push(JSON.parse(body)); return create.apply(this, args); };
            return client.createInvite(...args);
        };
        DemoAPI.prototype.recordInviteSent = async () => { window.inviteLog.sent++; };
        Object.defineProperty(navigator, "share", { configurable: true, value: async (payload) => {
            if (share === "cancel") throw new DOMException("Canceled", "AbortError");
            window.inviteLog.shared.push(payload);
        } });
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (url) => { window.inviteLog.copied.push(url); } } });
    }, { demo: modulePath("demo-api.js"), adapter: modulePath("api.js"), redesign, share });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
}

async function openInvites(page) {
    await page.locator("#godModeCard").getByRole("button", { name: "Start God Mode" }).click();
    await page.locator("[data-earn-god-mode]").click();
    await page.locator('[data-earn-option="invite"]').click();
    await expect(page5(page)).toBeVisible();
}

for (const colorScheme of ["light", "dark"]) test(`Invite 5 friends lists contacts, most likely first, ${colorScheme}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await page.emulateMedia({ colorScheme });
    await signIn(page, "&contacts=1");
    await openInvites(page);
    await expect(page5(page).getByRole("listitem")).toHaveText([/Maya Lopez.*3 mutuals.*5 votes/s, /Diego Ramos.*1 mutual.*2 votes/s, /Priya Shah.*0 votes/s]);
    await expect(row(page, "Diego Ramos").getByRole("button", { name: "Invite Diego Ramos" })).toBeVisible();
    // The iPhone's order: Snapchat, then the people.
    const order = await page5(page).evaluate((sheet) => ["[data-share-god-mode-invite=snapchat]", ".play-invite-row", "[data-share-god-mode-invite=web]"]
        .map((selector) => sheet.querySelector(selector).getBoundingClientRect().top));
    expect(order).toEqual([...order].sort((first, second) => first - second));
    expect(await page5(page).evaluate((sheet) => sheet.scrollWidth <= sheet.clientWidth)).toBe(true);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath(`invite-list-${colorScheme}.png`), scale: "css", animations: "disabled" });
});

test("someone picked here gets the counting link in Messages, and their number stays out of the page and storage", async ({ page }) => {
    const printed = [];
    page.on("console", (message) => printed.push(message.text()));
    await signIn(page, "&webcontacts=web");
    await openInvites(page);
    await expect(page5(page).getByText("No contacts to invite")).toBeVisible();
    await expect(page5(page).getByText("Invite your friends to join Valid!")).toBeVisible();
    await page5(page).getByRole("button", { name: "Choose Friends" }).click();
    const picker = page.locator("#contactsSheet");
    await picker.getByRole("button", { name: "Choose Friends" }).click();
    await expect(picker.getByRole("heading", { name: "Friends Selected!" })).toBeVisible();
    await picker.getByRole("button", { name: "Done" }).click();

    // The people just picked joined the list; friends already on Valid are not in it.
    await expect(page5(page).getByRole("listitem")).toHaveCount(3);
    await expect(row(page, "Noah Williams")).toHaveCount(0);
    await row(page, "Zara Novak").getByRole("button", { name: "Invite Zara Novak" }).click();
    await expect(row(page, "Zara Novak")).toContainText("Invited");
    const opened = await page.evaluate(() => window.__validOpenedMessages);
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatch(/^sms:\+14155550123\?&body=https%3A%2F%2Fvalidapp\.lol%2Finvite%2F[^&]*$/);
    expect(await log(page)).toMatchObject({ links: [credit("god_mode_earn")], shared: [], copied: [] });
    await expect.poll(async () => (await log(page)).sent).toBe(1);
    // The others can still be invited.
    await expect(row(page, "Mila Fontaine").getByRole("button", { name: "Invite Mila Fontaine" })).toBeEnabled();

    expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toMatch(/555-?01\d\d/);
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toMatch(/555-?01\d\d/);
    expect(printed.join("\n")).not.toMatch(/555-?01\d\d/);
});

test("a contact whose number isn't here opens the share sheet with the same counting link", async ({ page }) => {
    await signIn(page, "&contacts=1");
    await openInvites(page);
    await row(page, "Maya Lopez").getByRole("button", { name: "Invite Maya Lopez" }).click();
    await expect(row(page, "Maya Lopez")).toContainText("Invited");
    const { links, shared } = await log(page);
    expect(links).toEqual([credit("god_mode_earn")]);
    expect(shared).toEqual([{ title: "Join me on Valid", text: "Join me on Valid — it’s more fun with classmates.", url: expect.stringContaining("/invite/") }]);
    expect(await page.evaluate(() => window.__validOpenedMessages)).toBeUndefined();
    // Opened again, every row can be invited, as on iPhone.
    await page5(page).getByRole("button", { name: "Close" }).click();
    await openInvites(page);
    await expect(row(page, "Maya Lopez").getByRole("button", { name: "Invite Maya Lopez" })).toBeVisible();
});

test("a cancelled share leaves Invite as it was and sends nothing", async ({ page }) => {
    await signIn(page, "&contacts=1", { share: "cancel" });
    await openInvites(page);
    const invite = row(page, "Maya Lopez").getByRole("button", { name: "Invite Maya Lopez" });
    await invite.click();
    await expect.poll(async () => (await log(page)).links.length).toBe(1);
    await expect(invite).toBeEnabled();
    await expect(invite).toHaveText("Invite");
    await expect(row(page, "Maya Lopez")).not.toContainText("Invited");
    expect(await log(page)).toMatchObject({ copied: [], sent: 0 });
});

test("an open slot on the God Mode card opens the same list", async ({ page }) => {
    await signIn(page, "&contacts=1", { redesign: true });
    await page.locator("#profileInviteCard .invite-slots").getByRole("button", { name: "Invite", exact: true }).click();
    await expect(page5(page)).toBeVisible();
    await row(page, "Diego Ramos").getByRole("button", { name: "Invite Diego Ramos" }).click();
    await expect(row(page, "Diego Ramos")).toContainText("Invited");
    expect((await log(page)).links).toEqual([credit("profile_invite")]);
});
