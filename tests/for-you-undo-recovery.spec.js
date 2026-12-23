import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const writes = page => page.evaluate(() => window.__validForYou.debug().requests
    .filter(r => /\/save(\?|$)/.test(r.path)).map(r => [r.method, r.path]));

test("Retry removes a public repost after a lost reply and offline Undo", async ({ page }, info) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await config.apply(this, args), for_you_saves_enabled: true, for_you_reposts_public: true };
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const post = page.locator(".fy-layer .fy-page").first();
    const action = post.locator("[data-fy-action=repost]");
    const retry = post.locator("[data-fy-action=retry-repost]");
    await expect(action).toHaveAccessibleName("Repost");
    const id = await post.getAttribute("data-fy-page");
    const viewer = await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const send = api.setRepost;
        const attempts = window.repostAttempts = [];
        api.setRepost = async (...args) => {
            attempts.push(args);
            if (attempts.length === 1) {
                // The demo server stores the public repost. Hold only the reply
                // until the user has tapped Remove on the optimistic state.
                await send(...args);
                await new Promise(resolve => { window.loseReply = resolve; });
                throw { status: 408 };
            }
            if (attempts.length === 2) throw { status: 0 };
            await send(...args);
            window.repostRetryFinished = true;
        };
        return api.userId();
    }, modulePath("for-you/profile-gate.js"));
    const path = "/users/" + viewer + "/posts/" + id + "/save";
    const put = ["PUT", path + "?public=true"];
    await action.click();
    await page.waitForFunction(() => typeof window.loseReply === "function");
    await expect(action).toHaveAccessibleName("Remove repost");
    await expect(action).toHaveText("1");
    await action.click();
    await expect(action).toHaveAttribute("aria-pressed", "false");
    await page.evaluate(() => window.loseReply());
    await expect(retry).toBeVisible();
    await expect(retry).toHaveText("Couldn’t remove repost Retry");
    await expect(action).toHaveText("0");
    expect(await writes(page)).toEqual([put]);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await page.screenshot({ path: info.outputPath("repost-undo-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    }
    await retry.click();
    await page.waitForFunction(() => window.repostRetryFinished);
    await expect(retry).toBeHidden();
    await expect(action).toHaveAccessibleName("Repost");
    await expect(action).toHaveAttribute("aria-pressed", "false");
    await expect(action).toHaveText("0");
    expect(await page.evaluate(() => window.repostAttempts)).toEqual([
        [id, true, true], [id, false, false], [id, false, false],
    ]);
    expect(await writes(page)).toEqual([put, ["DELETE", path]]);
});
