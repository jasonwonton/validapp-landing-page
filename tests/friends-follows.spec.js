import { expect, test } from "@playwright/test";

// Followers | Following | Friends (app/friends/follows.js and page.js), as
// the iPhone's MyFollowsScreen reached from Friends → Your friends: the
// switch with counts, the explainer, each tab's rows and one action, the
// "· Follow back" link, fans of a public account, and For You profiles'
// Friends | Sent. States: ?follows= (app/friends/demo.js).

async function openList(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.locator("[data-open-friends]").click();
    await page.locator("#friendsScreen [data-friends-action=open-list]").click();
    const list = page.locator("#friendsListScreen");
    await expect(list).toBeVisible();
    return list;
}

const tabs = (list) => list.locator("[data-friends-list-tab]");
const rows = (list) => list.locator(".friends-follow-row");
const sheet = (page) => page.locator("dialog.ui-sheet[open]");

test("a private account: Followers (its friends) · Following · Friends, opened on Friends", async ({ page }) => {
    const list = await openList(page);
    await expect(tabs(list)).toHaveText(["4 Followers", "6 Following", "4 Friends"]);
    await expect(list.locator("[data-friends-list-tab=friends]")).toHaveAttribute("aria-selected", "true");
    await expect(list.locator("[data-friends-list-explainer]")).toHaveText("People you follow who follow you back.");
    await expect(rows(list)).toHaveCount(4);
    await expect(rows(list).first().locator(".friends-pill")).toHaveText("Friends");
    await list.locator("[data-friends-list-tab=followers]").click();
    await expect(list.locator("[data-friends-list-explainer]")).toHaveText("People who follow you. New requests wait in Requests.");
    // Not public: friends only, each with Remove; the adds waiting stay in Requests.
    await expect(rows(list)).toHaveCount(4);
    await expect(rows(list).locator(".friends-pill")).toHaveText(["Remove", "Remove", "Remove", "Remove"]);
    await list.locator("[data-friends-list-tab=following]").click();
    await expect(list.locator("[data-friends-list-explainer]")).toHaveText("People you follow, and requests waiting for an answer.");
    // Adds still waiting first (Requested), then friends.
    await expect(rows(list)).toHaveCount(6);
    await expect(rows(list).nth(0).locator(".friends-pill")).toHaveText("Requested");
    await expect(rows(list).nth(1).locator(".friends-pill")).toHaveText("Requested");
    await expect(rows(list).nth(2).locator(".friends-pill")).toHaveText("Friends");
});

test("Following: Requested asks to cancel; then it leaves and the count drops", async ({ page }) => {
    const list = await openList(page);
    await list.locator("[data-friends-list-tab=following]").click();
    await rows(list).nth(0).locator("[data-friends-list-act=row]").click();
    await expect(sheet(page).locator("h2")).toHaveText(/^Cancel your request to /);
    await expect(sheet(page)).toContainText("They won’t be told.");
    await sheet(page).getByRole("button", { name: "Cancel request" }).click();
    await expect(rows(list)).toHaveCount(5);
    await expect(tabs(list)).toHaveText(["4 Followers", "5 Following", "4 Friends"]);
});

test("Friends tab: the Friends pill asks to remove the friend", async ({ page }) => {
    const list = await openList(page);
    await rows(list).first().locator("[data-friends-list-act=row]").click();
    await expect(sheet(page).locator("h2")).toHaveText(/^Remove .+ as a friend\?$|^Remove /);
    await sheet(page).getByRole("button", { name: "Remove friend" }).click();
    await expect(rows(list)).toHaveCount(3);
    await expect(tabs(list)).toHaveText(["3 Followers", "5 Following", "3 Friends"]);
});

test("a public account: Followers = adds waiting, then fans, then friends, with reasons and · Follow back", async ({ page }) => {
    const list = await openList(page, "&follows=public");
    await list.locator("[data-friends-list-tab=followers]").click();
    await expect(list.locator("[data-friends-list-explainer]")).toHaveText("People who follow you. Follow back to be friends.");
    // 4 friends + 2 waiting + 3 fans (the server's Followers).
    await expect(list.locator("[data-friends-list-tab=followers]")).toHaveText("9 Followers");
    // The first fan page (2), then the rest as the list scrolls; friends after every fan.
    await expect.poll(async () => {
        await list.locator("[data-friends-list-sentinel]").scrollIntoViewIfNeeded({ timeout: 500 }).catch(() => null);
        return rows(list).count();
    }).toBe(9);
    const kinds = await rows(list).evaluateAll((items) => items.map((item) => item.dataset.followKind));
    expect(kinds).toEqual(["waiting", "waiting", "fan", "fan", "fan", "friend", "friend", "friend", "friend"]);
    const nina = list.locator("[data-friends-row='person-nina']");
    await expect(nina).toContainText("Used your add link · In your contacts · 2 mutual friends");
    await expect(list.locator("[data-friends-row='person-tess']")).toContainText("Added you from your video · Goes to your school");
    await expect(list.locator("[data-friends-row='person-leo']")).toContainText("No mutual friends");
    await expect(nina.locator("[data-friends-list-act=follow-back]")).toHaveText("· Follow back");
    await expect(nina.locator("[data-friends-list-act=row]")).toHaveText("Remove");
    // Remove a fan: asked first, then gone, and Followers less one.
    await nina.locator("[data-friends-list-act=row]").click();
    await expect(sheet(page).locator("h2")).toHaveText("Remove Nina Ali?");
    await expect(sheet(page)).toContainText("They won’t be told. Their add goes away, and they won’t count as a follower.");
    await sheet(page).getByRole("button", { name: "Remove" }).click();
    await expect(nina).toHaveCount(0);
    await expect(list.locator("[data-friends-list-tab=followers]")).toHaveText("8 Followers");
    // Follow back a fan: a friend now.
    await list.locator("[data-friends-row='person-leo'] [data-friends-list-act=follow-back]").click();
    await expect(list.locator("[data-friends-row='person-leo']")).toHaveAttribute("data-follow-kind", "friend");
    await expect(list.locator("[data-friends-list-tab=friends]")).toHaveText("5 Friends");
});

