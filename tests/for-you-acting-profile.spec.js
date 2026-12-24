import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// A like and a public repost name the profile this page shows
// (`acting_identity_id`). Another device can have picked a different one: the
// server then writes nothing and answers 409 (demo.js ?fyacting=1).

const debug = (page) => page.evaluate(() => window.__validForYou.debug());
const writes = async (page) => (await debug(page)).requests.filter((item) => /\/(like|save)(\?|$)/.test(item.path)).map(({ method, path, acting }) => ({ method, path, acting }));

async function open(page, query) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=two${query}`);
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await config.apply(this, args), for_you_saves_enabled: true, for_you_reposts_public: true };
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    return page.locator(`[data-fy-page="${(await debug(page)).current}"]`);
}

/** Another device picks the other profile; this page hasn't heard. */
const switchElsewhere = (page) => page.evaluate(async (path) => {
    const setup = await (await import(path)).forYouSetupAPI();
    return (await setup.select((await setup.profiles())[1].id)).identity_id;
}, modulePath("for-you/profile-gate.js"));

test("a like and a repost name the profile on screen", async ({ page }) => {
    const post = await open(page, "");
    const actor = (await debug(page)).selection.identity_id;
    await post.locator("[data-fy-action=like]").click();
    await expect.poll(async () => (await writes(page)).length).toBe(1);
    await post.locator("[data-fy-action=like]").click();
    await expect.poll(async () => (await writes(page)).length).toBe(2);
    await post.locator("[data-fy-action=repost]").click();
    await expect.poll(async () => (await writes(page)).length).toBe(3);
    expect((await writes(page)).map(({ method, acting }) => [method, acting])).toEqual([["PUT", actor], ["DELETE", actor], ["PUT", actor]]);
});

test("a like never lands on a profile another device picked", async ({ page }) => {
    const post = await open(page, "&fyacting=1");
    const like = post.locator("[data-fy-action=like]");
    const actor = (await debug(page)).selection.identity_id;
    const other = await switchElsewhere(page);
    await like.click();
    // The refusal rolls the heart back and the page takes the new profile; nothing is replayed.
    await expect.poll(async () => (await debug(page)).selection.identity_id).toBe(other);
    await expect(like).toHaveAttribute("aria-pressed", "false");
    await page.waitForTimeout(400);
    expect((await writes(page)).map(({ method, acting }) => [method, acting])).toEqual([["PUT", actor]]);
    // A fresh tap is the new profile's own.
    await like.click();
    await expect(like).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await writes(page)).length).toBe(2);
    expect((await writes(page))[1].acting).toBe(other);
});

test("a public repost asks for a fresh tap as the new profile", async ({ page }) => {
    const post = await open(page, "&fyacting=1");
    const repost = post.locator("[data-fy-action=repost]");
    const other = await switchElsewhere(page);
    await repost.click();
    await expect(page.getByText("Profile changed. Tap Repost again.").first()).toBeVisible();
    await expect(repost).toHaveAccessibleName("Repost");
    await repost.click();
    await expect(repost).toHaveAccessibleName("Remove repost");
    expect((await writes(page)).map(({ acting }) => acting).at(-1)).toBe(other);
    expect(await writes(page)).toHaveLength(2);
});
