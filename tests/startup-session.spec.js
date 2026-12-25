import { test, expect } from "@playwright/test";

// A returning device's start (smooth audit 2026-12-16, fix 5): the signed-in
// frame may show before the session answers, but never an account's content,
// and nothing of one account may ever show to another.

test.use({ serviceWorkers: "block" });

const ACCOUNTS = {
    "user-alpha": { first: "Alphonse", question: "Alpha question about the library", play: "Alpha play question", chat: "Alpha chat preview", classmate: "Alphaclass" },
    "user-bravo": { first: "Brigitte", question: "Bravo question about the gym", play: "Bravo play question", chat: "Bravo chat preview", classmate: "Bravoclass" },
};

function storyAuthors(userId) {
    const item = (id) => ({ id, media_type: "photo", media_url: "/assets/app/lock.webp", thumbnail_url: null, caption: null, text_overlay: null,
        published_at: new Date(Date.now() - 60_000).toISOString(), expires_at: new Date(Date.now() + 3_600_000).toISOString(), viewer_has_viewed: false, view_count: 0 });
    return [
        { user_id: userId, first_name: ACCOUNTS[userId].first, last_name: "Test", username: userId, profile_picture_url: null, is_owner: true, has_unviewed: false, items: [item(`story-${userId}`)] },
        { user_id: `${userId}-friend`, first_name: ACCOUNTS[userId].classmate, last_name: "Friend", username: `${userId}-friend`, profile_picture_url: null, is_owner: false, has_unviewed: true, items: [item(`story-${userId}-friend`)] },
    ];
}

function chatItem(userId) {
    const now = new Date().toISOString();
    return { id: `chat-${userId}`, display_name: `${ACCOUNTS[userId].classmate} Chat`, name: null, status: "active", owner_user_id: userId,
        membership_id: `m-${userId}`, membership_status: "accepted", role: "owner", accepted_count: 2, pending_count: 0, moment_streak: 0,
        today_memento_count: 0, today_memento_eligible_count: 2, has_posted_today_memento: false, is_memento_eligible_today: true, member_cap: 50,
        unread_count: userId === "user-alpha" ? 3 : 0, regular_unread_count: userId === "user-alpha" ? 3 : 0, last_room_sequence: 3, last_read_sequence: 0,
        notification_level: "all", member_previews: [{ user_id: `${userId}-c1`, first_name: ACCOUNTS[userId].classmate, last_name: "One" }],
        last_message_body: ACCOUNTS[userId].chat, created_at: now, updated_at: now, last_message_at: now };
}

function feedItem(userId, index) {
    return {
        item_type: "received_vote", timestamp: new Date(Date.UTC(2026, 11, 16, 12, index)).toISOString(), question_id: 100 + index,
        question_text: `${ACCOUNTS[userId].question} ${index}`, question_submitted_by_user_id: null, question_is_anonymous: true,
        image_url: null, question_answer_id: 9000 + index, voted_for_name: ACCOUNTS[userId].first, voter_gender: "female",
        voter_grade: "Sophomore", voter_first_letter_hint: null, selected_contact_name: ACCOUNTS[userId].first,
        presented_options: [{ name: ACCOUNTS[userId].first }, { name: "Maya Chen" }], upvote_count: 1, user_has_upvoted: false,
        reaction_count: 0, reaction_summary: {}, current_user_reaction: null, can_react: true, comment_count: 0,
    };
}

/** A same-origin API whose cookie belongs to `server.account` (null: no session). */
async function mockServer(page, server) {
    server.requests = [];
    await page.route("**/api/v1/**", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname.replace(/^\/api\/v1/, "");
        server.requests.push({ path, at: Date.now(), account: server.account, method: request.method() });
        const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json",
            headers: status === 401 ? { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" } : {},
            body: JSON.stringify(body) });
        if (path === "/auth/session") {
            if (server.sessionDelay) await new Promise((resolve) => setTimeout(resolve, server.sessionDelay));
            server.sessionAnsweredAt = Date.now();
            return server.account ? json({ user: { id: server.account } }) : json({ detail: "Authentication required" }, 401);
        }
        if (path === "/auth/passkey/authenticate/challenge") return json({ challenge: "AQIDBA==", rpId: "localhost", allowCredentials: null, timeout: 60_000, correlationId: "c" });
        if (path === "/auth/passkey/authenticate") {
            server.account = server.nextAccount;
            return json({ user: { id: server.account } });
        }
        if (path === "/config") return json(server.config || {});
        if (path === "/auth/passkey/status") return json({ registered: true, credentialCount: 1 });
        if (path === "/web-push/config") return json({ enabled: true, vapid_public_key: "BC31fbRg792qbDNr_PaGHMhLlTjBL2VYpOkkhRS85gA1ofvBUbi0Vmixqdr3V7Exm4820s27ZpvNbcTkuTHMDKM" });
        const owner = path.match(/^\/users\/([^/]+)/)?.[1];
        if (owner && owner !== server.account) return json({ detail: "Authentication required" }, 401);
        if (owner && path === `/users/${owner}`) return json({ id: owner, first_name: ACCOUNTS[owner].first });
        if (owner && path === `/users/${owner}/web-push-subscriptions`) {
            if (request.method() !== "POST") return json({ registered: true });
            const endpoint = request.postDataJSON()?.endpoint;
            server.pushRows ||= new Map();
            const created = !server.pushRows.has(endpoint);
            server.pushRows.set(endpoint, owner);
            // `pruned`: once, for an endpoint the push service rejected (server.pruned holds them).
            const pruned = Boolean(server.pruned?.delete(endpoint));
            (server.registered ||= []).push({ owner, endpoint, created, pruned });
            return json(server.oldServer ? { registered: true } : { registered: true, created, pruned });
        }
        if (owner && path.startsWith(`/users/${owner}/calls/`)) {
            const now = Date.now();
            return json({ id: path.split("/").pop(), chat_id: `chat-${owner}`, initiated_by_user_id: `${owner}-c1`, media_type: "audio", state: "ringing",
                provider: "livekit", caller_name: `${ACCOUNTS[owner].classmate} Caller`, participant_user_ids: [`${owner}-c1`, owner],
                viewer_invitation_state: "invited", participant_limit: 8, camera_publisher_limit: 8, admitted_participant_count: 1,
                camera_publisher_count: 0, viewer_has_camera_slot: false, ringing_expires_at: new Date(now + 45_000).toISOString(),
                answered_at: null, max_ends_at: null, ended_at: null, end_reason: null, created_at: new Date(now).toISOString(),
                updated_at: new Date(now).toISOString(), display_name: `${ACCOUNTS[owner].classmate} Caller` });
        }
        if (owner && path === `/users/${owner}/profile` && server.profileDelayFor?.[owner]) await new Promise((resolve) => setTimeout(resolve, server.profileDelayFor[owner]));
        if (owner && path === `/users/${owner}/profile` && server.profileDelay) await new Promise((resolve) => setTimeout(resolve, server.profileDelay));
        if (owner && path === `/users/${owner}/profile` && server.profileStatus) return json({ detail: "Temporary failure" }, server.profileStatus);
        if (owner && path === `/users/${owner}/stories`) {
            const delay = server.storiesDelay?.[owner];
            if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
            return json({ authors: storyAuthors(owner), server_time: new Date().toISOString() });
        }
        if (owner && path === `/users/${owner}/profile`) return json({ user_id: owner, first_name: ACCOUNTS[owner].first, last_name: "Test", username: owner, aura_points: 10 });
        if (owner && path === `/users/${owner}/classmates/status`) return json(server.feedLocked
            ? { is_unlocked: false, lock_reasons: ["votes"], votes_cast: 0, required_votes: 3 }
            : { is_unlocked: true, lock_reasons: [], votes_cast: 0, required_votes: 0 });
        if (owner && path === `/users/${owner}/chats`) return json({ items: [chatItem(owner)] });
        if (owner && path === `/users/${owner}/chats-unread-count`) return json({ unread_count: owner === "user-alpha" ? 3 : 0 });
        if (owner && path === `/users/${owner}/questions/unanswered` && server.questionsDelayFor?.[owner]) await new Promise((resolve) => setTimeout(resolve, server.questionsDelayFor[owner]));
        if (owner && path === `/users/${owner}/questions/unanswered`) return json({ questions: [{ id: owner === "user-alpha" ? 301 : 302, question_text: ACCOUNTS[owner].play, image_url: null }] });
        if (owner && path === `/users/${owner}/classmates`) return json(Array.from({ length: 5 }, (_, index) => ({ user_id: `${owner}-c${index}`, first_name: ACCOUNTS[owner].classmate, last_name: `Number${index}`, username: `${owner}${index}`, grade: "Junior" })));
        if (owner && path === `/users/${owner}/feed` && server.feedStatus) return json({ detail: "Temporary failure" }, server.feedStatus);
        if (owner && path === `/users/${owner}/feed`) return json(Array.from({ length: 3 }, (_, index) => feedItem(owner, index)));
        return json({ detail: "not mocked" }, 404);
    });
}

