import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Sign out with things that haven't gone out yet, as the iPhone asks about it
// (SignOutUnsentItemsAlert, SignOutUnsentReview): app/settings/sign-out-*.js.

const sheet = (page) => page.getByRole("dialog", { name: "Sign out?" });
const lines = (page) => sheet(page).locator(".sign-out-items li");
const choice = (page, name) => sheet(page).getByRole("button", { name, exact: true });
const signedIn = (page) => page.locator("body.authenticated");

// What the server gets is counted outside the page, which a sign-out reloads.
// `reply(kind)`: "ok", "offline", "refused", or "held" until `release()`.
async function openRoom(page, context) {
    const server = { sent: [], reply: "ok", release: () => {} };
    await context.exposeBinding("__send", async (_source, body) => {
        server.sent.push(body);
        if (server.reply === "held") return new Promise((resolve) => { server.release = resolve; });
        return server.reply;
    });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&chat=chat-noah");
    await page.evaluate(async ([demo, outbox]) => {
        const { DemoAPI } = await import(demo);
        window.box = await import(outbox);
        const answer = async (what) => {
            const reply = await window.__send(what);
            if (reply === "offline") throw Object.assign(new Error("Could not reach Valid."), { name: "APIError", status: 0 });
            if (reply === "refused") throw Object.assign(new Error("You can't message this person."), { name: "APIError", status: 403 });
        };
        const { sendChatMessage, createChatMediaUpload } = DemoAPI.prototype;
        DemoAPI.prototype.sendChatMessage = async function (owner, chatId, payload) {
            await answer(payload.body || "photo message");
            return sendChatMessage.call(this, owner, chatId, payload);
        };
        DemoAPI.prototype.createChatMediaUpload = async function (...args) {
            await answer("photo upload");
            return createChatMediaUpload.apply(this, args);
        };
    }, [modulePath("demo-api.js"), modulePath("chat/outbox.js")]);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator(".chat-composer textarea")).toBeVisible();
    return server;
}

async function type(page, text) {
    await page.locator(".chat-composer textarea").fill(text);
    await page.getByRole("button", { name: "Send message", exact: true }).click();
}

const failed = (page) => page.getByRole("button", { name: "Not sent. Tap to retry" });

