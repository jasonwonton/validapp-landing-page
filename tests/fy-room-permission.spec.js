import { openForYouInbox } from "./fixtures/chat-accounts.js";
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const pauseLine = "Your For You messaging is paused until November 25 because people you messaged reported you. You can still read your chats.";
const button = (dm, name) => dm.getByRole("button", { name, exact: true });

async function enter(page, code, status, { received = false, width = 320, theme = "light" } = {}) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript(() => {
        window.EventSource = class extends EventTarget {
            constructor() { super(); window.stream = this; }
            close() {}
        };
    });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.chatEventsURL = () => "/fixture";
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await openForYouInbox(page);
    const dm = page.locator(".fy-dm");
    if (received) await button(dm, "Requests (1)").click();
    await dm.locator(".dm-row").first().click();
    await expect(received ? button(dm, "Accept") : dm.locator("textarea")).toBeVisible();
    await page.evaluate(async ({ path, code, status, pauseLine }) => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        window.writes = [];
        window.nextRead = "offline";
        window.syncRoom = () => stream.dispatchEvent(new MessageEvent("chat", { data: JSON.stringify({ type: "resync" }) }));
        api.request = async (url, options) => {
            const route = new URL(url, location.origin).pathname;
            if (route.endsWith("/decline") && options?.method === "POST") writes.push("decline");
            if (route.endsWith("/notifications") && options?.method === "PUT" && window.revokeOnMute) {
                writes.push("mute");
                return { ...await request(url, options), can_send: false };
            }
            if (/\/(messages|accept|typing|reaction)$/.test(route) && options?.method) {
                writes.push(route.split("/").pop());
                if (route.endsWith("/typing")) return;
                throw { status, detail: { code, message: code === "for_you_messaging_paused" ? pauseLine : "Fixture refusal" } };
            }
            if (route.endsWith("/messages") && window.failHistory) throw { status: 503 };
            if (/\/for-you-chats\/room-\d+$/.test(route)) {
                const mode = nextRead;
                if (mode === "offline") throw { status: 503 };
                if (mode === "unavailable") throw { status: 404, detail: { code: "chat_unavailable", message: "Fixture unavailable" } };
                const room = await request(url, options);
                if (mode === "hold") await new Promise((resolve, reject) => {
                    window.release = denial => denial ? reject({ status: denial, detail: { message: "Fixture denied" } }) : resolve();
                });
                return { ...room, can_send: mode !== "denied" };
            }
            return request(url, options);
        };
    }, { path: modulePath("for-you/profile-gate.js"), code, status, pauseLine });
    return dm;
}

async function submit(dm) {
    await dm.locator("textarea").fill("synthetic draft");
    await button(dm, "Send").click();
}