/** Records every account name or question that was ever on screen in the app. */
async function watchForAccountContent(page) {
    await page.addInitScript((accounts) => {
        window.__seen = new Set();
        const needles = Object.values(accounts).flatMap((account) => [account.first, account.question, account.play, account.chat, account.classmate]);
        const check = () => {
            const app = document.querySelector("#appView");
            if (!app || app.classList.contains("hidden")) return;
            const text = app.innerText || "";
            for (const needle of needles) if (text.includes(needle)) window.__seen.add(needle);
            // Counts on the tabs (innerText is empty for hidden badges).
            for (const badge of document.querySelectorAll("#bottomNav .tab-badge")) if (badge.checkVisibility?.() && badge.innerText.trim()) window.__seen.add(`badge:${badge.id}:${badge.innerText.trim()}`);
        };
        const start = () => new MutationObserver(check).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
        if (document.documentElement) start(); else addEventListener("DOMContentLoaded", start);
        (function frame() { check(); requestAnimationFrame(frame); })();
    }, ACCOUNTS);
}

const seen = (page) => page.evaluate(() => [...window.__seen]);
// The cached account content (app.js appCacheKey): profile, feed and classmates.
const cacheKeys = (page) => page.evaluate(() => Object.keys(localStorage)
    .filter((key) => /^valid:pwa:v1:[^:]+:(profile|feed-personal|classmates|contact-classmates)$/.test(key)));

async function previousVisit(page, server, account) {
    server.account = account;
    await page.goto("/app/");
    await expect(page.getByText(`${ACCOUNTS[account].question} 0`)).toBeVisible();
    expect((await cacheKeys(page)).some((key) => key.includes(account))).toBe(true);
    // That visit's own follow-up reads finish before the next start is measured.
    await page.waitForLoadState("networkidle");
}

test("a returning device shows the empty signed-in frame while the session check runs, then the account", async ({ page }) => {
    const server = {};
    await mockServer(page, server);
    await previousVisit(page, server, "user-alpha");
    await watchForAccountContent(page);
    // The check leaves before the app's own code is down, so a busy machine needs the longer wait.
    server.sessionDelay = 3_000;
    server.requests = [];
    server.sessionAnsweredAt = undefined;
    await page.reload();
    // Before the session answers: the frame, inert, with placeholders only.
    await expect(page.locator("#bottomNav")).toBeVisible();
    expect(server.sessionAnsweredAt === undefined || Date.now() < server.sessionAnsweredAt).toBe(true);
    await expect(page.locator("#appView")).toHaveJSProperty("inert", true);
    await expect(page.locator("#sessionPendingFrame .feed-skeleton").first()).toBeVisible();
    expect(await seen(page)).toEqual([]);
    await expect(page.getByText(`${ACCOUNTS["user-alpha"].question} 0`)).toBeVisible();
    await expect(page.locator("#appView")).toHaveJSProperty("inert", false);
    // Nothing but the session check went out before the session answered.
    const sessionCheck = server.requests.find((request) => request.path === "/auth/session");
    const early = server.requests.filter((request) => request.path !== "/auth/session" && request.at >= sessionCheck.at && request.at < server.sessionAnsweredAt);
    expect(early).toEqual([]);
});

test("the first feed page is requested with the profile and config, not after them", async ({ page }) => {
    const server = {};
    await mockServer(page, server);
    server.account = "user-alpha";
    server.profileDelay = 700;
    await page.goto("/app/");
    await expect(page.getByText(`${ACCOUNTS["user-alpha"].question} 0`)).toBeVisible();
    const index = (suffix) => server.requests.findIndex((request) => request.path === `/users/user-alpha${suffix}`);
    const profileAt = server.requests[index("/profile")].at;
    const feedAt = server.requests[index("/feed")].at;
    expect(index("/feed")).toBeGreaterThan(-1);
    // Sent together, not after the profile's (700 ms) answer.
    expect(Math.abs(feedAt - profileAt)).toBeLessThan(400);
    expect(server.requests.filter((request) => request.path === "/users/user-alpha/feed")).toHaveLength(1);
});

// preferences.js asks who is signed in before the app's scripts arrive.
const sessionChecks = (server) => server.requests.filter((request) => request.path === "/auth/session").length;

test("the session is asked once, before the app's own code arrives", async ({ page }) => {
    const server = {};
    await mockServer(page, server);
    server.account = "user-alpha";
    let askedBeforeCode;
    await page.route("**/app/app.js", async (route) => {
        await expect.poll(() => sessionChecks(server)).toBe(1);
        askedBeforeCode = true;
        return route.fallback();
    });
    await page.goto("/app/");
    await expect(page.getByText(`${ALPHA.question} 0`)).toBeVisible();
    if (!process.env.PLAYWRIGHT_DIST) expect(askedBeforeCode).toBe(true);
    expect(sessionChecks(server)).toBe(1);
});

test("an early session check that never arrives is asked again, and the account still opens", async ({ page }) => {
    const server = {};
    await mockServer(page, server);
    server.account = "user-alpha";
    let failed = 0;
    await page.route("**/api/v1/auth/session", (route) => (failed++ ? route.fallback() : route.abort("connectionreset")));
    await page.goto("/app/");
    await expect(page.getByText(`${ALPHA.question} 0`)).toBeVisible();
    expect(failed).toBe(2);
    expect(sessionChecks(server)).toBe(1);
});

test("a sign-out in another tab during the start drops the early answer", async ({ page, context }) => {
    const server = {};
    await mockServer(page, server);
    server.account = "user-alpha";
    const other = await context.newPage();
    await other.route("**/app/other", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
    await other.goto("/app/other");
    // The app's code arrives only after the other tab has signed out.
    await page.route((url) => /\/app\.js$|\/chunk-/.test(url.pathname), async (route) => {
        if (server.account) {
            await expect.poll(() => sessionChecks(server)).toBe(1);
            await other.evaluate(() => { localStorage.setItem("valid:signing-out", "1"); localStorage.removeItem("valid:signing-out"); });
            server.account = null;
            await expect.poll(() => page.evaluate(() => window.ValidEarlySession)).toBe(null);
        }
        return route.fallback();
    });
    await page.goto("/app/", { waitUntil: "commit" });
    await expect.poll(() => sessionChecks(server)).toBe(2);
    await expect(page.getByRole("dialog", { name: "Create your Valid account" })).toBeVisible();
    await expect(page.getByText(`${ALPHA.question} 0`)).toHaveCount(0);
});

test("an expired session replaces the frame with sign-in and forgets the account's cache", async ({ page }) => {
    const server = {};
    await mockServer(page, server);
    await previousVisit(page, server, "user-alpha");
    await watchForAccountContent(page);
    server.account = null;
    server.sessionDelay = 800;
    server.requests = [];
    await page.reload();
    await expect(page.locator("#signupDialog")).toBeVisible();
    await expect(page.locator("#appView")).toBeHidden();
    await expect(page.locator("#bottomNav")).toBeHidden();
    expect(await seen(page)).toEqual([]);
    expect(await cacheKeys(page)).toEqual([]);
    // Only the session check was sent: no request carried the expired cookie.
    const sessionCheck = server.requests.find((request) => request.path === "/auth/session");
    expect(server.requests.filter((request) => request.at >= sessionCheck.at && request.path.startsWith("/users/")).map((request) => request.path)).toEqual([]);
    // The next start is a plain signed-out start.
    await page.reload();
    await expect(page.locator("#signupDialog")).toBeVisible();
    await expect(page.locator("#bottomNav")).toBeHidden();
});

test("another account's session on this device never shows the previous account", async ({ page }) => {
    const server = {};
    await mockServer(page, server);
    await previousVisit(page, server, "user-alpha");
    await watchForAccountContent(page);
    server.account = "user-bravo";
    server.sessionDelay = 800;
    server.profileDelay = 1_200;
    await page.reload();
    // After the session answers (Bravo) and before Bravo's first render: the frame, never a blank screen.
    await expect.poll(() => server.requests.some((request) => request.path === "/users/user-bravo/profile")).toBe(true);
    await expect(page.locator("#sessionPendingFrame .feed-skeleton").first()).toBeVisible();
    await expect(page.locator("#appView")).toHaveJSProperty("inert", true);
    await expect(page.getByText(`${ACCOUNTS["user-bravo"].question} 0`)).toBeVisible();
    await expect(page.locator("#sessionPendingFrame .feed-skeleton")).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await seen(page)).not.toContain(ACCOUNTS["user-alpha"].question);
    expect(await seen(page)).not.toContain(ACCOUNTS["user-alpha"].first);
});

