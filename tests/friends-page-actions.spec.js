import { expect, test } from "@playwright/test";
import { modulePath, moduleRoute } from "./fixtures/app-modules.js";

// The one Friends page (FriendsView.swift): what each button does and says
// when it fails, every way in, and where Back returns to. Made-up people.
const person = (name, username, more = {}) => ({
    user_id: `demo-${username}`, name, first_name: name.split(" ")[0], last_name: name.split(" ")[1] || "",
    username, profile_picture_url: null, school_name: "Lincoln High School", ...more,
});
const incoming = [person("Deven Price", "devenp"), person("Ivy Moore", "ivym")];
// The first four, and the suggestions, are the approved design's people.
const roster = [["Maya Patel", "mayap"], ["Leo Garcia", "leog"], ["Sam Lee", "samlee"], ["Nia Scott", "nias"], ["Omar Reed", "omarr"], ["Tess Young", "tessy"], ["Cole Hart", "coleh"], ["June Park", "junep"]]
    .map(([name, username]) => person(name, username, { chat_id: `chat-${username}` }));
const suggestions = [["Riley Brooks", "rileyb", 4], ["Jordan Kim", "jkim", 0], ["Ava Chen", "avachen", 7], ["Owen Diaz", "owend", 2], ["Zoe Hall", "zoeh", 0], ["Eli Ward", "eliw", 1]]
    .map(([name, username, mutual_count]) => person(name, username, { reason: "contacts", label: "In your contacts", mutual_count }));

/** The demo with these people; `window.friendsFail[name] = status` fails that action. */
async function serve(page, data = {}) {
    const demo = modulePath("friends/demo.js");
    const people = { incoming, friends: roster, suggestions, outgoing: [], pageSize: 100, ...data };
    await page.route(moduleRoute("friends/demo.js"), (route) => {
        if (route.request().url().endsWith("?original")) return route.continue();
        return route.fulfill({ contentType: "text/javascript", body: `
            import { createDemo as original } from "${demo}?original";
            const s = window.friendsServer = ${JSON.stringify(people)};
            const fails = window.friendsFail = {};
            window.friendsCalls = [];
            const check = (name) => {
                window.friendsCalls.push(name);
                if (fails[name]) throw Object.assign(new Error("Request failed"), { status: fails[name] });
            };
            const take = (list, id) => { const at = s[list].findIndex((one) => one.user_id === id); return at < 0 ? null : s[list].splice(at, 1)[0]; };
            const befriend = (id) => { const friend = { ...take("incoming", id), chat_id: "chat-" + id }; s.friends.unshift(friend); return { relation: "added", chat_id: friend.chat_id }; };
            export function createDemo(api) {
                const demo = original(api);
                return { async request(path, options = {}) {
                    await new Promise((resolve) => setTimeout(resolve, 40));
                    const url = new URL(path, location.origin), method = options.method || "GET";
                    const route = url.pathname.split("/").slice(url.pathname.split("/").indexOf("users") + 2);
                    const [a, b, c, d] = route;
                    if (a === "people" && b === "requests") {
                        if (method === "GET") return { can_add_people: true, incoming: s.incoming, outgoing: s.outgoing };
                        if (d === "accept") { check("accept"); return befriend(c); }
                        if (d === "ignore") { check("ignore"); take("incoming", c); return null; }
                        if (method === "POST") {
                            check("add");
                            const id = JSON.parse(options.body).user_id;
                            s.outgoing.unshift(take("suggestions", id));
                            return { relation: "requested", relationship: "requested", chat_id: null, request_messages: null };
                        }
                    }
                    if (a === "friends" && b === "suggestions") {
                        if (method === "GET") return { enabled: true, suggestions: s.suggestions };
                        check("dismiss"); take("suggestions", c); return null;
                    }
                    if (a === "friends" && b && method === "DELETE") { check("unfriend"); take("friends", b); return null; }
                    if (a === "friends") {
                        const from = Number(url.searchParams.get("cursor") || 0);
                        if (from) check("page");
                        const next = from + s.pageSize;
                        return { friends: s.friends.slice(from, next), total: s.friends.length, next_cursor: next < s.friends.length ? String(next) : null };
                    }
                    return demo.request(path, options);
                }};
            }` });
    });
}

