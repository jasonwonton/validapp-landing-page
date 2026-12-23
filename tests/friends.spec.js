import { expect, test } from "@playwright/test";

// Friends and Add (app/friends/) on the demo, as the iPhone app does it:
// the Chats header count, the Friends page, the friends list, Quick Add and
// the profile button (release wording "Add" / "Add back"). States: ?friends=.

async function openChats(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator(".chat-page-header")).toBeVisible();
}

async function openFriends(page, query = "") {
    await openChats(page, query);
    await page.locator("[data-open-friends]").click();
    const screen = page.locator("#friendsScreen");
    await expect(screen).toBeVisible();
    return screen;
}

const sheet = (page) => page.locator("dialog.ui-sheet[open]");
const profile = (page) => page.locator("#classmateProfileDialog");

test("the header shows the request count and opens the Friends page", async ({ page }) => {
    await openChats(page);
    const button = page.locator("[data-open-friends]");
    await expect(button).toHaveAttribute("aria-label", "Add friends, 2 requests");
    await expect(button.locator("[data-friends-badge]")).toHaveText("2");
    // Left of the bell's slot: order 1 in the header's right side.
    await expect(button).toHaveCSS("order", "1");
    await button.click();
    const screen = page.locator("#friendsScreen");
    await expect(screen.getByRole("heading", { name: "Friends" })).toBeVisible();
    await expect(screen.getByPlaceholder("Search people by name or @username")).toBeVisible();
    await expect(screen.locator("[data-friends-segment]")).toHaveText(["Friends", "Suggested"]);
    await expect(screen.locator(".friends-requests h2")).toHaveAttribute("aria-label", "Requests, 2");
    await expect(screen.locator("[data-friends-request]")).toHaveCount(2);
    await expect(screen.locator("[data-friends-action=open-list]")).toContainText("Your friends");
    await expect(screen.locator("[data-friends-action=open-list]")).toContainText("4 friends");
    await expect(screen.locator(".friends-sent")).toContainText("Sent requests");
    await expect(screen.locator(".friends-sent .friends-row")).toHaveCount(2);
    await expect(screen.locator(".friends-sent")).toContainText("Requested");
});

test("request rows carry the details, the message and the adult / college warning", async ({ page }) => {
    const screen = await openFriends(page);
    const ava = screen.locator("[data-friends-request='classmate-3']");
    await expect(ava).toContainText("From your group Bio 101");
    await expect(ava).toContainText("@avap");
    await expect(ava).toContainText("2 mutual friends");
    await expect(ava).toContainText("hey it's ava from bio");
    await expect(ava.locator(".friends-warning")).toHaveCount(0);
    const chris = screen.locator("[data-friends-request='person-chris']");
    await expect(chris.locator(".friends-name")).toHaveText("Chris");
    await expect(chris.locator(".friends-warning")).toContainText("⚠️ Valid can't check your contacts, and you and Chris don't have friends in common. Only follow back if you know them in real life.");
    await expect(chris.locator(".friends-warning")).toContainText("They go to college. Are you sure you know them? Don't talk to strangers.");
});

test("Follow back: the check for a warned request, then the count drops and the profile says Friends", async ({ page }) => {
    const screen = await openFriends(page);
    await screen.locator("[data-friends-request='person-chris'] [data-friends-act=follow-back]").click();
    await expect(sheet(page).locator("h2")).toHaveText("Do you know Chris?");
    await expect(sheet(page)).toContainText("Only follow back if you know them in real life.");
    await sheet(page).getByRole("button", { name: "Cancel" }).click();
    await expect(screen.locator("[data-friends-request]")).toHaveCount(2);
    // Ava has no warning: Follow back goes at once.
    await screen.locator("[data-friends-request='classmate-3'] [data-friends-act=follow-back]").click();
    await expect(screen.locator("[data-friends-request]")).toHaveCount(1);
    await expect(screen.locator("[data-friends-action=open-list]")).toContainText("5 friends");
    await expect(page.locator("[data-open-friends]")).toHaveAttribute("aria-label", "Add friends, 1 requests");
    await screen.locator("[data-friends-action=open-list]").click();
    const list = page.locator("#friendsListScreen");
    await list.locator("[data-friends-person='classmate-3']").click();
    await expect(profile(page).locator(".friend-profile-badge")).toHaveText("Friends");
    await expect(profile(page).locator("[data-friend-profile-act=chat]")).toBeVisible();
});

