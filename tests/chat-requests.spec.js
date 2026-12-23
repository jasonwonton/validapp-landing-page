import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// Chats → Requests as iOS draws it (ChatRequestsInboxRow, FriendsView's
// FriendRequestsSection, ChatRequestsModel.entries): invitations leave the
// list for one Requests row, which opens the Friends page. At its top, add
// requests and invitations are joined so each request shows once; Remove /
// Add back (Decline / Join for a group), "…". With Friends off, the
// invitations have the Requests screen of their own.
async function openChats(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
}

const requestsRow = (page) => page.locator("[data-open-requests]");
// The top of the Friends page, and the Requests screen used with Friends off.
const friends = (page) => page.locator("#friendsScreen");
const waiting = (page) => friends(page).locator("article.friends-request");
const screen = (page) => page.locator('[data-chat-screen="requests"]');
const back = (page) => friends(page).getByRole("button", { name: "Back", exact: true });

const fullGroup = (page) => page.evaluate(async path => {
    const { DemoAPI } = await import(path);
    DemoAPI.prototype.acceptChatInvitation = async function () {
        const message = "This group is full.";
        throw Object.assign(new Error(message), { status: 409, detail: { code: "chat_full", message } });
    };
}, modulePath("demo-api.js"));

test("invitations leave the list for one Requests row with the count and words", async ({ page }) => {
    await openChats(page);
    await expect(page.locator('.chat-list [data-list-key="chat-invite"]')).toHaveCount(0);
    await expect(page.locator('.chat-list [data-list-key="chat-wave"]')).toHaveCount(0);
    const row = requestsRow(page);
    // Ava's add request is her wave's room (one entry), Art Club, and Chris's add.
    await expect(row).toContainText("Requests");
    await expect(row).toContainText("3 requests waiting");
    await expect(row.locator(".chat-requests-count")).toHaveText("3");
    expect((await row.boundingBox()).height).toBeGreaterThanOrEqual(72);
});

test("Requests opens the Friends page, with each request once at its top", async ({ page }) => {
    await openChats(page);
    await requestsRow(page).click();
    await expect(friends(page).getByRole("heading", { name: "Requests" })).toBeVisible();
    const rows = waiting(page);
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText("Ava");
    await expect(rows.nth(0)).toContainText("hey it's ava from bio");
    await expect(rows.nth(0).getByRole("button", { name: /^Add back Ava/ })).toBeVisible();
    await expect(rows.nth(1)).toContainText("Art Club");
    await expect(rows.nth(1)).toContainText("Maya Chen invited you · 6 people");
    await expect(rows.nth(1).getByRole("button", { name: /^Join/ })).toBeVisible();
    await expect(rows.nth(1).getByRole("button", { name: /^Decline/ })).toBeVisible();
    await expect(rows.nth(1).locator(".friends-more")).toHaveCount(0);
    // The rest of the page is there too.
    await expect(friends(page).locator(".friends-inline")).toContainText("Noah");
    await back(page).click();
    await expect(friends(page)).toBeHidden();
    await expect(page.locator('[data-chat-screen="list"]')).toBeVisible();
});

test("with add requests alone the title is Added you", async ({ page }) => {
    await openChats(page);
    await requestsRow(page).click();
    await waiting(page).getByRole("button", { name: "Decline Art Club" }).click();
    await expect(friends(page).getByRole("heading", { name: "Added you" })).toBeVisible();
    await expect(waiting(page)).toHaveCount(2);
});

test("a direct invitation without a Friends card offers Add back, while a group offers Join", async ({ page }) => {
    await openChats(page, "&friends=empty");
    await requestsRow(page).click();
    const request = waiting(page).getByRole("button", { name: /^Add back Ava/ });
    await expect(request).toHaveText("Add back", { timeout: 1500 });
    await expect(waiting(page).getByRole("button", { name: "Join Art Club" })).toHaveText("Join");
    await request.click();
    await expect(waiting(page)).toHaveCount(1);
    await expect(waiting(page).getByRole("button", { name: "Join Art Club" })).toBeVisible();
});