async function signIn(page, query = "", setup = null) {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await setup?.();
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
}

// Chat invitations have the top of the page too (chat-requests.spec.js); here, only add requests.
const noInvitations = (page) => page.evaluate(async (path) => {
    const { DemoAPI } = await import(path);
    const chats = DemoAPI.prototype.getChats;
    DemoAPI.prototype.getChats = function (...args) {
        this.chats = this.chats.filter((chat) => chat.membership_status !== "invited");
        return chats.apply(this, args);
    };
}, modulePath("demo-api.js"));

async function openFriends(page, data) {
    await serve(page, data);
    await signIn(page, "&tab=chats", () => noInvitations(page));
    await page.locator("[data-open-friends]").click();
    await expect(friends(page).locator(".friends-inline")).toBeVisible();
    return friends(page);
}

const friends = (page) => page.locator("#friendsScreen");
const fail = (page, name, status = 500) => page.evaluate(([key, value]) => { window.friendsFail[key] = value; }, [name, status]);
const names = (screen, section) => screen.locator(`${section} .friends-name`);
const error = (screen) => screen.locator(".friends-error");
const top = (locator) => locator.evaluate((element) => Math.round(element.getBoundingClientRect().top));
const still = (screen) => screen.evaluate((element) => Promise.allSettled(element.getAnimations().map((animation) => animation.finished)));

