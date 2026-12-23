import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// For You's Share sheet, as the iPhone's ForYouShareSheet: chats, Copy link,
// the apps, Not interested and Report, and the share reports
// (POST /post-shares). On the localhost demo (DemoAPI's chats, for-you/demo.js).

async function openForYou(page, { query = "foryou=1", config = null, share = null } = {}) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    await page.evaluate(async ({ demoModule, extra, share: shareMode }) => {
        const { DemoAPI } = await import(demoModule);
        if (extra) {
            const getConfig = DemoAPI.prototype.getConfig;
            DemoAPI.prototype.getConfig = async function (...args) { return Object.assign(await getConfig.apply(this, args), extra); };
        }
        window.__chatSends = [];
        const send = DemoAPI.prototype.sendChatMessage;
        const failures = new Set();
        if (["fail-noah", "partial", "two-failures"].includes(shareMode)) failures.add("chat-noah");
        if (shareMode === "two-failures") failures.add("chat-mateo");
        DemoAPI.prototype.sendChatMessage = async function (userId, chatId, payload) {
            window.__chatSends.push({ userId, chatId, ...payload });
            if (failures.delete(chatId)) throw Object.assign(new Error("offline"), { status: 503 });
            if (shareMode === "partial" && chatId === "chat-friends") {
                await new Promise(resolve => { window.releaseFriends = resolve; });
            }
            return send.call(this, userId, chatId, payload);
        };
        window.__systemShares = [];
        if (shareMode === "system-ok" || shareMode === "system-cancel") {
            navigator.share = async (data) => {
                window.__systemShares.push(data);
                if (shareMode === "system-cancel") throw new DOMException("cancelled", "AbortError");
            };
        }
    }, { demoModule: modulePath("demo-api.js"), extra: config, share });
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

const debug = (page) => page.evaluate(() => window.__validForYou.debug());
const sheet = (page) => page.locator("dialog.fy-share-sheet[open]");

async function openShare(page) {
    const id = (await debug(page)).current;
    await page.locator(`[data-fy-page="${id}"] [data-fy-action=share]`).click();
    await expect(sheet(page).getByRole("heading", { name: "Share" })).toBeVisible();
    return id;
}

test("the sheet has the iPhone's rows: chats, Copy link and the apps, then Not interested and Report", async ({ page }) => {
    await openForYou(page);
    await openShare(page);
    const chats = sheet(page).locator("[data-fy-chat]");
    await expect(chats).toHaveCount(3);
    // Only chats a post can go to (ForYouShareSheet.sendable): no invitations or pending rooms.
    await expect(chats.nth(0)).toContainText("Weekend Crew");
    for (const name of ["Copy link", "Snapchat", "Instagram", "TikTok", "Messages", "More", "Not interested", "Report"]) {
        await expect(sheet(page).getByRole("button", { name, exact: true })).toBeVisible();
    }
    await expect(sheet(page).getByRole("button", { name: "Search chats" })).toBeVisible();
    await sheet(page).getByRole("button", { name: "Close" }).click();
    await expect(sheet(page)).toHaveCount(0);
});

test("send to chats: pick, Send to 2, each Sent, the sheet closes, and each send is reported as a DM", async ({ page }) => {
    await openForYou(page);
    const postId = await openShare(page);
    await sheet(page).locator('[data-fy-chat="chat-noah"]').click();
    await expect(sheet(page).getByRole("button", { name: "Send", exact: true })).toBeVisible();
    await sheet(page).locator('[data-fy-chat="chat-friends"]').click();
    await sheet(page).getByRole("button", { name: "Send to 2" }).click();
    await expect(sheet(page)).toHaveCount(0, { timeout: 5000 });
    const sends = await page.evaluate(() => window.__chatSends);
    expect(sends.map((item) => item.chatId).sort()).toEqual(["chat-friends", "chat-noah"]);
    // The internal link, no token, no media URL.
    expect(sends.every((item) => item.body === `https://validapp.lol/v/${postId}`)).toBe(true);
    const { shares } = await debug(page);
    expect(shares.map((share) => share.destination)).toEqual(["in_app_dm", "in_app_dm"]);
    expect(shares.every((share) => share.post_id === postId && share.impression_token && share.chat_id && share.client_request_id)).toBe(true);
    expect(shares.map((share) => share.client_request_id).sort()).toEqual(sends.map((item) => item.client_request_id).sort());
});

