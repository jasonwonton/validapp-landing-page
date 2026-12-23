import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const card = page => page.locator(".chat-repeat-picks");
const tap = (page, name) => card(page).getByRole("button", { name }).click();
const actions = page => page.evaluate(() => matchLog);

async function setup(page, outcome) {
    await page.goto("/app/?demo=1&signin=1&recap=off&social=1");
    await page.evaluate(async ({ path, outcome }) => {
        const { DemoAPI } = await import(path);
        const request = DemoAPI.prototype.request;
        const prompt = {
            match_id: "demo-mutual", expires_at: new Date(Date.now() + 90_000).toISOString(),
            chat_id: "chat-noah", partner: { user_id: "classmate-2", first_name: "Noah" },
        };
        window.matchLog = [];
        window.outcome = outcome;
        DemoAPI.prototype.request = async function (url, options = {}) {
            if (url.includes("/repeat-picks/match")) {
                if (options.method === "POST") {
                    matchLog.push(JSON.parse(options.body).answer);
                    throw { status: outcome === "forbidden" ? 403 : outcome === "waiting" ? 408 : 0 };
                }
                matchLog.push("read");
                if (matchLog.length === 1) return { prompt: { ...prompt, state: "open" } };
                if (window.outcome === "offline") throw { status: 0 };
                if (window.outcome === "none") return { prompt: null };
                if (window.outcome === "different") return { prompt: { ...prompt, state: "matched", match_id: "other" } };
                if (window.outcome === "hold") {
                    window.client = this;
                    await new Promise(resolve => { window.resumeRead = resolve; });
                }
                return { prompt: { ...prompt, state: window.outcome } };
            }
            if (options.method === "POST" && /\/(chats|chat-invitations)\b/.test(url)) matchLog.push("chat");
            return request.call(this, url, options);
        };
    }, { path: modulePath("demo-api.js"), outcome });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(card(page)).toContainText("Someone you keep picking");
}

test("a lost Connect response checks the existing answer and opens only the confirmed room", async ({ page }) => {
    await setup(page, "matched");
    await tap(page, "Connect");
    await expect(card(page)).toContainText("You and Noah", { timeout: 1800 });
    await tap(page, /Say hi/);
    await expect(page.locator(".chat-room-header").filter({ visible: true })).toContainText("Noah");
    expect(await actions(page)).toEqual(["read", "yes", "read"]);
});

test("a timed out answer can settle to anonymous waiting", async ({ page }) => {
    await setup(page, "waiting");
    await tap(page, "Connect");
    await expect(card(page)).toContainText("You're in", { timeout: 1800 });
    await expect(card(page)).not.toContainText("Noah");
    await expect(card(page).locator("button,img")).toHaveCount(0);
    expect(await actions(page)).toEqual(["read", "yes", "read"]);
});

for (const result of ["none", "different", "forbidden"]) test("an unavailable choice leaves no stale reply · " + result, async ({ page }) => {
    await setup(page, result);
    await tap(page, "Not now");
    await expect(card(page)).toBeEmpty({ timeout: 1800 });
    expect(await actions(page)).toEqual(result === "forbidden" ? ["read", "no"] : ["read", "no", "read"]);
});

for (const width of [320, 390]) for (const theme of ["light", "dark"]) {
    test(`offline retry only checks the answer at ${width} in ${theme}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
        await page.emulateMedia({ colorScheme: theme });
        await setup(page, "offline");
        await tap(page, "Connect");
        const section = card(page);
        const check = section.getByRole("button", { name: "Check again" });
        await expect(check).toBeVisible({ timeout: 1800 });
        await expect(section.getByRole("button")).toHaveCount(1);
        await expect(section).not.toContainText("Noah");
        await page.evaluate(() => document.fonts.ready);
        await section.scrollIntoViewIfNeeded();
        expect(await section.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        expect((await check.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await page.screenshot({ path: info.outputPath(`check-${width}-${theme}.png`), scale: "css", animations: "disabled" });
        await page.evaluate(() => { window.outcome = "open"; });
        await check.click();
        await expect(section.getByRole("button", { name: "Connect" })).toBeVisible();
        expect(await actions(page)).toEqual(["read", "yes", "read", "read"]);
    });
}

for (const reason of ["blocked", "sign-in"]) test("a late check cannot reveal a match after " + reason, async ({ page }) => {
    await setup(page, "hold");
    await tap(page, "Connect");
    await page.waitForFunction(() => !!window.resumeRead);
    await expect(card(page).getByRole("button", { name: "Check again" })).toBeDisabled();
    await page.evaluate(reason => {
        if (reason === "blocked") {
            window.dispatchEvent(new CustomEvent("valid:block-change", {
                detail: { viewerId: "demo-user", personId: "classmate-2", blocked: true },
            }));
        } else {
            client.sessionRevision = (client.sessionRevision || 0) + 1;
        }
        window.outcome = "matched";
        resumeRead();
    }, reason);
    await expect(card(page)).toBeEmpty();
    expect(await actions(page)).toEqual(["read", "yes", "read"]);
});

test("offline Not now waits for an explicit check and never resubmits", async ({ page }) => {
    await setup(page, "none");
    await page.evaluate(() => Object.defineProperty(navigator, "onLine", { configurable: true, value: false }));
    await tap(page, "Not now");
    const check = card(page).getByRole("button", { name: "Check again" });
    await expect(check).toBeEnabled();
    expect(await actions(page)).toEqual(["read", "no"]);
    await page.evaluate(() => {
        delete navigator.onLine;
        window.dispatchEvent(new Event("online"));
    });
    await check.click();
    await expect(card(page)).toBeEmpty();
    expect(await actions(page)).toEqual(["read", "no", "read"]);
});

for (const state of ["open", "waiting", "matched"]) test("invitation expires during Check again · " + state, async ({ page }) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.clock.install();
    await setup(page, "offline");
    await tap(page, "Connect");
    const check = card(page).getByRole("button", { name: "Check again" });
    await expect(check).toBeEnabled();
    await page.evaluate(() => { window.outcome = "hold"; });
    await check.click();
    await page.waitForFunction(() => !!window.resumeRead);
    await expect(check).toBeDisabled();

    // The original offer's clock runs out while the answer read is in flight.
    await page.clock.fastForward(91_000);
    await expect(card(page)).toBeEmpty();
    await page.evaluate(async state => {
        window.outcome = state;
        resumeRead();
        await new Promise(requestAnimationFrame);
    }, state);
    if (state === "matched") {
        await expect(card(page)).toContainText("You and Noah");
        await expect(card(page).getByRole("button", { name: /Say hi/ })).toBeVisible();
    } else {
        await expect(card(page)).toBeEmpty();
        await expect(card(page)).toBeHidden();
    }
    expect(await actions(page)).toEqual(["read", "yes", "read", "read"]);
    expect(errors).toEqual([]);
});
