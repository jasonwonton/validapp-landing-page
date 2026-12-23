import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// For You profile setup, Follow, the follow lists and Edit profile on the
// localhost demo (app/for-you/demo.js + setup-demo.js). Words are the
// iPhone's, word for word.

const PHOTO = "tests/fixtures/for-you/photo1.jpg";

async function signIn(page, query, config = null) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    if (config) {
        await page.evaluate(async ({ demoModule, extra }) => {
            const { DemoAPI } = await import(demoModule);
            const getConfig = DemoAPI.prototype.getConfig;
            DemoAPI.prototype.getConfig = async function (...args) { return Object.assign(await getConfig.apply(this, args), extra); };
        }, { demoModule: modulePath("demo-api.js"), extra: config });
    }
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

const debug = (page) => page.evaluate(() => window.__validForYou.debug());
const currentId = async (page) => (await debug(page)).current;
const pageOf = (page, id) => page.locator(`[data-fy-page="${id}"]`);
const setup = (page) => page.locator("dialog[data-for-you-setup][open]");
const requestsTo = async (page, test) => (await debug(page)).requests.filter(test);
const noAutoCreate = async (page) => expect((await debug(page)).requests.some((request) => request.path.includes("for-you-profiles/auto"))).toBe(false);

async function followFromRail(page) {
    const id = await currentId(page);
    await pageOf(page, id).locator("[data-fy-action=follow]").click();
    return id;
}

test("Follow with no For You profile: setup prefilled from the main profile, Create, then the follow goes through", async ({ page }) => {
    await signIn(page, "foryou=noprofile");
    const id = await followFromRail(page);
    const sheet = setup(page);
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("heading", { name: "Your For You profile" })).toBeVisible();
    await expect(sheet.getByText("Main profile")).toBeVisible();
    await expect(sheet.getByText("· posts and followers")).toBeVisible();
    await expect(sheet.locator("[data-setup-input=handle]")).toHaveValue("jules");
    await expect(sheet.locator("[data-setup-input=bio]")).toHaveValue("Trying to make senior year unforgettable ✨");
    await expect(sheet.getByText("Your main photo · people who see this profile see it")).toBeVisible();
    // The main photo is reviewed before Create: Use this photo is chosen once it loads.
    await expect(sheet.getByRole("button", { name: "Use this photo" })).toHaveAttribute("aria-pressed", "true");
    await expect(sheet.getByText("Your profiles share one login.")).toBeVisible();
    await expect(sheet.getByText("Your profile is private.")).toHaveCount(0);
    await expect(sheet.getByText("For your safety, don't put your age")).toBeVisible();
    await sheet.getByRole("button", { name: "Why separate?" }).click();
    await expect(page.getByRole("heading", { name: "Why For You profiles are separate" })).toBeVisible();
    await page.getByRole("button", { name: "Got it" }).click();
    await sheet.getByRole("button", { name: "Create @jules" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(pageOf(page, id).locator("[data-fy-action=follow]")).toHaveCount(0);
    const state = await debug(page);
    const create = state.requests.find((request) => request.method === "POST" && request.path.endsWith("/posting-identities"));
    expect(create.body).toMatchObject({ username: "jules", bio: "Trying to make senior year unforgettable ✨" });
    expect(create.body.client_request_id).toMatch(/^[0-9a-f-]{36}$/);
    const select = state.requests.find((request) => request.method === "PUT" && request.path.endsWith("/for-you-profile-selection"));
    const made = state.identities[0];
    expect(select.body).toEqual({ identity_id: made.id });
    const follow = state.requests.find((request) => request.method === "PUT" && request.path.endsWith("/follow"));
    expect(follow.body).toEqual({ follower_identity_id: made.id, source_post_id: id });
    // The reviewed main photo goes up as the new profile's first photo: a re-encoded JPEG, only if it has none.
    await expect.poll(async () => (await debug(page)).uploads.length).toBe(1);
    expect((await debug(page)).uploads[0]).toMatchObject({ identityId: made.id, onlyIfAbsent: true, type: "image/jpeg" });
    await noAutoCreate(page);
});

test("handle taken: the server's words in the card, nothing kept, and another handle works", async ({ page }) => {
    await signIn(page, "foryou=noprofile&fysetup=taken");
    await followFromRail(page);
    const sheet = setup(page);
    await sheet.getByRole("button", { name: "No photo" }).click();
    await sheet.getByRole("button", { name: "Create @jules" }).click();
    await expect(sheet.getByRole("alert")).toHaveText("That username is already taken.");
    await expect(sheet.getByText("Your request is saved.")).toHaveCount(0);
    await sheet.locator("[data-setup-input=handle]").fill("Jules.New");
    await sheet.getByRole("button", { name: "Create @jules.new" }).click();
    await expect(sheet).toHaveCount(0);
    expect((await debug(page)).identities.map((item) => item.username)).toEqual(["jules.new"]);
});

test("invalid handle: the iPhone's rule and line, and no request", async ({ page }) => {
    await signIn(page, "foryou=noprofile");
    await followFromRail(page);
    const sheet = setup(page);
    const handle = sheet.locator("[data-setup-input=handle]");
    await handle.fill("");
    await expect(sheet.getByRole("button", { name: "Create your profile" })).toBeDisabled();
    for (const bad of ["ab", "a..b", "jules!"]) {
        await handle.fill(bad);
        await sheet.locator("[data-setup=create]").click();
        await expect(sheet.getByRole("alert")).toHaveText("Use 3–30 letters, numbers or underscores, with periods between characters.");
    }
    expect(await requestsTo(page, (request) => request.method === "POST" && request.path.endsWith("/posting-identities"))).toEqual([]);
});

test("a chosen photo: the circle crop, then uploaded as a JPEG; a failed upload never blocks Create", async ({ page }) => {
    await signIn(page, "foryou=noprofile&fysetup=photofail");
    const id = await followFromRail(page);
    const sheet = setup(page);
    await sheet.locator("[data-setup-file]").setInputFiles(PHOTO);
    await expect(page.getByRole("heading", { name: "Choose your profile photo" })).toBeVisible();
    await expect(page.getByText("Pinch to zoom and drag to frame your photo.")).toBeVisible();
    await page.getByRole("button", { name: "Use photo" }).click();
    // The crop's JPEG is made on the main thread: slow under load.
    await expect(sheet.getByRole("button", { name: "Choose another" })).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });
    await sheet.getByRole("button", { name: "Create @jules" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(pageOf(page, id).locator("[data-fy-action=follow]")).toHaveCount(0);
    // Three tries in the background (2 s and 4 s apart), then it stops.
    await expect.poll(async () => (await debug(page)).uploads.length, { timeout: 12_000 }).toBe(3);
    expect((await debug(page)).uploads.every((upload) => upload.type === "image/jpeg" && upload.onlyIfAbsent)).toBe(true);
});

test("a file that isn't a photo says so in the card", async ({ page }) => {
    await signIn(page, "foryou=noprofile");
    await followFromRail(page);
    const sheet = setup(page);
    await sheet.locator("[data-setup-file]").setInputFiles({ name: "notes.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a photo") });
    await expect(sheet.getByRole("alert")).toHaveText("Couldn't read that photo. Choose another one.");
});

