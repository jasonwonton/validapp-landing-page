import { test, expect } from "@playwright/test";

// The address a result alert opens (/app/?signin=1&quiz=results&c=…), in the real app
// against a mocked same-origin server, as add-link-accounts.spec.js.

const CODE = "f3010000-0000-4000-8000-000000000001";
const ALERT = `/app/?signin=1&quiz=results&c=${CODE}`;

test.use({ serviceWorkers: "block" });

const ACCOUNTS = {
    "user-alpha": { first: "Alphonse", question: "Alpha question about the library" },
    "user-bravo": { first: "Brigitte", question: "Bravo question about the gym" },
};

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
        if (path === "/school-quiz/results") {
            if (server.account !== "user-alpha" || url.searchParams.get("challenge") !== CODE) return json({ detail: "Not found" }, 404);
            return json({ challenge: CODE, score: 480, plays: 1, wins: 1, entries: [{ name: "Sam", score: 391, result: "win", profile_picture_url: null }] });
        }
        return json({ detail: "not mocked" }, 404);
    });
}

const asked = (server) => server.requests.filter((item) => item.path.startsWith("/school-quiz/results")).map((item) => `${item.account} ${item.path.split("=").pop()}`);

async function expectList(page) {
    const quiz = page.locator("dialog.sq");
    await expect(quiz.locator("header")).toContainText("Your challenge");
    await expect(quiz.locator(".sq-row")).toContainText("Sam");
    await expect(quiz).toHaveCount(1);
    await expect(page).not.toHaveURL(/signin=|quiz=|[?&]c=/);
}

test("signed in: the alert opens the list once, and a reload doesn't bring it back", async ({ page }) => {
    const errors = []; page.on("pageerror", (error) => errors.push(String(error)));
    const server = { account: "user-alpha" };
    await mockServer(page, server);
    await page.goto(ALERT);
    await expectList(page);
    expect(asked(server)).toEqual([`user-alpha ${CODE}`]);
    await page.locator("dialog.sq").getByRole("button", { name: "Close" }).click();
    await expect(page.getByText(`${ACCOUNTS["user-alpha"].question} 0`)).toBeVisible();
    await page.reload();
    await expect(page.getByText(`${ACCOUNTS["user-alpha"].question} 0`)).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator("dialog.sq")).toHaveCount(0);
    expect(errors).toEqual([]);
});

test("signed out: signing in from the alert opens the list", async ({ page }) => {
    await page.addInitScript(CREDENTIAL_STUB);
    const server = { account: null, nextAccount: "user-alpha" };
    await mockServer(page, server);
    await page.goto(ALERT);
    const signIn = page.getByRole("button", { name: /^sign in$/i }).first();
    await expect(signIn).toBeVisible();
    await expect(page.locator("dialog.sq")).toHaveCount(0);
    expect(asked(server)).toEqual([]);
    await page.reload();
    await signIn.click();
    await expectList(page);
    expect(asked(server)).toEqual([`user-alpha ${CODE}`]);
});

test("app already open: a tap on the alert opens the list", async ({ page }) => {
    const server = { account: "user-alpha" };
    await mockServer(page, server);
    await page.goto("/app/");
    await expect(page.getByText(`${ACCOUNTS["user-alpha"].question} 0`)).toBeVisible();
    await page.evaluate((url) => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "VALID_NOTIFICATION_CLICK", url } })), ALERT);
    await expectList(page);
});

test("another account on this browser sees no one else's challenge", async ({ page }) => {
    const server = { account: "user-bravo" };
    await mockServer(page, server);
    await page.goto(ALERT);
    const quiz = page.locator("dialog.sq");
    await expect(quiz.getByText("Quiz unavailable")).toBeVisible();
    await expect(quiz.getByRole("button", { name: "New match" })).toBeVisible();
    await expect(quiz).not.toContainText("Sam");
});
