import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function signIn(page, width, height) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("#feedList [data-feed-detail]").first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
}

for (const [width, height] of [[320, 568], [390, 844]]) {
    test(`Play's avatar and name share a choice without widening the card at ${width}px`, async ({ page }) => {
        await signIn(page, width, height);
        await page.locator("#bottomNav [data-panel=play]").click();
        const choices = page.locator("#playCard [data-choice]");
        await expect(choices).toHaveCount(4);
        expect(await choices.locator('.choice-avatar[aria-hidden=true]').count()).toBe(4);
        for (const choice of await choices.all()) {
            const name = await choice.textContent();
            await expect(choice).toHaveAccessibleName(name);
            await expect(choice.locator(".choice-avatar")).toHaveCSS("width", "40px");
            expect(await choice.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        }
        const actions = await page.locator("#playCard .play-actions").boundingBox();
        const bar = await page.locator("#bottomNav").boundingBox();
        expect(actions.y + actions.height).toBeLessThanOrEqual(bar.y);
    });

    test(`Inbox and School poll choices use only their own photos and initials at ${width}px`, async ({ page }) => {
        await signIn(page, width, height);
        const detail = page.locator("#feedDetailDialog");
        for (const id of [9001, 9003]) {
            if (id === 9003) await page.locator('[data-feed="school"]').click();
            const row = page.locator(`[data-feed-detail="${id}"]`).first();
            await row.click();
            await expect(detail).toBeVisible();
            const avatars = detail.locator(".feed-detail-option .choice-avatar");
            expect(await avatars.count()).toBe(4);
            await expect(avatars.first()).toHaveCSS("width", "36px");
            if (id === 9001) {
                await expect(avatars.locator("img")).toHaveCount(0);
                await expect(avatars.first()).toHaveAttribute("data-initials", "JR");
            } else {
                await expect(avatars.locator("img")).toHaveCount(1);
                await expect(detail.locator(".feed-detail-option.selected img")).toHaveAttribute("src", /anonymous\.webp$/);
            }
            const selected = detail.locator(".feed-detail-option.selected");
            const name = await selected.locator("strong").boundingBox();
            const hand = await selected.locator(".feed-detail-selection-indicator").boundingBox();
            expect(name.y + name.height).toBeLessThanOrEqual(hand.y);
            expect(await detail.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
            await detail.getByRole("button", { name: "Back", exact: true }).click();
        }
    });
}

test("Inbox and School filters retain their outline when selected", async ({ page }) => {
    await signIn(page, 390, 844);
    for (const rail of [".personal-inbox-filter-rail", "#schoolFeedControls"]) {
        if (rail === "#schoolFeedControls") await page.locator('[data-feed="school"]').click();
        const active = page.locator(rail + " button.active").first();
        const other = page.locator(rail + " button:not(.active)").first();
        await expect(active).toHaveCSS("font-size", "14px");
        expect(await active.evaluate(el => getComputedStyle(el).boxShadow))
            .toBe(await other.evaluate(el => getComputedStyle(el).boxShadow));
    }
});

test("Ask Me Story icons keep their native size and labels on one row", async ({ page }) => {
    await signIn(page, 390, 844);
    await page.locator('[data-inbox-filter="ask_me"]').click();
    const icons = page.locator("#feedPanel .ask-card-platform");
    await expect(icons).toHaveCount(2);
    const [instagram, snapchat] = await icons.evaluateAll(items => items.map(el => el.getBoundingClientRect().toJSON()));
    expect(instagram.width).toBe(22);
    expect(snapchat.y).toBe(instagram.y);
});

test("poll snapshots ignore default and off-site photos, even for duplicate names", async ({ page }) => {
    await page.route("https://invalid.example/**", route => route.abort());
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const getFeed = DemoAPI.prototype.getPersonalFeed;
        DemoAPI.prototype.getPersonalFeed = function (...args) {
            Object.assign(this.personalFeed.find(item => item.question_answer_id === 9001), {
                voted_for_profile_picture_url: "../assets/app/lock.webp",
                presented_options: [
                    { name: "Jules Rivera", profile_picture_url: "https://invalid.example/profile-pictures/unknown.png" },
                    { name: "Jules Rivera", is_selected: true, profile_picture_url: "../assets/app/pencil-clipboard.webp" },
                    { name: "Ava Patel", profile_picture_url: "../assets/profile-pictures/default_thumb.png" },
                    { name: "🙃" },
                ],
            });
            return getFeed.apply(this, args);
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.locator('[data-feed-detail="9001"]').first().click();
    const options = page.locator(".feed-detail-option");
    await expect(options).toHaveCount(4);
    await expect(options.locator("img")).toHaveCount(1);
    await expect(options.nth(1).locator("img")).toHaveAttribute("src", /pencil-clipboard\.webp$/);
    await expect(options.nth(2).locator(".choice-avatar")).toHaveAttribute("data-initials", "AP");
    await expect(options.nth(3).locator(".choice-avatar svg")).toBeVisible();
});
