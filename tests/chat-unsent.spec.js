import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Messages that haven't been sent: what the person typed or chose stays until
// it is sent or they remove it, and never goes anywhere else.
const composer = (page) => page.locator(".chat-composer textarea");
const bubble = (page, text) => page.locator(".chat-message.mine").filter({ hasText: text });

async function signIn(page) {
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(composer(page)).toBeVisible();
    await page.evaluate(async ([outbox, chats]) => {
        window.box = await import(outbox);
        window.view = (await import(chats)).ensureView();
        window.store = view.store;
    }, [modulePath("chat/outbox.js"), modulePath("routes/chats.js")]);
    await page.waitForFunction(() => window.viewer && !store.state.loadingRoom);
}

// `window.viewer` is the demo server, once the room has read from it.
async function hook(page) {
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const original = DemoAPI.prototype.getChat;
        DemoAPI.prototype.getChat = function (...args) {
            window.viewer = this;
            return original.apply(this, args);
        };
    }, modulePath("demo-api.js"));
}

async function room(page) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&chat=chat-noah");
    await hook(page);
    await signIn(page);
}

async function reload(page) {
    await page.reload();
    await hook(page);
    await signIn(page);
}

async function open(page, name) {
    await page.locator('[data-chat-screen="room"]').getByRole("button", { name: "Back to chats" }).click();
    await page.getByRole("button", { name }).first().click();
    await expect(composer(page)).toBeVisible();
    await page.waitForFunction(() => !store.state.loadingRoom);
}

test("typed text and its reply stay in their own room, through a reload, until they are sent", async ({ page }) => {
    await room(page);
    await page.locator('[data-message-menu="msg-n4"]').click();
    await page.locator('[data-reply-message="msg-n4"]').click();
    await composer(page).fill("only for Noah\nline two\nline three");
    const tall = await composer(page).evaluate((field) => field.offsetHeight);
    await open(page, /Weekend Crew/);
    await expect(composer(page)).toHaveValue("");
    await expect(page.locator(".chat-reply-draft")).toBeHidden();
    expect(await composer(page).evaluate((field) => field.offsetHeight)).toBeLessThan(tall);
    await composer(page).fill("for the crew");
    await open(page, /Noah Williams/);
    await expect(composer(page)).toHaveValue("only for Noah\nline two\nline three");
    await expect(page.locator(".chat-reply-draft")).toBeVisible();
    expect(await composer(page).evaluate((field) => field.offsetHeight)).toBe(tall);

    await reload(page);
    await expect(composer(page)).toHaveValue("only for Noah\nline two\nline three");
    await expect(page.locator(".chat-reply-draft")).toBeVisible();
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(composer(page)).toHaveValue("");
    await expect(bubble(page, "only for Noah")).toHaveCount(1);
    expect(await page.evaluate(() => store.messages().at(-1).reply_to_message_id)).toBe("msg-n4");
    await reload(page);
    await expect(composer(page)).toHaveValue("");
    await open(page, /Weekend Crew/);
    await expect(composer(page)).toHaveValue("for the crew");
});

for (const how of ["another account", "sign-out"]) test("a draft is gone after " + how, async ({ page }) => {
    await room(page);
    await composer(page).fill("private words");
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).toContain("private words");
    await page.evaluate(async (how) => {
        if (how === "sign-out") await view.beforeSessionEnd();
        else {
            viewer.user = { id: "other-viewer" };
            await view.activate({ isCurrent: () => true });
        }
    }, how);
    await expect(composer(page)).toHaveValue("");
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain("private words");
});
