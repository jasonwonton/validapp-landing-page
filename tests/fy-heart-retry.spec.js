import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const tap = button => test.info().project.use.hasTouch ? button.tap() : button.click();
const actor = page => page.evaluate(() => window.__validForYou.debug().selection.identity_id);
const writes = page => page.evaluate(() => window.__validForYou.debug().requests
    .filter(request => request.path.endsWith("/like")).map(request => request.method));

for (const scenario of ["gray heart", "failed card read", "offline profile check", "queued Undo"]) {
    test("a lost like reply cannot send a retry as another profile after " + scenario, async ({ page }) => {
        await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=two");
        await page.getByRole("button", { name: /^sign in$/i }).first().click();
        const heart = page.locator(".fy-layer .fy-page").first().locator("[data-fy-action=like]");
        await expect(heart).toHaveAttribute("aria-pressed", "false");
        const original = await actor(page);
        await page.evaluate(async path => {
            const { api } = (await import(path)).forYouScreens();
            const put = api.like;
            api.like = async post => {
                api.like = put;
                await put(post);
                await new Promise(resolve => { window.releaseLike = resolve; });
                throw { status: 408 };
            };
        }, modulePath("for-you/profile-gate.js"));

        await tap(heart);
        await page.waitForFunction(() => Boolean(window.releaseLike));
        await expect(heart).toHaveAttribute("aria-pressed", "true");
        // The write committed as A. Another device picks B before the reply
        // is lost, so the readback for B no longer shows A's heart.
        const other = await page.evaluate(async ({ path, scenario }) => {
            const { forYouScreens, forYouSetupAPI } = await import(path);
            const setup = await forYouSetupAPI();
            const selection = await setup.select((await setup.profiles())[1].id);
            const { api } = forYouScreens();
            if (scenario === "failed card read") {
                const read = api.refreshPosts;
                api.refreshPosts = async () => {
                    api.refreshPosts = read;
                    throw { status: 503 };
                };
            }
            if (scenario === "offline profile check") {
                const read = api.profileSelection;
                api.profileSelection = async () => {
                    api.profileSelection = read;
                    throw { status: 0 };
                };
            }
            return selection.identity_id;
        }, { path: modulePath("for-you/profile-gate.js"), scenario });
        expect(other).not.toBe(original);
        if (scenario === "queued Undo") await tap(heart);
        await page.evaluate(() => window.releaseLike());
        await expect(heart).toHaveAttribute("aria-pressed", "false");
        if (scenario === "offline profile check") {
            expect(await actor(page)).toBe(original);
            await tap(heart);
        }
        await expect.poll(() => actor(page), { timeout: 2000 }).toBe(other);
        expect(await writes(page)).toEqual(["PUT"]);
        await expect(heart).toHaveAttribute("aria-pressed", "false");
        // Only a new tap with B now selected may write as B.
        await tap(heart);
        await expect.poll(() => writes(page)).toEqual(["PUT", "PUT"]);
        await expect(heart).toHaveAttribute("aria-pressed", "true");
    });
}

for (const scenario of ["same profile", "new session", "failed confirmation"]) {
    test("overlapping lost replies share the newest profile check: " + scenario, async ({ page }) => {
        await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=two");
        const hearts = page.locator(".fy-layer .fy-page [data-fy-action=like]");
        await page.getByRole("button", { name: /^sign in$/i }).first().click();
        await expect(hearts.first()).toHaveAttribute("aria-pressed", "false");
        await page.evaluate(async path => {
            const { api, getAPI } = (await import(path)).forYouScreens();
            const put = api.like, cards = api.refreshPosts, profile = api.profileSelection;
            const reads = window.cardReads = [], checks = window.profileChecks = [];
            window.relogin = () => { getAPI().sessionRevision = 2; };
            api.like = async post => {
                await put(post);
                throw { status: 408 };
            };
            api.refreshPosts = async (...args) => {
                const result = await cards(...args);
                const first = !reads.length;
                await new Promise(resolve => { reads.push(resolve); });
                if (!first) throw { status: 503 };
                return result;
            };
            api.profileSelection = async () => {
                const result = await profile();
                if (!await new Promise(resolve => { checks.push(resolve); })) throw { status: 503 };
                return result;
            };
        }, modulePath("for-you/profile-gate.js"));

        await tap(hearts.first());
        await page.waitForFunction(() => window.cardReads.length === 1);
        await page.locator(".fy-layer [data-fy-pager]").evaluate(root => {
            root.scrollTo({ top: root.clientHeight, behavior: "instant" });
        });
        await tap(hearts.nth(1));
        await page.waitForFunction(() => window.cardReads.length === 2);
        for (const index of [0, 1]) {
            await page.evaluate(i => window.cardReads[i](), index);
            await page.waitForFunction(i => window.profileChecks.length === i + 1, index);
        }
        await page.evaluate(() => window.profileChecks[0](true));
        await expect(hearts.first()).toHaveAttribute("aria-pressed", "true");
        if (scenario === "new session") await page.evaluate(() => window.relogin());
        await page.evaluate(ok => window.profileChecks[1](ok), scenario !== "failed confirmation");
        await expect(hearts.nth(1)).toHaveAttribute("aria-pressed", "false");
        await expect(hearts.first()).toHaveAttribute("aria-pressed", String(scenario === "same profile"), { timeout: 1500 });
        expect(await writes(page)).toEqual(["PUT", "PUT"]);
        expect(await page.evaluate(() => window.profileChecks.length)).toBe(2);
    });
}

