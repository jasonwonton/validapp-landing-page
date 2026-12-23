import { openForYouInbox } from "./fixtures/chat-accounts.js";
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function start(page, query = "1", enabled = true) {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=" + query);
    await page.evaluate(async ({ path, enabled }) => {
        const { DemoAPI } = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await config.apply(this, args), enable_web_for_you: true, for_you_enabled: true, for_you_chat_enabled: enabled };
        };
    }, { path: modulePath("demo-api.js"), enabled });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.locator(".fy-layer .fy-owner").first().click();
    await expect(page.locator(".fy-profile-handle").first()).toBeVisible();
}
const button = (page, name) => page.locator(".fy-dm").getByRole("button", { name, exact: true });
const calls = page => page.evaluate(() => window.__validForYou.debug().requests.filter(r => r.path.includes("/for-you-chats")));
const sends = async page => (await calls(page)).filter(r => r.method === "POST" && r.path.endsWith("/messages"));
const inbox = page => page.evaluate(async path => (await import(path)).openForYouChat(), modulePath("for-you-chat/index.js"));

test("profile message uses the profile sender, warns before sending, reuses the retry key and forgets the room on switch", async ({ page }) => {
    await start(page, "1&fymsg=lost");
    await page.locator("[data-fy-message]").click({ timeout: 3500 });
    await expect(button(page, "Show")).toBeVisible();
    await expect(page.locator(".fy-dm")).not.toContainText("Hidden fixture");
    await button(page, "Show").click();
    await expect(page.locator(".fy-dm")).toContainText("Hidden fixture");
    const draft = page.locator(".fy-dm textarea");
    await draft.fill("where do you live");
    await button(page, "Send").click();
    await expect(button(page, "Edit")).toBeVisible();
    expect(await sends(page)).toHaveLength(0);
    await button(page, "Edit").click();
    await draft.fill("great work!");
    await button(page, "Send").click();
    await button(page, "Try again").click();
    await expect(draft).toHaveValue("");
    const [first, second] = await sends(page);
    expect(first.body).toMatchObject({ identity_id: "d4000000-0000-4000-8000-000000000001", solicitation_warning: "edited",
        warning_kind: "opener", shows_refusal: true, nudge: true });
    expect(first.body.client_request_id).toBeTruthy();
    expect(first.body).toEqual(second.body);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:for-you-profiles")));
    await expect(page.locator(".fy-dm")).toHaveCount(0);
});

test("chat switch off and watch-only profiles cannot open rooms", async ({ page }) => {
    for (const [query, enabled] of [["1", false], ["watch", true]]) {
        await start(page, query, enabled);
        await expect(page.locator("[data-fy-message]")).toHaveCount(0);
        await inbox(page);
        await expect(page.locator(".fy-dm")).toHaveCount(0);
        expect(await calls(page)).toHaveLength(0);
    }
});

test("inbox and requests page independently, accept, read, reply and handle server warnings", async ({ page }) => {
    await start(page);
    await inbox(page);
    const dm = page.locator(".fy-dm");
    await button(page, "Show more").click();
    await expect(dm.locator(".dm-row")).toHaveCount(3);
    await dm.getByRole("button", { name: /@sunny.days/ }).click();
    await expect(dm).toContainText("no longer send");
    await expect(dm.locator("textarea")).toBeHidden();
    await button(page, "Back").click();
    await button(page, "Requests (1)").click();
    await dm.locator(".dm-row").click();
    await expect(dm.locator("textarea")).toBeHidden();
    await button(page, "Accept").click();
    await expect(dm.locator("textarea")).toBeVisible();
    await button(page, "Earlier messages").click();
    await button(page, "Look at this").click();
    await button(page, "Reply").click();
    await dm.locator("textarea").fill("nudge fixture");
    await button(page, "Send").click();
    await expect(dm).toContainText("This might be hurtful.");
    await button(page, "Send anyway").click();
    await expect(dm.locator("textarea")).toHaveValue("");
    const [first, second] = await sends(page);
    expect(second.body).toMatchObject({ reply_to_message_id: "1", nudge_response: "sent_anyway", client_request_id: first.body.client_request_id });
    await dm.locator("textarea").fill("refused fixture");
    await button(page, "Send").click();
    await expect(dm).toContainText("Leave out contact details.");
    await expect(dm.locator("textarea")).toHaveValue("refused fixture");
    expect((await calls(page)).some(r => r.path.endsWith("/read") && r.body.through_sequence === 3)).toBe(true);
});

test("narrow inbox and room fit both themes", async ({ page }, info) => {
    await start(page);
    await inbox(page);
    const dm = page.locator(".fy-dm");
    for (const section of ["inbox", "room"]) {
        if (section === "room") {
            await dm.locator(".dm-row").first().click();
            await expect(button(page, "Show")).toBeVisible();
        } else await expect(dm.locator(".dm-row")).toHaveCount(2);
        for (const theme of ["light", "dark"]) {
            await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
            await page.screenshot({ path: info.outputPath(section + "-" + theme + ".png"), animations: "disabled" });
            await expect.poll(() => dm.evaluate(n => n.scrollWidth <= n.clientWidth && n.scrollHeight <= n.clientHeight)).toBe(true);
        }
    }
});

