import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const gate = modulePath("for-you/profile-gate.js");
const writes = page => page.evaluate(() => window.__validForYou.debug().requests
    .filter(row => /\/(like|save)(\?|$)/.test(row.path)).map(row => row.method));

async function open(page, action, colorScheme = "light") {
    test.skip(test.info().project.name !== "android", "Use Chromium touch injection");
    await page.setViewportSize({ width: 360, height: 760 });
    await page.emulateMedia({ colorScheme });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=two");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await config.apply(this, args), for_you_saves_enabled: true, for_you_reposts_public: true };
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const first = page.locator(".fy-layer .fy-page").first();
    const button = first.locator(`[data-fy-action=${action}]`);
    await expect(button).toHaveAttribute("aria-pressed", "false");
    // A stationary finger must not turn into a double-speed hold in this test.
    await first.locator("video").evaluate(video => video.pause());
    const cdp = await page.context().newCDPSession(page);
    const down = async () => {
        const { x, y, width, height } = await button.boundingBox();
        await cdp.send("Input.dispatchTouchEvent", {
            type: "touchStart", touchPoints: [{ x: x + width / 2, y: y + height / 2 }],
        });
    };
    const up = async () => {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
    return { down, up, button };
}

for (const action of ["like", "repost"]) {
    test("a refused " + action + " under an Undo press never turns into another PUT", async ({ page }, info) => {
        const { down, up, button } = await open(page, action, action === "like" ? "light" : "dark");
        await page.evaluate(async ({ gate, action }) => {
            const { api } = (await import(gate)).forYouScreens();
            const key = action === "like" ? "like" : "setRepost";
            const write = api[key];
            api[key] = async (...args) => {
                api[key] = write;
                await new Promise(resolve => { window.releaseWrite = resolve; });
                throw { status: 400 };
            };
        }, { gate, action });
        await button.tap();
        await page.waitForFunction(() => !!window.releaseWrite);
        await expect(button).toHaveAttribute("aria-pressed", "true");
        await down();
        await page.evaluate(() => window.releaseWrite());
        await expect(button).toHaveAttribute("aria-pressed", "false");
        await up();
        // The first PUT was intercepted. No new write is authorized by Undo.
        expect(await writes(page)).toEqual([]);
        await button.tap();
        await expect.poll(() => writes(page)).toEqual(["PUT"]);
        await expect(button).toHaveAttribute("aria-pressed", "true");
        if (action === "like") await expect(page.locator("#toast.visible")).toHaveCount(0, { timeout: 700 });
        await page.screenshot({ path: info.outputPath("heart-intent-" + action + ".png"), animations: "disabled", scale: "css" });
        await button.press("Space");
        await expect.poll(() => writes(page)).toEqual(["PUT", "DELETE"]);
    });

    test("an unchanged " + action + " still accepts Undo across acknowledgement", async ({ page }) => {
        const { down, up, button } = await open(page, action);
        await page.evaluate(async ({ gate, action }) => {
            const { api } = (await import(gate)).forYouScreens();
            const key = action === "like" ? "like" : "setRepost";
            const write = api[key];
            api[key] = async (...args) => {
                api[key] = write;
                await write(...args);
                await new Promise(resolve => { window.releaseWrite = resolve; });
            };
        }, { gate, action });
        await button.tap();
        await page.waitForFunction(() => !!window.releaseWrite);
        await down();
        await page.evaluate(() => window.releaseWrite());
        await up();
        await expect.poll(() => writes(page)).toEqual(["PUT", "DELETE"]);
        await expect(button).toHaveAttribute("aria-pressed", "false");
    });

    test("a " + action + " cannot cross a new sign-in by the same account", async ({ page }) => {
        const { down, up, button } = await open(page, action);
        await down();
        await page.evaluate(async path => { (await import(path)).forYouScreens().getAPI().sessionRevision = 2; }, gate);
        await up();
        expect(await writes(page)).toEqual([]);
        await button.press("Enter");
        await expect.poll(() => writes(page)).toEqual(["PUT"]);
    });
}

test("a gray heart that turns pink under a finger cannot receive an accidental Unlike", async ({ page }) => {
    const { down, up, button } = await open(page, "like");
    await page.evaluate(async path => {
        const { forYouScreens, forYouSetupAPI, profilesChanged } = await import(path);
        const { api } = forYouScreens();
        const setup = await forYouSetupAPI();
        const selection = await setup.select((await setup.profiles())[1].id);
        const { current, owners } = window.__validForYou.debug();
        await api.like({ id: current, owner: { user_id: owners[0], identity_kind: "alt" } });
        const read = api.refreshPosts;
        api.refreshPosts = async (...args) => {
            const result = await read(...args);
            await new Promise(resolve => { window.releaseRead = resolve; });
            return result;
        };
        profilesChanged({ selection });
    }, gate);
    await page.waitForFunction(() => !!window.releaseRead);
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await down();
    await page.evaluate(() => window.releaseRead());
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await up();
    expect(await writes(page)).toEqual(["PUT"]);
    await button.tap();
    await expect.poll(() => writes(page)).toEqual(["PUT", "DELETE"]);
});
