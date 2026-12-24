import { test, expect } from "@playwright/test";

// Feed rows and the people on them: a row opens its person's profile by id
// (the server decides, not the first 500 classmates), rows about someone
// this account blocked leave the feed until they're unblocked, and a refused
// reactions read never shows the server's sentence.

async function signIn(page, query = "") {
    await page.goto(`/app/?demo=1&signin=1&recap=off${query}`);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
}

async function openSchool(page) {
    await page.getByRole("button", { name: "School", exact: true }).click();
    await expect(page.locator("[data-feed-detail='9003']")).toBeVisible();
}

test("a row for someone outside the loaded classmates opens their profile", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        // A large school: this person isn't in the classmate list the app loads.
        DemoAPI.prototype.getClassmates = async () => [];
    });
    await openSchool(page);
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    const profile = page.locator("#classmateProfileDialog");
    await expect(profile).toBeVisible();
    await expect(profile).toContainText("Maya");
    await expect(page.getByText("This account isn't available")).toHaveCount(0);
});

test("someone the server has no profile for: This account isn't available, and nothing of theirs", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        DemoAPI.prototype.getClassmates = async () => [];
        const read = DemoAPI.prototype.getProfile;
        window.gone = true;
        DemoAPI.prototype.getProfile = async function (userId) {
            if (userId === "classmate-1" && window.gone) throw new APIError("User not found", 404, "User not found");
            return read.call(this, userId);
        };
    });
    await openSchool(page);
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    const profile = page.locator("#classmateProfileDialog");
    await expect(profile.getByRole("heading", { name: "This account isn't available" })).toBeVisible();
    await expect(profile).toContainText("You can't see this profile right now.");
    await expect(profile).not.toContainText("Maya");
    await expect(profile.locator("img")).toHaveCount(0);
    await expect(profile.getByRole("button", { name: "More profile actions" })).toBeHidden();
    await expect(profile.locator(".profile-polls-section").first()).toBeHidden();
    // Its Back is the only button.
    await expect(profile.locator("button:visible")).toHaveCount(1);
    await page.locator("#backToClassmatesButton").click();
    await expect(profile).toBeHidden();

    // Unblocked since: the next opening shows them again.
    await page.evaluate(() => { window.gone = false; });
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    await expect(profile).toContainText("Maya");
    await expect(profile.getByRole("button", { name: "More profile actions" })).toBeVisible();
    await expect(profile.getByText("This account isn't available")).toHaveCount(0);
});

test("a profile that only failed to load keeps their name and says so", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        DemoAPI.prototype.getClassmates = async () => [];
        const read = DemoAPI.prototype.getProfile;
        DemoAPI.prototype.getProfile = async function (userId) {
            if (userId === "classmate-1") throw new APIError("Request failed (500)", 500, "Request failed (500)");
            return read.call(this, userId);
        };
    });
    await openSchool(page);
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    await expect(page.locator("#classmateProfileStatus")).not.toBeEmpty();
    await expect(page.locator("#classmateProfileStatus")).not.toHaveText("Loading profile...");
    await expect(page.locator("#classmateProfileCard")).toContainText("Maya");
    await expect(page.getByText("This account isn't available")).toHaveCount(0);
});

test("a blocked person's rows leave the feed and come back after unblock", async ({ page }) => {
    await signIn(page);
    await openSchool(page);
    await expect(page.locator("[data-feed-detail='9004']")).toBeVisible();

    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    const profile = page.locator("#classmateProfileDialog");
    await profile.getByRole("button", { name: "More profile actions" }).click();
    await page.locator("dialog.safety-action-sheet[open]").getByRole("button", { name: "Block", exact: true }).click();
    await page.getByRole("dialog", { name: "Block Maya?" }).getByRole("button", { name: "Block" }).click();
    await expect(profile).toBeHidden();
    await expect(page.locator("[data-feed-detail='9003']")).toHaveCount(0);
    await expect(page.locator("[data-feed-detail='9004']")).toBeVisible();

    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#privacyButton").click();
    await page.getByRole("dialog", { name: "Privacy", exact: true }).getByRole("button", { name: /^Blocked/ }).click();
    const blocked = page.getByRole("dialog", { name: "Blocked", exact: true });
    await blocked.getByRole("button", { name: "Unblock Maya Chen" }).click();
    await page.getByRole("dialog", { name: "Unblock Maya?" }).getByRole("button", { name: "Unblock" }).click();
    await expect(blocked.getByText("No one blocked")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(blocked).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Privacy", exact: true })).toBeHidden();
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    await expect(page.locator("[data-feed-detail='9003']")).toBeVisible();
});

test("a refused reactions read shows the web's own wording", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        DemoAPI.prototype.getFeedReactors = async () => { throw new APIError("Poll is not visible", 403, "Poll is not visible"); };
    });
    await openSchool(page);
    await page.locator("[data-feed-detail='9003'] [data-reactors]").click();
    const sheet = page.locator("#reactorListDialog");
    await expect(sheet).toContainText("Couldn't load reactions");
    await expect(sheet).toContainText("Please try again.");
    await expect(sheet).not.toContainText("Poll is not visible");
});

