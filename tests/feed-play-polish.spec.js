import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

for (const [width, height] of [[320, 568], [390, 844]]) {
    test(`Inbox and School expose all filters before a swipe at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto("/app/?demo=1&signin=1&recap=off");
        await page.getByRole("button", { name: /^sign in$/i }).click();
        await expect(page.locator("#feedList [data-feed-detail]").first()).toBeVisible();
        for (const filter of [".personal-inbox-filter-rail", "#schoolFeedControls"]) {
            if (filter === "#schoolFeedControls") await page.locator('[data-feed="school"]').click();
            const controls = page.locator(filter);
            await expect(controls).toBeVisible();
            const size = await controls.evaluate(node => ({
                clipped: node.scrollWidth > node.clientWidth + 1,
                small: Array.from(node.querySelectorAll("button")).some(button => button.offsetWidth > 0 && Math.min(button.offsetWidth, button.offsetHeight) < 44),
            }));
            expect.soft(size, filter).toEqual({ clipped: false, small: false });
        }
    });
}

test("a long Play question leaves every action above the tab bar on a short phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.locator("#bottomNav [data-panel=play]").click();
    const card = page.locator("#playCard");
    await expect(card.locator("[data-choice]").first()).toBeVisible();
    await card.locator(".play-card h3").evaluate(el => { el.textContent = "Who would be the most likely to make everyone in your class laugh on a Monday morning?"; });
    const last = await card.locator(".play-actions").boundingBox();
    const bar = await page.locator("#bottomNav").boundingBox();
    expect(last.y + last.height).toBeLessThanOrEqual(bar.y);
});

test("disabled TBH and Ask Me filters leave a single usable row on a narrow phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) {
            return { ...await config.apply(this, args), enable_tbh_requests: false, enable_ngl_link: false };
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("[data-inbox-filter]:visible")).toHaveCount(2);
    const rail = page.locator(".personal-inbox-filter-rail");
    await expect(rail).toHaveCSS("height", "44px");
    await rail.locator('[data-inbox-filter="polls"]').click();
    await expect(rail.locator('[data-inbox-filter="polls"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#feedList [data-feed-detail]").first()).toBeVisible();
});

test("both poll reaction controls retain their touch area after scrolling past Ask Me", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    const reaction = page.locator("#feedList .vote-feed-row .reaction-control").first();
    await expect(reaction).toBeVisible();
    await reaction.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await expect.poll(() => reaction.evaluate(el => [...el.querySelectorAll("button")].every(button => {
        const rect = button.getBoundingClientRect();
        return [-21, 21].every(offset => button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2 + offset)));
    }))).toBe(true);
});