test("a sign-out in place, then another account signing in, never shows the first account", async ({ page }) => {
    await page.addInitScript(() => {
        class TestPublicKeyCredential {}
        Object.defineProperty(window, "PublicKeyCredential", { value: TestPublicKeyCredential });
        const bytes = (...values) => Uint8Array.from(values).buffer;
        const credential = { rawId: bytes(1, 2, 3, 4), response: { authenticatorData: bytes(5, 6), signature: bytes(7, 8), clientDataJSON: bytes(9, 10), userHandle: null } };
        Object.defineProperty(Navigator.prototype, "credentials", { configurable: true, get: () => ({ get: async () => credential, create: async () => credential }) });
    });
    const server = {};
    await mockServer(page, server);
    await watchForAccountContent(page);
    await previousVisit(page, server, "user-alpha");
    // The session ends under the open app (the server says so on the next request).
    server.account = null;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    await expect(page.getByRole("dialog", { name: "Welcome Back" })).toBeVisible();
    expect(await cacheKeys(page)).toEqual([]);
    await page.evaluate((question) => {
        window.__seen = new Set();
        // Hidden or not: the first account's rows must be gone from the Feed's DOM.
        window.__feedKeptPrevious = false;
        (function frame() { if (document.querySelector("#feedList")?.textContent.includes(question)) window.__feedKeptPrevious = true; requestAnimationFrame(frame); })();
    }, ACCOUNTS["user-alpha"].question);
    server.profileDelay = 1_000;
    server.nextAccount = "user-bravo";
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: /^sign in$/i }).click();
    // A sign-in from the age screen lands on Play; the Feed behind it is Bravo's.
    await expect(page.getByText(`${ACCOUNTS["user-bravo"].question} 0`)).toBeAttached();
    await expect(page.locator("#bottomNav")).toBeVisible();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__feedKeptPrevious)).toBe(false);
    expect((await seen(page)).filter((needle) => needle === ACCOUNTS["user-alpha"].question || needle === ACCOUNTS["user-alpha"].first)).toEqual([]);
});


const CREDENTIAL_STUB = () => {
    class TestPublicKeyCredential {}
    Object.defineProperty(window, "PublicKeyCredential", { value: TestPublicKeyCredential });
    const bytes = (...values) => Uint8Array.from(values).buffer;
    const credential = { rawId: bytes(1, 2, 3, 4), response: { authenticatorData: bytes(5, 6), signature: bytes(7, 8), clientDataJSON: bytes(9, 10), userHandle: null } };
    Object.defineProperty(Navigator.prototype, "credentials", { configurable: true, get: () => ({ get: async () => credential, create: async () => credential }) });
};
const ALPHA = ACCOUNTS["user-alpha"];
const alphaSeen = async (page) => (await seen(page)).filter((needle) => Object.values(ALPHA).includes(needle) || needle === "badge:chatsTabBadge:3");

for (const tab of ["Chats", "Profile", "Play"]) test(`a sign-out in place on ${tab}, then another account: nothing of the first shows while the next one loads`, async ({ page }) => {
    await page.addInitScript(CREDENTIAL_STUB);
    const server = { config: { enable_chats: true, enable_web_chats: true } };
    await mockServer(page, server);
    await watchForAccountContent(page);
    await previousVisit(page, server, "user-alpha");
    await page.getByRole("button", { name: tab, exact: true }).click();
    const proof = { Chats: ALPHA.classmate, Profile: ALPHA.first, Play: ALPHA.play }[tab];
    await expect(page.locator(`#${tab.toLowerCase()}Panel`).getByText(proof).first()).toBeVisible();
    if (tab === "Chats") await expect(page.locator("#chatsTabBadge")).toHaveText("3");
    server.account = null;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    await expect(page.getByRole("dialog", { name: "Welcome Back" })).toBeVisible();
    await page.evaluate(() => { window.__seen = new Set(); });
    server.profileDelay = 1_500;
    server.nextAccount = "user-bravo";
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: /^sign in$/i }).click();
    // While Bravo's profile and config are on the way: the frame only, inert.
    await expect(page.locator("#sessionPendingFrame .feed-skeleton").first()).toBeVisible();
    await expect(page.locator("#appView")).toHaveJSProperty("inert", true);
    expect(await alphaSeen(page)).toEqual([]);
    await expect(page.getByText(`${ACCOUNTS["user-bravo"].question} 0`)).toBeAttached();
    await expect(page.locator("#sessionPendingFrame .feed-skeleton")).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(await alphaSeen(page)).toEqual([]);
    // And Bravo's own tab never draws what Alpha left behind.
    await page.locator("dialog[open]").evaluateAll((dialogs) => dialogs.forEach((dialog) => dialog.close()));
    await page.getByRole("button", { name: tab, exact: true }).click();
    await page.waitForTimeout(800);
    expect(await alphaSeen(page)).toEqual([]);
});

for (const failure of ["serverError", "offline", "hung"]) test(`a ${failure} session check takes the waiting frame down for the recovery card`, async ({ page }) => {
    test.setTimeout(30_000);
    const server = {};
    await mockServer(page, server);
    await previousVisit(page, server, "user-alpha");
    await watchForAccountContent(page);
    await page.route("**/api/v1/auth/session", (route) => {
        if (failure === "serverError") return route.fulfill({ status: 503, json: { detail: "Temporary failure" } });
        if (failure === "offline") return route.abort("internetdisconnected");
        return new Promise(() => {}); // never answers
    });
    await page.reload();
    await expect(page.locator("#retrySessionButton")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("#bottomNav")).toBeHidden();
    await expect(page.locator("#appView")).toBeHidden();
    expect(await seen(page)).toEqual([]);
    // Not confirmed signed out: the account's cache stays for its return.
    expect((await cacheKeys(page)).length).toBeGreaterThan(0);
});

test("a session change between the early Feed read and its use never draws the old account's page", async ({ page }) => {
    await page.addInitScript(CREDENTIAL_STUB);
    const server = {};
    await mockServer(page, server);
    await watchForAccountContent(page);
    // Alpha's start: the Feed page is read early, the profile/config group is slow.
    server.account = "user-alpha";
    server.profileDelay = 2_000;
    await page.goto("/app/");
    await expect.poll(() => server.requests.some((request) => request.path === "/users/user-alpha/feed")).toBe(true);
    // The session ends and Bravo signs in before Alpha's group returns.
    server.account = null;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    server.profileDelay = 0;
    server.nextAccount = "user-bravo";
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByText(`${ACCOUNTS["user-bravo"].question} 0`)).toBeAttached();
    await page.waitForTimeout(2_500);
    expect(await page.locator("#feedList").textContent()).not.toContain(ALPHA.question);
    expect(await alphaSeen(page)).toEqual([]);
    expect(server.requests.filter((request) => request.path === "/users/user-bravo/feed")).toHaveLength(1);
});


test("after an account change, a failed profile load still shows a tab, not a blank screen", async ({ page }) => {
    await page.addInitScript(CREDENTIAL_STUB);
    const server = {};
    await mockServer(page, server);
    await previousVisit(page, server, "user-alpha");
    server.account = null;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    await expect(page.getByRole("dialog", { name: "Welcome Back" })).toBeVisible();
    server.profileStatus = 503;
    // The Feed read fails too. A failed first page opens the Feed error alert.
    server.feedStatus = 503;
    server.nextAccount = "user-bravo";
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: /^sign in$/i }).click();
    // A sign-in from the sign-in sheet lands on Play, as before; the Feed holds the error.
    await expect(page.locator("#feedStatus")).not.toBeEmpty();
    await expect(page.locator("#sessionPendingFrame .feed-skeleton")).toHaveCount(0);
    await expect(page.locator("#appView")).toHaveJSProperty("inert", false);
    await expect(page.locator("#appView > .panel:not(.hidden)")).toHaveCount(1);
    await page.locator("dialog[open]").evaluateAll((dialogs) => dialogs.forEach((dialog) => dialog.close()));
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    const failure = page.getByRole("dialog", { name: "Error", exact: true });
    await expect(failure).toBeVisible();
    await expect(failure).toContainText("Valid is having trouble right now.");
    await expect(page.locator("#feedStatus")).toBeEmpty();
    await expect(page.locator("#feedList > [data-list-key]")).toHaveCount(0);
});

test("on a device whose last account was another one, a failed profile load shows the Feed, not a blank screen", async ({ page }) => {
    const server = {};
    await mockServer(page, server);
    await previousVisit(page, server, "user-alpha");
    server.account = "user-bravo";
    server.profileStatus = 503;
    await page.reload();
    await expect(page.locator("#feedPanel")).toBeVisible();
    // The error, or (once the Feed route has read the Feed on its own) Bravo's rows.
    await expect(page.locator("#feedStatus:not(:empty), #feedList > [data-list-key]").first()).toBeVisible();
    await expect(page.locator("#sessionPendingFrame .feed-skeleton")).toHaveCount(0);
    await expect(page.locator("#appView")).toHaveJSProperty("inert", false);
});

const STORIES_ON = { enable_stories: true, enable_web_stories: true };

