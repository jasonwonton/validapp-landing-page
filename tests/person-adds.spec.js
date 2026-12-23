// Add wherever a list shows a person (friends/rows.js; six7 ios PersonAddRow,
// StoryViewerChrome, StoryViewersSheet): Classmates, Contacts, a Story and who
// viewed it, who reacted, and the people found after sign-up. Made-up people.
import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

/** The demo with these people not friends yet (classmate-1 Maya, classmate-2 Noah). */
async function signIn(page, query = "", { strangers = ["classmate-1"], patch = null } = {}) {
    await page.addInitScript((ids) => {
        let server = null;
        Object.defineProperty(window, "__validFriendsDemo", {
            configurable: true, // a test that signs in twice: the last list counts
            get: () => server,
            set(state) { server = state; queueMicrotask(() => { for (const id of ids) state.friends.delete(id); }); },
        });
    }, strangers);
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    if (patch) await page.evaluate(patch, modulePath("demo-api.js"));
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator("#appView")).toBeVisible();
}

/** What the friends server was asked, by the last part of the path. */
const asked = (page, method, path) => page.evaluate(([method, path]) => (window.__validFriendsDemo?.requests || [])
    .filter((request) => request.method === method && new URL(request.path, location.origin).pathname.endsWith(path)).length, [method, path]);
const slot = (root, id) => root.locator(`[data-add-slot="${id}"]`);

async function openClassmates(page) {
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Classmates", exact: true }).click();
    const list = page.getByRole("dialog", { name: "Classmates", exact: true });
    await expect(list.locator(".classmate-directory-row")).toHaveCount(6);
    return list;
}

test("Classmates: Add on each person, and one read of the friends for every list", async ({ page }) => {
    await signIn(page);
    await expect(page.locator("[data-feed-detail='9001'] [data-reactors]")).toBeVisible();
    // Nothing about friends is asked for at start-up on behalf of these lists.
    expect(await asked(page, "GET", "/friends")).toBe(0);
    const list = await openClassmates(page);
    await expect(slot(list, "classmate-1").getByRole("button", { name: "Add Maya Chen" })).toBeVisible();
    await expect(slot(list, "classmate-2")).toHaveText("Friends");
    await expect(slot(list, "classmate-3").getByRole("button", { name: "Add back Ava Patel" })).toBeVisible();
    await expect(slot(list, "classmate-4")).toHaveText("Requested");
    await expect(slot(list, "classmate-4").getByRole("button")).toHaveCount(0);
    await slot(list, "classmate-1").getByRole("button").click();
    await expect(slot(list, "classmate-1")).toHaveText("Requested");
    expect(await asked(page, "POST", "/people/requests")).toBe(1);
    await expect(page.locator("#classmateProfileDialog")).toBeHidden();
    await list.getByRole("button", { name: "Close" }).click();
    // The next list knows already, and hears about the Add.
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    await page.locator("[data-feed-detail='9001'] [data-reactors]").click();
    const reactions = page.getByRole("dialog", { name: "Reactions", exact: true });
    await expect(slot(reactions, "classmate-1")).toHaveText("Requested");
    expect(await asked(page, "GET", "/friends")).toBe(1);
});

test("Classmates load as you scroll, each with Add", async ({ page }) => {
    await signIn(page, "", { patch: async (path) => {
        const { DemoAPI } = await import(path);
        const original = DemoAPI.prototype.getClassmatesWithMetadata;
        DemoAPI.prototype.getClassmatesWithMetadata = async function (...args) {
            const result = await original.apply(this, args);
            const more = Array.from({ length: 60 }, (_, index) => ({ user_id: `made-up-${index}`, first_name: `Person${index}`, last_name: "Demo", username: `demo${index}`, grade: "Junior" }));
            return { ...result, classmates: [...result.classmates, ...more] };
        };
    } });
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Classmates", exact: true }).click();
    const list = page.locator("#classmateDirectoryDialog");
    const rows = list.locator(".classmate-directory-row");
    await expect(rows).toHaveCount(50);
    await expect(list.getByRole("button", { name: "Load more" })).toHaveCount(0);
    await rows.last().scrollIntoViewIfNeeded();
    await expect(rows).toHaveCount(66);
    await expect(rows.last().getByRole("button", { name: /^Add Person/ })).toBeVisible();
});

