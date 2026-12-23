import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const card = page => page.locator("#feedList .feed-say-hi");
const chat = page => page.locator(".chat-say-hi");
const wave = view => view.getByRole("button", { name: "👋 Say hi" }).first();
const school = page => page.locator('[data-feed="school"]').click();
const tab = (page, panel) => page.locator(`#bottomNav [data-panel="${panel}"]`).click();

async function open(page, options = {}) {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async ([path, options]) => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype;
        const config = api.getConfig, create = api.createChat, send = api.sendChatMessage;
        window.attempts = { reads: 0, creates: [], sends: [] };
        api.getConfig = async function (...args) {
            return { ...await config.apply(this, args), ...(options.config || {}) };
        };
        api.getSayHiSuggestions = async function () {
            window.viewer = this;
            attempts.reads++;
            if (options.pauseRead) await new Promise(resolve => window.release = resolve);
            return { items: this.sayHiSuggestions };
        };
        if (options.empty) {
            api.getSchoolFeed = async () => [];
            api.getTbhSchoolFeed = async () => ({ items: [] });
        }
        api.createChat = async function (...args) {
            attempts.creates.push(args);
            if (options.failOnce && attempts.creates.length === 1) throw new Error("Offline");
            if (options.pause) await new Promise(resolve => window.release = resolve);
            if (options.invited) return { id: "chat-invite", membership_status: "invited" };
            const chat = await create.apply(this, args);
            if (options.offline) Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
            if (options.deny === "closed") chat.status = "closed";
            else if (options.deny) chat[options.deny] = true;
            return chat;
        };
        api.sendChatMessage = async function (...args) {
            attempts.sends.push(args);
            return send.apply(this, args);
        };
    }, [modulePath("demo-api.js"), options]);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("#feedList [data-feed-detail]").first()).toBeVisible();
    expect(await page.evaluate(() => attempts.reads)).toBe(0);
    await school(page);
}

test("School opens with one friend, sends once and shares wave history with Chats", async ({ page }) => {
    await open(page);
    await expect(card(page)).toBeVisible({ timeout: 2500 });
    await expect(page.locator("#feedList > :first-child")).toContainText("Friend on Valid");
    await expect(card(page)).toContainText("Eli Brooks");
    await expect(card(page)).not.toContainText("Sofia");
    await wave(card(page)).click();
    await expect(card(page)).toContainText("You said hi 👋");
    await expect(card(page)).toContainText("Sent");
    await expect.poll(() => page.evaluate(() => attempts.sends.length)).toBe(1);
    const calls = await page.evaluate(() => attempts);
    expect(calls.creates).toEqual([["demo-user", ["classmate-4"], null, expect.any(String), "say_hi_feed"]]);
    expect(calls.sends[0]).toEqual(["demo-user", expect.any(String), expect.objectContaining({ body: "👋", client_request_id: expect.any(String) })]);
    await tab(page, "chats");
    await expect(chat(page)).toContainText("Sofia");
    await expect(chat(page)).not.toContainText("Eli Brooks");
    await chat(page).getByRole("button", { name: "Hide for a week" }).click();
    await tab(page, "feed");
    await expect(card(page)).toHaveCount(0);
    expect(await page.evaluate(() => attempts.reads)).toBe(1);
});

for (const colorScheme of ["light", "dark"]) test("Hide for a week reaches Chats on a small phone · " + colorScheme, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ colorScheme });
    await open(page);
    await expect(wave(card(page))).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await card(page).evaluate(el => el.scrollIntoView({ block: "center" }));
    await expect.poll(() => card(page).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const shot = name => page.screenshot({ path: test.info().outputPath(`feed-say-hi-${name}-${colorScheme}.png`) });
    await shot("school");
    await card(page).getByRole("button", { name: "Hide for a week" }).click();
    await expect(card(page)).toHaveCount(0);
    await tab(page, "chats");
    await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
    await expect(chat(page)).toBeHidden();
    expect(await page.evaluate(() => [attempts.reads, Number(localStorage.getItem("valid.sayHi.dismissedAt.demo-user")) > 0])).toEqual([1, true]);
});

test("a failed wave retries with the same key and an incoming invitation never gets a text", async ({ page }) => {
    await open(page, { failOnce: true, invited: true });
    await wave(card(page)).click();
    await expect(card(page)).toContainText("Didn't send. Try again");
    await wave(card(page)).click();
    await expect(card(page)).toContainText("Sent");
    const { creates, sends } = await page.evaluate(() => attempts);
    expect(creates).toHaveLength(2);
    expect(creates[0]).toEqual(creates[1]);
    expect(sends).toEqual([]);
});

