import { openForYouInbox } from "./fixtures/chat-accounts.js";
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const gate = modulePath("for-you/profile-gate.js");
const peerId = "a1000000-0000-4000-8000-000000000002";
const peer = page => page.locator(".fy-profile-screen:not(.hidden)");
const dm = page => page.locator(".fy-dm");
const title = page => dm(page).getByRole("button", { name: /^View @.*’s profile$/ });
const calls = page => page.evaluate(() => window.__validForYou.debug().requests);

async function inbox(page, theme = "light") {
    await page.setViewportSize(theme === "light" ? { width: 320, height: 568 } : { width: 390, height: 812 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await openForYouInbox(page);
    await expect(dm(page).locator(".dm-row")).toHaveCount(2);
}

async function enter(page) {
    await dm(page).locator(".dm-row").first().click();
    await expect(title(page)).toBeVisible();
}

for (const theme of ["light", "dark"]) test("peer profile returns to the same draft and history in " + theme, async ({ page }, info) => {
    await inbox(page, theme);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        api.request = async (url, options) => {
            const result = await request(url, options);
            if (url.includes("/room-1?")) return { ...result, muted: true, peer_school_email_verified: true };
            if (url.includes("/room-1/messages?")) return { messages: Array.from({ length: 36 }, (_, i) =>
                ({ id: String(i), sequence: i + 1, sender_identity_id: "peer", body: "Practice " + i })) };
            return result;
        };
    }, gate);
    await enter(page);
    const header = title(page);
    await expect(header).toHaveAccessibleName("View @leo_on_keys’s profile");
    await expect(header).toHaveAccessibleDescription(/School email verified.*For You · As @jules.fy.*Muted/);
    expect((await header.boundingBox()).height).toBeGreaterThanOrEqual(44);
    const draft = dm(page).locator("textarea");
    await draft.fill("keep this draft");
    const scroll = dm(page).locator(".dm-scroll");
    await scroll.evaluate(node => { node.scrollTop = 120; });
    await expect(dm(page).locator("[data-latest]")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await dm(page).screenshot({ path: info.outputPath("room-peer-" + theme + ".png"), scale: "css", animations: "disabled" });
    await header.focus();
    await page.keyboard.press("Enter");
    await expect(peer(page).locator("[data-fy-close]")).toBeFocused();
    await expect(peer(page).locator(".fy-profile-handle")).toHaveText("@leo_on_keys");
    await expect(peer(page).locator("[data-fy-message]")).toBeVisible();
    await expect(peer(page).locator("[data-fy-grid-host] .fy-spinner")).toHaveCount(0);
    await peer(page).screenshot({ path: info.outputPath("peer-" + theme + ".png"), scale: "css", animations: "disabled" });
    if (theme === "light") await page.goBack();
    else await peer(page).locator("[data-fy-message]").click();
    await expect(peer(page)).toHaveCount(0);
    await expect(header).toBeFocused();
    await expect(draft).toHaveValue("keep this draft");
    expect(await scroll.evaluate(node => node.scrollTop)).toBe(120);
    const requests = await calls(page);
    expect(requests.filter(r => r.path.includes("/posting-identities/" + peerId + "/public?"))).toHaveLength(1);
    expect(requests.some(r => r.method === "POST" && r.path.endsWith("/for-you-chats"))).toBe(false);
});

test("a request profile can be checked without accepting or marking it read", async ({ page }) => {
    await inbox(page);
    await dm(page).locator('[data-folder="requests"]').click();
    await expect(dm(page).locator(".dm-row")).toHaveCount(1);
    await enter(page);
    await title(page).click();
    await expect(peer(page).locator(".fy-profile-handle")).toHaveText("@maya.makes");
    await peer(page).locator("[data-fy-close]").click();
    await expect(dm(page).locator("[data-do=accept]")).toBeVisible();
    expect((await calls(page)).filter(r => /for-you-chats.*\/(read|accept)$/.test(r.path))).toEqual([]);
});

test("a late profile open cannot follow a switch or stack duplicate profiles", async ({ page }) => {
    await inbox(page);
    await enter(page);
    await page.evaluate(async path => {
        const host = (await import(path)).forYouScreens();
        const open = host.openProfile;
        window.started = 0;
        host.openProfile = async (...args) => {
            window.started++;
            await new Promise(resolve => { window.resume = resolve; });
            await open(...args);
            window.finished = true;
        };
    }, gate);
    await title(page).evaluate(button => { button.click(); button.click(); });
    await expect.poll(() => page.evaluate(() => window.started)).toBe(1);
    await page.evaluate(() => {
        dispatchEvent(new CustomEvent("valid:for-you-profiles"));
        window.resume();
    });
    await expect.poll(() => page.evaluate(() => window.finished)).toBe(true);
    await expect(dm(page)).toHaveCount(0);
    await expect(peer(page)).toHaveCount(0);
    expect((await calls(page)).some(r => r.path.includes("/posting-identities/" + peerId + "/public?"))).toBe(false);
});

test("switching profiles closes the open peer screen as well as the room", async ({ page }) => {
    await inbox(page);
    await enter(page);
    await title(page).click();
    await expect(peer(page).locator("[data-fy-message]")).toBeVisible();
    await page.evaluate(() => dispatchEvent(new CustomEvent("valid:for-you-profiles")));
    await expect(dm(page)).toHaveCount(0);
    await expect(peer(page)).toHaveCount(0);
});

for (const closeFirst of [false, true]) test("blocking the peer dismisses the room " + (closeFirst ? "after Back" : "from profile"), async ({ page }) => {
    await inbox(page);
    await enter(page);
    await title(page).click();
    await peer(page).locator("[data-fy-profile-menu]").click();
    await page.locator('[data-fy-choice="block"]').click();
    if (closeFirst) await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const block = api.blockProfile;
        api.blockProfile = async (...args) => {
            await new Promise(resolve => { window.finishBlock = resolve; });
            return block(...args);
        };
    }, gate);
    await page.locator("dialog[open] .ui-sheet-confirm").click();
    if (closeFirst) {
        await expect.poll(() => page.evaluate(() => Boolean(window.finishBlock))).toBe(true);
        await peer(page).locator("[data-fy-close]").click();
        await expect(title(page)).toBeVisible();
        await page.evaluate(() => window.finishBlock());
    }
    await expect(peer(page)).toHaveCount(0);
    await expect(dm(page).locator("textarea")).toHaveCount(0);
    expect((await calls(page)).filter(r => r.path.endsWith("/public/block")).map(r => r.method)).toEqual(["PUT"]);
});