test("a failed send stays picked with Retry, and the retry reuses its request id", async ({ page }) => {
    await openForYou(page, { share: "fail-noah" });
    await openShare(page);
    await sheet(page).locator('[data-fy-chat="chat-noah"]').click();
    await sheet(page).getByRole("button", { name: "Send", exact: true }).click();
    await expect(sheet(page).getByText("Couldn't send to Noah Williams. Tap Retry.")).toBeVisible();
    await expect(sheet(page).locator('[data-fy-chat="chat-noah"]')).toContainText("Retry");
    await sheet(page).getByRole("button", { name: "Retry", exact: true }).last().click();
    await expect(sheet(page)).toHaveCount(0, { timeout: 5000 });
    const sends = await page.evaluate(() => window.__chatSends);
    expect(sends).toHaveLength(2);
    expect(sends[0].client_request_id).toBe(sends[1].client_request_id);
});

async function sendPair(page) {
    const id = await openShare(page);
    for (const chat of ["chat-friends", "chat-noah"]) {
        await sheet(page).locator(`[data-fy-chat="${chat}"]`).click();
    }
    await sheet(page).getByRole("button", { name: "Send to 2" }).click();
    return id;
}

async function tapBackdrop(page, info) {
    const { width } = page.viewportSize();
    expect((await sheet(page).boundingBox()).y).toBeGreaterThan(8);
    if (info.project.use.hasTouch) await page.touchscreen.tap(width / 2, 8);
    else await page.mouse.click(width / 2, 8);
}

test("a backdrop tap cannot abandon a send round but can dismiss its retry", async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openForYou(page, { share: "partial" });
    await sendPair(page);
    const dialog = sheet(page);
    await expect(dialog.locator('[data-fy-chat="chat-noah"]')).toContainText("Retry");
    await expect(dialog.locator('[data-fy-chat="chat-friends"]')).toContainText("Sending…");
    await tapBackdrop(page, info);
    await page.evaluate(() => window.releaseFriends());
    await expect(dialog.locator("[data-fy-send]")).toHaveText("Retry", { timeout: 2000 });
    await expect.poll(async () => (await debug(page)).shares).toEqual([
        expect.objectContaining({ destination: "in_app_dm", chat_id: "chat-friends" }),
    ]);
    await tapBackdrop(page, info);
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(() => window.__chatSends)).toHaveLength(2);
});

for (const [colorScheme, width, height] of [["light", 320, 568], ["dark", 390, 844]]) {
    test("a partial round keeps its recipients fixed and retries only the failed chat in " + colorScheme, async ({ page }, info) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme });
        await openForYou(page, { share: "partial" });
        const post = await sendPair(page);
        const dialog = sheet(page);
        const noah = dialog.locator('[data-fy-chat="chat-noah"]');
        const friends = dialog.locator('[data-fy-chat="chat-friends"]');
        await expect(noah).toContainText("Retry");
        await expect(friends).toContainText("Sending…");
        // A quick tap on the early failure or a new recipient cannot change this round.
        await noah.evaluate(button => button.click());
        await dialog.locator('[data-fy-chat="chat-mateo"]').evaluate(button => button.click());
        await page.evaluate(() => window.releaseFriends());
        await expect(friends).toContainText("Sent");
        await expect(noah).toContainText("Retry");
        await expect(dialog.getByRole("alert")).toContainText("Couldn't send to Noah Williams.");
        const retry = dialog.locator("[data-fy-send]");
        await expect(retry).toHaveText("Retry");
        await expect(retry).toBeInViewport({ ratio: 1 });
        const first = await page.evaluate(() => window.__chatSends);
        expect(first).toHaveLength(2);
        expect(first.every(item => item.userId === "demo-user" && item.body === `https://validapp.lol/v/${post}`)).toBe(true);
        const sent = first.find(item => item.chatId === "chat-friends");
        const failed = first.find(item => item.chatId === "chat-noah");
        expect(sent.client_request_id).not.toBe(failed.client_request_id);
        const report = item => expect.objectContaining({
            destination: "in_app_dm", post_id: post, chat_id: item.chatId, client_request_id: item.client_request_id,
        });
        await expect.poll(async () => (await debug(page)).shares).toEqual([report(sent)]);
        await page.screenshot({ path: info.outputPath("partial-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
        await friends.evaluate(button => button.click());
        await retry.click();
        await expect(dialog).toHaveCount(0);
        expect(await page.evaluate(() => window.__chatSends)).toEqual([...first, failed]);
        await expect.poll(async () => (await debug(page)).shares).toEqual([report(sent), report(failed)]);
    });
}