test("Remove on a request asks first, then the row leaves", async ({ page }) => {
    const screen = await openFriends(page);
    await screen.locator("[data-friends-request='classmate-3'] [data-friends-act=remove-request]").click();
    await expect(sheet(page).locator("h2")).toHaveText("Remove Ava Patel?");
    await expect(sheet(page)).toContainText("They won’t be told. Their add goes away, and they won’t count as a follower.");
    await sheet(page).getByRole("button", { name: "Remove" }).click();
    await expect(screen.locator("[data-friends-request]")).toHaveCount(1);
    await expect(page.locator("[data-friends-badge]")).toHaveText("1");
});

test("Suggested: reasons, Follow with and without the Do you know check, and the X", async ({ page }) => {
    const screen = await openFriends(page);
    await screen.locator("[data-friends-segment=suggested]").click();
    const rows = screen.locator(".friends-suggestion");
    await expect(rows).toHaveCount(8);
    await expect(screen.locator("[data-friends-row='person-lena']")).toContainText("In your contacts");
    await expect(screen.locator("[data-friends-row='person-priya']")).toContainText("Your grade");
    await expect(screen.locator("[data-friends-row='person-priya']")).toContainText("2 mutual friends");
    await expect(screen.locator("[data-friends-row='person-zoe']")).toContainText("3 mutual friends");
    // No check: the row leaves at once.
    await screen.locator("[data-friends-row='person-lena'] [data-friends-act=follow]").click();
    await expect(screen.locator("[data-friends-row='person-lena']")).toHaveCount(0);
    // asks_before_adding: the check first.
    await screen.locator("[data-friends-row='person-ben'] [data-friends-act=follow]").click();
    await expect(sheet(page).locator("h2")).toHaveText("Do you know Ben?");
    await expect(sheet(page)).toContainText("Valid can't check your contacts, and you and Ben don't have friends in common. Only follow people you know in real life.");
    await sheet(page).getByRole("button", { name: "Follow" }).click();
    await expect(screen.locator("[data-friends-row='person-ben']")).toHaveCount(0);
    // The X hides one.
    await screen.locator("[data-friends-row='person-omar'] [data-friends-act=dismiss]").click();
    await expect(screen.locator("[data-friends-row='person-omar']")).toHaveCount(0);
    await expect(rows).toHaveCount(5);
    // Both follows show in Sent requests.
    await screen.locator("[data-friends-segment=friends]").click();
    await expect(screen.locator(".friends-sent .friends-row")).toHaveCount(4);
});

test("search: friends with Chat, classmates and the exact username, and the misses", async ({ page }) => {
    const screen = await openFriends(page);
    const search = screen.locator("[data-friends-search]");
    await search.fill("ma");
    await expect(screen.locator(".friends-search-results")).toContainText("Friends");
    await expect(screen.locator(".friends-search-results [data-friends-row='classmate-1'] [data-friends-act=chat]")).toBeVisible();
    await expect(screen.locator(".friends-search-results [data-friends-row='classmate-6']")).toBeVisible();
    await search.fill("lena.o");
    await expect(screen.locator("[data-friends-row='person-lena']")).toBeVisible();
    await expect(screen.locator("[data-friends-row='person-lena'] [data-friends-act=follow]")).toBeVisible();
    await search.fill("nobody_here");
    await expect(screen.locator(".friends-empty-card")).toContainText("No matches");
    await expect(screen.locator(".friends-empty-card")).toContainText("No one found for @nobody_here. They may only let people who know them find them by username. Ask them to add you instead.");
    await search.fill("zz zz");
    await expect(screen.locator(".friends-empty-card")).toContainText("No friends match “zz zz”.");
});

test("Chat on a friend without a room opens a new 1:1", async ({ page }) => {
    const screen = await openFriends(page);
    await screen.locator("[data-friends-search]").fill("maya");
    await screen.locator("[data-friends-row='classmate-1'] [data-friends-act=chat]").click();
    await expect(screen).toBeHidden();
    await expect(page).toHaveURL(/chat=/);
});

test("the profile cancels a sent request: Requested, then Add", async ({ page }) => {
    const screen = await openFriends(page);
    await screen.locator(".friends-sent [data-friends-person='classmate-4']").click();
    const action = profile(page).locator("[data-friend-profile-act=cancel]");
    await expect(action).toHaveText("Requested");
    await action.click();
    await expect(sheet(page).locator("h2")).toHaveText("Cancel your request to Eli Brooks?");
    await expect(sheet(page)).toContainText("They won’t be told.");
    await sheet(page).getByRole("button", { name: "Cancel request" }).click();
    await expect(profile(page).locator("[data-friend-profile-act=add]")).toHaveText("Add");
    await page.locator("#backToClassmatesButton").click();
    await expect(screen.locator(".friends-sent .friends-row")).toHaveCount(1);
});

