import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";

// For You comments on the web (app/for-you/comments*.js), against the
// localhost demo (app/for-you/comments-demo.js answers as the server does).
// Every string checked is the iPhone app's (ForYouCommentsSheet.swift and
// the files it draws with).

async function openForYou(page, query = "foryou=1") {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&${query}`);
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
}

const debug = (page) => page.evaluate(() => window.__validForYou.debug());
const currentId = async (page) => (await debug(page)).current;
const sheetOf = (page) => page.locator("dialog.fy-comments-sheet");
const rowByText = (page, text) => sheetOf(page).locator(".fy-c-row").filter({ has: page.locator(".fy-c-text", { hasText: text }) });
const scenario = (page, postId, options) => page.evaluate(([id, value]) => window.__validForYouComments.scenario(id, value), [postId, options]);
const failNext = (page, path, failure, method = null) => page.evaluate(([p, f, m]) => window.__validForYouComments.failNext(p, f, m), [path, failure, method]);
const commentRequests = (page) => page.evaluate(() => window.__validForYouComments.requests());

/** Opens the current post's comments (after `options`, a demo scenario). */
async function openComments(page, options = null, query) {
    await openForYou(page, query);
    const id = await currentId(page);
    if (options) await scenario(page, id, options);
    await page.locator(`[data-fy-page="${id}"] [data-fy-action=comments]`).click();
    await expect(sheetOf(page)).toBeVisible();
    return id;
}

async function send(page, text) {
    const field = sheetOf(page).locator("[data-c-draft]");
    await expect(sheetOf(page).locator("[data-c-profile-row]")).not.toContainText("Loading your For You profile…");
    await field.fill(text);
    await sheetOf(page).getByRole("button", { name: "Send comment" }).click();
}

async function menu(page, row) {
    await row.getByRole("button", { name: "Comment actions" }).first().click();
    return page.locator("dialog.safety-action-sheet[open]");
}

test("the iPhone's sheet: title, rows, marks, and threads that page and hide", async ({ page }) => {
    await openComments(page, { count: 3, replies: { 0: 3 } });
    const sheet = sheetOf(page);
    await expect(sheet.getByRole("heading", { level: 2 })).toHaveText(/comments?$/);
    const first = rowByText(page, "this is so good");
    await expect(first.locator(".fy-c-handle")).toHaveText("@maya.makes");
    await expect(first.getByRole("img", { name: "Verified", exact: true })).toBeVisible();
    await expect(first.getByRole("img", { name: "School email verified" })).toBeVisible();
    await expect(first.getByRole("button", { name: "Like comment" })).toContainText("1.2K");
    await expect(sheet.getByRole("button", { name: "Reply" }).first()).toBeVisible();
    await sheet.getByRole("button", { name: "View 3 replies" }).click();
    await expect(sheet.locator(".fy-c-replies .fy-c-row")).toHaveCount(2);
    await sheet.getByRole("button", { name: "View 1 more" }).click();
    await expect(sheet.locator(".fy-c-replies .fy-c-row")).toHaveCount(3);
    // A reply to a reply names whom (@a ▸ @b).
    await expect(sheet.locator(".fy-c-replies .fy-c-whom")).toHaveCount(1);
    await sheet.getByRole("button", { name: "Hide replies" }).click();
    await expect(sheet.locator(".fy-c-replies .fy-c-row")).toHaveCount(0);
    await sheet.getByRole("button", { name: "View 3 replies" }).click();
    await expect(sheet.locator(".fy-c-replies .fy-c-row")).toHaveCount(3);
    const requests = await commentRequests(page);
    expect(requests.filter((request) => request.path.includes("/replies"))).toHaveLength(2);
    await sheet.getByRole("button", { name: "Close comments" }).click();
    await expect(sheet).toHaveCount(0);
});

test("a comment goes out as the For You profile: Posting… at once, then the server's row; the rail counts it", async ({ page }) => {
    const id = await openComments(page, { count: 2 }, "foryou=1&foryoudelay=400");
    const sheet = sheetOf(page);
    const rail = page.locator(`[data-fy-page="${id}"] [data-fy-action=comments] .fy-rail-count`);
    const before = Number(await rail.textContent());
    await expect(sheet.locator("[data-c-draft]")).toHaveAttribute("placeholder", /^Comment as @[a-z0-9._]+…$/);
    // Send shows only once there's something to send.
    await expect(sheet.getByRole("button", { name: "Send comment" })).toHaveCount(0);
    await send(page, "  love this  ");
    await expect(sheet.locator("[data-c-posting]")).toHaveText("Posting…");
    await expect(sheet.locator("[data-c-draft]")).toHaveValue("");
    await expect(rail).toHaveText(String(before + 1));
    await expect(rowByText(page, "love this").locator("time")).toHaveText("now");
    await expect.poll(async () => (await commentRequests(page)).filter((request) => request.method === "POST").length).toBe(1);
    const post = (await commentRequests(page)).find((request) => request.method === "POST");
    expect(post.body).toMatchObject({ body: "love this", nudge: true });
    expect(post.body.posting_identity_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(post.body.client_request_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(post.body.parent_comment_id).toBeUndefined();
    expect((await debug(page)).requests.filter((request) => request.path.includes("/comments")).every((request) => /^web-v\d+$/.test(request.version))).toBe(true);
});

test("Return sends; the count shows near the limit and Send goes away past it", async ({ page }) => {
    await openComments(page, { count: 1 });
    const sheet = sheetOf(page);
    const field = sheet.locator("[data-c-draft]");
    // Until the profile is read, nothing sends (the iPhone's "Loading your For You profile…").
    await expect(field).toHaveAttribute("placeholder", /^Comment as @[a-z0-9._]+…$/);
    await field.fill("x".repeat(251));
    await expect(sheet.locator("[data-c-counter]")).toHaveText("49");
    await field.fill("x".repeat(301));
    await expect(sheet.locator("[data-c-counter]")).toHaveText("-1");
    await expect(sheet.getByRole("button", { name: "Send comment" })).toHaveCount(0);
    await field.fill("quick one");
    await field.press("Enter");
    await expect(rowByText(page, "quick one")).toBeVisible();
    // Quick reactions go into the draft.
    await sheet.getByRole("button", { name: "Add 🔥" }).click();
    await expect(field).toHaveValue("🔥");
});

test("Reply: Replying to @x, the reply goes into its thread with its parent", async ({ page }) => {
    await openComments(page, { count: 2, replies: { 0: 0 } });
    const sheet = sheetOf(page);
    const first = rowByText(page, "this is so good");
    await first.getByRole("button", { name: "Reply" }).click();
    await expect(sheet.locator("[data-c-replying]")).toContainText("Replying to @maya.makes");
    await expect(sheet.locator("[data-c-draft]")).toHaveAttribute("placeholder", "Add a reply…");
    await expect(sheet.locator("[data-c-draft]")).toBeFocused();
    await sheet.getByRole("button", { name: "Cancel reply" }).click();
    await expect(sheet.locator("[data-c-replying]")).toBeHidden();
    await first.getByRole("button", { name: "Reply" }).click();
    await send(page, "same here");
    await expect(sheet.locator(".fy-c-replies .fy-c-row").filter({ hasText: "same here" }).locator("time")).toHaveText("now");
    const post = (await commentRequests(page)).find((request) => request.method === "POST");
    expect(post.body.parent_comment_id).toBeTruthy();
    await expect(sheet.locator("[data-c-replying]")).toBeHidden();
});

test("like and unlike a comment; a refused like goes back", async ({ page }) => {
    await openComments(page, { count: 3 });
    const row = rowByText(page, "the ending 😂").or(rowByText(page, "again!!")).first();
    const like = row.locator("[data-c-like]");
    await expect(like).toHaveAttribute("aria-label", "Like comment");
    await like.click();
    await expect(like).toHaveAttribute("aria-label", "Unlike comment");
    await like.click();
    await expect(like).toHaveAttribute("aria-label", "Like comment");
    await expect.poll(async () => (await commentRequests(page)).filter((request) => request.path.endsWith("/like")).map((request) => request.method)).toEqual(["PUT", "DELETE"]);
    await failNext(page, "/like$", { status: 500, detail: "boom" });
    await like.click();
    await expect(like).toHaveAttribute("aria-label", "Like comment");
});

test("delete your own comment: the iPhone's confirmation, gone, and the note", async ({ page }) => {
    const id = await openComments(page, { count: 1 });
    const rail = page.locator(`[data-fy-page="${id}"] [data-fy-action=comments] .fy-rail-count`);
    const before = Number(await rail.textContent());
    await send(page, "my take");
    const mine = rowByText(page, "my take");
    await expect(mine.locator("time")).toHaveText("now");
    const sheetMenu = await menu(page, mine);
    await expect(sheetMenu.getByRole("button")).toHaveText(["Reply", "Copy text", "Delete comment", "Cancel"]);
    await sheetMenu.getByRole("button", { name: "Delete comment" }).click();
    const confirm = page.locator("dialog.safety-action-sheet[open]");
    await expect(confirm.getByRole("heading")).toHaveText("Delete this comment?");
    await confirm.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(mine).toHaveCount(0);
    await expect(sheetOf(page).locator("[data-c-toast]")).toContainText("Comment deleted");
    await expect.poll(async () => (await commentRequests(page)).some((request) => request.method === "DELETE")).toBe(true);
    await expect(rail).toHaveText(String(before));
});

test("report: the iPhone's reasons; it leaves at once with the note, and comes back if the report fails", async ({ page }) => {
    await openComments(page, { count: 3 });
    const row = rowByText(page, "how did you do that");
    let reasons = await menu(page, row);
    await expect(reasons.getByRole("heading")).toHaveText("@leo_on_keys");
    await expect(reasons.getByText("“how did you do that 😮”")).toBeVisible();
    await expect(reasons.getByRole("button")).toHaveText(["Reply", "Copy text", "Report…", "Block @leo_on_keys", "Cancel"]);
    await reasons.getByRole("button", { name: "Report…" }).click();
    reasons = page.locator("dialog.safety-action-sheet[open]");
    await expect(reasons.getByRole("heading")).toHaveText("Why are you reporting this?");
    await expect(reasons.getByText("You won't see this comment again. Your report is anonymous.")).toBeVisible();
    await failNext(page, "/reports$", { status: 429, detail: { code: "rate_limited", message: "Slow down." } });
    await reasons.getByRole("button", { name: "Bullying or harassment" }).click();
    await expect(sheetOf(page).locator("[data-c-toast]")).toContainText("Couldn't send your report");
    await expect(sheetOf(page).locator("[data-c-toast]")).toContainText("You've sent a lot of reports. Try again in a little while.");
    await expect(row).toBeVisible();
    reasons = await menu(page, row);
    await reasons.getByRole("button", { name: "Report…" }).click();
    await page.locator("dialog.safety-action-sheet[open]").getByRole("button", { name: "Spam or scam" }).click();
    await expect(row).toHaveCount(0);
    await expect(sheetOf(page).locator("[data-c-toast]")).toContainText("Thanks for reporting");
    const report = (await commentRequests(page)).filter((request) => request.path.endsWith("/reports")).at(-1);
    expect(report.body).toEqual({ reason: "spam" });
});

test("block from a comment: the iPhone's words, their comments and their posts leave", async ({ page }) => {
    await openComments(page, { count: 6 });
    const row = rowByText(page, "how did you do that");
    const options = await menu(page, row);
    await options.getByRole("button", { name: "Block @leo_on_keys" }).click();
    const confirm = page.locator("dialog.safety-action-sheet[open]");
    await expect(confirm.getByRole("heading")).toHaveText("Block @leo_on_keys?");
    await expect(confirm.getByText("This hides this account's For You profiles from you and yours from them and removes your For You follows. It doesn't block their main account or change main-profile friendships or chats. You can undo this in For You profiles.")).toBeVisible();
    await confirm.getByRole("button", { name: "Block", exact: true }).click();
    await expect(sheetOf(page).locator("[data-c-toast]")).toContainText("Blocked @leo_on_keys");
    await expect(sheetOf(page).locator(".fy-c-handle", { hasText: "@leo_on_keys" })).toHaveCount(0);
    const block = (await commentRequests(page)).find((request) => request.path.includes("/from-comment/"));
    expect(block.method).toBe("PUT");
    expect(block.path).toMatch(/posting-identities\/a1000000-0000-4000-8000-000000000002\/from-comment\/[^/]+\/block$/);
    const { posts } = await debug(page);
    const owners = await page.evaluate((ids) => ids.map((id) => document.querySelector(`[data-fy-page="${id}"]`)?.textContent || ""), posts);
    expect(owners.some((text) => text.includes("leo_on_keys"))).toBe(false);
});

test("a long press on the words opens the menu; Copy text copies and says so", async ({ page, context, browserName }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
    await openComments(page, { count: 2 });
    const text = rowByText(page, "this is so good").locator(".fy-c-text");
    // Measured once the sheet has slid up (a box read mid-slide lands lower in the row).
    await sheetOf(page).evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)));
    const box = await text.boundingBox();
    const at = { x: box.x + 10, y: box.y + 5 };
    if (test.info().project.name === "android") {
        // A finger held on the words (touch events, as a phone sends them).
        const cdp = await context.newCDPSession(page);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
        await page.waitForTimeout(900);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
        await page.mouse.move(at.x, at.y);
        await page.mouse.down();
        await page.waitForTimeout(900);
        await page.mouse.up();
    }
    const sheetMenu = page.locator("dialog.safety-action-sheet[open]");
    // The menu's module loads on the first hold (slow on a busy machine).
    await expect(sheetMenu.getByRole("heading")).toHaveText("@maya.makes", { timeout: 15_000 });
    await sheetMenu.getByRole("button", { name: "Copy text" }).click();
    await expect(sheetOf(page).locator("[data-c-toast]")).toContainText("Copied");
    if (browserName === "chromium") expect(await page.evaluate(() => navigator.clipboard.readText().catch(() => null))).toBe("this is so good");
});

test("comments off: the iPhone's line in the composer's place and under No comments yet", async ({ page }) => {
    await openComments(page, { count: 0, commentsOff: true });
    const sheet = sheetOf(page);
    await expect(sheet.locator("[data-c-refusal]")).toHaveText("Comments are off for this post.");
    await expect(sheet.locator("[data-c-draft]")).toBeHidden();
    await expect(sheet.locator(".fy-c-empty")).toContainText("No comments yet");
    await expect(sheet.locator(".fy-c-empty")).toContainText("Comments are off for this post.");
});

test("the owner with comments off still comments, with the iPhone's note", async ({ page }) => {
    await openComments(page, { count: 1, commentsOff: true, isOwner: true });
    await expect(sheetOf(page).locator("[data-c-owner-off]")).toHaveText("Comments are off for others. Turn them on in ⋯ on your post.");
    await expect(sheetOf(page).locator("[data-c-draft]")).toBeVisible();
});

for (const [reason, line] of [
    ["comments_followers_only", "Only followers can comment. Follow this profile to comment."],
    ["comments_friends_only", "Only their friends can comment on this post."],
    ["comments_known_only", "Only people they know can comment on this post."],
    ["commenting_restricted", "Your commenting is paused for now."],
    ["post_unavailable", "You can't comment on this post."],
]) {
    test(`who may comment (${reason}): the iPhone's line, no composer`, async ({ page }) => {
        await openComments(page, { count: 1, canComment: false, reason });
        await expect(sheetOf(page).locator("[data-c-refusal]")).toHaveText(line);
        await expect(sheetOf(page).getByRole("button", { name: "Reply" })).toHaveCount(0);
    });
}

