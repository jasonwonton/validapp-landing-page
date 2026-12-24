import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const now = Date.UTC(2026, 11, 23, 12);
const profile = page => page.getByRole("button", { name: "Profile", exact: true }).click();
const tracker = page => page.locator("#profileInviteCard");

async function setup(page) {
    await page.clock.setFixedTime(now);
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function () {
            return { ...await config.call(this), profile_redesign_enabled: true };
        };
        const read = DemoAPI.prototype.getInviteStatus;
        window.invites = { reads: 0, joined: 1 };
        DemoAPI.prototype.getInviteStatus = async function () {
            invites.client = this;
            invites.reads++;
            const count = invites.joined;
            if (invites.delay) {
                invites.delay = false;
                await new Promise(resolve => { invites.release = resolve; });
            }
            if (invites.fail) throw new Error("Offline");
            return { ...await read.call(this), god_mode_invite_progress: count };
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await profile(page);
    await expect(tracker(page)).toContainText("1 of 5 friends");
    await expect(page.locator("#profileStatus")).toBeEmpty();
}

async function returnToProfile(page, elapsed) {
    await page.locator('[data-panel="feed"].nav-item').click();
    await page.clock.setFixedTime(now + elapsed);
    await profile(page);
}

for (const theme of ["light", "dark"]) test("Profile refreshes verified joins on a later visit in " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    await setup(page);
    const initial = await page.evaluate(() => { invites.joined = 2; return invites.reads; });
    await returnToProfile(page, 10_000);
    await expect(tracker(page)).toContainText("1 of 5 friends");
    expect(await page.evaluate(() => invites.reads)).toBe(initial);
    await returnToProfile(page, 61_000);
    await expect(tracker(page)).toContainText("2 of 5 friends", { timeout: 2000 });
    await expect(tracker(page).locator(".invite-counted")).toHaveCount(2);
    expect(await page.evaluate(() => invites.reads)).toBe(initial + 1);
    await tracker(page).evaluate(card => card.scrollIntoView({ block: "center", behavior: "instant" }));
    await tracker(page).screenshot({ path: info.outputPath("progress-" + theme + ".png"), animations: "disabled", scale: "css" });
});

test("a delayed Profile count leaves the page usable and cannot overwrite newer Earn progress", async ({ page }) => {
    await setup(page);
    await page.evaluate(() => { invites.joined = 2; invites.delay = true; });
    await returnToProfile(page, 61_000);
    await page.waitForFunction(() => !!invites.release, null, { timeout: 2000 });
    await expect(page.locator("#profileStatus")).toBeEmpty();
    await expect(tracker(page)).toContainText("1 of 5 friends");
    await page.evaluate(() => { invites.joined = 3; });
    await page.locator("#godModeCard button").click();
    await expect(page.locator("#godModeInviteProgress")).toHaveText("3/5");
    await page.locator("#godModePitchDialog").getByText("Maybe later").click();
    await page.evaluate(() => { invites.release(); });
    await returnToProfile(page, 62_000);
    await expect(tracker(page)).toContainText("3 of 5 friends");
});

test("a failed count keeps prior progress until the next refresh", async ({ page }) => {
    await setup(page);
    const initial = await page.evaluate(() => { invites.fail = true; return invites.reads; });
    await returnToProfile(page, 61_000);
    await expect.poll(() => page.evaluate(() => invites.reads), { timeout: 2000 }).toBe(initial + 1);
    await expect(tracker(page)).toContainText("1 of 5 friends");
    await page.evaluate(() => { invites.fail = false; invites.joined = 2; });
    await returnToProfile(page, 122_000);
    await expect(tracker(page)).toContainText("2 of 5 friends");
});

test("a late Profile count cannot follow the same account into a new sign-in", async ({ page }) => {
    await setup(page);
    await page.evaluate(() => { invites.delay = true; invites.joined = 4; });
    await returnToProfile(page, 61_000);
    await page.waitForFunction(() => !!invites.release, null, { timeout: 2000 });
    await page.evaluate(() => {
        const client = invites.client;
        client.saveSession({ user: { id: client.user.id } });
        client.sessionRevision = (client.sessionRevision || 0) + 1;
        invites.release();
    });
    await returnToProfile(page, 62_000);
    await expect(tracker(page)).toContainText("1 of 5 friends");
});

