import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

async function open(page, query, change = "") {
    await page.goto(`/app/?demo=1&signin=1&tab=chats${query}`);
    await page.evaluate(async ({ path, change }) => {
        const { DemoAPI } = await import(path);
        const messages = DemoAPI.prototype.getChatMessages;
        DemoAPI.prototype.getChatMessages = function (...args) {
            const rows = this.chatMessages["chat-noah"];
            if (change) {
                Object.assign(rows[0], { body: "Look: https://example.com/notes" });
                Object.assign(rows[2], { body: "The flyer is at https://example.com/flyer" });
            }
            if (change === "group") {
                const people = ["Noah Williams", "Maya Chen", "Ava Patel", "Leo Park", "Zoe Reed"].map((name, index) => ({
                    user_id: `opener-${index}`, first_name: name.split(" ")[0], last_name: name.split(" ")[1],
                    profile_picture_url: index % 2 ? "/assets/app/anonymous.webp" : null,
                }));
                Object.assign(rows.at(-1), { view_once_opened_count: 5, view_once_opened_by: people.slice(0, 3) });
            }
            return messages.apply(this, args);
        };
    }, { path: modulePath("demo-api.js"), change });
    await page.getByRole("button", { name: /^sign in$/i }).click();
}

for (const colorScheme of ["light", "dark"]) test(`web links are readable and openers show under a view-once photo in ${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 });
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await open(page, "&chat=chat-noah", "group");
    const sent = page.getByRole("link", { name: "https://example.com/flyer" });
    const colors = await sent.evaluate(link => [getComputedStyle(link).color, getComputedStyle(link.closest(".chat-bubble")).color]);
    expect(colors[0]).toBe(colors[1]);
    await expect(page.getByRole("link", { name: "https://example.com/notes" })).toHaveCSS("color", colorScheme === "dark" ? "rgb(143, 227, 230)" : "rgb(0, 63, 66)");
    const opened = page.locator('[data-message-id="msg-n5"] .chat-opened-status');
    await expect(opened).toContainText("+2");
    await expect(opened).toHaveCSS("height", "35px");
    await page.screenshot({ path: `artifacts/room/links-opened-${colorScheme}.png`, scale: "css" });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.screenshot({ path: `artifacts/room/links-opened-${colorScheme}-320.png`, scale: "css" });
});

for (const colorScheme of ["light", "dark"]) test(`New Group keeps a one-line search field while people are picked in ${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 });
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await open(page, "");
    await page.getByRole("button", { name: /new chat/i }).first().click();
    const search = page.locator(".chat-person-search");
    await expect(search).toHaveCSS("height", "50px");
    await page.getByRole("button", { name: /New group/i }).click();
    await expect(search).toHaveCSS("height", "50px");
    await page.screenshot({ path: `artifacts/room/new-group-${colorScheme}.png`, scale: "css" });
    const people = page.locator(".chat-people-list .chat-person-row");
    for (const index of [0, 1]) await people.nth(index).click();
    await expect(search).toHaveCSS("height", "50px");
    await page.screenshot({ path: `artifacts/room/new-group-picked-${colorScheme}.png`, scale: "css" });
});
