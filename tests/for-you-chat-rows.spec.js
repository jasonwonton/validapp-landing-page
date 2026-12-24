import { expect, test } from "@playwright/test";
import { openForYouInbox } from "./fixtures/chat-accounts.js";
import { modulePath } from "./fixtures/app-modules.js";

const button = (room, name) => room.getByRole("button", { name, exact: true });
const latest = "Loved your latest sketch!";
const mine = "Thanks for the idea!";

async function roomAt(page, mode = "normal", theme = "light") {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await openForYouInbox(page);
    const room = page.locator(".fy-dm");
    await expect(room.locator(".dm-row").first()).toBeVisible();
    await page.evaluate(async ({ path, mode }) => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        const f = window.rowFixture = { writes: [], copied: [], seen: 0 };
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
            writeText: async text => { f.copied.push(text); },
        } });
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        yesterday.setHours(14, 0, 0, 0);
        api.request = async (url, options) => {
            const route = new URL(url, location.origin).pathname;
            if (route.endsWith("/messages") && options?.method === "POST") {
                f.writes.push(structuredClone(options.body));
                if (mode === "retry" && f.writes.length === 1) {
                    await new Promise(resolve => { f.release = resolve; });
                    throw { status: 503 };
                }
            }
            const result = await request(url, options);
            if (route.endsWith("/for-you-chats/room-1")) return { ...result, peer_read_sequence: f.seen };
            if (route.endsWith("/room-1/messages") && result?.messages) {
                for (const row of result.messages) {
                    if (row.sequence > 3) continue;
                    const minutes = [0, 30, 61][row.sequence - 1];
                    row.created_at = new Date(yesterday.getTime() + minutes * 60_000).toISOString();
                    if (mode === "hidden") {
                        if (row.id === "3") row.reply_to = { id: "2", body_preview: "Hidden fixture", from_me: false };
                    } else if (row.id === "2") {
                        Object.assign(row, { body: "That looks great!", notice: null, notice_kind: null });
                    }
                }
            }
            return result;
        };
    }, { path: modulePath("for-you/profile-gate.js"), mode });
    await room.locator(".dm-row").first().click();
    await expect(room.locator("textarea")).toBeVisible();
    return room;
}

async function send(room, body) {
    await room.locator("textarea").fill(body);
    await button(room, "Send").click();
}

test("loading history regroups times only after a gap over thirty minutes", async ({ page }) => {
    const room = await roomAt(page);
    await expect(room.locator(".dm-line")).toHaveCount(3);
    await expect(room.locator('.dm-line[data-id="1"] time')).toHaveText(/^Yesterday .+\d/);
    await expect(room.locator('.dm-line[data-id="2"] time')).toHaveCount(0);
    await expect(room.locator('.dm-line[data-id="3"] time')).toHaveText(/^Yesterday .+\d/);
});

test("a failed send retries the original key, then Sent becomes Seen", async ({ page }) => {
    const room = await roomAt(page, "retry");
    await send(room, mine);
    const pending = room.locator(".dm-pending");
    await expect(pending).toContainText(mine);
    await expect(pending).toContainText("Sending…");
    await expect(room.getByText("Sent", { exact: true })).toHaveCount(0);
    await page.evaluate(() => window.rowFixture.release());
    await expect(pending).toContainText("Didn’t send · Tap to try again");
    await button(room, "Try again").click();
    const delivered = room.locator(".dm-line.mine");
    await expect(delivered).toHaveCount(1);
    await expect(delivered.locator(".dm-state")).toHaveText("Sent");
    await expect(pending).toHaveCount(0);
    const writes = await page.evaluate(() => window.rowFixture.writes);
    expect(writes).toHaveLength(2);
    expect(writes[0].client_request_id).toBeTruthy();
    expect(writes[1]).toEqual(writes[0]);
    await page.evaluate(() => {
        window.rowFixture.seen = 4;
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(delivered.locator(".dm-state")).toHaveText("Seen");
    await expect(room.getByText("Sent", { exact: true })).toHaveCount(0);
});

for (const theme of ["light", "dark"]) {
    test(`a reply names the For You author and copies just the message in ${theme}`, async ({ page }, info) => {
        const room = await roomAt(page, "normal", theme);
        await button(room, latest).click();
        await button(room, "Reply").click();
        await send(room, mine);
        const row = room.locator(".dm-line.mine").last();
        const quote = row.locator("button small");
        await expect(quote).toContainText("@leo_on_keys");
        await expect(quote).toContainText(latest);
        await expect(row.locator("time")).toHaveText(/^Today .+\d/);
        await expect(row.locator(".dm-state")).toHaveText("Sent");
        await page.evaluate(() => document.fonts.ready);
        expect(await room.evaluate(el => [el, ...el.querySelectorAll(".dm-scroll,.dm-line")].every(node =>
            node.scrollWidth <= node.clientWidth))).toBe(true);
        await page.screenshot({ path: info.outputPath(`fy-rows-320-${theme}.png`), scale: "css", animations: "disabled" });
        await quote.click();
        await expect(room.locator('[data-id="3"] .dm-highlight')).toBeVisible();
        await expect(room.getByRole("dialog", { name: "Message actions" })).toHaveCount(0);
        await row.locator("[data-do=message]").click();
        await room.locator("[data-do=copy]").click();
        expect(await page.evaluate(() => window.rowFixture.copied)).toEqual([mine]);
        await row.locator("[data-do=message]").click();
        await button(room, "Reply").click();
        await send(room, "I tried it!");
        await expect(row.locator("button small")).toContainText("You");
        await expect(row.locator("button small")).toContainText(mine);
        await expect(room.locator(".dm-line .dm-state")).toHaveText("Sent");
    });
}

test("a hidden message stays out of quotes and cannot be copied after Hide", async ({ page }) => {
    const room = await roomAt(page, "hidden");
    await expect(button(room, "Show")).toBeVisible();
    await expect(room).not.toContainText("Hidden fixture");
    await expect(room.locator("[data-do=copy]")).toHaveCount(0);
    await button(room, "Show").click();
    await expect(room.locator('.dm-line[data-id="3"] button small')).toContainText("Hidden fixture");
    await room.locator('[data-id="2"] [data-do=message]').click();
    await expect(room.locator("[data-do=copy]")).toBeVisible();
    // The menu covers Hide; the message can still be withdrawn while it is open.
    await room.locator("[data-do=hide]").evaluate(control => control.click());
    await expect(room).not.toContainText("Hidden fixture");
    await expect(room.locator("[data-do=copy]")).toBeHidden();
    expect(await page.evaluate(() => window.rowFixture.copied)).toEqual([]);
});

test("deleting a failed local bubble clears its retry without sending or deleting remotely", async ({ page }) => {
    const room = await roomAt(page, "retry");
    await send(room, mine);
    await expect(room.locator(".dm-pending")).toContainText("Sending…");
    await page.evaluate(() => window.rowFixture.release());
    await button(room, "Delete").click();
    await expect(room.locator(".dm-pending")).toHaveCount(0);
    await expect(room.locator("textarea")).toHaveValue("");
    await expect(button(room, "Send")).toBeDisabled();
    expect(await page.evaluate(() => window.rowFixture.writes.length)).toBe(1);
    expect(await page.evaluate(() => window.__validForYou.debug().requests.filter(r => r.method === "DELETE"))).toEqual([]);
});