for (const phase of ["viewer", "revision", "block"]) test("no wave dispatched after a mid-create " + phase + " change", async ({ page }) => {
    await open(page, { pause: true });
    await wave(card(page)).click();
    await expect(card(page).getByRole("status")).toBeVisible();
    await page.evaluate(async phase => {
        if (phase === "viewer") viewer.user = { id: "new-viewer" };
        if (phase === "revision") viewer.sessionRevision = (viewer.sessionRevision || 0) + 1;
        if (phase === "block") await viewer.blockUser("demo-user", "classmate-4");
        release();
    }, phase);
    if (phase === "block") await expect(card(page)).toContainText("Sofia");
    await page.waitForTimeout(220);
    expect(await page.evaluate(() => [attempts.sends, localStorage.getItem("valid.sayHi.waved.demo-user"), localStorage.getItem("valid.sayHi.waved.new-viewer")])).toEqual([[], null, null]);
});

test("inactive and searched School views never receive a late card", async ({ page }) => {
    await open(page, { pauseRead: true });
    await page.waitForFunction(() => window.release);
    await page.locator('[data-feed="personal"]').click();
    await page.evaluate(() => release());
    await expect(page.locator("#feedList [data-feed-detail]").first()).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    await school(page);
    await expect(card(page)).toBeVisible();
    await page.locator("#feedSearch").fill("Eli");
    await expect(card(page)).toHaveCount(0);
    expect(await page.evaluate(() => attempts.reads)).toBe(1);
});

for (const option of ["empty", "enable_chats", "enable_web_chats"]) test("skip suggestions on " + option, async ({ page }) => {
    await open(page, option === "empty" ? { empty: true } : { config: { [option]: false } });
    if (option === "empty") await expect(page.locator("#feedList")).toContainText("No school activity yet");
    else await expect(page.locator('#schoolFeedControls')).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    expect(await page.evaluate(() => attempts.reads)).toEqual(0);
});

for (const deny of ["has_viewer_blocked_member", "people_request_messages_held", "read_only", "closed"]) test("never queue against " + deny, async ({ page }) => {
    await open(page, { deny });
    await wave(card(page)).click();
    await expect(card(page)).toContainText("Didn't send. Try again", { timeout: 1800 });
    expect(await page.evaluate(() => attempts.sends)).toEqual([]);
});

test("a wave saved as the connection drops resumes without opening Chats", async ({ page }) => {
    await open(page, { offline: true });
    await wave(card(page)).click();
    await expect(card(page)).toContainText("Sent");
    expect(await page.evaluate(() => attempts.sends)).toEqual([]);
    await page.evaluate(() => {
        Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
        window.dispatchEvent(new Event("online"));
    });
    await expect.poll(() => page.evaluate(() => attempts.sends.length), { timeout: 1500 }).toBe(1);
});

test("an expired card rechecks the friend before sending", async ({ page }) => {
    await open(page);
    await expect(wave(card(page))).toBeVisible();
    await page.evaluate(() => {
        const now = Date.now;
        Date.now = () => now() + 6 * 60_000;
        viewer.sayHiSuggestions.shift();
    });
    await wave(card(page)).click();
    await expect(card(page)).toContainText("Sofia", { timeout: 1800 });
    expect(await page.evaluate(() => attempts.creates)).toEqual([]);
});

test("storage failure never claims a wave was sent and retry uses the same chat", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
        const add = IDBObjectStore.prototype.add;
        IDBObjectStore.prototype.add = function (...args) {
            if (this.name === "chat-text-outbox") {
                IDBObjectStore.prototype.add = add;
                throw new DOMException("Full", "QuotaExceededError");
            }
            return add.apply(this, args);
        };
    });
    await wave(card(page)).click();
    await expect(card(page)).toContainText("Didn't send. Try again");
    expect(await page.evaluate(() => [attempts.sends, localStorage.getItem("valid.sayHi.waved.demo-user")])).toEqual([[], null]);
    await wave(card(page)).click();
    await expect(card(page)).toContainText("Sent");
    await expect.poll(() => page.evaluate(() => attempts.sends.length)).toBe(1);
    const creates = await page.evaluate(() => attempts.creates);
    expect(creates).toEqual([creates[0], creates[0]]);
});
