import { expect, test } from "@playwright/test";

// Parent access on the web (app/parents/), both sides, in the iPhone's words:
// the child's Privacy → Parent access, and the parent's sign-in and read-only
// view. The flows run on the demo's made-up people; the session's rules run
// against a mocked server, as production does.

const TOKEN = `parentv1_${"x1Y2-_".repeat(7)}z`;
const SESSION_KEY = "valid:parent";
const HINT_KEY = "valid:pwa:v1:session-hint";

async function noOverflow(page) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

// The child's side ---------------------------------------------------------------------

async function openPrivacy(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.locator("#signInDialog").getByRole("button", { name: /^sign in$/i }).click();
    await page.locator('#bottomNav [data-panel="profile"]').click();
    await expect(page.locator("#privacyStatusText")).toContainText("Posts, adds, messages");
    await page.locator("#privacyButton").evaluate((button) => button.click());
    const privacy = page.locator("dialog.privacy-screen:not(.parents-access)");
    await expect(privacy.getByRole("heading", { name: "Privacy" })).toBeVisible();
    return { privacy, row: privacy.getByRole("button", { name: /^Parent access/ }) };
}

test("a teen links a parent: what they see, the number, a wrong code, then the box and the right one", async ({ page }) => {
    const { privacy, row } = await openPrivacy(page);
    await expect(page.locator("#privacyStatusText")).toHaveText("Posts, adds, messages, activity, blocked, parent access");
    await expect(row).toContainText("Let a parent see your account");
    await row.click();
    const flow = page.getByRole("dialog", { name: "Link a parent" });
    await expect(flow.getByRole("heading", { name: "Share your account with a parent" })).toBeFocused();
    await expect(flow.getByText("Text messages only. No photos, videos or voice notes.")).toBeVisible();
    await expect(flow.getByText("Linking sets Add me and Message me to School & contacts. Your parent can change these.")).toBeVisible();
    await expect(flow.getByText("They can’t post, vote or message anyone.")).toBeVisible();
    await flow.getByRole("button", { name: "Continue" }).click();

    const phone = flow.getByLabel("Phone number");
    await expect(phone).toBeFocused();
    await expect(flow.getByRole("button", { name: "Send code" })).toBeDisabled();
    // Their own number, as the server refuses it.
    await phone.fill("4155550123");
    await expect(phone).toHaveValue("(415) 555-0123");
    await flow.getByRole("button", { name: "Send code" }).click();
    await expect(flow.getByRole("alert")).toHaveText("Use your parent’s number, not yours.");
    await phone.fill("4155550182");
    await flow.getByRole("button", { name: "Send code" }).click();

    await expect(flow.getByText("We texted a code to ••0182. Ask your parent for it.")).toBeVisible();
    await expect(flow.getByText("Attempts remaining: 4")).toBeVisible();
    await expect(flow.getByRole("button", { name: /^Resend in \d+s$/ })).toBeDisabled();
    const code = flow.getByLabel("Verification code");
    await expect(code).toBeFocused();
    await code.fill("000000");
    await expect(flow.getByRole("button", { name: "Link parent" })).toBeDisabled();
    await flow.getByLabel("My parent and I understand they can read my chats and see my feed.").check();
    await flow.getByRole("button", { name: "Link parent" }).click();
    await expect(flow.getByRole("alert")).toHaveText("Invalid or expired verification code.");
    await code.fill("123456");
    await noOverflow(page);
    await flow.getByRole("button", { name: "Link parent" }).click();

    await expect(flow).toHaveCount(0);
    await expect(row).toContainText("Linked to ••0182");
    await expect(row).toBeFocused();
    // The link holds these two, and Privacy says so at once.
    await expect(privacy.locator('[data-who-can="add"]')).toContainText("School & contacts · Set by your parent");
    await expect(privacy.locator('[data-who-can="message"]')).toContainText("School & contacts · Set by your parent");
});

test("too many wrong codes are refused in the server's words", async ({ page }) => {
    const { row } = await openPrivacy(page, "&resend=1");
    await row.click();
    const flow = page.getByRole("dialog", { name: "Link a parent" });
    await flow.getByRole("button", { name: "Continue" }).click();
    await flow.getByLabel("Phone number").fill("4155550182");
    await flow.getByLabel("Phone number").press("Enter");
    await flow.getByRole("checkbox").check();
    for (let attempt = 0; attempt < 6; attempt += 1) {
        await flow.getByLabel("Verification code").fill("000000");
        await flow.getByRole("button", { name: "Link parent" }).click();
        await expect(flow.getByRole("alert")).not.toHaveText("");
    }
    await expect(flow.getByRole("alert")).toHaveText("Too many verification attempts. Request a new code to continue.");
    // A new code starts over; so does another number.
    await flow.getByRole("button", { name: "Resend Code" }).click();
    // The old code goes once the new one is on its way (ParentLinkModel.sendCode).
    await expect(flow.getByLabel("Verification code")).toHaveValue("");
    await flow.getByLabel("Verification code").fill("123456");
    await expect(flow.getByRole("button", { name: "Link parent" })).toBeEnabled();
    await flow.getByRole("button", { name: "Change phone number" }).click();
    await expect(flow.getByLabel("Phone number")).toHaveValue("");
    await flow.getByRole("button", { name: "Close" }).click();
    await expect(row).toContainText("Let a parent see your account");
});

