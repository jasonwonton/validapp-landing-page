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

test("a held number says only Can't send, is never retried, and long-press Remove takes it away", async ({ page }) => {
    await room(page);
    await warnLikeServer(page, { hold: true });
    await type(page, NUMBER_TEXT);
    const bubble = page.locator(".chat-message.mine").filter({ hasText: NUMBER_TEXT });
    await expect(bubble.locator(".chat-send-failure")).toHaveText("Can't send · Held for review: it has a phone number");
    // As on iOS: no retry, no visible Delete and no "Not sent" in the bubble.
    await expect(bubble.getByRole("button", { name: /retry|Delete/i })).toHaveCount(0);
    await expect(bubble.locator(".chat-bubble time")).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: TITLE })).toHaveCount(0);
    const outbox = await page.evaluate(async () => (await import("/app/chat/outbox.js")).listChatTextOutbox("demo-user"));
    expect(outbox).toEqual([]);
    await bubble.getByRole("button", { name: "Message actions" }).click();
    const menu = bubble.getByRole("dialog", { name: "Message actions" });
    await expect(menu.getByRole("button", { name: "Delete for me" })).toHaveCount(0);
    await menu.getByRole("button", { name: "Remove" }).click();
    await expect(bubble).toHaveCount(0);
});

test("a failed text says Not sent · Tap to retry with no Delete beside it", async ({ page }) => {
    await room(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        DemoAPI.prototype.sendChatMessage = async function () { throw new APIError("Bad", 400, { code: "nope", message: "Bad" }); };
    });
    await type(page, "hello there");
    const bubble = page.locator(".chat-message.mine").filter({ hasText: "hello there" });
    await expect(bubble.getByRole("button", { name: "Not sent. Tap to retry" })).toBeVisible();
    await expect(bubble.getByRole("button", { name: /Delete/ })).toHaveCount(0);
    await expect(bubble.locator(".chat-bubble time")).toHaveCount(0);
});

async function seedOutbox(page, records) {
    await page.evaluate(async (records) => {
        const outbox = await import("/app/chat/outbox.js");
        for (const record of records) await outbox.putChatTextOutbox({ userId: "demo-user", ...record });
    }, records);
}

test("a background retry that is asked about keeps the text for the room, which asks on retry", async ({ page }) => {
    await room(page);
    await warnLikeServer(page);
    await seedOutbox(page, [{ chatId: "chat-friends", clientRequestId: "bg-number", body: NUMBER_TEXT, phoneNumberConfirmed: false }]);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(() => page.evaluate(() => window.sendCalls.length)).toBe(1);
    // No sheet over the wrong room, and the record stays, out of automatic retries.
    await expect(page.getByRole("dialog", { name: TITLE })).toHaveCount(0);
    const records = await page.evaluate(async () => (await import("/app/chat/outbox.js")).listChatTextOutbox("demo-user"));
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ client_request_id: "bg-number", phone_number_confirmed: false });
    expect(records[0].attempts).toBeGreaterThanOrEqual(8);
    await page.locator('[data-chat-screen="room"]').getByRole("button", { name: "Back to chats" }).click();
    await page.getByRole("button", { name: /Weekend Crew/ }).first().click();
    const bubble = page.locator(".chat-message.mine").filter({ hasText: NUMBER_TEXT });
    await bubble.getByRole("button", { name: "Not sent. Tap to retry" }).click();
    await expect(page.getByRole("dialog", { name: TITLE })).toBeVisible();
    await expect(page.locator(".chat-composer textarea")).toHaveValue(NUMBER_TEXT);
});

test("a held answer to a background retry keeps the text too", async ({ page }) => {
    await room(page);
    await warnLikeServer(page, { hold: true });
    await seedOutbox(page, [{ chatId: "chat-friends", clientRequestId: "bg-held", body: NUMBER_TEXT, phoneNumberConfirmed: false }]);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(() => page.evaluate(() => window.sendCalls.length)).toBe(1);
    const records = await page.evaluate(async () => (await import("/app/chat/outbox.js")).listChatTextOutbox("demo-user"));
    expect(records.map(record => record.client_request_id)).toEqual(["bg-held"]);
    await page.locator('[data-chat-screen="room"]').getByRole("button", { name: "Back to chats" }).click();
    await page.getByRole("button", { name: /Weekend Crew/ }).first().click();
    const bubble = page.locator(".chat-message.mine").filter({ hasText: NUMBER_TEXT });
    await bubble.getByRole("button", { name: "Not sent. Tap to retry" }).click();
    await expect(bubble.locator(".chat-send-failure")).toHaveText("Can't send · Held for review: it has a phone number");
});

test("an automatic retry asked about in the open room never holds up other rooms' texts", async ({ page }) => {
    await room(page);
    await warnLikeServer(page);
    await seedOutbox(page, [
        { chatId: "chat-noah", clientRequestId: "open-number", body: NUMBER_TEXT, phoneNumberConfirmed: false },
    ]);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByRole("dialog", { name: TITLE })).toBeVisible();
    // While the sheet is open, another room's text still goes.
    await seedOutbox(page, [{ chatId: "chat-friends", clientRequestId: "other-room", body: "see you soon", phoneNumberConfirmed: false }]);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(() => page.evaluate(() => window.sendCalls.map(call => call.client_request_id))).toContain("other-room");
});

