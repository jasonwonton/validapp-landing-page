import { expect, test } from "@playwright/test";
import { openForYouInbox } from "./fixtures/chat-accounts.js";
import { modulePath } from "./fixtures/app-modules.js";

const gate = modulePath("for-you/profile-gate.js");
const dm = page => page.locator(".fy-dm");
const input = page => dm(page).locator("textarea");
const button = (page, name) => dm(page).getByRole("button", { name, exact: true });
const sends = page => page.evaluate(() => window.__validForYou.debug().requests.filter(r =>
    r.method === "POST" && r.path.endsWith("/messages")));

async function enter(page, index = 0) {
    await dm(page).locator(".dm-row").nth(index).click();
    await expect(input(page)).toBeVisible();
}
async function leave(page) {
    await button(page, "Back").click();
    await expect(dm(page).locator(".dm-row").first()).toBeVisible();
}
async function start(page, theme = "light", query = "") {
    await page.setViewportSize(theme === "light" ? { width: 320, height: 568 } : { width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&social=1&fysetup=two" + query);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await openForYouInbox(page);
    await enter(page);
}

for (const theme of ["light", "dark"]) test("Back keeps only unsent text for the same room in " + theme, async ({ page }, info) => {
    await start(page, theme);
    await button(page, "Loved your latest sketch!").click();
    await button(page, "Reply").click();
    const text = "Are we still on for Friday? 🎹";
    await input(page).fill(text);
    if (theme === "light") await page.goBack();
    else await leave(page);
    await button(page, "Show more").click();
    await enter(page, 2);
    await expect(input(page)).toHaveValue("");
    await input(page).fill("Only for this room");
    await leave(page);
    await enter(page);
    await expect(input(page)).toHaveValue(text, { timeout: 1200 });
    await expect(dm(page).locator("[data-reply]")).toBeHidden();
    await expect(button(page, "Send")).toBeEnabled();
    expect(await sends(page)).toHaveLength(0);
    expect(await page.evaluate(text => [localStorage, sessionStorage].some(s =>
        Object.values(s).some(value => value.includes(text))), text)).toBe(false);
    await page.screenshot({ path: info.outputPath("fy-draft-" + theme + ".png"), animations: "disabled", scale: "css" });
    await button(page, "Send").click();
    await expect(input(page)).toHaveValue("");
    await leave(page);
    await enter(page);
    await expect(input(page)).toHaveValue("");
    expect(await sends(page)).toHaveLength(1);
});

test("switching owned profiles with identical room IDs keeps each draft private", async ({ page }) => {
    await start(page);
    for (const [id, text, expected] of [
        ["d4000000-0000-4000-8000-000000000021", "Primary", ""],
        ["d4000000-0000-4000-8000-000000000001", "Second", "Primary"],
    ]) {
        await input(page).fill(text);
        await leave(page);
        await dm(page).locator("[data-dm-accounts]").click();
        await page.locator('dialog[open] [data-switcher-use="' + id + '"]').click();
        await enter(page);
        await expect(input(page)).toHaveValue(expected, { timeout: 1200 });
    }
    await input(page).fill("  ");
    await leave(page);
    await enter(page);
    await expect(input(page)).toHaveValue("");
});

test("a warning is checked again after Back and never sends by itself", async ({ page }) => {
    await start(page);
    await input(page).fill("where do you live");
    await button(page, "Send").click();
    await expect(button(page, "Edit")).toBeVisible();
    await leave(page);
    await enter(page);
    await expect(input(page)).toHaveValue("where do you live", { timeout: 1200 });
    await button(page, "Send").click();
    await expect(button(page, "Edit")).toBeVisible();
    expect(await sends(page)).toHaveLength(0);
});

test("a late send cannot reappear as a new draft or wipe newer typing", async ({ page }) => {
    await start(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        api.request = async (url, options) => {
            const result = await request(url, options);
            if (url.endsWith("/messages") && options?.method === "POST") {
                await new Promise(resolve => { window.releaseSend = resolve; });
            }
            return result;
        };
    }, gate);
    await input(page).fill("First send");
    await button(page, "Send").click();
    await page.waitForFunction(() => !!window.releaseSend);
    await leave(page);
    await enter(page);
    await expect(input(page)).toHaveValue("");
    await input(page).fill("New text");
    await page.evaluate(() => window.releaseSend());
    await leave(page);
    await enter(page);
    await expect(input(page)).toHaveValue("New text", { timeout: 1200 });
    expect(await sends(page)).toHaveLength(1);
});

for (const mode of ["denied", "read-only", "other peer"]) test("no saved text after " + mode + " room history", async ({ page }) => {
    await start(page);
    await input(page).fill("Private");
    await leave(page);
    await page.evaluate(async ({ path, mode }) => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        api.request = async (url, options) => {
            if (url.includes("/room-1/messages?") && mode === "denied") throw { status: 403 };
            const result = await request(url, options);
            if (!url.includes("/room-1?")) return result;
            if (mode === "read-only") return { ...result, can_send: false };
            if (mode === "other peer") return { ...result, peer_identity_id: "changed" };
            return result;
        };
        window.restoreRoom = () => { api.request = request; };
    }, { path: gate, mode });
    await dm(page).locator(".dm-row").first().click();
    if (mode === "denied") await expect(button(page, "Try again")).toBeVisible();
    else await expect(dm(page).locator(".dm-line").first()).toBeVisible();
    await expect(input(page)).toHaveValue("");
    await page.evaluate(() => window.restoreRoom());
    await leave(page);
    await enter(page);
    await expect(input(page)).toHaveValue("");
});

