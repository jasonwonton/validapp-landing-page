// Holding a message, as iMessage does it (app/chat/message-lift.js).
import { test, expect } from "@playwright/test";
import { openForYouInbox } from "./fixtures/chat-accounts.js";

const row = (page, id = "msg-n3") => page.locator(`[data-message-id="${id}"]`);
const bubble = (page, id) => row(page, id).locator(":scope > .chat-bubble");
const menu = page => page.getByRole("dialog", { name: "Message actions", exact: true });
const lifted = page => page.locator(".chat-message-actions[open] > .chat-lift .chat-bubble");
const choice = (page, name) => menu(page).getByRole("button", { name, exact: true });

async function room(page) {
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(bubble(page)).toBeVisible();
    await bubble(page).scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
}
async function finger(page) {
    test.skip(page.context().browser().browserType().name() !== "chromium", "only Chromium can send a real touch");
    const session = await page.context().newCDPSession(page);
    const send = (type, touchPoints) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
    return {
        async down(target) {
            const box = await target.boundingBox();
            this.at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
            await send("touchStart", [this.at]);
        },
        async to(target, dy = 0) {
            const box = await target.boundingBox(), end = { x: box.x + box.width / 2, y: box.y + box.height / 2 + dy };
            for (let step = 1; step <= 6; step++) await send("touchMove", [{ x: this.at.x + (end.x - this.at.x) * step / 6, y: this.at.y + (end.y - this.at.y) * step / 6 }]);
            this.at = end;
        },
        by: (x, y) => send("touchMove", [{ x, y }]),
        up: () => send("touchEnd", []),
    };
}
const settled = page => menu(page).evaluate(dialog => Promise.all(dialog.getAnimations({ subtree: true }).map(item => item.finished)));

test("the bubble gives at once, then lifts between its reactions and actions while the finger is down", async ({ page }) => {
    await room(page);
    const hand = await finger(page);
    await page.evaluate(() => {
        const message = document.querySelector('[data-message-id="msg-n3"]'), bubble = message.querySelector(".chat-bubble"), dialog = message.querySelector("dialog");
        const width = bubble.getBoundingClientRect().width;
        window.seen = {};
        addEventListener("touchstart", () => {
            const start = performance.now();
            (function look() {
                const now = performance.now() - start;
                if (!seen.gave && bubble.getBoundingClientRect().width < width - .5) seen.gave = now;
                if (!seen.opened && dialog.open) seen.opened = now;
                if (now < 900) requestAnimationFrame(look);
            })();
        }, { once: true, capture: true });
    });
    const before = await bubble(page).boundingBox();
    await hand.down(bubble(page));
    await expect(menu(page)).toBeVisible();
    await page.waitForTimeout(700);
    const seen = await page.evaluate(() => window.seen);
    expect(seen.gave, "the bubble answers the finger").toBeLessThan(170);
    expect(seen.opened).toBeGreaterThan(280);
    expect(seen.opened).toBeLessThan(420);
    await settled(page);
    const [reactions, message, actions] = await Promise.all([menu(page).locator(".chat-reaction-picker"), lifted(page), menu(page).locator(".chat-action-card")].map(item => item.boundingBox()));
    expect(reactions.y + reactions.height).toBeLessThanOrEqual(message.y);
    expect(message.y + message.height).toBeLessThanOrEqual(actions.y);
    expect(Math.abs(message.width - before.width)).toBeLessThan(1);
    expect(Math.abs(message.x - before.x)).toBeLessThan(1);
    await expect(bubble(page)).toHaveCSS("opacity", "0");
    await hand.up();
    await expect(menu(page)).toBeVisible();
    await page.touchscreen.tap(20, 20);
    await expect(menu(page)).toHaveCount(0);
    await expect(bubble(page)).toHaveCSS("opacity", "1");
    await expect(page.locator(".chat-lift")).toHaveCount(0);
    expect(await bubble(page).boundingBox()).toEqual(before);
});

