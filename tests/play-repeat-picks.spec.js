import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const banner = ".play-repeat-pick";
const choices = "#playCard .play-card:not(.play-card-leaving) [data-choice]";

async function play(page, mode = "accepted") {
    await page.goto("/app/?demo=1&signin=1&recap=off" + (mode === "disabled" ? "" : "&social=1"));
    await page.evaluate(async ({ path, mode }) => {
        const { DemoAPI } = await import(path);
        const methods = DemoAPI.prototype;
        const config = methods.getConfig;
        methods.getConfig = async function (...args) {
            return window.demoConfig = await config.apply(this, args);
        };
        const answer = methods.answerQuestion;
        const create = methods.createChat;
        window.writes = { chats: [], messages: [], votes: 0 };
        methods.answerQuestion = async function (...args) {
            const result = await answer.apply(this, args);
            window.writes.votes++;
            if (mode !== "missing") result.repeat_pick = {
                target_user_id: mode === "self" ? this.user.id : "classmate-1",
                first_name: "Maya", display_name: "Maya Chen", pick_count: 3, avatar_url: null,
            };
            return result;
        };
        methods.createChat = async function (...args) {
            window.writes.chats.push(args);
            if (mode === "pending") await new Promise(resolve => { window.finish = resolve; });
            const chat = await create.apply(this, args);
            return { ...chat, membership_status: mode === "invited" ? "invited" : "accepted" };
        };
        methods.sendChatMessage = async function (...args) {
            window.writes.messages.push(args);
            if (mode === "retry" && window.writes.messages.length === 1) throw new Error("Offline");
            return { id: "sent" };
        };
    }, { path: modulePath("demo-api.js"), mode });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.locator(choices).first().click();
    await expect.poll(() => page.evaluate(() => window.writes.votes)).toBe(1);
    return page.locator(banner);
}

test("a server repeat pick offers a private wave, then opens the chat", async ({ page }) => {
    const card = await play(page);
    await expect(card).toContainText("You've picked Maya 3 times this week", { timeout: 3000 });
    await expect(card).toContainText("They won't see your picks");
    await card.getByRole("button", { name: /Say hi/ }).click();
    await expect(card).toContainText("You said hi to Maya");
    const { chats, messages } = await page.evaluate(() => window.writes);
    expect(chats).toHaveLength(1);
    expect(chats[0].slice(1)).toEqual([["classmate-1"], null, expect.any(String), "repeat_pick_play"]);
    expect(messages).toHaveLength(1);
    expect(messages[0][2]).toEqual({ body: "👋", client_request_id: expect.any(String), reply_to_message_id: null });
    await card.getByRole("button", { name: "Open" }).click();
    await expect(card).toHaveCount(0);
    await expect(page.locator(".chat-room-screen")).toBeVisible();
    await expect(page.locator(".chat-room-header").filter({ visible: true })).toContainText("Maya");
});

test("retry keeps both request IDs and a pending invitation sends no wave", async ({ page }) => {
    const card = await play(page, "retry");
    const button = card.getByRole("button", { name: /Say hi/ });
    await button.click();
    await expect(card).toContainText("Didn't send. Try again");
    await button.click();
    await expect(card).toContainText("You said hi to Maya");
    const { chats, messages } = await page.evaluate(() => window.writes);
    expect(chats).toHaveLength(2);
    expect(chats[0]).toEqual(chats[1]);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual(messages[1]);
    expect(chats[0][3]).not.toEqual(messages[0][2].client_request_id);
    const invite = await play(page, "invited");
    await invite.getByRole("button", { name: /Say hi/ }).click();
    await expect(invite.getByRole("button", { name: "Open" })).toBeVisible();
    expect(await page.evaluate(() => window.writes.messages)).toHaveLength(0);
});

for (const change of ["session", "config", "block"]) test(change + " change while creating a chat drops the late response without a wave", async ({ page }) => {
    const card = await play(page, "pending");
    await card.getByRole("button", { name: /Say hi/ }).click();
    await expect(card.locator("[aria-busy=true]")).toBeVisible();
    await page.evaluate(change => {
        if (change === "config") window.demoConfig.repeat_pick_connect_enabled = false;
        if (change === "block") {
            const viewerId = window.writes.chats[0][0];
            window.dispatchEvent(new CustomEvent("valid:block-change", { detail: { viewerId, personId: "classmate-1", blocked: true } }));
        } else window.dispatchEvent(new Event(change === "config" ? "valid:config-refreshed" : "valid:signed-out"));
        window.finish();
    }, change);
    await expect(card).toHaveCount(0, { timeout: 2200 });
    expect(await page.evaluate(() => window.writes.messages)).toHaveLength(0);
});

