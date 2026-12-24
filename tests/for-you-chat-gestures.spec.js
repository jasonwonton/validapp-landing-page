import { expect, test } from "@playwright/test";
import { openForYouInbox } from "./fixtures/chat-accounts.js";

const dm = page => page.locator(".fy-dm");
const message = page => dm(page).locator('.dm-line[data-id="3"] [data-do="message"]');
const reactions = page => page.evaluate(() => window.__validForYou.debug().requests
    .filter(r => r.path.includes("/for-you-chats/") && r.path.includes("/reaction")));

async function room(page, index = 0) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await openForYouInbox(page);
    await dm(page).locator(".dm-row").nth(index).click();
    await expect(message(page)).toContainText("Loved your latest sketch!");
}

// Send the compatibility click a mobile browser can emit even after a drag.
async function touch(row, dx, dy = 0, cancel = false) {
    await row.evaluate((button, { dx, dy, cancel }) => {
        const send = (type, x, y) => button.dispatchEvent(new PointerEvent(type, {
            bubbles: true, cancelable: true, pointerType: "touch", pointerId: 25, isPrimary: true,
            clientX: 80 + x, clientY: 200 + y, detail: type === "click" ? 1 : 0,
        }));
        send("pointerdown", 0, 0);
        send("pointermove", dx, dy);
        send(cancel ? "pointercancel" : "pointerup", dx, dy);
        if (!cancel) send("click", dx, dy);
    }, { dx, dy, cancel });
}

test("a right swipe replies to one visible message, focuses the composer and keeps the draft", async ({ page }) => {
    await room(page);
    const input = dm(page).locator("textarea");
    await input.fill("Unsent draft");
    await touch(message(page), 68, 5);
    await expect(dm(page).locator("[data-reply]")).toContainText("Loved your latest sketch!");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("Unsent draft");
    await expect(dm(page).getByRole("dialog", { name: "Message actions" })).toHaveCount(0);
    expect(await reactions(page)).toEqual([]);
});

test("short, vertical, left and cancelled gestures neither reply nor react", async ({ page }) => {
    await room(page);
    for (const [x, y, cancel] of [[57, 0], [65, 75], [-90, 0], [80, 0, true]]) {
        await touch(message(page), x, y, cancel);
        await expect(dm(page).getByRole("dialog", { name: "Message actions" })).toHaveCount(0);
        await expect(dm(page).locator("[data-reply]")).toBeHidden();
        await expect(dm(page).locator(".is-swiping")).toHaveCount(0);
    }
    expect(await reactions(page)).toEqual([]);
    await message(page).click();
    await expect(dm(page).getByRole("button", { name: "Reply", exact: true })).toBeVisible();
});

test("double tapping toggles only this message’s heart without flashing the actions", async ({ page }, info) => {
    await room(page);
    const tap = () => info.project.use.hasTouch ? message(page).tap() : touch(message(page), 0);
    for (const count of [1, 2]) {
        await tap();
        await expect(dm(page).getByRole("dialog", { name: "Message actions" })).toHaveCount(0);
        await tap();
        await expect.poll(async () => (await reactions(page)).length).toBe(count);
        await expect(dm(page).getByRole("dialog", { name: "Message actions" })).toHaveCount(0);
        if (count === 1) await expect(message(page)).toContainText("❤️");
        else await expect(message(page)).not.toContainText("❤️");
    }
    const [add, remove] = await reactions(page);
    expect(add.method).toBe("PUT");
    expect(add.body.emoji).toBe("❤️");
    expect(remove.method).toBe("DELETE");
    for (const r of [add, remove]) expect(r.path).toContain("/for-you-chats/room-1/messages/3/reaction");
});

test("one tap keeps actions available and a read-only room never reacts or quotes", async ({ page }) => {
    await room(page, 1);
    await touch(message(page), 75);
    await expect(dm(page).getByRole("dialog", { name: "Message actions" })).toHaveCount(0);
    await touch(message(page), 0);
    await expect(dm(page).getByRole("button", { name: "Delete for me", exact: true })).toBeVisible();
    await expect(dm(page).getByRole("button", { name: "Reply", exact: true })).toHaveCount(0);
    await expect(dm(page).locator("[data-reply]")).toBeHidden();
    expect(await reactions(page)).toEqual([]);
});

test("a single tap on a writable message still opens the message menu", async ({ page }) => {
    await room(page);
    await touch(message(page), 0);
    await expect(dm(page).getByRole("button", { name: "Reply", exact: true })).toBeVisible();
    expect(await reactions(page)).toEqual([]);
});

test("holding opens message options before release and never hearts", async ({ page }) => {
    await room(page);
    const pointer = { pointerType: "touch", pointerId: 34, isPrimary: true, clientX: 110, clientY: 220 };
    await message(page).dispatchEvent("pointerdown", pointer);
    await expect(dm(page).getByRole("button", { name: "Reply", exact: true })).toBeVisible();
    await message(page).dispatchEvent("pointerup", pointer);
    expect(await reactions(page)).toEqual([]);
});

test("hiding a flagged row during a swipe never quotes the withdrawn text", async ({ page }) => {
    await room(page);
    await dm(page).getByRole("button", { name: "Show", exact: true }).click();
    const flagged = dm(page).locator('.dm-line[data-id="2"] [data-do="message"]');
    const pointer = { pointerType: "touch", pointerId: 42, isPrimary: true, clientX: 96, clientY: 185 };
    await flagged.dispatchEvent("pointerdown", pointer);
    await flagged.dispatchEvent("pointermove", { ...pointer, clientX: 171 });
    await expect(dm(page).locator('.dm-line[data-id="2"]')).toHaveClass(/is-swiping/);
    await dm(page).getByRole("button", { name: "Hide", exact: true }).evaluate(button => button.click());
    await message(page).dispatchEvent("pointerup", { ...pointer, clientX: 171 });
    await expect(dm(page)).not.toContainText("Hidden fixture");
    await expect(dm(page).locator("[data-reply]")).toBeHidden();
    expect(await reactions(page)).toEqual([]);
});