test("Add and Add back from a profile", async ({ page }) => {
    const screen = await openFriends(page);
    await screen.locator("[data-friends-segment=suggested]").click();
    await screen.locator("[data-friends-row='person-iris'] [data-friends-person]").click();
    const add = profile(page).locator("[data-friend-profile-act=add]");
    await expect(add).toHaveText("Add");
    await expect(add).toHaveAttribute("aria-label", "Add Iris Chen");
    await add.click();
    await expect(profile(page).locator("[data-friend-profile-act=cancel]")).toHaveText("Requested");
    await page.locator("#backToClassmatesButton").click();
    await expect(screen.locator("[data-friends-row='person-iris']")).toHaveCount(0);
    await screen.locator("[data-friends-segment=friends]").click();
    await screen.locator("[data-friends-request='person-chris'] [data-friends-person]").click();
    await expect(profile(page).locator("[data-friend-profile-act=remove]")).toHaveText("Remove");
    await profile(page).locator("[data-friend-profile-act=accept]").click();
    await expect(sheet(page).locator("h2")).toHaveText("Do you know Chris?");
    await sheet(page).getByRole("button", { name: "Add back" }).click();
    await expect(profile(page).locator(".friend-profile-badge")).toHaveText("Friends");
    await expect(page.locator("[data-friends-badge]")).toHaveText("1");
});

test("Add from a profile asks first when the card says so", async ({ page }) => {
    const screen = await openFriends(page);
    await screen.locator("[data-friends-segment=suggested]").click();
    await screen.locator("[data-friends-row='person-ben'] [data-friends-person]").click();
    await profile(page).locator("[data-friend-profile-act=add]").click();
    await expect(sheet(page).locator("h2")).toHaveText("Do you know Ben?");
    await sheet(page).getByRole("button", { name: "Add" }).click();
    await expect(profile(page).locator("[data-friend-profile-act=cancel]")).toHaveText("Requested");
});

test("remove a friend from the list and from the profile's menu", async ({ page }) => {
    const screen = await openFriends(page);
    await screen.locator("[data-friends-action=open-list]").click();
    const list = page.locator("#friendsListScreen");
    await expect(list).toContainText("People you follow who follow you back.");
    await expect(list.locator(".friends-row")).toHaveCount(4);
    await list.locator("[data-friends-list-search]").fill("noah");
    await expect(list.locator(".friends-row")).toHaveCount(1);
    await list.locator("[data-friends-list-act=row]").click();
    await expect(sheet(page).locator("h2")).toHaveText("Remove Noah Williams as a friend?");
    await expect(sheet(page)).toContainText("Your chat stays. If either of you sends a message, it asks the other to be friends again.");
    await sheet(page).getByRole("button", { name: "Remove friend" }).click();
    await expect(list.locator(".friends-empty-card")).toContainText("No one matches “noah”.");
    await list.locator("[data-friends-list-search]").fill("");
    await expect(list.locator(".friends-row")).toHaveCount(3);
    await list.locator("[data-friends-person='classmate-6']").click();
    await profile(page).locator("[data-toggle-classmate-menu]").click();
    const menu = profile(page).locator(".detail-overflow-menu");
    await expect(menu.getByRole("menuitem")).toHaveText(["Remove friend", "Report", "Block"]);
    await menu.getByRole("menuitem", { name: "Remove friend" }).click();
    await expect(sheet(page).locator("h2")).toHaveText("Remove Mateo as a friend?");
    await sheet(page).getByRole("button", { name: "Remove friend" }).click();
    await expect(profile(page).locator("[data-friend-profile-act=add]")).toHaveText("Add");
    await profile(page).locator("[data-toggle-classmate-menu]").click();
    await expect(menu.getByRole("menuitem")).toHaveText(["Report", "Block"]);
});

