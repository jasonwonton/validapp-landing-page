import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const row = page => page.locator('[data-message-id="msg-n3"]');
const tap = (node, options) => test.info().project.use.hasTouch ? node.tap(options) : node.click(options);
const cluster = page => row(page).locator(".chat-reaction-cluster");
async function pick(page, type) {
    await row(page).locator("[data-message-menu]").evaluate(button => button.click());
    await page.getByRole("button", { name: "React " + type, exact: true }).click({ timeout: 2200 });
}
// Answers the reaction that is waiting, then picks the next one before the app's
// own retry (0.4 s) can come first on a slow machine.
async function replyThenPick(page, status, type) {
    await expect.poll(() => page.evaluate(() => window.responses.length), { timeout: 2000 }).toBeGreaterThan(0);
    await row(page).locator("[data-message-menu]").evaluate(button => button.click());
    const next = page.getByRole("button", { name: "React " + type, exact: true });
    await expect(next).toBeVisible();
    await next.evaluate((button, code) => new Promise(done => {
        window.responses.shift()(code);
        setTimeout(() => { button.click(); done(); });
    }), status);
}
async function open(page) {
    await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const write = DemoAPI.prototype.setChatMessageReaction;
        window.writes = [];
        window.responses = [];
        DemoAPI.prototype.setChatMessageReaction = async function (...args) {
            window.writes.push(args[3]);
            return new Promise((resolve, reject) => window.responses.push(async status => {
                if (status) return reject(Object.assign(new Error(), { status, retryAfterSeconds: status === 429 ? 1 : null }));
                resolve(await write.apply(this, args));
            }));
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(row(page)).toBeVisible();
}
const writes = page => page.evaluate(() => window.writes);
async function reply(page, status = 0) {
    await expect.poll(() => page.evaluate(() => window.responses.length), { timeout: 2000 }).toBeGreaterThan(0);
    await page.evaluate(code => window.responses.shift()(code), status);
}

for (const theme of ["light", "dark"]) test("last reaction appears immediately and survives earlier confirmation in " + theme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme });
    await open(page);
    await pick(page, "love");
    await expect(cluster(page).locator("img")).toHaveAttribute("alt", "❤️", { timeout: 1200 });
    await pick(page, "fire");
    await expect(cluster(page).locator("img")).toHaveAttribute("alt", "🔥");
    await expect(row(page).locator(".chat-reaction-count")).toHaveText("1");
    const contrast = await row(page).locator(".has-own-reaction").evaluate(button => {
        const luminance = css => css.match(/\d+/g).slice(0, 3).reduce((total, value, i) => {
            const c = Number(value) / 255;
            return total + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
        }, 0);
        const style = getComputedStyle(button);
        const a = luminance(style.color), b = luminance(style.backgroundColor);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
    expect(await writes(page)).toEqual(["love"]);
    await reply(page);
    await expect.poll(() => writes(page)).toEqual(["love", "fire"]);
    await expect(cluster(page).locator("img")).toHaveAttribute("alt", "🔥");
    await reply(page);
    await page.screenshot({ path: info.outputPath("chat-reaction-" + theme + ".png"), scale: "css", animations: "disabled" });
    await pick(page, "fire");
    await expect(cluster(page)).toHaveCount(0);
    await reply(page, 403);
    await expect(cluster(page).locator("img")).toHaveAttribute("alt", "🔥");
    await expect(page.getByText("Couldn't update that reaction.", { exact: true })).toBeVisible({ timeout: 1800 });
    expect(await writes(page)).toEqual(["love", "fire", null]);
});

test("only the latest reaction retries after an uncertain response", async ({ page }) => {
    await open(page);
    await pick(page, "love");
    await replyThenPick(page, 408, "eyes");
    await reply(page, 502);
    await reply(page);
    await expect(cluster(page).locator("img")).toHaveAttribute("alt", "👀");
    expect(await writes(page)).toEqual(["love", "eyes", "eyes"]);
});

test("return to inbox disarms the retry and no error appears in another room", async ({ page }) => {
    await open(page);
    await pick(page, "eyes");
    await page.getByRole("button", { name: "Back to chats", exact: true }).click();
    await reply(page, 408);
    await page.waitForTimeout(600);
    expect(await writes(page)).toEqual(["eyes"]);
    await expect(page.getByText("Couldn't update that reaction.", { exact: true })).toHaveCount(0);
});

test("late save response never undoes a more recent heart", async ({ page }) => {
    await open(page);
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const save = DemoAPI.prototype.saveChatMessage;
        DemoAPI.prototype.saveChatMessage = async function (...args) {
            const snapshot = await save.apply(this, args);
            return new Promise(resolve => { window.confirmSave = () => resolve(snapshot); });
        };
    }, modulePath("demo-api.js"));
    await tap(row(page).locator(".chat-bubble p").first());
    await page.waitForFunction(() => !!window.confirmSave);
    await pick(page, "love");
    await reply(page);
    await expect(cluster(page).locator("img")).toHaveAttribute("alt", "❤️");
    await page.evaluate(() => window.confirmSave());
    await expect(row(page).locator(".chat-saved-label")).toBeVisible();
    await expect(cluster(page).locator("img")).toHaveAttribute("alt", "❤️", { timeout: 1300 });
});

test("adapter respects Retry-After for reaction writes without changing unrelated writes", async ({ page }) => {
    await page.goto("/app/?demo=1");
    await page.route("**/api/v1/users/demo/**", route => route.fulfill({
        status: 503, headers: { "Retry-After": "42" }, json: { detail: "busy" },
    }));
    const waits = await page.evaluate(async path => {
        const { ValidAPI } = await import(path);
        const api = new ValidAPI();
        api.baseURL = location.origin + "/api/v1";
        const wait = err => err.retryAfterSeconds;
        return [await api.setChatMessageReaction("demo", "room", "message", "love").catch(wait),
            await api.request("/users/demo/reaction-check/two", { method: "PUT" }).catch(wait)];
    }, modulePath("api.js"));
    expect(waits).toEqual([42, null]);
});

test("a server cooldown applies to later picks and only sends the final choice", async ({ page }) => {
    await open(page);
    await pick(page, "love");
    await pick(page, "eyes");
    await replyThenPick(page, 429, "fire");
    await expect(cluster(page).locator("img")).toHaveAttribute("alt", "🔥");
    await page.waitForTimeout(350);
    expect(await writes(page)).toEqual(["love"]);
    await reply(page);
    expect(await writes(page)).toEqual(["love", "fire"]);
});

test("a refusal stops queued reactions on the same row", async ({ page }) => {
    await open(page);
    await pick(page, "love");
    await pick(page, "fire");
    await reply(page, 403);
    await expect(cluster(page)).toHaveCount(0, { timeout: 1200 });
    expect(await writes(page)).toEqual(["love"]);
});

test("refresh of the open room keeps the newest unsent choice", async ({ page }) => {
    await open(page);
    await pick(page, "love");
    await pick(page, "fire");
    await page.evaluate(async path => { await (await import(path)).refresh(); }, modulePath("routes/chats.js"));
    await expect(cluster(page).locator("img")).toHaveAttribute("alt", "🔥", { timeout: 1100 });
    await reply(page);
    await reply(page);
    expect(await writes(page)).toEqual(["love", "fire"]);
});