test("a refused reactions read closes the sheet when its row is gone", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        DemoAPI.prototype.getFeedReactors = async function () {
            // The person is blocked while the read is out (through the app's
            // own client, as any block this session), so the row is gone.
            await this.blockUser(this.user.id, "classmate-1");
            throw new APIError("Poll is not visible", 403, "Poll is not visible");
        };
    });
    await openSchool(page);
    await page.locator("[data-feed-detail='9003'] [data-reactors]").click();
    await expect(page.locator("#reactorListDialog")).toBeHidden();
    await expect(page.locator("[data-feed-detail='9003']")).toHaveCount(0);
    await expect(page.locator("[data-feed-detail='9004']")).toBeVisible();
});

// Review follow-ups (PR #73): one account's list, no flash, honest previews,
// counts of what is shown, the screen's own words, and closing what's gone.

async function blockMayaFromHerProfile(page) {
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    const profile = page.locator("#classmateProfileDialog");
    await profile.getByRole("button", { name: "More profile actions" }).click();
    await page.locator("dialog.safety-action-sheet[open]").getByRole("button", { name: "Block", exact: true }).click();
    await page.getByRole("dialog", { name: "Block Maya?" }).getByRole("button", { name: "Block" }).click();
    await expect(profile).toBeHidden();
}

async function expireAndSignInAgain(page) {
    await page.evaluate(() => dispatchEvent(new Event("valid:session-expired")));
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
}

test("another account on the same tab never inherits the blocked list", async ({ page }) => {
    await signIn(page);
    await openSchool(page);
    await blockMayaFromHerProfile(page);
    await expect(page.locator("[data-feed-detail='9003']")).toHaveCount(0);
    // Account B signs in after A's session expired, and B's list can't be read.
    await page.evaluate(async (arg) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");

        const save = DemoAPI.prototype.saveSession;
        DemoAPI.prototype.saveSession = function (response) { save.call(this, { ...response, user: { ...response.user, id: "demo-user-b" } }); };
        DemoAPI.prototype.getBlockedUsers = async () => { throw new APIError("Valid is having trouble", 503, "Valid is having trouble"); };
    
    }, null);
    await expireAndSignInAgain(page);
    await openSchool(page);
    await expect(page.locator("[data-feed-detail='9003']")).toBeVisible();
});

test("a returning account's blocked rows never show while its list loads, or when the read fails", async ({ page }) => {
    await signIn(page);
    await openSchool(page);
    await blockMayaFromHerProfile(page);
    // The same account opens the app again (its cache stays): the list answers late (2.5 s), then not at all.
    for (const late of [true, false]) {
        await page.goto("/app/?demo=1&signin=1&recap=off");
        await page.evaluate(async (late) => {
            const { DemoAPI } = await import("/app/demo-api.js");
            const { APIError } = await import("/app/api.js");
            const maya = { user_id: "classmate-1", first_name: "Maya", last_name: "Chen" };
            DemoAPI.prototype.getBlockedUsers = late
                ? async () => { await new Promise((r) => setTimeout(r, 2500)); return [maya]; }
                : async () => { throw new APIError("Valid is having trouble", 503, "Valid is having trouble"); };
        }, late);
        await page.getByRole("button", { name: /^sign in$/i }).click();
        await page.getByRole("button", { name: "School", exact: true }).click();
        await expect(page.locator("[data-feed-detail='9004']")).toBeVisible();
        await expect(page.locator("[data-feed-detail='9003']")).toHaveCount(0);
        if (late) {
            await page.waitForTimeout(2700);
            await expect(page.locator("[data-feed-detail='9003']")).toHaveCount(0);
        }
    }
});