for (const [width, theme] of [[320, "light"], [390, "dark"]]) test("a pause survives a failed recheck and read-only refresh in " + theme, async ({ page }, info) => {
    const dm = await enter(page, "for_you_messaging_paused", 404, { width, theme });
    await submit(dm);
    const footer = dm.locator("[data-controls]");
    await expect(footer).toHaveText(pauseLine, { timeout: 1600 });
    await expect(dm.locator("textarea")).toBeHidden();
    await expect(dm.locator("[data-error]")).toContainText("Couldn't load messages.");
    await page.evaluate(() => { window.nextRead = "denied"; });
    await button(dm, "Try again").click();
    await expect(dm.locator("[data-error]")).toBeEmpty();
    await expect(footer).toHaveText(pauseLine);
    await expect(dm.locator(".dm-line").first()).toBeVisible();
    await expect.poll(() => dm.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
    await page.screenshot({ path: info.outputPath("paused-" + theme + ".png"), animations: "disabled", scale: "css" });
    await dm.locator(".dm-line button").last().click();
    await expect(button(dm, "Report message")).toBeVisible();
    await expect(button(dm, "Reply")).toHaveCount(0);
    await expect(dm.locator("[data-do=react]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await dm.locator("textarea").evaluate(el => {
        const now = Date.now;
        Date.now = () => now() + 4000;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.form.requestSubmit();
    });
    expect(await page.evaluate(() => writes)).toEqual(["typing", "messages"]);
    await page.evaluate(() => { window.nextRead = "allowed"; syncRoom(); });
    await expect(dm.locator("textarea")).toBeVisible();
    await expect(dm.locator("textarea")).toHaveValue("synthetic draft");
    await expect(dm).not.toContainText(pauseLine);
    expect(await page.evaluate(() => writes)).toEqual(["typing", "messages"]);
});

test("a room read started before the pause cannot grant permission", async ({ page }) => {
    const dm = await enter(page, "for_you_messaging_paused", 404);
    await page.evaluate(() => { window.nextRead = "hold"; syncRoom(); });
    await page.waitForFunction(() => Boolean(window.release), null, { timeout: 1800 });
    await submit(dm);
    await expect(dm.locator("[data-controls]")).toHaveText(pauseLine, { timeout: 1200 });
    await page.evaluate(() => { window.nextRead = "offline"; release(); });
    await expect(dm.locator("[data-error]")).toContainText("Couldn't load messages.");
    await expect(dm.locator("textarea")).toBeHidden();
    await page.evaluate(() => { window.nextRead = "unavailable"; });
    await button(dm, "Try again").click();
    await expect(dm.locator("[data-error]")).toContainText("Fixture unavailable");
    await expect(dm.locator(".dm-line")).toHaveCount(0);
    await expect(dm.locator("[data-controls]")).toBeEmpty();
});

test("a read-only room header wins even if its history is offline", async ({ page }) => {
    const dm = await enter(page, "for_you_messaging_paused", 404);
    await page.evaluate(() => { window.nextRead = "denied"; window.failHistory = true; syncRoom(); });
    await expect(dm.locator("[data-error]")).toContainText("Couldn't load messages.");
    await expect(dm.locator("textarea")).toBeHidden();
    await expect(dm.locator("[data-controls]")).toHaveText("You can no longer send messages in this chat.");
    await expect(dm.locator(".dm-line").first()).toBeVisible();
    expect(await page.evaluate(() => writes)).toEqual([]);
});

test("Mute returning a read-only room immediately disables sending but preserves history and draft", async ({ page }) => {
    const dm = await enter(page, "chat_unavailable", 404);
    const draft = dm.locator("textarea");
    await draft.fill("synthetic draft");
    await page.evaluate(() => { window.revokeOnMute = true; });
    await dm.locator("[data-options]").click();
    await button(dm, "Mute").click();
    await expect(dm.locator("[data-controls]")).toHaveText("You can no longer send messages in this chat.", { timeout: 1500 });
    await expect(draft).toBeHidden();
    await expect(dm.locator(".dm-line").first()).toBeVisible();
    await draft.evaluate(el => el.form.requestSubmit());
    expect(await page.evaluate(() => writes)).toEqual(["typing", "mute"]);
    await page.evaluate(() => { window.nextRead = "allowed"; syncRoom(); });
    await expect(draft).toBeVisible();
    await expect(draft).toHaveValue("synthetic draft");
    expect(await page.evaluate(() => writes)).toEqual(["typing", "mute"]);
});

test("an allowed recheck cannot reopen a room after switching profiles", async ({ page }) => {
    const dm = await enter(page, "for_you_messaging_paused", 404);
    await page.evaluate(() => { window.nextRead = "hold"; });
    await submit(dm);
    await page.waitForFunction(() => Boolean(window.release), null, { timeout: 1800 });
    await page.evaluate(() => { dispatchEvent(new CustomEvent("valid:for-you-profiles")); release(); });
    await expect(dm).toHaveCount(0);
    expect(await page.evaluate(() => writes)).toEqual(["typing", "messages"]);
});

for (const status of [403, 404]) test("a concurrent read denial clears history after a refused send: " + status, async ({ page }) => {
    const dm = await enter(page, "chat_unavailable", 404);
    await page.evaluate(() => { window.nextRead = "hold"; syncRoom(); });
    await page.waitForFunction(() => Boolean(window.release), null, { timeout: 1800 });
    await submit(dm);
    await expect(dm.locator("[data-controls]")).toContainText("no longer send");
    await expect(dm.locator(".dm-line").first()).toBeVisible();
    await page.evaluate(status => { window.nextRead = "offline"; release(status); }, status);
    await expect(dm.locator("[data-error]")).toContainText("Couldn't load messages.");
    await expect(dm.locator("[data-messages]")).toBeEmpty({ timeout: 900 });
    await expect(dm.locator("textarea")).toBeHidden();
    await expect(dm.locator("[data-options]")).toBeHidden();
});

for (const mode of ["paused", "read-only"]) test("Decline still requires confirmation when a request is " + mode, async ({ page }, info) => {
    const dm = await enter(page, "for_you_messaging_paused", 404, { received: true, theme: mode === "paused" ? "light" : "dark" });
    if (mode === "paused") {
        await button(dm, "Accept").click();
        await expect(dm.locator("[data-controls]")).toContainText(pauseLine, { timeout: 1500 });
        await expect(dm.locator("[data-error]")).toContainText("Couldn't load messages.");
        await expect(button(dm, "Decline")).toBeVisible({ timeout: 900 });
        await page.evaluate(() => { window.nextRead = "denied"; });
        await button(dm, "Try again").click();
        await expect(dm.locator("[data-error]")).toBeEmpty();
        await expect(dm.locator("[data-controls]")).toContainText(pauseLine);
    } else {
        await page.evaluate(() => { window.nextRead = "denied"; syncRoom(); });
        await expect(dm.locator("[data-controls]")).toContainText("no longer send");
    }
    await expect(button(dm, "Accept")).toHaveCount(0);
    await expect(button(dm, "Decline")).toBeVisible({ timeout: 900 });
    await page.screenshot({ path: info.outputPath("decline-" + mode + ".png"), animations: "disabled", scale: "css" });
    await button(dm, "Decline").click();
    const confirm = page.locator("dialog[open] .ui-sheet-confirm");
    await expect(confirm).toBeVisible();
    const prior = mode === "paused" ? ["accept"] : [];
    expect(await page.evaluate(() => writes)).toEqual(prior);
    await confirm.click();
    await expect(dm).toContainText("No message requests");
    expect(await page.evaluate(() => writes)).toEqual([...prior, "decline"]);
});

for (const [code, status, line] of [
    ["chat_unavailable", 404, "You can no longer send messages in this chat."],
    ["request_limit", 409, "Wait for a reply to send more."],
]) test("refused send stays read-only after failed refresh: " + code, async ({ page }) => {
    const dm = await enter(page, code, status);
    await submit(dm);
    await expect(dm.locator("[data-controls]")).toHaveText(line, { timeout: 1500 });
    await expect(dm.locator("[data-error]")).toContainText("Couldn't load messages.");
    await expect(dm.locator("textarea")).toBeHidden();
});

for (const [code, status, retry] of [
    ["chat_unavailable", 503, true], ["new_people_limit", 429, false], ["rate_limited", 429, false],
]) test("transient errors and rate limits keep the draft editable: " + code, async ({ page }) => {
    const dm = await enter(page, code, status);
    await submit(dm);
    await expect(dm.locator("textarea")).toBeEditable();
    await expect(dm.locator("textarea")).toHaveValue("synthetic draft");
    await expect(dm.locator("form")).toContainText("Fixture refusal");
    await expect(button(dm, "Try again")).toHaveCount(retry ? 1 : 0);
});
