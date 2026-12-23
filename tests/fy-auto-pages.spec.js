import { expect, test } from "@playwright/test";
import { openForYouInbox } from "./fixtures/chat-accounts.js";
import { modulePath } from "./fixtures/app-modules.js";

const dm = page => page.locator(".fy-dm");

async function open(page, { theme = "light", width = 412 } = {}) {
    await page.setViewportSize({ width, height: 915 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("[data-chat-accounts]")).toBeVisible();
    await page.evaluate(async path => {
        const gate = await import(path);
        const { api } = gate.forYouScreens(), request = api.request;
        const actor = (await gate.currentForYouSelection()).identity_id;
        window.fail = null;
        api.request = async (url, options) => {
            const { pathname, searchParams } = new URL(url, location.origin);
            if (options?.method) return request(url, options);
            if (pathname.endsWith("/for-you-chats") && searchParams.get("folder") === "inbox") {
                const start = Number(searchParams.get("cursor"));
                if (start && window.fail === "inbox") throw new Error("Offline");
                const chats = Array.from({ length: 20 }, (_, i) => ({ identity_id: actor, id: "room-" + (start + i), state: "open",
                    peer_identity_id: "peer-" + (start + i), peer_username: "sketch" + (start + i), last_message: "Practice " + (start + i),
                    unread_count: 0, can_send: true }));
                return { chats, next_cursor: start < 40 ? String(start + 20) : null, requests: { count: 0, unread: 0 } };
            }
            const room = pathname.match(/\/for-you-chats\/(room-\d+)(\/messages)?$/);
            if (!room) return request(url, options);
            if (!room[2]) return { identity_id: actor, id: room[1], state: "open", can_send: true, peer_username: "sketch", peer_identity_id: "peer" };
            const before = Number(searchParams.get("before")) || 121;
            if (before < 121 && window.fail === "room") throw new Error("Offline");
            const messages = Array.from({ length: Math.min(50, before - 1) }, (_, i) => ({ id: "m" + (before - 1 - i), sequence: before - 1 - i,
                body: "Practice " + (before - 1 - i), sender_identity_id: i % 3 ? "peer" : actor }));
            return { messages, next_before: messages.at(-1).sequence > 1 ? messages.at(-1).sequence : null };
        };
    }, modulePath("for-you/profile-gate.js"));
    await openForYouInbox(page);
    await expect(dm(page).locator(".dm-row")).toHaveCount(20);
}
const end = page => dm(page).locator(".dm-scroll").evaluate(el => { el.scrollTop = el.scrollHeight; });

for (const [theme, width] of [["light", 412], ["dark", 412], ["light", 320]]) {
    test(`more chats load while scrolling, and the search row ends with a pencil · ${theme} ${width}`, async ({ page }) => {
        await open(page, { theme, width });
        const find = dm(page).getByRole("button", { name: "New message" });
        await expect(find.locator("[data-ui-icon=compose]")).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: `artifacts/social/fy-messages-${theme}-${width}.png`, scale: "css" });
        await end(page);
        await expect(dm(page).locator(".dm-row")).toHaveCount(40);
        await end(page);
        await expect(dm(page).locator(".dm-row")).toHaveCount(60);
        await expect(dm(page).locator("[data-more]")).toBeHidden();
    });
}

test("a failed page of chats keeps the list and offers Try again", async ({ page }) => {
    await open(page);
    await page.evaluate(() => { window.fail = "inbox"; });
    await end(page);
    const retry = dm(page).getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();
    await expect(dm(page).locator(".dm-row")).toHaveCount(20);
    await page.evaluate(() => { window.fail = null; });
    await retry.click();
    await expect(dm(page).locator(".dm-row")).toHaveCount(40);
    await expect(retry).toBeHidden();
});

test("older messages load above without moving the one being read, and a failure can be retried", async ({ page }) => {
    await open(page);
    await dm(page).locator(".dm-row").first().click();
    const lines = dm(page).locator(".dm-line");
    await expect(lines).toHaveCount(50);
    const reading = dm(page).locator("[data-id=m73]");
    const top = await dm(page).locator(".dm-scroll").evaluate(el => {
        el.scrollTop = 120;
        return el.querySelector("[data-id=m73]").getBoundingClientRect().top;
    });
    await expect(lines).toHaveCount(100);
    expect(await reading.evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(top, 0);
    await page.evaluate(() => { window.fail = "room"; });
    await dm(page).locator(".dm-scroll").evaluate(el => { el.scrollTop = 0; });
    const retry = dm(page).getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();
    await page.screenshot({ path: "artifacts/social/fy-room-retry.png", scale: "css" });
    await page.evaluate(() => { window.fail = null; });
    await retry.click();
    await expect(lines).toHaveCount(120);
    await expect(retry).toHaveCount(0);
});
