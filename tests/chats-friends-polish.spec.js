import { expect, test } from "@playwright/test";

async function settle(locator) {
    await locator.evaluate(el => Promise.allSettled(el.getAnimations().map(animation => animation.finished)));
}

for (const [width, colorScheme] of [[320, "dark"], [390, "light"], [390, "dark"], [320, "light"]]) {
    test(`Friends, chat and message actions at ${width} in ${colorScheme}`, async ({ page }) => {
        await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
        await page.emulateMedia({ colorScheme });
        const capture = name => page.screenshot({ path: test.info().outputPath(`${name}-${width}-${colorScheme}.png`), scale: "css" });
        await page.goto("/app/?demo=1&signin=1&recap=off");
        await page.getByRole("button", { name: /^sign in$/i }).first().click();
        await page.getByRole("button", { name: "Chats", exact: true }).click();
        await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await settle(page.locator("#chatsPanel"));
        await expect(page.locator(".quick-add")).toBeVisible();
        const compose = page.getByRole("button", { name: "New chat", exact: true });
        const nav = await page.locator("#bottomNav").boundingBox();
        const boxBefore = await compose.boundingBox();
        await capture("inbox");
        if (width === 320) {
            const search = await page.locator("[data-focus-chat-search]").boundingBox();
            expect(boxBefore.x).toBeCloseTo(search.x + search.width + 6, 0);
            expect(boxBefore.y).toBeCloseTo(search.y, 0);
        } else {
            expect(boxBefore.width).toBeCloseTo(58, 0);
            expect(boxBefore.x + boxBefore.width).toBeCloseTo(width - 18, 0);
            expect(boxBefore.y + boxBefore.height).toBeCloseTo(nav.y - 12, 0);
            await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
            await expect.poll(async () => (await compose.boundingBox()).y).toBeCloseTo(boxBefore.y);
            await expect.poll(() => page.locator(".quick-add").evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(boxBefore.y);
        }
        await compose.click();
        await expect(page.locator(".chat-create-header")).toBeVisible();
        await expect(compose).toBeHidden();
        await page.locator("[data-create-back]").click();
        await page.getByRole("button", { name: "Search chats", exact: true }).click();
        await expect(compose).toBeHidden();
        await page.locator("[data-cancel-chat-search]").click();
        await expect(compose).toBeVisible();
        await page.locator("[data-open-friends]").click();
        const friends = page.locator("#friendsScreen");
        await expect(friends.locator("[data-friends-request]")).toHaveCount(2);
        await settle(friends);
        await expect(friends.locator("[data-friends-action=open-list]")).toBeVisible();
        await expect(friends.locator("h1")).toHaveCSS("font-size", "20px");
        await capture("friends");
        await expect(friends.locator("[data-friends-segment]")).toHaveCount(0);
        const cards = friends.locator(".friends-suggestions .friends-suggestion");
        await expect(cards).toHaveCount(3);
        await friends.locator("[data-friends-action=see-suggestions]").click();
        await expect.poll(() => cards.count()).toBeGreaterThan(3);
        const suggestion = cards.first();
        await suggestion.scrollIntoViewIfNeeded();
        await expect(suggestion).toBeVisible();
        expect.soft(await suggestion.locator(".friends-dismiss").evaluate(el => Math.min(el.clientHeight, el.clientWidth))).toBeGreaterThanOrEqual(44);
        expect.soft(await friends.locator(".friends-suggestion .friends-school").evaluateAll(els => els.every(el => el.scrollWidth <= el.clientWidth))).toBe(true);
        await capture("suggested");
        await page.goto("/app/?demo=1&signin=1&tab=chats&chat=chat-noah");
        await page.getByRole("button", { name: /^sign in$/i }).first().click();
        const bubble = page.locator('[data-message-id="msg-n3"] .chat-bubble');
        await expect(bubble).toBeVisible();
        await settle(page.locator("#chatsPanel"));
        await settle(page.locator(".chat-room-screen"));
        await expect(page.locator('.chat-room-tools [data-ui-icon="ellipsis-circle"]')).toBeVisible();
        await expect(page.locator(".chat-room-title strong")).toHaveCSS("font-size", "18px");
        await capture("room");
        await bubble.scrollIntoViewIfNeeded();
        const box = await bubble.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        const menu = page.getByRole("dialog", { name: "Message actions", exact: true });
        await expect(menu).toBeVisible();
        await page.mouse.up();
        await settle(menu);
        await capture("actions");
        await expect(menu.locator(".chat-action-pair [data-save-message]")).toHaveText("Save");
        await expect(menu.locator(".chat-reaction-picker button").first()).toHaveCSS("font-size", "28px");
        await menu.getByRole("button", { name: "Save in chat" }).click();
        await expect(bubble.locator(".chat-saved-label")).toBeVisible();
        await page.getByRole("textbox", { name: "Message" }).fill("https://example.com");
        await page.getByRole("button", { name: "Send message" }).click();
        const link = page.locator(".chat-message.sent").filter({ hasText: "https://example.com" });
        await link.getByRole("button", { name: "Message actions" }).click();
        await expect(menu.locator(".chat-action-card > [data-save-message]")).toHaveText("Save in chat");
        await settle(menu);
        await capture("link-actions");
    });
}

test("See all from Quick Add expands suggestions for this visit only", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.locator("[data-quick-add-act=see-all]").click();
    const friends = page.locator("#friendsScreen");
    const cards = friends.locator(".friends-suggestions .friends-suggestion");
    await expect.poll(() => cards.count(), { timeout: 1800 }).toBeGreaterThan(3);
    await expect(friends.locator("[data-friends-action=see-suggestions]")).toBeHidden();
    await friends.locator("[data-friends-action=close]").click();
    await page.locator("[data-open-friends]").click();
    await expect(cards).toHaveCount(3);
    await expect(friends.locator("[data-friends-action=see-suggestions]")).toBeVisible();
});