test("retrying two failed chats preserves each request ID and skips the successful one", async ({ page }) => {
    await openForYou(page, { share: "two-failures" });
    await openShare(page);
    const dialog = sheet(page);
    for (const chat of ["chat-noah", "chat-friends", "chat-mateo"]) {
        await dialog.locator(`[data-fy-chat="${chat}"]`).click();
    }
    await dialog.getByRole("button", { name: "Send to 3" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Couldn't send to 2 chats.");
    await dialog.locator("[data-fy-send]").click();
    await expect(dialog).toHaveCount(0);
    const sends = await page.evaluate(() => window.__chatSends);
    const first = sends.slice(0, 3);
    expect(new Set(first.map(item => item.client_request_id)).size).toBe(3);
    expect(sends.slice(3)).toEqual(first.filter(item => item.chatId !== "chat-friends"));
    await expect.poll(async () => (await debug(page)).shares).toHaveLength(3);
    const { shares } = await debug(page);
    for (const item of first) expect(shares).toContainEqual(expect.objectContaining({
        chat_id: item.chatId, client_request_id: item.client_request_id,
    }));
});

test("switching For You profiles retires an old post's partial share", async ({ page }) => {
    await openForYou(page, { query: "foryou=1&fysetup=two", share: "fail-noah" });
    await sendPair(page);
    await expect(sheet(page).locator("[data-fy-send]")).toHaveText("Retry");
    await page.evaluate(async path => {
        const { forYouSetupAPI, profilesChanged } = await import(path);
        const setup = await forYouSetupAPI();
        profilesChanged({ selection: await setup.select((await setup.profiles())[1].id) });
    }, modulePath("for-you/profile-gate.js"));
    await expect(sheet(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.__chatSends)).toHaveLength(2);
    await expect.poll(async () => (await debug(page)).shares).toHaveLength(1);
});

test("a new session with the same user ID cannot retry an old share", async ({ page }) => {
    await openForYou(page, { share: "fail-noah" });
    await sendPair(page);
    const retry = sheet(page).locator("[data-fy-send]");
    await expect(retry).toHaveText("Retry");
    await page.evaluate(async path => {
        const api = (await import(path)).forYouScreens().getAPI();
        api.sessionRevision = (api.sessionRevision || 0) + 1;
    }, modulePath("for-you/profile-gate.js"));
    await retry.click();
    await expect(sheet(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.__chatSends)).toHaveLength(2);
    await expect.poll(async () => (await debug(page)).shares).toHaveLength(1);
});

test("search narrows the chats; no match says so", async ({ page }) => {
    await openForYou(page);
    await openShare(page);
    await sheet(page).getByRole("button", { name: "Search chats" }).click();
    await sheet(page).getByRole("searchbox", { name: "Search chats" }).fill("noah");
    await expect(sheet(page).locator("[data-fy-chat]")).toHaveCount(1);
    await sheet(page).getByRole("searchbox", { name: "Search chats" }).fill("zzz");
    await expect(sheet(page).getByText("No chats found")).toBeVisible();
    await sheet(page).getByRole("button", { name: "Cancel" }).click();
    await expect(sheet(page).locator("[data-fy-chat]")).toHaveCount(3);
});

async function clipboard(page, context, browserName) {
    if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    else await page.addInitScript(() => {
        let text;
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
            writeText: async (value) => { text = value; }, readText: async () => text,
        } });
    });
}

test("Copy link copies the post's link with a share token, says Copied, and reports it", async ({ page, context, browserName }) => {
    await clipboard(page, context, browserName);
    await openForYou(page);
    const postId = await openShare(page);
    await sheet(page).getByRole("button", { name: "Copy link" }).click();
    await expect(sheet(page).getByRole("button", { name: "Copied" })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const url = new URL(copied);
    expect(`${url.origin}${url.pathname}`).toBe(`https://validapp.lol/v/${postId}`);
    expect(url.searchParams.get("s")).toMatch(/^[A-Za-z0-9_-]{12}$/);
    await expect.poll(async () => (await debug(page)).shares.length).toBe(1);
    const [share] = (await debug(page)).shares;
    expect(share).toMatchObject({ destination: "copy_link", post_id: postId, share_token: url.searchParams.get("s") });
});

test("short and descriptive links follow /config", async ({ page, context, browserName }) => {
    await clipboard(page, context, browserName);
    await openForYou(page, { config: { for_you_short_post_links_enabled: true, web_links_descriptive: true } });
    await openShare(page);
    await sheet(page).getByRole("button", { name: "Copy link" }).click();
    const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()));
    expect(copied.pathname).toMatch(/^\/post\/[A-Za-z0-9_-]{22}$/);
});

test("the apps open the system share sheet with the line and the link; a cancel is reported as cancelled", async ({ page }) => {
    await openForYou(page, { share: "system-ok" });
    const postId = await openShare(page);
    await sheet(page).getByRole("button", { name: "Instagram" }).click();
    await expect.poll(async () => (await debug(page)).shares.length).toBe(1);
    const [data] = await page.evaluate(() => window.__systemShares);
    expect(data.text).toMatch(/^@.+ on Valid$/);
    expect(data.url).toContain(`https://validapp.lol/v/${postId}?s=`);
    expect((await debug(page)).shares[0]).toMatchObject({ destination: "instagram" });
    await sheet(page).getByRole("button", { name: "More" }).click();
    await expect.poll(async () => (await debug(page)).shares.at(-1)?.destination).toBe("other_app");
});

