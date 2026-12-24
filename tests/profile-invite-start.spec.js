import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const card = page => page.locator("#profileInviteCard");
const share = page => card(page).locator('[data-profile-invite="imessage"]');
const links = page => page.evaluate(() => sentLinks);

async function open(page, mode, slowProfile = false) {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async ({ path, api, mode }) => {
        const { DemoAPI } = await import(path);
        // The production bundle minifies shared export names. Resolve the
        // real serializer before installing any of the demo overrides.
        const ValidAPI = Object.values(await import(api)).find(value =>
            typeof value?.prototype?.createInvite === "function" && typeof value.prototype.recordInviteSent === "function");
        if (!ValidAPI) throw new Error("Invite API missing from the tested build");
        if (mode === "aura-only" || mode === "inactive") {
            const config = DemoAPI.prototype.getConfig;
            DemoAPI.prototype.getConfig = async function () {
                return { ...await config.call(this), profile_redesign_enabled: true };
            };
            window.copies = [];
            Object.defineProperty(navigator, "clipboard", { value: { writeText: async url => { copies.push(url); } } });
        }
        const read = DemoAPI.prototype.getInviteStatus;
        window.inviteMode = mode;
        window.reads = 0;
        window.sentLinks = [];
        window.shares = 0;
        window.receipts = 0;
        DemoAPI.prototype.getInviteStatus = async function (...args) {
            window.client = this;
            reads++;
            if (inviteMode === "delay") await new Promise(resolve => { window.releaseRead = resolve; });
            if (inviteMode === "fail") throw new Error("Offline");
            const status = await read.apply(this, args);
            if (inviteMode === "partial" || inviteMode === "max-aura") return {
                god_mode_invite_goal: inviteMode === "partial" ? 7 : 5, aura_reward_progress: 3, aura_reward_max_reached: true,
                ...(inviteMode === "max-aura" && { god_mode_invite_progress: 1 }),
            };
            if (inviteMode === "ordinary") return { limit: 3, remaining: 1 };
            if (inviteMode === "aura-only" || inviteMode === "inactive") return {
                limit: 3, remaining: 1, aura_reward_goal: 3, aura_reward_progress: 1,
                aura_reward_amount: 50, aura_reward_max_reached: false,
                ...(inviteMode === "inactive" && {
                    god_mode_invite_goal: 0, god_mode_invite_progress: 0, god_mode_invite_goal_reached: false,
                }),
            };
            if (inviteMode === "reached") return { ...status, god_mode_invite_goal_reached: true };
            return status;
        };
        DemoAPI.prototype.createInvite = function (...args) {
            return ValidAPI.prototype.createInvite.call({
                request: async (_, { body }) => {
                    sentLinks.push(JSON.parse(body));
                    return { id: "demo-" + sentLinks.length, share_url: "https://example.invalid/invite/demo-" + sentLinks.length };
                },
            }, ...args);
        };
        DemoAPI.prototype.recordInviteSent = async () => { receipts++; };
        Object.defineProperty(navigator, "share", { value: async () => { shares++; } });
    }, { path: modulePath("demo-api.js"), api: modulePath("api.js"), mode });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    if (slowProfile) await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const read = DemoAPI.prototype.getProfile;
        DemoAPI.prototype.getProfile = async function (...args) {
            await new Promise(resolve => { window.releaseProfile = resolve; });
            return read.apply(this, args);
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await expect(share(page)).toBeVisible();
}

const reward = () => ({
    share_channel: test.info().project.name === "android" ? "other" : "imessage",
    invite_origin: "god_mode_pitch",
    invite_surface: "profile_invite",
});

test("a tap before progress arrives waits for the qualifying link", async ({ page }) => {
    await open(page, "delay");
    await page.waitForFunction(() => !!window.releaseRead);
    await share(page).click();
    await expect(card(page)).toHaveJSProperty("inert", true);
    expect(await links(page)).toEqual([]);
    expect(await page.evaluate(() => reads)).toBe(1);
    await page.evaluate(() => { window.inviteMode = "ready"; window.releaseRead(); });
    await expect.poll(() => links(page), { timeout: 2000 }).toEqual([reward()]);
    await expect.poll(() => page.evaluate(() => [shares, receipts])).toEqual([1, 1]);
    await expect(card(page)).toContainText(/1 of 5|1 \/ 5/);
});

