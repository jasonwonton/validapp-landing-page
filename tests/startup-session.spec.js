import { test, expect } from "@playwright/test";

// A returning device's start (smooth audit 2026-12-16, fix 5): the signed-in
// frame may show before the session answers, but never an account's content,
// and nothing of one account may ever show to another.

test.use({ serviceWorkers: "block" });

const ACCOUNTS = {
    "user-alpha": { first: "Alphonse", question: "Alpha question about the library" },
    "user-bravo": { first: "Brigitte", question: "Bravo question about the gym" },
};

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
        server.requests.push({ path, at: Date.now(), account: server.account });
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
        if (path === "/config") return json({});
        const owner = path.match(/^\/users\/([^/]+)/)?.[1];
        if (owner && owner !== server.account) return json({ detail: "Authentication required" }, 401);
        if (owner && path === `/users/${owner}`) return json({ id: owner, first_name: ACCOUNTS[owner].first });
        if (owner && path === `/users/${owner}/profile` && server.profileDelay) await new Promise((resolve) => setTimeout(resolve, server.profileDelay));
        if (owner && path === `/users/${owner}/profile`) return json({ user_id: owner, first_name: ACCOUNTS[owner].first, last_name: "Test", username: owner, aura_points: 10 });
        if (owner && path === `/users/${owner}/classmates/status`) return json({ is_unlocked: true, lock_reasons: [], votes_cast: 0, required_votes: 0 });
        if (owner && path === `/users/${owner}/feed`) return json(Array.from({ length: 3 }, (_, index) => feedItem(owner, index)));
        return json({ detail: "not mocked" }, 404);
    });
}

/** Records every account name or question that was ever on screen in the app. */
async function watchForAccountContent(page) {
    await page.addInitScript((accounts) => {
        window.__seen = new Set();
        const needles = Object.values(accounts).flatMap((account) => [account.first, account.question]);
        const check = () => {
            const app = document.querySelector("#appView");
            if (!app || app.classList.contains("hidden")) return;
            const text = app.innerText || "";
            for (const needle of needles) if (text.includes(needle)) window.__seen.add(needle);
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
    server.sessionDelay = 1_500;
    server.requests = [];
    server.sessionAnsweredAt = undefined;
    await page.reload();
    // Before the session answers: the frame, inert, with placeholders only.
    await expect(page.locator("#bottomNav")).toBeVisible();
    expect(server.sessionAnsweredAt === undefined || Date.now() < server.sessionAnsweredAt).toBe(true);
    await expect(page.locator("#appView")).toHaveJSProperty("inert", true);
    await expect(page.locator("#feedList .feed-skeleton").first()).toBeVisible();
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
    await page.reload();
    await expect(page.getByText(`${ACCOUNTS["user-bravo"].question} 0`)).toBeVisible();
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
