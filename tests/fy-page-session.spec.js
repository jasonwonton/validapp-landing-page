import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const debug = page => page.evaluate(() => window.__validForYou.debug());
const pager = ".fy-layer [data-fy-pager]";

// Delay delivery, not the demo server's snapshot. A completed response
// can still arrive after a request was cancelled or the profile changed.
async function holdNextPage(page) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fysetup=two");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(pager + " [data-fy-page]").first()).toBeVisible();
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const read = api.page;
        api.page = async options => {
            const answer = await read(options);
            if (options.cursor && !window.heldPage) {
                window.heldPage = answer;
                await new Promise(resolve => { window.releasePage = resolve; });
                return answer;
            }
            // The blend drops a post liked since the earlier page was read.
            return { ...answer, posts: answer.posts.filter(post => !post.liked_by_me) };
        };
    }, modulePath("for-you/profile-gate.js"));
    await page.locator(pager).evaluate(root => root.scrollTo({ top: root.scrollHeight, behavior: "instant" }));
    await page.waitForFunction(() => Boolean(window.releasePage));
}

async function release(page) {
    await page.evaluate(async () => {
        window.releasePage();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
}

test("Start fresh from Settings discards a delayed next page while Feed is hidden", async ({ page }) => {
    await holdNextPage(page);
    const first = (await debug(page)).posts[0];
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("[data-profile-settings]").click();
    await page.locator("#forYouActivity").getByRole("button", { name: /Refresh your For You/ }).click();
    await page.getByRole("button", { name: "Start fresh", exact: true }).last().click();
    await expect(page.getByText("Your For You is fresh")).toBeVisible();
    await release(page);
    await page.locator("[data-close-settings]").click();
    await page.locator("#bottomNav [data-panel=feed]").click();
    await expect.poll(async () => (await debug(page)).posts[0], { timeout: 2500 }).toBe(first);
    await expect(page.locator(`[data-fy-page="${first}"]`)).toBeInViewport();
});

test("a delayed page cannot restore a creator post liked by the newly selected profile", async ({ page }) => {
    await holdNextPage(page);
    const before = await debug(page);
    const result = await page.evaluate(async path => {
        const { forYouScreens, forYouSetupAPI, profilesChanged } = await import(path);
        const { api } = forYouScreens();
        const setup = await forYouSetupAPI();
        const [a, b] = await setup.profiles();
        const post = window.heldPage.posts.find(p => p.owner.identity_kind === "alt"
            && !p.owner.follow.is_private && !p.liked_by_me && p.owner.follow.follower_identity_id === a.id);
        const heart = async () => (await api.refreshPosts([post.id])).posts[0].liked_by_me;
        // Another tab switches to B and likes the same post via its creator.
        await setup.select(b.id);
        await api.like(post);
        const likedByB = await heart();
        await setup.select(a.id);
        const likedByA = await heart();
        profilesChanged({ selection: await setup.select(b.id) });
        return { id: post.id, owner: post.owner.user_id, a: a.id, b: b.id, likedByA, likedByB };
    }, modulePath("for-you/profile-gate.js"));
    expect(result.a).toBe(before.selection.identity_id);
    expect([result.a, result.b]).not.toContain(result.owner);
    expect([result.likedByA, result.likedByB]).toEqual([false, true]);
    await expect.poll(async () => (await debug(page)).selection.identity_id).toBe(result.b);
    await release(page);
    expect((await debug(page)).posts).not.toContain(result.id);
});

for (const cover of ["Discover", "background"]) test("a profile change during the first page resumes after " + cover, async ({ page }) => {
    // The posts below exist only here. A browser that can't play their clip asks the
    // server about them, hears 404 and turns For You off.
    await page.addInitScript(() => addEventListener("error", event => {
        if (event.target instanceof HTMLVideoElement) event.stopImmediatePropagation();
    }, true));
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=fail&fysetup=two&foryoudiscover=on");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const retry = page.locator(".fy-layer [data-fy-state] button");
    await expect(retry).toBeVisible();
    const gate = modulePath("for-you/profile-gate.js");
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const read = api.page;
        window.openers = 0;
        api.page = async options => {
            const first = ++window.openers === 1;
            const answer = await read(options);
            if (first) await new Promise(resolve => { window.releasePage = resolve; });
            return { ...answer, next_cursor: null, posts: [{ ...answer.posts[0], id: first ? "old" : "fresh" }] };
        };
    }, gate);
    await retry.click();
    await page.waitForFunction(() => !!window.releasePage);
    const hidden = value => page.evaluate(value => {
        Object.defineProperty(document, "hidden", { configurable: true, value });
        document.dispatchEvent(new Event("visibilitychange"));
    }, value);
    const discover = page.locator(".fy-discover-screen:not(.hidden)");
    if (cover === "Discover") {
        await page.locator(".fy-layer [data-fy-discover]").click();
        await expect(discover).toBeVisible();
        await expect(page.locator("body")).toHaveClass(/detail-screen-open/);
    } else await hidden(true);
    const before = (await debug(page)).selection.identity_id;
    const after = await page.evaluate(async path => {
        const { forYouSetupAPI, profilesChanged } = await import(path);
        const setup = await forYouSetupAPI();
        const [, b] = await setup.profiles();
        profilesChanged({ selection: await setup.select(b.id) });
        return b.id;
    }, gate);
    expect(after).not.toBe(before);
    expect((await debug(page)).selection.identity_id).toBe(after);
    expect(await page.evaluate(() => window.openers)).toBe(1);
    if (cover === "Discover") {
        await discover.locator("[data-fy-close]").click();
        await expect(discover).toHaveCount(0);
    } else await hidden(false);
    await release(page);
    await expect(page.locator(pager + ' [data-fy-page="fresh"]')).toBeInViewport({ timeout: 2200 });
    expect((await debug(page)).posts).toEqual(["fresh"]);
    expect(await page.evaluate(() => window.openers)).toBe(2);
});