test("Quick Add: Follow, Hide for a week, and See all opens Suggested", async ({ page }) => {
    await openChats(page);
    const strip = page.locator("[data-quick-add]");
    await expect(strip).toBeVisible();
    await expect(strip.locator("h2")).toHaveText("Quick Add");
    await expect(strip.locator(".quick-add-card[data-quick-add-card]")).toHaveCount(8);
    await strip.locator("[data-quick-add-card='person-lena'] [data-quick-add-act=follow]").click();
    await expect(strip.locator("[data-quick-add-card='person-lena']")).toHaveCount(0);
    await strip.locator("[data-quick-add-act=see-all]").click();
    const screen = page.locator("#friendsScreen");
    await expect(screen.locator("[data-friends-segment=suggested]")).toHaveAttribute("aria-selected", "true");
    await screen.locator("[data-friends-action=close]").click();
    await strip.locator("[data-quick-add-act=hide]").click();
    await expect(strip).toBeHidden();
    // Still hidden after leaving Chats and coming back (a week, per account).
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await expect(page.locator("[data-open-friends]")).toBeVisible();
    await expect(page.locator("[data-quick-add]")).toBeHidden();
    expect(await page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith("valid:friends.quickAdd.hiddenUntil.")))).toBe(true);
});

test("the daily limit: the notice with its reset time, Follow greyed", async ({ page }) => {
    const screen = await openFriends(page, "&friends=limit");
    await expect(screen.locator("[data-friends-limit]")).toContainText(/^Daily add limit reached — resets (tomorrow )?at /);
    await screen.locator("[data-friends-segment=suggested]").click();
    await expect(screen.locator("[data-friends-row='person-lena'] [data-friends-act=follow]")).toBeDisabled();
});

test("rate limited: Follow comes back with iOS's words", async ({ page }) => {
    const screen = await openFriends(page, "&friends=ratelimited");
    await screen.locator("[data-friends-segment=suggested]").click();
    await screen.locator("[data-friends-row='person-lena'] [data-friends-act=follow]").click();
    await expect(screen.locator("[data-friends-action=dismiss-error]")).toContainText("Too many tries. Wait a moment and try again.");
    await expect(screen.locator("[data-friends-row='person-lena'] [data-friends-act=follow]")).toBeVisible();
    await screen.locator("[data-friends-action=dismiss-error]").click();
    await expect(screen.locator("[data-friends-action=dismiss-error]")).toHaveCount(0);
});

test("can_add_people false: no username lookup or quota, Add still offered, a refusal says so", async ({ page }) => {
    const screen = await openFriends(page, "&friends=under13");
    await page.evaluate(() => null);
    await screen.locator("[data-friends-search]").fill("lena.o");
    await expect(screen.locator(".friends-empty-card")).toContainText("No matches");
    // No lookup: never the username line.
    await expect(screen.locator(".friends-empty-card")).not.toContainText("No one found");
    await screen.locator("[data-friends-search]").fill("");
    await screen.locator("[data-friends-segment=suggested]").click();
    await screen.locator("[data-friends-row='person-lena'] [data-friends-act=follow]").click();
    await expect(screen.locator("[data-friends-action=dismiss-error]")).toContainText("Couldn't follow them right now.");
    // A classmate inside their reach: Follow still goes.
    await screen.locator("[data-friends-row='person-priya'] [data-friends-act=follow]").click();
    await expect(screen.locator("[data-friends-row='person-priya']")).toHaveCount(0);
});

test("many requests: three, then See all 7", async ({ page }) => {
    const screen = await openFriends(page, "&friends=many");
    await expect(screen.locator("[data-friends-request]")).toHaveCount(3);
    await screen.locator("[data-friends-action=see-all]").click();
    await expect(screen.locator("[data-friends-request]")).toHaveCount(7);
});

test("empty and suggestions off", async ({ page }) => {
    let screen = await openFriends(page, "&friends=empty");
    await expect(page.locator("[data-friends-badge]")).toBeHidden();
    await expect(page.locator("[data-open-friends]")).toHaveAttribute("aria-label", "Add friends");
    await expect(screen.locator(".friends-empty-card")).toContainText("No friends yet");
    await expect(screen.locator(".friends-empty-card")).toContainText("Friends can message you without a request. Find people you know in Suggested.");
    await screen.locator("[data-friends-segment=suggested]").click();
    await expect(screen.locator(".friends-empty-card")).toContainText("No suggestions right now");
    screen = await openFriends(page, "&friends=nosuggest");
    await expect(screen.locator("[data-friends-segment]")).toHaveText(["Friends"]);
    await expect(page.locator("[data-quick-add]")).toBeHidden();
});