test("an incoming Add back still asks the safety question before accepting", async ({ page }) => {
    await openChats(page);
    await requestsRow(page).click();
    const row = waiting(page).filter({ hasText: "Chris" });
    await row.locator(".friends-decision-accept").click();
    const check = page.getByRole("dialog", { name: "Do you know Chris?" });
    await expect(check.getByRole("button", { name: "Add back", exact: true })).toBeVisible({ timeout: 1500 });
    await check.getByRole("button", { name: "Cancel" }).click();
    await expect(row.getByRole("button", { name: /^Add back Chris/ })).toBeEnabled();
    expect(await page.evaluate(() => __validFriendsDemo.requests.some(r => r.path.endsWith("/person-chris/accept")))).toBe(false);
});

test("Join a group from Friends: it leaves the requests and joins the chats", async ({ page }) => {
    await openChats(page);
    await requestsRow(page).click();
    await waiting(page).getByRole("button", { name: "Join Art Club" }).click();
    await expect(waiting(page)).toHaveCount(2);
    await back(page).click();
    await expect(page.locator('.chat-list [data-list-key="chat-invite"]')).toHaveCount(1);
    await expect(requestsRow(page)).toContainText("2 requests waiting");
});

test("Decline a group goes at once; Remove on a person asks first", async ({ page }) => {
    await openChats(page);
    await requestsRow(page).click();
    await waiting(page).getByRole("button", { name: "Decline Art Club" }).click();
    await expect(waiting(page)).toHaveCount(2);
    await waiting(page).filter({ hasText: "Chris" }).getByRole("button", { name: /^Remove/ }).click();
    const confirm = page.getByRole("dialog", { name: /Remove/ });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Remove" }).click();
    await expect(waiting(page)).toHaveCount(1);
});

test("a group invitation opens over Friends; Back and Decline return there", async ({ page }) => {
    await openChats(page);
    const invite = page.locator('[data-chat-screen="invite"]');
    await requestsRow(page).click();
    const open = () => waiting(page).filter({ hasText: "Art Club" }).locator(".friends-request-person").click();
    await open();
    await expect(invite.getByRole("heading", { name: "Art Club" })).toBeVisible();
    await expect(friends(page)).toBeHidden();
    await invite.getByRole("button", { name: "Back to Friends" }).click();
    await expect(waiting(page)).toHaveCount(3);
    await open();
    await invite.getByRole("button", { name: /^(Decline|Ignore)/ }).click();
    const confirm = page.locator(".ui-sheet[open]").getByRole("button", { name: /^(Decline|Ignore|Remove)$/ });
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await expect(waiting(page)).toHaveCount(2);
    await back(page).click();
    await expect(friends(page)).toBeHidden();
    await expect(requestsRow(page)).toContainText("2 requests waiting");
});

test("invitations alone still make the row; answered, both are gone", async ({ page }) => {
    await openChats(page, "&friends=empty");
    await expect(requestsRow(page)).toContainText("2 requests waiting");
    await requestsRow(page).click();
    await waiting(page).getByRole("button", { name: "Decline Art Club" }).click();
    await waiting(page).filter({ hasText: "Ava" }).getByRole("button", { name: /^Remove/ }).click();
    await expect(friends(page).locator(".friends-requests")).toHaveCount(0);
    await back(page).click();
    await expect(requestsRow(page)).toHaveCount(0);
});

test("a refused Join says the server's reason on the Friends page, and the request comes back", async ({ page }) => {
    await openChats(page);
    await fullGroup(page);
    await requestsRow(page).click();
    await waiting(page).getByRole("button", { name: "Join Art Club" }).click();
    await expect(friends(page).getByText("This group is full.")).toBeVisible();
    await expect(waiting(page).filter({ hasText: "Art Club" })).toHaveCount(1);
});

test("with Friends off, Requests is its own screen: explains, lists the invitations, and goes back", async ({ page }) => {
    await openChats(page, "&friends=off");
    await requestsRow(page).click();
    await expect(screen(page).locator("header strong")).toHaveText("Requests");
    await expect(screen(page)).toContainText("Accept to add each other and start chatting.");
    await expect(screen(page).locator("article.friends-request")).toHaveCount(2);
    await expect(page).toHaveURL(/requests=1/);
    await screen(page).locator("article.friends-request").filter({ hasText: "Art Club" }).locator(".friends-request-person").click();
    const invite = page.locator('[data-chat-screen="invite"]');
    await expect(invite.getByRole("heading", { name: "Art Club" })).toBeVisible();
    await invite.getByRole("button", { name: "Back to chats" }).click();
    await expect(screen(page)).toBeVisible();
    await screen(page).getByRole("button", { name: "Back to chats" }).click();
    await expect(page.locator('[data-chat-screen="list"]')).toBeVisible();
    await expect(page).not.toHaveURL(/requests=1/);
});