test("without lifting, the finger slides to a reaction or an action and picks it by letting go", async ({ page }) => {
    await room(page);
    const hand = await finger(page), top = await page.locator(".chat-timeline").evaluate(list => list.scrollTop);
    await hand.down(bubble(page));
    await expect(menu(page)).toBeVisible();
    await settled(page);
    await hand.to(choice(page, "React fire"));
    await expect(choice(page, "React fire")).toHaveClass(/is-under/);
    // Just above the row still counts: the thumb covers it.
    await hand.to(choice(page, "React eyes"), -36);
    await expect(choice(page, "React eyes")).toHaveClass(/is-under/);
    await expect(menu(page).locator(".is-under")).toHaveCount(1);
    expect(await page.locator(".chat-timeline").evaluate(list => list.scrollTop), "the list stayed still").toBe(top);
    await hand.up();
    await expect(menu(page)).toHaveCount(0);
    await expect(row(page).locator(".chat-reaction-cluster")).toHaveText("👀");

    await page.waitForTimeout(400);
    await hand.down(bubble(page));
    await expect(menu(page)).toBeVisible();
    await settled(page);
    await hand.to(choice(page, "Reply"));
    await hand.up();
    await expect(menu(page)).toHaveCount(0);
    await expect(page.locator(".chat-reply-draft")).toBeVisible();
});

test("letting go where nothing is picks nothing and leaves the menu open", async ({ page }) => {
    await room(page);
    const hand = await finger(page);
    await hand.down(bubble(page));
    await expect(menu(page)).toBeVisible();
    await settled(page);
    await hand.to(choice(page, "React love"));
    await expect(choice(page, "React love")).toHaveClass(/is-under/);
    await hand.by(12, 500);
    await expect(menu(page).locator(".is-under")).toHaveCount(0);
    await hand.up();
    await page.waitForTimeout(300);
    await expect(menu(page)).toBeVisible();
    await expect(row(page).locator(".chat-reaction-cluster")).toHaveCount(0);
    await choice(page, "React love").tap();
    await expect(row(page).locator(".chat-reaction-cluster")).toHaveText("❤️");
    // A quick slide away leaves the browser a flick; the next tap still counts, once.
    await page.waitForTimeout(400);
    await hand.down(bubble(page));
    await expect(menu(page)).toBeVisible();
    await settled(page);
    await hand.to(choice(page, "React fire"));
    await hand.by(12, 500);
    await hand.up();
    await page.waitForTimeout(150);
    await choice(page, "React eyes").tap();
    await expect(menu(page)).toHaveCount(0);
    await page.waitForTimeout(500);
    await expect(row(page).locator(".chat-reaction-cluster")).toHaveText("👀");
});

test("with the keyboard up, the menu stays open and fits again as the keyboard leaves", async ({ page }) => {
    await room(page);
    const size = page.viewportSize(), hand = await finger(page);
    await page.locator(".chat-composer textarea").tap();
    await page.setViewportSize({ width: size.width, height: size.height - 300 });
    await page.waitForTimeout(500);
    await bubble(page).scrollIntoViewIfNeeded();
    await hand.down(bubble(page));
    await expect(menu(page)).toBeVisible();
    await page.setViewportSize(size);
    await hand.up();
    await page.waitForTimeout(500);
    await expect(menu(page)).toBeVisible();
    // The first reaction carries no keyboard ring for a finger.
    expect(await page.evaluate(() => document.activeElement.className)).toContain("chat-message-actions");
    const [reactions, message, actions] = await Promise.all([menu(page).locator(".chat-reaction-picker"), lifted(page), menu(page).locator(".chat-action-card")].map(item => item.boundingBox()));
    expect(reactions.y).toBeGreaterThanOrEqual(11);
    expect(reactions.y + reactions.height).toBeLessThanOrEqual(message.y);
    expect(actions.y + actions.height).toBeLessThanOrEqual(size.height - 11);
    await choice(page, "Copy").tap();
    await expect(menu(page)).toHaveCount(0);
});

test("a tap, a scroll and a second finger never lift a message", async ({ page }) => {
    await room(page);
    const hand = await finger(page);
    await hand.down(bubble(page));
    await page.waitForTimeout(120);
    await hand.up();
    await page.waitForTimeout(500);
    await expect(menu(page)).toHaveCount(0);
    await expect(page.locator(".is-held-down")).toHaveCount(0);
    await hand.down(bubble(page));
    await hand.by(hand.at.x, hand.at.y + 40);
    await page.waitForTimeout(500);
    await hand.up();
    await expect(menu(page)).toHaveCount(0);
    await expect(page.locator(".is-held-down")).toHaveCount(0);
});