test("Not now backs out: nothing is made and nothing is followed; Escape does the same", async ({ page }) => {
    await signIn(page, "foryou=noprofile");
    const id = await followFromRail(page);
    await setup(page).getByRole("button", { name: "Not now" }).click();
    await expect(setup(page)).toHaveCount(0);
    await followFromRail(page);
    await expect(setup(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(setup(page)).toHaveCount(0);
    await expect(pageOf(page, id).locator("[data-fy-action=follow]")).toBeVisible();
    const writes = await requestsTo(page, (request) => request.method !== "GET" && !request.path.endsWith("/post-events"));
    expect(writes).toEqual([]);
});

test("a like with no profile asks first; Not now leaves it unliked", async ({ page }) => {
    await signIn(page, "foryou=noprofile");
    const id = await currentId(page);
    await pageOf(page, id).locator("[data-fy-action=like]").click();
    await expect(setup(page)).toBeVisible();
    await setup(page).getByRole("button", { name: "Not now" }).click();
    await expect(pageOf(page, id).locator("[data-fy-action=like]")).toHaveAttribute("aria-pressed", "false");
    expect(await requestsTo(page, (request) => request.path.endsWith("/like"))).toEqual([]);
});

test("a lost answer keeps the request: Retry finds the same profile, never a second one", async ({ page }) => {
    await signIn(page, "foryou=noprofile&fysetup=lost");
    await followFromRail(page);
    const sheet = setup(page);
    await sheet.getByRole("button", { name: "No photo" }).click();
    await sheet.getByRole("button", { name: "Create @jules" }).click();
    await expect(sheet.getByText("Your request is saved. Retry to check whether it finished.")).toBeVisible();
    await expect(sheet.getByRole("alert")).toHaveText("Couldn't finish creating @jules. Retry to check the same request.");
    await sheet.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(sheet).toHaveCount(0);
    const creates = await requestsTo(page, (request) => request.method === "POST" && request.path.endsWith("/posting-identities"));
    expect(creates).toHaveLength(2);
    expect(creates[1].body.client_request_id).toBe(creates[0].body.client_request_id);
    expect((await debug(page)).identities).toHaveLength(1);
});

test("several profiles and none chosen: the chooser, then the follow goes through as the one used", async ({ page }) => {
    await signIn(page, "foryou=noprofile&fysetup=many");
    const id = await followFromRail(page);
    const sheet = setup(page);
    await expect(sheet.getByRole("heading", { name: "Choose your For You profile" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Create another profile" })).toBeVisible();
    await sheet.getByRole("button", { name: "Use @jules.plays for For You" }).click();
    await expect(sheet).toHaveCount(0);
    const follow = (await requestsTo(page, (request) => request.method === "PUT" && request.path.endsWith("/follow")))[0];
    expect(follow.body).toEqual({ follower_identity_id: "d4000000-0000-4000-8000-000000000012", source_post_id: id });
});

test("under 13 (watch only): no Follow and no setup; an age refusal at Create reads as the iPhone's", async ({ page }) => {
    await signIn(page, "foryou=watch");
    await expect(page.locator("[data-fy-action=follow]")).toHaveCount(0);
    await page.goto("about:blank");
    await signIn(page, "foryou=noprofile&fysetup=age");
    await followFromRail(page);
    const sheet = setup(page);
    await sheet.getByRole("button", { name: "No photo" }).click();
    await sheet.getByRole("button", { name: "Create @jules" }).click();
    await expect(sheet.getByRole("alert")).toHaveText("For You profiles are for 13 and up. Your posts go to your friends.");
});

// Give the real follow-list screen the selected profile's pair verdicts.
// Leo is a demo chat peer, so tapping his row exercises the real room flow.
async function messageList(page, { own = true, chat = true } = {}) {
    await page.setViewportSize({ width: 320, height: 640 });
    await signIn(page, "foryou=1&fysetup=two", {
        enable_web_for_you: true, for_you_enabled: true, for_you_chat_enabled: chat, for_you_follow_lists_enabled: true,
    });
    if (own) await page.locator(".fy-layer [data-fy-header-profile]").click();
    else await pageOf(page, await currentId(page)).locator(".fy-avatar-button").click();
    await page.evaluate(async path => {
        const { forYouSetupAPI } = await import(path);
        const setup = await forYouSetupAPI();
        const rows = [
            { id: "a1000000-0000-4000-8000-000000000002", username: "leo_on_keys", is_following: true, is_mutual: true, can_message: true },
            { id: "a1000000-0000-4000-8000-000000000004", username: "private.priya", is_following: true, can_message: true, message_request: true },
            { id: "a1000000-0000-4000-8000-000000000003", username: "sunny.days", is_following: true, can_message: false },
        ];
        setup.publicFollowPage = setup.ownFollowPage = async (_, list) => ({ [list]: structuredClone(rows) });
    }, modulePath("for-you/profile-gate.js"));
    const profile = page.locator(".fy-profile-screen:not(.hidden)");
    await profile.locator("[data-fy-follow-list=following]").click();
    const list = page.locator(".fy-follows-screen:not(.hidden)");
    await expect(list.locator("[data-follows-row]")).toHaveCount(3);
    return list;
}

const chatOpens = page => requestsTo(page, r => r.method === "POST" && r.path.endsWith("/for-you-chats"));

test("follow list Message opens one room as the selected profile and keeps Unfollow in More", async ({ page }, info) => {
    const list = await messageList(page);
    const message = list.getByRole("button", { name: "Message @leo_on_keys" });
    await expect(message).toHaveText("Message");
    await expect(list.getByRole("button", { name: "Send @private.priya a message request" })).toHaveText("Message");
    await expect(list.getByRole("button", { name: "Following @sunny.days" })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        expect(await list.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        const targets = await message.evaluate(button => {
            const bounds = button.getBoundingClientRect();
            const more = button.nextElementSibling.getBoundingClientRect();
            const center = bounds.x + bounds.width / 2;
            return {
                separate: bounds.right <= more.left,
                overflows: button.scrollWidth - button.clientWidth,
                edges: [-21,21].map(dy => document.elementFromPoint(center,bounds.y+bounds.height/2+dy)?.closest("button") === button),
            };
        });
        expect(targets).toEqual({separate:true, overflows:0, edges:[true,true]});
        await page.screenshot({ path: info.outputPath(`follow-list-message-320-${colorScheme}.png`), animations: "disabled", scale: "css" });
    }
    expect(await chatOpens(page)).toEqual([]);
    await message.evaluate(button => { button.click(); button.click(); });
    const room = page.locator(".fy-dm");
    await expect(room.locator("textarea")).toBeVisible();
    await expect(room).toContainText("As @jules.fy");
    const writes = await chatOpens(page);
    expect(writes).toHaveLength(1);
    expect(writes[0].body).toMatchObject({ identity_id: (await debug(page)).selection.identity_id,
        peer_identity_id: "a1000000-0000-4000-8000-000000000002", client_request_id: expect.any(String) });
    await room.locator("[data-dm-back]").click();
    await list.getByRole("button", { name: "More for @leo_on_keys" }).click();
    await page.getByRole("button", { name: "Unfollow", exact: true }).click();
    await expect(page.getByText("Unfollow @leo_on_keys?")).toBeVisible();
});

test("follow list Message respects the server's request limit on another profile's list", async ({ page }) => {
    const list = await messageList(page, { own: false });
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const request = api.request;
        api.request = async (url, options) => {
            const result = await request(url, options);
            return url.endsWith("/for-you-chats") && options?.method === "POST"
                ? { ...result, state: "request_sent", requests_left: 0 } : result;
        };
    }, modulePath("for-you/profile-gate.js"));
    await list.getByRole("button", { name: "Send @private.priya a message request" }).click();
    await expect(page.locator(".fy-dm")).toContainText("Request sent. You can send more once @private.priya replies.");
    await expect(page.locator(".fy-dm textarea")).toBeHidden();
    expect(await chatOpens(page)).toHaveLength(1);
});

for (const request of [false, true]) test("follow list Message shows the empty room intro for " + (request ? "a request" : "a mutual"), async ({ page }) => {
    const list = await messageList(page);
    await page.evaluate(async path => {
        const { api } = (await import(path)).forYouScreens();
        const read = api.request;
        api.request = async (url, options) => {
            const result = await read(url, options);
            return Array.isArray(result?.messages) ? { messages: [], next_before: null } : result;
        };
    }, modulePath("for-you/profile-gate.js"));
    await list.getByRole("button", { name: request ? "Send @private.priya a message request" : "Message @leo_on_keys" }).click();
    await expect(page.locator(".fy-dm .dm-intro p")).toContainText(request ? "Send a message request." : "You’re mutuals. Say hi!");
});

test("follow list Message disappears when a different profile becomes active", async ({ page }) => {
    const list = await messageList(page);
    await expect(list.locator("[data-follows-action=message]")).toHaveCount(2);
    await page.evaluate(async path => {
        const { forYouSetupAPI, profilesChanged } = await import(path);
        const setup = await forYouSetupAPI();
        profilesChanged({ selection: await setup.select((await setup.profiles())[1].id) });
    }, modulePath("for-you/profile-gate.js"));
    await expect(list.locator("[data-follows-action=message]")).toHaveCount(0);
    await expect(list.getByRole("button", { name: "Following @leo_on_keys" })).toBeVisible();
    expect(await chatOpens(page)).toEqual([]);
});

test("follow list Message stays off when chat is disabled", async ({ page }) => {
    const list = await messageList(page, { chat: false });
    await expect(list.locator("[data-follows-action=message]")).toHaveCount(0);
    await expect(list.getByRole("button", { name: "Following @leo_on_keys" })).toBeVisible();
    expect(await chatOpens(page)).toEqual([]);
});

test("a profile's Followers and Following: Followed by, People you know, follow a row as your profile, search, sort", async ({ page }) => {
    await signIn(page, "foryou=1", { enable_web_for_you: true, for_you_enabled: true, for_you_follow_lists_enabled: true });
    const id = await currentId(page);
    await pageOf(page, id).locator(".fy-avatar-button").click();
    const profile = page.locator(".fy-profile-screen:not(.hidden)");
    await expect(profile.locator("[data-fy-follow-action=follow]")).toHaveText(/^(Follow|Follow back) as @jules\.fy$/);
    await profile.locator("[data-fy-follow-list=followers]").click();
    const lists = page.locator(".fy-follows-screen:not(.hidden)");
    await expect(lists.getByRole("tab", { name: "Followers" })).toHaveAttribute("aria-selected", "true");
    await expect(lists.getByText("Followed by @ava.r, @noahplays and 3 others you know")).toBeVisible();
    await expect(lists.getByRole("heading", { name: "People you know" })).toBeVisible();
    await expect(lists.getByRole("heading", { name: "Everyone else" })).toBeVisible();
    await expect(lists.getByText("Follows you")).toBeVisible();
    await expect(lists.getByText("9+ new posts")).toBeVisible();
    const row = lists.locator("[data-follows-row]").filter({ hasText: "@eli.k" }).first();
    await row.getByRole("button", { name: "Follow @eli.k" }).click();
    await expect(row.getByRole("button", { name: "Following @eli.k" })).toBeVisible();
    const follow = (await requestsTo(page, (request) => request.method === "PUT" && request.path.endsWith("/public/follow")))[0];
    expect(follow.body).toEqual({ follower_identity_id: "d4000000-0000-4000-8000-000000000001" });
    await row.getByRole("button", { name: "Following @eli.k" }).click();
    await expect(page.getByText("Unfollow @eli.k?")).toBeVisible();
    await page.getByRole("button", { name: "Unfollow", exact: true }).click();
    await expect(row.getByRole("button", { name: "Follow @eli.k" })).toBeVisible();
    await lists.getByRole("button", { name: /^Sort by/ }).click();
    await page.getByRole("button", { name: "Date followed: Oldest" }).click();
    await expect(lists.getByRole("button", { name: /^Sort by Date followed: Oldest/ })).toBeVisible();
    await lists.getByRole("searchbox", { name: "Search" }).fill("kai");
    await expect(lists.locator("[data-follows-row]").first()).toContainText("@kai");
    await expect(lists.getByRole("button", { name: /^Sort by/ })).toBeHidden();
    await lists.getByRole("searchbox", { name: "Search" }).fill("zzz");
    await expect(lists.getByText("No one matches.")).toBeVisible();
    await lists.getByRole("tab", { name: "Following" }).click();
    await expect(lists.getByText("No one matches.")).toHaveCount(0);
    await expect(lists.locator("[data-follows-row]").first()).toBeVisible();
});

test("a list its owner keeps private says so", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=nolists", { enable_web_for_you: true, for_you_enabled: true, for_you_follow_lists_enabled: true });
    const id = await currentId(page);
    await pageOf(page, id).locator(".fy-avatar-button").click();
    const profile = page.locator(".fy-profile-screen:not(.hidden)");
    const handle = (await profile.locator(".fy-profile-handle span").first().textContent()).trim();
    await profile.locator("[data-fy-follow-list=following]").click();
    await expect(page.getByText(`${handle} keeps this private.`)).toBeVisible();
});

test("follow list counts are plain text while the server's lists are off", async ({ page }) => {
    await signIn(page, "foryou=1");
    const id = await currentId(page);
    await pageOf(page, id).locator(".fy-avatar-button").click();
    const profile = page.locator(".fy-profile-screen:not(.hidden)");
    await expect(profile.locator(".fy-profile-stats")).toBeVisible();
    await expect(profile.locator("[data-fy-follow-list]")).toHaveCount(0);
});

test("your own profile: Edit profile saves the handle and bio; Private profile and your lists", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=mine");
    const id = await currentId(page);
    await pageOf(page, id).locator(".fy-avatar-button").click();
    const profile = page.locator(".fy-profile-screen:not(.hidden)");
    await expect(profile.locator("[data-fy-follow-action]")).toHaveCount(0);
    await profile.getByRole("button", { name: "Edit profile" }).click();
    const editor = page.locator("dialog[data-for-you-edit][open]");
    await expect(editor.getByRole("heading", { name: "Edit profile" })).toBeVisible();
    await expect(editor.locator("[data-edit-input=username]")).toHaveValue("jules.fy");
    await editor.getByRole("switch", { name: "Private profile" }).check();
    await expect.poll(async () => (await debug(page)).identities[0].is_private).toBe(true);
    await expect(editor.getByText("Suggest this profile to my friends")).toBeVisible();
    await editor.locator("[data-edit-input=username]").fill("x");
    await editor.getByRole("button", { name: "Save" }).click();
    await expect(editor.getByRole("alert")).toHaveText("Use 3–30 letters, numbers or underscores, with periods between characters.");
    await editor.locator("[data-edit-input=username]").fill("jules.edits");
    await editor.locator("[data-edit-input=bio]").fill("New bio");
    await editor.getByRole("button", { name: "Save" }).click();
    await expect(editor).toHaveCount(0);
    const put = (await requestsTo(page, (request) => request.method === "PUT" && /posting-identities\/[^/]+$/.test(request.path) && request.body?.username))[0];
    expect(put.body).toEqual({ username: "jules.edits", bio: "New bio" });
    await expect(profile.locator(".fy-profile-handle")).toContainText("@jules.edits");
    // Your own lists open whatever the server's switch for others' lists says.
    await profile.locator("[data-fy-follow-list=followers]").click();
    const lists = page.locator(".fy-follows-screen:not(.hidden)");
    const row = lists.locator("[data-follows-row]").first();
    await expect(row.getByRole("button", { name: /^Follow back @/ })).toBeVisible();
    await row.locator("[data-follows-more]").click();
    await page.getByRole("button", { name: "Remove follower" }).click();
    await expect(page.getByText(/^Remove @.+ as a follower\? They won’t be told\.$/)).toBeVisible();
});

test("a private profile's Followers starts with Follow requests: Approve and Remove", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=private");
    const id = await currentId(page);
    await pageOf(page, id).locator(".fy-avatar-button").click();
    const profile = page.locator(".fy-profile-screen:not(.hidden)");
    await profile.locator("[data-fy-follow-list=followers]").click();
    const lists = page.locator(".fy-follows-screen:not(.hidden)").last();
    await expect(lists.getByRole("button", { name: /^Follow requests/ })).toContainText("3");
    await lists.getByRole("button", { name: /^Follow requests/ }).click();
    const requests = page.locator(".fy-requests-screen:not(.hidden)");
    await expect(requests.getByRole("heading", { name: "Follow requests" })).toBeVisible();
    await expect(requests.getByText("Approve someone to let them see your posts. They aren’t told if you remove them.")).toBeVisible();
    await page.evaluate(async path => {
        const { forYouSetupAPI } = await import(path);
        const setup = await forYouSetupAPI();
        const approve = setup.approveRequest.bind(setup);
        setup.approveRequest = async (...args) => {
            await new Promise(resolve => { window.completeApproval = resolve; });
            const response = await approve(...args);
            window.approved = true;
            return response;
        };
    }, modulePath("for-you/profile-gate.js"));
    const first = requests.locator(".fy-requests-item").first();
    const handle = (await first.locator(".fy-follows-handle span").first().textContent()).trim();
    await first.getByRole("button", { name: `Approve ${handle}` }).click();
    await expect(requests.locator(".fy-requests-item")).toHaveCount(2);
    // The prior approval may finish while a finger or keyboard is on the next row.
    const remove = first.getByRole("button", {name:/^Remove .+’s request$/});
    await remove.focus();
    await page.evaluate(() => window.completeApproval());
    await page.waitForFunction(() => window.approved);
    await expect(remove).toBeFocused({timeout:1000});
    await remove.click();
    await expect(requests.locator(".fy-requests-item")).toHaveCount(1);
    await remove.click();
    await expect(requests.getByText("No follow requests right now.")).toBeVisible();
    const writes = await requestsTo(page, (request) => request.path.includes("/follow-requests/"));
    expect(writes.map((request) => request.method)).toEqual(["POST", "DELETE", "DELETE"]);
});

const LINK = "a0000000-0000-4000-8000-000000000000";
async function hint(page, userId = "demo-user") {
    return page.evaluate(async ({ module, id }) => (await import(module)).recipientHint(id), { module: modulePath("push-recipient.js"), id: userId });
}

async function openLink(page, query, { r = "mine" } = {}) {
    await page.goto("/app/?demo=1&recap=off");
    const value = r === "mine" ? await hint(page) : r === "other" ? await hint(page, "someone-else") : null;
    await signIn(page, `foryou=1&fysetup=private&${query}${value ? `&r=${value}` : ""}`);
}

test("a follow-request push opens your profile's requests with Done, then leaves the URL", async ({ page }) => {
    await openLink(page, "open=for_you_follow_requests&identity_id=d4000000-0000-4000-8000-000000000001");
    const requests = page.locator(".fy-requests-screen:not(.hidden)");
    await expect(requests.getByRole("heading", { name: "Follow requests" })).toBeVisible();
    await expect(requests.getByRole("button", { name: "Done" })).toBeVisible();
    for (const name of ["open", "identity_id", "r"]) expect(new URL(page.url()).searchParams.has(name)).toBe(false);
    await requests.getByRole("button", { name: "Done" }).click();
    await expect(requests).toHaveCount(0);
});

test("a follow push opens that For You profile", async ({ page }) => {
    await openLink(page, "open=for_you_profile&identity_id=a1000000-0000-4000-8000-000000000001");
    await expect(page.locator(".fy-profile-screen:not(.hidden) .fy-profile-handle")).toContainText("@maya.makes");
});

for (const [label, options, query] of [
    ["another account's push", { r: "other" }, "open=for_you_follow_requests&identity_id=d4000000-0000-4000-8000-000000000001"],
    ["a push without the recipient hint", { r: null }, "open=for_you_profile&identity_id=a1000000-0000-4000-8000-000000000001"],
    ["someone else's profile's requests", { r: "mine" }, `open=for_you_follow_requests&identity_id=${LINK}`],
]) {
    test(`${label} opens nothing and leaves the URL`, async ({ page }) => {
        await openLink(page, query, options);
        await page.waitForTimeout(800);
        await expect(page.locator(".fy-requests-screen:not(.hidden), .fy-profile-screen:not(.hidden)")).toHaveCount(0);
        expect(new URL(page.url()).searchParams.has("open")).toBe(false);
    });
}

test("an in-place sign-out (session expiry) closes setup with its draft and drops the waiting follow", async ({ page }) => {
    await signIn(page, "foryou=noprofile");
    await followFromRail(page);
    await setup(page).locator("[data-setup-input=handle]").fill("someone.else");
    await page.evaluate(() => window.__validForYou.reset());
    await expect(setup(page)).toHaveCount(0);
    await expect(page.locator("dialog[data-for-you-setup]")).toHaveCount(0);
    expect(await requestsTo(page, (request) => request.method !== "GET" && !request.path.endsWith("/post-events"))).toEqual([]);
});

test("a later page of follow requests that fails is asked for once, not again and again", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=private&fyreqmore=1");
    const id = await currentId(page);
    await pageOf(page, id).locator(".fy-avatar-button").click();
    await page.locator(".fy-profile-screen:not(.hidden) [data-fy-follow-list=followers]").click();
    await page.locator(".fy-follows-screen:not(.hidden)").last().getByRole("button", { name: /^Follow requests/ }).click();
    await expect(page.locator(".fy-requests-item")).toHaveCount(3);
    await page.waitForTimeout(1500);
    const later = await requestsTo(page, (request) => request.path.includes("/follow-requests?cursor="));
    expect(later).toHaveLength(1);
    await expect(page.locator(".fy-requests-screen [data-requests-more]")).toHaveCount(0);
});

