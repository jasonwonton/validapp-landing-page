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