test("a slow profile detail cannot hold the share behind unrelated requests", async ({ page }) => {
    await open(page, "ready", true);
    await page.waitForFunction(() => !!window.releaseProfile);
    await share(page).click();
    await expect.poll(() => links(page), { timeout: 2000 }).toEqual([reward()]);
    await expect.poll(() => page.evaluate(() => [shares, receipts])).toEqual([1, 1]);
});

test("a late Profile render keeps the invitation retry prompt", async ({ page }) => {
    await open(page, "delay", true);
    await page.waitForFunction(() => !!window.releaseProfile && !!window.releaseRead);
    await share(page).click();
    await page.evaluate(() => { window.inviteMode = "fail"; window.releaseRead(); });
    await expect(card(page)).toHaveJSProperty("inert", false);
    await page.evaluate(() => window.releaseProfile());
    await expect(page.locator("#profileStatus")).toBeEmpty();
    await expect(page.locator("#toast")).toBeVisible();
    await expect(page.locator("#toast")).toContainText("Try again");
    expect(await links(page)).toEqual([]);
});

for (const theme of ["light", "dark"]) test("a failed progress lookup never creates an ordinary link in " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    await open(page, "fail");
    await expect(page.locator("#profileStatus")).not.toContainText("Loading");
    await share(page).click();
    await expect(card(page)).toHaveJSProperty("inert", false);
    expect(await links(page)).toEqual([]);
    expect(await page.evaluate(() => [shares, receipts, reads])).toEqual([0, 0, 2]);
    await expect(page.locator("#toast")).toContainText("Try again");
    await page.screenshot({ path: info.outputPath("lookup-" + theme + ".png"), animations: "disabled", scale: "css" });
    await page.evaluate(() => { window.inviteMode = "ready"; });
    await share(page).click();
    await expect.poll(() => links(page)).toEqual([reward()]);
    await expect.poll(() => page.evaluate(() => [shares, receipts])).toEqual([1, 1]);
});

for (const mode of ["ordinary", "reached"]) test("a confirmed " + mode + " profile keeps its ordinary share", async ({ page }) => {
    await open(page, mode);
    await expect(page.locator("#profileStatus")).toBeEmpty();
    await share(page).click();
    await expect.poll(() => links(page)).toEqual([{ share_channel: "imessage" }]);
    await expect.poll(() => page.evaluate(() => [shares, receipts])).toEqual([1, 1]);
});

for (const [mode, theme] of [["aura-only", "light"], ["inactive", "dark"]]) test(
    `an ${mode} reward status keeps Aura in Contacts and ordinary invites neutral`, async ({ page }, info) => {
        await page.emulateMedia({ colorScheme: theme });
        await open(page, mode);
        await page.locator("#findContactsButton").click();
        await expect(page.locator("#inviteRewardCard")).toContainText("1 / 3 qualifying");
        await page.locator("#contactsScreen").getByRole("button", { name: "Back" }).click();
        await expect(card(page)).toContainText("Bring your friends in to unlock more polls", { timeout: 1500 });
        await expect(card(page).locator(".invite-counts, .profile-invite-progress")).toHaveCount(0);
        await card(page).screenshot({ path: info.outputPath("ordinary-" + theme + ".png"), animations: "disabled", scale: "css" });
        await share(page).click();
        await expect.poll(() => links(page)).toEqual([{ share_channel: "imessage" }]);
        await expect.poll(() => page.evaluate(() => [shares, receipts])).toEqual([1, 1]);
        const copy = card(page).getByRole("button", { name: "Copy link", exact: true });
        await expect(copy).toBeVisible({ timeout: 1500 });
        await copy.click();
        await expect.poll(() => links(page)).toEqual([{ share_channel: "imessage" }, { share_channel: "web" }]);
        await expect.poll(() => page.evaluate(() => [shares, receipts, copies])).toEqual([1, 2, ["https://example.invalid/invite/demo-2"]]);
        await page.locator("#godModeCard button").click();
        await expect(page.locator("#godModeInviteProgress")).toBeEmpty();
    });

