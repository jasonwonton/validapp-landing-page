import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Demo only. Noah's room answers from `rows`, 50 at a time; `chat3` holds the test's switches.
async function openRoom(page, { count = 30, rows = [], quote = null } = {}) {
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    await page.evaluate(async ({ path, count, rows, quote }) => {
        const { DemoAPI } = await import(path);
        const noon = (daysAgo) => { const day = new Date(); day.setDate(day.getDate() - daysAgo); day.setHours(12, 0, 0, 0); return day.getTime(); };
        const message = (index, fields = {}) => ({ id: `row-${index}`, chat_id: "chat-noah", room_sequence: index, sender_user_id: "classmate-2", sender_first_name: "Noah", sender_last_name: "Williams",
            kind: "text", body: `Practice note ${index}`, status: "active", viewer_is_sender: false, reaction_count: 0, reaction_summary: {}, created_at: new Date(noon(8) + index * 400_000).toISOString(), ...fields });
        const all = rows.length ? rows.map(({ day = 0, minute = 0, ...fields }, index) => message(index + 1, { created_at: new Date(noon(day) + minute * 60_000).toISOString(), ...fields }))
            : Array.from({ length: count }, (_, index) => message(index + 1));
        if (quote) Object.assign(all.at(-1), { body: "I remember this one", reply_to_message_id: quote });
        const chat3 = window.chat3 = { older: 0, sends: [], fail: false, hold: null, sendFails: false, sendHold: null };
        DemoAPI.prototype.getChatMessages = async function (_, chatId, options = {}) {
            if (chatId !== "chat-noah") return { items: [], next_before_sequence: null };
            if (options.afterSequence != null) return { items: all.filter((item) => item.room_sequence > options.afterSequence), next_before_sequence: null };
            if (options.beforeSequence) {
                chat3.older++;
                await chat3.hold;
                if (chat3.fail) throw Object.assign(new Error("Offline"), { status: 503 });
            }
            const items = all.filter((item) => !options.beforeSequence || item.room_sequence < options.beforeSequence).slice(-50);
            return { items, next_before_sequence: items[0]?.room_sequence > 1 ? items[0].room_sequence : null };
        };
        DemoAPI.prototype.sendChatMessage = async function (user, chatId, body) {
            chat3.sends.push(body.client_request_id);
            await chat3.sendHold;
            if (chat3.sendFails) throw Object.assign(new Error("Server busy"), { status: 503 });
            const sent = message(all.length + 1, { id: `sent-${chat3.sends.length}`, body: body.body, client_request_id: body.client_request_id, sender_user_id: user, viewer_is_sender: true, created_at: new Date().toISOString() });
            all.push(sent);
            return sent;
        };
    }, { path: modulePath("demo-api.js"), count, rows, quote });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator(".chat-timeline [data-message-id]").first()).toBeVisible();
    await page.waitForTimeout(400);
}
const timeline = (page) => page.locator(".chat-timeline");
const row = (page, id) => page.locator(`[data-message-id="${id}"]`);
const topOf = (locator) => locator.evaluate((node) => node.getBoundingClientRect().top);
const gap = (page) => timeline(page).evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop);

const DAYS = [
    { day: 40, body: "Are you doing robotics this year?" },
    { day: 3, body: "Tryouts got moved" },
    { day: 1, minute: 719, body: "Still up?" },
    { day: 0, minute: -719, body: "Ok now it's late" },
    { day: 0, minute: -715, body: "Good night" },
    { day: 0, minute: -200, body: "Morning! Bring the poster?", sender_user_id: "demo-user", viewer_is_sender: true },
];

test("day headers: one for each new day, none for a gap, and midnight ends a run", async ({ page }) => {
    await openRoom(page, { rows: DAYS });
    const headers = page.locator(".chat-day-separator");
    await expect(headers).toHaveCount(4);
    const words = await headers.allTextContents();
    expect(words[0]).toMatch(/^[A-Z][a-z]{2} \d{1,2}(, \d{4})?$/);
    expect(words[1]).toMatch(/^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day$/);
    expect(words.slice(2)).toEqual(["Yesterday", "Today"]);
    await expect(row(page, "row-3")).toHaveClass(/ends-sequence/);
    await expect(row(page, "row-4")).toHaveClass(/starts-sequence/);
    await expect(row(page, "row-5")).not.toHaveClass(/starts-sequence/);
    for (const selector of [".chat-day-separator", ".chat-reveal-time"]) await expect(page.locator(selector).first()).toHaveCSS("font-size", "12px");
});

