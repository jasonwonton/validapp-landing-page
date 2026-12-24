import { expect, test } from "@playwright/test";

// The Chats tab's number, as iOS counts it: unread messages plus one for each
// invitation that waits. The demo has two unread messages and two invitations.
const badge = (page) => page.locator("#chatsTabBadge");
async function signIn(page) {
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("body")).toHaveClass(/authenticated/);
}

test("the Chats tab has its number at launch, and the same one after Chats opens", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await signIn(page);
    await expect(badge(page)).toHaveText("4");
    await expect(badge(page)).toBeVisible();
    // Never blank on the way in: opening Chats used to set it to nothing first.
    await page.evaluate(() => {
        window.numbers = [];
        const element = document.querySelector("#chatsTabBadge");
        new MutationObserver(() => window.numbers.push(element.classList.contains("hidden") ? "hidden" : element.textContent))
            .observe(element, { attributes: true, childList: true, characterData: true, subtree: true });
    });
    await page.locator('[data-panel="chats"]').click();
    await expect(page.locator(".chat-list").getByText("Weekend Crew").first()).toBeVisible();
    await expect(badge(page)).toHaveText("4");
    expect((await page.evaluate(() => window.numbers)).filter((value) => value !== "4")).toEqual([]);
});

test("reading the chat leaves the invitations, and signing out leaves no number behind", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await signIn(page);
    await expect(badge(page)).toHaveText("4");
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(badge(page)).toBeHidden();
    await expect(badge(page)).toHaveText("");
    await signIn(page);
    await expect(badge(page)).toHaveText("4");
    await page.locator('[data-panel="chats"]').click();
    await page.locator(".chat-list").getByText("Weekend Crew").first().click();
    await expect(badge(page)).toHaveText("2");
});

for (const [answer, name] of [["Decline", "Decline Art Club"], ["Join", "Join Art Club"]]) test(`${answer} takes the invitation off the number`, async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await signIn(page);
    await page.locator('[data-panel="chats"]').click();
    await expect(badge(page)).toHaveText("4");
    await page.locator("[data-open-requests]").click();
    await page.locator("#friendsScreen article.friends-request").getByRole("button", { name }).click();
    await expect(badge(page)).toHaveText("3");
});