test("a refused send: the server's words, the draft and the reply come back", async ({ page }) => {
    await openComments(page, { count: 2, replies: { 0: 0 } });
    const sheet = sheetOf(page);
    await rowByText(page, "this is so good").getByRole("button", { name: "Reply" }).click();
    await failNext(page, "/comments$", { status: 429, detail: { code: "posts_rate_limited", message: "Too many tries. Wait a moment and try again." } }, "POST");
    await send(page, "one more");
    const alert = page.locator("dialog.ui-sheet-alert[open], dialog[open]").filter({ hasText: "Too many tries. Wait a moment and try again." });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText("Something went wrong");
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(sheet.locator("[data-c-draft]")).toHaveValue("one more");
    await expect(sheet.locator("[data-c-replying]")).toContainText("Replying to @maya.makes");
    await expect(sheet.locator("[data-c-posting]")).toHaveCount(0);
    // Send again: the same request id, so a retry never posts twice.
    await sheet.getByRole("button", { name: "Send comment" }).click();
    await expect(sheet.locator(".fy-c-replies .fy-c-row").filter({ hasText: "one more" }).locator("time")).toHaveText("now");
    const posts = (await commentRequests(page)).filter((request) => request.method === "POST");
    expect(posts).toHaveLength(2);
    expect(posts[0].body.client_request_id).toBe(posts[1].body.client_request_id);
});