test("the oldest loaded message has no header until nothing older exists, and older pages don't move the reader", async ({ page }) => {
    await openRoom(page, { count: 80 });
    await expect(row(page, "row-31")).toHaveCount(1);
    const first = () => timeline(page).evaluate((node) => [...node.children].find((child) => child.matches(".chat-day-separator, [data-message-id]")).className);
    expect(await first()).toContain("chat-message");
    await page.evaluate(() => { chat3.hold = new Promise((resolve) => { chat3.release = resolve; }); });
    await timeline(page).evaluate((node) => { node.scrollTop = 200; });
    await expect.poll(() => page.evaluate(() => chat3.older)).toBe(1);
    const id = await timeline(page).evaluate((node) => [...node.querySelectorAll("[data-message-id]")].find((item) => item.getBoundingClientRect().top > node.getBoundingClientRect().top + 40).dataset.messageId);
    const before = await topOf(row(page, id));
    await page.evaluate(() => chat3.release());
    await expect(row(page, "row-1")).toHaveCount(1);
    expect(Math.abs(await topOf(row(page, id)) - before)).toBeLessThan(1.5);
    expect(await first()).toContain("chat-day-separator");
});

test("a stuck text says so after five seconds; a failed one is sent again by a tap on it", async ({ page }) => {
    await openRoom(page);
    await page.evaluate(() => { chat3.sendFails = true; chat3.sendHold = new Promise((resolve) => { chat3.release = resolve; }); });
    await page.locator(".chat-composer textarea").fill("On my way");
    await page.locator(".chat-send-button").click();
    const mine = page.locator(".chat-message.mine").last();
    await expect(mine).toContainText("On my way");
    await page.waitForTimeout(3500);
    await expect(page.getByText("Still sending…")).toHaveCount(0);
    await expect(mine.getByText("Still sending…")).toBeVisible({ timeout: 4000 });
    expect(await gap(page)).toBeLessThan(2);
    await page.evaluate(() => { chat3.release(); chat3.sendHold = null; });
    const retry = page.getByRole("button", { name: "Not sent. Tap to retry" });
    await expect(retry).toBeVisible();
    await expect(retry).toHaveCSS("font-size", "12px");
    const target = await retry.evaluate((node) => node.getBoundingClientRect().height - 2 * parseFloat(getComputedStyle(node, "::after").top));
    expect(target).toBeGreaterThanOrEqual(44);
    await page.evaluate(() => { chat3.sendFails = false; });
    const sends = await page.evaluate(() => chat3.sends.length);
    await page.locator(".chat-message.failed .chat-bubble p").click();
    await expect(page.locator(".chat-message.failed")).toHaveCount(0);
    expect(await page.evaluate(() => [chat3.sends.length, new Set(chat3.sends).size])).toEqual([sends + 1, 1]);
});

test("a quote finds its original in older pages and lights it, without moving the list meanwhile", async ({ page }) => {
    await openRoom(page, { count: 180, quote: "row-20" });
    const quote = page.locator("[data-scroll-message]");
    await expect(quote).toHaveText("Earlier messageTap to view");
    await page.evaluate(() => { chat3.hold = new Promise((resolve) => { chat3.release = resolve; }); });
    const before = await topOf(quote);
    await quote.click();
    await expect(quote).toContainText("Loading…");
    expect(Math.abs(await topOf(quote) - before)).toBeLessThan(1);
    await page.evaluate(() => chat3.release());
    await expect(row(page, "row-20")).toBeInViewport();
    await expect(row(page, "row-20")).toHaveClass(/is-jump-lit/);
    expect(await page.evaluate(() => chat3.older)).toBe(3);
    await expect(row(page, "row-20")).not.toHaveClass(/is-jump-lit/, { timeout: 4000 });
    await expect(row(page, "row-20")).toBeInViewport();
    // Back down: the quote has its words now, and the arrow is there.
    await page.getByRole("button", { name: "Jump to the latest message" }).click();
    await expect(quote).toHaveText("Noah WilliamsPractice note 20");
});

test("scrolling away stops the search, a failed page offers a retry, and a missing original says so", async ({ page }) => {
    await openRoom(page, { count: 180, quote: "gone" });
    const quote = page.locator("[data-scroll-message]");
    await page.evaluate(() => { chat3.hold = new Promise((resolve) => { chat3.release = resolve; }); });
    await quote.click();
    await expect(quote).toContainText("Loading…");
    await timeline(page).hover();
    await page.mouse.wheel(0, -120);
    await expect(quote).toContainText("Tap to view");
    await page.evaluate(() => { chat3.release(); chat3.hold = null; chat3.fail = true; });
    await quote.click();
    await expect(quote).toContainText("Tap to retry");
    await page.evaluate(() => { chat3.fail = false; });
    await quote.click();
    await expect(quote).toContainText("Original message unavailable");
});