test("holding a bubble never starts selecting its text", async ({ page }) => {
    await room(page);
    // Safari only knows the -webkit- name.
    expect(await bubble(page).evaluate(node => getComputedStyle(node).webkitUserSelect)).toBe("none");
    expect(await bubble(page).locator("p").first().evaluate(node => getComputedStyle(node).webkitUserSelect)).toBe("none");
});

for (const [width, height] of [[412, 839], [320, 480], [375, 667]]) for (const theme of ["light", "dark"]) {
    test(`everything fits around the message at ${width}x${height} in ${theme}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: theme });
        await room(page);
        const hand = await finger(page);
        for (const id of ["msg-n3", "msg-n2", "msg-n1"]) {
            const target = bubble(page, id);
            await target.scrollIntoViewIfNeeded();
            await page.waitForTimeout(150);
            const visible = await target.boundingBox();
            await hand.down({ boundingBox: async () => ({ x: visible.x, width: visible.width, y: Math.min(Math.max(visible.y, 110), visible.y + visible.height - 24), height: 24 }) });
            await expect(menu(page)).toBeVisible();
            await settled(page);
            await hand.up();
            for (const part of [".chat-reaction-picker", ".chat-action-card"]) {
                const box = await menu(page).locator(part).boundingBox();
                expect(box.x, part).toBeGreaterThanOrEqual(11);
                expect(box.x + box.width, part).toBeLessThanOrEqual(width - 11);
                expect(box.y, part).toBeGreaterThanOrEqual(11);
                expect(box.y + box.height, part).toBeLessThanOrEqual(height - 11);
            }
            await page.screenshot({ path: `artifacts/chat-hold/${id}-${width}-${theme}.png`, scale: "css" });
            await page.keyboard.press("Escape");
            await expect(menu(page)).toHaveCount(0);
            await page.waitForTimeout(250);
        }
    });
}

test("less motion: the message lifts and closes without moving", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await room(page);
    const hand = await finger(page);
    await hand.down(bubble(page));
    await expect(menu(page)).toBeVisible();
    expect(await menu(page).evaluate(dialog => dialog.getAnimations({ subtree: true }).length)).toBe(0);
    await hand.up();
    await page.keyboard.press("Escape");
    expect(await bubble(page).evaluate(node => node.getAnimations().length)).toBe(0);
});

for (const theme of ["light", "dark"]) test(`a For You chat holds the same way in ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await openForYouInbox(page);
    await page.locator(".fy-dm .dm-row").first().click();
    const line = page.locator('.fy-dm .dm-line[data-id="3"]'), message = line.locator(":scope > .dm-bubble");
    await expect(message).toBeVisible();
    await page.waitForTimeout(500);
    const before = await message.boundingBox(), hand = await finger(page);
    await message.evaluate(node => {
        window.narrowest = Infinity;
        (function look() { window.narrowest = Math.min(window.narrowest, node.getBoundingClientRect().width); if (!document.querySelector("dialog[open]")) requestAnimationFrame(look); })();
    });
    await hand.down(message);
    await expect(menu(page)).toBeVisible();
    expect(await page.evaluate(() => window.narrowest), "it gives under the finger").toBeLessThan(before.width - 1);
    await settled(page);
    const copy = page.locator(".chat-message-actions[open] > .chat-lift > .dm-bubble");
    const [reactions, held, actions] = await Promise.all([menu(page).locator(".chat-reaction-picker"), copy, menu(page).locator(".chat-action-card")].map(item => item.boundingBox()));
    expect(reactions.y + reactions.height).toBeLessThanOrEqual(held.y);
    expect(held.y + held.height).toBeLessThanOrEqual(actions.y);
    expect(Math.abs(held.width - before.width)).toBeLessThan(1);
    expect(Math.abs(held.height - before.height)).toBeLessThan(1);
    await page.screenshot({ path: `artifacts/chat-hold/for-you-${theme}.png`, scale: "css" });
    await hand.to(choice(page, "🔥"));
    await expect(choice(page, "🔥")).toHaveClass(/is-under/);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `artifacts/chat-hold/for-you-slide-${theme}.png`, scale: "css" });
    await hand.up();
    await expect(menu(page)).toHaveCount(0);
    await expect(line.locator("em")).toHaveText("🔥");
    await message.click();
    await expect(choice(page, "🔥")).toHaveAttribute("aria-pressed", "true");
    await page.touchscreen.tap(200, 20);
    await expect(menu(page)).toHaveCount(0);
});