test("a fresh Profile read supersedes a stalled read even when the older one finishes first", async ({ page }) => {
    await setup(page);
    await page.evaluate(() => { invites.delay = true; invites.joined = 2; });
    await returnToProfile(page, 61_000);
    await page.waitForFunction(() => !!invites.release);
    await expect(page.locator("#profileStatus")).toBeEmpty();
    await page.evaluate(() => {
        invites.finishFirst = invites.release;
        invites.release = null;
        invites.delay = true;
        invites.joined = 3;
    });
    await returnToProfile(page, 122_000);
    await page.waitForFunction(() => !!invites.release);
    await page.evaluate(() => { invites.finishFirst(); });
    await expect(tracker(page)).toContainText("1 of 5 friends");
    await page.evaluate(() => { invites.release(); });
    await expect(tracker(page)).toContainText("3 of 5 friends");
});

for (const delayed of ["opening Earn", "previous share"]) test(`a late count from ${delayed} cannot undo a newer share refresh`, async ({ page }) => {
    await setup(page);
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {} } }));
    await page.locator("#godModeCard button").click();
    await page.locator("[data-earn-god-mode]").click();
    await page.evaluate(open => { invites.delay = open; }, delayed === "opening Earn");
    await page.locator('[data-earn-option="invite"]').click();
    const sheet = page.locator("#earnGodModeDialog");
    const copy = sheet.getByRole("button", { name: "Copy link", exact: true });
    if (delayed === "previous share") {
        await page.evaluate(() => { invites.delay = true; });
        await copy.click();
    }
    await page.waitForFunction(() => !!invites.release);
    await page.evaluate(() => { invites.joined = 3; });
    await copy.click();
    await expect(sheet).toContainText("Invites: 3/5");
    await page.evaluate(() => invites.release());
    await expect(sheet).toContainText("Invites: 3/5", { timeout: 1000 });
    await expect(tracker(page)).toContainText("3 of 5 friends");

    // A new server answer can legitimately lower the count.
    await page.evaluate(() => { invites.joined = 2; });
    await copy.click();
    await expect(sheet).toContainText("Invites: 2/5");
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(tracker(page)).toContainText("2 of 5 friends");
});

for (const source of ["pitch", "Contacts", "Play"]) test(`a delayed ${source} count cannot overwrite a later Earn result`, async ({ page }) => {
    await setup(page);
    await page.evaluate(() => { invites.joined = 2; invites.delay = true; });
    if (source === "Play") await page.getByRole("button", { name: "Play", exact: true }).click();
    if (source === "Contacts") await page.locator("#findContactsButton").click();
    if (source === "pitch") await page.locator("#godModeCard button").click();
    await page.waitForFunction(() => !!invites.release);
    if (source === "Play") await profile(page);
    if (source === "Contacts") await page.locator("#contactsScreen").getByRole("button", { name: "Back" }).click();
    await page.evaluate(() => { invites.joined = 3; });
    if (source !== "pitch") await page.locator("#godModeCard button").click();
    await page.locator("[data-earn-god-mode]").click();
    await expect(page.locator("#godModeEarnInviteSubtitle")).toHaveText("3/5");
    await page.locator("#godModeEarnChooserDialog [data-close-dialog]").click();
    await page.evaluate(() => invites.release());
    await returnToProfile(page, 10_000);
    await expect(tracker(page)).toContainText("3 of 5 friends", { timeout: 1000 });
});

// A share receipt can finish before the friend signs up. They join while
// the inviter is in Messages, without navigating away inside the PWA.
async function returnFromMessages(page, joined) {
    return page.evaluate(count => {
        const before = invites.reads;
        for (const hidden of [true, false]) {
            Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
            Object.defineProperty(document, "visibilityState", { configurable: true, value: hidden ? "hidden" : "visible" });
            if (hidden) invites.joined = count;
            document.dispatchEvent(new Event("visibilitychange"));
        }
        return before;
    }, joined);
}

