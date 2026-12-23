import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const card = page => page.locator(".chat-repeat-picks");
const attempts = page => page.evaluate(() => window.matchReads);
const online = page => page.evaluate(() => window.dispatchEvent(new Event("online")));
const tab = (page, name) => page.locator(`.nav-item[data-panel="${name}"]`).click();

async function start(page, first, second = "open") {
    await page.goto("/app/?demo=1&signin=1&recap=off&social=1");
    await page.evaluate(async ({ path, first, second }) => {
        const { DemoAPI } = await import(path);
        const request = DemoAPI.prototype.request;
        window.matchReads = [];
        DemoAPI.prototype.request = async function (url, options = {}) {
            if (!url.includes("/repeat-picks/match")) return request.call(this, url, options);
            window.matchClient = this;
            const attempt = window.matchReads.push(options.method || "GET");
            const outcome = attempt === 1 ? first : second;
            if (typeof outcome === "number") throw { status: outcome };
            if (outcome === "empty") return { prompt: null };
            if (outcome === "delayed") await new Promise(resolve => { window.finishRead = resolve; });
            return { prompt: {
                match_id: "demo-mutual", state: "open", expires_at: new Date(Date.now() + 60000).toISOString(),
                partner: { user_id: "hidden", first_name: "PrivateName", avatar_url: "/private.png" },
            } };
        };
    }, { path: modulePath("demo-api.js"), first, second });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await tab(page, "chats");
    await expect.poll(() => attempts(page)).toEqual(["GET"]);
    await expect(card(page)).toBeEmpty();
}

for (const [mode, first, colorScheme] of [["reconnect", 0, "light"], ["return", 503, "dark"], ["refresh", 408, "dark"]]) {
    test("a failed first match read recovers on " + mode, async ({ page }, info) => {
        await page.setViewportSize({ width: 320, height: 568 });
        await page.emulateMedia({ colorScheme });
        await start(page, first);
        if (mode === "reconnect") await online(page);
        if (mode === "refresh") await page.evaluate(async path => (await import(path)).refresh(), modulePath("routes/chats.js"));
        if (mode === "return") {
            await tab(page, "feed");
            await online(page);
            expect(await attempts(page)).toEqual(["GET"]);
            await tab(page, "chats");
        }
        await expect(card(page).getByRole("button", { name: "Connect" })).toBeVisible({ timeout: 1600 });
        await expect(card(page)).not.toContainText("PrivateName");
        await expect(card(page).locator("img")).toHaveCount(0);
        await online(page);
        expect(await attempts(page)).toEqual(["GET", "GET"]);
        await card(page).scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath(`recovered-${mode}-${colorScheme}.png`), scale: "css", animations: "disabled" });
    });
}

test("reconnecting in the background waits for the visible inbox", async ({ page }) => {
    await start(page, 0);
    await page.evaluate(() => Object.defineProperty(document, "hidden", { configurable: true, value: true }));
    await online(page);
    expect(await attempts(page)).toEqual(["GET"]);
    await page.evaluate(() => {
        delete document.hidden;
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(card(page).getByRole("button", { name: "Connect" })).toBeVisible();
    expect(await attempts(page)).toEqual(["GET", "GET"]);
});

test("a session change before reconnect cannot trigger a read for the old offer", async ({ page }) => {
    await start(page, 0);
    await page.evaluate(() => { matchClient.sessionRevision = (matchClient.sessionRevision || 0) + 1; });
    await online(page);
    expect(await attempts(page)).toEqual(["GET"]);
    await expect(card(page)).toBeEmpty();
});

for (const result of ["empty", 403, 429, 503]) {
    test("reconnect does not poll through " + result, async ({ page }) => {
        await start(page, result, 503);
        for (let i = 0; i < 3; ++i) await online(page);
        expect(await attempts(page)).toEqual(result === 503 ? ["GET", "GET"] : ["GET"]);
        await expect(card(page)).toBeEmpty();
    });
}

test("a reconnect in progress coalesces, and the previous session's reply stays hidden", async ({ page }) => {
    await start(page, 0, "delayed");
    await online(page);
    await page.waitForFunction(() => !!window.finishRead, null, { timeout: 1600 });
    await online(page);
    await page.evaluate(() => {
        matchClient.sessionRevision = (matchClient.sessionRevision || 0) + 1;
        finishRead();
    });
    await online(page);
    expect(await attempts(page)).toEqual(["GET", "GET"]);
    await expect(card(page)).toBeEmpty();
});