test("a session that ends with a list's confirmation open closes it: nothing is sent, and the unfinished create leaves this browser", async ({ page }) => {
    await signIn(page, "foryou=1&fysetup=private");
    await page.evaluate(() => localStorage.setItem("valid:forYou.pendingProfile:demo-user", JSON.stringify({ username: "jules", requestId: "r1", bio: "hi", hadPhoto: false })));
    const id = await currentId(page);
    await pageOf(page, id).locator(".fy-avatar-button").click();
    await page.locator(".fy-profile-screen:not(.hidden) [data-fy-follow-list=followers]").click();
    const row = page.locator(".fy-follows-screen:not(.hidden) [data-follows-row]").first();
    await row.locator("[data-follows-more]").click();
    await page.getByRole("button", { name: "Remove follower" }).click();
    await expect(page.getByText(/^Remove @.+ as a follower\? They won’t be told\.$/)).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await expect(page.getByText(/^Remove @.+ as a follower\?/)).toHaveCount(0);
    await expect(page.locator("dialog.ui-sheet[open], dialog.fy-sheet[open], .fy-follows-screen:not(.hidden)")).toHaveCount(0);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("valid:forYou.pendingProfile:")))).toEqual([]);
    expect(await requestsTo(page, (request) => request.method === "DELETE")).toEqual([]);
});

