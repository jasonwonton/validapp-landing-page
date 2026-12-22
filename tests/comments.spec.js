import { expect, test } from "@playwright/test";

const POLL_ROOT = "11111111-1111-4111-8111-111111111111";
const POLL_REPLY = "11111111-1111-4111-8111-111111111113";
const OWN_POLL_ROOT = "11111111-1111-4111-8111-111111111114";
const TBH_REPLY = "22222222-2222-4222-8222-222222222222";

async function signIn(page, suffix = "") {
    await page.goto(`/app/?demo=1&signin=1${suffix}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toHaveAttribute("aria-current", "page");
}

// Comments open from inside the poll, like iOS (rows carry no comment button).
async function openPollComments(page, answerId = "9003") {
    await page.locator(`[data-feed-detail='${answerId}']`).click();
    await page.locator("#feedDetailDialog").getByRole("button", { name: "Open 4 comments" }).click();
}

test("poll comments support bounded threads, replies, reactions, deletion, and reporting", async ({ page }) => {
    await signIn(page);
    await page.getByRole("button", { name: "School", exact: true }).click();
    await openPollComments(page);

    const comments = page.getByRole("dialog", { name: "Comments" });
    await expect(comments).toBeVisible();
    await expect(comments.getByText("This one is so accurate.")).toBeVisible();
    await comments.getByRole("button", { name: "View 2 replies" }).click();
    await expect(comments.getByText("The playlist proves it 🔥")).toBeVisible();

    const root = comments.locator(`[data-comment-id='${POLL_ROOT}']`);
    await root.getByRole("button", { name: "Reply" }).click();
    await comments.getByLabel("Add a comment").fill("Adding a safe, named reply.");
    await comments.getByRole("button", { name: "Send", exact: true }).click();
    await expect(comments.getByText("Adding a safe, named reply.")).toBeVisible();
    await expect(page.locator("#feedDetailDialog [data-comment-count]")).toHaveText("5");

    await root.getByRole("button", { name: "React", exact: true }).click();
    await root.getByRole("button", { name: "Love" }).click();
    await expect(root.getByRole("button", { name: "View 3 reactions" })).toBeVisible();
    await root.getByRole("button", { name: "View 3 reactions" }).click();
    const reactors = page.getByRole("dialog", { name: "Reactions" });
    await expect(reactors.getByText("Maya Chen").first()).toBeVisible();
    await reactors.getByRole("button", { name: "Done" }).click();

    // CommentAction.available for your own comment: Reply, Copy text, Delete comment.
    await comments.locator(`[data-comment-id='${OWN_POLL_ROOT}']`).getByRole("button", { name: /More actions for .+’s comment/ }).click();
    const ownMenu = page.locator("dialog.safety-action-sheet");
    await expect(ownMenu.locator(".safety-action-label")).toHaveText(["Reply", "Copy text", "Delete comment"]);
    await ownMenu.getByRole("button", { name: "Delete comment" }).click();
    await page.locator(".ui-sheet").getByRole("button", { name: "Delete" }).click();
    await expect(comments.locator(`[data-comment-id='${OWN_POLL_ROOT}']`)).toHaveCount(0);
    await expect(page.locator("#feedDetailDialog [data-comment-count]")).toHaveText("4");

    // Someone else's comment: iOS's menu (Report…, Block {first}).
    await root.getByRole("button", { name: /More actions for .+’s comment/ }).first().click();
    await expect(page.locator("dialog.safety-action-sheet .safety-action-label")).toHaveText(["Reply", "Copy text", "Report…", "Block Maya"]);
    await page.getByRole("dialog").getByRole("button", { name: "Report…" }).click();
    // CommentActionSheets: "Why are you reporting this?", one tap per reason.
    const report = page.getByRole("dialog", { name: "Why are you reporting this?" });
    await expect(report).toContainText("Your report is anonymous.");
    await report.getByRole("button", { name: "Bullying or harassment" }).click();
    await expect(root).toHaveCount(0);
    await expect(page.locator("#feedDetailDialog [data-comment-count]")).toHaveText("0");
});

test("comment moderation notice can be acknowledged while restrictions remain authoritative", async ({ page }) => {
    await signIn(page, "&commentnotice=1&commentrestricted=1");
    // iOS CommentModerationNoticeView: over the app at launch, closed only by "I understand".
    const notice = page.getByRole("dialog", { name: "Comment removed" });
    await expect(notice).toContainText("One of your comments was reported and hidden.");
    await page.keyboard.press("Escape");
    await expect(notice).toBeVisible();
    await notice.getByRole("button", { name: "I understand" }).click();
    await expect(notice).toBeHidden();
    await page.getByRole("button", { name: "School", exact: true }).click();
    await openPollComments(page);

    const comments = page.getByRole("dialog", { name: "Comments" });
    await expect(comments.getByRole("alert")).toBeHidden();
    // PollCommentsView: the composer is replaced by when commenting comes back, and Reply goes.
    await expect(comments.getByLabel("Add a comment")).toBeHidden();
    await expect(comments).toContainText("Commenting available again");
    await expect(comments.getByRole("button", { name: "Reply" })).toHaveCount(0);
});

test("a lost create response retries with one stable comment request ID", async ({ page }) => {
    await signIn(page, "&commentfail=1");
    await page.getByRole("button", { name: "School", exact: true }).click();
    await openPollComments(page);
    const comments = page.getByRole("dialog", { name: "Comments" });
    const draft = comments.getByLabel("Add a comment");
    await draft.fill("Retry this comment exactly once.");
    await comments.getByRole("button", { name: "Send", exact: true }).click();
    // PollCommentsView: "Couldn't update comments" with the reason.
    const alert = page.locator(".ui-sheet-alert");
    await expect(alert).toContainText("Couldn't update comments");
    await expect(alert).toContainText("response was lost");
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(draft).toHaveValue("Retry this comment exactly once.");
    await comments.getByRole("button", { name: "Send", exact: true }).click();
    await expect(comments.getByText("Retry this comment exactly once.")).toHaveCount(1);
    await expect(page.locator("#feedDetailDialog [data-comment-count]")).toHaveText("5");
});

test("comment notification routes resolve and highlight the exact poll reply", async ({ page }) => {
    await signIn(page, `&notification=feed_item&question_answer_id=9003&comment_id=${POLL_REPLY}`);

    const comments = page.getByRole("dialog", { name: "Comments" });
    await expect(comments).toBeVisible();
    const reply = comments.locator(`[data-comment-id='${POLL_REPLY}']`);
    await expect(reply).toContainText("The playlist proves it");
    await expect(reply).toHaveClass(/highlighted/);
    await expect(page).not.toHaveURL(/comment_id|question_answer_id|notification=/);
});

test("comment notification routes resolve and highlight the exact TBH reply", async ({ page }) => {
    await signIn(page, `&notification=tbh_response&tbh_response_id=tbh-response-1&activity_id=activity-tbh-1&comment_id=${TBH_REPLY}`);

    const comments = page.getByRole("dialog", { name: "Comments" });
    await expect(comments).toBeVisible();
    const reply = comments.locator(`[data-comment-id='${TBH_REPLY}']`);
    await expect(reply).toContainText("Noah always notices the good stuff.");
    await expect(reply).toHaveClass(/highlighted/);
    await expect(page).not.toHaveURL(/comment_id|activity_id|tbh_response_id|notification=/);
});

test("the independent web comment flag removes the UI without changing parent feed routes", async ({ page }) => {
    await signIn(page, "&comments=0");
    await page.getByRole("button", { name: "School", exact: true }).click();
    await expect(page.locator("[data-comments-target]")).toHaveCount(0);
    await page.locator("[data-feed-detail='9003']").click();
    await expect(page.getByRole("dialog", { name: "Poll details" })).toBeVisible();
    await expect(page.locator("#commentsRoot")).toBeEmpty();
});

test("session expiry removes private comment state from the DOM", async ({ page }) => {
    await signIn(page);
    await page.getByRole("button", { name: "School", exact: true }).click();
    await openPollComments(page);
    await expect(page.getByText("This one is so accurate.")).toBeVisible();

    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));

    await expect(page.getByRole("button", { name: /^sign in$/i })).toBeVisible();
    await expect(page.locator("#commentsRoot")).not.toContainText("This one is so accurate.");
    await expect(page.locator("#commentsDialog")).toBeHidden();
});

async function recordToasts(page) {
    await page.addInitScript(() => {
        window.toasts = [];
        addEventListener("DOMContentLoaded", () => {
            const toast = document.getElementById("toast");
            new MutationObserver(() => { if (toast.textContent) window.toasts.push(toast.textContent); })
                .observe(toast, { childList: true, characterData: true, subtree: true });
        });
    });
}

test("closing the comments stops a comment-link search without a late toast", async ({ page }) => {
    await recordToasts(page);
    // A link to a reply the thread no longer has: the search reads replies.
    await page.goto("/app/?demo=1&signin=1&notification=feed_item&question_answer_id=9003&comment_id=11111111-1111-4111-8111-999999999999");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const replies = DemoAPI.prototype.listPollCommentReplies;
        window.replyReads = 0;
        DemoAPI.prototype.listPollCommentReplies = async function (...args) {
            window.replyReads++;
            await new Promise((resolve) => { window.releaseReplies = resolve; });
            return replies.apply(this, args);
        };
    });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    const comments = page.getByRole("dialog", { name: "Comments" });
    await expect(comments).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.replyReads)).toBe(1);
    await comments.getByRole("button", { name: "Done" }).click();
    await expect(comments).toBeHidden();
    await page.evaluate(() => window.releaseReplies());
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.replyReads)).toBe(1);
    expect(await page.evaluate(() => window.toasts)).not.toContain("That comment is no longer available.");
});

test("a comment-link search shows one replies error, however many threads fail", async ({ page }) => {
    await recordToasts(page);
    await page.goto("/app/?demo=1&signin=1&notification=feed_item&question_answer_id=9003&comment_id=11111111-1111-4111-8111-999999999999");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const list = DemoAPI.prototype.listPollComments;
        // Three threads with replies, and every replies read fails.
        DemoAPI.prototype.listPollComments = async function (...args) {
            const page = await list.apply(this, args);
            return page.map((comment) => ({ ...comment, visible_reply_count: Math.max(1, Number(comment.visible_reply_count || 0)) }));
        };
        window.replyReads = 0;
        DemoAPI.prototype.listPollCommentReplies = async () => { window.replyReads++; throw Object.assign(new Error("offline"), { status: 0 }); };
    });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("dialog", { name: "Comments" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.toasts.length)).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.replyReads)).toBeGreaterThan(1);
    const toasts = await page.evaluate(() => window.toasts);
    expect(new Set(toasts).size).toBe(1);
    expect(toasts.join(" ")).not.toContain("no longer available");
});