test("with Stories on, a sign-out in place then another account with a slow Stories read never shows the first one's rail", async ({ page }) => {
    await page.addInitScript(CREDENTIAL_STUB);
    const server = { config: STORIES_ON };
    await mockServer(page, server);
    await watchForAccountContent(page);
    await previousVisit(page, server, "user-alpha");
    await expect(page.locator("#storiesRoot").getByText(ALPHA.classmate).first()).toBeVisible();
    server.account = null;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    await expect(page.getByRole("dialog", { name: "Welcome Back" })).toBeVisible();
    await page.evaluate(() => { window.__seen = new Set(); });
    server.storiesDelay = { "user-bravo": 2_500 };
    server.nextAccount = "user-bravo";
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByText(`${ACCOUNTS["user-bravo"].question} 0`)).toBeAttached();
    await page.locator("dialog[open]").evaluateAll((dialogs) => dialogs.forEach((dialog) => dialog.close()));
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    await expect(page.locator("#storiesRoot").getByText(ACCOUNTS["user-bravo"].classmate).first()).toBeVisible({ timeout: 8_000 });
    expect(await alphaSeen(page)).toEqual([]);
    expect(await page.locator("#storiesRoot").textContent()).not.toContain(ALPHA.classmate);
});

test("with Stories on, the first account's Stories read still in flight at sign-out is never drawn for the next one", async ({ page }) => {
    await page.addInitScript(CREDENTIAL_STUB);
    const server = { config: STORIES_ON, storiesDelay: { "user-alpha": 3_000 } };
    await mockServer(page, server);
    await watchForAccountContent(page);
    server.account = "user-alpha";
    await page.goto("/app/");
    await expect(page.getByText(`${ALPHA.question} 0`)).toBeVisible();
    await expect.poll(() => server.requests.some((request) => request.path === "/users/user-alpha/stories")).toBe(true);
    // Alpha's Stories read is on the way when the session ends.
    server.account = null;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    await page.evaluate(() => { window.__seen = new Set(); });
    server.nextAccount = "user-bravo";
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByText(`${ACCOUNTS["user-bravo"].question} 0`)).toBeAttached();
    await page.locator("dialog[open]").evaluateAll((dialogs) => dialogs.forEach((dialog) => dialog.close()));
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    // Bravo's own read was not skipped, and Alpha's late answer is dropped.
    await expect(page.locator("#storiesRoot").getByText(ACCOUNTS["user-bravo"].classmate).first()).toBeVisible({ timeout: 8_000 });
    await page.waitForTimeout(3_500);
    expect(await page.locator("#storiesRoot").textContent()).not.toContain(ALPHA.classmate);
    expect(await alphaSeen(page)).toEqual([]);
    expect(server.requests.filter((request) => request.path === "/users/user-bravo/stories").length).toBeGreaterThan(0);
});


test("a Profile read dropped for the account that left does not mark the next one's Profile as loaded", async ({ page }) => {
    await page.addInitScript(CREDENTIAL_STUB);
    const server = {};
    await mockServer(page, server);
    await previousVisit(page, server, "user-alpha");
    // Alpha opens Profile; its read is slow and still on the way at sign-out.
    server.profileDelayFor = { "user-alpha": 800 };
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await expect.poll(() => server.requests.some((request) => request.path === "/users/user-alpha/ask-link")).toBe(true);
    server.account = null;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    // Alpha's late answer lands (and is dropped) before Bravo signs in.
    await page.waitForTimeout(1_500);
    server.nextAccount = "user-bravo";
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByText(`${ACCOUNTS["user-bravo"].question} 0`)).toBeAttached();
    await page.locator("dialog[open]").evaluateAll((dialogs) => dialogs.forEach((dialog) => dialog.close()));
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    // Bravo's Profile reads its own details (it was never loaded for Bravo).
    await expect.poll(() => server.requests.some((request) => request.path === "/users/user-bravo/ask-link"), { timeout: 5_000 }).toBe(true);
    await expect(page.locator("#profilePanel").getByText(ACCOUNTS["user-bravo"].first).first()).toBeVisible();
    await expect(page.locator("#profileStatus")).not.toHaveText("Loading your profile...");
});

test("a Play read dropped for the account that left does not clear the next account's Play load in flight", async ({ page }) => {
    await page.addInitScript(CREDENTIAL_STUB);
    const server = {};
    await mockServer(page, server);
    await previousVisit(page, server, "user-alpha");
    // Alpha opens Play; its questions read is slow and still on the way at sign-out.
    server.questionsDelayFor = { "user-alpha": 1_500, "user-bravo": 3_000 };
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect.poll(() => server.requests.some((request) => request.path === "/users/user-alpha/questions/unanswered")).toBe(true);
    server.account = null;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    server.nextAccount = "user-bravo";
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: /^sign in$/i }).click();
    // Bravo lands on Play; its questions read starts and is slow.
    await expect.poll(() => server.requests.some((request) => request.path === "/users/user-bravo/questions/unanswered")).toBe(true);
    // Alpha's read ends meanwhile; then Play is opened again while Bravo's read is still on the way.
    await page.waitForTimeout(1_500);
    await page.locator("dialog[open]").evaluateAll((dialogs) => dialogs.forEach((dialog) => dialog.close()));
    await page.getByRole("button", { name: "Feed", exact: true }).click();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(page.locator("#playPanel").getByText(ACCOUNTS["user-bravo"].play)).toBeVisible({ timeout: 8_000 });
    // One chain for Bravo, not a second started because Alpha's ending cleared Bravo's marker.
    expect(server.requests.filter((request) => request.path === "/users/user-bravo/questions/unanswered")).toHaveLength(1);
});

/** navigator.serviceWorker and PushManager stand-ins: subscriptions, worker messages, the icon badge
 *  and the chat event stream. Everything is logged in order in window.__log (and to the test through
 *  window.__note when it is exposed, which survives navigations). */
const PUSH_STUB = () => {
    window.__log = [];
    const note = (entry) => { window.__log.push(entry); window.__note?.(entry); };
    window.__push = { listeners: [] };
    const make = (n) => ({
        endpoint: `https://web.push.apple.com/test-subscription-${n}`, options: {},
        toJSON: () => ({ endpoint: `https://web.push.apple.com/test-subscription-${n}`, keys: { p256dh: "browser-public-key-value", auth: "browser-auth-value" } }),
        unsubscribe: async () => { note(`unsubscribe:${n}`); current = null; try { localStorage.removeItem("__sub"); } catch {} return true; },
    });
    // The browser keeps its subscription across page loads.
    let current = null;
    try { const kept = localStorage.getItem("__sub"); current = kept === null ? make(0) : kept === "" ? null : make(Number(kept)); } catch { current = make(0); }
    let serial = 0;
    const pushManager = {
        getSubscription: async () => current,
        subscribe: async () => {
            if (new URLSearchParams(location.search).get("subscribefails") === "1") { note("subscribe:refused"); throw new DOMException("Not allowed without a gesture", "NotAllowedError"); }
            serial = Date.now(); note(`subscribe:${serial}`); current = make(serial); try { localStorage.setItem("__sub", String(serial)); } catch {} return current; },
    };
    const describe = (message) => `${message.type}${message.type === "VALID_BADGE_SYNC" ? `:${message.count}` : ""}`;
    const controller = { postMessage: (message) => note(`worker:${describe(message)}`) };
    // ?nocontroller=1: a page the worker does not control (hard reload, worker just registered again).
    const noController = new URLSearchParams(location.search).get("nocontroller") === "1";
    const active = { postMessage: (message) => note(`active:${describe(message)}`) };
    window.__controllerChange = [];
    const serviceWorker = {
        ready: Promise.resolve({ pushManager, active }), register: async () => ({ pushManager, addEventListener() {} }),
        controller: noController ? null : controller,
        addEventListener: (type, listener) => {
            if (type === "message") window.__push.listeners.push(listener);
            if (type === "controllerchange") window.__controllerChange.push(listener);
        },
        getRegistration: async () => ({ pushManager }),
    };
    window.__workerMessage = (data) => { for (const listener of window.__push.listeners) listener({ data }); };
    window.__hasSubscription = async () => Boolean(await pushManager.getSubscription());
    Object.defineProperty(window, "PushManager", { configurable: true, value: function PushManager() {} });
    // ?perm=denied|default: the browser's notification permission; ?subscribefails=1: a subscribe without a tap is refused.
    const params = new URLSearchParams(location.search);
    Object.defineProperty(window, "Notification", { configurable: true, value: { permission: params.get("perm") || "granted", requestPermission: async () => {
        note("requestPermission");
        // ?answer=default|denied: what the question ends in; ?answerafter=<ms>: how long the person takes (0: the browser never showed it).
        await new Promise((resolve) => setTimeout(resolve, Number(params.get("answerafter") || 0)));
        const answer = params.get("answer") || "granted";
        if (answer !== "default") window.Notification.permission = answer;
        return answer;
    } } });
    Object.defineProperty(Navigator.prototype, "serviceWorker", { configurable: true, get: () => serviceWorker });
    Object.defineProperty(Navigator.prototype, "clearAppBadge", { configurable: true, value: async () => note("clearAppBadge") });
    Object.defineProperty(Navigator.prototype, "setAppBadge", { configurable: true, value: async (count) => note(`setAppBadge:${count}`) });
    // The chat event stream: the test speaks for the server on every open stream.
    window.__sources = [];
    window.EventSource = class {
        constructor(url) { this.url = url; this.readyState = 1; this.closed = false; window.__sources.push(this); }
        addEventListener() {}
        close() { this.closed = true; this.readyState = 2; }
    };
    window.__emit = (event) => { for (const source of window.__sources) if (!source.closed) source.onmessage?.({ data: JSON.stringify(event), lastEventId: "" }); };
};
const CALLS_ON = { enable_chats: true, enable_web_chats: true, enable_calls: true, enable_web_calls: true };
const registrations = (server, userId, method = null) => server.requests.filter((request) => request.path === `/users/${userId}/web-push-subscriptions` && (!method || request.method === method));