test("a linked teen asks to unlink, waits, and takes it back", async ({ page }) => {
    const { row } = await openPrivacy(page, "&parent=linked");
    await row.click();
    const detail = page.getByRole("dialog", { name: "Parent access" });
    await expect(detail.getByRole("heading", { name: "Linked to ••0182" })).toBeVisible();
    await expect(detail.getByText("They can limit who adds you, messages you or sees your posts and stories, and hide when you’re active.")).toBeVisible();
    await detail.getByRole("button", { name: "Ask to unlink" }).click();
    const ask = page.getByRole("dialog", { name: "Ask your parent to unlink?" });
    await expect(ask).toContainText("Your parent sees this next time they open Valid. You stay linked until they approve.");
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect(detail.getByRole("button", { name: "Ask to unlink" })).toBeFocused();
    await detail.getByRole("button", { name: "Ask to unlink" }).click();
    await ask.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(detail.getByText("Waiting for your parent")).toBeVisible();
    await detail.getByRole("button", { name: "Back to Privacy" }).click();
    await expect(row).toContainText("Linked to ••0182 · Unlink requested");
    await row.click();
    await detail.getByRole("button", { name: "Cancel request" }).click();
    await expect(detail.getByRole("button", { name: "Ask to unlink" })).toBeVisible();
});

test("an under-13 permission has its own words, and no row at all when the server doesn't offer it", async ({ page }) => {
    const { row } = await openPrivacy(page, "&parent=under13");
    await expect(row).toContainText("Your parent’s permission for your account");
    await row.click();
    const detail = page.getByRole("dialog", { name: "Parent access" });
    await expect(detail.getByRole("heading", { name: "Parent permission" })).toBeVisible();
    await expect(detail.getByText("They can’t post, vote or message anyone. They can pause your account or ask us to delete it.")).toBeVisible();
    await expect(detail.getByRole("link", { name: "Questions about parent permission?" })).toHaveAttribute("href", "mailto:support@validapp.lol");
    await expect(detail.getByRole("button", { name: "Ask to unlink" })).toHaveCount(0);

    const off = await openPrivacy(page, "&parent=off");
    await expect(off.privacy.getByRole("button", { name: /^Blocked/ })).toBeVisible();
    await expect(off.row).toHaveCount(0);
    await expect(page.locator("#privacyStatusText")).not.toContainText("parent access");
});

// The parent's side ----------------------------------------------------------------------

async function startSignIn(page, query = "") {
    // A tab keeps its parent view across loads; each start here is a new one.
    if (page.url().startsWith("http")) await page.evaluate(() => sessionStorage.clear());
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.getByRole("button", { name: "Sign in as a parent" }).click();
    return page.locator("#parentSignInDialog");
}

async function enterCode(dialog, phone, code = "123456") {
    await dialog.getByLabel("Phone number").fill(phone);
    await dialog.getByRole("button", { name: "Send Code" }).click();
    await dialog.getByLabel("Verification code").fill(code);
    await dialog.getByRole("button", { name: "Verify" }).click();
}

async function openParentView(page, { phone = "4155550142", query = "" } = {}) {
    const dialog = await startSignIn(page, query);
    await enterCode(dialog, phone);
    await dialog.getByRole("button", { name: "Open parent view" }).click();
    const view = page.getByRole("main", { name: "Parent view" });
    await expect(view).toBeVisible();
    return view;
}

const tab = (view, name) => view.locator("[data-parent-tab]").filter({ has: view.page().locator(`[data-tab-icon="${name}"]`) });
const screen = (view) => view.locator(".parents-tab:visible .parents-screen:visible");

test("a parent's sign-in: wrong code, no linked child, a child who is 18 now, then what it can and can't do", async ({ page }) => {
    const dialog = await startSignIn(page);
    await expect(dialog.getByRole("heading", { name: "Sign in as a parent" })).toBeVisible();
    await expect(dialog.getByLabel("Phone number")).toBeFocused();
    await enterCode(dialog, "4155550101", "999999");
    await expect(dialog.getByRole("alert")).toHaveText("Invalid or expired verification code.");
    await dialog.getByLabel("Verification code").fill("123456");
    await dialog.getByRole("button", { name: "Verify" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("No linked child account for this number");
    await dialog.getByRole("button", { name: "Change phone number" }).click();
    await enterCode(dialog, "4155550118");
    await expect(dialog.getByRole("alert")).toHaveText("Mia is 18 now, so parent view has ended.");
    await dialog.getByRole("button", { name: "Change phone number" }).click();
    await enterCode(dialog, "4155550142");
    await expect(dialog.getByRole("heading", { name: "You’re signing in as a parent" })).toBeFocused();
    for (const words of ["This number is linked to your child’s Valid.", "Read their chats and see their feed", "You can’t vote, post or message", "They can see a parent is linked"]) await expect(dialog.getByText(words)).toBeVisible();
    // Nothing is kept until the parent view is opened, and leaving drops it.
    expect(await page.evaluate((key) => sessionStorage.getItem(key), SESSION_KEY)).toBeNull();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: "Sign in as a parent" })).toBeFocused();
    await expect(page.getByRole("main", { name: "Parent view" })).toHaveCount(0);
});

