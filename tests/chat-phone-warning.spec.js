import { expect, test } from "@playwright/test";

// The chat phone-number warning as iOS 1.6072 does it
// (ChatPhoneNumberWarningRules.swift, ChatPhoneNumberWarning.swift; server
// app/services/chat_phone_warning.py): typed texts go out with
// confirm_phone_number false; a 409 phone_number_warning asks Edit / Send
// anyway; Send anyway is a new send with true; a 403 phone_number_held is
// "Can't send · Held for review: it has a phone number"; recipients see the
// notice line under a number sent anyway.
const TITLE = "Only share your number with people you know";
const MESSAGE = "Our automated system noticed a phone number in your message. Only share your number with people you know in real life.";
const NOTICE = "Phone number shared. Only reply if you know this person.";
const NUMBER_TEXT = "text me 408 555 0134";

async function room(page, name = /Noah Williams/) {
    await page.goto("/app/?demo=1&signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name }).first().click();
    await expect(page.locator(".chat-composer textarea")).toBeVisible();
}

// The demo server answers like production: a number without confirmation is
// warned about (409), a confirmed one is stored with notice "phone_number".
async function warnLikeServer(page, { hold = false } = {}) {
    await page.evaluate(async (hold) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        window.sendCalls = [];
        const original = DemoAPI.prototype.sendChatMessage;
        DemoAPI.prototype.sendChatMessage = async function (userId, chatId, payload) {
            window.sendCalls.push(structuredClone(payload));
            if (/\d{3}\s?\d{3}\s?\d{4}/.test(payload.body || "")) {
                if (hold) throw new APIError("This message wasn't delivered because it has a phone number.", 403, { code: "phone_number_held", message: "This message wasn't delivered because it has a phone number." });
                if (payload.confirm_phone_number === false) throw new APIError("Our automated system noticed a phone number in your message.", 409, { code: "phone_number_warning", message: "Our automated system noticed a phone number in your message." });
            }
            return original.call(this, userId, chatId, payload);
        };
    }, hold);
}

async function type(page, text) {
    const composer = page.locator(".chat-composer textarea");
    await composer.fill(text);
    await page.getByRole("button", { name: "Send message", exact: true }).click();
}

test("a typed number is asked about: Edit keeps the text, Send anyway sends it confirmed", async ({ page }) => {
    await room(page);
    await warnLikeServer(page);
    await type(page, NUMBER_TEXT);
    const sheet = page.getByRole("dialog", { name: TITLE });
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText(MESSAGE);
    // The bubble went and the text is back in the composer.
    await expect(page.locator(".chat-message").filter({ hasText: NUMBER_TEXT })).toHaveCount(0);
    await expect(page.locator(".chat-composer textarea")).toHaveValue(NUMBER_TEXT);
    // Edit (prominent) sits above Send anyway (plain).
    const edit = sheet.getByRole("button", { name: "Edit", exact: true });
    const anyway = sheet.getByRole("button", { name: "Send anyway" });
    expect((await edit.boundingBox()).y).toBeLessThan((await anyway.boundingBox()).y);
    await page.waitForTimeout(250); // the sheet's entrance scale
    expect(Math.round((await anyway.boundingBox()).height)).toBeGreaterThanOrEqual(44);
    await edit.click();
    await expect(sheet).toBeHidden();
    await expect(page.locator(".chat-composer textarea")).toBeFocused();
    await expect(page.locator(".chat-composer textarea")).toHaveValue(NUMBER_TEXT);
    expect(await page.evaluate(() => window.sendCalls.map(call => call.confirm_phone_number))).toEqual([false]);

    // Again, and Send anyway: a new request id, confirmed, the composer cleared.
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await page.getByRole("dialog", { name: TITLE }).getByRole("button", { name: "Send anyway" }).click();
    await expect(page.locator(".chat-message.mine").filter({ hasText: NUMBER_TEXT })).toHaveCount(1);
    await expect(page.locator(".chat-message.mine").filter({ hasText: NUMBER_TEXT })).not.toHaveClass(/failed/);
    await expect(page.locator(".chat-composer textarea")).toHaveValue("");
    const calls = await page.evaluate(() => window.sendCalls);
    expect(calls.map(call => call.confirm_phone_number)).toEqual([false, false, true]);
    expect(new Set(calls.map(call => call.client_request_id)).size).toBe(3);
    // The sender never sees the recipients' line.
    await expect(page.locator("[data-phone-number-notice]")).toHaveCount(0);
    // Nothing was left in the outbox to resend unasked.
    const outbox = await page.evaluate(async () => (await import("/app/chat/outbox.js")).listChatTextOutbox("demo-user"));
    expect(outbox).toEqual([]);
});