test("commenting paused (403): the alert, then the iPhone's line in the composer's place", async ({ page }) => {
    await openComments(page, { count: 1 });
    await failNext(page, "/comments$", { status: 403, detail: { code: "commenting_restricted", message: "Your commenting is paused for now." } }, "POST");
    await send(page, "hello");
    const alert = page.locator("dialog[open]").filter({ hasText: "Something went wrong" });
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(sheetOf(page).locator("[data-c-refusal]")).toHaveText("Your commenting is paused for now.");
});

test("This might be hurtful: Edit keeps the words; Post anyway posts it, held, and the author may ask for a review", async ({ page }) => {
    await openComments(page, { count: 1 });
    const sheet = sheetOf(page);
    await send(page, "what a loser");
    const nudge = sheet.locator(".fy-c-nudge");
    await expect(nudge.getByRole("heading")).toHaveText("This might be hurtful");
    await expect(nudge).toContainText("Comments like this can hurt the person who posted. Want to change it before it goes up?");
    await expect(nudge.locator(".fy-c-nudge-words")).toHaveText("what a loser");
    await expect(sheet.locator(".fy-c-row").filter({ hasText: "what a loser" })).toHaveCount(0);
    await nudge.getByRole("button", { name: "Edit" }).click();
    await expect(sheet.locator("[data-c-draft]")).toHaveValue("what a loser");
    await sheet.getByRole("button", { name: "Send comment" }).click();
    await expect(nudge).toBeVisible();
    await nudge.getByRole("button", { name: "Post anyway" }).click();
    const held = rowByText(page, "what a loser");
    await expect(held).toContainText("Only you can see this");
    const posts = (await commentRequests(page)).filter((request) => request.method === "POST");
    expect(posts.map((request) => request.body.nudge_response)).toEqual([undefined, "edited", "posted_anyway"]);
    await held.getByRole("button", { name: "Ask for a review" }).click();
    await expect(held).toContainText("Only you can see this · Review requested");
    await expect(sheet.locator("[data-c-toast]")).toContainText("Review requested");
    await expect(sheet.locator("[data-c-toast]")).toContainText("If it's within the rules, everyone will see it again.");
});

