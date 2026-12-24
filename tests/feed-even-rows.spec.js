import { test, expect } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Every card in the feed (games, Ask, invite, say hi, Give a TBH, polls)
// shares one left and right edge, 7 from the screen as the iPhone's poll card
// (FeedCardListRow), whose photo lines up at 16 with the search box and the
// filters. Ask, invite and Give a TBH keep the iPhone's own wider padding
// inside. The games and classmates are spread evenly inside theirs.
for (const width of [320, 360, 390, 412, 440]) test(`feed rows line up at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 915 });
    await page.goto("/app/?demo=1&signin=1&recap=off&nominations=1&asks=mixed&games=3");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype, config = api.getConfig;
        api.getConfig = async function (...args) { return { ...await config.apply(this, args), enable_invite_friends_banner: true }; };
        api.getSayHiSuggestions = async () => ({ items: [] });
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const sides = selector => page.locator(selector).evaluateAll(nodes => nodes.filter(node => node.offsetWidth).map(node => {
        const box = node.getBoundingClientRect();
        return [Math.round(box.left), Math.round(innerWidth - box.right)];
    }));
    const even = items => { for (let i = 0; i < items.length; i++) expect(Math.abs(items[i][0] - items[items.length - 1 - i][1])).toBeLessThanOrEqual(1); };
    await expect(page.locator(".weekly-game-tile")).toHaveCount(3);
    // The feed slides in: measure it once it stands still.
    const settled = () => page.evaluate(() => Promise.all(document.getAnimations().filter((one) => one.effect?.getComputedTiming().iterations !== Infinity).map((one) => one.finished.catch(() => {}))));
    await settled();
    even(await sides(".weekly-game-tile"));
    const [edge] = await sides(".feed-search");
    expect(edge).toEqual([16, 16]);
    expect(await sides(".weekly-game-row")).toEqual([[7, 7]]);
    for (const side of await sides(".give-tbh-card, #feedList > :is(.feed-card, .tbh-row, .anonymous-question-row, .anonymous-reply-row)")) expect(side).toEqual([7, 7]);
    await page.locator('.segment[data-feed="school"]').click();
    await expect(page.locator(".ask-preview-person").first()).toBeVisible();
    await expect(page.locator("#feedList [data-school-invite]")).toBeVisible();
    await settled();
    even(await sides(".ask-preview-person"));
    expect(await sides(".ask-preview-card")).toEqual([[7, 7]]);
    expect(await sides("#feedList [data-school-invite]")).toEqual([[7, 7]]);
    const cards = await sides("#feedList > .feed-card");
    expect(cards.length).toBeGreaterThan(0);
    for (const side of cards) expect(side).toEqual([7, 7]);
    expect(await sides(".school-feed-controls")).toEqual([edge]);
    expect((await sides("#feedList > .feed-card .row-avatar"))[0][0]).toBe(16);
    for (const inside of [".ask-preview-card header strong", "#feedList [data-school-invite] img"]) expect((await sides(inside))[0][0]).toBeGreaterThanOrEqual(23);
    // The heading, the faces and the names sit evenly between the card's edges.
    const gaps = await page.locator(".ask-preview-card").evaluate((card) => {
        const box = (selector) => (selector ? card.querySelector(selector) : card).getBoundingClientRect();
        const [outer, title, people] = [box(), box("header strong"), box(".ask-preview-people")];
        return [title.top - outer.top, people.top - title.bottom, outer.bottom - people.bottom].map(Math.round);
    });
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(4);
    // The say-hi card takes the invite's place while there is someone to greet.
    await page.evaluate(() => document.querySelector("#feedList").insertAdjacentHTML("afterbegin", '<article class="feed-say-hi">Hi</article>'));
    expect(await sides(".feed-say-hi")).toEqual([[7, 7]]);
});
