import { expect, test } from "@playwright/test";

// The same pooled video can move from a tall clip to a wider one. Change the
// demo cards at the API boundary so both poster and player see the same sizes.
for (const colorScheme of ["light", "dark"]) test(`For You keeps wide videos whole on portrait phones (${colorScheme})`, async ({ page, browserName }, info) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1");
    await page.evaluate(() => {
        const clone = window.structuredClone;
        window.structuredClone = (...args) => {
            const post = clone(...args);
            if (post?.kind !== "video" || !post.media?.[0]) return post;
            const media = post.media[0];
            switch (post.recommendation?.impression_id) {
                case "imp-1": // A real 2:3 clip, wider than the native fill threshold.
                    Object.assign(media, { url: "/tests/fixtures/view-once.mp4", width: 64, height: 96, variants: [] });
                    break;
                case "imp-2": // No master dimensions. Only the second variant is usable.
                    media.width = media.variants[0].width = 0;
                    break;
                case "imp-4": // Landscape master takes priority over the tall demo variants.
                    Object.assign(media, { width: 1280, height: 720 });
                    break;
                case "imp-5": // Unknown dimensions must never assume portrait.
                    Object.assign(media, { width: null, height: null, variants: [] });
                    break;
                case "imp-6":
                    Object.assign(media, { width: 720, height: 720 });
                    break;
            }
            return post;
        };
    });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const pager = page.locator(".fy-layer [data-fy-pager]");
    async function check(index, fit) {
        await pager.evaluate((node, at) => node.scrollTo({ top: at * node.clientHeight, behavior: "instant" }), index);
        const card = pager.locator(".fy-page").nth(index);
        await expect(card).toBeInViewport({ ratio: 0.9 });
        await expect(card.locator(".fy-poster")).toHaveCSS("object-fit", fit);
        await expect(card.locator(".fy-video")).toHaveCSS("object-fit", fit);
        return card;
    }
    const first = await check(0, "contain");
    if (browserName === "chromium") {
        await expect(first.locator(".fy-video")).toHaveJSProperty("videoWidth", 64);
        await expect(first.locator(".fy-video")).toHaveJSProperty("videoHeight", 96);
        await expect(first.locator(".fy-video")).toHaveCSS("opacity", "1");
        // The original 9:16 poster must not show through the 2:3 video's letterbox.
        await expect(first.locator(".fy-video")).toHaveCSS("background-color", "rgb(0, 0, 0)");
        await page.screenshot({ path: info.outputPath(`for-you-wide-${colorScheme}.png`) });
    }
    await check(1, "cover");
    await check(3, "contain");
    await check(4, "contain");
    await check(5, "contain");
    await check(1, "cover");
    await page.setViewportSize({ width: 844, height: 390 });
    await check(1, "contain");
});