test("a self-harm disclosure shows the shared You're not alone card (support.js), once", async ({ page }) => {
    await openComments(page, { count: 1 });
    await send(page, "i feel like giving up #support");
    const card = page.locator("dialog.fy-support-sheet[open]");
    await expect(card.getByRole("heading")).toHaveText("You're not alone");
    await expect(card.getByRole("link", { name: /Call 988/ })).toHaveAttribute("href", "tel:988");
    // The shared card (support.js): the links both iPhone and Android read.
    await expect(card.getByRole("link", { name: /Text 988/ })).toHaveAttribute("href", "sms:988");
    await expect(card.getByRole("link", { name: /Text HOME to 741741/ })).toHaveAttribute("href", "sms:741741?&body=HOME");
    expect(await page.locator("a[href='sms:741741&body=HOME'], a[href='sms:741741&amp;body=HOME']").count()).toBe(0);
    await card.getByRole("button", { name: "Close" }).click();
    await expect(card).toHaveCount(0);
    await expect(rowByText(page, "i feel like giving up #support")).toBeVisible();
});

test("watch-only accounts read, with the iPhone's line, and can't like", async ({ page }) => {
    await openComments(page, { count: 2 }, "foryou=watch");
    const sheet = sheetOf(page);
    await expect(sheet.locator("[data-c-watch]")).toHaveText("You can read comments. Your account can’t comment on For You.");
    await expect(sheet.locator("[data-c-draft]")).toBeHidden();
    await expect(sheet.getByRole("button", { name: "Comment likes" }).first()).toBeDisabled();
    await expect(sheet.getByRole("button", { name: "Reply" })).toHaveCount(0);
});

test("no For You profile: the iPhone's row, and nothing is sent without one", async ({ page }) => {
    await openComments(page, { count: 1 }, "foryou=noprofile");
    const sheet = sheetOf(page);
    await expect(sheet.locator("[data-c-profile-row]")).toContainText("Comments go out as a For You profile");
    await expect(sheet.getByRole("button", { name: "Create profile" })).toBeVisible();
    await expect(sheet.locator("[data-c-draft]")).toHaveAttribute("placeholder", "Add a comment…");
    await send(page, "hi");
    await page.waitForTimeout(300);
    expect((await commentRequests(page)).filter((request) => request.method === "POST")).toHaveLength(0);
    await expect(sheet.locator("[data-c-draft]")).toHaveValue("hi");
});

test("loading, failed (Try again) and empty states use the iPhone's words", async ({ page }) => {
    await openForYou(page, "foryou=1&foryoudelay=500");
    const id = await currentId(page);
    await scenario(page, id, { count: 4 });
    await failNext(page, "/posts/[^/]+/comments$", { status: 503, detail: "<html>busy</html>" }, "GET");
    await page.locator(`[data-fy-page="${id}"] [data-fy-action=comments]`).click();
    const sheet = sheetOf(page);
    await expect(sheet.getByRole("status", { name: "Loading comments" })).toBeVisible();
    await expect(sheet.getByText("Couldn't load comments")).toBeVisible();
    await sheet.getByRole("button", { name: "Try again" }).click();
    await expect(sheet.locator(".fy-c-row")).toHaveCount(4);
    await sheet.getByRole("button", { name: "Close comments" }).click();

    await scenario(page, id, { count: 0 });
    await page.locator(`[data-fy-page="${id}"] [data-fy-action=comments]`).click();
    await expect(sheetOf(page).locator(".fy-c-empty")).toContainText("No comments yet");
    await expect(sheetOf(page).locator(".fy-c-empty")).toContainText("Be the first to say something nice.");
});

test("pages in as the list scrolls (the server's cursor)", async ({ page }) => {
    await openComments(page, { count: 45 });
    const sheet = sheetOf(page);
    await expect(sheet.locator(".fy-c-thread")).toHaveCount(20);
    await sheet.locator("[data-c-scroll]").evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
    await expect(sheet.locator(".fy-c-thread")).toHaveCount(40);
    await sheet.locator("[data-c-scroll]").evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
    await expect(sheet.locator(".fy-c-thread")).toHaveCount(45);
    const pages = (await commentRequests(page)).filter((request) => request.method === "GET" && /\/posts\/[^/]+\/comments\?/.test(request.path));
    expect(pages.map((request) => new URL(request.path, "http://x").searchParams.get("cursor") || "first")).toEqual(["first", "c20", "c40"]);
});

test("the creator's Community flagged comments: concealed, then Show and Delete", async ({ page }) => {
    await openComments(page, { count: 1, isOwner: true, flagged: 2 });
    const sheet = sheetOf(page);
    const section = sheet.locator(".fy-c-flagged");
    await expect(section).toContainText("Community flagged comments");
    await expect(section).toContainText("These comments were flagged by our community or safety filters as potentially offensive or disturbing. View with discretion.");
    await expect(section).not.toContainText("nobody asked");
    await section.getByRole("button", { name: /Community flagged comments/ }).click();
    await expect(section).toContainText("Only you can see these here. Revealing them doesn't post them.");
    await expect(section).toContainText("nobody asked");
    await section.getByRole("button", { name: "Show comment" }).first().click();
    await expect(sheet.locator("[data-c-toast]")).toContainText("Comment shown");
    await expect(rowByText(page, "you can't even skate")).toBeVisible();
    await section.getByRole("button", { name: "Delete comment" }).click();
    await page.locator("dialog.safety-action-sheet[open]").getByRole("button", { name: "Delete", exact: true }).click();
    await expect(section).toHaveCount(0);
});

test("an author's handle opens their profile over the comments; Back returns to them", async ({ page }) => {
    await openComments(page, { count: 2 });
    await rowByText(page, "this is so good").getByRole("button", { name: "@maya.makes" }).first().click();
    await expect(page.locator(".fy-profile-screen")).toBeVisible();
    const read = (await debug(page)).requests.find((request) => request.path.includes("/from-comment/"));
    expect(read.path).toMatch(/posting-identities\/a1000000-0000-4000-8000-000000000001\/from-comment\/[^/]+$/);
    await page.locator(".fy-profile-screen").getByRole("button", { name: "Back" }).first().click();
    await expect(sheetOf(page)).toBeVisible();
    await expect(rowByText(page, "this is so good")).toBeVisible();
});