test("Chats opens the active identity inbox, decline and block require confirmation", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await openForYouInbox(page);
    await button(page, "Requests (1)").click();
    const dm = page.locator(".fy-dm");
    await dm.locator(".dm-row").click();
    await button(page, "Decline").click();
    await page.locator("dialog[open] .ui-sheet-confirm").click();
    await expect(dm).toContainText("No message requests");
    await button(page, "Chats").click();
    await dm.locator(".dm-row").first().click();
    await button(page, "Block").click();
    await page.locator("dialog[open] .ui-sheet-confirm").click();
    await expect(dm.locator(".dm-row")).toHaveCount(2);
    await expect(dm).not.toContainText("leo_on_keys");
    const actions = (await calls(page)).filter(r => /\/(decline|block)$/.test(r.path));
    expect(actions.map(r => r.method)).toEqual(["POST", "PUT"]);
    expect(actions[0].body.identity_id).toBe(actions[1].body.identity_id);
});

test("For You stream filters other rooms and identities and never reveals flagged text to report it", async ({ page }) => {
    await page.addInitScript(() => {
        window.EventSource = class extends EventTarget {
            constructor() { super(); window.fakeStream = this; }
            close() {}
        };
    });
    await start(page);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.chatEventsURL = () => "/fixture";
    }, modulePath("demo-api.js"));
    await page.locator("[data-fy-message]").click();
    await expect(button(page, "Show")).toBeVisible();
    const type = (actor, id) => page.evaluate(({ actor, id }) => {
        const payload = { type: "for_you_chat_typing", identity_id: actor, for_you_chat_id: id,
            actor_identity_id: "a1000000-0000-4000-8000-000000000002" };
        window.fakeStream.dispatchEvent(new MessageEvent("chat", { data: JSON.stringify(payload) }));
    }, { actor, id });
    const actor = "d4000000-0000-4000-8000-000000000001";
    await type("other", "room-1");
    await type(actor, "other");
    await expect(page.locator("[data-typing]")).toBeHidden();
    await type(actor, "room-1");
    await expect(page.locator("[data-typing]")).toBeVisible();
    await button(page, "Report").click();
    await page.locator('[data-report-category="harassment"]').click();
    await page.locator("[data-report-submit]").click();
    await expect.poll(async () => (await calls(page)).filter(r => r.path.endsWith("/report")).length).toBe(1);
    const report = (await calls(page)).find(r => r.path.endsWith("/report"));
    expect(report.body).toMatchObject({ identity_id: actor, message_id: "2", category: "harassment" });
    await expect(page.locator(".fy-dm")).not.toContainText("Hidden fixture");
});

test("reaction toggles and delete for me use the sender query on DELETE", async ({ page }) => {
    await start(page);
    await page.locator("[data-fy-message]").click();
    const last = page.locator(".fy-dm .dm-line button").last();
    await last.click();
    await button(page, "🔥").click();
    await expect(last).toContainText("🔥");
    await last.click();
    await button(page, "🔥").click();
    await expect(last).not.toContainText("🔥");
    await last.click();
    await button(page, "Delete for me").click();
    await page.locator("dialog[open] .ui-sheet-confirm").click();
    await expect(page.locator(".fy-dm")).not.toContainText("Loved your latest sketch!");
    const deletes = (await calls(page)).filter(r => r.method === "DELETE");
    expect(deletes).toHaveLength(2);
    for (const deletion of deletes) expect(deletion.path).toContain("?identity_id=d4000000-0000-4000-8000-000000000001");
});

test("switching profiles drops an outstanding room load before read or send", async ({ page }) => {
    await start(page, "1&foryoudelay=250");
    await page.locator("[data-fy-message]").click();
    await expect(page.locator(".fy-dm")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:for-you-profiles")));
    await expect(page.locator(".fy-dm")).toHaveCount(0);
    await inbox(page);
    await expect(page.locator(".fy-dm .dm-row")).toHaveCount(2);
    expect((await calls(page)).filter(r => /\/(read|messages)(\?|$)/.test(r.path))).toEqual([]);
});

for (const theme of ["light", "dark"]) test("Hide restores the safety notice and clears visible quotes in " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    await start(page);
    await page.locator("[data-fy-message]").click();
    const dm = page.locator(".fy-dm");
    await button(page, "Show").click();
    const hide = button(page, "Hide");
    await expect(hide).toBeVisible({ timeout: 1500 });
    await dm.locator("[data-do=message]").filter({ hasText: "Hidden fixture" }).click();
    await button(page, "Reply").click();
    await expect(dm.locator("[data-reply]")).toContainText("Hidden fixture");
    await dm.locator("textarea").fill("unsent draft");
    await page.screenshot({ path: info.outputPath("revealed-" + theme + ".png"), scale: "css" });
    await hide.click();
    await expect(dm).not.toContainText("Hidden fixture");
    await expect(dm.locator("[data-reply]")).toBeHidden();
    await expect(button(page, "Show")).toBeVisible();
    await expect(button(page, "Block")).toBeVisible();
    await expect(button(page, "Report")).toBeVisible();
    await expect(dm.locator("textarea")).toHaveValue("unsent draft");
    expect(await sends(page)).toHaveLength(0);
});