test("a push tapped while the app is open: the address bar names the destination first, then the profile opens", async ({ page }) => {
    await signIn(page, "foryou=1");
    const r = await hint(page);
    await page.evaluate((url) => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "VALID_NOTIFICATION_CLICK", url } })),
        // foryou=1: the localhost stand-in for /config's switch, which decides in production.
        `/app/?demo=1&foryou=1&tab=feed&open=for_you_profile&identity_id=a1000000-0000-4000-8000-000000000001&r=${r}`);
    await expect(page.locator(".fy-profile-screen:not(.hidden) .fy-profile-handle")).toContainText("@maya.makes");
    expect(new URL(page.url()).searchParams.has("open")).toBe(false);
});

test("auto-named profiles offer Edit and Use my TikTok under the header, with persistent dismissal", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const flags = { for_you_tiktok_import_enabled: true };
    await signIn(page, "foryou=1&fysetup=auto", flags);
    const banner = page.locator("[data-fy-auto-profile]");
    await expect(banner).toContainText("You’re @user4829103746", {timeout:1800});
    expect(await banner.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().top >= document.querySelector(".fy-layer .fy-header-row").getBoundingClientRect().bottom)).toBe(true);
    const nav = page.locator(".bottom-nav");
    await expect(nav).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)", {timeout:1200});
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => banner.locator(".fy-auto-name").evaluate(n => [n, ...n.children].every(c => c.scrollWidth <= c.clientWidth)), {timeout:1200}).toBe(true);
    await banner.getByRole("button", { name:"Use my TikTok" }).click();
    const sheet = page.getByRole("dialog", { name:"Import from TikTok" });
    await expect(sheet).toBeVisible();
    await sheet.evaluate(d => d.close());
    await banner.getByRole("button", { name:"Edit", exact:true }).click();
    await expect(page.locator("[data-edit-input=username]")).toHaveValue("user4829103746");
    await page.locator("dialog[data-for-you-edit]").evaluate(d => d.close());
    await banner.getByRole("button", {name:"Dismiss"}).click();
    await expect(banner).toHaveCount(0);
    await signIn(page, "foryou=1&fysetup=auto", flags);
    await expect(page.locator("[data-fy-header-profile]")).toBeVisible();
    await expect(banner).toHaveCount(0);
    await noAutoCreate(page);
});

