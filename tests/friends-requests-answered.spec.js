import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// The Friends page draws the chat requests, so it must agree with every other
// place a request is answered, and never show another account's.
const friends = (page) => page.locator("#friendsScreen");
const waiting = (page) => friends(page).locator("article.friends-request");
const invite = (page) => page.locator('[data-chat-screen="invite"]');
const tab = (page, name) => page.locator("#bottomNav").getByRole("button", { name: new RegExp(`^${name}`) }).click();
const back = (page) => friends(page).getByRole("button", { name: "Back", exact: true }).click();
const signIn = (page) => page.getByRole("button", { name: /^sign in$/i }).first().click();

async function start(page, prepare) {
    await page.goto("/app/?demo=1&signin=1&recap=off&friends=");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const { getConfig, getChats } = DemoAPI.prototype;
        // The server names an add request's chat as one, and settles both together.
        DemoAPI.prototype.getChats = async function (...args) {
            const data = await getChats.apply(this, args);
            const ava = data.items.find(chat => chat.id === "chat-wave");
            if (ava) ava.people_request = "added_you";
            // A block withdraws it.
            if (this.blockedUsers?.length) data.items = data.items.filter(chat => chat !== ava);
            return data;
        };
        for (const key of ["acceptChatInvitation", "declineChatInvitation"]) {
            const answer = DemoAPI.prototype[key];
            DemoAPI.prototype[key] = async function (user, membership) {
                const done = await answer.call(this, user, membership);
                if (membership === "membership-wave") window.__validFriendsDemo.incoming.delete("classmate-3");
                return done;
            };
        }
        DemoAPI.prototype.getConfig = async function (...args) {
            const config = await getConfig.apply(this, args);
            config.profile_redesign_enabled = true;
            return config;
        };
    }, modulePath("demo-api.js"));
    await prepare?.();
    await signIn(page);
    await tab(page, "Chats");
    await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
    await expect(page.locator("[data-open-requests]")).toContainText("3 requests waiting");
}
const openFriends = async (page) => {
    await page.locator("[data-open-friends]").click();
    await expect(friends(page)).toBeVisible();
};

test("the next account never sees the last one's chat invitations", async ({ page }) => {
    await start(page, () => page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const { demoLogin, getChats } = DemoAPI.prototype;
        DemoAPI.prototype.demoLogin = async function (...args) {
            const answer = await demoLogin.apply(this, args);
            return window.second ? { ...answer, user: { ...answer.user, id: "second-user" } } : answer;
        };
        DemoAPI.prototype.getChats = async function (...args) {
            return this.user?.id === "second-user" ? { items: [], total: 0 } : getChats.apply(this, args);
        };
    }, modulePath("demo-api.js")));
    await openFriends(page);
    await expect(waiting(page).filter({ hasText: "Art Club" })).toHaveCount(1);
    await back(page);
    await tab(page, "Feed");
    await page.evaluate(() => { window.second = true; window.dispatchEvent(new Event("valid:session-expired")); });
    await signIn(page);
    await tab(page, "Profile");
    await page.locator("[data-profile-friends]").click();
    // Their own add request is there; the invitation belongs to the first account.
    await expect(waiting(page).filter({ hasText: "Chris" })).toHaveCount(1);
    await expect(waiting(page).filter({ hasText: "Art Club" })).toHaveCount(0);
});

for (const how of ["Remove", "Add back", "Block"]) test(`${how} on a request's own screen settles the Friends page too`, async ({ page }) => {
    await start(page);
    await openFriends(page);
    const ava = waiting(page).filter({ hasText: "Ava" });
    await ava.locator(".friends-request-person").click();
    await expect(invite(page)).toBeVisible();
    if (how === "Block") {
        await invite(page).locator("[data-invite-more]").click();
        await page.locator("dialog[open]").getByRole("button", { name: "Block", exact: true }).click();
        await page.locator("dialog[open]").getByRole("button", { name: /^Block/ }).last().click();
    } else {
        await invite(page).locator(how === "Remove" ? "[data-invite-decline]" : "[data-invite-accept]").click();
        const sure = page.locator("dialog[open]").getByRole("button", { name: /^(Yes, accept|Follow back|Add back|Remove)$/ });
        await sure.click({ timeout: 1_500 }).catch(() => {});
        if (how === "Add back") {
            await expect(page.locator(".chat-room-screen")).toBeVisible();
            await page.locator(".chat-room-screen [data-chat-list]").click();
        }
    }
    await expect(friends(page)).toBeVisible();
    await expect(ava).toHaveCount(0);
    await expect(waiting(page)).toHaveCount(2);
    if (how === "Add back") await expect(friends(page).locator(".friends-inline")).toContainText("Ava");
    await back(page);
    await expect(page.locator("[data-open-requests]")).toContainText("2 requests waiting");
});

test("someone who asks again after an answer is shown again; a read from before it is not", async ({ page }) => {
    await page.clock.install();
    await start(page);
    await openFriends(page);
    const chris = waiting(page).filter({ hasText: "Chris" });
    await page.evaluate(() => { window.asked = window.__validFriendsDemo.incoming.get("person-chris"); });
    await friends(page).getByRole("button", { name: "Remove Chris" }).click();
    await page.locator("dialog[open]").getByRole("button", { name: "Remove", exact: true }).click({ timeout: 1_500 }).catch(() => {});
    await expect(chris).toHaveCount(0);
    // Opening the page reads the requests again.
    const read = async () => {
        const asks = () => page.evaluate(() => window.__validFriendsDemo.requests.filter(item => item.path.includes("/people/requests")).length);
        await page.evaluate(() => window.__validFriendsDemo.incoming.set("person-chris", window.asked));
        await back(page);
        const before = await asks();
        await openFriends(page);
        await expect.poll(asks).toBeGreaterThan(before);
    };
    await read();
    await expect(waiting(page)).toHaveCount(2);
    await expect(chris).toHaveCount(0);
    await page.clock.fastForward(31_000);
    await read();
    await expect(chris).toHaveCount(1);
});

test("an invitation opened from Profile's Friends goes back to Friends", async ({ page }) => {
    await start(page);
    await tab(page, "Profile");
    await page.locator("[data-profile-friends]").click();
    await waiting(page).filter({ hasText: "Art Club" }).locator(".friends-request-person").click();
    await expect(invite(page).getByRole("heading", { name: "Art Club" })).toBeVisible();
    await invite(page).getByRole("button", { name: "Back to Friends" }).click();
    await expect(friends(page)).toBeVisible();
    await expect(waiting(page)).toHaveCount(3);
    await back(page);
    await expect(page.locator("#profilePanel")).toBeVisible();
});