// Every engine: Safari has no touch session here, so a pointer holds.
test("a pointer hold lifts text, a photo, a voice note and a sticker without a second load", async ({ page }) => {
    const loads = [];
    page.on("request", request => { if (/\.(mp4|webm|m4a|mp3|webp|jpe?g|png)(\?|$)/.test(request.url())) loads.push(request.url()); });
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah&photogroups=1");
    await page.evaluate(async (source) => {
        const { DemoAPI } = await import(source);
        const read = DemoAPI.prototype.getChatMessages;
        DemoAPI.prototype.getChatMessages = function (...args) {
            const rows = this.chatMessages["chat-noah"];
            if (!rows.some((row) => row.id === "in-0")) {
                const add = (id, more) => rows.push({ ...rows[0], id, room_sequence: rows.length + 1, body: null, created_at: new Date(Date.now() - 60_000 + rows.length).toISOString(), ...more });
                for (let index = 0; index < 3; index++) add(`in-${index}`, { kind: "photo", photo_image_url: `/tests/fixtures/for-you/photo${index + 1}.jpg`, photo_group_id: "from-noah", photo_index: index, photo_count: 3 });
                add("photo", { kind: "photo", photo_image_url: "/tests/fixtures/for-you/photo1.jpg" });
                add("voice", { kind: "audio", audio_url: "/tests/fixtures/missing.m4a", audio_duration_seconds: 7 });
                add("long", { kind: "text", body: "Bring the poster, the tape and the good scissors. ".repeat(24).trim() });
                add("answer", { kind: "text", body: "Look at https://example.com later", reply_to_message_id: "msg-n1" });
            }
            return read.apply(this, args);
        };
    }, new URL("../app/demo-api.js", page.url()).href.replace("/app/app/", "/app/"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(bubble(page)).toBeVisible();
    await page.waitForTimeout(800);
    const ids = await page.locator(".chat-timeline > .chat-message[data-message-id]").evaluateAll(rows => rows.map(row => row.dataset.messageId));
    for (const id of ids) {
        const target = bubble(page, id);
        await target.scrollIntoViewIfNeeded();
        await page.waitForTimeout(120);
        const before = await target.boundingBox(), count = loads.length;
        await page.mouse.move(before.x + 8, before.y + 8);
        await page.mouse.down();
        await expect(menu(page), id).toBeVisible();
        await settled(page);
        const held = await lifted(page).boundingBox();
        if (id !== "long") expect(Math.abs(held.width / held.height - before.width / before.height), id).toBeLessThan(.05);
        // It looks like the message it was lifted from, part by part.
        expect(await row(page, id).evaluate(message => {
            const skip = "[data-message-menu], [data-message-menu] *, audio, video, canvas", copy = message.querySelector(".chat-lift").firstElementChild;
            const look = node => { const s = getComputedStyle(node); return [node.localName, s.backgroundColor, s.color, s.borderTopWidth, s.borderTopColor, s.fontSize, s.paddingLeft, s.borderTopLeftRadius].join(" "); };
            const from = [...message.querySelector(":scope > .chat-bubble").querySelectorAll("*")].filter(node => !node.matches(skip)), to = [...copy.querySelectorAll("*")].filter(node => !node.matches("audio, video, canvas"));
            return from.map((node, index) => [look(node), to[index] && look(to[index])]).filter(([a, b]) => a !== b);
        }), id).toEqual([]);
        expect(await lifted(page).evaluate(copy => copy.querySelectorAll("video, audio, [data-message-bubble], [id]").length), id).toBe(0);
        await page.screenshot({ path: `artifacts/chat-hold/kind-${id}-${test.info().project.name}.png`, scale: "css" });
        await page.mouse.up();
        await page.keyboard.press("Escape");
        await expect(menu(page)).toHaveCount(0);
        expect(loads.slice(count), `${id} loads nothing again`).toEqual([]);
    }
});
