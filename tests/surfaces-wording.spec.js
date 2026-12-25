import { expect, test } from "@playwright/test";

// W7: the iPhone's own lines and states for the Feed, reveals, comments and Play.

async function signIn(page, suffix = "") {
    await page.goto(`/app/?demo=1&signin=1${suffix}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toHaveAttribute("aria-current", "page");
}

async function patchDemo(page, patch, arg = null) {
    await page.evaluate(patch, arg);
}

test("the Inbox says Loading your inbox… and a failed first load is the Error alert", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        DemoAPI.prototype.getPersonalFeed = async () => {
            await new Promise((resolve) => setTimeout(resolve, 600));
            throw Object.assign(new Error("Valid is temporarily unavailable."), { name: "APIError", status: 503 });
        };
    });
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.locator("#feedStatus")).toHaveText("Loading your inbox…");
    const alert = page.locator(".ui-sheet-alert");
    await expect(alert.locator("h2")).toHaveText("Error");
    // userMessage's 5xx line, as UserFacingError's status line on the iPhone.
    await expect(alert.locator(".ui-sheet-message")).not.toBeEmpty();
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(page.locator("#feedStatus")).toHaveText("");
    await expect(page.getByText("Could not load the feed.")).toHaveCount(0);
});

test("the School feed says Loading school feed… and its failure is its own alert", async ({ page }) => {
    await signIn(page);
    await patchDemo(page, async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        DemoAPI.prototype.getSchoolFeed = async () => {
            await new Promise((resolve) => setTimeout(resolve, 600));
            throw Object.assign(new Error("The school feed is paused."), { name: "APIError", status: 409 });
        };
    });
    await page.getByRole("button", { name: "School", exact: true }).click();
    const alert = page.locator(".ui-sheet-alert");
    await expect(alert.locator("h2")).toHaveText("Error");
    await expect(alert.locator(".ui-sheet-message")).toHaveText("The school feed is paused.");
    await alert.getByRole("button", { name: "OK" }).click();
    await expect(alert).toHaveCount(0);
});

test("a failed sender reveal is the iPhone's alert, not a line", async ({ page }) => {
    await signIn(page, "&godmode=1");
    await patchDemo(page, async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        DemoAPI.prototype.revealSender = async () => { throw Object.assign(new Error("This vote can't be revealed anymore."), { name: "APIError", status: 409 }); };
    });
    await page.locator("[data-feed-detail='9001']").click();
    const detail = page.locator("#feedDetailDialog");
    await detail.getByRole("button", { name: "Reveal who sent this (2 remaining)" }).click();
    await page.getByRole("dialog", { name: "Reveal who sent this?" }).getByRole("button", { name: "Use 1 Reveal" }).click();
    const alert = page.locator(".ui-sheet-alert");
    await expect(alert.locator("h2")).toHaveText("Couldn't reveal who sent this");
    await expect(alert.locator(".ui-sheet-message")).toHaveText("This vote can't be revealed anymore.");
    await expect(page.getByText("Could not reveal this sender.")).toHaveCount(0);
});

test("the comment menu offers Reply and Copy text, and replies page with View more replies", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await signIn(page);
    await patchDemo(page, async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const original = DemoAPI.prototype.listPollCommentReplies;
        // One reply a page: the second needs "View more replies".
        DemoAPI.prototype.listPollCommentReplies = async function (userId, targetId, rootId, after, limit) {
            const page = await original.call(this, userId, targetId, rootId, after, limit);
            return page.slice(0, 1);
        };
    });
    await page.getByRole("button", { name: "School", exact: true }).click();
    await page.locator("[data-feed-detail='9003']").click();
    await page.locator("#feedDetailDialog").getByRole("button", { name: "Open 4 comments" }).click();
    const comments = page.getByRole("dialog", { name: "Comments" });
    await comments.getByRole("button", { name: "View 2 replies" }).click();
    const more = comments.getByRole("button", { name: "View more replies" });
    await expect(more).toBeVisible();
    await more.click();
    await expect(comments.getByText("The playlist proves it 🔥")).toBeVisible();

    const root = comments.locator(".comment-thread").first().locator(".comment-row").first();
    await root.getByRole("button", { name: /More actions for .+’s comment/ }).click();
    const menu = page.locator("dialog.safety-action-sheet");
    await expect(menu.locator(".safety-action-label").first()).toHaveText("Reply");
    await menu.getByRole("button", { name: "Copy text" }).click();
    await expect(page.locator("#toast")).toContainText("Copied");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied.length).toBeGreaterThan(0);

    await root.getByRole("button", { name: /More actions for .+’s comment/ }).click();
    await menu.getByRole("button", { name: "Reply" }).click();
    await expect(comments.locator("#commentReplyContext")).toContainText("Replying to");
});

test("a failed comment reaction is Couldn't update comments", async ({ page }) => {
    await signIn(page);
    await patchDemo(page, async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const fail = async () => { throw new TypeError("Failed to fetch"); };
        DemoAPI.prototype.setPollCommentReaction = fail;
        DemoAPI.prototype.setFeedActivityCommentReaction = fail;
    });
    await page.getByRole("button", { name: "School", exact: true }).click();
    await page.locator("[data-feed-detail='9003']").click();
    await page.locator("#feedDetailDialog").getByRole("button", { name: "Open 4 comments" }).click();
    const comments = page.getByRole("dialog", { name: "Comments" });
    const root = comments.locator(".comment-thread").first().locator(".comment-row").first();
    await root.getByRole("button", { name: "React", exact: true }).click();
    await root.getByRole("button", { name: "Love" }).click();
    await expect(page.locator(".ui-sheet-alert h2")).toHaveText("Couldn't update comments");
});

test("Play's load failure is Unable to Load Questions with a working Try Again", async ({ page }) => {
    await signIn(page);
    await patchDemo(page, async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const original = DemoAPI.prototype.getPlayQuestions;
        let calls = 0;
        DemoAPI.prototype.getPlayQuestions = async function (...args) {
            calls += 1;
            if (calls === 1) throw Object.assign(new Error("Valid is temporarily unavailable."), { name: "APIError", status: 503 });
            return original.apply(this, args);
        };
    });
    await page.getByRole("button", { name: "Play", exact: true }).click();
    const failure = page.locator(".play-load-failure");
    await expect(failure.getByRole("heading", { name: "Unable to Load Questions" })).toBeVisible();
    await expect(page.getByText("Could not load Play.")).toHaveCount(0);
    await failure.getByRole("button", { name: "Try Again" }).click();
    await expect(page.locator("#playCard [data-choice]").first()).toBeVisible();
});

test("a failed vote's banner resends it with Try again, and Dismiss hides it", async ({ page }) => {
    await signIn(page);
    await patchDemo(page, async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const original = DemoAPI.prototype.answerQuestion;
        window.__voteRequests = [];
        window.__failVotes = true;
        DemoAPI.prototype.answerQuestion = async function (userId, payload) {
            window.__voteRequests.push(payload.client_request_id || payload.clientRequestId || null);
            if (window.__failVotes) throw Object.assign(new Error("Failed to fetch"), { name: "TypeError" });
            return original.call(this, userId, payload);
        };
    });
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.locator("#playCard [data-choice]").first().click();
    const banner = page.locator("#voteFailureBanner");
    await expect(banner).toContainText("Your vote didn't go through");
    await page.evaluate(() => { window.__failVotes = false; });
    await banner.getByRole("button", { name: "Try again" }).click();
    await expect(banner).toHaveCount(0);
    // Three attempts on its own (VoteSubmitRetryPolicy.maximumAttempts), then Try again's one, which goes out a moment
    // after the banner: the vote is looked up on the device first.
    await expect.poll(() => page.evaluate(() => window.__voteRequests.length)).toBe(4);
    const requests = await page.evaluate(() => window.__voteRequests);
    // The same vote, the same request id: the server counts it once.
    expect(new Set(requests).size).toBe(1);

    // A refused vote (422) is skipped, with no Try again.
    await patchDemo(page, async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        DemoAPI.prototype.answerQuestion = async () => { throw Object.assign(new Error("Invalid vote"), { name: "APIError", status: 422 }); };
    });
    await expect(page.locator("#playCard .play-card:not(.play-card-leaving) [data-choice]").first()).toBeEnabled();
    await page.locator("#playCard .play-card:not(.play-card-leaving) [data-choice]").first().click();
    await expect(banner).toContainText("Your vote didn't go through");
    await expect(banner).toContainText("This question was skipped.");
    await expect(banner.getByRole("button", { name: "Try again" })).toHaveCount(0);
    await banner.getByRole("button", { name: "Dismiss" }).click();
    await expect(banner).toHaveCount(0);
});

test("a nominate short of aura says how much you have", async ({ page }) => {
    await signIn(page, "&aura=40");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: /Nominate/ }).click();
    const sheet = page.getByRole("dialog", { name: "Nominate Someone" });
    await sheet.locator("[data-nomination]").first().click();
    await expect(page.locator("#nominationStatus")).toHaveText("You need 100 aura to nominate someone. You have 40 aura.");
});

test("the vote-lock alerts card is titled Vote alerts", async ({ page }) => {
    await page.goto("/app/?demo=1&locked=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    const card = page.locator(".feed-gate-notification").first();
    if (await card.isVisible()) await expect(card.locator("strong")).toHaveText(/^(Vote alerts|Notifications are off)$/);
    await expect(page.getByText("Turn on vote alerts")).toHaveCount(0);
});

test("a lost connection is resent on its own before any banner; a 409 counts as stored", async ({ page }) => {
    await signIn(page);
    await patchDemo(page, async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const original = DemoAPI.prototype.answerQuestion;
        window.__voteRequests = [];
        DemoAPI.prototype.answerQuestion = async function (userId, payload) {
            window.__voteRequests.push(payload.client_request_id);
            if (window.__mode === "flaky" && window.__voteRequests.length < 3) throw new TypeError("Failed to fetch");
            if (window.__mode === "answered") throw Object.assign(new Error("Question already answered"), { name: "APIError", status: 409 });
            return original.call(this, userId, payload);
        };
    });
    await page.evaluate(() => { window.__mode = "flaky"; });
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.locator("#playCard [data-choice]").first().click();
    await expect.poll(() => page.evaluate(() => window.__voteRequests.length), { timeout: 5_000 }).toBe(3);
    expect(new Set(await page.evaluate(() => window.__voteRequests)).size).toBe(1);
    await page.waitForTimeout(300);
    await expect(page.locator("#voteFailureBanner")).toHaveCount(0);

    await page.evaluate(() => { window.__mode = "answered"; window.__voteRequests = []; });
    await expect(page.locator("#playCard .play-card:not(.play-card-leaving) [data-choice]").first()).toBeEnabled();
    await page.locator("#playCard .play-card:not(.play-card-leaving) [data-choice]").first().click();
    await expect.poll(() => page.evaluate(() => window.__voteRequests.length)).toBe(1);
    await page.waitForTimeout(300);
    await expect(page.locator("#voteFailureBanner")).toHaveCount(0);
});

test("one Error alert at a time: a second feed failure while one is open adds none", async ({ page }) => {
    await signIn(page);
    await patchDemo(page, async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        DemoAPI.prototype.getSchoolFeed = async () => { throw Object.assign(new Error("The school feed is paused."), { name: "APIError", status: 409 }); };
    });
    await page.getByRole("button", { name: "School", exact: true }).click();
    await expect(page.locator(".ui-sheet-alert")).toHaveCount(1);
    await page.evaluate(() => document.querySelector('[data-school-sort="hottest"], [data-sort="hottest"]')?.click());
    await page.waitForTimeout(500);
    await expect(page.locator(".ui-sheet-alert")).toHaveCount(1);
});