test("Escape is Edit, and texts without numbers are never asked", async ({ page }) => {
    await room(page);
    await warnLikeServer(page);
    await type(page, "see you at 3");
    await expect(page.locator(".chat-message.mine").filter({ hasText: "see you at 3" })).toHaveCount(1);
    await expect(page.getByRole("dialog", { name: TITLE })).toHaveCount(0);
    expect(await page.evaluate(() => window.sendCalls.at(-1))).toMatchObject({ body: "see you at 3", confirm_phone_number: false });

    await type(page, NUMBER_TEXT);
    await expect(page.getByRole("dialog", { name: TITLE })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: TITLE })).toHaveCount(0);
    await expect(page.locator(".chat-composer textarea")).toHaveValue(NUMBER_TEXT);
});

test("a held number says Can't send, is never retried and can be deleted", async ({ page }) => {
    await room(page);
    await warnLikeServer(page, { hold: true });
    await type(page, NUMBER_TEXT);
    const bubble = page.locator(".chat-message.mine").filter({ hasText: NUMBER_TEXT });
    await expect(bubble.locator(".chat-send-failure")).toContainText("Can't send · Held for review: it has a phone number");
    await expect(bubble.getByRole("button", { name: /retry/i })).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: TITLE })).toHaveCount(0);
    const outbox = await page.evaluate(async () => (await import("/app/chat/outbox.js")).listChatTextOutbox("demo-user"));
    expect(outbox).toEqual([]);
    await bubble.getByRole("button", { name: "Delete unsent message" }).click();
    await expect(bubble).toHaveCount(0);
});

test("the outbox keeps the question across retries; older records never carry it", async ({ page }) => {
    await room(page);
    await warnLikeServer(page);
    await page.evaluate(async () => {
        const { putChatTextOutbox } = await import("/app/chat/outbox.js");
        window.legacy = await putChatTextOutbox({ userId: "u", chatId: "c", clientRequestId: "r", body: "hi" });
        window.typed = await putChatTextOutbox({ userId: "u", chatId: "c", clientRequestId: "t", body: "hi", phoneNumberConfirmed: false });
        // A later write that doesn't say keeps what the record had.
        window.kept = await putChatTextOutbox({ userId: "u", chatId: "c", clientRequestId: "t", body: "hi" });
    });
    const records = await page.evaluate(() => [window.legacy.phone_number_confirmed, window.typed.phone_number_confirmed, window.kept.phone_number_confirmed]);
    expect(records).toEqual([null, false, false]);
});

test("recipients see the notice line under a number sent anyway, in light and dark", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const original = DemoAPI.prototype.getChatMessages;
        DemoAPI.prototype.getChatMessages = async function (...args) {
            const response = await original.apply(this, args);
            const theirs = response.items.filter(item => !item.viewer_is_sender && item.kind === "text" && item.status === "active");
            if (theirs.length) Object.assign(theirs.at(-1), { body: "my number is 408 555 0134", notice: "phone_number" });
            return response;
        };
    });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name: /Noah Williams/ }).first().click();
    const notice = page.locator("[data-phone-number-notice]");
    await expect(notice).toHaveCount(1);
    await expect(notice).toHaveText(NOTICE);
    const bubble = page.locator(".chat-message.theirs").filter({ has: notice });
    await expect(bubble).toContainText("my number is 408 555 0134");
    for (const theme of ["light", "dark"]) {
        await page.locator("html").evaluate((el, value) => { el.dataset.theme = value; }, theme);
        await expect(notice).toBeVisible();
    }
});

test("the notice line follows the iOS rule: recipients only, active texts only", async ({ page }) => {
    await page.goto("/app/?signin=1");
    const result = await page.evaluate(async () => {
        const { showsPhoneNumberNotice } = await import("/app/chat/phone-warning.js");
        const base = { notice: "phone_number", status: "active", kind: "text" };
        return [
            showsPhoneNumberNotice(base, false),
            showsPhoneNumberNotice(base, true),
            showsPhoneNumberNotice({ ...base, status: "deleted_by_author" }, false),
            showsPhoneNumberNotice({ ...base, kind: "photo" }, false),
            showsPhoneNumberNotice({ ...base, notice: null }, false),
        ];
    });
    expect(result).toEqual([true, false, false, false, false]);
});