for (const action of ["delete", "block"]) test("successful " + action + " clears a draft even if the same room returns", async ({ page }) => {
    await start(page);
    await input(page).fill("Never restore this");
    await leave(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        api.request = async (url, options) => {
            if (url.includes("/room-1/for-me?") || url.endsWith("/room-1/block")) {
                window.removed = true;
                return null;
            }
            return request(url, options);
        };
    }, gate);
    await dm(page).locator("[data-row-menu]").first().click();
    await page.locator('dialog[open] [data-sheet-action="' + action + '"]').click();
    await page.locator("dialog[open] .ui-sheet-confirm").click();
    await page.waitForFunction(() => window.removed);
    await enter(page);
    await expect(input(page)).toHaveValue("");
});

test("the sign-out event drops drafts even when the same demo account reopens chat", async ({ page }) => {
    await start(page);
    await input(page).fill("Private");
    await leave(page);
    await button(page, "Back").click();
    await expect(dm(page)).toHaveCount(0);
    await page.evaluate(async path => {
        window.dispatchEvent(new Event("valid:signed-out"));
        await (await import(path)).openForYouChat();
    }, modulePath("for-you-chat/index.js"));
    await enter(page);
    await expect(input(page)).toHaveValue("");
});

test("a lost response is never restored with a second send key", async ({ page }) => {
    await start(page, "light", "&fymsg=lost");
    await input(page).fill("Just once");
    await button(page, "Send").click();
    await expect(button(page, "Try again")).toBeVisible();
    await leave(page);
    await enter(page);
    await expect(button(page, "Just once")).toBeVisible();
    await expect(input(page)).toHaveValue("");
    expect(await sends(page)).toHaveLength(1);
});

test("a definitive refusal keeps text for editing without persisting an override", async ({ page }) => {
    await start(page);
    await input(page).fill("nudge fixture");
    await button(page, "Send").click();
    await expect(button(page, "Send anyway")).toBeVisible();
    await leave(page);
    await enter(page);
    await expect(input(page)).toHaveValue("nudge fixture");
    await expect(button(page, "Send anyway")).toHaveCount(0);
    await button(page, "Send").click();
    await expect(button(page, "Send anyway")).toBeVisible();
    for (const request of await sends(page)) expect(request.body.nudge_response).toBeUndefined();
});