test("the first decline completing mid-press keeps the next Remove button active", async ({ page }) => {
    // The two invitations alone.
    await page.addInitScript(() => {
        let server = null;
        Object.defineProperty(window, "__validFriendsDemo", { get: () => server, set(state) { server = state; queueMicrotask(() => state.incoming.clear()); } });
    });
    await openChats(page, "&friends=off");
    await requestsRow(page).click();
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const decline = DemoAPI.prototype.declineChatInvitation;
        window.declines = [];
        DemoAPI.prototype.declineChatInvitation = async function (owner, membership) {
            window.declines.push(membership);
            if (window.declines.length === 1) await new Promise(resolve => { window.finishDecline = resolve; });
            await decline.call(this, owner, membership);
        };
    }, modulePath("demo-api.js"));
    await screen(page).getByRole("button", { name: "Decline Art Club" }).click();
    const remove = screen(page).getByRole("button", { name: /^Remove Ava/ });
    await remove.focus();
    await remove.hover();
    await page.mouse.down();
    await page.evaluate(() => window.finishDecline());
    await page.mouse.up();
    await expect(screen(page)).toContainText("No requests right now");
    expect(await page.evaluate(() => new Set(window.declines).size)).toBe(2);
    expect(await page.evaluate(() => window.declines.length)).toBe(2);
});

test("a deep link to Requests opens it after sign-in, and Back leaves it", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&tab=chats&requests=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(waiting(page)).toHaveCount(3);
    await back(page).click();
    await expect(friends(page)).toBeHidden();
    await expect(requestsRow(page)).toBeVisible();
    await expect(page).not.toHaveURL(/requests=1/);
});

test("with Friends off, a refused Join says the server's reason in Couldn't update", async ({ page }) => {
    await openChats(page, "&friends=off");
    await fullGroup(page);
    await requestsRow(page).click();
    await screen(page).getByRole("button", { name: "Join Art Club" }).click();
    const alert = page.getByRole("dialog", { name: "Couldn't update" });
    await expect(alert).toContainText("This group is full.");
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(screen(page).locator("article.friends-request").filter({ hasText: "Art Club" })).toHaveCount(1);
});

test("one account's answered requests never hide the next account's", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&friends=off");
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const getChats = DemoAPI.prototype.getChats;
        DemoAPI.prototype.getChats = async function (...args) { window.__demo = this; return getChats.apply(this, args); };
        // The decline fails quietly on the server's side for this test: the row stays in the data.
        DemoAPI.prototype.declineChatInvitation = async function () { return {}; };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await requestsRow(page).click();
    await screen(page).getByRole("button", { name: "Decline Art Club" }).click();
    await expect(screen(page).locator("article.friends-request").filter({ hasText: "Art Club" })).toHaveCount(0);
    // Another account (the same invitation exists for them) opens Requests.
    await page.evaluate(() => {
        window.__demo.user = { ...window.__demo.user, id: "second-account" };
        history.pushState({ validApp: true, panel: "chats" }, "", "/app/?demo=1&tab=chats&friends=off&requests=1");
        window.dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
    });
    await expect(screen(page).locator("article.friends-request").filter({ hasText: "Art Club" })).toHaveCount(1, { timeout: 15_000 });
});

test("an invitation reply cannot update another session's requests", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    const outcomes = await page.evaluate(async path => {
        const { createChatRequests } = await import(path);
        const answers = [];
        for (const action of ["accept", "ignore"]) {
            const screen = document.createElement("section");
            screen.innerHTML = '<div class="chat-requests-body"></div>';
            const chat = { id: "group", membership_id: "invite", membership_status: "invited", name: "Club", display_name: "Club" };
            let finish;
            const pending = new Promise(resolve => { finish = resolve; });
            const api = { acceptChatInvitation: () => pending, declineChatInvitation: () => pending };
            const view = createChatRequests({
                screen, api, chatStore: { state: { chats: [chat] } },
                getUserId: () => "viewer", inviterName: () => "Friend", faceURL: () => "",
                onAnswered: () => answers.push(action),
            });
            view.render();
            screen.querySelector("[data-request-" + action + "]").click();
            // The same user signs in again and sees the same group.
            view.reset();
            view.render();
            finish(chat);
            await pending;
            if (!screen.querySelector("[data-request-" + action + "]")) answers.push("lost row");
        }
        return answers;
    }, modulePath("chat/requests.js"));
    expect(outcomes).toEqual([]);
});

