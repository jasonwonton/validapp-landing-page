import { expect, test } from "@playwright/test";
import { scrollToFeedPost } from "./fixtures/for-you-pager.js";
import { modulePath, moduleRoute, moduleText } from "./fixtures/app-modules.js";

const debug = page => page.evaluate(() => window.__validForYou.debug());
const likes = async page => (await debug(page)).requests.filter(item => item.path.endsWith("/like"));

async function open(page, query = "foryou=1") {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&" + query);
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-layer .fy-page").first()).toBeVisible();
}

async function photo(page, index) {
    const pager = page.locator(".fy-layer [data-fy-pager]");
    await expect.poll(async () => (await debug(page)).posts.length).toBeGreaterThan(index);
    await scrollToFeedPost(page, index);
    await expect.poll(async () => {
        const data = await debug(page);
        return data.posts.indexOf(data.current);
    }).toBe(index);
    const post = pager.locator("[data-fy-page]").nth(index);
    await expect(post.locator("[data-fy-carousel]")).toBeInViewport();
    return post;
}

test("two taps on a photo like the author's post once", async ({ page }, info) => {
    await open(page);
    const post = await photo(page, 2);
    const { current, owners } = await debug(page);
    const tap = () => info.project.name === "android" ? page.touchscreen.tap(172, 348) : page.mouse.click(172, 348);
    await tap();
    expect(await likes(page)).toEqual([]);
    await tap();
    await expect(post.locator(".fy-like")).toHaveAttribute("aria-pressed", "true", { timeout: 2000 });
    await expect.poll(async () => (await likes(page)).length).toBe(1);
    expect((await likes(page))[0]).toMatchObject({ method: "PUT", path: expect.stringContaining(`/posting-identities/${owners[2]}/posts/${current}/like`) });
    await tap();
    await tap();
    expect(await likes(page)).toHaveLength(1);
});

test("photo carousel motion breaks a pair of taps and watch-only stays read-only", async ({ page }) => {
    await open(page);
    await photo(page, 2);
    const post = await photo(page, 6);
    await post.locator("[data-fy-carousel]").evaluate(el => {
        el.firstElementChild.click();
        el.scrollTo({ left: el.clientWidth, behavior: "instant" });
        el.dispatchEvent(new Event("scroll"));
        el.children[1].click();
    });
    await expect(post.locator("[data-fy-counter]")).toHaveText("2/3");
    expect(await likes(page)).toEqual([]);
    await open(page, "foryou=watch");
    const watch = await photo(page, 2);
    await watch.locator(".fy-photo").dblclick();
    await expect(watch.locator(".fy-like")).toBeDisabled();
    await expect(watch.locator("[data-fy-burst]")).not.toHaveClass(/is-bursting/);
    expect(await likes(page)).toEqual([]);
});

test("an Android swipe advances the carousel without liking", async ({ page, context }, info) => {
    test.skip(info.project.name !== "android", "Touch injection requires mobile Chromium");
    await open(page);
    await photo(page, 2);
    const post = await photo(page, 6);
    const cdp = await context.newCDPSession(page);
    const touch = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x ? [{ x, y: 350 }] : [] });
    await page.touchscreen.tap(290, 350);
    await touch("touchStart", 290);
    for (let x = 260; x >= 50; x -= 30) await touch("touchMove", x);
    await touch("touchEnd");
    await expect(post.locator("[data-fy-counter]")).not.toHaveText("1/3");
    await expect(post.locator(".fy-like")).toHaveAttribute("aria-pressed", "false");
    expect(await likes(page)).toEqual([]);
});

test("a stale profile rejection refreshes selection without replaying the like as another profile", async ({ page }) => {
    // Use the demo's rejected-like fixture with the missing-profile code.
    const module = "for-you/demo.js";
    await page.route(moduleRoute(module), route => route.fulfill({
        contentType: "text/javascript", body: moduleText(module).replaceAll("for_you_profile_not_follower", "for_you_profile_required"),
    }));
    await open(page, "foryou=1&fysetup=two&fylike=followers");
    const other = await page.evaluate(async gate => {
        const setup = await (await import(gate)).forYouSetupAPI();
        return (await setup.select((await setup.profiles())[1].id)).identity_id;
    }, modulePath("for-you/profile-gate.js"));
    expect((await debug(page)).selection.identity_id).not.toBe(other);
    const button = page.locator(".fy-layer .fy-like").first();
    const count = await button.textContent();
    await button.click();
    await expect.poll(async () => (await debug(page)).selection?.identity_id, { timeout: 2500 }).toBe(other);
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(button).toHaveText(count);
    expect(await likes(page)).toHaveLength(1);
});

test("two taps split across profiles cannot form one like", async ({ page }) => {
    await open(page, "foryou=1&fysetup=two");
    const post = await photo(page, 2);
    await post.locator(".fy-photo").evaluate(async (image, gate) => {
        const { forYouSetupAPI, profilesChanged } = await import(gate);
        const setup = await forYouSetupAPI();
        const selection = await setup.select((await setup.profiles())[1].id);
        image.click();
        profilesChanged({ selection });
        image.click();
    }, modulePath("for-you/profile-gate.js"));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(post.locator("[data-fy-burst]")).not.toHaveClass(/is-bursting/);
    expect(await likes(page)).toEqual([]);
});