for (const [surface, theme] of [["Profile", "light"], ["Earn", "dark"]]) test(`returning from Messages refreshes ${surface} once after a completed invite`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    await setup(page);
    await page.evaluate(() => {
        invites.shares = 0;
        Object.defineProperty(navigator, "share", { value: async () => { invites.shares++; } });
        Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { invites.shares++; } } });
    });
    const earn = page.locator("#earnGodModeDialog");
    if (surface === "Earn") {
        await page.locator("#godModeCard button").click();
        await page.locator("[data-earn-god-mode]").click();
        await page.locator('[data-earn-option="invite"]').click();
        await earn.getByRole("button", { name: "Copy link", exact: true }).click();
        await expect(earn.getByRole("status")).toHaveText("Invite link copied.");
    } else {
        await tracker(page).locator('[data-profile-invite="imessage"]').last().click();
    }
    await expect.poll(() => page.evaluate(() => window.__validDemoInviteSends?.length)).toBe(1);
    await expect(tracker(page)).toContainText("1 of 5 friends");
    const before = await returnFromMessages(page, 5);
    await expect(tracker(page)).toContainText("5 of 5 friends", { timeout: 2000 });
    if (surface === "Earn") await expect(earn).toContainText("Invites: 5/5");
    else await tracker(page).scrollIntoViewIfNeeded();
    await expect(page.locator("#godModeCard button")).toContainText("Start God Mode");
    await page.screenshot({ path: info.outputPath(`invite-return-${theme}.png`), animations: "disabled", scale: "css" });
    await returnFromMessages(page, 4);
    expect(await page.evaluate(() => [invites.reads, invites.shares, window.__validDemoInviteSends.length])).toEqual([before + 1, 1, 1]);
});

for (const change of ["cancel", "leave", "new session"]) test(`returning from Messages ignores an obsolete invite after ${change}`, async ({ page }) => {
    await setup(page);
    await page.evaluate(cancel => {
        Object.defineProperty(navigator, "share", { value: async () => {
            if (cancel) throw new DOMException("Cancelled", "AbortError");
        } });
    }, change === "cancel");
    const before = await page.evaluate(() => invites.reads);
    await tracker(page).locator('[data-profile-invite="imessage"]').last().click();
    await expect.poll(() => page.evaluate(() => invites.reads)).toBe(before + 1);
    if (change === "leave") await page.locator('[data-panel="feed"].nav-item').click();
    if (change === "new session") await page.evaluate(() => {
        invites.client.sessionRevision = (invites.client.sessionRevision || 0) + 1;
    });
    const initial = await returnFromMessages(page, 3);
    expect(await page.evaluate(() => invites.reads)).toBe(initial);
    await expect(tracker(page)).toContainText("1 of 5 friends");
});

test("a progress refresh preserves a press on the same Profile invite", async ({ page }) => {
    await setup(page);
    await page.evaluate(() => {
        invites.delay = true;
        invites.shares = 0;
        Object.defineProperty(navigator, "share", { value: async () => { invites.shares++; } });
    });
    await returnToProfile(page, 61_000);
    await page.waitForFunction(() => !!invites.release);
    const button = tracker(page).locator('[data-profile-invite="imessage"]').last();
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.evaluate(async () => {
        invites.release();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => invites.shares), { timeout: 2000 }).toBe(1);
    await expect.poll(() => page.evaluate(() => window.__validDemoInviteSends?.length)).toBe(1);
});

test("the yearly price arriving preserves a press on Start God Mode", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const original = DemoAPI.prototype.getGodModeBilling;
        DemoAPI.prototype.getGodModeBilling = async function (...args) {
            await new Promise(resolve => { window.releaseBilling = resolve; });
            return original.apply(this, args);
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await profile(page);
    await page.waitForFunction(() => !!window.releaseBilling, null, { timeout: 4000 });
    const button = page.locator("#godModeCard button");
    await expect(button).toBeVisible();
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    await expect(button).toHaveText("Start God Mode");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.evaluate(async () => {
        window.releaseBilling();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await page.mouse.up();
    await expect(page.locator("#godModeCard")).toContainText("$79.99/year");
    await expect(page.locator("#godModePitchDialog")).toBeVisible({ timeout: 2200 });
});