test("Join and Add back use the Friends action colors in both themes", async ({ page }, info) => {
    await openChats(page);
    await requestsRow(page).click();
    const actions = friends(page).locator(".friends-decision-accept");
    await expect(actions.first()).toBeVisible();
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        const colors = await actions.evaluateAll(buttons => buttons.map(button => {
            const style = getComputedStyle(button);
            return [style.backgroundColor, style.color];
        }));
        // ValidDecisionButtons: the app's green, and its white (dark ink in dark mode).
        for (const pair of colors) expect(pair).toEqual(colorScheme === "light" ? ["rgb(51, 179, 77)", "rgb(255, 255, 255)"] : ["rgb(97, 217, 143)", "rgb(27, 52, 55)"]);
        await page.screenshot({ path: info.outputPath("requests-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
    }
});

// PeopleFansRow and PeopleFansView: strangers who followed a public account.
async function openFans(page, query = "") {
    await openChats(page, `&recap=off&follows=public${query}`);
    await requestsRow(page).click();
    const line = friends(page).locator("[data-open-fans]");
    await expect(line).toContainText("3 new followers");
    await expect(line).toContainText("Follow back anyone you want to chat with");
    return line;
}

test("new followers are one line that opens the list: Follow back, Remove, Remove all", async ({ page }) => {
    const line = await openFans(page);
    await expect(friends(page).locator("[data-friends-request=person-tess]")).toHaveCount(0);
    await line.click();
    const list = page.getByRole("dialog", { name: "3 new followers", exact: true });
    await expect(list).toContainText("They follow your public posts. They can't message you unless you follow them back.");
    await expect(list.locator("article")).toHaveCount(3);
    await list.locator("article").first().getByRole("button", { name: /^Follow back/ }).click();
    const check = page.locator(".ui-sheet[open]");
    if (await check.isVisible().catch(() => false)) await check.getByRole("button", { name: "Follow back", exact: true }).click();
    const fans = page.locator("#requestFansScreen");
    await expect(fans.locator("article")).toHaveCount(2);
    await expect(fans.locator("header strong")).toHaveText("2 new followers");
    await fans.getByRole("button", { name: "Remove all", exact: true }).click();
    const confirm = page.getByRole("dialog", { name: "Remove all 2?" });
    await expect(confirm).toContainText("They won’t be told, and they stop following you.");
    await confirm.getByRole("button", { name: "Remove all" }).click();
    await expect(fans).toContainText("No one new");
    await page.goBack();
    await expect(fans).toBeHidden();
    await expect(friends(page)).toBeVisible();
    await expect(line).toHaveCount(0);
});

test("a failed Remove all says so and keeps who is left", async ({ page }) => {
    await (await openFans(page)).click();
    const fans = page.locator("#requestFansScreen");
    await expect(fans.locator("article")).toHaveCount(3);
    await page.evaluate(() => { window.__validFriendsDemo.failuresLeft = 1; });
    await fans.getByRole("button", { name: "Remove all", exact: true }).click();
    await page.getByRole("dialog", { name: "Remove all 3?" }).getByRole("button", { name: "Remove all" }).click();
    await expect(page.getByText("Couldn’t remove everyone. Try again.")).toBeVisible();
    await expect(fans.locator("article")).toHaveCount(3);
});

for (const [width, colorScheme] of [[412, "light"], [412, "dark"], [320, "light"]]) test(`new followers pictures ${width} ${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 915 });
    await page.emulateMedia({ colorScheme });
    const line = await openFans(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `artifacts/requests-${width}-${colorScheme}.png`, scale: "css" });
    await line.click();
    const fans = page.locator("#requestFansScreen");
    await expect(fans.locator("article")).toHaveCount(3);
    await page.waitForTimeout(400);
    expect(await fans.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.screenshot({ path: `artifacts/new-followers-${width}-${colorScheme}.png`, scale: "css" });
});
