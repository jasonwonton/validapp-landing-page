import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// "Connecting…" in Chats and rooms (iOS ConnectingSwap in ChatsTopBar and
// ChatRoomHeaderLabel): in place of the title, and of a room's subtitle.

const title = (page) => page.locator(".chat-list-screen .chat-page-header").getByRole("heading", { level: 1 });
const label = (page) => page.locator(".chat-room-title .connecting-label");

async function openChats(page) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(title(page)).toHaveText("Chats");
}

test("with no network the Chats title and a room's subtitle say Connecting…", async ({ page, context }) => {
    await openChats(page);
    await context.setOffline(true);
    await expect(title(page)).toHaveAccessibleName("Connecting");
    await expect(title(page)).toHaveText("Connecting…");
    await context.setOffline(false);
    await expect(title(page)).toHaveText("Chats");

    await page.locator(".chat-row [data-open-chat]").first().click();
    await expect(page.locator(".chat-room-title strong")).toBeVisible();
    await expect(label(page)).toBeHidden();
    const name = await page.locator(".chat-room-title strong").boundingBox();
    await context.setOffline(true);
    await expect(label(page)).toBeVisible();
    await expect(page.locator(".chat-room-title small")).toBeHidden();
    // Its name stays where it was.
    expect((await page.locator(".chat-room-title strong").boundingBox()).x).toBeCloseTo(name.x, 0);
    await context.setOffline(false);
    await expect(label(page)).toBeHidden();
});

test("a blip shorter than 1.5 s never shows", async ({ page, context }) => {
    await openChats(page);
    await page.evaluate(() => {
        window.__shown = 0;
        new MutationObserver(() => { if (document.body.classList.contains("is-connecting")) window.__shown++; }).observe(document.body, { attributes: true });
    });
    await context.setOffline(true);
    await page.waitForTimeout(700);
    await context.setOffline(false);
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => window.__shown)).toBe(0);
});

test("the event stream alone being down shows only after 10 s, and only while requests fail", async ({ page }) => {
    await openChats(page);
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.failingSince = () => window.__failing === true;
        dispatchEvent(new CustomEvent("valid:chat-stream", { detail: { down: true } }));
    }, modulePath("demo-api.js"));
    await page.waitForTimeout(10_500);
    await expect(title(page)).toHaveText("Chats");
    await page.evaluate(() => { window.__failing = true; });
    await expect(title(page)).toHaveText("Connecting…");
    await page.evaluate(() => dispatchEvent(new CustomEvent("valid:chat-stream", { detail: { down: false } })));
    await expect(title(page)).toHaveText("Chats");
});
