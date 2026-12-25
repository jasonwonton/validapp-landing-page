import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// The like's hearts (for-you/heart-motion.js) and Share's one grid (share.js), on the localhost demo.

const PHOTO = "c3000000-0000-4000-8000-000000000003", COMMENTED = "c3000000-0000-4000-8000-000000000001";

async function open(page, { query = "foryou=1", config = {}, on = PHOTO } = {}) {
    await page.addInitScript(() => {
        window.pulses = [];
        Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (Linux; Android 14) Mobile" });
        Object.defineProperty(navigator, "vibrate", { configurable: true, value: (pattern) => { window.pulses.push(pattern); return true; } });
    });
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    await page.evaluate(async ({ demoModule, extra }) => {
        const { DemoAPI } = await import(demoModule);
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) { return Object.assign(await getConfig.apply(this, args), extra); };
        const getChats = DemoAPI.prototype.getChats;
        DemoAPI.prototype.getChats = async function (...args) { await window.chatsHeld; return getChats.apply(this, args); };
    }, { demoModule: modulePath("demo-api.js"), extra: config });
    await page.locator("#signInDialog[open]").getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    // A photo: a tap on a video this browser can't play is a retry, with a tick of its own.
    const post = page.locator(`[data-fy-page="${on}"]`);
    await post.evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
    await expect.poll(() => page.evaluate(() => window.__validForYou.debug().current)).toBe(on);
    return post;
}
const likes = (page) => page.evaluate(() => window.__validForYou.debug().requests.filter(({ path }) => path.endsWith("/like")).map(({ method }) => method));
const nothingLeft = (post) => expect.poll(() => post.evaluate((el) => el.querySelectorAll(".fy-heart, .fy-heart-bit, .fy-heart-ring, .fy-count-was").length), { timeout: 4000 }).toBe(0);
/** `count` taps, 120 ms apart, and the most hearts on screen after each. */
const taps = (post, count) => post.evaluate(async (el, count) => {
    const target = el.querySelector("[data-fy-tap]"), box = el.getBoundingClientRect(), seen = [];
    for (let index = 0; index < count; index += 1) {
        target.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: box.left + 150 + index * 4, clientY: box.top + 320 }));
        seen.push(el.querySelectorAll(".fy-heart:not(.is-leaving)").length);
        await new Promise((resolve) => setTimeout(resolve, 120));
    }
    return seen;
}, count);

test("quick taps each add a heart, send one like, never an unlike, and leave nothing behind", async ({ page }) => {
    const post = await open(page);
    const like = post.locator("[data-fy-action=like]");
    await page.evaluate(() => { window.pulses = []; });
    const seen = await taps(post, 6);
    expect(seen.slice(0, 3)).toEqual([0, 1, 2]);
    expect(Math.max(...seen)).toBeGreaterThanOrEqual(3);
    await expect(like).toHaveAttribute("aria-pressed", "true");
    await nothingLeft(post);
    await expect(like).toHaveAttribute("aria-pressed", "true");
    expect(await likes(page)).toEqual(["PUT"]);
    // One light tick, at the pop, for the whole run.
    expect(await page.evaluate(() => window.pulses)).toEqual([[15]]);
    // Liked already: hearts again, and still no unlike.
    await taps(post, 3);
    await nothingLeft(post);
    await expect(like).toHaveAttribute("aria-pressed", "true");
    expect(await likes(page)).toEqual(["PUT"]);
});

test("at most six hearts stand at once, and the oldest leaves first", async ({ page }) => {
    const post = await open(page);
    const left = await post.evaluate(async (el, path) => {
        const { popHeart } = await import(path);
        const host = el.querySelector("[data-fy-burst]");
        for (let index = 0; index < 9; index += 1) popHeart(host, 150 + index, 300);
        const hearts = [...host.querySelectorAll(".fy-heart")];
        return [hearts.filter((heart) => !heart.classList.contains("is-leaving")).length, hearts.findIndex((heart) => !heart.classList.contains("is-leaving"))];
    }, modulePath("for-you/heart-motion.js"));
    expect(left).toEqual([6, 3]);
    await nothingLeft(post);
});

