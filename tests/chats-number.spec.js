import { expect, test } from "@playwright/test";

// The Chats tab's number, as iOS has it at launch (the start-up answer's chat badge).
const badge = (page) => page.locator("#chatsTabBadge");
async function signIn(page) {
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("body")).toHaveClass(/authenticated/);
}

test("the Chats tab has its number at launch, and the same one after Chats opens", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await signIn(page);
    await expect(badge(page)).toHaveText("2");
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
    await expect(badge(page)).toHaveText("2");
    expect((await page.evaluate(() => window.numbers)).filter((value) => value !== "2")).toEqual([]);
});

test("reading the chat clears the number, and signing out leaves none behind", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await signIn(page);
    await expect(badge(page)).toHaveText("2");
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(badge(page)).toBeHidden();
    await expect(badge(page)).toHaveText("");
    await signIn(page);
    await expect(badge(page)).toHaveText("2");
    await page.locator('[data-panel="chats"]').click();
    await page.locator(".chat-list").getByText("Weekend Crew").first().click();
    await expect(badge(page)).toBeHidden();
});
