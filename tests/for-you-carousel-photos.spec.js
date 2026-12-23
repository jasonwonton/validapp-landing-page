import { expect, test } from "@playwright/test";

// A For You carousel loads the photo on screen and the next two, then the rest
// as the person swipes (demo.js ?fyphotos=8).

const debug = (page) => page.evaluate(() => window.__validForYou.debug());
const loaded = (post) => post.locator("[data-fy-photo]").evaluateAll((images) => images.filter((image) => image.getAttribute("src")).map((image) => Number(image.dataset.fyPhoto)));
const frame = (post) => post.locator("[data-fy-carousel]").evaluate((strip) => ({ width: strip.scrollWidth, height: strip.clientHeight, frames: [...strip.children].map((item) => Math.round(item.getBoundingClientRect().height)) }));

async function openCarousel(page) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fyphotos=8");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("[data-fy-page]").first()).toBeVisible();
    const post = page.locator(`[data-fy-page="${(await debug(page)).posts[2]}"]`);
    // Two posts away it brings two photos only.
    await expect.poll(() => loaded(post)).toEqual([0, 1]);
    const before = await frame(post);
    await post.evaluate((node) => node.parentElement.scrollTo({ top: node.offsetTop, behavior: "instant" }));
    await expect.poll(() => loaded(post)).toEqual([0, 1, 2]);
    return { post, before };
}

const swipe = async (post, index) => {
    await post.locator("[data-fy-carousel]").evaluate((strip, at) => strip.scrollTo({ left: at * strip.clientWidth, behavior: "smooth" }), index);
    await expect(post.locator("[data-fy-counter]")).toHaveText(`${index + 1}/8`);
};

test("photos load two ahead of the swipe, and nothing around them moves", async ({ page }) => {
    const { post, before } = await openCarousel(page);
    await expect(post.locator("[data-fy-dots] i")).toHaveCount(8);
    for (let index = 1; index < 8; index++) {
        // Ready before the swipe that lands on it.
        await expect.poll(() => post.locator(`[data-fy-photo="${index}"]`).evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
        await swipe(post, index);
        const now = await loaded(post);
        expect(now.length).toBeGreaterThanOrEqual(Math.min(8, index + 3));
        expect(now.length).toBeLessThanOrEqual(Math.min(8, index + 4));
        await expect(post.locator("[data-fy-dots] i").nth(index)).toHaveClass("is-current");
    }
    expect(await frame(post)).toEqual(before);
});

test("a photo that fails is read again before the person reaches it", async ({ page }) => {
    let failures = 0;
    await page.route(/photo=3-3$/, (route) => (failures++ ? route.continue() : route.abort()));
    const { post } = await openCarousel(page);
    await swipe(post, 1);
    await expect.poll(() => post.locator('[data-fy-photo="3"]').evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
    expect(failures).toBe(2);
    await swipe(post, 2);
});