for (const mode of ["disabled", "missing", "self"]) test(mode + " cannot offer a wave", async ({ page }) => {
    const modules = [];
    page.on("request", request => { if (request.url().includes("repeat-picks/play.js")) modules.push(request.url()); });
    const card = await play(page, mode);
    await expect(page.locator("#playCard [data-choice].selected")).toHaveCount(0);
    await expect(card).toHaveCount(0);
    expect(await page.evaluate(() => window.writes.chats)).toHaveLength(0);
    if (mode !== "self") expect(modules).toHaveLength(0);
});

for (const theme of ["light", "dark"]) for (const width of [320,390]) test("Play offer at " + width + " in " + theme, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.emulateMedia({ colorScheme: theme });
    const card = await play(page);
    await expect(card).toBeVisible();
    await expect(page.locator("#playCard [data-choice].selected")).toHaveCount(0);
    await expect(card).toBeInViewport({ ratio: 1 });
    await page.evaluate(() => document.fonts.ready);
    expect(await card.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    for (const button of await card.getByRole("button").all()) {
        expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    const bottom = await page.locator("#bottomNav").boundingBox();
    const box = await card.boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(bottom.y + 1);
    const actions = await page.locator("#playCard .play-card:not(.play-card-leaving) .play-actions").boundingBox();
    expect(actions.y + actions.height).toBeLessThanOrEqual(box.y);
    await page.screenshot({ path: test.info().outputPath("play-offer-" + width + "-" + theme + ".png") });
    await card.getByRole("button", { name: "Close" }).click();
    await expect(card).toHaveCount(0);
    expect(await page.evaluate(() => window.writes.chats)).toHaveLength(0);
});

test("only an untouched offer expires after twelve seconds", async ({ page }) => {
    await page.clock.install();
    const card = await play(page);
    await expect(card).toBeVisible();
    await page.clock.fastForward(10_000);
    await expect(card).toBeVisible();
    await page.clock.fastForward(2_100);
    await expect(card).toHaveCount(0);
    expect(await page.evaluate(() => window.writes.chats)).toHaveLength(0);
});

test("Refreshing the hidden sender block list dismisses a Play offer without a tap", async ({page}) => {
    const card = await play(page);
    await expect(card).toContainText("You've picked Maya");
    await page.evaluate(async path => {
        const {DemoAPI} = await import(path);
        DemoAPI.prototype.getBlockedUsers = async () => [{user_id:"classmate-1"}];
        window.dispatchEvent(new CustomEvent("valid:block-change", {
            detail: { viewerId:"demo-user", personId:null, blocked:true },
        }));
    }, modulePath("demo-api.js"));
    await expect(card).toHaveCount(0, {timeout:2200});
    expect(await page.evaluate(()=>window.writes)).toEqual({chats:[],messages:[],votes:1});
});

test("a late Play roster cannot undo a newer block or offer a wave", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&social=1");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const methods = DemoAPI.prototype;
        const { getClassmates, answerQuestion } = methods;
        methods.getBlockedUsers = async () => [];
        methods.getClassmates = async function (...args) {
            if (args.length === 1) await new Promise(resolve => { window.finishRoster = resolve; });
            return getClassmates.apply(this, args);
        };
        methods.answerQuestion = async function (...args) {
            const result = await answerQuestion.apply(this, args);
            window.voteSaved = true;
            return { ...result, repeat_pick: { target_user_id: "off-page", first_name: "Alex", pick_count: 3 } };
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.waitForFunction(() => window.finishRoster !== undefined);
    await page.evaluate(() => {
        window.dispatchEvent(new CustomEvent("valid:block-change", {
            detail: { viewerId: "demo-user", personId: "off-page", blocked: true },
        }));
        window.finishRoster();
    });
    await page.locator(choices).first().click();
    await page.waitForFunction(() => window.voteSaved);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("valid:pwa:v1:demo-user:blocked-people")).data)).toContain("off-page");
    await expect(page.locator(banner)).toHaveCount(0);
});