test("the panel and its states fit small phones: nothing under the keyboard, 44 px targets", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openComments(page, { count: 3 });
    const sheet = sheetOf(page);
    await sheet.evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)));
    const box = await sheet.boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(568.5);
    expect(box.height).toBeGreaterThanOrEqual(240);
    for (const name of ["Close comments", "Like comment", "Reply"]) {
        const target = await sheet.getByRole("button", { name }).first().boundingBox();
        expect(target.width, name).toBeGreaterThanOrEqual(44);
        expect(target.height, name).toBeGreaterThanOrEqual(44);
    }
    const field = await sheet.locator(".fy-c-field-row").boundingBox();
    expect(field.y + field.height).toBeLessThanOrEqual(box.y + box.height + 0.5);
});

/** `hooks.openCommentsFor`, as the base's openPost calls it for a link with a `comment_id`. */
const openLink = (page, postId, focus) => page.evaluate(async ([id, target]) => {
    const post = (await window.__validForYouComments.request(`/users/demo-user/posts/${id}`).catch(() => null));
    if (!post) return false;
    // It resolves when the sheet closes: don't wait for that.
    void window.__validForYou.openCommentsFor(post, target);
    return true;
}, [postId, focus]);

test("a push opens the comments on its comment: the thread open, the reply marked; a gone one says so", async ({ page }) => {
    await openForYou(page);
    const id = await currentId(page);
    await scenario(page, id, { count: 4, replies: { 0: 3 } });
    const top = (await page.evaluate((postId) => window.__validForYouComments.thread(postId), id))[0];
    // The thread's last reply: past the first page of replies.
    const reply = (await page.evaluate(([postId, rootId]) => window.__validForYouComments.replies(postId, rootId), [id, top.id])).at(-1);
    expect(await openLink(page, id, { commentId: reply.id, rootCommentId: top.id })).toBe(true);
    const sheet = sheetOf(page);
    await expect(sheet.locator(".fy-c-replies .fy-c-row.is-focused")).toContainText(reply.body);
    await sheet.getByRole("button", { name: "Close comments" }).click();
    await expect(sheet).toHaveCount(0);

    expect(await openLink(page, id, { commentId: "f6000000-0000-4000-8000-999999999999" })).toBe(true);
    await expect(sheetOf(page).locator(".fy-c-focus-notice")).toContainText("Comment no longer available");
    await sheetOf(page).getByRole("button", { name: "Dismiss" }).click();
    await expect(sheetOf(page).locator(".fy-c-focus-notice")).toHaveCount(0);
});