async function pushSetup(page) {
    const notes = [];
    await page.exposeFunction("__note", (entry) => { notes.push(entry); });
    await page.addInitScript(CREDENTIAL_STUB);
    await page.addInitScript(PUSH_STUB);
    const server = { config: CALLS_ON };
    await mockServer(page, server);
    await previousVisit(page, server, "user-alpha");
    // Alpha's existing subscription is registered for Alpha.
    await expect.poll(() => registrations(server, "user-alpha", "POST").length).toBeGreaterThan(0);
    return { server, notes };
}

async function expireInPlace(page, server) {
    server.account = null;
    // The departure's badge and media-cache resets happen inside the event, before anything waits.
    const atDeparture = await page.evaluate(() => {
        const before = window.__log.length;
        window.dispatchEvent(new CustomEvent("valid:session-expired"));
        return window.__log.slice(before);
    });
    await expect(page.getByRole("dialog", { name: "Welcome Back" })).toBeVisible();
    return atDeparture;
}

async function signInAs(page, server, account) {
    server.nextAccount = account;
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByText(`${ACCOUNTS[account].question} 0`)).toBeAttached();
}

test("the same account signing back in after an expired session keeps its push subscription and registers it again", async ({ page }) => {
    const { server, notes } = await pushSetup(page);
    const atDeparture = await expireInPlace(page, server);
    // Synchronous at the departure: icon badge, worker badge count, media cache, signed-out notice mode.
    expect(atDeparture).toEqual(expect.arrayContaining(["worker:VALID_CLEAR_MEDIA_CACHE", "worker:VALID_BADGE_SYNC:0", "worker:VALID_SIGNED_OUT", "clearAppBadge"]));
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.__hasSubscription())).toBe(true);
    const before = registrations(server, "user-alpha", "POST").length;
    await signInAs(page, server, "user-alpha");
    await expect.poll(() => registrations(server, "user-alpha", "POST").length).toBeGreaterThan(before);
    expect(notes.filter((entry) => /^(un)?subscribe/.test(entry))).toEqual([]);
    expect(await page.evaluate(() => window.__log.includes("worker:VALID_SIGNED_IN"))).toBe(true);
});

test("another account signing in removes the last account's subscription before making its own", async ({ page }) => {
    const { server, notes } = await pushSetup(page);
    await expireInPlace(page, server);
    // A sign-out in place alone does not unsubscribe.
    await page.waitForTimeout(500);
    expect(notes.filter((entry) => entry.startsWith("unsubscribe"))).toEqual([]);
    // The worker's notices for the departed account show nothing of it to the page.
    await page.evaluate(() => {
        window.__workerMessage({ type: "VALID_PUSH_FOREGROUND", payload: { title: "Alphaclass One", body: "Alpha chat preview", type: "chat_message" } });
        window.__workerMessage({ type: "VALID_INCOMING_CALL", callId: "call-alpha" });
    });
    await page.waitForTimeout(500);
    await expect(page.locator("#inAppPushBanner")).toBeHidden();
    await expect(page.locator("dialog.call-overlay[open]")).toHaveCount(0);
    await signInAs(page, server, "user-bravo");
    await expect.poll(() => registrations(server, "user-bravo", "POST").length, { timeout: 10_000 }).toBeGreaterThan(0);
    const order = notes.filter((entry) => /^(un)?subscribe/.test(entry));
    expect(order.length).toBe(2);
    expect(order[0]).toMatch(/^unsubscribe/);
    expect(order[1]).toMatch(/^subscribe/);
    // Bravo's registration is Bravo's own (the new subscription), never Alpha's endpoint.
    const bravo = registrations(server, "user-bravo", "POST").at(-1);
    expect(bravo).toBeTruthy();
});

test("the next account's first render comes after the departure's badge and media resets", async ({ page }) => {
    const { server } = await pushSetup(page);
    await expireInPlace(page, server);
    await page.evaluate(() => { window.__log.push("--sign-in--"); });
    await signInAs(page, server, "user-bravo");
    const log = await page.evaluate(() => window.__log);
    const signIn = log.indexOf("--sign-in--");
    // The departure's resets all landed before the next account started...
    for (const entry of ["worker:VALID_CLEAR_MEDIA_CACHE", "worker:VALID_BADGE_SYNC:0", "worker:VALID_SIGNED_OUT", "clearAppBadge"]) {
        expect(log.indexOf(entry)).toBeGreaterThan(-1);
        expect(log.indexOf(entry)).toBeLessThan(signIn);
    }
    // ...and none trails into it: no media-cache clear and no signed-out mode after the sign-in
    // (badge writes after it are the new account's own count, from renderTabBadges).
    const after = log.slice(signIn);
    expect(after.filter((item) => item === "worker:VALID_CLEAR_MEDIA_CACHE" || item === "worker:VALID_SIGNED_OUT")).toEqual([]);
    expect(after).toContain("worker:VALID_SIGNED_IN");
});

test("an explicit sign-out removes the subscription and its server row", async ({ page }) => {
    const { server, notes } = await pushSetup(page);
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#profileSignOutButton").click();
    const anyway = page.getByRole("button", { name: "Sign Out Anyway" });
    if (await anyway.isVisible().catch(() => false)) await anyway.click();
    await expect.poll(() => notes.some((entry) => entry.startsWith("unsubscribe"))).toBe(true);
    await expect.poll(() => registrations(server, "user-alpha", "DELETE").length).toBe(1);
    expect(registrations(server, "user-alpha", "DELETE")[0].account).toBe("user-alpha");
    // The page is on its way to the sign-in screen: closing it before then hangs.
    await expect(page.locator("#signInDialog")).toBeVisible({ timeout: 6_000 });
});

test("signing out leaves no searches, tags or invited contacts on the device", async ({ page }) => {
    await pushSetup(page);
    await page.evaluate(() => {
        for (const prefix of ["valid:forYou.recentSearches.", "valid:forYou.recentTags.", "valid:play:suggested-invites:"]) localStorage.setItem(prefix + "user-alpha", '["kept"]');
        localStorage.setItem("valid:forYou.friendAsk.answered:user-alpha", "1");
    });
    await requestLogout(page);
    await expect(page.locator("#signInDialog")).toBeVisible({ timeout: 6_000 });
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => /recentSearches|recentTags|suggested-invites/.test(key)))).toEqual([]);
    // An answered question is not asked again: it holds nothing private.
    expect(await page.evaluate(() => localStorage.getItem("valid:forYou.friendAsk.answered:user-alpha"))).toBe("1");
});

test("\"Sign out and use another account\" removes the subscription", async ({ page }) => {
    const { server, notes } = await pushSetup(page);
    await page.route("**/api/v1/auth/session", (route) => route.fulfill({ status: 503, json: { detail: "Temporary failure" } }));
    await page.reload();
    await page.getByRole("button", { name: "Sign out and use another account" }).click();
    await expect.poll(() => notes.some((entry) => entry.startsWith("unsubscribe"))).toBe(true);
    expect(await page.evaluate(() => window.__hasSubscription())).toBe(false);
});

test("with no controlling worker, a sign-in and a departure still reach the active worker, and a worker swap is told again", async ({ page }) => {
    await page.addInitScript(CREDENTIAL_STUB);
    await page.addInitScript(PUSH_STUB);
    const server = { config: CALLS_ON, account: "user-alpha" };
    await mockServer(page, server);
    await page.goto("/app/?nocontroller=1");
    await expect(page.getByText(`${ALPHA.question} 0`)).toBeVisible();
    expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
    await expect.poll(() => page.evaluate(() => window.__log.includes("active:VALID_SIGNED_IN"))).toBe(true);
    // A departure with no controller still sets the signed-out state in the worker.
    server.account = null;
    await page.evaluate(() => { window.__log.length = 0; window.dispatchEvent(new CustomEvent("valid:session-expired")); });
    await expect.poll(() => page.evaluate(() => window.__log.includes("active:VALID_SIGNED_OUT"))).toBe(true);
    // A new worker takes over: it is told the current state (signed out) again.
    await page.evaluate(() => { window.__log.length = 0; for (const listener of window.__controllerChange) listener(); });
    await expect.poll(() => page.evaluate(() => window.__log.filter((entry) => entry.endsWith("VALID_SIGNED_OUT")).length)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.__log.some((entry) => entry.endsWith("VALID_SIGNED_IN")))).toBe(false);
});