test("the heart button plays for a like, stays quiet for an unlike, and rolls its count", async ({ page }) => {
    const post = await open(page);
    const like = post.locator("[data-fy-action=like]");
    const count = post.locator("[data-fy-like-count]");
    const before = await count.textContent();
    // Read in the same turn as the click: the ring is on for a third of a second.
    const press = () => like.evaluate((button) => { button.click(); return [button.querySelectorAll(".fy-heart-ring").length, button.querySelectorAll(".fy-heart-bit").length, button.querySelectorAll(".fy-count-was").length]; });
    expect(await press()).toEqual([1, 6, 1]);
    await expect(count).not.toHaveText(before);
    await nothingLeft(post);
    expect(await press()).toEqual([0, 0, 1]);
    await expect(count).toHaveText(before);
    await nothingLeft(post);
    // Ring, dots and number take no room of their own.
    expect(await like.evaluate((button) => button.scrollWidth <= button.clientWidth + 1)).toBe(true);
});

test("a comment's heart gets the small version, once, and its row stays still", async ({ page }) => {
    const post = await open(page, { on: COMMENTED });
    await post.locator("[data-fy-action=comments]").click();
    const like = page.locator("[data-c-like]").first();
    await expect(like).toHaveAttribute("aria-label", "Like comment");
    const row = page.locator("[data-c-row]").first();
    const icon = () => like.locator(".fy-icon").evaluate((el) => Math.round(el.closest("button").offsetTop + el.parentElement.clientTop));
    const [height, top] = [Math.round((await row.boundingBox()).height), await icon()];
    const dots = await page.evaluate(() => new Promise((resolve) => {
        const list = document.querySelector("[data-c-list]");
        new MutationObserver((_, watch) => {
            const found = list.querySelectorAll("[data-c-like] .fy-heart-bit").length;
            if (found) { watch.disconnect(); resolve(found); }
        }).observe(list, { childList: true, subtree: true });
        list.querySelector("[data-c-like]").click();
    }));
    expect(dots).toBe(5);
    await expect(like).toHaveAttribute("aria-label", "Unlike comment");
    await expect.poll(() => page.locator(".fy-heart-bit, .fy-heart-ring, .fy-count-was").count()).toBe(0);
    expect([Math.round((await row.boundingBox()).height), await icon()]).toEqual([height, top]);
});

test("with less motion a double tap is one heart that fades, and nothing flies", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const post = await open(page);
    const drawn = await post.evaluate(async (el) => {
        const target = el.querySelector("[data-fy-tap]"), box = el.getBoundingClientRect();
        for (let index = 0; index < 2; index += 1) target.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: box.left + 150, clientY: box.top + 320 }));
        await new Promise((resolve) => setTimeout(resolve, 60));
        const heart = el.querySelector(".fy-heart");
        const moves = [heart, heart.firstElementChild].flatMap((part) => part.getAnimations()).flatMap((run) => run.effect.getKeyframes()).flatMap(Object.keys);
        return { hearts: el.querySelectorAll(".fy-heart").length, others: el.querySelectorAll(".fy-heart-bit, .fy-heart-ring, .fy-count-was").length,
            moves: moves.filter((name) => ["transform", "translate", "scale", "rotate"].includes(name)) };
    });
    expect(drawn).toEqual({ hearts: 1, others: 0, moves: [] });
    await nothingLeft(post);
    expect(await likes(page)).toEqual(["PUT"]);
});

// ---- Share -------------------------------------------------------------------

const boxes = (sheet, selector) => sheet.locator(selector).evaluateAll((all) => all.map((el) => { const { left, right, top, bottom, width } = el.getBoundingClientRect(); return { left, right, top, bottom, width }; }));
/** The words themselves, not the box that holds them. */
const wordBoxes = (sheet, row) => sheet.locator(row).evaluate((el) => [...el.children].map((cell) => {
    const range = document.createRange();
    range.selectNodeContents(cell.lastElementChild);
    const { left, right, height } = range.getBoundingClientRect(), box = cell.lastElementChild.getBoundingClientRect();
    const { fontSize, lineHeight } = getComputedStyle(cell.lastElementChild);
    return { left: Math.max(left, box.left), right: Math.min(right, box.right), size: fontSize, lines: Math.round(height / (parseFloat(lineHeight) || 1.25 * parseFloat(fontSize))) };
}));
const near = (a, b, by = 0.6) => expect(Math.abs(a - b)).toBeLessThanOrEqual(by);