test("a failing first load says so and Try again recovers", async ({ page }) => {
    const screen = await openFriends(page, "&friends=fail");
    await expect(screen.locator(".friends-empty-card")).toContainText("Couldn't load your friends.");
    await screen.locator("[data-friends-action=retry]").click();
    await expect(screen.locator("[data-friends-action=open-list]")).toContainText("4 friends");
});

test("the friends list pages in more friends", async ({ page }) => {
    const screen = await openFriends(page, "&friends=paged");
    await expect(screen.locator("[data-friends-action=open-list]")).toContainText("12 friends");
    await screen.locator("[data-friends-action=open-list]").click();
    const list = page.locator("#friendsListScreen");
    await expect(list.locator(".friends-row")).toHaveCount(5);
    await expect.poll(async () => {
        await list.evaluate((element) => element.scrollTo(0, element.scrollHeight));
        return list.locator(".friends-row").count();
    }, { timeout: 10_000 }).toBe(12);
});

test("Friends off: no button, no strip, no profile button", async ({ page }) => {
    await openChats(page, "&friends=off");
    await expect(page.locator(".chat-list .chat-row").first()).toBeVisible();
    await expect(page.locator("[data-open-friends]")).toHaveCount(0);
    await expect(page.locator("[data-quick-add]")).toHaveCount(0);
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Classmates", exact: true }).click();
    await page.getByRole("dialog", { name: "Classmates", exact: true }).locator(".classmate-picker-row").first().click();
    await expect(profile(page).locator(".full-profile-card h3")).toBeVisible();
    await expect(page.locator("[data-friend-profile-act]")).toHaveCount(0);
    await expect(profile(page).locator(".detail-overflow-menu [role=menuitem]")).toHaveText(["Report", "Block"]);
});

// MARK: - Review fixes (web PR #64)

test("Add back always warns: an 18+ request missing from the list, from search and from the profile", async ({ page }) => {
    const screen = await openFriends(page, "&friends=adultlookup");
    await expect(screen.locator("[data-friends-request]")).toHaveCount(2);
    await screen.locator("[data-friends-search]").fill("max_k");
    const row = screen.locator("[data-friends-row='person-max']");
    await row.locator("[data-friends-act=follow-back]").click();
    await expect(sheet(page).locator("h2")).toHaveText("Do you know Max?");
    await expect(sheet(page)).toContainText("They're 18 or older. Are you sure you know them? Don't talk to strangers.");
    await expect(sheet(page)).toContainText("Valid can't check your contacts, and you and Max don't have friends in common.");
    await sheet(page).getByRole("button", { name: "Cancel" }).click();
    await row.locator("[data-friends-person]").click();
    await profile(page).locator("[data-friend-profile-act=accept]").click();
    await expect(sheet(page)).toContainText("They're 18 or older. Are you sure you know them? Don't talk to strangers.");
    await sheet(page).getByRole("button", { name: "Add back" }).click();
    await expect(profile(page).locator(".friend-profile-badge")).toHaveText("Friends");
});

test("Add back always warns: a college student's request missing from the list", async ({ page }) => {
    const screen = await openFriends(page, "&friends=adultlookup");
    await screen.locator("[data-friends-search]").fill("cole_u");
    await screen.locator("[data-friends-row='person-cole'] [data-friends-person]").click();
    await profile(page).locator("[data-friend-profile-act=accept]").click();
    await expect(sheet(page).locator("h2")).toHaveText("Do you know Cole?");
    await expect(sheet(page)).toContainText("They go to college. Are you sure you know them? Don't talk to strangers.");
    await sheet(page).getByRole("button", { name: "Cancel" }).click();
    await expect(profile(page).locator("[data-friend-profile-act=accept]")).toBeVisible();
});

test("a 404 username lookup: Add asks first, a refused Add is silent on the profile, no borrowed school", async ({ page }) => {
    const screen = await openFriends(page);
    await screen.locator("[data-friends-segment=suggested]").click();
    await screen.locator("[data-friends-row='person-kai'] [data-friends-person]").click();
    // A stranger with no school on their card: no school line (never the viewer's own).
    await expect(profile(page).locator(".full-profile-card h3")).toHaveText("Kai Turner");
    await expect(profile(page).locator(".profile-school-meta")).toHaveCount(0);
    await expect(profile(page)).not.toContainText("Westview High School");
    await profile(page).locator("[data-friend-profile-act=add]").click();
    await expect(sheet(page).locator("h2")).toHaveText("Do you know Kai?");
    await sheet(page).getByRole("button", { name: "Add" }).click();
    // 13+: the server's 404 leaves the button at Add and says nothing (AddPeopleModel.handle).
    await expect(profile(page).locator("[data-friend-profile-act=add]")).toHaveText("Add");
    await expect(profile(page).locator(".friend-profile-error")).toHaveCount(0);
    await page.locator("#backToClassmatesButton").click();
    // Suggested says nothing was sent (FriendsModel.add).
    await screen.locator("[data-friends-row='person-kai'] [data-friends-act=follow]").click();
    await expect(screen.locator("[data-friends-action=dismiss-error]")).toContainText("Couldn't follow them right now.");
});