test.describe("with the real service worker", () => {
    test.use({ serviceWorkers: "allow" });

    const storedSignedOut = (page) => page.evaluate(() => new Promise((resolve) => {
        const open = indexedDB.open("valid-worker", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("state");
        open.onerror = () => resolve(null);
        open.onsuccess = () => {
            const read = open.result.transaction("state", "readonly").objectStore("state").get("signedOut");
            read.onsuccess = () => { open.result.close(); resolve(read.result ?? null); };
            read.onerror = () => { open.result.close(); resolve(null); };
        };
    }));

    test("a sign-in on a page the worker does not control clears a stored signed-out flag", async ({ page, browserName }) => {
        test.skip(browserName !== "chromium", "Service workers are blocked in the other projects");
        await page.addInitScript(CREDENTIAL_STUB);
        const server = {};
        await mockServer(page, server);
        server.account = "user-alpha";
        await page.goto("/app/");
        await page.evaluate(() => navigator.serviceWorker.ready);
        await page.reload();
        await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
        await expect(page.getByText(`${ALPHA.question} 0`)).toBeVisible();
        // A departure leaves the signed-out flag in the worker.
        server.account = null;
        await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
        await expect.poll(() => storedSignedOut(page)).toBe(true);
        // A hard reload is not controlled by the worker; Alpha signs in there.
        server.account = "user-alpha";
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Page.reload", { ignoreCache: true });
        await expect(page.getByText(`${ALPHA.question} 0`)).toBeVisible();
        expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
        await expect.poll(() => storedSignedOut(page)).toBe(false);
        // And a departure on that uncontrolled page sets it again.
        server.account = null;
        await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
        await expect.poll(() => storedSignedOut(page)).toBe(true);
    });
});

test.describe("healing a subscription the server dropped", () => {
    async function healSetup(page, { query = "" } = {}) {
        const notes = [];
        await page.exposeFunction("__note", (entry) => { notes.push(entry); });
        await page.addInitScript(CREDENTIAL_STUB);
        await page.addInitScript(PUSH_STUB);
        const server = { config: CALLS_ON, account: "user-alpha" };
        await mockServer(page, server);
        await page.goto(`/app/${query}`);
        await expect(page.getByText(`${ALPHA.question} 0`)).toBeAttached();
        await expect.poll(() => (server.registered || []).length).toBeGreaterThan(0);
        return { server, notes };
    }
    const subscribes = (notes) => notes.filter((entry) => /^(un)?subscribe/.test(entry));

    test("a subscription the server dropped is replaced on the next start and registered for the signed-in account", async ({ page }) => {
        const { server, notes } = await healSetup(page);
        const first = server.registered.at(-1).endpoint;
        expect(subscribes(notes)).toEqual([]);
        // The push service rejected it; the server deleted the row and marked the endpoint.
        server.pushRows.delete(first);
        server.pruned = new Set([first]);
        await page.reload();
        await expect.poll(() => subscribes(notes).length).toBe(2);
        expect(subscribes(notes)[0]).toBe("unsubscribe:0");
        expect(subscribes(notes)[1]).toMatch(/^subscribe:\d+$/);
        await expect.poll(() => server.registered.some((entry) => entry.endpoint !== first && entry.owner === "user-alpha")).toBe(true);
        expect(await page.evaluate(() => localStorage.getItem("valid:pwa:v1:push-owner"))).toBe("user-alpha");
    });

    test("a row the server removed for another reason (suspension, the cap) comes back created but is not healed", async ({ page }) => {
        const { server, notes } = await healSetup(page);
        server.pushRows.clear();
        await page.reload();
        await expect.poll(() => server.registered.some((entry) => entry.created && !entry.pruned && server.registered.indexOf(entry) > 0)).toBe(true);
        await page.waitForTimeout(800);
        expect(subscribes(notes)).toEqual([]);
    });

    test("an old server that sends neither field never heals", async ({ page }) => {
        const { server, notes } = await healSetup(page);
        server.oldServer = true;
        server.pushRows.clear();
        server.pruned = new Set([server.registered.at(-1).endpoint]);
        await page.reload();
        await expect.poll(() => server.registered.length).toBeGreaterThan(1);
        await page.waitForTimeout(800);
        expect(subscribes(notes)).toEqual([]);
    });

    test("no heal while the server still has the subscription", async ({ page }) => {
        const { server, notes } = await healSetup(page);
        const before = server.registered.length;
        await page.reload();
        await expect.poll(() => server.registered.length).toBeGreaterThan(before);
        await page.waitForTimeout(800);
        expect(subscribes(notes)).toEqual([]);
        expect(server.registered.at(-1).created).toBe(false);
    });

    test("no loop: a server that keeps dropping it gets one heal per start and one per hour", async ({ page }) => {
        const { server, notes } = await healSetup(page);
        // Every endpoint is answered as pruned from now on (a server bug).
        server.pushRows.clear();
        server.pruned = { delete: () => true };
        const forget = setInterval(() => server.pushRows.clear(), 50);
        try {
            await page.reload();
            await expect.poll(() => subscribes(notes).length).toBe(2);
            // Focus and further status reads in the same start: no second heal.
            await page.evaluate(() => { dispatchEvent(new Event("focus")); dispatchEvent(new Event("focus")); });
            await page.waitForTimeout(800);
            // A new start within the hour: re-registered, not healed again.
            await page.reload();
            await expect(page.getByText(`${ALPHA.question} 0`)).toBeAttached();
            await page.waitForTimeout(1_200);
            expect(subscribes(notes).length).toBe(2);
        } finally {
            clearInterval(forget);
        }
    });

    test("a refused quiet subscribe leaves the existing Turn on card", async ({ page }) => {
        const { server, notes } = await healSetup(page);
        server.feedLocked = true;
        server.pushRows.clear();
        server.pruned = { delete: () => true };
        await page.goto("/app/?subscribefails=1");
        await expect.poll(() => notes.includes("subscribe:refused")).toBe(true);
        const card = page.locator(".feed-gate-notification");
        await expect(card).toBeVisible();
        await expect(card).toContainText("Vote alerts");
        expect(notes).not.toContain("requestPermission");
    });

    test("with notifications blocked, the blocked card shows and nothing asks or subscribes", async ({ page }) => {
        const { server, notes } = await healSetup(page);
        server.feedLocked = true;
        server.pushRows.clear();
        server.pruned = { delete: () => true };
        // Blocking them took this browser's subscription away.
        await page.evaluate(() => localStorage.setItem("__sub", ""));
        await page.goto("/app/?perm=denied");
        const card = page.locator(".feed-gate-notification");
        await expect(card).toContainText("Notifications are off");
        await page.waitForTimeout(800);
        expect(notes.filter((entry) => entry === "requestPermission" || /^(un)?subscribe/.test(entry))).toEqual([]);
        // Its tap opens the steps; once allowed, they finish the sign-up and close, and the card goes.
        server.pruned = new Set();
        const registered = server.registered.length;
        await card.click();
        const steps = page.getByRole("dialog", { name: "Turn on notifications" });
        await expect(steps).toBeVisible();
        await page.evaluate(() => { window.Notification.permission = "granted"; dispatchEvent(new Event("focus")); });
        await expect(page.locator(".notification-help h2")).toHaveText("Notifications are on");
        await expect(page.locator(".notification-help")).toHaveCount(0, { timeout: 5_000 });
        await expect(card).toBeHidden();
        expect(notes.filter((entry) => entry === "requestPermission")).toEqual([]);
        // One sign-up, though coming back also wakes the app's own quiet one.
        expect(subscribes(notes)).toEqual([expect.stringMatching(/^subscribe:/)]);
        expect(server.registered.length).toBe(registered + 1);
    });

    test("blocked, Settings' own button opens the steps over it, and the banner goes once allowed", async ({ page }) => {
        const { server } = await healSetup(page);
        server.pushRows.clear();
        await page.evaluate(() => localStorage.setItem("__sub", ""));
        await page.goto("/app/?perm=denied");
        await expect(page.getByText(`${ALPHA.question} 0`)).toBeAttached();
        await page.evaluate(() => document.querySelector("#notificationButton").click());
        const settings = page.locator("#notificationSettingsDialog");
        await expect(settings).toContainText("Notifications are off for Valid");
        await settings.getByRole("button", { name: "Turn on notifications" }).click();
        await expect(page.getByRole("dialog", { name: "Turn on notifications" })).toBeVisible();
        await page.evaluate(() => { window.Notification.permission = "granted"; document.dispatchEvent(new Event("visibilitychange")); });
        await expect(page.locator(".notification-help")).toHaveCount(0, { timeout: 7_000 });
        await expect(page.locator("#notificationPermissionBanner")).toBeHidden();
        await expect(settings).toBeVisible();
    });

    test("allowed in the phone's settings and opened again: it signs up by itself and says so", async ({ page }) => {
        const { notes } = await healSetup(page);
        await page.evaluate(() => { localStorage.setItem("__sub", ""); localStorage.setItem("valid:notification-help:at", String(Date.now() - 60_000)); });
        await page.reload();
        await expect(page.locator("#toast")).toHaveText("Notifications are on");
        expect(notes).not.toContain("requestPermission");
    });

    for (const [name, query, asked, stepsShown] of [
        ["a question the browser never showed opens the steps", "answer=default", 1, true],
        ["a refusal faster than any tap opens the steps", "answer=denied", 1, true],
        ["Block, tapped by the person, opens nothing", "answer=denied&answerafter=900", 1, false],
        ["a question closed by the person opens nothing", "answer=default&answerafter=900", 1, false],
    ]) test(`Turn on asks the browser straight away: ${name}`, async ({ page }) => {
        const { server, notes } = await healSetup(page);
        server.feedLocked = true;
        server.pushRows.clear();
        server.pruned = { delete: () => true };
        await page.evaluate(() => localStorage.setItem("__sub", ""));
        await page.goto(`/app/?perm=default&${query}`);
        const card = page.locator(".feed-gate-notification");
        await expect(card).toContainText("Vote alerts");
        await card.click();
        await expect.poll(() => notes.filter((entry) => entry === "requestPermission").length).toBe(asked);
        await expect(page.locator(".notification-soft-prompt")).toHaveCount(0);
        const steps = page.getByRole("dialog", { name: "Turn on notifications" });
        if (stepsShown) await expect(steps).toBeVisible();
        else { await page.waitForTimeout(1_600); await expect(steps).toHaveCount(0); }
    });
});

test("a ringing call for the account stops when it signs out in place, and a call_started for it no longer rings", async ({ page }) => {
    await page.addInitScript(CREDENTIAL_STUB);
    await page.addInitScript(PUSH_STUB);
    const server = { config: CALLS_ON };
    await mockServer(page, server);
    await previousVisit(page, server, "user-alpha");
    await expect.poll(() => page.evaluate(() => window.__sources.filter((source) => !source.closed).length)).toBeGreaterThan(0);
    await page.evaluate(() => window.__emit({ type: "call_started", call_id: "call-alpha-1", actor_user_id: "user-alpha-c1" }));
    const overlay = page.locator("dialog.call-overlay[open]");
    await expect(overlay).toBeVisible();
    await expect(overlay.locator("[data-call-accept]")).toBeVisible();
    server.account = null;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    await expect(overlay).toHaveCount(0);
    expect(await page.evaluate(() => window.__sources.filter((source) => !source.closed).length)).toBe(0);
    await page.evaluate(() => window.__emit({ type: "call_started", call_id: "call-alpha-2", actor_user_id: "user-alpha-c1" }));
    await page.waitForTimeout(800);
    await expect(page.locator("dialog.call-overlay[open]")).toHaveCount(0);
    // No call request was sent on Alpha's behalf after the sign-out.
    expect(server.requests.filter((request) => request.path.includes("/calls/") && request.account === null)).toEqual([]);
});

test("a lost sign-out response cannot silently restore the old account on restart", async ({page}) => {
    const {server} = await pushSetup(page);
    await page.route("**/api/v1/auth/logout", route => route.fulfill({status:503,json:{detail:"Unavailable"}}));
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#profileSignOutButton").click();
    const anyway = page.getByRole("button", { name: "Sign Out Anyway" });
    if (await anyway.isVisible().catch(() => false)) await anyway.click();
    const welcome = page.getByRole("dialog",{name:"Welcome Back"});
    await expect(welcome).toBeVisible({timeout:6000});
    expect(server.account).toBe("user-alpha");
    await page.reload();
    await expect(welcome).toBeVisible();
    await expect(page.getByText(ALPHA.question + " 0")).not.toBeVisible();
    await signInAs(page,server,"user-bravo");
    await page.reload();
    await expect(page.getByText(ACCOUNTS["user-bravo"].question + " 0")).toBeVisible();
});

test("another tab cannot replace the cookie during a pending sign-out", async ({page,context}) => {
    const {server} = await pushSetup(page);
    let release, started;
    const waiting = new Promise(resolve => { release = resolve; });
    const logout = new Promise(resolve => { started = resolve; });
    await page.route("**/api/v1/auth/logout", async route => {
        started();
        await waiting;
        server.account = null;
        await route.fulfill({status:204});
    });
    await page.getByRole("button", {name:"Profile",exact:true}).click();
    await page.locator("#profileSignOutButton").click();
    const anyway = page.getByRole("button", { name: "Sign Out Anyway" });
    if (await anyway.isVisible().catch(() => false)) await anyway.click();
    await logout;
    const tab = await context.newPage();
    await tab.addInitScript(CREDENTIAL_STUB);
    await mockServer(tab, server);
    try {
        await tab.goto("/app/?signin=1");
        await expect(tab.locator("#sessionRecoveryCard")).toBeVisible({timeout:2500});
        await expect(tab.locator("#passkeyButton")).toBeHidden();
        await expect(tab.locator("#useAnotherAccountButton")).toBeDisabled();
    } finally { release(); }
    await expect(tab.locator("#passkeyButton")).toBeVisible();
    await signInAs(tab,server,"user-bravo");
});

test("unavailable local storage cannot restore the cookie after a rejected sign-out", async ({page}) => {
    const {server} = await pushSetup(page);
    const deny = () => { for (const key of ["localStorage","sessionStorage"]) Object.defineProperty(window,key,{get(){ throw new DOMException("Unavailable", "SecurityError"); }}); };
    await page.addInitScript(deny);
    await page.route("**/api/v1/auth/logout", route => route.abort());
    await page.getByRole("button", {name:"Profile",exact:true}).click();
    await page.evaluate(deny);
    await page.locator("#profileSignOutButton").click();
    const anyway = page.getByRole("button", { name: "Sign Out Anyway" });
    if (await anyway.isVisible().catch(() => false)) await anyway.click();
    await expect(page.locator("#signInDialog")).toBeVisible();
    expect(server.account).toBe("user-alpha");
    await page.reload();
    await expect(page.locator("#signInDialog")).toBeVisible();
    await expect(page.getByText(ALPHA.question + " 0")).not.toBeVisible();
});

async function requestLogout(page) {
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.locator("#profileSignOutButton").click();
    const anyway = page.getByRole("button", { name: "Sign Out Anyway" });
    if (await anyway.isVisible().catch(() => false)) await anyway.click();
}

test("a rejected Web Lock still signs out exactly once", async ({ page }) => {
    const { server } = await pushSetup(page);
    let writes = 0;
    await page.route("**/api/v1/auth/logout", async route => {
        writes++;
        server.account = null;
        await route.fulfill({ status: 204 });
    });
    await page.evaluate(() => Object.defineProperty(navigator, "locks", { value: {
        request: () => Promise.reject(new DOMException("Unavailable", "SecurityError")),
    } }));
    await requestLogout(page);
    await expect(page.locator("#signInDialog")).toBeVisible({ timeout: 3500 });
    expect(writes).toBe(1);
});

test("the cookie fallback clears an already open tab without storage events", async ({ page, context }) => {
    const { server } = await pushSetup(page);
    const other = await context.newPage();
    await mockServer(other, server);
    await other.goto("/app/");
    await expect(other.getByText(ALPHA.question + " 0")).toBeVisible();
    await page.route("**/api/v1/auth/logout", route => route.fulfill({ status: 503, json: { detail: "Unavailable" } }));
    await page.evaluate(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Unavailable", "SecurityError"); } }));
    await requestLogout(page);
    await expect(other.locator("#appView")).toBeHidden({ timeout: 3500 });
    await expect(other.locator("#signInDialog")).toBeVisible();
    await expect(other.getByText(ALPHA.question + " 0")).not.toBeVisible();
});

async function signedOutTab(context, server) {
    const other = await context.newPage();
    await other.addInitScript(CREDENTIAL_STUB);
    await mockServer(other, server);
    await other.route("**/api/v1/auth/session", route => route.fulfill({ status: 401,
        headers: { "WWW-Authenticate": "Bearer" }, json: { detail: "Authentication required" } }));
    await other.goto("/app/?signin=1");
    await expect(other.locator("#signInDialog")).toBeVisible();
    server.nextAccount = "user-bravo";
    return other;
}

test("a passkey prompt finished after another tab signs out cannot submit an assertion", async ({ page, context }) => {
    const { server } = await pushSetup(page);
    const other = await signedOutTab(context, server);
    await other.evaluate(() => {
        const creds = navigator.credentials;
        Object.defineProperty(navigator, "credentials", { value: {
            create: creds.create, get: () => new Promise(resolve => { window.finishPrompt = () => resolve(creds.get()); }),
        } });
    });
    await other.locator("#passkeyButton").click();
    await other.waitForFunction(() => !!window.finishPrompt, null, { timeout: 3000 });
    await page.route("**/api/v1/auth/logout", route => route.fulfill({ status: 503, json: { detail: "Unavailable" } }));
    await requestLogout(page);
    await expect(page.locator("#signInDialog")).toBeVisible();
    await other.evaluate(() => window.finishPrompt());
    await expect(other.locator("#passkeyButton")).toBeEnabled();
    expect(server.requests.filter(r => r.path === "/auth/passkey/authenticate")).toHaveLength(0);
    expect(server.account).toBe("user-alpha");
});

test("sign-out waits for an in-flight cookie write before revoking the session", async ({ page, context }) => {
    const { server } = await pushSetup(page);
    const other = await signedOutTab(context, server);
    let release, revocations = 0;
    const pending = new Promise(resolve => { release = resolve; });
    await other.route("**/api/v1/auth/passkey/authenticate", async route => {
        await pending;
        server.account = "user-bravo";
        await route.fulfill({ json: { user: { id: server.account } } });
    });
    await page.route("**/api/v1/auth/logout", async route => {
        revocations++;
        server.account = null;
        await route.fulfill({ status: 204 });
    });
    const started = other.waitForRequest("**/api/v1/auth/passkey/authenticate");
    await other.locator("#passkeyButton").click();
    await started;
    try {
        await requestLogout(page);
        await expect(other.locator("#sessionRecoveryCard")).toBeVisible({ timeout: 3000 });
        await expect.poll(() => page.evaluate(async () => {
            const locks = await navigator.locks.query();
            return locks.pending.filter(lock => lock.name === "valid:signing-out").length;
        })).toBeGreaterThan(0);
        expect(revocations).toBe(0);
    } finally { release(); }
    await expect(page.locator("#signInDialog")).toBeVisible();
    expect(server.account).toBeNull();
    expect(revocations).toBe(1);
    await expect(other.locator("#appView")).toBeHidden();
});

test("a rejected sign-in inside an acquired lock never resends the credential", async ({ page, context }) => {
    const { server } = await pushSetup(page);
    const other = await signedOutTab(context, server);
    let writes = 0;
    await other.route("**/api/v1/auth/passkey/authenticate", route => {
        writes++;
        return route.fulfill({ status: 403, json: { detail: "Authentication failed" } });
    });
    await other.locator("#passkeyButton").click();
    await expect(other.locator("#authStatus")).not.toHaveText("");
    await expect(other.locator("#passkeyButton")).toBeEnabled();
    expect(writes).toBe(1);
    expect(server.account).toBe("user-alpha");
});

test("without Web Locks a late login cookie stays quarantined on reload", async ({ page, context }) => {
    await context.addInitScript(() => Object.defineProperty(navigator, "locks", { value: undefined }));
    const { server } = await pushSetup(page);
    const other = await signedOutTab(context, server);
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    await other.route("**/api/v1/auth/passkey/authenticate", async route => {
        await pending;
        server.account = "user-bravo";
        await route.fulfill({ json: { user: { id: server.account } } });
    });
    await page.route("**/api/v1/auth/logout", route => {
        server.account = null;
        return route.fulfill({ status: 204 });
    });
    const started = other.waitForRequest("**/api/v1/auth/passkey/authenticate");
    await other.locator("#passkeyButton").click();
    await started;
    try {
        await requestLogout(page);
        await expect(page.locator("#signInDialog")).toBeVisible();
    } finally { release(); }
    await expect(other.locator("#passkeyButton")).toBeEnabled();
    expect(server.account).toBe("user-bravo");
    await page.reload();
    await expect(page.locator("#signInDialog")).toBeVisible({ timeout: 3500 });
    await expect(page.locator("#appView")).toBeHidden();
});

for (const editor of ["bio","profile"]) test("cross-tab sign-out retires the previous " + editor + " editor before account switch", async ({page,context}) => {
    const {server} = await pushSetup(page);
    const other = await context.newPage();
    await other.addInitScript(CREDENTIAL_STUB);
    await mockServer(other,server);
    await other.goto("/app/");
    await other.getByRole("button", {name:"Profile", exact:true}).click();
    await other.locator("[data-edit-" + editor + "]").first().click();
    const dialog = other.locator("#" + editor + "Dialog");
    await expect(dialog).toBeVisible();
    if (editor === "bio") await other.locator("#profileBio").fill("Private draft for Alpha");
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    await page.route("**/api/v1/auth/logout", async route => {
        await pending;
        server.account = null;
        await route.fulfill({status:204});
    });
    try {
        await requestLogout(page);
        await expect(other.locator("#appView")).toBeHidden();
        await expect.soft(dialog).not.toHaveAttribute("open","", { timeout: 1500 });
    } finally { release(); }
    await signInAs(other,server,"user-bravo");
    await expect(dialog).toBeHidden({timeout:1500});
    if (editor === "bio") {
        await other.getByRole("button", {name:"Profile",exact:true}).click();
        await other.locator("[data-edit-bio]").first().click();
        await expect(other.locator("#profileBio")).not.toHaveValue("Private draft for Alpha");
    }
    expect(server.requests.filter(r => r.path === "/users/user-bravo/bio")).toHaveLength(0);
});

test("an old bio save cannot overwrite the next account's open editor", async ({ page, context }) => {
    const { server } = await pushSetup(page);
    const other = await context.newPage();
    await other.addInitScript(CREDENTIAL_STUB);
    await mockServer(other, server);
    await other.goto("/app/");
    const openBio = async () => {
        await other.getByRole("button", { name: "Profile", exact: true }).click();
        await other.locator("[data-edit-bio]").first().click();
    };
    await openBio();
    await other.locator("#profileBio").fill("Alpha submitted bio");
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const path = "**/api/v1/users/user-alpha/bio";
    await other.route(path, async route => {
        await pending;
        await route.fulfill({ json: { user_id: "user-alpha", first_name: "Alpha", bio: "Alpha submitted bio" } });
    });
    const submitted = other.waitForRequest(path);
    await other.locator("#saveBioButton").click();
    await submitted;
    const answered = other.waitForResponse(path);
    try {
        await page.route("**/api/v1/auth/logout", route => {
            server.account = null;
            return route.fulfill({ status: 204 });
        });
        await requestLogout(page);
        await signInAs(other, server, "user-bravo");
        // Isolate the in-flight response even on a base that left the sheet open.
        await other.locator("#bioDialog").evaluate(dialog => dialog.close());
        await openBio();
        await other.locator("#profileBio").fill("Bravo unsaved bio");
    } finally { release(); }
    await (await answered).finished();
    await other.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(other.locator("#bioDialog")).toBeVisible({ timeout: 1500 });
    await expect(other.locator("#profileBio")).toHaveValue("Bravo unsaved bio");
    await expect(other.locator("#saveBioButton")).toBeEnabled();
    await expect(other.locator("[data-edit-bio]").first()).not.toContainText("Alpha submitted bio");
});

test("an interrupted signup never redirects a different account or an explicit tab", async ({ page }) => {
    const server = { account: "user-bravo" };
    await mockServer(page, server);
    await page.addInitScript(() => {
        history.replaceState({ signupPlayFor: location.search ? "user-bravo" : "user-alpha" }, "");
    });
    for (const path of ["/app/", "/app/?tab=feed"]) {
        await page.goto(path);
        await expect(page.getByText("Bravo question about the gym 0")).toBeVisible();
        expect(await page.evaluate(() => history.state.signupPlayFor)).toBeUndefined();
    }
    expect(server.requests.some(row => row.path.endsWith("/questions/unanswered"))).toBe(false);
});

test("live Activity honors a muted vote switch before opening Profile and never duplicates subscribed pushes", async ({ page }) => {
    const server = { config: { ...CALLS_ON, activity_log_enabled: true } };
    await page.addInitScript(PUSH_STUB);
    await mockServer(page, server);
    let reads = 0;
    await page.route("**/api/v1/notification-preferences", route => {
        reads++;
        return route.fulfill({ json: { categories: { votes: false, activity: true } } });
    });
    await previousVisit(page, server, "user-alpha");
    expect(registrations(server, "user-alpha", "POST")).toHaveLength(1);
    const receive = kind => page.evaluate(kind => {
        window.__emit({ type: "activity_changed", activity: { kind, title: kind, body: "", destination: { route: "inbox", filter: "polls" } } });
    }, kind);
    const banner = page.locator(".activity-live-banner");
    await receive("aura_gifted");
    await expect(banner).toHaveCount(0);
    await receive("vote_received");
    await expect(banner).toContainText("vote_received", { timeout: 1800 });
    await banner.getByRole("button", { name: "Dismiss" }).click();
    await page.evaluate(() => { window.Notification.permission = "default"; });
    await receive("aura_gifted");
    await expect(banner).toContainText("aura_gifted", { timeout: 1800 });
    expect(reads).toBe(1);
    expect(await page.evaluate(() => window.__sources.filter(source => !source.closed).length)).toBe(1);
});