test("two warnings in a row show one sheet; Escape and leaving the room send nothing", async ({ page }) => {
    await room(page);
    await warnLikeServer(page);
    await type(page, NUMBER_TEXT);
    await expect(page.getByRole("dialog", { name: TITLE })).toBeVisible();
    await seedOutbox(page, [{ chatId: "chat-noah", clientRequestId: "second", body: "or 408 555 0199", phoneNumberConfirmed: false }]);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(() => page.evaluate(() => window.sendCalls.length)).toBe(2);
    await expect(page.locator("dialog.chat-phone-warning")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog.chat-phone-warning")).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.sendCalls.length)).toBe(2);
    // Leaving the room takes an open sheet away, unanswered.
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.getByRole("dialog", { name: TITLE })).toBeVisible();
    await page.evaluate(() => history.back());
    await expect(page.locator("dialog.chat-phone-warning")).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.sendCalls.map(call => call.confirm_phone_number))).not.toContain(true);
});

test("a session that ends under the sheet closes it and sends nothing", async ({ page }) => {
    await room(page);
    await warnLikeServer(page);
    await type(page, NUMBER_TEXT);
    await expect(page.getByRole("dialog", { name: TITLE })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    await expect(page.locator("dialog.chat-phone-warning")).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.sendCalls.map(call => call.confirm_phone_number))).toEqual([false]);
});

test("a reply comes back with the text when the warning asks", async ({ page }) => {
    await room(page);
    await warnLikeServer(page);
    const theirs = page.locator(".chat-message.theirs").filter({ has: page.locator(".chat-bubble p") }).last();
    await theirs.getByRole("button", { name: "Message actions" }).click();
    await theirs.getByRole("dialog", { name: "Message actions" }).getByRole("button", { name: "Reply" }).click();
    await expect(page.locator(".chat-reply-draft")).toBeVisible();
    await type(page, NUMBER_TEXT);
    await expect(page.getByRole("dialog", { name: TITLE })).toBeVisible();
    await expect(page.locator(".chat-reply-draft")).toBeVisible();
    const replyId = await page.evaluate(() => window.sendCalls[0].reply_to_message_id);
    expect(replyId).toBeTruthy();
    await page.getByRole("dialog", { name: TITLE }).getByRole("button", { name: "Send anyway" }).click();
    await expect(page.locator(".chat-reply-draft")).toBeHidden();
    expect(await page.evaluate(() => window.sendCalls.at(-1))).toMatchObject({ confirm_phone_number: true, reply_to_message_id: replyId });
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
        const { showsPhoneNumberNotice } = await import("/app/chat/models.js");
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

test("Back with the sheet open closes it and sends nothing", async ({ page }) => {
    await room(page);
    await warnLikeServer(page);
    await type(page, NUMBER_TEXT);
    await expect(page.getByRole("dialog", { name: TITLE })).toBeVisible();
    // Chrome spends Back on the open modal (its close watcher) or on the room:
    // either way the sheet goes unanswered and the text waits in the composer.
    await page.goBack();
    await expect(page.locator("dialog.chat-phone-warning")).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.sendCalls.map((call) => call.confirm_phone_number))).toEqual([false]);
});

test("an account change closes an open sheet unanswered (what resetForUser runs)", async ({ page }) => {
    await page.goto("/app/?signin=1");
    const answer = await page.evaluate(async () => {
        const sheet = await import("/app/chat/phone-warning.js");
        const { closePhoneNumberWarning } = await import("/app/chat/models.js");
        const asking = sheet.askAboutPhoneNumber();
        const open = document.querySelectorAll("dialog.chat-phone-warning[open]").length;
        closePhoneNumberWarning();
        return { open, answer: await asking, left: document.querySelectorAll("dialog.chat-phone-warning").length };
    });
    expect(answer).toEqual({ open: 1, answer: null, left: 0 });
});

test("a held bubble's menu opens by keyboard and by right-click, and Remove takes it away", async ({ page }) => {
    await room(page);
    await warnLikeServer(page, { hold: true });
    await type(page, NUMBER_TEXT);
    const bubble = page.locator(".chat-message.mine").filter({ hasText: NUMBER_TEXT });
    await expect(bubble.locator(".chat-send-failure")).toHaveText("Can't send · Held for review: it has a phone number");
    // Keyboard: focus the bubble's menu button and press Enter.
    await bubble.getByRole("button", { name: "Message actions" }).focus();
    await page.keyboard.press("Enter");
    const menu = bubble.getByRole("dialog", { name: "Message actions" });
    await expect(menu.getByRole("button", { name: "Remove" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    // Right-click on the bubble.
    await bubble.locator(".chat-bubble").click({ button: "right" });
    await expect(menu.getByRole("button", { name: "Remove" })).toBeVisible();
    await menu.getByRole("button", { name: "Remove" }).click();
    await expect(bubble).toHaveCount(0);
});
