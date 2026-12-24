import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const state = page => page.evaluate(() => window.__validForYou.debug());
const firstHeart = page => page.locator(".fy-layer .fy-page").first().locator("[data-fy-action=like]");

async function open(page, query = "") {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=short&fysetup=two" + query);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(firstHeart(page)).toBeVisible();
    return state(page);
}

async function switchProfile(page, index, omit = null) {
    await page.evaluate(async ({ path, index, omit }) => {
        const { forYouScreens, forYouSetupAPI, profilesChanged } = await import(path);
        const setup = await forYouSetupAPI();
        const { api } = forYouScreens();
        if (omit) {
            const refresh = api.refreshPosts;
            const hold = omit.length ? new Promise(resolve => { window.releaseCards = resolve; }) : null;
            api.refreshPosts = (ids, options) => {
                api.refreshPosts = refresh;
                return window.cards = refresh(ids, options).then(async result => {
                    await hold;
                    return { posts: result.posts.filter(post => !omit.includes(post.id)) };
                });
            };
        }
        profilesChanged({ selection: await setup.select((await setup.profiles())[index].id) });
        if (omit && !window.cards) throw new Error("Expected a selection refresh");
    }, { path: modulePath("for-you/profile-gate.js"), index, omit });
}

async function release(page) {
    await page.evaluate(async () => {
        window.releaseCards();
        await window.cards;
    });
}

test("a profile switch removes missing cards, preserves authorized posts and never likes a vanished post", async ({ page }, info) => {
    // Popular posts only: "You're all caught up" would otherwise come before the third.
    const { posts, owners } = await open(page, "&fycards=popular");
    const missing = posts.slice(0, 2);
    expect(owners[1]).toBe(owners[5]); // Two posts by this profile, only one denied.
    await switchProfile(page, 1, missing);
    await firstHeart(page).click();
    await release(page);
    await expect.poll(async () => (await state(page)).current, { timeout: 2000 }).toBe(posts[2]);
    const after = await state(page);
    expect(after.posts).toEqual(posts.slice(2)); // Includes a main-account post.
    for (const id of missing) await expect(page.locator(`[data-fy-page="${id}"]`)).toHaveCount(0);
    // A momentary activation of the second denied card would prefetch its creator.
    expect(after.requests.some(request => request.path.includes("/from-post/" + posts[1]))).toBe(false);
    expect(after.requests.filter(request => request.path.endsWith("/like"))).toEqual([]);
    await firstHeart(page).click();
    await expect(firstHeart(page)).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await state(page)).requests.filter(request => request.path.endsWith("/like")).map(request => request.path))
        .toEqual([expect.stringContaining(posts[2])]);
    for (const theme of ["light", "dark"]) {
        await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
        await page.screenshot({ path: info.outputPath("selection-" + theme + ".png"), animations: "disabled", scale: "css" });
    }
});

test("a failed batch keeps the post and a later tap can recheck and like it", async ({ page }) => {
    const { current } = await open(page, "&fyrefresh=failonce");
    await switchProfile(page, 1, []);
    expect(await page.evaluate(() => window.cards.catch(error => error.status))).toBe(503);
    await firstHeart(page).click();
    await expect(firstHeart(page)).toHaveAttribute("aria-pressed", "true");
    expect((await state(page)).current).toBe(current);
});

test("a batch arriving during an account change cannot mutate the feed", async ({ page }) => {
    const before = await open(page);
    await switchProfile(page, 1, [before.current]);
    // What signing in again changes, seen through the app's own session check.
    expect(await page.evaluate(async ([gate, demo]) => {
        const { api } = (await import(gate)).forYouScreens();
        const { DemoAPI } = await import(demo);
        const same = api.shareSession(api.account());
        const before = same();
        Object.defineProperty(DemoAPI.prototype, "sessionRevision", { configurable: true, value: 87654 });
        return [before, same()];
    }, [modulePath("for-you/profile-gate.js"), modulePath("demo-api.js")])).toEqual([true, false]);
    await release(page);
    expect((await state(page)).posts).toEqual(before.posts);
});

for (const transition of ["another profile switch", "a feed refresh", "a session reset"]) {
    test("an old missing-card response cannot remove newly authorized posts after " + transition, async ({ page }) => {
        const before = await open(page);
        await switchProfile(page, 1, [before.current]);
        if (transition === "another profile switch") await switchProfile(page, 0);
        else if (transition === "a feed refresh") await page.locator(".fy-layer [data-fy-action=reload]").dispatchEvent("click");
        else await page.evaluate(() => { window.__validForYou.reset(); window.__validForYou.sync(); });
        await expect.poll(async () => (await state(page)).current).toBe(before.current);
        await release(page);
        expect((await state(page)).posts).toEqual(before.posts);
        await expect(firstHeart(page)).toBeVisible();
    });
}