test("the profile and title action go away when a room refresh denies access", async ({ page }) => {
    await inbox(page);
    await enter(page);
    await title(page).click();
    await expect(peer(page).locator("[data-fy-message]")).toBeVisible();
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        api.request = async (url, options) => {
            if (url.includes("/room-1?")) throw Object.assign(new Error("denied"), { status: 403 });
            return request(url, options);
        };
        document.dispatchEvent(new Event("visibilitychange"));
    }, gate);
    await expect(peer(page)).toHaveCount(0);
    await expect(dm(page).locator("[data-do=retry]")).toBeVisible();
    await expect(title(page)).toHaveCount(0);
    await expect(dm(page).locator(".dm-line")).toHaveCount(0);
});

test("a pending profile block cannot cross an acting profile switch", async ({ page }) => {
    await inbox(page);
    await enter(page);
    await title(page).click();
    await peer(page).locator("[data-fy-profile-menu]").click();
    await page.locator('[data-fy-choice="block"]').click();
    const confirm = page.locator("dialog[open] .ui-sheet-confirm");
    await expect(confirm).toBeVisible();
    await page.evaluate(() => dispatchEvent(new CustomEvent("valid:for-you-profiles")));
    await expect(dm(page)).toHaveCount(0);
    await expect(peer(page)).toHaveCount(0);
    await expect(confirm).toHaveCount(0, { timeout: 1200 });
    expect((await calls(page)).some(r => r.path.endsWith("/public/block"))).toBe(false);
});

test("private peer visibility stays tied to the selected alternate identity", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&social=1&fysetup=two");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.locator(".chat-page-header [data-chat-accounts]").click();
    await page.locator("dialog[open] [data-switcher-use]").filter({ hasText: "@jules.plays" }).click();
    await dm(page).getByRole("button", { name: "Show more" }).click();
    await dm(page).locator(".dm-row").filter({ hasText: "@private.priya" }).click();
    await expect(title(page)).toHaveAccessibleDescription(/As @jules.plays/);
    await title(page).click();
    await expect(peer(page).locator(".fy-private-card")).toContainText("This profile is private");
    await peer(page).locator("[data-fy-close]").click();
    await expect(title(page)).toBeFocused();
    await expect(title(page)).toHaveAccessibleDescription(/As @jules.plays/);
    expect((await calls(page)).some(r => r.path.includes("/public/posts?"))).toBe(false);
    expect(await page.evaluate(() => window.__validForYou.debug().selection.identity_id)).toBe("d4000000-0000-4000-8000-000000000021");
});