for (const width of [320, 375, 402, 430, 440]) test(`Share's rows stand on one grid at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 860 });
    const post = await open(page, { query: "foryou=1&fysavevideo=1", config: { for_you_web_save_video_enabled: true }, on: COMMENTED });
    await page.evaluate(() => { window.chatsHeld = new Promise((resolve) => { window.letChats = resolve; }); });
    await post.locator("[data-fy-action=share]").click();
    const sheet = page.locator("dialog.fy-share-sheet[open]");
    await expect(sheet.locator(".fy-share-chat-skeleton")).toHaveCount(6);
    await sheet.evaluate((el) => Promise.all(el.getAnimations().map((run) => run.finished)));
    const loading = [await sheet.boundingBox(), (await boxes(sheet, "[data-fy-apps] .fy-share-circle"))[0]];
    await page.evaluate(() => window.letChats());
    await expect(sheet.locator("[data-fy-chat]").first()).toBeVisible();
    // Nothing moved when the chats arrived.
    expect([await sheet.boundingBox(), (await boxes(sheet, "[data-fy-apps] .fy-share-circle"))[0]]).toEqual(loading);

    const people = await boxes(sheet, ".fy-share-chat-photo"), apps = await boxes(sheet, "[data-fy-apps] .fy-share-circle");
    const actions = await boxes(sheet, "[data-fy-post-actions] .fy-share-circle");
    const [title] = await boxes(sheet, "h2"), close = (await boxes(sheet, ".fy-share-close .fy-icon")).at(-1);
    expect(apps).toHaveLength(6);
    expect(actions.length).toBeGreaterThanOrEqual(2);
    for (const row of [people, actions]) row.forEach((circle, index) => { near(circle.left, apps[index].left); near(circle.width, apps[0].width); });
    near(apps[0].left, title.left);
    near(apps[5].right, close.right);
    if (width === 402) near(apps[0].width, 52, 1);

    const sizes = new Set();
    for (const row of [".fy-share-chat-row", "[data-fy-apps]", "[data-fy-post-actions] .fy-share-row"]) {
        const words = await wordBoxes(sheet, row);
        for (const [index, word] of words.entries()) {
            sizes.add(word.size);
            expect(word.lines).toBeLessThanOrEqual(row === ".fy-share-chat-row" ? 1 : 2);
            if (index) expect(word.left - words[index - 1].right).toBeGreaterThanOrEqual(7.5);
        }
    }
    expect(sizes.size).toBe(1);
    // The sheet ends just under its last row, and scrolls neither way.
    const [last] = (await boxes(sheet, "[data-fy-post-actions] .fy-share-row")).slice(-1), box = await sheet.boundingBox();
    expect(box.y + box.height - last.bottom).toBeLessThanOrEqual(17);
    expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);

    // Copied says so and moves nothing.
    await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => {} } }); });
    await sheet.locator("[data-fy-copy]").click();
    await expect(sheet.locator("[data-fy-copy]")).toContainText("Copied");
    expect(await boxes(sheet, "[data-fy-apps] .fy-share-circle")).toEqual(apps);
    expect(await sheet.boundingBox()).toEqual(box);
    await page.screenshot({ path: info.outputPath(`share-${width}.png`) });
});

test("people go by first name, a shared one with a last initial, a group by its whole name", async ({ page }) => {
    await page.goto("/app/?demo=1");
    const names = await page.evaluate(async (path) => {
        const { shortNames } = await import(path);
        const chats = [["Maya Lopez", 2], ["Maya Reed", 2], ["Theo Brand", 2], ["Priya", 2], ["Chem study group", 5]].map(([display_name, accepted_count]) => ({ display_name, accepted_count }));
        return chats.map(shortNames(chats));
    }, modulePath("for-you/share.js"));
    expect(names).toEqual(["Maya L.", "Maya R.", "Theo", "Priya", "Chem study group"]);
});