test("a public account follows a public account: Following, and Unfollow asks first", async ({ page }) => {
    const list = await openList(page, "&follows=public");
    await list.locator("[data-friends-list-tab=following]").click();
    const zoe = list.locator("[data-friends-row='person-zoe']");
    await expect(zoe.locator(".friends-pill")).toHaveText("Following");
    await zoe.locator("[data-friends-list-act=row]").click();
    await expect(sheet(page).locator("h2")).toHaveText("Unfollow @zoem?");
    await sheet(page).getByRole("button", { name: "Unfollow" }).click();
    await expect(zoe).toHaveCount(0);
});

test("search filters the tab by name or @username", async ({ page }) => {
    const list = await openList(page);
    await list.locator("[data-friends-list-tab=following]").click();
    await list.locator("[data-friends-list-search]").fill("@jordan");
    await expect(rows(list)).toHaveCount(1);
    await list.locator("[data-friends-list-search]").fill("zzz");
    await expect(list).toContainText("No matches");
    await expect(list).toContainText("No one matches “zzz”.");
});

test("For You profiles on: Friends and Sent are both on the one page, so its title opens nothing", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&identities=1");
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.locator("[data-open-friends]").click();
    const screen = page.locator("#friendsScreen");
    await expect(screen.getByRole("heading", { name: "Friends · 4" })).toBeVisible();
    await expect(screen.locator("[data-friends-action=open-list]")).toHaveCount(0);
    const sent = screen.locator(".friends-sent .friends-row");
    await expect(sent).toHaveCount(2);
    await expect(sent.locator(".friends-pill")).toHaveText(["Requested", "Requested"]);
});

test("an older server without the follows lists: friends and requests still show", async ({ page }) => {
    const list = await openList(page, "&follows=old");
    await expect(tabs(list)).toHaveText(["4 Followers", "6 Following", "4 Friends"]);
    await expect(rows(list)).toHaveCount(4);
});

test("a failing fans page is asked once, says so, and Try again reads it", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&follows=public");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.locator("[data-open-friends]").click();
    await page.evaluate(() => { window.__validFriendsDemo.fansPageFailures = 1; });
    await page.locator("#friendsScreen [data-friends-action=open-list]").click();
    const list = page.locator("#friendsListScreen");
    await list.locator("[data-friends-list-tab=followers]").click();
    const laterPages = () => page.evaluate(() => window.__validFriendsDemo.requests.filter((item) => item.path.includes("/people/fans?before=")).length);
    await list.locator("[data-friends-list-sentinel]").scrollIntoViewIfNeeded({ timeout: 2_000 }).catch(() => null);
    await expect(list.locator(".friends-more-failed")).toBeVisible();
    await page.waitForTimeout(1_500);
    expect(await laterPages()).toBe(1);
    await expect(list.locator("[data-friends-list-sentinel]")).toHaveCount(0);
    await list.locator(".friends-more-failed [data-friends-list-action=more]").click();
    await expect.poll(() => rows(list).count()).toBe(9);
    expect(await laterPages()).toBe(2);
});

test("a public account blocked elsewhere leaves Following at once", async ({ page }) => {
    const list = await openList(page, "&follows=public");
    await list.locator("[data-friends-list-tab=following]").click();
    await expect(list.locator("[data-friends-row='person-zoe']")).toBeVisible();
    // Blocked from their profile (app.js tells the friends module to forget them).
    await list.locator("[data-friends-row='person-zoe'] [data-friends-person]").click();
    await page.locator("#classmateProfileDialog [data-classmate-menu]").click();
    await page.locator("dialog.safety-action-sheet[open]").getByRole("button", { name: "Block", exact: true }).click();
    const confirm = page.locator("dialog.ui-sheet[open]");
    await confirm.getByRole("button", { name: /^Block/ }).click();
    await expect(page.locator("#classmateProfileDialog")).toBeHidden();
    await expect(list.locator("[data-friends-row='person-zoe']")).toHaveCount(0);
});