async function tapSignOut(page) {
    await page.locator('[data-chat-screen="room"]').getByRole("button", { name: "Back to chats" }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#profileSignOutButton").click();
    const passkey = page.getByRole("button", { name: "Sign Out Anyway", exact: true });
    await expect(passkey.or(sheet(page))).toBeVisible();
    if (await passkey.isVisible()) await passkey.click();
    await expect(sheet(page)).toBeVisible();
}

const saved = (page) => page.evaluate(async () => {
    const [texts, media] = [await box.listChatTextOutbox("demo-user"), await box.listChatMediaOutbox("demo-user")];
    return [...texts.map((record) => record.body), ...media.map((record) => record.kind)];
});

async function savePhoto(page, record = {}) {
    await page.evaluate(async (extra) => {
        const file = new File([await (await fetch("/assets/AppIconV2.png")).blob()], "photo.jpg", { type: "image/jpeg" });
        const id = crypto.randomUUID();
        await box.putChatMediaOutbox({
            id: `demo-user:chat-media:${id}`, user_id: "demo-user", kind: "chat_media", chat_id: "chat-noah", file, thumbnail: null,
            content_type: "image/jpeg", view_once: false, upload_request_id: id, send_request_id: crypto.randomUUID(), attempts: 4, ...extra,
        });
    }, record);
}

test("the sheet says what didn't send; Try again sends it all and signs out", async ({ page, context }) => {
    const server = await openRoom(page, context);
    server.reply = "offline";
    await type(page, "first words");
    await type(page, "second words");
    await expect(failed(page)).toHaveCount(2);
    // Given up on by the app itself: only a tap sends it.
    await savePhoto(page);
    await savePhoto(page, { source: "send_to", chat_id: "chat-friends" });
    await tapSignOut(page);
    await expect(sheet(page)).toContainText("These haven't gone out yet. Signing out now discards them.");
    await expect(lines(page)).toHaveText(["1 photo to Noah didn't send", "1 photo in Weekend Crew didn't send", "2 messages to Noah didn't send"]);
    await expect(choice(page, "Wait")).toHaveCount(0);

    // Still offline: back to the choices, with nothing lost.
    await choice(page, "Try again").click();
    await expect(lines(page).first()).toHaveText("1 photo to Noah didn't send");
    await expect(choice(page, "Try again")).toBeVisible({ timeout: 10_000 });
    expect((await saved(page)).sort()).toEqual(["chat_media", "chat_media", "first words", "second words"]);

    server.reply = "ok";
    server.sent = [];
    await Promise.all([page.waitForEvent("load", { timeout: 20_000 }), choice(page, "Try again").click()]);
    await expect(signedIn(page)).toHaveCount(0);
    expect([...server.sent].sort()).toEqual(["first words", "photo message", "photo message", "photo upload", "photo upload", "second words"]);
});

test("while it tries again the sheet says so, and Cancel keeps the account and its messages", async ({ page, context }) => {
    const server = await openRoom(page, context);
    server.reply = "offline";
    await type(page, "keep me");
    await expect(failed(page)).toHaveCount(1);
    await tapSignOut(page);
    server.reply = "held";
    await choice(page, "Try again").click();
    await expect(sheet(page)).toContainText("Trying again. You'll be signed out once everything has gone out.");
    await expect(sheet(page).getByText("Sending…")).toBeVisible();
    // On its way now: the line has no status, and only the way out is left.
    await expect(lines(page)).toHaveText(["1 message to Noah"]);
    await expect(sheet(page).locator(".safety-action-row")).toHaveText(["Sign out anyway"]);
    await choice(page, "Cancel").click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(signedIn(page)).toHaveCount(1);
    server.release("offline");
    await page.waitForTimeout(800);
    await expect(signedIn(page)).toHaveCount(1);
    expect(await saved(page)).toEqual(["keep me"]);
});

test("Wait shows only when everything is still sending, sends nothing twice, and signs out once it has gone", async ({ page, context }) => {
    const server = await openRoom(page, context);
    server.reply = "held";
    await type(page, "on its way");
    await expect.poll(() => server.sent.length).toBe(1);
    await tapSignOut(page);
    await expect(lines(page)).toHaveText(["1 message to Noah still sending"]);
    await expect(choice(page, "Try again")).toHaveCount(0);
    await choice(page, "Wait").click();
    await expect(sheet(page)).toContainText("Waiting for these to send. You'll be signed out once they have.");
    await page.waitForTimeout(1200);
    await expect(signedIn(page)).toHaveCount(1);
    await Promise.all([page.waitForEvent("load", { timeout: 20_000 }), Promise.resolve(server.release("ok"))]);
    await expect(signedIn(page)).toHaveCount(0);
    expect(server.sent).toEqual(["on its way"]);
});

for (const how of ["Wait", "Try again"]) test(`a message the server refuses after ${how} never signs the person out: it stays, listed`, async ({ page, context }) => {
    const server = await openRoom(page, context);
    server.reply = how === "Wait" ? "held" : "offline";
    await type(page, "do not lose me");
    if (how === "Wait") await expect.poll(() => server.sent.length).toBe(1);
    else await expect(failed(page)).toHaveCount(1);
    await tapSignOut(page);
    server.reply = how === "Wait" ? "held" : "refused";
    await choice(page, how).click();
    if (how === "Wait") server.release("refused");
    await expect(choice(page, "Try again")).toBeVisible({ timeout: 10_000 });
    await expect(lines(page)).toHaveText(["1 message to Noah didn't send"]);
    await page.waitForTimeout(1200);
    await expect(signedIn(page)).toHaveCount(1);
    expect(await saved(page)).toEqual(["do not lose me"]);
});

for (const source of [null, "send_to"]) test(`a refused photo${source ? " from Send To" : ""} stays too`, async ({ page, context }) => {
    const server = await openRoom(page, context);
    await savePhoto(page, source ? { source } : {});
    await tapSignOut(page);
    server.reply = "refused";
    await choice(page, "Try again").click();
    await expect(sheet(page)).toContainText("Trying again.");
    await expect(choice(page, "Try again")).toBeVisible({ timeout: 10_000 });
    await expect(lines(page)).toHaveText(["1 photo to Noah didn't send"]);
    expect(await saved(page)).toEqual(["chat_media"]);
    await expect(signedIn(page)).toHaveCount(1);
});

test("Sign out anyway discards them; Escape is Cancel", async ({ page, context }) => {
    const server = await openRoom(page, context);
    server.reply = "offline";
    await type(page, "let go");
    await expect(failed(page)).toHaveCount(1);
    await tapSignOut(page);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(signedIn(page)).toHaveCount(1);
    expect(await saved(page)).toEqual(["let go"]);
    await page.locator("#profileSignOutButton").click();
    const passkey = page.getByRole("button", { name: "Sign Out Anyway", exact: true });
    await expect(passkey.or(sheet(page))).toBeVisible();
    if (await passkey.isVisible()) await passkey.click();
    await Promise.all([page.waitForEvent("load"), choice(page, "Sign out anyway").click()]);
    await expect(signedIn(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(async (path) => (await (await import(path)).listChatTextOutbox("demo-user")).length, modulePath("chat/outbox.js"))).toBe(0);
});