test("until the friends are known there is no Add, only what is known already", async ({ page }) => {
    await signIn(page, "&friends=fail");
    const list = await openClassmates(page);
    await expect(slot(list, "classmate-3").getByRole("button", { name: "Add back Ava Patel" })).toBeVisible();
    await expect(slot(list, "classmate-4")).toHaveText("Requested");
    await expect(list.getByRole("button", { name: /^Add (?!back)/ })).toHaveCount(0);
    await expect(slot(list, "classmate-2")).toBeHidden();
});

test("an Add that didn't go says why and stays; today's last one greys the rest", async ({ page }) => {
    await signIn(page, "&friends=ratelimited");
    const list = await openClassmates(page);
    const add = slot(list, "classmate-1").getByRole("button", { name: "Add Maya Chen" });
    await add.click();
    await expect(list.locator(".add-notices")).toContainText("Too many tries.");
    await expect(add).toBeEnabled();

    await signIn(page, "&friends=limit");
    const again = await openClassmates(page);
    await slot(again, "classmate-1").getByRole("button").click();
    await expect(again.locator(".add-notices")).toContainText("Daily add limit reached");
    await expect(slot(again, "classmate-1").getByRole("button")).toBeDisabled();
    await expect(slot(again, "classmate-3").getByRole("button", { name: /^Add back/ })).toBeEnabled();
});

// Who reacted, on a post and on a chat message: somebody the viewer may not know.
const REACTORS = async (path) => {
    const { DemoAPI } = await import(path);
    const people = [["person-ben", "Ben", "Carter"], ["classmate-2", "Noah", "Williams"]].map(([user_id, first_name, last_name]) => ({
        user_id, first_name, last_name, reaction_type: "love", reacted_at: new Date(Date.now() - 60_000).toISOString(),
    }));
    DemoAPI.prototype.getFeedReactors = async () => structuredClone(people);
    DemoAPI.prototype.getChatMessageReactors = async () => structuredClone(people);
    const profile = DemoAPI.prototype.getProfile;
    DemoAPI.prototype.getProfile = async function (id) { return id === "person-ben" ? { user_id: id, first_name: "Ben", last_name: "Carter", username: "benc" } : profile.apply(this, arguments); };
};

for (const [place, query, open, dialog] of [
    ["a post", "", (page) => page.locator("[data-feed-detail='9001'] [data-reactors]").click(), ".reactor-list-dialog"],
    ["a chat message", "&tab=chats&chat=chat-noah", (page) => page.locator('[data-view-reactions="msg-n2"]').click(), "[data-chat-reactors-dialog]"],
]) test(`who reacted to ${place}: Add asks about somebody you may not know`, async ({ page }) => {
    await signIn(page, query, { patch: REACTORS });
    await open(page);
    const list = page.locator(dialog);
    const ben = slot(list, "person-ben");
    await expect(slot(list, "classmate-2")).toHaveText("Friends");
    await ben.getByRole("button", { name: "Add Ben Carter" }).click();
    const question = page.getByRole("dialog", { name: "Do you know Ben?" });
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(ben.getByRole("button", { name: "Add Ben Carter" })).toBeEnabled();
    expect(await asked(page, "POST", "/people/requests")).toBe(0);
    await ben.getByRole("button").click();
    await question.getByRole("button", { name: "Add", exact: true }).click();
    await expect(ben).toHaveText("Requested");
    await expect(list).toBeVisible();
});

// Noah's Story comes from Ben instead, whose Add asks first.
const BENS_STORY = async (path) => {
    const { DemoAPI } = await import(path);
    const stories = DemoAPI.prototype.getStories;
    DemoAPI.prototype.getStories = async function () {
        const feed = await stories.call(this);
        for (const author of feed.authors) if (author.user_id === "classmate-2") Object.assign(author, { user_id: "person-ben", first_name: "Ben", last_name: "Carter", username: "benc" });
        return feed;
    };
};

