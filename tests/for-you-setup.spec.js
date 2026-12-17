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
    await expect(sheet.getByRole("button", { name: "Choose another" })).toHaveAttribute("aria-pressed", "true");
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
    const row = lists.locator("[data-follows-row]").filter({ hasText: "@zoe" }).first();
    await row.getByRole("button", { name: "Follow @zoe" }).click();
    await expect(row.getByRole("button", { name: "Following @zoe" })).toBeVisible();
    const follow = (await requestsTo(page, (request) => request.method === "PUT" && request.path.endsWith("/public/follow")))[0];
    expect(follow.body).toEqual({ follower_identity_id: "d4000000-0000-4000-8000-000000000001" });
    await row.getByRole("button", { name: "Following @zoe" }).click();
    await expect(page.getByText("Unfollow @zoe?")).toBeVisible();
    await page.getByRole("button", { name: "Unfollow", exact: true }).click();
    await expect(row.getByRole("button", { name: "Follow @zoe" })).toBeVisible();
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