test("the round arrow comes up past 240px and goes back to the newest message", async ({ page }) => {
    await openRoom(page, { count: 40 });
    const arrow = page.locator("[data-jump-latest]");
    await expect(arrow).toBeHidden();
    const away = (pixels) => timeline(page).evaluate((node, pixels) => { node.scrollTop = node.scrollHeight - node.clientHeight - pixels; }, pixels);
    await away(200);
    await page.waitForTimeout(150);
    await expect(arrow).toBeHidden();
    const still = await topOf(row(page, "row-34"));
    await away(300);
    await expect(arrow).toBeVisible();
    expect(await topOf(row(page, "row-34")) - still).toBeCloseTo(100, 0);
    await expect(arrow).toHaveAccessibleName("Jump to the latest message");
    expect(await arrow.evaluate((node) => [node.offsetWidth, node.offsetHeight, getComputedStyle(node).borderRadius])).toEqual([44, 44, "50%"]);
    await arrow.click();
    await expect.poll(() => gap(page)).toBeLessThan(2);
    await expect(arrow).toBeHidden();
});

test("small lines are 12px, typing dots rest with reduced motion, and the draft sits in the middle of its box", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openRoom(page, { count: 6 });
    const sizes = await page.evaluate(() => {
        const host = document.querySelector(".chat-timeline");
        host.insertAdjacentHTML("beforeend", `<div id="probe"><article class="chat-message mine sending"><small class="chat-stalled-status">a</small><small class="chat-group-status">a</small><span class="chat-opened-status"><time>a</time><span class="chat-status-avatars"><b>+2</b></span></span><span class="chat-voice-clock">a</span><div class="chat-reply-preview"><span>a</span></div></article><span class="chat-typing-dots"><i></i></span></div>`);
        const size = [...host.querySelectorAll("#probe :is(small, time, b, .chat-voice-clock, .chat-reply-preview span)")].map((node) => getComputedStyle(node).fontSize);
        const dot = getComputedStyle(host.querySelector("#probe i")).animationName;
        host.querySelector("#probe").remove();
        return { size, dot };
    });
    expect(new Set(sizes.size)).toEqual(new Set(["12px"]));
    expect(sizes.dot).toBe("none");
    // Where Jua's capitals land: baseline from the font itself, against the middle of the box.
    for (const size of ["16px", "28px"]) {
        const off = await page.locator(".chat-composer textarea").evaluate(async (node, size) => {
            await document.fonts.load("16px Jua", "Message");
            const style = document.createElement("style"); style.textContent = `.chat-composer .chat-input-wrap textarea { font-size: ${size} !important; }`; document.head.append(style);
            const css = getComputedStyle(node), pen = document.createElement("canvas").getContext("2d");
            pen.font = `${css.fontSize} Jua`;
            const ink = pen.measureText("M"), line = parseFloat(css.lineHeight);
            const baseline = node.getBoundingClientRect().top + parseFloat(css.paddingTop) + (line - ink.fontBoundingBoxAscent - ink.fontBoundingBoxDescent) / 2 + ink.fontBoundingBoxAscent;
            const box = node.closest(".chat-input-wrap").getBoundingClientRect();
            const result = baseline - ink.actualBoundingBoxAscent / 2 - (box.top + box.height / 2);
            style.remove();
            return result;
        }, size);
        expect(Math.abs(off)).toBeLessThan(0.75);
    }
});

for (const colorScheme of ["light", "dark"]) test(`pictures in ${colorScheme}`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 412, height: 915 });
    await page.emulateMedia({ colorScheme });
    const shot = (name) => page.screenshot({ path: `artifacts/chat-top-fixes/${name}-${colorScheme}.png`, scale: "css" });
    await openRoom(page, { rows: [...DAYS, { minute: -199, body: "I have the poster, see you there", reply_to_message_id: "row-2" }, { minute: -198, body: "Which one was it?", reply_to_message_id: "older-message" }] });
    await shot("days-and-quotes");
    await page.locator('[data-scroll-message="row-2"]').click();
    await expect(row(page, "row-2")).toHaveClass(/is-jump-lit/);
    await page.waitForTimeout(400);
    await shot("quote-lit");
    const box = await row(page, "row-5").boundingBox();
    await page.mouse.move(350, box.y + 8);
    await page.mouse.down();
    await page.mouse.move(320, box.y + 8, { steps: 2 });
    await page.mouse.move(220, box.y + 8, { steps: 4 });
    await shot("swipe-time");
    await page.mouse.up();
    await page.evaluate(() => { chat3.sendFails = true; chat3.sendHold = new Promise((resolve) => { chat3.release = resolve; }); });
    await page.locator(".chat-composer textarea").fill("On my way");
    await page.locator(".chat-send-button").click();
    await expect(page.getByText("Still sending…")).toBeVisible({ timeout: 8000 });
    await page.waitForTimeout(300);
    await shot("still-sending");
    await page.evaluate(() => chat3.release());
    await expect(page.getByRole("button", { name: "Not sent. Tap to retry" })).toBeVisible();
    await shot("not-sent");
    await openRoom(page, { count: 40 });
    await timeline(page).evaluate((node) => { node.scrollTop -= 500; });
    await expect(page.locator("[data-jump-latest]")).toBeVisible();
    await page.waitForTimeout(300);
    await shot("arrow");
});
