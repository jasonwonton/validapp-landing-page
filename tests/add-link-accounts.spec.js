import { test, expect } from "@playwright/test";

// Add me links across accounts on one browser (the real ValidAPI against a
// mocked same-origin server, as startup-session.spec.js): a waiting link
// never opens for an account other than the one that signs in right after
// the page that brought it. The demo can't restore or switch sessions.

test.use({ serviceWorkers: "block" });

const PENDING_KEY = "valid:addLink.pending.v1";
const ACCOUNTS = {
    "user-alpha": { first: "Alphonse", question: "Alpha question about the library" },
    "user-bravo": { first: "Brigitte", question: "Bravo question about the gym" },
};
const LENA = { user_id: "person-lena", first_name: "Lena", last_name: "Ortiz", username: "lena.o", profile_picture_url: null, school_name: null, grade: null };

const CREDENTIAL_STUB = () => {
    class TestPublicKeyCredential {}
    Object.defineProperty(window, "PublicKeyCredential", { value: TestPublicKeyCredential });
    const bytes = (...values) => Uint8Array.from(values).buffer;
    const credential = { rawId: bytes(1, 2, 3, 4), response: { authenticatorData: bytes(5, 6), signature: bytes(7, 8), clientDataJSON: bytes(9, 10), userHandle: null } };
    Object.defineProperty(Navigator.prototype, "credentials", { configurable: true, get: () => ({ get: async () => credential, create: async () => credential }) });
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
    server.config ||= { friends_enabled: true, add_links_enabled: true };
    await page.route("**/api/v1/**", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname.replace(/^\/api\/v1/, "");
        server.requests.push({ path: `${path}${url.search}`, account: server.account, method: request.method() });
        const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json",
            headers: status === 401 ? { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" } : {},
            body: JSON.stringify(body) });
        if (path === "/auth/session") {
            if (server.sessionStatus) return json({ detail: "Temporary failure" }, server.sessionStatus);
            return server.account ? json({ user: { id: server.account } }) : json({ detail: "Authentication required" }, 401);
        }
        if (path === "/auth/passkey/authenticate/challenge") return json({ challenge: "AQIDBA==", rpId: "localhost", allowCredentials: null, timeout: 60_000, correlationId: "c" });
        if (path === "/auth/passkey/authenticate") {
            server.account = server.nextAccount;
            return json({ user: { id: server.account } });
        }
        if (path === "/auth/logout") { server.account = null; return json({}); }
        if (path === "/config") return json(server.config);
        if (path === "/auth/passkey/status") return json({ registered: true, credentialCount: 1 });
        const owner = path.match(/^\/users\/([^/]+)/)?.[1];
        if (owner && owner !== server.account) return json({ detail: "Authentication required" }, 401);
        if (owner && path === `/users/${owner}`) return json({ id: owner, first_name: ACCOUNTS[owner].first });
        if (owner && path === `/users/${owner}/profile`) return json({ user_id: owner, first_name: ACCOUNTS[owner].first, last_name: "Test", username: owner.replace("-", "_"), aura_points: 10 });
        if (owner && path === `/users/${owner}/classmates/status`) return json({ is_unlocked: true, lock_reasons: [], votes_cast: 0, required_votes: 0 });
        if (owner && path === `/users/${owner}/feed`) return json(Array.from({ length: 2 }, (_, index) => feedItem(owner, index)));
        if (owner && path === `/users/${owner}/people/requests`) return json({ can_add_people: true, incoming: [], outgoing: [], fan_count: 0, fans_while_public: false });
        if (owner && path === `/users/${owner}/friends`) return json({ friends: [], total: 0, next_cursor: null });
        if (owner && path === `/users/${owner}/add-link/resolve`) return json({ ...LENA, relation: "none", relationship: "none", can_add: true, asks_before_adding: false, chat_id: null });
        return json({ detail: "not mocked" }, 404);
    });
}

const resolvedBy = (server) => server.requests.filter((item) => item.path.includes("/add-link/resolve")).map((item) => item.account);
const pending = (page) => page.evaluate((key) => localStorage.getItem(key), PENDING_KEY);
const savePending = (page) => page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ username: "lena.o", origin: "link", savedAt: Date.now() })), PENDING_KEY);

async function visitAs(page, server, account, path = "/app/") {
    server.account = account;
    await page.goto(path);
    await expect(page.getByText(`${ACCOUNTS[account].question} 0`)).toBeVisible();
}

test("a link opened while signed in opens for that account", async ({ page }) => {
    const server = {};
    await mockServer(page, server);
    await visitAs(page, server, "user-alpha", "/app/?add=lena.o");
    await expect.poll(() => resolvedBy(server)).toEqual(["user-alpha"]);
    expect(await pending(page)).toBeNull();
});

test("a fresh link survives a failed session restore and opens for whoever signs in next", async ({ page }) => {
    await page.addInitScript(CREDENTIAL_STUB);
    const server = {};
    await mockServer(page, server);
    await visitAs(page, server, "user-alpha");
    // Alpha's session is gone; the page comes with a link.
    server.account = null;
    await page.goto("/app/?signin=1&add=lena.o");
    const signInButton = page.getByRole("button", { name: /^sign in$/i }).first();
    await expect(signInButton).toBeVisible();
    // The start found no session (the last account's cache went), and the link stayed.
    await expect.poll(() => page.evaluate(() => localStorage.getItem("valid:pwa:v1:session-hint"))).toBeNull();
    expect(JSON.parse(await pending(page)).username).toBe("lena.o");
    server.nextAccount = "user-bravo";
    await signInButton.click();
    await expect.poll(() => resolvedBy(server)).toEqual(["user-bravo"]);
});

test("an account change drops a link left waiting by an earlier page", async ({ page }) => {
    const server = {};
    await mockServer(page, server);
    await visitAs(page, server, "user-alpha");
    await savePending(page);
    // The next start restores another account's session.
    await visitAs(page, server, "user-bravo");
    await expect.poll(() => pending(page)).toBeNull();
    await page.waitForTimeout(1_000);
    expect(resolvedBy(server)).toEqual([]);
});

test("session expiry drops a waiting link", async ({ page }) => {
    const server = { config: { friends_enabled: true, add_links_enabled: false } };
    await mockServer(page, server);
    // Add links off for Alpha: the link waits.
    await visitAs(page, server, "user-alpha", "/app/?add=lena.o");
    await page.waitForTimeout(900);
    expect(JSON.parse(await pending(page)).username).toBe("lena.o");
    server.account = null;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    await expect(page.getByRole("dialog", { name: "Welcome Back" })).toBeVisible();
    await expect.poll(() => pending(page)).toBeNull();
});

test("a link that came with the page while an account without friends restored: never kept for the next account", async ({ page }) => {
    const server = { config: { friends_enabled: false, add_links_enabled: false } };
    await mockServer(page, server);
    await visitAs(page, server, "user-alpha", "/app/?add=lena.o");
    server.account = null;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("valid:session-expired")));
    await expect(page.getByRole("dialog", { name: "Welcome Back" })).toBeVisible();
    await expect.poll(() => pending(page)).toBeNull();
    expect(resolvedBy(server)).toEqual([]);
});

test("\"Sign out and use another account\" drops a waiting link", async ({ page }) => {
    const server = {};
    await mockServer(page, server);
    await visitAs(page, server, "user-alpha");
    await savePending(page);
    server.sessionStatus = 503;
    await page.reload();
    await page.getByRole("button", { name: "Sign out and use another account" }).click();
    await expect.poll(() => pending(page)).toBeNull();
});