test("the entry is there only when the server has parent sign-in on", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&parentsignin=off");
    await expect(page.locator("#signInDialog").getByRole("button", { name: /^sign in$/i })).toBeVisible();
    await expect(page.locator("#signInDialog").getByRole("button", { name: "Sign in with phone number" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in as a parent" })).toHaveCount(0);
});

test("chats are read only: every room, its text, earlier messages, and nothing to write with", async ({ page }) => {
    const view = await openParentView(page);
    await expect(view.getByRole("heading", { name: "Maya’s chats" })).toBeVisible();
    await expect(view.getByText("Text messages only. Reading here doesn’t mark anything as read.")).toBeVisible();
    await expect(view.getByText("Chats from Maya’s For You profiles, with mutuals. Profiles show as @handles.")).toBeVisible();
    await noOverflow(page);

    await view.getByRole("button", { name: /^Ava/ }).click();
    await expect(view.getByRole("heading", { name: "Ava" })).toBeFocused();
    await expect(screen(view).locator(".parents-message p")).toHaveText(["did you finish the math worksheet?", "almost, number 7 is so hard", "lol did you see the science fair poster", "YES it’s so good <3"]);
    expect(await view.locator("textarea, input, [contenteditable], form, [data-reaction-picker]").count()).toBe(0);
    await view.getByRole("button", { name: "Back" }).click();
    await expect(view.getByRole("button", { name: /^Ava/ })).toBeFocused();

    // A long room: the last 50, then the rest, oldest first.
    await view.getByRole("button", { name: /^Soccer carpool/ }).click();
    const messages = screen(view).locator(".parents-message p");
    await expect(messages).toHaveCount(50);
    await expect(messages.first()).toHaveText("Lap 13 done");
    await screen(view).getByRole("button", { name: "Load earlier messages" }).click();
    await expect(messages).toHaveCount(62);
    await expect(messages.first()).toHaveText("Lap 1 done");
    await expect(screen(view).getByRole("button", { name: "Load earlier messages" })).toHaveCount(0);

    // The browser's Back closes the room, not the parent view.
    await page.goBack();
    await expect(view.getByRole("heading", { name: "Maya’s chats" })).toBeVisible();
    await view.getByRole("button", { name: /^Jordan/ }).click();
    await expect(view.getByText("No text messages here.")).toBeVisible();
    await page.keyboard.press("Escape");
    await view.getByRole("button", { name: /^@afterclass/ }).click();
    await expect(screen(view).locator(".parents-message small").first()).toHaveText("@afterclass");
});

test("a message is reported with a reason and a note", async ({ page }) => {
    const view = await openParentView(page, { phone: "4155550100" });
    await view.getByRole("button", { name: /^Ava/ }).click();
    await view.getByRole("button", { name: "More options for Ava’s message" }).first().click();
    await page.getByRole("dialog", { name: "Ava’s message" }).getByRole("button", { name: "Report this message" }).click();
    const report = page.getByRole("dialog", { name: "Report this" });
    await expect(report.getByText("Ava: did you finish the math worksheet?")).toBeVisible();
    await expect(report.getByRole("button", { name: "Send report" })).toBeDisabled();
    await expect(report.getByRole("radio")).toHaveText(["Bullying or harassment", "Sexual content", "Self-harm or safety", "Hate", "Spam", "Something else"]);
    await report.getByRole("radio", { name: "Bullying or harassment" }).click();
    await report.getByLabel("Add a note (optional)").fill("Happened twice");
    await report.getByRole("button", { name: "Send report" }).click();
    await expect(page.getByRole("heading", { name: "Thanks — our team will review this." })).toBeFocused();
    await page.locator(".parents-report .primary-button").click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("the feed is the child's own, with nothing to react to; a card offers Report", async ({ page }) => {
    const view = await openParentView(page);
    await tab(view, "feed").click();
    const cards = view.locator(".parents-feed-card");
    await expect(cards).toHaveCount(3);
    await expect(cards.first()).toContainText("Maya got voted");
    await expect(cards.first()).toContainText("from a 👦💙 Sophomore");
    await expect(cards.nth(2)).toContainText("(grade hidden until more classmates join)");
    await expect(cards.first().getByRole("img", { name: "4 reactions" })).toBeVisible();
    await expect(cards.first().getByRole("button")).toHaveCount(1);
    await view.getByRole("button", { name: "School", exact: true }).click();
    await expect(cards.filter({ hasText: "Best at drawing" })).toContainText("from Maya Cruz");
    // The next page as the end comes near.
    await cards.last().scrollIntoViewIfNeeded();
    await expect(cards).toHaveCount(30);
    await cards.filter({ hasText: "Best laugh" }).getByRole("button").click();
    const options = page.getByRole("dialog", { name: "This poll" });
    await expect(options).toContainText("Best laugh");
    await options.getByRole("button", { name: "Report this poll" }).click();
    await expect(page.getByRole("dialog", { name: "Report this" })).toContainText("Best laugh");
    await page.getByRole("dialog", { name: "Report this" }).getByRole("button", { name: "Cancel" }).click();

    // Another child with nothing in their Inbox.
    await view.getByRole("button", { name: "Viewing Maya" }).click();
    await page.getByRole("dialog", { name: "Viewing" }).getByRole("button", { name: "Leo" }).click();
    await expect(view.getByText("Nothing in Leo’s Inbox yet")).toBeVisible();
    await expect(view.getByText("Best laugh")).toHaveCount(0);
});

test("the profile: the child's own header, their For You profiles, and posts that only play", async ({ page }) => {
    const view = await openParentView(page, { phone: "4155550100", query: "&identities=1&social=1" });
    await tab(view, "profile").click();
    await expect(view.getByRole("heading", { name: "Maya Cruz" })).toBeVisible();
    for (const words of ["@mayac", "Lincoln High School · Sophomore", "Drums, soccer, too many playlists", "62 friends", "Maya’s Stories can be seen by their school, friends and contacts."]) await expect(view.getByText(words)).toBeVisible();
    // For You profiles are on: the main profile has no posts of its own.
    await expect(view.locator(".parents-tile")).toHaveCount(0);
    await view.getByRole("button", { name: /@maya\.drums/ }).click();
    await expect(screen(view).getByText("4 posts · 1 follower · 3 following")).toBeVisible();
    const tiles = screen(view).locator(".parents-tile");
    await expect(tiles).toHaveCount(4);
    await expect(tiles.first()).toHaveAccessibleName("day 12: the fill from practice. Pinned. 1240 views");
    await tiles.nth(1).click();
    const post = page.getByRole("dialog", { name: "Maya’s post" });
    await expect(post).toContainText("new sticks");
    await expect(post).toContainText("Shared with: Everyone");
    await expect(post.getByRole("img", { name: "27 likes" })).toBeVisible();
    await expect(post.locator("img").first()).toBeVisible();
    // Back is the only thing to press on it.
    await expect(post.getByRole("button")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(tiles.nth(1)).toBeFocused();
    await tiles.first().click();
    await expect(post.locator("video")).toHaveAttribute("controls", "");
    await post.getByRole("button", { name: "Back" }).click();
    await noOverflow(page);
});

test("privacy: a choice and a switch save, the safer one shows its lock, and For You off takes its profiles along", async ({ page }) => {
    const view = await openParentView(page, { phone: "4155550100" });
    await tab(view, "settings").click();
    await expect(view.getByRole("heading", { name: "Maya’s privacy" })).toBeVisible();
    const comment = view.getByRole("button", { name: /^Comment on their posts/ });
    await expect(comment.getByRole("img", { name: "Locked" })).toHaveCount(0);
    await comment.click();
    await expect(view.getByRole("heading", { name: "Who can comment on their posts" })).toBeFocused();
    await expect(view.getByText("Everyone means anyone who can see the post, adults included. Comments already posted stay, and Maya can delete or report any on their posts.")).toBeVisible();
    await view.getByRole("radio", { name: /^Friends/ }).click();
    await expect(view.getByRole("radio", { name: /^Friends/ })).toHaveAttribute("aria-checked", "true");
    await view.getByRole("button", { name: "Back" }).click();
    await expect(comment).toContainText("Friends");
    await expect(comment.getByRole("img", { name: "Locked" })).toBeVisible();
    await expect(comment).toBeFocused();

    const polls = view.getByRole("switch", { name: /^Appear in polls/ });
    await polls.click();
    await expect(polls).toHaveAttribute("aria-checked", "false");
    await expect(polls).toContainText("They’re not in polls, and they don’t answer them");
    await expect(view.getByRole("switch", { name: /^For You profiles/ })).toBeVisible();
    await view.getByRole("switch", { name: /^For You Off|^For You They/ }).click();
    await expect(view.getByText("Maya can’t watch, post, like, comment or message on For You, and Maya’s For You profiles are hidden. Turn it back on any time.")).toBeVisible();
    await expect(view.getByRole("switch", { name: /^For You profiles/ })).toHaveCount(0);
});

test("a change that can't be saved goes back and says so", async ({ page }) => {
    const view = await openParentView(page, { phone: "4155550100", query: "&parentfail=save" });
    await tab(view, "settings").click();
    const active = view.getByRole("switch", { name: /^Show when they’re active/ });
    await active.click();
    await expect(view.getByRole("alert")).toHaveText("Valid is temporarily unavailable. Please try again shortly.");
    await expect(active).toHaveAttribute("aria-checked", "true");
});

test("a request to unlink: keep, or unlink and the child leaves", async ({ page }) => {
    const view = await openParentView(page, { query: "&parent=asks" });
    await expect(tab(view, "settings")).toHaveAccessibleName("Settings, Unlink requested");
    await tab(view, "settings").click();
    await expect(view.getByRole("heading", { name: "Maya asked to unlink" })).toBeVisible();
    await view.getByRole("button", { name: "Stay linked" }).click();
    await expect(view.getByRole("heading", { name: "Maya asked to unlink" })).toHaveCount(0);
    await expect(tab(view, "settings")).toHaveAccessibleName("Settings");
    // Without a request, a 13–17 account's parent can still unlink.
    await view.getByRole("button", { name: "Unlink", exact: true }).click();
    const confirm = page.getByRole("dialog", { name: "Unlink from Maya?" });
    await expect(confirm).toContainText("You’ll stop seeing Maya’s account, and Maya can change the privacy choices you made.");
    await confirm.getByRole("button", { name: "Unlink" }).click();
    await expect(view.getByRole("heading", { name: "Leo’s Valid" })).toBeVisible();
    await expect(view.getByText("Maya")).toHaveCount(0);
});

test("an under-13 account: For You alone, and its permission can be paused after asking", async ({ page }) => {
    const view = await openParentView(page, { phone: "4155550113" });
    await tab(view, "settings").click();
    await expect(view.getByRole("switch")).toHaveCount(1);
    await expect(view.getByRole("button", { name: /^Add them/ })).toHaveCount(0);
    await expect(view.getByRole("button", { name: "Unlink", exact: true })).toHaveCount(0);
    await view.getByRole("button", { name: "Parent account options" }).click();
    await page.getByRole("button", { name: "Manage permission" }).click();
    const permission = page.getByRole("dialog", { name: "Parent permission" });
    await expect(permission).toContainText("Leo can use Valid. Pausing stops that until it’s restored.");
    await permission.getByLabel("Also delete Leo’s account and data").check();
    await permission.getByRole("button", { name: "Pause Leo’s account" }).click();
    const confirm = page.getByRole("dialog", { name: "Pause Leo’s account?" });
    await expect(confirm).toContainText("Leo won’t be able to use Valid until you approve again. We’ll also delete Leo’s account and data. This can’t be undone.");
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await permission.getByLabel("Also delete Leo’s account and data").uncheck();
    await permission.getByRole("button", { name: "Pause Leo’s account" }).click();
    await expect(confirm).not.toContainText("delete");
    await confirm.getByRole("button", { name: "Pause", exact: true }).click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await view.getByRole("button", { name: "Parent account options" }).click();
    await page.getByRole("button", { name: "Manage permission" }).click();
    await expect(permission).toContainText("Leo’s account is paused.");
});

test("no children, one who turned 18, and lists that can't be read", async ({ page }) => {
    let view = await openParentView(page, { phone: "4155550190" });
    await expect(view.getByText("No linked child accounts to show.")).toBeVisible();
    await expect(view.locator("[data-parent-tab]").first()).toBeHidden();
    view = await openParentView(page, { phone: "4155550150" });
    await expect(view.getByText("Mia is 18 now, so parent view has ended.")).toBeVisible();
    await expect(view.getByRole("heading", { name: "Maya’s Valid" })).toBeVisible();
    view = await openParentView(page, { query: "&parentfail=chats,feed,profile" });
    await expect(view.getByRole("alert")).toHaveText("Valid is temporarily unavailable. Please try again shortly.");
    await expect(view.getByRole("button", { name: "Try again" })).toBeVisible();
    await tab(view, "feed").click();
    await expect(screen(view).getByRole("button", { name: "Try again" })).toBeVisible();
});

test("small phones and the keyboard", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const view = await openParentView(page);
    for (const name of ["chats", "feed", "profile", "settings"]) {
        await tab(view, name).click();
        await expect(tab(view, name)).toHaveAttribute("aria-current", "page");
        await noOverflow(page);
        expect(await screen(view).locator(".parents-screen-body").evaluate((body) => body.scrollWidth <= body.clientWidth)).toBe(true);
    }
    await tab(view, "chats").focus();
    await page.keyboard.press("Enter");
    await view.getByRole("button", { name: /^Ava/ }).focus();
    await page.keyboard.press("Enter");
    await expect(view.getByRole("heading", { name: "Ava" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(view.getByRole("button", { name: /^Ava/ })).toBeFocused();
});

test("as shipped, parents can't sign in and under-13 sign-up is off: neither is offered nor asked about", async ({ page }) => {
    const seen = await server(page);
    await page.goto("/app/?signin=1&under13=1");
    const sheet = page.locator("#signInDialog");
    await expect(sheet.getByRole("button", { name: "Cancel" })).toBeVisible();
    // The sheet has read the server's settings by now, and would have asked about parents.
    await expect.poll(() => seen.some((call) => call.path === "/config")).toBe(true);
    await page.waitForTimeout(500);
    await expect(page.getByRole("button", { name: "Sign in as a parent" })).toHaveCount(0);
    await sheet.getByRole("button", { name: "Cancel" }).click();
    const signup = page.locator("#signupDialog");
    await expect(signup.getByRole("button", { name: "Get Started!" })).toBeVisible();
    await expect(signup.locator('[data-signup-age="12"]')).toHaveCount(0);
    await expect(page.locator("#parentApprovalDialog")).toHaveCount(0);
    expect(seen.filter((call) => /parent-/.test(call.path))).toEqual([]);
});

// Against a server ---------------------------------------------------------------------------

const CHILD = {
    user_id: "11111111-1111-4111-8111-111111111111", first_name: "<b>Kai</b>", last_name: "Lee", username: "kai", grade: "Junior", school_name: "Demo High",
    permission_status: "linked", profile_picture_url: null, scope: "contacts", unlink_requested: false, can_unlink: true,
};
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const KEYED = "https://stories.validappcdn.com/for-you";

/** The routes a parent uses, plus a signed-out browser. `state` changes answers mid-test. */
async function server(page, state = {}) {
    const seen = [];
    Object.assign(state, { enabled: true, ...state });
    await page.route("https://validappcdn.com/**", (route) => route.fulfill({ status: 200, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: PIXEL }));
    await page.route("**/api/v1/**", async (route) => {
        const request = route.request();
        const { pathname } = new URL(request.url());
        const path = pathname.replace("/api/v1", "");
        const headers = await request.allHeaders();
        seen.push({ path, url: request.url(), method: request.method(), headers, body: request.postData() });
        const answer = (status, body, extra = {}) => route.fulfill({ status, headers: { "Cache-Control": "no-store", ...extra }, contentType: "application/json", body: body === null ? "" : JSON.stringify(body) });
        if (path === "/auth/session") return answer(401, { detail: "Authentication required" }, { "WWW-Authenticate": "Bearer" });
        if (path === "/config") return answer(200, { for_you_enabled: true, posting_identities_enabled: true });
        if (path === "/parent-approvals/policy") return answer(200, { enabled: state.enabled });
        if (path === "/parent-access/request") return answer(200, { attempts_remaining: 4, resend_available_at: new Date(Date.now() + 30_000).toISOString() });
        if (path === "/parent-access/confirm") return answer(200, { access_token: TOKEN });
        if (path === "/parent-access/logout") return answer(200, { logged_out: true });
        if (!path.startsWith("/parent-access/")) return answer(404, { detail: "Not Found" });
        if (state.refuse) return answer(...state.refuse);
        if (headers["x-parent-access-token"] !== TOKEN) return answer(401, { detail: "Parent login required" });
        if (path === "/parent-access/children") return answer(200, { children: state.children || [CHILD], ended_children: [] });
        if (path.endsWith("/chats")) return answer(200, { scope: "contacts", chats: [{ id: "r1", name: '<img src=x onerror="window.pwned=1">', preview: "<script>window.pwned=1</script>" }] });
        if (path.endsWith("/for-you-chats")) return answer(200, { chats: [] });
        if (path.endsWith("/profile")) return answer(200, { ...CHILD, bio: null, friends_count: 2 });
        if (path.endsWith("/for-you-profiles")) return answer(200, { profiles: [{ id: "i1", username: "kai.skates", bio: null, followers: 0, following: 0, posts: 1, has_avatar: false }] });
        if (path.endsWith("/for-you-profiles/i1/posts")) return answer(200, { posts: [{ id: "p1", kind: "carousel", caption: "kickflip", audience: "followers", counts: { views: 3, likes: 1 }, media: [{ url: `${KEYED}/p1.png?v=1&e=9999999999`, content_type: "image/png", request_headers: { "x-valid-media-key": "made-up-key" } }] }], next_cursor: null });
        if (path.endsWith("/chats/r1/messages")) return state.messages ? state.messages(answer) : answer(200, { messages: [{ id: "m1", sender: "Ava", body: "<img src=x onerror=window.pwned=1> https://example.com", sequence: 1 }], next_before: null });
        return answer(404, { detail: "Not Found" });
    });
    return seen;
}

async function signInForReal(page) {
    await page.goto("/app/?signin=1&parents=1");
    await page.getByRole("button", { name: "Sign in as a parent" }).click();
    const dialog = page.locator("#parentSignInDialog");
    await enterCode(dialog, "4155550142");
    await dialog.getByRole("button", { name: "Open parent view" }).click();
    await expect(page.getByRole("button", { name: /onerror/ })).toBeVisible();
    return page.getByRole("main", { name: "Parent view" });
}

const kept = (page) => page.evaluate(() => ({ local: JSON.stringify({ ...localStorage }), session: JSON.stringify({ ...sessionStorage }), cookie: document.cookie, url: location.href, state: JSON.stringify(history.state) }));

test("the parent's token stays in this tab, goes only in its own header, and signing out clears everything", async ({ page }) => {
    const logs = [];
    page.on("console", (message) => logs.push(message.text()));
    const seen = await server(page);
    const view = await signInForReal(page);
    await view.getByRole("button", { name: /onerror/ }).click();
    await expect(view.getByText("<img src=x onerror=window.pwned=1> https://example.com")).toBeVisible();

    const holding = await kept(page);
    expect(holding.session).toContain(TOKEN);
    for (const place of ["local", "cookie", "url", "state"]) expect(holding[place], place).not.toContain("parentv1_");
    const parentCalls = seen.filter((call) => /^\/parent-access\/children/.test(call.path));
    expect(parentCalls.length).toBeGreaterThan(3);
    for (const call of seen) {
        expect(call.url).not.toContain("parentv1_");
        expect(call.headers.authorization).toBeUndefined();
        expect(call.headers.cookie).toBeUndefined();
        expect(call.headers["x-parent-access-token"]).toBe(/^\/parent-access\/children/.test(call.path) ? TOKEN : undefined);
    }
    // Every request was a read: nothing told the server the child saw anything.
    expect(parentCalls.every((call) => call.method === "GET")).toBe(true);
    // Names and messages are text, whatever they say.
    expect(await page.evaluate(() => window.pwned)).toBeUndefined();
    await expect(view.getByRole("heading", { name: "<b>Kai</b>’s Valid" })).toBeVisible();

    // A reload keeps the parent view; the account check never runs beside it.
    seen.length = 0;
    await page.reload();
    await expect(page.getByRole("button", { name: /onerror/ })).toBeVisible();
    expect(seen.some((call) => call.path === "/auth/session")).toBe(false);

    await page.getByRole("button", { name: "Parent account options" }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page.locator("#signupDialog")).toBeVisible();
    await expect(page.locator("#parentView")).toHaveCount(0);
    expect(seen.find((call) => call.path === "/parent-access/logout")?.headers["x-parent-access-token"]).toBe(TOKEN);
    const after = await kept(page);
    expect(after.session + after.local).not.toContain("parentv1_");
    expect(logs.join("\n")).not.toMatch(/parentv1_|onerror|Kai/);
    await page.goBack().catch(() => null);
    await expect(page.locator("#parentView")).toHaveCount(0);
});

for (const [name, refuse] of [["a 401", [401, { detail: "Parent login required" }]], ["the server's expired session", [403, { detail: "Parent session expired. Please log in again." }]]]) {
    test(`${name} ends the parent view, clears it and asks for the number again`, async ({ page }) => {
        const state = {};
        await server(page, state);
        const view = await signInForReal(page);
        state.refuse = refuse;
        await view.getByRole("button", { name: /onerror/ }).click();
        const dialog = page.locator("#parentSignInDialog");
        await expect(dialog.getByRole("alert")).toHaveText("Parent session expired. Please log in again.");
        await expect(page.locator("#parentView")).toHaveCount(0);
        expect((await kept(page)).session).not.toContain("parentv1_");
        await expect(page.getByText("example.com")).toHaveCount(0);

        // The same when the session ended while the tab was away.
        delete state.refuse;
        await enterCode(dialog, "4155550142");
        await dialog.getByRole("button", { name: "Open parent view" }).click();
        await expect(page.getByRole("button", { name: /onerror/ })).toBeVisible();
        state.refuse = refuse;
        await page.reload();
        await expect(dialog.getByRole("alert")).toHaveText("Parent session expired. Please log in again.");
        await expect(page.locator("#parentView")).toHaveCount(0);
    });
}

test("a child who unlinked while the parent was reading leaves the page with everything of theirs", async ({ page }) => {
    const state = {};
    await server(page, state);
    const view = await signInForReal(page);
    Object.assign(state, { children: [], messages: (answer) => answer(403, { detail: "This child is not linked to your parent account" }) });
    await view.getByRole("button", { name: /onerror/ }).click();
    await expect(view.getByText("No linked child accounts to show.")).toBeVisible();
    await expect(view.getByText("Kai")).toHaveCount(0);
    await expect(page.locator(".parents-message")).toHaveCount(0);
});

// page.route can't answer what a service worker fetches; without one the page's own requests are mocked.
async function pageWithoutWorker(browser) {
    const { baseURL, viewport, userAgent, hasTouch, isMobile } = test.info().project.use;
    return (await browser.newContext({ serviceWorkers: "block", baseURL, viewport, userAgent, hasTouch, isMobile })).newPage();
}

test("a For You profile's photo is read with its media key, and shown from this page's memory", async ({ browser }) => {
    const page = await pageWithoutWorker(browser);
    await server(page);
    const files = [];
    await page.route(`${KEYED}/**`, async (route) => {
        const headers = await route.request().allHeaders();
        const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        files.push(headers);
        return route.fulfill({ status: headers["x-valid-media-key"] === "made-up-key" ? 200 : 403, headers: cors, contentType: "image/png", body: PIXEL });
    });
    const view = await signInForReal(page);
    await tab(view, "profile").click();
    await view.getByRole("button", { name: /@kai\.skates/ }).click();
    const picture = screen(view).locator(".parents-tile img");
    await expect(picture).toHaveAttribute("src", /^blob:/);
    await screen(view).locator(".parents-tile").click();
    await expect(page.getByRole("dialog", { name: "<b>Kai</b>’s post" }).locator("img")).toHaveAttribute("src", /^blob:/);
    // Once for the tile and the viewer both, and never with the parent's own token.
    expect(files.map((headers) => [headers["x-valid-media-key"], headers["x-parent-access-token"], headers.cookie])).toEqual([["made-up-key", undefined, undefined]]);
    await page.context().close();
});

test("pulling down reads a list again", async ({ page }) => {
    const seen = await server(page);
    const view = await signInForReal(page);
    const reads = () => seen.filter((call) => call.path.endsWith(`${CHILD.user_id}/chats`)).length;
    expect(reads()).toBe(1);
    await screen(view).locator(".parents-screen-body").evaluate((list) => {
        const touch = (type, y) => {
            const at = new Touch({ identifier: 1, target: list, clientX: 100, clientY: y });
            list.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: type === "touchend" ? [] : [at], changedTouches: [at] }));
        };
        touch("touchstart", 200);
        touch("touchmove", 260);
        touch("touchmove", 330);
        touch("touchend", 330);
    });
    await expect.poll(reads).toBe(2);
    await expect(view.getByRole("status").filter({ hasText: "Updated" })).toHaveCount(1);
});

test("an answer still on its way when the session ends is never shown", async ({ page }) => {
    let release;
    const state = { messages: (answer) => new Promise((resolve) => { release = () => resolve(answer(200, { messages: [{ id: "m1", sender: "Ava", body: "late words", sequence: 1 }], next_before: null })); }) };
    await server(page, state);
    const view = await signInForReal(page);
    await view.getByRole("button", { name: /onerror/ }).click();
    await expect.poll(() => Boolean(release)).toBe(true);
    await page.getByRole("button", { name: "Parent account options" }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await release();
    await expect(page.locator("#signupDialog")).toBeVisible();
    await expect(page.getByText("late words")).toHaveCount(0);
    await expect(page.locator("#parentView")).toHaveCount(0);
});

test("an account and a parent never share a browser: the newer sign-in wins", async ({ page, context }) => {
    const seen = await server(page);
    await signInForReal(page);
    // Another tab signs in to an account.
    const other = await context.newPage();
    await other.route("**/api/v1/**", (route) => route.fulfill({ status: 404, contentType: "application/json", body: "{}" }));
    await other.goto("/robots.txt");
    await other.evaluate((key) => localStorage.setItem(key, "someone"), HINT_KEY);
    await expect(page.locator("#parentView")).toHaveCount(0);
    await expect.poll(() => seen.some((call) => call.path === "/parent-access/logout")).toBe(true);
    await expect(page.locator("#signupDialog")).toBeVisible();
    expect((await kept(page)).session).not.toContain("parentv1_");

    // The other way round: opening the parent view signs that account out first.
    seen.length = 0;
    await page.goto("/app/?signin=1&parents=1");
    await expect(page.locator("#signInDialog")).toBeVisible();
    await page.evaluate((key) => { localStorage.setItem(key, "someone"); localStorage.setItem("valid:pwa:v1:someone:profile", "{}"); }, HINT_KEY);
    await page.getByRole("button", { name: "Sign in as a parent" }).click();
    const dialog = page.locator("#parentSignInDialog");
    await enterCode(dialog, "4155550142");
    await dialog.getByRole("button", { name: "Open parent view" }).click();
    await expect(page.locator("#parentView")).toBeVisible();
    const order = seen.map((call) => call.path);
    expect(order).toContain("/auth/logout");
    expect(order.indexOf("/auth/logout")).toBeLessThan(order.indexOf("/parent-access/children"));
    expect(await page.evaluate((key) => [localStorage.getItem(key), localStorage.getItem("valid:pwa:v1:someone:profile")], HINT_KEY)).toEqual([null, null]);
});

test("the service worker holds none of the parent's answers", async ({ page }) => {
    const seen = await server(page);
    await page.goto("/app/?signin=1&parents=1");
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise((resolve) => { if (navigator.serviceWorker.controller) resolve(); else navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }); })));
    const view = await signInForReal(page);
    await view.getByRole("button", { name: /onerror/ }).click();
    await expect(view.getByText("https://example.com")).toBeVisible();
    expect(seen.filter((call) => call.path.startsWith("/parent-access/children")).length).toBeGreaterThan(3);
    const stored = await page.evaluate(async () => {
        const urls = [];
        for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
        return urls;
    });
    expect(stored.length).toBeGreaterThan(10);
    expect(stored.filter((url) => /\/api\/|\/parents\//.test(url))).toEqual([]);
});

test("the worker is never told to keep the child's photos or handed a media key", async ({ browser }) => {
    const page = await pageWithoutWorker(browser);
    await page.addInitScript(() => {
        window.toWorker = [];
        const worker = Object.assign(new EventTarget(), {
            controller: { postMessage: (message) => window.toWorker.push(message.type) }, ready: new Promise(() => {}), register: () => new Promise(() => {}), getRegistration: async () => null,
        });
        Object.defineProperty(navigator, "serviceWorker", { value: worker });
    });
    await server(page, { children: [{ ...CHILD, profile_picture_url: "https://validappcdn.com/profile-pictures/kai.jpg" }] });
    const view = await signInForReal(page);
    await expect(view.locator(".parents-header img")).toBeVisible();
    await page.waitForTimeout(200);
    const sent = await page.evaluate(() => window.toWorker);
    expect(sent).toContain("VALID_CLEAR_MEDIA_CACHE");
    expect(sent.filter((type) => /VALID_MEDIA_LOADED|VALID_MEDIA_KEY/.test(type))).toEqual([]);
    await page.context().close();
});