test("an Ask Me sent row opens its person with the row's name, not stand-in counts", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off&asks=mixed");
    await page.evaluate(async (arg) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");

        DemoAPI.prototype.getClassmates = async () => [];
        const read = DemoAPI.prototype.getProfile;
        DemoAPI.prototype.getProfile = async function (userId) { if (userId !== "demo-user") await new Promise((r) => { window.__releaseProfile = r; }); return read.call(this, userId); };
    
    }, null);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.locator('[data-inbox-filter="ask_me"]').click();
    await page.getByRole("group", { name: "Ask Me messages" }).getByRole("button", { name: "Sent" }).click();
    await page.getByRole("button", { name: "Open Noah’s profile" }).click();
    const card = page.locator("#classmateProfileCard");
    await expect(card.locator("h3")).toContainText("Noah");
    await expect(card).not.toContainText("Valid classmate");
    await expect(card.locator(".profile-stat-card strong").first()).not.toContainText("0");
    await page.evaluate(() => window.__releaseProfile());
    await expect(card.locator(".profile-stat-card strong").first()).toContainText("44");
});

test("a feed row's profile shows no stand-in handle or counts while it loads", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async (arg) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");

        DemoAPI.prototype.getClassmates = async () => [];
        const read = DemoAPI.prototype.getProfile;
        DemoAPI.prototype.getProfile = async function (userId) { if (userId !== "demo-user") await new Promise((r) => { window.__releaseProfile = r; }); return read.call(this, userId); };
    
    }, null);
    await openSchool(page);
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    const card = page.locator("#classmateProfileCard");
    await expect(card.locator("h3")).toContainText("Maya Chen");
    await expect(card.locator(".profile-handle")).toHaveText("");
    await expect(card.locator(".profile-stat-card strong").first()).toHaveText("");
    await page.evaluate(() => window.__releaseProfile());
    await expect(card.locator(".profile-handle")).toHaveText("@maya_c");
    await expect(card.locator(".profile-stat-card strong").first()).toContainText("61");
});

for (const blocked of [false, true]) {
    test(`the Feed badge counts only Inbox rows that are shown (voter blocked: ${blocked})`, async ({ page }) => {
        // Play first: the Inbox hasn't been seen on this device, so its polls are unread.
        await page.goto("/app/?demo=1&signin=1&recap=off&tab=play");
        await page.evaluate(async (arg) => {
            const { DemoAPI } = await import("/app/demo-api.js");
            DemoAPI.prototype.getPersonalFeed = async function () {
                return [{ ...this.personalFeed[0], question_answer_id: 9500, timestamp: new Date().toISOString(), voter_id: "classmate-4", voter_name: "Eli Brooks" }];
            };
            if (arg) DemoAPI.prototype.getBlockedUsers = async () => [{ user_id: "classmate-4", first_name: "Eli", last_name: "Brooks" }];
        }, blocked);
        await page.getByRole("button", { name: /^sign in$/i }).click();
        // An unopened TBH request, TBH and Ask Me question count too (FeedTabBadge).
        await expect(page.locator("#feedTabBadge")).toHaveText(blocked ? "3" : "4");
    });
}

test("comments a server refuses show the screen's own line, not the server's", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async (arg) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
DemoAPI.prototype.listFeedActivityComments = async () => { throw new APIError("Feed activity is not visible", 403, "Feed activity is not visible"); };
    }, null);
    await page.locator("[data-tbh-detail]").first().click();
    await page.locator("#tbhDetailDialog [data-comments-target^='activity:']").click();
    await expect(page.locator(".ui-sheet-alert")).toContainText("Couldn't update comments");
    await expect(page.locator(".ui-sheet-alert .ui-sheet-message")).toHaveText("Please try again.");
    await expect(page.getByText("Feed activity is not visible")).toHaveCount(0);
});

test("a refused reactions read for an item no longer loaded says so", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async (arg) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
DemoAPI.prototype.getFeedReactors = async () => { await new Promise((r) => { window.__releaseReactors = r; }); throw new APIError("Poll not found", 400, "Poll not found"); };
    }, null);
    await openSchool(page);
    await page.locator("[data-feed-detail='9003'] [data-reactors]").click();
    const sheet = page.locator("#reactorListDialog");
    await expect(sheet).toContainText("Loading reactions…");
    // The School list is replaced by the Inbox (no 9003) while the read is out.
    await page.evaluate(() => document.querySelector('[data-feed="personal"]').click());
    await expect.poll(() => page.evaluate(() => !document.querySelector("[data-feed-detail='9003']"))).toBe(true);
    await page.evaluate(() => window.__releaseReactors());
    await expect(sheet).toContainText("Couldn't load reactions");
    await expect(sheet).toContainText("Please try again.");
    await expect(sheet).not.toContainText("Poll not found");
});