test("a Story from somebody who isn't a friend: a small Add, and the Story waits while it asks", async ({ page }) => {
    await signIn(page, "&stories=1", { patch: BENS_STORY });
    await page.getByRole("button", { name: "Ben Carter's Story" }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    const ben = slot(viewer, "person-ben");
    await ben.getByRole("button", { name: "Add Ben Carter" }).click();
    const question = page.getByRole("dialog", { name: "Do you know Ben?" });
    await expect(question).toBeVisible();
    // A photo Story lasts five seconds, and his is the last one.
    await page.waitForTimeout(6_500);
    await expect(viewer).toBeVisible();
    await question.getByRole("button", { name: "Add", exact: true }).click();
    await expect(ben).toHaveText("Requested");
    await expect(viewer).toBeHidden({ timeout: 8_000 });
});

test("a friend's Story has no Add, and neither has one once today's adds are used up", async ({ page }) => {
    await signIn(page, "&stories=1", { strangers: [] });
    await page.getByRole("button", { name: "Noah Williams's Story" }).click();
    const viewer = page.getByRole("dialog", { name: "Story viewer" });
    await expect.poll(() => asked(page, "GET", "/friends")).toBe(1);
    await page.waitForTimeout(400);
    await expect(slot(viewer, "classmate-2")).toBeHidden();

    await signIn(page, "&stories=1&friends=limit", { patch: BENS_STORY });
    await page.getByRole("button", { name: "Ben Carter's Story" }).click();
    await slot(viewer, "person-ben").getByRole("button").click();
    await page.getByRole("dialog", { name: "Do you know Ben?" }).getByRole("button", { name: "Add", exact: true }).click();
    await expect(slot(viewer, "person-ben")).toBeHidden();
});

test("who viewed your Story: Add in the chat bubble's place, and Chat in their …", async ({ page }) => {
    await signIn(page, "&stories=1", { strangers: ["classmate-2"] });
    await page.getByRole("button", { name: "Open Your Story", exact: true }).click();
    await page.getByRole("dialog", { name: "Story viewer" }).locator("[data-story-viewers]").click();
    const viewers = page.getByRole("dialog", { name: "Story viewers" });
    await expect(slot(viewers, "classmate-2").getByRole("button", { name: "Add Noah Williams" })).toBeVisible();
    await expect(viewers.getByRole("button", { name: "Chat with Noah Williams" })).toBeHidden();
    await viewers.getByRole("button", { name: "More for Noah Williams" }).click();
    const more = page.locator("dialog.story-options-sheet");
    await expect(more.getByRole("button").first()).toHaveText("Chat");
    await more.getByRole("button", { name: "Chat", exact: true }).click();
    await expect(page.locator('[data-chat-screen="room"]')).toContainText("Noah");
});

test("Contacts opens on who is on Valid, and Add on a contact asks nothing", async ({ page }) => {
    await signIn(page, "&webcontacts=iphone-on", { strangers: [] });
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#findContactsButton").click();
    const screen = page.getByRole("dialog", { name: "Contacts" });
    await expect(screen.getByRole("tab").first()).toHaveText(/^On Valid/);
    await expect(screen.getByRole("tab", { name: /^On Valid/ })).toHaveAttribute("aria-selected", "true");
    // Lena is at another school, so anywhere but here her Add asks first.
    await slot(screen, "person-lena").getByRole("button", { name: "Add Lena Ortiz" }).click();
    await expect(slot(screen, "person-lena")).toHaveText("Requested");
    expect(await asked(page, "GET", "/people/lookup")).toBe(0);
    await expect(slot(screen, "classmate-2")).toHaveText("Friends");
});

test("Contacts opens on Not on Valid when nobody there is on Valid", async ({ page }) => {
    await signIn(page, "&webcontacts=iphone-on", { patch: async (path) => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.getAllContacts = DemoAPI.prototype.getContacts = async () => [{ phone_number: "a".repeat(64), name: "Theo Demo", is_six7_user: false, user_id: null }];
    } });
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#findContactsButton").click();
    const screen = page.getByRole("dialog", { name: "Contacts" });
    await expect(screen).toContainText("Theo Demo");
    await expect(screen.getByRole("tab", { name: /^Not on Valid/ })).toHaveAttribute("aria-selected", "true");
});

test("after sign-up: Add on the friends and on the classmates found", async ({ page }) => {
    await signIn(page, "&postauth=1", { patch: async (path) => {
        const { DemoAPI } = await import(path);
        DemoAPI.prototype.getAllContacts = DemoAPI.prototype.getContacts = async () => [
            { phone_number: "a".repeat(64), name: "Lena Ortiz", is_six7_user: true, user_id: "person-lena", school_name: "Northfield High School", recommendation_strength: 1 },
        ];
    } });
    const list = page.locator("#friendsClassmatesDialog");
    await expect(slot(list, "person-lena").getByRole("button", { name: "Add Lena Ortiz" })).toBeVisible();
    const maya = slot(list, "classmate-1");
    await maya.getByRole("button", { name: "Add Maya Chen" }).click();
    await expect(maya).toHaveText("Requested");
    // A contact is known already: no card is read and nothing is asked.
    const read = await asked(page, "GET", "/people/lookup");
    await slot(list, "person-lena").getByRole("button").click();
    await expect(slot(list, "person-lena")).toHaveText("Requested");
    expect(await asked(page, "GET", "/people/lookup")).toBe(read);
});