test("a classmate's profile keeps the school line", async ({ page }) => {
    const screen = await openFriends(page);
    await screen.locator(".friends-sent [data-friends-person='classmate-4']").click();
    await expect(profile(page).locator(".profile-school-meta")).toContainText("Westview High School");
});

test("Block from a Friends row also takes them off the classmate directory", async ({ page }) => {
    const screen = await openFriends(page);
    await screen.locator("[data-friends-search]").fill("noah");
    await screen.locator("[data-friends-row='classmate-2'] [data-friends-act=more]").click();
    await page.locator("dialog.safety-action-sheet [data-sheet-action=block]").click();
    await sheet(page).getByRole("button", { name: "Block" }).click();
    await expect(screen.locator("[data-friends-row='classmate-2']")).toHaveCount(0);
    await screen.locator("[data-friends-action=close]").click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Classmates", exact: true }).click();
    const directory = page.getByRole("dialog", { name: "Classmates", exact: true });
    await expect(directory.locator(".classmate-picker-row").first()).toBeVisible();
    await expect(directory).not.toContainText("Noah Williams");
});

test("coming back to Chats never stacks a second Add friends button", async ({ page }) => {
    await openChats(page);
    for (let index = 0; index < 3; index++) {
        await page.getByRole("button", { name: "Profile", exact: true }).click();
        await page.getByRole("button", { name: "Chats", exact: true }).click();
    }
    await expect(page.locator("[data-open-friends]")).toHaveCount(1);
});

for (const colorScheme of ["light", "dark"]) test("Friends searches the whole eligible school with bounded results and retry in " + colorScheme, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 320, height: 684 });
    const screen = await openFriends(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.directoryReads = 0;
        DemoAPI.prototype.getBlockedUsers = async () => [{ user_id: "person-628" }];
        const read = DemoAPI.prototype.getClassmatesWithMetadata;
        DemoAPI.prototype.getClassmatesWithMetadata = async function (viewer, query, limit, options) {
            if (limit !== null) return read.call(this, viewer, query, limit, options);
            if (++window.directoryReads === 1) throw new TypeError("offline");
            const classmates = Array.from({ length: 630 }, (_, i) => ({
                user_id: "person-" + i, first_name: "Riley", last_name: i >= 628 ? "Northwood" : "Jordan",
            }));
            return { classmates, headers: new Headers({ "X-Classmates-Unlocked": "true" }) };
        };
    });
    const input = screen.locator("[data-friends-search]");
    await input.fill("Riley Jordan");
    await screen.getByRole("button", { name: "Try again" }).click({ timeout: 4000 });
    const rows = screen.locator(".friends-search-results [data-friends-row]");
    await expect(rows).toHaveCount(50);
    await screen.getByRole("button", { name: "Load more" }).click();
    await expect(rows).toHaveCount(100);
    await input.fill("Riley Northwood");
    await expect(rows).toHaveCount(1);
    await expect(rows).toHaveAttribute("data-friends-row", "person-629");
    expect(await rows.locator(".friends-name").evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    expect(await page.evaluate(() => window.directoryReads)).toBe(2);
    await page.screenshot({ path: info.outputPath("friends-directory-" + colorScheme + ".png"), scale: "css", animations: "disabled" });
});

test("Friends search does not read a locked school directory", async ({ page }) => {
    const screen = await openFriends(page, "&locked=1");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        window.directoryReads = 0;
        DemoAPI.prototype.getClassmatesWithMetadata = async () => { window.directoryReads++; return { classmates: [] }; };
    });
    await screen.locator("[data-friends-search]").fill("Nobody Here");
    await expect(screen.locator(".friends-empty-card")).toContainText("No matches");
    expect(await page.evaluate(() => window.directoryReads)).toBe(0);
});
