import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const picker = page => page.locator('[data-chat-screen="create"]');
const person = (page, n) => picker(page).locator(`[data-pick-person="classmate-${n}"]`);
const group = page => picker(page).locator('[data-pick-group="chat-friends"]');
const makeGroup = page => picker(page).getByRole("button", { name: "Make a group instead", exact: true });
const writes = page => page.evaluate(() => window.groupWrites);

async function open(page, { blocked = false, friends = "" } = {}) {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&friends=" + friends);
    await page.evaluate(async ({ path, blocked }) => {
        const { DemoAPI } = await import(path);
        const api = DemoAPI.prototype;
        const { getConfig } = api;
        api.getConfig = async function (...args) {
            window.chatFlags = await getConfig.apply(this, args);
            return window.chatFlags;
        };
        if (blocked) api.getBlockedUsers = async () => [{ user_id: "classmate-2" }];
        window.groupWrites = [];
        for (const name of ["createChat", "sendChatMessage", "inviteChatMembers", "unblockUser"]) {
            api[name] = async () => { window.groupWrites.push(name); throw new Error("Unexpected demo action"); };
        }
    }, { path: modulePath("demo-api.js"), blocked });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "New chat", exact: true }).click();
    await expect(person(page, 1)).toBeVisible();
}

test("Make a group instead keeps the people, search and separate draft, drops groups and goes through Next", async ({ page }, info) => {
    await open(page);
    const screen = picker(page);
    const draft = screen.locator("[data-separate-message]");
    const search = screen.locator(".chat-person-search input");
    const back = screen.locator("[data-create-back]");
    await person(page, 1).click();
    await group(page).click();
    await expect(draft).toBeVisible();
    await expect(makeGroup(page)).toHaveCount(0);
    await person(page, 2).click();
    await expect(makeGroup(page)).toBeVisible();
    await draft.fill("See you after school?");
    await draft.blur();
    for (const [colorScheme, width, height] of [["light", 390, 844], ["dark", 320, 640]]) {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await expect(makeGroup(page)).toBeInViewport({ ratio: 1 });
        // No sliver of the scrollable recipient list should leak through
        // between the sticky actions and the navigation bar.
        const gap = await screen.locator(".chat-create-bar").evaluate(bar =>
            document.querySelector(".bottom-nav").getBoundingClientRect().top - bar.getBoundingClientRect().bottom);
        expect(Math.abs(gap)).toBeLessThan(1);
        await page.screenshot({ path: info.outputPath("new-group-" + colorScheme + ".png"), animations: "disabled", scale: "css" });
    }
    await search.fill("Noah");
    await makeGroup(page).click();
    await expect(screen.locator(".chat-create-header strong")).toHaveText("New Group");
    await expect(search).toHaveValue("Noah");
    await expect(draft).toHaveCount(0);
    await expect(makeGroup(page)).toHaveCount(0);
    await search.fill("");
    await expect(group(page)).toHaveCount(0);
    for (const n of [1, 2]) await expect(person(page, n)).toHaveAttribute("aria-pressed", "true");
    await screen.getByRole("button", { name: "Next", exact: true }).click();
    await expect(screen.getByText("You and 2 friends")).toBeVisible();
    await screen.getByPlaceholder("Group name (optional)").fill("Study time");
    await screen.getByRole("button", { name: "Create Group" }).click();
    const safety = page.getByRole("dialog", { name: "Do you know everyone here?" });
    await safety.getByRole("button", { name: "Go back" }).click();
    await back.click();
    await back.click();
    await expect(draft).toHaveValue("See you after school?");
    await expect(group(page)).toHaveAttribute("aria-pressed", "false");
    await makeGroup(page).click();
    await screen.getByRole("button", { name: "Next", exact: true }).click();
    await expect(screen.getByPlaceholder("Group name (optional)")).toHaveValue("Study time");
    expect(await writes(page)).toEqual([]);
});

for (const blocked of [false, true]) test("the selected people already have a group" + (blocked ? " with a blocked person" : ""), async ({ page }) => {
    await open(page, { blocked });
    for (const n of [1, 2, 3]) await person(page, n).click();
    await makeGroup(page).click();
    await picker(page).locator("[data-create-start]").click();
    if (blocked) {
        const warning = page.getByRole("dialog", { name: "You blocked this person" });
        await warning.getByRole("button", { name: "Cancel" }).click();
        await expect(picker(page)).toBeVisible();
    } else {
        await expect(page).toHaveURL(/chat=chat-friends/);
        await expect(picker(page)).toBeHidden();
    }
    expect(await writes(page)).toEqual([]);
});

test("Friends off keeps the original separate send and New Group route", async ({ page }) => {
    await open(page, { friends: "off" });
    await person(page, 1).click();
    await person(page, 2).click();
    await expect(picker(page).locator("[data-create-send]")).toBeVisible();
    await expect(makeGroup(page)).toHaveCount(0);
    await picker(page).locator("[data-new-group]").click();
    await expect(picker(page).getByRole("button", { name: "Next", exact: true })).toBeEnabled();
    expect(await writes(page)).toEqual([]);
});

test("live Friends changes preserve the focused draft and selections", async ({ page }) => {
    await open(page);
    await person(page, 1).click();
    await person(page, 2).click();
    await expect(makeGroup(page)).toBeVisible();
    const field = picker(page).locator("[data-separate-message]");
    await field.fill("Here after lunch");
    for (const enabled of [false, true]) {
        await page.evaluate(enabled => {
            window.chatFlags.friends_enabled = enabled;
            window.dispatchEvent(new Event("valid:config-refreshed"));
        }, enabled);
        await expect(makeGroup(page)).toHaveCount(enabled ? 1 : 0);
        await expect(field).toBeFocused();
        await expect(field).toHaveValue("Here after lunch");
        await expect(person(page, 1)).toHaveAttribute("aria-pressed", "true");
        await expect(person(page, 2)).toHaveAttribute("aria-pressed", "true");
    }
    expect(await writes(page)).toEqual([]);
});