for (const left of [0, 2]) test("request quota is visible with " + left + " left", async ({ page }) => {
    await start(page);
    await page.evaluate(async ({ path, left }) => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        api.request = async (url, options) => {
            const result = await request(url, options);
            if (result?.identity_id && result?.state) return { ...result, state: "request_sent", can_send: !!left, requests_left: left };
            return result;
        };
    }, { path: modulePath("for-you/profile-gate.js"), left });
    await page.locator("[data-fy-message]").click();
    const dm = page.locator(".fy-dm");
    await expect(dm.locator("[data-title]")).toHaveText(/@.+/);
    const handle = await dm.locator("[data-title]").textContent();
    await expect(dm.locator("[data-controls]")).toHaveText(left
        ? "Message request · 2 left until " + handle + " replies"
        : "Request sent. You can send more once " + handle + " replies.", { timeout: 1500 });
    await expect(dm.locator("textarea")).toBeVisible({ visible: !!left });
    await dm.locator("[data-do=message]").first().click();
    await expect(button(page, "Reply")).toBeVisible({ visible: !!left });
    await expect(dm.locator("[data-do=react]")).toHaveCount(0, { timeout: 1500 });
});

async function emptyRoom(page, overrides, origin = "profile") {
    await start(page);
    await page.evaluate(async ({ path, overrides }) => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        api.request = async (url, options) => {
            const result = await request(url, options);
            if (result?.identity_id && result?.state) return { ...result, ...overrides };
            if (Array.isArray(result?.messages)) return { messages: [], next_before: null };
            return result;
        };
    }, { path: modulePath("for-you/profile-gate.js"), overrides });
    if (origin !== "profile") {
        await page.evaluate(async ({ path, origin }) => {
            await (await import(path)).openForYouChat({ peerId: "a1000000-0000-4000-8000-000000000002",
                opensAsRequest: origin === "mutual" ? false : undefined });
        }, { path: modulePath("for-you-chat/index.js"), origin });
    } else await page.locator("[data-fy-message]").click();
    const intro = page.locator(".fy-dm .dm-intro");
    await expect(intro).toBeVisible({ timeout: 2000 });
    return intro;
}

for (const theme of ["light", "dark"]) test("empty For You room explains a new request and opens its peer in " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    const intro = await emptyRoom(page, { state: "open" });
    await expect(intro.locator("p")).toHaveText("Send a message request. They’ll see it in Requests, and you can send 3 messages until they reply.");
    const handle = await page.locator(".fy-dm [data-title]").textContent();
    const peer = intro.getByRole("button", { name: "View " + handle + "’s profile" });
    await expect(peer).toHaveText(handle);
    await expect(peer.locator(".fy-avatar")).toHaveCSS("width", "80px");
    await page.screenshot({ path: info.outputPath("fy-intro-" + theme + ".png"), scale: "css", animations: "disabled" });
    await peer.click();
    const profile = page.locator(".fy-profile-screen:not(.hidden)").last();
    await expect(profile.locator(".fy-profile-handle")).toHaveText(handle);
    await profile.locator("[data-fy-close]").click();
    await expect(peer).toBeFocused();
    expect(await sends(page)).toHaveLength(0);
});

test("empty For You room uses the server quota and singular wording", async ({ page }) => {
    const intro = await emptyRoom(page, { state: "request_sent", requests_left: 1 });
    await expect(intro.locator("p")).toHaveText("Send a message request. They’ll see it in Requests, and you can send 1 message until they reply.");
});

test("empty For You room greets a mutual and drops the intro on send", async ({ page }) => {
    const intro = await emptyRoom(page, { state: "open" }, "mutual");
    await expect(intro.locator("p")).toHaveText("You’re mutuals. Say hi!");
    await page.locator(".fy-dm textarea").fill("Great art!");
    await button(page, "Send").click();
    await expect(intro).toHaveCount(0);
});

for (const state of ["request_received", "request_sent", "open"]) test("empty For You room skips a sending prompt for " + state, async ({ page }) => {
    const intro = await emptyRoom(page, { state, can_send: state !== "open", requests_left: 0 });
    await expect(intro.locator("p")).toHaveCount(0);
    await expect(page.locator(".fy-dm textarea")).toBeHidden();
    await expect(page.locator(".fy-dm [data-controls]")).not.toBeEmpty();
});

test("empty For You room with no relationship data stays neutral", async ({ page }) => {
    const intro = await emptyRoom(page, { state: "open" }, "unknown");
    await expect(intro.locator("p")).toHaveCount(0);
    await expect(intro.getByRole("button")).toBeVisible();
    await expect(page.locator(".fy-dm textarea")).toBeVisible();
});
