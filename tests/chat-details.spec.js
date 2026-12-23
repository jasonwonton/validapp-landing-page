import { expect, test } from "@playwright/test";

// Chat details as iOS 1.6072 draws them (ChatDetailsView+Sections/+Settings/
// +Safety): Clear unsaved history and Hide chat under Chat history, the
// notification choices with their descriptions, and the group safety note.
async function openDetails(page, name = /Weekend Crew/) {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.detailCalls = [];
        const request = DemoAPI.prototype.request;
        DemoAPI.prototype.request = async function (path, options = {}) {
            if (String(path).endsWith("/history/clear")) { window.detailCalls.push(["clear", JSON.parse(options.body)]); return { mode: "save", items: [] }; }
            return request.call(this, path, options);
        };
        const level = DemoAPI.prototype.updateChatNotificationLevel;
        DemoAPI.prototype.updateChatNotificationLevel = async function (...args) { window.detailCalls.push(["level", args[2]]); return level.apply(this, args); };
    });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.getByRole("button", { name }).first().click();
    await page.locator('.chat-room-header [data-chat-settings]').last().click();
    const dialog = page.locator("[data-chat-settings-dialog]");
    await expect(dialog).toBeVisible();
    return dialog;
}

test("Chat details is a full screen: photo, count, people with one menu each, and a person's profile comes back to it", async ({ page }) => {
    const dialog = await openDetails(page);
    expect(await dialog.evaluate(node => [node.offsetWidth, node.offsetHeight])).toEqual(await page.evaluate(() => [document.documentElement.clientWidth, innerHeight]));
    await expect(dialog.getByRole("heading", { level: 2 })).toHaveText("Weekend Crew");
    await expect(dialog.locator(".chat-details-profile")).toContainText("4 people");
    await expect(dialog.locator(".chat-details-profile")).toContainText("Change photo");
    await expect(dialog.locator("h3")).toHaveText(["Group name", "People", "Chat history", "Appearance", "Notifications", "This group"]);
    await dialog.getByRole("button", { name: "Actions for Maya Chen" }).click();
    const sheet = page.getByRole("dialog", { name: "Maya Chen", exact: true });
    await expect(sheet.getByRole("button", { name: "Block" })).toBeVisible();
    const words = await sheet.locator(".safety-action-label").allTextContents();
    expect(words.filter(word => word !== "Remove friend")).toEqual(["View profile", "Remove from group", "Report", "Block"]);
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await dialog.locator(".chat-details-person").filter({ hasText: "Maya Chen" }).click();
    await expect(page.locator("#classmateProfileDialog")).toBeVisible();
    await expect(dialog).toBeHidden();
    await page.goBack();
    await expect(page.locator("#classmateProfileDialog")).toBeHidden();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(page.locator(".chat-composer textarea")).toBeVisible();
});

test("Back closes the person menu, then details, and only then the room", async ({ page }) => {
    const dialog = await openDetails(page);
    const composer = page.locator(".chat-composer textarea"), list = page.locator('[data-chat-screen="list"]');
    await dialog.getByRole("button", { name: "Actions for Maya Chen" }).click();
    const sheet = page.getByRole("dialog", { name: "Maya Chen", exact: true });
    await expect(sheet).toBeVisible();
    await page.goBack();
    await expect(sheet).toBeHidden();
    await expect(dialog).toBeVisible();
    // A profile opened from here comes back here, and Back still means details.
    await dialog.locator(".chat-details-person").filter({ hasText: "Maya Chen" }).click();
    await expect(page.locator("#classmateProfileDialog")).toBeVisible();
    await page.locator("#classmateProfileDialog").getByRole("button", { name: /^(Close|Back)/ }).first().click();
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(composer).toBeVisible();
    await page.goBack();
    await expect(list).toBeVisible();
    // Leaving from details lands on the list, and Back doesn't bring the room back.
    await page.getByRole("button", { name: /Weekend Crew/ }).click();
    await page.locator(".chat-room-header [data-chat-settings]").last().click();
    await dialog.locator("[data-leave-current-chat]").click();
    await page.getByRole("button", { name: /^Leave/ }).last().click();
    await expect(list).toBeVisible();
    await expect(dialog).toBeHidden();
    expect(await page.evaluate(() => [history.state?.sheet, history.state?.chatId])).toEqual([undefined, undefined]);
});