test("blocking a row's person closes its poll detail back to the feed", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async (arg) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
DemoAPI.prototype.getFeedReactors = async function () { await this.blockUser(this.user.id, "classmate-1"); throw new APIError("Poll is not visible", 403, "Poll is not visible"); };
    }, null);
    await openSchool(page);
    await page.locator("[data-feed-detail='9003'] .feed-question").click();
    const detail = page.getByRole("dialog", { name: "Poll details" });
    await expect(detail).toBeVisible();
    await detail.locator("[data-reactors]").click();
    await expect(detail).toBeHidden();
    await expect(page.locator("#reactorListDialog")).toBeHidden();
    await expect(page.locator("[data-feed-detail='9003']")).toHaveCount(0);
    await expect(page.locator("[data-feed-detail='9004']")).toBeVisible();
});

// A paused account (every signed-in read answers 403 with the parent's
// line) still sees why: only someone else's content refusals are reworded.
const PAUSED = "Your parent paused your account.";

test("a paused account sees the pause after sign-in, in the Feed, the Inbox and Profile", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.evaluate(async (paused) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        const refuse = async () => { throw new APIError(paused, 403, paused); };
        for (const name of ["getProfile", "getPersonalFeed", "getSchoolFeed", "getAnonymousInbox"]) DemoAPI.prototype[name] = refuse;
    }, PAUSED);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    // FeedViewModel's errorAlert ("Error"), with the server's sentence.
    const alert = page.locator(".ui-sheet-alert");
    for (const tab of [null, "School", "Inbox"]) {
        if (tab) await page.getByRole("button", { name: tab, exact: true }).click();
        await expect(alert.locator(".ui-sheet-message")).toHaveText(PAUSED);
        await alert.getByRole("button", { name: "OK" }).click();
        await expect(alert).toHaveCount(0);
    }
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await expect(page.locator("#profileStatus")).toHaveText(PAUSED);
});

test("a paused account opening someone's profile or comments sees the pause, not a stand-in line", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async (paused) => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const { APIError } = await import("/app/api.js");
        const refuse = async () => { throw new APIError(paused, 403, paused); };
        DemoAPI.prototype.getClassmates = async () => [];
        const read = DemoAPI.prototype.getProfile;
        DemoAPI.prototype.getProfile = function (userId) { return userId === this.user?.id ? read.call(this, userId) : refuse(); };
        DemoAPI.prototype.listPollComments = refuse;
        DemoAPI.prototype.getFeedReactors = refuse;
    }, PAUSED);
    await openSchool(page);
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    await expect(page.locator("#classmateProfileStatus")).toHaveText(PAUSED);
    await expect(page.getByText("This account isn't available")).toHaveCount(0);
    await page.locator("#backToClassmatesButton").click();
    await page.locator("[data-feed-detail='9004'] [data-reactors]").click();
    await expect(page.locator("#reactorListDialog")).toContainText(PAUSED);
    await page.keyboard.press("Escape");
    await page.locator("[data-feed-detail='9003'] .feed-question").click();
    await page.locator("#feedDetailDialog [data-comments-target^='poll:']").click();
    await expect(page.locator(".ui-sheet-alert .ui-sheet-message")).toHaveText(PAUSED);
});

test("a block that finishes after the account signed out never joins the next account's list", async ({ page }) => {
    await signIn(page);
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const block = DemoAPI.prototype.blockUser;
        DemoAPI.prototype.blockUser = async function (...args) {
            await new Promise((r) => { window.__releaseBlock = r; });
            return block.apply(this, args);
        };
    });
    await openSchool(page);
    await page.getByRole("button", { name: "Open Maya Chen’s profile." }).click();
    const profile = page.locator("#classmateProfileDialog");
    await profile.getByRole("button", { name: "More profile actions" }).click();
    await page.locator("dialog.safety-action-sheet[open]").getByRole("button", { name: "Block", exact: true }).click();
    await page.getByRole("dialog", { name: "Block Maya?" }).getByRole("button", { name: "Block" }).click();
    await expect.poll(() => page.evaluate(() => typeof window.__releaseBlock)).toBe("function");
    // Account A's session expires and B signs in on the same tab; then A's block answers.
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const save = DemoAPI.prototype.saveSession;
        DemoAPI.prototype.saveSession = function (response) { save.call(this, { ...response, user: { ...response.user, id: "demo-user-b" } }); };
        DemoAPI.prototype.getBlockedUsers = async () => [];
    });
    await expireAndSignInAgain(page);
    await page.evaluate(() => window.__releaseBlock());
    await openSchool(page);
    await page.waitForTimeout(300);
    await expect(page.locator("[data-feed-detail='9003']")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("valid:pwa:v1:demo-user-b:blocked-people") || "")).not.toContain("classmate-1");
});