for (const width of [412, 320]) for (const theme of ["light", "dark"]) {
    test(`the page's sections, sizes and touch areas at ${width} in ${theme}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height: 892 });
        await page.emulateMedia({ colorScheme: theme });
        const screen = await openFriends(page, { friends: roster.slice(0, 4), outgoing: [person("Kai West", "kaiw")] });
        await still(screen);
        await expect(screen.locator("h2")).toHaveText(["Added you2", "Find friends", "Friends · 4", "Sent requests1"]);
        await expect(screen.getByRole("tablist")).toHaveCount(0);
        const outline = theme === "light" ? "rgb(0, 0, 0)" : "rgb(110, 148, 150)";
        for (const card of [".friends-request", ".friends-suggestion", ".friends-inline .friends-row"]) {
            await expect(screen.locator(card).first()).toHaveCSS("border-top-width", "3px");
            await expect(screen.locator(card).first()).toHaveCSS("border-top-color", outline);
        }
        await expect(screen.locator(".friends-pill-follow").first()).toHaveCSS("border-top-color", "rgb(0, 0, 0)");
        await expect(screen.locator(".friends-decision-remove").first()).toHaveCSS("background-color", theme === "light" ? "rgb(255, 59, 48)" : "rgb(255, 122, 120)");
        // Every control has 44 px to touch, and nothing spills sideways.
        const small = await screen.locator(".friends-content button:not([data-friends-person])").evaluateAll((buttons) =>
            buttons.filter((button) => button.offsetHeight < 44 || button.offsetWidth < 44).map((button) => button.outerHTML.slice(0, 90)));
        expect(small).toEqual([]);
        expect(await screen.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
        if (width === 412) {
            expect(await screen.locator(".friends-suggestion").first().evaluate((element) => element.offsetHeight)).toBe(70);
            expect(await screen.locator(".friends-inline .friends-row").first().evaluate((element) => element.offsetHeight)).toBe(70);
            expect(await screen.locator(".friends-request").first().evaluate((element) => element.offsetHeight)).toBe(134);
        }
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: info.outputPath(`friends-with-adds-${width}-${theme}.png`), scale: "css", animations: "disabled" });
        await screen.locator(".friends-suggestions").evaluate((element) => element.scrollIntoView());
        await page.screenshot({ path: info.outputPath(`friends-your-friends-${width}-${theme}.png`), scale: "css", animations: "disabled" });
        await screen.locator("[data-friends-search]").fill("ma");
        await expect(screen.locator(".friends-search-results .friends-found").first()).toBeVisible();
        await page.screenshot({ path: info.outputPath(`friends-search-${width}-${theme}.png`), scale: "css", animations: "disabled" });
    });
}

test("Add back moves them to the top of Friends; when it fails the row stays and says so", async ({ page }) => {
    const screen = await openFriends(page);
    const row = screen.locator("[data-friends-request=demo-devenp]");
    await fail(page, "accept");
    await row.getByRole("button", { name: "Add back Deven Price" }).click();
    await expect(error(screen)).toBeVisible();
    await expect(row.getByRole("button", { name: "Add back Deven Price" })).toBeEnabled();
    await expect(screen.locator(".friends-count-badge")).toHaveText("2");
    await error(screen).click();
    await expect(error(screen)).toHaveCount(0);
    await fail(page, "accept", 0);
    await row.getByRole("button", { name: "Add back Deven Price" }).click();
    await expect(row).toHaveCount(0);
    await expect(screen.locator(".friends-count-badge")).toHaveText("1");
    await expect(names(screen, ".friends-inline").first()).toHaveText("Deven Price");
    await expect(screen.locator(".friends-inline h2")).toHaveText("Friends · 9");
});

test("Remove asks first; a failed Remove brings the row back", async ({ page }) => {
    const screen = await openFriends(page);
    const sheet = page.locator("dialog.ui-sheet[open]");
    const remove = screen.getByRole("button", { name: "Remove Ivy Moore" });
    await remove.click();
    await expect(sheet).toContainText("Remove Ivy Moore?");
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(remove).toBeVisible();
    await fail(page, "ignore");
    await remove.click();
    await sheet.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(error(screen)).toBeVisible();
    await expect(remove).toBeVisible();
    await fail(page, "ignore", 0);
    await remove.click();
    await sheet.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(remove).toHaveCount(0);
    await expect(names(screen, ".friends-requests")).toHaveText(["Deven Price"]);
});

test("Add and the X: the next person fills in, and a failure puts the row back", async ({ page }) => {
    const screen = await openFriends(page);
    const shown = names(screen, ".friends-suggestions");
    await expect(shown).toHaveText(["Riley Brooks", "Jordan Kim", "Ava Chen"]);
    await fail(page, "add");
    await screen.getByRole("button", { name: "Add Riley Brooks" }).click();
    await expect(error(screen)).toBeVisible();
    await expect(shown).toHaveText(["Riley Brooks", "Jordan Kim", "Ava Chen"]);
    await fail(page, "add", 0);
    await screen.getByRole("button", { name: "Add Riley Brooks" }).click();
    await expect(error(screen)).toHaveCount(0);
    await expect(shown).toHaveText(["Jordan Kim", "Ava Chen", "Owen Diaz"]);
    await expect(names(screen, ".friends-sent")).toHaveText(["Riley Brooks"]);
    await expect(screen.locator(".friends-sent")).toContainText("Requested");
    await fail(page, "dismiss", 400);
    await screen.getByRole("button", { name: "Hide Jordan Kim" }).click();
    await expect(error(screen)).toContainText("Couldn't hide that. Try again.");
    await expect(shown.first()).toHaveText("Jordan Kim");
    await fail(page, "dismiss", 0);
    await screen.getByRole("button", { name: "Hide Jordan Kim" }).click();
    await expect(shown).toHaveText(["Ava Chen", "Owen Diaz", "Zoe Hall"]);
    await expect(screen.getByRole("button", { name: "See all 4" })).toBeVisible();
});

test("… on a friend: a failed Remove friend keeps them", async ({ page }) => {
    const screen = await openFriends(page);
    const sheet = page.locator("dialog.ui-sheet[open]");
    await fail(page, "unfriend", 400);
    await screen.getByRole("button", { name: "More for Maya Patel" }).click();
    await sheet.getByRole("button", { name: "Remove friend" }).click();
    await sheet.getByRole("button", { name: "Remove friend" }).click();
    await expect(error(screen)).toContainText("Couldn't unfriend. Try again.");
    await expect(names(screen, ".friends-inline").first()).toHaveText("Maya Patel");
    await expect(screen.locator(".friends-inline h2")).toHaveText("Friends · 8");
});

test("friends load as the end comes near; a failed page asks to try again", async ({ page }) => {
    const many = Array.from({ length: 9 }, (_, index) => person(`Peer ${index}`, `peer${index}`));
    const screen = await openFriends(page, { incoming: [], suggestions: [], friends: many, pageSize: 6 });
    // The first page fits, so the next is asked for at once.
    await expect(names(screen, ".friends-inline")).toHaveCount(9);
    await page.evaluate(() => { window.friendsServer.friends.push(...Array.from({ length: 9 }, (_, index) => ({ ...window.friendsServer.friends[0], user_id: `demo-more${index}`, name: `More ${index}`, first_name: `More ${index}`, last_name: "" }))); });
    await screen.getByRole("button", { name: "Back", exact: true }).click();
    await fail(page, "page");
    await page.locator("[data-open-friends]").click();
    const again = screen.getByRole("button", { name: "Couldn't load more friends. Try again" });
    await again.scrollIntoViewIfNeeded();
    await expect(again).toBeVisible();
    const asked = await page.evaluate(() => window.friendsCalls.length);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.friendsCalls.length)).toBe(asked);
    await fail(page, "page", 0);
    await again.click();
    await expect.poll(async () => {
        await screen.evaluate((element) => element.scrollTo(0, element.scrollHeight));
        return names(screen, ".friends-inline").count();
    }).toBe(18);
    await expect(again).toHaveCount(0);
});

test("Clear search empties the field and brings the page back, with what contacts/ drew", async ({ page }) => {
    const screen = await openFriends(page);
    const input = screen.locator("[data-friends-search]");
    const clear = screen.getByRole("button", { name: "Clear search" });
    await expect(clear).toBeHidden();
    // The contacts row's place: between Added you and Find friends (contacts/row.js).
    const slot = screen.locator("[data-friends-contacts]");
    await expect(slot.getByRole("button", { name: /Find your friends/ })).toBeVisible();
    await slot.evaluate((element) => { element.innerHTML = "<p>row</p>"; });
    await screen.getByRole("button", { name: "Add back Deven Price" }).click();
    await expect(screen.locator("[data-friends-request]")).toHaveCount(1);
    await expect(slot).toHaveText("row");
    expect(await slot.evaluate((element) => [element.previousElementSibling.className, element.nextElementSibling.className].map((name) => name.split(" ").pop()))).toEqual(["friends-requests", "friends-suggestions"]);
    await input.fill("maya");
    await expect(slot).toHaveCount(0);
    await clear.click();
    await expect(input).toHaveValue("");
    await expect(input).toBeFocused();
    await expect(clear).toBeHidden();
    await expect(slot).toHaveText("row");
    await expect(names(screen, ".friends-suggestions")).toHaveCount(3);
});

test("your profile's Friends lands on Friends · 8, and Back returns to your profile", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 640 });
    await serve(page);
    await signIn(page, "", () => page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        const config = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function () { return { ...await config.call(this), profile_redesign_enabled: true }; };
    }, modulePath("demo-api.js")));
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("[data-profile-friends]").click();
    const screen = friends(page);
    await expect(screen.locator(".friends-suggestions")).toBeAttached();
    await still(screen);
    const search = await screen.locator(".friends-search").evaluate((element) => element.getBoundingClientRect().bottom);
    await expect.poll(async () => await top(screen.locator(".friends-inline h2")) - search).toBeGreaterThanOrEqual(0);
    expect(await top(screen.locator(".friends-inline h2")) - search).toBeLessThan(40);
    await expect(names(screen, ".friends-inline").first()).toBeInViewport();
    await screen.getByRole("button", { name: "Back", exact: true }).click();
    await expect(screen).toBeHidden();
    await expect(page.locator("[data-profile-friends]")).toBeVisible();
    // From Chats it opens at the top again.
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    await page.locator("[data-open-friends]").click();
    await expect(screen.locator(".friends-requests")).toBeInViewport();
    expect(await screen.evaluate((element) => element.scrollTop)).toBe(0);
});

test("a friend's Chat opens over the page: Back returns to the same place", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    const screen = await openFriends(page, { friends: roster.map((friend, index) => index === 6 ? { ...friend, chat_id: "chat-noah" } : friend) });
    const chat = screen.getByRole("button", { name: "Chat with Cole Hart" });
    await chat.scrollIntoViewIfNeeded();
    const place = await screen.evaluate((element) => element.scrollTop);
    expect(place).toBeGreaterThan(200);
    await chat.click();
    const room = page.locator(".chat-room-screen");
    await expect(room).toBeVisible();
    await expect(screen).toBeHidden();
    await room.getByRole("button", { name: "Back to Friends" }).click();
    await expect(screen).toBeVisible();
    await expect(chat).toBeInViewport();
    expect(Math.abs(await screen.evaluate((element) => element.scrollTop) - place)).toBeLessThan(3);
    // The browser's own Back does the same, then leaves Friends for Chats.
    await chat.click();
    await expect(room).toBeVisible();
    await page.goBack();
    await expect(chat).toBeInViewport();
    await screen.getByRole("button", { name: "Back", exact: true }).click();
    await expect(screen).toBeHidden();
    await expect(page.locator(".chat-page-header")).toBeVisible();
    await expect(room).toBeHidden();
});

test("a profile opened from the page comes back to the same place", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    const screen = await openFriends(page);
    const row = screen.locator("[data-friends-person=demo-junep]");
    await row.scrollIntoViewIfNeeded();
    const place = await screen.evaluate((element) => element.scrollTop);
    await row.click();
    await expect(page.locator("#classmateProfileDialog")).toBeVisible();
    await page.goBack();
    await expect(page.locator("#classmateProfileDialog")).toBeHidden();
    await expect(row).toBeInViewport();
    expect(Math.abs(await screen.evaluate((element) => element.scrollTop) - place)).toBeLessThan(3);
});

test("a new friend in Notifications without a chat opens the page at the top, and Back returns to Notifications", async ({ page }) => {
    await serve(page);
    const activity = modulePath("activity/demo.js");
    await page.route(moduleRoute("activity/demo.js"), (route) => {
        if (route.request().url().endsWith("?original")) return route.continue();
        return route.fulfill({ contentType: "text/javascript", body: `
            export * from "${activity}?original";
            import { createDemo as original } from "${activity}?original";
            export function createDemo(...args) {
                const demo = original(...args);
                return { ...demo, async request(path, options) {
                    const answer = await demo.request(path, options);
                    return answer?.friends ? { ...answer, friends: answer.friends.map((friend) => ({ ...friend, chat_id: null })) } : answer;
                }};
            }` });
    });
    await signIn(page, "&tab=chats");
    await page.locator("[data-open-notifications]").click();
    const bell = page.getByRole("dialog", { name: "Notifications" });
    await bell.locator("[data-activity-row]").filter({ hasText: "are now friends" }).first().click();
    const screen = friends(page);
    await expect(screen.locator(".friends-requests")).toBeInViewport();
    await expect(bell).toBeHidden();
    await screen.getByRole("button", { name: "Back", exact: true }).click();
    await expect(screen).toBeHidden();
    await expect(bell).toBeVisible();
});

test("a Chat that can't open says so on the page", async ({ page }) => {
    const screen = await openFriends(page, { friends: [person("Maya Patel", "mayap"), ...roster.slice(1)] });
    await page.evaluate(async (path) => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.createChat = async () => { throw Object.assign(new Error("Request failed"), { status: 400 }); };
    }, modulePath("demo-api.js"));
    await screen.getByRole("button", { name: "Chat with Maya Patel" }).click();
    await expect(error(screen)).toContainText("Couldn't open the chat. Try again.");
    await expect(screen.getByRole("button", { name: "Chat with Maya Patel" })).toBeEnabled();
});

test("a verified school email shows after a request's name, only when the server shows badges", async ({ page }) => {
    await serve(page, { incoming: [{ ...incoming[0], school_email_verified: true }, incoming[1]] });
    await signIn(page, "&tab=chats&schoolemail=verified");
    await page.locator("[data-open-friends]").click();
    const row = (id) => friends(page).locator(`[data-friends-request=${id}]`);
    await expect(row("demo-devenp").getByRole("img", { name: "School email verified" })).toBeVisible();
    await expect(row("demo-ivym").getByRole("img", { name: "School email verified" })).toHaveCount(0);
    await signIn(page, "&tab=chats");
    await page.locator("[data-open-friends]").click();
    await expect(row("demo-devenp")).toBeVisible();
    await expect(friends(page).getByRole("img", { name: "School email verified" })).toHaveCount(0);
});