test("a reached Aura limit stays separate from God Mode eligibility", async ({ page }) => {
    await open(page, "max-aura");
    await expect(card(page)).toContainText(/1 (of|\/) 5/, { timeout: 1500 });
    await share(page).click();
    await expect.poll(() => links(page), { timeout: 1500 }).toEqual([reward()]);
});

test("no Aura count is substituted when God Mode progress is missing", async ({ page }) => {
    await open(page, "partial");
    await expect(page.locator("#profileStatus")).toBeEmpty();
    await expect(card(page).locator(".invite-counts, .profile-invite-progress")).toHaveCount(0, { timeout: 1500 });
    await share(page).click();
    await expect.poll(() => links(page)).toEqual([reward()]);
    await page.locator("#godModeCard button").click();
    await expect(page.locator("#godModeInviteProgress")).toBeEmpty();
    await page.locator("[data-earn-god-mode]").click();
    await expect(page.locator("#godModeEarnInviteTitle")).toHaveText("Invite 7 friends", { timeout: 1500 });
    await expect(page.locator("#godModeEarnInviteSubtitle")).toHaveText("Earn God Mode when 7 friends join.");
});

test("an expired gesture requests another tap before creating any link", async ({ page }) => {
    await open(page, "delay");
    await page.waitForFunction(() => !!window.releaseRead);
    await share(page).click();
    await page.evaluate(() => {
        Object.defineProperty(navigator, "userActivation", { value: { isActive: false }, configurable: true });
        window.inviteMode = "ready";
        window.releaseRead();
    });
    await expect(card(page)).toHaveJSProperty("inert", false);
    expect(await links(page)).toEqual([]);
    await expect(page.locator("#toast")).toContainText("Tap again");
    await page.evaluate(() => { delete navigator.userActivation; });
    await share(page).click();
    await expect.poll(() => links(page)).toEqual([reward()]);
    await expect.poll(() => page.evaluate(() => [shares, receipts])).toEqual([1, 1]);
});

test("a late invite lookup does not share after leaving Profile", async ({ page }) => {
    await open(page, "delay");
    await page.waitForFunction(() => !!window.releaseRead);
    await share(page).click();
    await page.locator('[data-panel="feed"].nav-item').click();
    await page.evaluate(() => { window.inviteMode = "ready"; window.releaseRead(); });
    await expect(card(page)).toHaveJSProperty("inert", false);
    expect(await links(page)).toEqual([]);
    expect(await page.evaluate(() => [shares, receipts])).toEqual([0, 0]);
});

test("a previous session cannot block or unlock the next share", async ({ page }) => {
    await open(page, "delay");
    await page.waitForFunction(() => !!window.releaseRead);
    await share(page).click();
    await page.evaluate(() => {
        window.releaseFirst = window.releaseRead;
        window.releaseRead = null;
        client.sessionRevision = (client.sessionRevision || 0) + 1;
        window.dispatchEvent(new Event("valid:session-expired"));
    });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.waitForFunction(() => !!window.releaseRead);
    await expect(card(page)).toHaveJSProperty("inert", false, { timeout: 1000 });
    await share(page).click();
    await page.evaluate(() => window.releaseFirst());
    await expect(card(page)).toHaveJSProperty("inert", true);
    expect(await links(page)).toEqual([]);
    await page.evaluate(() => { window.inviteMode = "ready"; window.releaseRead(); });
    await expect.poll(() => links(page)).toEqual([reward()]);
    await expect.poll(() => page.evaluate(() => [shares, receipts])).toEqual([1, 1]);
});