test("a cancelled system share is reported as cancelled", async ({ page }) => {
    await openForYou(page, { share: "system-cancel" });
    await openShare(page);
    await sheet(page).getByRole("button", { name: "Snapchat" }).click();
    await expect.poll(async () => (await debug(page)).shares.at(-1)?.destination).toBe("cancelled");
});

test("without the web's chats there is no chats row, and the rest is the same", async ({ page }) => {
    await openForYou(page, { config: { enable_web_chats: false } });
    await openShare(page);
    await expect(sheet(page).locator("[data-fy-chats]")).toHaveCount(0);
    await expect(sheet(page).getByRole("button", { name: "Copy link" })).toBeVisible();
});

test("a sign-out closes an open Share sheet", async ({ page }) => {
    await openForYou(page);
    await openShare(page);
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(sheet(page)).toHaveCount(0);
});

test("the support card: the iPhone's words and links, once at a time, closed with Close", async ({ page }) => {
    await openForYou(page);
    await page.evaluate(() => {
        window.dispatchEvent(new CustomEvent("valid:support-prompt", { detail: { kind: "self_harm" } }));
        window.dispatchEvent(new CustomEvent("valid:support-prompt", { detail: { kind: "self_harm" } }));
    });
    const card = page.locator("dialog.fy-support-sheet[open]");
    await expect(card).toHaveCount(1);
    await expect(card.getByRole("heading", { name: "You're not alone" })).toBeVisible();
    await expect(card.getByText("It sounds like things might be really hard right now. Talking to someone can help, any time, for free.")).toBeVisible();
    await expect(card.getByRole("link", { name: /Call 988/ })).toHaveAttribute("href", "tel:988");
    await expect(card.getByRole("link", { name: /Text 988/ })).toHaveAttribute("href", "sms:988");
    await expect(card.getByRole("link", { name: /Text HOME to 741741/ })).toHaveAttribute("href", "sms:741741?&body=HOME");
    await expect(card.getByText("If you're in danger right now, call 911.")).toBeVisible();
    await card.getByRole("button", { name: "Close" }).click();
    await expect(card).toHaveCount(0);
    // An unknown kind (a newer server) shows nothing.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:support-prompt", { detail: { kind: "other" } })));
    await page.waitForTimeout(300);
    await expect(page.locator("dialog.fy-support-sheet[open]")).toHaveCount(0);
});

for (const sameUser of [false, true]) test("a send round stops at sign-out before queued chats or reports reach " + (sameUser ? "the same account again" : "another account"), async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1");
    await page.evaluate(async ({ demoModule, sameUser }) => {
        const { DemoAPI } = await import(demoModule);
        // Six chats a post can go to, so two wait behind the four sends at once.
        const getChats = DemoAPI.prototype.getChats;
        DemoAPI.prototype.getChats = async function (...args) {
            const answer = await getChats.apply(this, args);
            const base = answer.items.find((chat) => chat.id === "chat-noah");
            const extra = Array.from({ length: 4 }, (_, index) => ({ ...base, id: `chat-extra-${index}`, display_name: `Extra ${index}` }));
            return { items: [...answer.items, ...extra] };
        };
        window.__chatSends = [];
        let release;
        window.__held = new Promise((resolve) => { release = resolve; });
        window.__release = release;
        DemoAPI.prototype.sendChatMessage = async function (userId, chatId, payload) {
            window.__chatSends.push({ userId, chatId });
            await window.__held;
            return { id: crypto.randomUUID(), client_request_id: payload.client_request_id };
        };
        const login = DemoAPI.prototype.demoLogin;
        let logins = 0;
        DemoAPI.prototype.demoLogin = async function (...args) {
            const answer = await login.apply(this, args);
            logins += 1;
            return logins > 1 && !sameUser ? { ...answer, user: { ...answer.user, id: "demo-user-b" } } : answer;
        };
    }, { demoModule: modulePath("demo-api.js"), sameUser });
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    await openShare(page);
    const chats = sheet(page).locator("[data-fy-chat]");
    await expect(chats).toHaveCount(7);
    for (let index = 0; index < 6; index += 1) await chats.nth(index).click();
    await sheet(page).getByRole("button", { name: "Send to 6" }).click();
    await expect.poll(() => page.evaluate(() => window.__chatSends.length)).toBe(4);
    // The session ends with four sends out and two queued; the next account signs in.
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(sheet(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible();
    await page.evaluate(() => window.__release());
    await page.waitForTimeout(1500);
    const sends = await page.evaluate(() => window.__chatSends);
    expect(sends).toHaveLength(4);
    expect(sends.every((item) => item.userId === "demo-user")).toBe(true);
    const { requests } = await debug(page);
    expect(requests.filter((item) => item.path.endsWith("/post-shares"))).toEqual([]);
});
