// Follow the same two taps as the Chats account title on iOS.
export async function openForYouInbox(page, id = "d4000000-0000-4000-8000-000000000001") {
    await page.locator(".chat-page-header [data-chat-accounts]").click();
    await page.locator(`dialog[open] [data-switcher-use="${id}"]`).click();
}