test("signed out with the comments open: the sheet and its draft go, and the next account starts clean", async ({ page }) => {
    await openComments(page, { count: 2 });
    await sheetOf(page).locator("[data-c-draft]").fill("a draft from the first account");
    await page.evaluate(async (demoModule) => {
        const { DemoAPI } = await import(demoModule);
        const login = DemoAPI.prototype.demoLogin;
        DemoAPI.prototype.demoLogin = async function (...args) {
            const answer = await login.apply(this, args);
            return { ...answer, user: { ...answer.user, id: "demo-user-b" } };
        };
        window.dispatchEvent(new Event("valid:session-expired"));
    }, modulePath("demo-api.js"));
    await expect(sheetOf(page)).toHaveCount(0);
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    const id = await currentId(page);
    await page.locator(`[data-fy-page="${id}"] [data-fy-action=comments]`).click();
    await expect(sheetOf(page)).toBeVisible();
    await expect(sheetOf(page).locator("[data-c-draft]")).toHaveValue("");
    await expect.poll(async () => (await commentRequests(page)).filter((request) => request.path.includes("/comments")).at(-1)?.path).toMatch(/^\/users\/demo-user-b\//);
});

test("a person blocked anywhere in the app: their comments leave at once (this account's blocks only)", async ({ page }) => {
    await openComments(page, { count: 6 });
    const person = "b2000000-0000-4000-8000-000000000009";
    await expect(rowByText(page, "obsessed")).toBeVisible();
    await page.evaluate((personId) => window.dispatchEvent(new CustomEvent("valid:block-change", { detail: { viewerId: "someone-else", personId, blocked: true } })), person);
    await expect(rowByText(page, "obsessed")).toBeVisible();
    await page.evaluate((personId) => window.dispatchEvent(new CustomEvent("valid:block-change", { detail: { viewerId: "demo-user", personId, blocked: true } })), person);
    await expect(rowByText(page, "obsessed")).toHaveCount(0);
});

// ---- Step 2: @mentions with suggestions, #tags ------------------------------------

test("@ suggestions: after a pause, five at most; a tap puts @handle and a space in place", async ({ page }) => {
    await openComments(page, { count: 1 });
    const sheet = sheetOf(page);
    const field = sheet.locator("[data-c-draft]");
    await expect(field).toHaveAttribute("placeholder", /^Comment as @[a-z0-9._]+…$/);
    await field.pressSequentially("so good @ma");
    const suggestion = sheet.getByRole("button", { name: "Mention @maya.makes" });
    await expect(suggestion).toBeVisible();
    await expect(suggestion).toContainText("Sketchbook, skate and too much matcha.");
    const searches = (await debug(page)).requests.filter((request) => request.path.includes("/for-you-profiles/search"));
    expect(searches.at(-1).path).toContain("q=ma");
    expect(searches.at(-1).path).toContain("limit=5");
    // Escape puts the suggestions away first; the sheet stays.
    await field.press("Escape");
    await expect(sheet.locator("[data-c-mentions]")).toBeHidden();
    await expect(sheet).toBeVisible();
    await field.press("Backspace");
    await field.pressSequentially("a");
    await expect(suggestion).toBeVisible();
    await suggestion.click();
    await expect(field).toHaveValue("so good @maya.makes ");
    await expect(sheet.locator("[data-c-mentions]")).toBeHidden();
    // A handle glued to a word asks nothing.
    await field.fill("me@ma");
    await page.waitForTimeout(500);
    await expect(sheet.locator("[data-c-mentions]")).toBeHidden();
});

test("@ suggestions only as a For You profile", async ({ page }) => {
    await openComments(page, { count: 1 }, "foryou=noprofile");
    await sheetOf(page).locator("[data-c-draft]").pressSequentially("hey @ma");
    await page.waitForTimeout(600);
    await expect(sheetOf(page).locator("[data-c-mentions]")).toBeHidden();
    expect((await debug(page)).requests.some((request) => request.path.includes("/for-you-profiles/search"))).toBe(false);
});

test("a resolved @handle in a comment opens its profile over the comments; #tags link to Discover", async ({ page }) => {
    await openComments(page, { count: 11 });
    const row = rowByText(page, "you have to see this");
    const mention = row.getByRole("button", { name: "@maya.makes" }).last();
    await expect(row.locator(".fy-c-text button[data-c-tag]")).toHaveText("#skate");
    await expect(row.locator(".fy-c-text")).toContainText("#skate");
    await mention.click();
    await expect(page.locator(".fy-profile-screen")).toBeVisible();
    // The profile itself was read; its posts may be asked for before or after this look.
    const reads = (await debug(page)).requests.filter((request) => request.path.includes("/posting-identities/a1000000-0000-4000-8000-000000000001/"));
    expect(reads.some((request) => /\/public(\?|$)/.test(request.path))).toBe(true);
    await page.locator(".fy-profile-screen").getByRole("button", { name: "Back" }).first().click();
    await expect(sheetOf(page)).toBeVisible();
});

test("a sent comment's @handle links once the server resolves it", async ({ page }) => {
    await openComments(page, { count: 1 });
    await send(page, "look @leo_on_keys");
    await expect(rowByText(page, "look @leo_on_keys").locator("time")).toHaveText("now");
    await expect(rowByText(page, "look @leo_on_keys").getByRole("button", { name: "@leo_on_keys" })).toBeVisible();
});

// ---- Step 3: photos, stickers, GIFs, Reply with video ------------------------------

/** For You comments with the server's image and GIF switches (/config) as given. */
async function openWithMedia(page, scenarioOptions, config = { for_you_comment_images_enabled: true, for_you_giphy_gifs_enabled: true }) {
    await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1`);
    await page.evaluate(async ({ demoModule, extra }) => {
        const { DemoAPI } = await import(demoModule);
        const getConfig = DemoAPI.prototype.getConfig;
        DemoAPI.prototype.getConfig = async function (...args) { return Object.assign(await getConfig.apply(this, args), extra); };
    }, { demoModule: modulePath("demo-api.js"), extra: config });
    const dialog = page.locator("#signInDialog[open]");
    await page.waitForTimeout(300);
    await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
    await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
    const id = await currentId(page);
    await scenario(page, id, scenarioOptions);
    await page.locator(`[data-fy-page="${id}"] [data-fy-action=comments]`).click();
    await expect(sheetOf(page)).toBeVisible();
    await expect(sheetOf(page).locator("[data-c-draft]")).toHaveAttribute("placeholder", /^Comment as @[a-z0-9._]+…$/);
    return id;
}

const PHOTO = new URL("./fixtures/for-you/photo1.jpg", import.meta.url).pathname;

test("comments draw their photo, GIF, and the iPhone's lines for ones not shown; a photo opens full screen", async ({ page }) => {
    await openWithMedia(page, { count: 5, media: true });
    const sheet = sheetOf(page);
    await expect(sheet.getByRole("button", { name: "Photo", exact: true })).toBeVisible();
    await expect(sheet.locator("video[data-c-gif]")).toHaveCount(1);
    await expect(sheet.getByText("Image unavailable")).toBeVisible();
    await expect(sheet.getByText("GIF unavailable")).toBeVisible();
    // Reads ask for images and GIFs.
    const read = (await commentRequests(page)).find((request) => /\/posts\/[^/]+\/comments\?/.test(request.path));
    expect(read.path).toContain("images=true");
    expect(read.path).toContain("gifs=true");
    await sheet.getByRole("button", { name: "Photo", exact: true }).click();
    const viewer = page.locator("dialog.fy-c-viewer[open]");
    await expect(viewer.locator("img")).toBeVisible();
    await viewer.getByRole("button", { name: "Close" }).click();
    await expect(viewer).toHaveCount(0);
    await expect(sheet).toBeVisible();
});

test("a photo: re-encoded on the device, Posting… with it, checked, then the comment carries its image_id", async ({ page }) => {
    await openWithMedia(page, { count: 1 });
    const sheet = sheetOf(page);
    await sheet.locator("[data-c-photo-input]").setInputFiles(PHOTO);
    const localPhoto = await sheet.locator(".fy-c-attachment img").getAttribute("src");
    await expect(sheet.getByRole("button", { name: "Send comment" })).toBeVisible();
    await sheet.getByRole("button", { name: "Send comment" }).click();
    await expect(sheet.locator(".fy-c-row").first().locator("img.fy-c-image")).toBeVisible();
    await expect.poll(async () => (await commentRequests(page)).filter((request) => request.method === "POST" && /\/posts\/[^/]+\/comments/.test(request.path)).length).toBe(1);
    const upload = (await commentRequests(page)).find((request) => request.path.endsWith("/post-comment-images"));
    expect(upload.body.image).toMatch(/^file:image\/jpeg:\d+$/);
    const post = (await commentRequests(page)).find((request) => request.method === "POST" && /\/comments/.test(request.path) && request.body?.image_id);
    expect(post.body.image_id).toBeTruthy();
    await expect.poll(() => canLoadImage(page, localPhoto)).toBe(false);
    await expect(sheet.locator(".fy-c-attachment")).toHaveCount(0);
});

test("a blocked photo: Can't post this image; the words come back without it", async ({ page }) => {
    await openWithMedia(page, { count: 1 });
    await page.evaluate(() => window.__validForYouComments.images({ next: "blocked" }));
    const sheet = sheetOf(page);
    await sheet.locator("[data-c-photo-input]").setInputFiles(PHOTO);
    await sheet.locator("[data-c-draft]").fill("look");
    await sheet.getByRole("button", { name: "Send comment" }).click();
    const alert = page.locator("dialog[open]").filter({ hasText: "Can't post this image" });
    await expect(alert).toContainText("This image can't be posted.");
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(sheet.locator("[data-c-draft]")).toHaveValue("look");
    await expect(sheet.locator(".fy-c-attachment")).toHaveCount(0);
});

test("a check that failed: Couldn't check this image; Send again checks the same upload", async ({ page }) => {
    await openWithMedia(page, { count: 1 });
    await page.evaluate(() => window.__validForYouComments.images({ next: "failed" }));
    const sheet = sheetOf(page);
    await sheet.locator("[data-c-photo-input]").setInputFiles(PHOTO);
    await sheet.getByRole("button", { name: "Send comment" }).click();
    const alert = page.locator("dialog[open]").filter({ hasText: "Couldn't check this image" });
    await expect(alert).toContainText("Try again.");
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(sheet.locator(".fy-c-attachment")).toHaveCount(1);
    await sheet.getByRole("button", { name: "Send comment" }).click();
    await expect.poll(async () => (await commentRequests(page)).some((request) => request.path.endsWith("/check"))).toBe(true);
    expect(await page.evaluate(() => window.__validForYouComments.imageUploads().length)).toBe(1);
});

test("image comments paused: the iPhone's line in place of the photo and sticker buttons", async ({ page }) => {
    await openWithMedia(page, { count: 1 });
    // The upload refusal pauses image comments on the open sheet.
    await page.evaluate(() => window.__validForYouComments.images({ paused: true }));
    const sheet = sheetOf(page);
    await sheet.locator("[data-c-photo-input]").setInputFiles(PHOTO);
    await sheet.getByRole("button", { name: "Send comment" }).click();
    await expect(sheet.locator("[data-c-trays]")).toContainText("Photo comments are paused for your account");
    await expect(sheet.getByRole("button", { name: "Add a photo" })).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: "Add a sticker" })).toHaveCount(0);
});

test("a sticker from the tray goes out as the comment's image", async ({ page }) => {
    await openWithMedia(page, { count: 1 });
    const sheet = sheetOf(page);
    await sheet.getByRole("button", { name: "Add a sticker" }).click();
    await sheet.locator(".fy-c-stickers").getByRole("button", { name: "Sticker" }).click();
    await sheet.getByRole("button", { name: "Send comment" }).click();
    await expect.poll(async () => (await page.evaluate(() => window.__validForYouComments.imageUploads())).at(-1)?.sticker).toBe("f7000000-0000-4000-8000-000000000001");
});

test("GIFs: the picker in the list's place, trending then a search; a tap sends the GIF at once", async ({ page }) => {
    await openWithMedia(page, { count: 1 });
    const sheet = sheetOf(page);
    await sheet.getByRole("button", { name: "Add a GIF" }).click();
    const picker = sheet.locator("[data-c-gif-picker]");
    await expect(picker.getByRole("searchbox", { name: "Search GIPHY" })).toBeVisible();
    await expect(picker.getByText("Powered by GIPHY")).toBeVisible();
    await expect(picker.locator(".fy-c-gif-cell")).toHaveCount(24);
    await expect(picker.getByRole("button", { name: "Suggested search: dance" })).toBeVisible();
    await picker.getByRole("searchbox", { name: "Search GIPHY" }).fill("wow");
    await expect(picker.locator(".fy-c-gif-cell")).toHaveCount(6);
    await picker.getByRole("searchbox", { name: "Search GIPHY" }).fill("zzz");
    await expect(picker.getByText("No results")).toBeVisible();
    await expect(picker.getByText("Try one of these")).toBeVisible();
    await picker.getByRole("button", { name: "Clear search" }).click();
    await expect(picker.locator(".fy-c-gif-cell")).toHaveCount(24);
    await sheet.locator("[data-c-draft]").evaluate(() => {});
    await picker.locator(".fy-c-gif-cell").first().click();
    await expect(picker).toBeHidden();
    await expect.poll(async () => (await commentRequests(page)).find((request) => request.method === "POST" && request.body?.gif_id)?.body.gif_id).toBe("gif1");
    await expect(sheet.locator(".fy-c-row").first().locator("video[data-c-gif]")).toBeVisible();
});

test("GIFs: Done while the search has the keyboard closes the picker without an error", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await openWithMedia(page, { count: 1 });
    const sheet = sheetOf(page);
    await sheet.getByRole("button", { name: "Add a GIF" }).click();
    const picker = sheet.locator("[data-c-gif-picker]");
    await picker.getByRole("searchbox", { name: "Search GIPHY" }).fill("wow");
    await picker.locator("[data-c-gif-done]").evaluate((button) => button.click());
    await expect(picker).toBeHidden();
    expect(errors).toEqual([]);
});

test("a GIF refused: the iPhone's line under the composer; off for the account hides the button", async ({ page }) => {
    await openWithMedia(page, { count: 1, gifGone: true });
    const sheet = sheetOf(page);
    await sheet.getByRole("button", { name: "Add a GIF" }).click();
    await sheet.locator(".fy-c-gif-cell").first().click();
    await expect(sheet.locator("[data-c-trays]")).toContainText("That GIF isn't available anymore. Pick another one.");
    await expect(sheet.locator(".fy-c-attachment")).toHaveCount(0);
    await page.evaluate(() => window.__validForYouComments.gifs({ reason: "age" }));
    await sheet.getByRole("button", { name: "Add a GIF" }).click();
    await expect(sheet.getByRole("button", { name: "Add a GIF" })).toHaveCount(0);
});

test("switches off: no photo, sticker or GIF buttons", async ({ page }) => {
    await openWithMedia(page, { count: 1 }, { for_you_comment_images_enabled: false, for_you_giphy_gifs_enabled: false });
    const sheet = sheetOf(page);
    for (const name of ["Add a photo", "Add a sticker", "Add a GIF"]) await expect(sheet.getByRole("button", { name })).toHaveCount(0);
});

test("Reply with video stays hidden until the browser can upload a reply", async ({ page }) => {
    await openWithMedia(page, { count: 2, canVideoReply: true });
    const row = rowByText(page, "this is so good");
    const options = await menu(page, row);
    await expect(options.getByRole("button", { name: "Reply with video" })).toHaveCount(0);
});

test("the GIF grid pages as it scrolls; Powered by GIPHY stays in view", async ({ page }) => {
    await openWithMedia(page, { count: 1 });
    const sheet = sheetOf(page);
    await sheet.getByRole("button", { name: "Add a GIF" }).click();
    const picker = sheet.locator("[data-c-gif-picker]");
    await expect(picker.locator(".fy-c-gif-cell")).toHaveCount(24);
    const pickerBox = await picker.boundingBox();
    const attribution = await picker.getByText("Powered by GIPHY").boundingBox();
    expect(attribution.y + attribution.height).toBeLessThanOrEqual(pickerBox.y + pickerBox.height + 0.5);
    await picker.locator("[data-c-gif-results]").evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
    await expect(picker.locator(".fy-c-gif-cell")).toHaveCount(30);
});

test("at 320 px the GIF picker fits: nothing wider than the screen", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openWithMedia(page, { count: 1 });
    const sheet = sheetOf(page);
    await sheet.getByRole("button", { name: "Add a GIF" }).click();
    await expect(sheet.locator(".fy-c-gif-cell").first()).toBeVisible();
    const box = await sheet.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(-0.5);
    expect(box.x + box.width).toBeLessThanOrEqual(320.5);
    for (const name of ["Close comments", "Close GIFs"]) {
        const target = await sheet.getByRole("button", { name }).boundingBox();
        expect(target.x + target.width, name).toBeLessThanOrEqual(320.5);
    }
});

/** The session ends in place (as for-you.spec.js switchAccount does), optionally signing in as another account. */
async function endSession(page, nextUser = null) {
    await page.evaluate(async ([demoModule, next]) => {
        if (next) {
            const { DemoAPI } = await import(demoModule);
            const login = DemoAPI.prototype.demoLogin;
            DemoAPI.prototype.demoLogin = async function (...args) {
                const answer = await login.apply(this, args);
                return { ...answer, user: { ...answer.user, id: next } };
            };
        }
        window.dispatchEvent(new Event("valid:session-expired"));
    }, [modulePath("demo-api.js"), nextUser]);
}

for (const [label, next] of [["session end", null], ["account switch", "demo-user-b"]]) {
    test(`a full-screen comment photo closes with the comments at ${label}`, async ({ page }) => {
        await openWithMedia(page, { count: 3, media: true });
        await sheetOf(page).getByRole("button", { name: "Photo", exact: true }).click();
        await expect(page.locator("dialog.fy-c-viewer[open]")).toBeVisible();
        await endSession(page, next);
        await expect(page.locator("dialog.fy-c-viewer")).toHaveCount(0);
        await expect(sheetOf(page)).toHaveCount(0);
        if (next) {
            const dialog = page.locator("#signInDialog[open]");
            await page.waitForTimeout(300);
            await ((await dialog.count()) ? dialog : page).getByRole("button", { name: /^sign in$/i }).first().click();
            await expect(page.locator(".fy-page").first()).toBeVisible({ timeout: 20_000 });
            await expect(page.locator("dialog.fy-c-viewer")).toHaveCount(0);
        }
    });
}

// The CSP permits blob: for images but forbids fetch(blob:).
function canLoadImage(page, url) {
    return page.evaluate((src) => {
        const image = new Image();
        image.src = src;
        return image.decode().then(() => true, () => false);
    }, url);
}

test("the sticker switch can turn off just stickers", async ({ page }) => {
    await openWithMedia(page, { count: 1 }, { for_you_comment_images_enabled: true, for_you_comment_user_stickers_enabled: false });
    await expect(sheetOf(page).getByRole("button", { name: "Add a photo" })).toBeVisible();
    await expect(sheetOf(page).getByRole("button", { name: "Add a sticker" })).toHaveCount(0);
});

test("an unsent photo's local copy is let go when the comments close", async ({ page }) => {
    await openWithMedia(page, { count: 1 });
    const sheet = sheetOf(page);
    await sheet.locator("[data-c-photo-input]").setInputFiles(PHOTO);
    const url = await sheet.locator(".fy-c-attachment img").getAttribute("src");
    expect(url).toMatch(/^blob:/);
    expect(await canLoadImage(page, url)).toBe(true);
    await sheet.getByRole("button", { name: "Close comments" }).click();
    await expect(sheet).toHaveCount(0);
    expect(await canLoadImage(page, url)).toBe(false);
});

test("media that isn't https (or this app's own) never reaches src", async ({ page }) => {
    await openWithMedia(page, { count: 3, insecureMedia: true });
    const sheet = sheetOf(page);
    await expect(sheet.locator(".fy-c-row")).toHaveCount(3);
    const sources = await sheet.locator("img, video").evaluateAll((nodes) => nodes.flatMap((node) => [node.getAttribute("src"), node.getAttribute("poster")]).filter(Boolean));
    expect(sources.some((src) => /^(http:\/\/media\.example|javascript:|data:)/.test(src))).toBe(false);
    await expect(sheet.locator("video[data-c-gif]")).toHaveCount(0);
});

for (const [kind, selector, theme] of [
    ["photo", "[data-c-image]", "light"],
    ["GIF", "[data-c-gif]", "dark"],
    ["sticker", ".fy-c-image-button.is-sticker", "dark"],
]) test("holding a comment " + kind + " opens only its actions", async ({ page, context }, info) => {
    test.skip(info.project.name !== "android", "Touchscreen Chromium");
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    const owner = kind === "sticker";
    await openWithMedia(page, owner ? { count: 1 } : { count: 3, media: true });
    const sheet = sheetOf(page);
    if (owner) {
        await sheet.getByRole("button", { name: "Add a sticker" }).click();
        await sheet.locator(".fy-c-stickers").getByRole("button", { name: "Sticker" }).click();
        await sheet.getByRole("button", { name: "Send comment" }).click();
    }
    const attachment = sheet.locator(selector);
    await expect(attachment).toBeVisible();
    await attachment.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    const row = sheet.locator(".fy-c-row").filter({ has: page.locator(selector) });
    await expect(row.locator("[data-c-menu]")).toBeVisible();
    await sheet.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    const box = await attachment.boundingBox();
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const session = await context.newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    const menu = page.locator("dialog.safety-action-sheet[open]");
    await expect(menu).toBeVisible({ timeout: 1800 });
    await session.send("Input.dispatchTouchEvent", { type: kind === "GIF" ? "touchCancel" : "touchEnd", touchPoints: [] });
    await expect(page.locator("dialog.fy-c-viewer[open]")).toHaveCount(0);
    await expect(menu.getByText(owner ? "Delete comment" : "Report…", { exact: true })).toBeVisible();
    if (owner) await expect(menu.getByText("Copy text")).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("hold-" + kind + ".png"), scale: "css" });
    await menu.getByRole("button", { name: "Cancel" }).tap();
    await expect(menu).toHaveCount(0, { timeout: 1200 });
    if (kind === "photo") {
        await attachment.tap();
        await expect(page.locator("dialog.fy-c-viewer[open]")).toBeVisible();
    }
});

test("scrolling from a comment photo cannot open its viewer or actions", async ({ page, context }, info) => {
    test.skip(info.project.name !== "android", "Touchscreen Chromium");
    await openWithMedia(page, { count: 6, media: true });
    const sheet = sheetOf(page);
    await sheet.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    const photo = sheet.locator("[data-c-image]");
    await photo.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    const box = await photo.boundingBox();
    const session = await context.newCDPSession(page);
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (const dy of [30, 60, 90]) await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - dy }] });
    await page.waitForTimeout(600);
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.locator("dialog.fy-c-viewer[open],dialog.safety-action-sheet[open]")).toHaveCount(0);
});
