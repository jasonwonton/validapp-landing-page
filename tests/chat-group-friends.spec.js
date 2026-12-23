import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

const add = page => page.getByRole("button", { name: "Add everyone as friends", exact: true });
const calls = page => page.evaluate(() => window.__validFriendsDemo?.requests.filter(r => r.path.endsWith("/add-friends")) || []);
const room = page => page.getByRole("button", { name: /Weekend Crew/ }).first().click();
const back = page => page.locator('[data-chat-screen="room"] [data-chat-list]').click();

async function open(page, { friends = "paged", name = "Weekend Crew", allKnown = false } = {}) {
    await page.goto("/app/?demo=1&signin=1&friends=" + friends);
    await page.evaluate(async ({ demo, name, allKnown }) => {
        const { DemoAPI } = await import(demo);
        const get = DemoAPI.prototype.getChat;
        DemoAPI.prototype.getChat = async function (...args) {
            const detail = await get.apply(this, args);
            if (detail.chat.id === "chat-friends") {
                detail.chat.name = name;
                if (allKnown) detail.members = detail.members.slice(0, 3);
                else detail.members.push(...[
                    ["classmate-4", "Outgoing"], ["person-sam", "Already"], ["person-lena", "Lena"],
                    ["person-nina", "Blocked", true], ["person-omar", "Invited", false, "invited"],
                ].map(([user_id, first_name, is_blocked_by_viewer = false, status = "accepted"]) => ({
                    user_id, first_name, status, is_blocked_by_viewer, role: "member", membership_id: "m-" + user_id,
                })));
            }
            return detail;
        };
    }, { demo: modulePath("demo-api.js"), name, allKnown });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await room(page);
    await expect(page.locator(".chat-room-title strong")).toHaveText("Weekend Crew");
}

for (const colorScheme of ["light", "dark"]) test("group friends · accepted only, one batch, crossed request and dismissal in " + colorScheme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 320, height: 660 });
    await open(page);
    await expect(add(page)).toBeVisible();
    await page.screenshot({ path: info.outputPath("group-friends-chip-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    await add(page).evaluate(button => { button.click(); button.click(); });
    const results = page.getByRole("dialog", { name: "1 request sent · 1 new friend" });
    await expect(results).toBeVisible();
    await expect(results).toContainText("Ava");
    await expect(results).toContainText("Friends");
    await expect(results).toContainText("Lena");
    await expect(results).toContainText("Requested");
    expect(await calls(page)).toEqual([{ method: "POST", path: "/users/demo-user/chats/chat-friends/add-friends",
        body: { timezone: expect.any(String), user_ids: ["classmate-3", "person-lena"] } }]);
    await page.screenshot({ path: info.outputPath("group-friends-results-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    await results.getByRole("button", { name: "Done" }).click();
    await back(page);
    await room(page);
    await expect(add(page)).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("friends.groupChipHidden.demo-user.chat-friends"))).toBe("1");
});

test("group friends · X hides only this account's group without sending", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Hide Add everyone as friends" }).click();
    await expect(add(page)).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem("friends.groupChipHidden.demo-user.chat-friends"))).toBe("1");
});

test("group friends · snoozes a full roster for a day", async ({ page }) => {
    await open(page, { allKnown: true });
    await expect.poll(() => page.evaluate(() => Number(localStorage.getItem("friends.groupChipNoneLeftAt.demo-user.chat-friends")))).toBeGreaterThan(0);
    await expect(add(page)).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
});

test("group friends · daily cap is anonymous", async ({ page }) => {
    await open(page, { friends: "limit" });
    await add(page).click();
    const results = page.getByRole("dialog", { name: "No requests sent" });
    await expect(results).toContainText("Some requests weren't sent. Try again tomorrow.");
    await expect(results).not.toContainText("Ava");
    await expect(results).not.toContainText("Lena");
});

test("group friends · a failed batch retries only on a tap", async ({ page }) => {
    await open(page);
    await expect(add(page)).toBeVisible();
    await page.evaluate(() => { window.__validFriendsDemo.failuresLeft = 1; });
    await add(page).click();
    const retry = page.getByRole("button", { name: "Couldn't send requests. Try again." });
    await expect(retry).toBeVisible();
    expect(await calls(page)).toHaveLength(1);
    await retry.click();
    await expect(page.getByRole("dialog", { name: "1 request sent · 1 new friend" })).toBeVisible();
    expect(await calls(page)).toHaveLength(2);
});

test("group friends · members who cannot be asked are never named or explained", async ({ page }) => {
    await open(page);
    await expect(add(page)).toBeVisible();
    await page.evaluate(() => {
        window.__validFriendsDemo.blocked.add("classmate-3");
        window.__validFriendsDemo.blocked.add("person-lena");
    });
    await add(page).click();
    await expect(page.getByRole("button", { name: "No one new to add here" })).toBeVisible();
    await expect(page.locator(".group-friends-sheet")).toHaveCount(0);
    await expect(page.locator(".group-friends-slot")).toBeHidden();
    expect(await calls(page)).toHaveLength(1);
});

for (const [why, options] of [["disabled", { friends: "off" }], ["unnamed", { name: "  " }]]) {
    test("group friends · no graph or button when " + why, async ({ page }) => {
        await open(page, options);
        await expect(page.locator(".chat-room-header .chat-room-title strong")).toHaveText("Weekend Crew");
        await expect(page.locator(".chat-timeline")).toContainText("Meet at the game?");
        await expect(add(page)).toHaveCount(0);
        expect(await page.evaluate(() => window.__validFriendsDemo?.requests.some(r => r.path.includes("/friends?limit=500")) ?? false)).toBe(false);
    });
}
