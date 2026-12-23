import { expect, test } from "@playwright/test";
import { modulePath, moduleRoute } from "./fixtures/app-modules.js";

// Match FriendsPagePreviewTests.swift, including the 2x render of the 393 × 852 window.
test.use({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 });

function person(name, username) {
    return {
        user_id: `preview-${username}`, name, first_name: name.split(" ")[0], last_name: "",
        username, profile_picture_url: null, school_name: "Lincoln High School",
    };
}

const added = [person("Deven Price", "devenp"), person("Ivy Moore", "ivym")];
const roster = [
    person("Maya Patel", "mayap"), person("Leo Garcia", "leog"),
    person("Sam Lee", "samlee"), person("Nia Scott", "nias"),
].map(friend => ({ ...friend, chat_id: `chat-${friend.user_id}` }));
const suggestions = [
    ["Riley Brooks", "rileyb", "contacts", "In your contacts", 4],
    ["Jordan Kim", "jkim", "contacts", "In your contacts", 0],
    ["Ava Chen", "avachen", "mutual", "", 7],
    ["Owen Diaz", "owend", "grade", "Your grade", 2],
    ["Zoe Hall", "zoeh", "school", "Classmate", 0],
    ["Eli Ward", "eliw", "school", "Classmate", 1],
].map(([name, username, reason, label, mutual_count]) => ({ ...person(name, username), reason, label, mutual_count }));

async function preview(page, incoming, friends) {
    const demo = modulePath("friends/demo.js");
    await page.route(moduleRoute("friends/demo.js"), route => {
        if (route.request().url().endsWith("?original")) return route.continue();
        return route.fulfill({ contentType: "text/javascript", body: `
            import { createDemo as original } from "${demo}?original";
            export function createDemo(api) {
                const demo = original(api);
                const { incoming, friends, suggestions } = ${JSON.stringify({ incoming, friends, suggestions })};
                return { async request(path, options) {
                    const url = new URL(path, location.origin).pathname;
                    if (url.endsWith("/people/requests")) return { can_add_people: true, incoming, outgoing: [] };
                    if (url.endsWith("/friends")) return { friends, total: friends.length, next_cursor: null };
                    if (url.endsWith("/friends/suggestions")) return { enabled: true, suggestions };
                    return demo.request(path, options);
                }};
            }` });
    });
    await page.goto("/app/?demo=1&signin=1&recap=off&tab=chats&friends=empty");
    // The preview has add requests alone; chat invitations have this place too (chat-requests.spec.js).
    await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const chats = DemoAPI.prototype.getChats;
        DemoAPI.prototype.getChats = function (...args) {
            this.chats = this.chats.filter(chat => chat.membership_status !== "invited");
            return chats.apply(this, args);
        };
    }, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.locator("[data-open-friends]").click();
    return page.locator("#friendsScreen");
}

for (const [state, incoming, friends] of [["regular", added, roster], ["nonew", [], roster], ["empty", [], []]]) {
    for (const theme of ["light", "dark"]) {
        test(`Friends matches iOS preview, ${state}, ${theme}`, async ({ page }, info) => {
            await page.emulateMedia({ colorScheme: theme });
            const screen = await preview(page, incoming, friends);
            const shown = friends.length ? suggestions.slice(0, 3) : suggestions;
            const button = name => screen.getByRole("button", { name, exact: true });
            await expect(screen.locator(".friends-name")).toHaveText([...incoming, ...shown, ...friends].map(p => p.name));
            await expect(screen.locator(".friends-requests")).toHaveCount(incoming.length ? 1 : 0);
            if (incoming.length) await expect(screen.getByRole("heading", { name: "Added you, 2" })).toBeVisible();
            for (const { name } of incoming) {
                await expect(button(`Remove ${name}`)).toHaveText("Remove");
                await expect(button(`Add back ${name}`)).toHaveText("Add back");
            }
            await expect(screen.getByRole("heading", { name: "Find friends" })).toBeVisible();
            for (const { name } of shown) {
                await expect(button(`Add ${name}`)).toHaveText("Add");
                await expect(button(`Hide ${name}`)).toBeEnabled();
            }
            await expect(screen.locator(".friends-inline")).toHaveCount(friends.length ? 1 : 0);
            if (friends.length) await expect(button("Friends · 4")).toBeVisible();
            for (const { name } of friends) await expect(button(`Chat with ${name}`)).toHaveText("Chat");
            const expand = button("See all 6");
            await expect(expand).toHaveCount(friends.length ? 1 : 0);
            await page.evaluate(() => document.fonts.ready);
            await page.screenshot({ path: info.outputPath(`friends-match-${state}-${theme}.png`), animations: "disabled" });
            if (friends.length) {
                await expand.click();
                await expect(screen.locator(".friends-name")).toHaveText([...incoming, ...suggestions, ...friends].map(p => p.name));
                await expect(expand).toHaveCount(0);
            }
        });
    }
}

test("a long roster stays searchable without mounting every loaded friend on return", async ({ page }) => {
    const friends = Array.from({ length: 321 }, (_, i) => person("Peer " + i, "friend" + i));
    const screen = await preview(page, [], friends);
    const search = screen.locator("[data-friends-search]");
    await expect(screen.locator("[data-friends-action=open-list]")).toContainText("Friends · 321");
    await search.fill("friend320");
    await expect(screen.locator("[data-friends-act=chat]")).toHaveCount(1);
    await search.clear();
    const rows = screen.locator(".friends-inline [data-friends-act=chat]");
    await expect(rows).toHaveCount(100, { timeout: 1100 });
    await expect.poll(async () => {
        await screen.evaluate(e => e.scrollTo(0, e.scrollHeight));
        return rows.count();
    }).toBe(321);
    await expect(rows.last()).toHaveAccessibleName("Chat with Peer 320");
});