for (const recovery of ["online", "foreground", "newer notice", "still offline", "new profile", "replaced session"]) {
    test("a committed heart with an offline profile check recovers read-only on " + recovery, async ({ page }, info) => {
        await page.emulateMedia({ colorScheme: recovery === "online" ? "light" : "dark" });
        await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=two");
        if (recovery === "newer notice") await page.evaluate(async path => {
            const { DemoAPI } = await import(path);
            const config = DemoAPI.prototype.getConfig;
            DemoAPI.prototype.getConfig = async function (...args) {
                return { ...await config.apply(this, args), for_you_saves_enabled: true, for_you_reposts_public: false };
            };
        }, modulePath("demo-api.js"));
        await page.getByRole("button", { name: /^sign in$/i }).first().click();
        const heart = page.locator(".fy-layer [data-fy-action=like]").first();
        await expect(heart).toHaveAttribute("aria-pressed", "false");
        const original = await actor(page);
        await page.evaluate(async path => {
            const { api } = (await import(path)).forYouScreens();
            const put = api.like, profile = api.profileSelection, cards = api.refreshPosts;
            window.checks = window.receipts = 0;
            api.like = async post => {
                await put(post);
                throw { status: 408 };
            };
            api.profileSelection = async () => {
                window.checks++;
                if (!window.connected) throw { status: 0 };
                return profile();
            };
            api.refreshPosts = async (...args) => {
                window.receipts++;
                return cards(...args);
            };
        }, modulePath("for-you/profile-gate.js"));
        await tap(heart);
        await page.waitForFunction(() => window.checks === 1);
        await expect(heart).toHaveAttribute("aria-pressed", "false");
        await expect(page.locator("#toast.visible")).toHaveText("Couldn't update your like. Try again.");
        if (recovery === "newer notice") {
            await page.evaluate(async path => {
                const { api } = (await import(path)).forYouScreens();
                api.setRepost = async () => { throw { status: 429, detail: { code: "posts_rate_limited" } }; };
            }, modulePath("for-you/profile-gate.js"));
            await tap(page.locator(".fy-layer [data-fy-action=repost]").first());
            await expect(page.locator("#toast.visible")).toHaveText("Too many tries. Wait a moment and try again.");
        }
        await page.evaluate(async ({ path, recovery }) => {
            if (recovery === "new profile") {
                const setup = await (await import(path)).forYouSetupAPI();
                await setup.select((await setup.profiles())[1].id);
            }
            if (recovery === "replaced session") {
                const { api, getAPI } = (await import(path)).forYouScreens();
                const read = api.refreshPosts;
                api.refreshPosts = async (...args) => {
                    const data = await read(...args);
                    getAPI().sessionRevision = 2;
                    window.replaced = true;
                    return data;
                };
            }
            window.connected = recovery !== "still offline";
            if (recovery === "foreground") {
                for (const hidden of [true, false]) {
                    Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
                    document.dispatchEvent(new Event("visibilitychange"));
                }
            } else {
                for (let i = 0; i < 3; i++) dispatchEvent(new Event("online"));
            }
        }, { path: modulePath("for-you/profile-gate.js"), recovery });
        const saved = ["online", "foreground", "newer notice"].includes(recovery);
        await expect.poll(() => page.evaluate(() => window.checks), {timeout: 1600}).toBe(2);
        if (recovery === "new profile") await expect.poll(() => actor(page)).not.toBe(original);
        if (recovery === "replaced session") await page.waitForFunction(() => window.replaced);
        await expect(heart).toHaveAttribute("aria-pressed", String(saved), { timeout: 1800 });
        if (saved) {
            await expect(heart).toHaveText("42");
            await expect.poll(() => page.evaluate(() => window.receipts)).toBe(2);
            if (recovery === "newer notice") await expect(page.locator("#toast.visible")).toHaveText("Too many tries. Wait a moment and try again.");
            else {
                await expect(page.locator("#toast")).toBeHidden({ timeout: 850 });
                await page.screenshot({ path: info.outputPath("heart-recovery-" + recovery + ".png"), scale: "css", animations: "disabled" });
            }
        }
        if (recovery === "still offline") expect(await page.evaluate(() => window.receipts)).toBe(1);
        expect(await writes(page)).toEqual(["PUT"]);
    });
}

test("reconnecting after an unreadable heart receipt checks for a silent profile switch", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=two");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const heart = page.locator(".fy-layer [data-fy-action=like]").first();
    await expect(heart).toHaveAttribute("aria-pressed", "false");
    const path = modulePath("for-you/profile-gate.js");
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const put = api.like, cards = api.refreshPosts;
        api.like = async post => {
            api.like = put;
            await put(post);
            throw { status: 408 };
        };
        api.refreshPosts = async () => {
            api.refreshPosts = cards;
            throw { status: 503 };
        };
    }, path);
    await tap(heart);
    await expect(page.locator("#toast.visible")).toHaveText("Couldn't update your like. Try again.");
    const other = await page.evaluate(async path => {
        const setup = await (await import(path)).forYouSetupAPI();
        const profile = await setup.select((await setup.profiles())[1].id);
        dispatchEvent(new Event("online"));
        return profile.identity_id;
    }, path);
    await expect.poll(() => actor(page), {timeout: 1700}).toBe(other);
    await expect(heart).toHaveAttribute("aria-pressed", "false");
    expect(await writes(page)).toEqual(["PUT"]);
    await tap(heart);
    await expect.poll(() => writes(page)).toEqual(["PUT", "PUT"]);
});