test("a refused removal puts the person back and says so", async ({ page }) => {
    const dialog = await openDetails(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        DemoAPI.prototype.removeChatMember = async () => { throw Object.assign(new Error("x"), { status: 503 }); };
    });
    await dialog.getByRole("button", { name: "Actions for Maya Chen" }).click();
    await page.getByRole("button", { name: "Remove from group" }).click();
    await page.getByRole("dialog", { name: "Remove Maya Chen?" }).getByRole("button", { name: "Remove" }).click();
    await expect(page.getByRole("dialog", { name: "Couldn't update chat" })).toContainText("Maya Chen couldn't be removed.");
    await expect(dialog.getByRole("button", { name: "Actions for Maya Chen" })).toHaveCount(1);
});

test("notifications are three choices with iOS's descriptions; picking one saves it", async ({ page }) => {
    const dialog = await openDetails(page);
    const choices = dialog.locator("[data-notification-level]");
    await expect(choices).toHaveCount(3);
    await expect(choices.nth(0)).toContainText("All messages");
    await expect(choices.nth(0)).toContainText("Every new message");
    await expect(choices.nth(1)).toContainText("Mementos only");
    await expect(choices.nth(1)).toContainText("Only daily Memento posts");
    await expect(choices.nth(2)).toContainText("Muted");
    await expect(choices.nth(2)).toContainText("No push notifications");
    await expect(choices.nth(0)).toHaveAttribute("aria-checked", "true");
    await choices.nth(2).click();
    await expect(dialog.locator('[data-notification-level="muted"]')).toHaveAttribute("aria-checked", "true");
    expect(await page.evaluate(() => window.detailCalls)).toEqual([["level", "muted"]]);
    await expect(dialog).toContainText("This setting applies to your account, not the other people in this chat.");
});

test("a group shows the safety note; Chat history has iOS's footer", async ({ page }) => {
    const dialog = await openDetails(page);
    await expect(dialog).toContainText("Blocking or unfriending someone doesn't take either of you out of this group. To report or block one person, tap More on their row.");
    await expect(dialog.locator(".chat-history-setting > small")).toHaveText("Hold a message, then tap Save in chat.");
});

test("Clear unsaved history confirms with iOS's words and clears through the latest message", async ({ page }) => {
    const dialog = await openDetails(page);
    await dialog.getByRole("button", { name: "Clear unsaved history" }).click();
    const confirm = page.getByRole("dialog", { name: "Clear chat history?" });
    await expect(confirm).toContainText("Unsaved messages clear for everyone and can't be restored. Saved messages and Mementos stay.");
    await confirm.getByRole("button", { name: "Clear for everyone" }).click();
    await expect.poll(() => page.evaluate(() => window.detailCalls.map(([kind]) => kind))).toEqual(["clear"]);
    const [, body] = (await page.evaluate(() => window.detailCalls))[0];
    expect(body.through_sequence).toBeGreaterThan(0);
});

test("Hide chat takes it off the list on this device; opening it again brings it back", async ({ page }) => {
    const dialog = await openDetails(page);
    await dialog.getByRole("button", { name: "Hide chat" }).click();
    const confirm = page.getByRole("dialog", { name: "Hide this chat?" });
    await expect(confirm).toContainText("You'll stay in the chat. Search to bring it back.");
    await confirm.getByRole("button", { name: "Hide chat" }).click();
    await expect(page.locator('[data-chat-screen="list"]')).toBeVisible();
    await expect(page.locator('.chat-list [data-list-key="chat-friends"]')).toHaveCount(0);
    await page.reload();
    await page.getByRole("button", { name: /^sign in$/i }).click().catch(() => {});
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
    await expect(page.locator('.chat-list [data-list-key="chat-friends"]')).toHaveCount(0);
});

test("a refused notification change goes back and says Couldn't update chat", async ({ page }) => {
    const dialog = await openDetails(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        DemoAPI.prototype.updateChatNotificationLevel = async function () { const error = new Error("x"); error.status = 503; throw error; };
    });
    await dialog.locator('[data-notification-level="muted"]').click();
    await expect(page.getByRole("dialog", { name: "Couldn't update chat" })).toBeVisible();
    await expect(dialog.locator('[data-notification-level="all"]')).toHaveAttribute("aria-checked", "true");
});

test("hiding a chat clears the room URL even before browser Back completes", async ({page}) => {
    const dialog = await openDetails(page);
    await expect(page).toHaveURL(/chat=chat-friends/);
    // WebKit may reload between list paint and the history traversal.
    await page.evaluate(() => { history.back = history.go = () => {}; });
    await dialog.getByRole("button", { name: "Hide chat" }).click();
    await page.getByRole("dialog", { name: "Hide this chat?" }).getByRole("button", { name: "Hide chat" }).click();
    await expect(page.locator('[data-chat-screen="list"]')).toBeVisible();
    expect(new URL(page.url()).searchParams.has("chat")).toBe(false);
    expect(await page.evaluate(() => history.state.chatId)).toBeUndefined();
});
