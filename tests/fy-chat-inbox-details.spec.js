import { openForYouInbox } from "./fixtures/chat-accounts.js";
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const dm = page => page.locator(".fy-dm");
const shortcut = page => dm(page).getByRole("button", { name: "Blocked profiles" });
const blockCalls = page => page.evaluate(() => window.__validForYou.debug().requests.filter(r => r.path.includes("/posting-identity-blocks")));

async function openInbox(page, details = false) {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&fychat=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    const inbox = page.locator("[data-chat-accounts]");
    await expect(inbox).toBeVisible();
    if (details) await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        api.request = async (url, options) => {
            const data = await request(url, options);
            if (!url.includes("/for-you-chats?") || !url.includes("folder=inbox") || !data.chats?.length) return data;
            return { ...data, chats: data.chats.map((room, index) => index === 0 ? {
                ...room, peer_school_email_verified: true, unread_count: 135, muted: true,
                last_message_at: new Date(Date.now() - 5 * 60_000).toISOString(),
                last_message_from_me: true, last_message: "  love\nthis <img> so much  ",
            } : {
                ...room, peer_school_email_verified: "false", school_email_verified: true,
                state: "request_sent", can_send: false, last_message_at: "bad date",
            }) };
        };
    }, modulePath("for-you/profile-gate.js"));
    await openForYouInbox(page);
    await expect(dm(page).locator(".dm-entry")).toHaveCount(2);
}

test("For You inbox keeps verification, unread details and time visible on narrow screens", async ({ page }, info) => {
    await openInbox(page, true);
    const rows = dm(page).locator(".dm-entry");
    const first = rows.first();
    await expect(first.locator("time")).toHaveText("· 5m");
    await expect(first.locator("small")).toHaveText("You: love this <img> so much");
    await expect(first.locator("small img")).toHaveCount(0);
    await expect(first.locator('[aria-label="School email verified"]')).toBeVisible();
    await expect(first.locator("em")).toHaveText("99+");
    await expect(first.locator(".dm-row")).toHaveAccessibleName(/135 unread/);
    await expect(first.locator("[data-row-menu]")).toHaveAccessibleDescription("@leo_on_keys");
    await expect(first.locator(".dm-row > svg")).toBeVisible();
    await expect(rows.last().locator(".dm-request-tag")).toHaveText("Request");
    await expect(rows.last().locator('[aria-label="You can’t message right now"]')).toBeVisible();
    await expect(rows.last().locator('time, [aria-label="School email verified"]')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        expect(await rows.evaluateAll(entries => entries.every(el => {
            const text = el.querySelector("small").getBoundingClientRect();
            const time = el.querySelector("time")?.getBoundingClientRect();
            const menu = el.querySelector("[data-row-menu]").getBoundingClientRect();
            return el.scrollWidth <= el.clientWidth && text.width > 0 && menu.width >= 44 && menu.height >= 44 &&
                (!time || (time.width > 0 && text.right <= time.left && time.right <= menu.left));
        }))).toBe(true);
        await page.screenshot({ path: info.outputPath(`fy-chat-inbox-320-${colorScheme}.png`), animations: "disabled", scale: "css" });
    }
});

test("Older inbox responses omit unknown details and Blocked profiles opens only on tap", async ({ page }) => {
    await openInbox(page);
    await expect(dm(page).locator('time, [aria-label="School email verified"]')).toHaveCount(0);
    expect(await blockCalls(page)).toHaveLength(0);
    await expect(shortcut(page)).toHaveAccessibleDescription("See and unblock For You profiles");
    expect((await shortcut(page).boundingBox()).height).toBeGreaterThanOrEqual(44);
    await shortcut(page).evaluate(button => { button.click(); button.click(); });
    const blocks = page.getByRole("dialog", { name: "Blocked For You profiles" });
    await expect(blocks.locator(".fy-blocks-row")).toHaveCount(2);
    await blocks.locator(".fy-blocks-row").filter({ hasText: "@not.nice" }).getByRole("button", { name: "Unblock" }).click();
    await expect(page.getByText("Unblock @not.nice?")).toBeVisible();
    await page.locator("dialog[open] .ui-sheet-cancel").click();
    await blocks.locator("[data-blocks=back]").click();
    await expect(shortcut(page)).toBeEnabled();
    expect((await blockCalls(page)).map(r => r.method)).toEqual(["GET"]);
    await dm(page).locator("[data-folder=requests]").click();
    await expect(dm(page).locator(".dm-entry")).toHaveCount(1);
    await expect(shortcut(page)).toHaveCount(0);
});

test("Blocked profiles waits for the row Block PUT across inbox folder changes", async ({ page }) => {
    await openInbox(page);
    await page.evaluate(async path => {
        const { forYouScreens, forYouSetupAPI } = await import(path);
        const { api } = forYouScreens();
        const request = api.request;
        let committed = false;
        api.request = async (url, options) => {
            if (!url.endsWith("/block") || options.method !== "PUT") return request(url, options);
            await new Promise(resolve => { window.finishRowBlock = resolve; });
            const response = await request(url, options);
            committed = true;
            return response;
        };
        const setup = await forYouSetupAPI();
        const blocks = setup.blocks;
        setup.blocks = async options => {
            const page = await blocks(options);
            if (committed) page.blocks.push({ id: "fresh-block", shown_username: "leo_on_keys" });
            return page;
        };
    }, modulePath("for-you/profile-gate.js"));
    await dm(page).locator("[data-row-menu]").first().click();
    await page.locator('dialog[open] [data-sheet-action="block"]').click();
    await page.locator("dialog[open] .ui-sheet-confirm").click();
    await page.waitForFunction(() => Boolean(window.finishRowBlock));
    await expect(shortcut(page)).toBeDisabled();
    await dm(page).locator("[data-folder=requests]").click();
    await dm(page).locator("[data-folder=inbox]").click();
    await expect(shortcut(page)).toBeDisabled();
    await shortcut(page).evaluate(button => button.click());
    expect(await blockCalls(page)).toHaveLength(0);
    await page.evaluate(() => window.finishRowBlock());
    await expect(shortcut(page)).toBeEnabled();
    await shortcut(page).click();
    await expect(page.locator(".fy-blocks-screen")).toContainText("@leo_on_keys");
    expect((await blockCalls(page)).map(r => r.method)).toEqual(["GET"]);
});

test("Keyboard focus follows Blocked profiles and returns to its shortcut", async ({ page }) => {
    await openInbox(page);
    await shortcut(page).focus();
    await page.keyboard.press("Enter");
    const back = page.locator(".fy-blocks-screen [data-blocks=back]");
    await expect(back).toBeFocused();
    await expect(dm(page)).toHaveJSProperty("inert", true);
    await page.keyboard.press("Enter");
    await expect(back).toHaveCount(0);
    await expect(dm(page)).toHaveJSProperty("inert", false);
    await expect(shortcut(page)).toBeEnabled();
    await expect(shortcut(page)).toBeFocused();
});