test("the import switch hides only the TikTok action and changing the auto name retires the banner", async ({page}) => {
    await signIn(page, "foryou=1&fysetup=auto", {for_you_tiktok_import_enabled:false});
    const banner = page.locator("[data-fy-auto-profile]");
    await expect(banner).toBeVisible({timeout:1800});
    await expect(banner.getByText("Use my TikTok")).toHaveCount(0);
    await banner.getByRole("button", {name:"Edit", exact:true}).click();
    const editor = page.locator("dialog[data-for-you-edit]");
    await editor.locator("[data-edit-input=username]").fill("jules.draws");
    await editor.locator("[data-edit=save]").click();
    await expect(editor).toBeHidden();
    await expect(banner).toHaveCount(0);
});

test("follow list Message does not start a conversation after Back during a profile read", async ({page}) => {
    const list = await messageList(page);
    await page.evaluate(async path => {
        const { forYouSetupAPI, forYouScreens } = await import(path);
        const setup = await forYouSetupAPI();
        const host = forYouScreens();
        const profiles = setup.profiles.bind(setup);
        const open = host.openChat.bind(host);
        setup.profiles = async (...args) => {
            setup.profiles = profiles;
            await new Promise(resolve => { window.finishProfiles = resolve; });
            return profiles(...args);
        };
        host.openChat = (...args) => window.openedFromList = open(...args);
    }, modulePath("for-you/profile-gate.js"));
    await list.getByRole("button",{name:"Message @leo_on_keys"}).click();
    await page.waitForFunction(() => !!window.finishProfiles);
    await list.locator('[data-follows="back"]').click();
    await expect(list).toHaveCount(0);
    const opened = await page.evaluate(async () => {
        window.finishProfiles();
        return await window.openedFromList;
    });
    expect(opened).toBe(false);
    await expect(page.locator(".fy-dm")).toHaveCount(0);
    expect(await chatOpens(page)).toEqual([]);
});
