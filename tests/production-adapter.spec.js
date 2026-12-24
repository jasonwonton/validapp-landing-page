import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const API_ORIGIN = "https://api.six7.lol";
const USER_ID = "11111111-1111-1111-1111-111111111111";

async function installTurnstileStub(page) {
    await page.addInitScript(() => {
        window.turnstile = {
            render(_selector, options) {
                setTimeout(() => options.callback("verified-browser-token"), 0);
                return "widget-1";
            },
            getResponse() { return ""; },
            reset() {},
            remove() {},
        };
    });
    await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js?*", (route) => (
        route.fulfill({ status: 200, contentType: "application/javascript", body: "" })
    ));
}

async function useProductionApiOrigin(page) {
    await page.addInitScript((apiOrigin) => {
        window.VALID_API_BASE_URL = `${apiOrigin}/api/v1`;
    }, API_ORIGIN);
}

async function attachAndCropQuestionArtwork(page, questionDialog) {
    await questionDialog.getByLabel("Artwork").setInputFiles("assets/valid_logo.png");
    const cropDialog = page.getByRole("dialog", { name: "Adjust crop" });
    await expect(cropDialog).toBeVisible();
    await cropDialog.getByLabel("Zoom").fill("1.5");
    await cropDialog.getByRole("button", { name: "Use photo" }).click();
    await expect(cropDialog).toBeHidden();
    await expect(questionDialog.getByRole("button", { name: "Adjust crop" })).toBeVisible();
}

// The age screen is the signed-out root; ?signin=1 opens the sign-in sheet over it.
async function startProductionSignup(page) {
    await page.goto("/app/?signin=1");
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: "Cancel" }).click();
    return page.locator("#signupDialog");
}

async function fillProductionSignupThroughGrade(dialog) {
    await expect(dialog.getByLabel("Birthday")).toHaveCount(0);
    await dialog.locator('[data-signup-age="16"]').click();
    await expect(dialog.locator("#signupAge")).toHaveValue("16");
    await dialog.locator('[data-signup-age="16"]').click();
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    // No contact picker in this browser: the friends card offers an invite, then Continue.
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.getByLabel("ZIP code")).toBeVisible();
    await expect(dialog.locator("#signupAge")).toHaveValue("16");
    await dialog.getByLabel("ZIP code").fill("90210");
    await dialog.getByRole("option", { name: /Westview High School/ }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: /Senior/ }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
}

async function fillProductionSignup(dialog) {
    await fillProductionSignupThroughGrade(dialog);
    await dialog.getByLabel("Phone number").fill("4155550123");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Verification code").fill("123456");
    await dialog.getByRole("button", { name: "Verify Code" }).click();
    await dialog.getByLabel("First name").fill("Taylor");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Last name").fill("Jordan");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Username").fill("taylor_j");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Non-binary" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
}

test("local integration mode uses only the same-origin API proxy", async ({ page, baseURL: origin }) => {
    await page.goto("/app/?local-api=1");
    const baseURL = await page.evaluate(async () => {
        const { ValidAPI } = await import("/app/api.js");
        return new ValidAPI().baseURL;
    });
    expect(baseURL).toBe(`${origin}/api/v1`);
});

test("real adapter preserves the released poll and TBH comment contracts", async ({ page }) => {
    await useProductionApiOrigin(page);
    const requests = [];
    await page.route(`${API_ORIGIN}/api/v1/**`, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        requests.push({
            method: request.method(),
            path: `${url.pathname}${url.search}`,
            body: request.postData() ? request.postDataJSON() : null,
        });
        await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });
    await page.goto("/app/?signin=1");
    requests.length = 0;
    await page.evaluate(async ({ userId }) => {
        const { ValidAPI } = await import("/app/api.js");
        const api = new ValidAPI();
        api.saveSession({ access_token: "comment-token", user: { id: userId } });
        const pollId = 42;
        const activityId = "21111111-1111-4111-8111-111111111111";
        const commentId = "31111111-1111-4111-8111-111111111111";
        const requestId = "41111111-1111-4111-8111-111111111111";
        const cursor = { id: commentId, created_at: "2026-09-05T12:30:00Z" };
        await api.getCommentModerationState(userId);
        await api.acknowledgeCommentModerationNotice(userId, 9);
        await api.listPollComments(userId, pollId, cursor, 30);
        await api.listPollCommentReplies(userId, pollId, commentId, cursor, 50);
        await api.createPollComment(userId, pollId, "Named comment", requestId, commentId);
        await api.setPollCommentReaction(userId, pollId, commentId, "love");
        await api.removePollCommentReaction(userId, pollId, commentId);
        await api.getPollCommentReactors(userId, pollId, commentId, 50, 50);
        await api.reportPollComment(userId, pollId, commentId, "inappropriate");
        await api.deletePollComment(userId, pollId, commentId);
        await api.listFeedActivityComments(userId, activityId, cursor, 30);
        await api.listFeedActivityCommentReplies(userId, activityId, commentId, cursor, 50);
        await api.createFeedActivityComment(userId, activityId, "TBH reply", requestId, commentId);
        await api.setFeedActivityCommentReaction(userId, activityId, commentId, "fire");
        await api.removeFeedActivityCommentReaction(userId, activityId, commentId);
        await api.getFeedActivityCommentReactors(userId, activityId, commentId, 0, 50);
        await api.reportFeedActivityComment(userId, activityId, commentId, "inappropriate");
        await api.deleteFeedActivityComment(userId, activityId, commentId);
    }, { userId: USER_ID });

    expect(requests).toHaveLength(18);
    expect(requests).toContainEqual({
        method: "GET",
        path: `/api/v1/users/${USER_ID}/comment-moderation/notice`,
        body: null,
    });
    expect(requests).toContainEqual({
        method: "POST",
        path: `/api/v1/users/${USER_ID}/comment-moderation/notices/9/acknowledge`,
        body: null,
    });
    expect(requests).toContainEqual({
        method: "POST",
        path: `/api/v1/users/${USER_ID}/feed/polls/42/comments`,
        body: {
            body: "Named comment",
            client_request_id: "41111111-1111-4111-8111-111111111111",
            parent_comment_id: "31111111-1111-4111-8111-111111111111",
        },
    });
    // The server registers no single-comment GET (only DELETE answers there).
    expect(requests.some((request) => request.method === "GET" && /\/comments\/[0-9a-f-]+$/.test(request.path))).toBe(false);
    expect(requests).toContainEqual({
        method: "PUT",
        path: `/api/v1/users/${USER_ID}/feed/activities/21111111-1111-4111-8111-111111111111/comments/31111111-1111-4111-8111-111111111111/reaction`,
        body: { reaction_type: "fire" },
    });
    expect(requests.some((request) => request.path.includes("before_created_at=2026-09-05T12%3A30%3A00Z"))).toBe(true);
    expect(requests.some((request) => request.path.includes("after_created_at=2026-09-05T12%3A30%3A00Z"))).toBe(true);
});

test("real adapter sends Android God Mode unsubscribe to the authenticated endpoint", async ({ page }) => {
    await useProductionApiOrigin(page);
    const requests = [];
    await page.route(`${API_ORIGIN}/api/v1/**`, async (route) => {
        const request = route.request();
        requests.push({
            method: request.method(),
            path: new URL(request.url()).pathname,
            authorization: request.headers().authorization,
        });
        await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ provider: "stripe", cancel_at_period_end: true }),
        });
    });
    await page.goto("/app/?signin=1");
    requests.length = 0;
    await page.evaluate(async (userId) => {
        const { ValidAPI } = await import("/app/api.js");
        const api = new ValidAPI();
        api.saveSession({ access_token: "unsubscribe-token", user: { id: userId } });
        await api.unsubscribeFromGodMode(userId);
    }, USER_ID);

    expect(requests).toEqual([{
        method: "POST",
        path: `/api/v1/users/${USER_ID}/god-mode/unsubscribe`,
        authorization: "Bearer unsubscribe-token",
    }]);
});

test("real adapter sends the God Mode free-week offer calls to the authenticated endpoints", async ({ page }) => {
    await useProductionApiOrigin(page);
    const requests = [];
    await page.route(`${API_ORIGIN}/api/v1/**`, async (route) => {
        const request = route.request();
        requests.push({
            method: request.method(),
            path: new URL(request.url()).pathname,
            authorization: request.headers().authorization,
        });
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ available: false }) });
    });
    await page.goto("/app/?signin=1");
    requests.length = 0;
    await page.evaluate(async (userId) => {
        const { ValidAPI } = await import("/app/api.js");
        const api = new ValidAPI();
        api.saveSession({ access_token: "offer-token", user: { id: userId } });
        await api.getGodModeRetentionOffer(userId);
        await api.acceptGodModeRetentionOffer(userId);
        await api.declineGodModeRetentionOffer(userId);
    }, USER_ID);

    const base = `/api/v1/users/${USER_ID}/god-mode/retention-offer`;
    expect(requests).toEqual([
        { method: "GET", path: base, authorization: "Bearer offer-token" },
        { method: "POST", path: base, authorization: "Bearer offer-token" },
        { method: "POST", path: `${base}/decline`, authorization: "Bearer offer-token" },
    ]);
});

test("real adapter sends Ask Me safety requests with explicit report reasons", async ({ page }) => {
    const requests = [];
    await page.addInitScript((apiOrigin) => {
        window.VALID_API_BASE_URL = `${apiOrigin}/api/v1`;
    }, API_ORIGIN);
    await page.route(`${API_ORIGIN}/api/v1/**`, async (route) => {
        const request = route.request();
        requests.push({
            method: request.method(),
            path: `${new URL(request.url()).pathname}${new URL(request.url()).search}`,
            body: request.postData() ? request.postDataJSON() : null,
        });
        const status = request.url().endsWith("/acknowledge") || request.url().endsWith("/report") ? 204 : 200;
        await route.fulfill({
            status,
            contentType: "application/json",
            body: status === 204 ? "" : JSON.stringify(request.url().includes("ask-sender-access")
                ? { status: "allowed", timeout_until: null, warning_count: 0, timeout_count: 0, message: null }
                : []),
        });
    });
    // Exercise only this adapter. Starting the full app also races its session read.
    await page.route("**/app/adapter-test.html", route => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
    await page.goto("/app/adapter-test.html");
    await page.evaluate(async ({ userId }) => {
        const { ValidAPI } = await import("/app/api.js");
        const api = new ValidAPI();
        api.saveSession({ access_token: "ask-safety-token", user: { id: userId } });
        await api.getAnonymousAskAccess(userId);
        await api.getAnonymousAskSafetyNotices(userId);
        await api.getAnonymousAskSafetyNotices(userId, true);
        await api.acknowledgeAnonymousAskSafetyNotice(userId, "notice-1");
        await api.reportAnonymousQuestion(userId, "question-1", "harassment");
    }, { userId: USER_ID });

    expect(requests).toEqual([
        { method: "GET", path: `/api/v1/users/${USER_ID}/ask-sender-access`, body: null },
        { method: "GET", path: `/api/v1/users/${USER_ID}/ask-safety-notices`, body: null },
        { method: "GET", path: `/api/v1/users/${USER_ID}/ask-safety-notices?include_acknowledged=true`, body: null },
        { method: "POST", path: `/api/v1/users/${USER_ID}/ask-safety-notices/notice-1/acknowledge`, body: null },
        { method: "POST", path: `/api/v1/users/${USER_ID}/anonymous-questions/question-1/report`, body: { reason: "harassment" } },
    ]);
});

test("real adapter privately dismisses a feed question through the feed endpoint", async ({ page }) => {
    await useProductionApiOrigin(page);
    const requests = [];
    await page.route(`${API_ORIGIN}/api/v1/**`, async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (path.endsWith("/feed/questions/101/dismiss")) {
            requests.push({
                method: request.method(),
                path,
                authorization: request.headers().authorization,
            });
        }
        await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ message: "Question dismissed from feed" }),
        });
    });
    await page.goto("/app/?signin=1");
    await page.evaluate(async ({ userId }) => {
        const { ValidAPI } = await import("/app/api.js");
        const api = new ValidAPI();
        api.saveSession({ access_token: "dismiss-token", user: { id: userId } });
        await api.dismissFeedQuestion(userId, 101);
    }, { userId: USER_ID });

    expect(requests).toEqual([{
        method: "POST",
        path: `/api/v1/users/${USER_ID}/feed/questions/101/dismiss`,
        authorization: "Bearer dismiss-token",
    }]);
});

test("real adapter sends bounded, encoded unified-search queries", async ({ page }) => {
    await useProductionApiOrigin(page);
    const urls = [];
    await page.route(`${API_ORIGIN}/api/v1/**`, async (route) => {
        urls.push(new URL(route.request().url()));
        await route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
    });
    await page.goto("/app/?signin=1");
    urls.length = 0;
    await page.evaluate(async (userId) => {
        const { ValidAPI } = await import("/app/api.js");
        const api = new ValidAPI();
        api.saveSession({ access_token: "search-token", user: { id: userId } });
        await Promise.all([
            api.getClassmates(userId, "Maya Chen", 10),
            api.getPersonalFeed(userId, 0, "Maya Chen"),
            api.getSchoolFeed(userId, null, "Maya Chen"),
            api.revealSender(userId, 9001),
            api.getPasskeyStatus(),
            api.getPasskeyRegistrationChallenge(userId),
            api.registerPasskey({ userId, credentialId: "AQID", publicKey: "BAUG", attestationObject: "BwgJ", clientDataJSON: "CgsM" }),
        ]);
    }, USER_ID);
    expect(urls.map((url) => `${url.pathname}${url.search}`).sort()).toEqual([
        `/api/v1/users/${USER_ID}/classmates?limit=10&search=Maya+Chen`,
        `/api/v1/users/${USER_ID}/feed/school?limit=20&search=Maya+Chen`,
        `/api/v1/users/${USER_ID}/feed?limit=20&offset=0&search=Maya+Chen`,
        `/api/v1/users/${USER_ID}/reveals/9001`,
        "/api/v1/auth/passkey/register",
        `/api/v1/auth/passkey/register/challenge?userId=${USER_ID}`,
        "/api/v1/auth/passkey/status",
    ].sort());
});

test("real adapter uses the scoped aura boost endpoints", async ({ page }) => {
    await useProductionApiOrigin(page);
    const requests = [];
    await page.route(`${API_ORIGIN}/api/v1/**`, async (route) => {
        const request = route.request();
        requests.push({
            method: request.method(),
            path: new URL(request.url()).pathname,
            body: request.postDataJSON(),
            authorization: request.headers().authorization,
        });
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ aura_points: 100 }) });
    });
    await page.goto("/app/?signin=1");
    requests.length = 0;
    await page.evaluate(async ({ userId, targetId }) => {
        const { ValidAPI } = await import("/app/api.js");
        const api = new ValidAPI();
        api.saveSession({ access_token: "boost-token", user: { id: userId } });
        await api.purchaseGlobalBoost(userId);
        await api.purchaseTargetedBoost(userId, targetId);
    }, { userId: USER_ID, targetId: "21111111-1111-1111-1111-111111111111" });

    expect(requests).toEqual([
        {
            method: "POST",
            path: `/api/v1/users/${USER_ID}/visibility-boosts/global`,
            body: null,
            authorization: "Bearer boost-token",
        },
        {
            method: "POST",
            path: `/api/v1/users/${USER_ID}/visibility-boosts/targeted`,
            body: { target_user_id: "21111111-1111-1111-1111-111111111111" },
            authorization: "Bearer boost-token",
        },
    ]);
});

test("real adapter matches the TBH and typed-reaction contracts", async ({ page }) => {
    const requests = [];
    await page.addInitScript((apiOrigin) => {
        window.VALID_API_BASE_URL = `${apiOrigin}/api/v1`;
    }, API_ORIGIN);
    await page.route(`${API_ORIGIN}/api/v1/**`, async (route) => {
        const request = route.request();
        requests.push({
            method: request.method(),
            path: `${new URL(request.url()).pathname}${new URL(request.url()).search}`,
            body: request.postData() ? request.postDataJSON() : null,
            authorization: request.headers().authorization || null,
        });
        await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });
    await page.goto("/app/?signin=1");
    requests.length = 0;
    await page.evaluate(async ({ userId }) => {
        const { ValidAPI } = await import("/app/api.js");
        const api = new ValidAPI();
        const requestId = "31111111-1111-1111-1111-111111111111";
        const responseId = "41111111-1111-1111-1111-111111111111";
        const activityId = "51111111-1111-1111-1111-111111111111";
        const targetId = "21111111-1111-1111-1111-111111111111";
        const idempotencyKey = "61111111-1111-1111-1111-111111111111";
        api.saveSession({ access_token: "tbh-token", user: { id: userId } });
        await api.getSchoolFeed(userId, null, "", "hottest", 100);
        await api.setFeedReaction(userId, 42, "fire");
        await api.removeFeedReaction(userId, 42);
        await api.getFeedReactors(userId, 42, "love");
        await api.getFeedItem(userId, 42);
        await api.setFeedActivityReaction(userId, activityId, "funny");
        await api.removeFeedActivityReaction(userId, activityId);
        await api.getFeedActivityReactors(userId, activityId, "eyes");
        await api.getTbhRequestTargets(userId, "Maya Chen");
        await api.createTbhRequest(userId, targetId, "your_vibe", idempotencyKey);
        await api.getPendingTbhRequests(userId);
        await api.openTbhRequest(userId, requestId);
        await api.dismissTbhRequest(userId, requestId);
        await api.suppressTbhRequester(userId, targetId);
        await api.respondToTbhRequest(userId, requestId, "You make every room feel welcoming.", idempotencyKey);
        await api.getTbhInbox(userId);
        await api.getSentTbhs(userId);
        await api.getTbhSchoolFeed(userId, "hottest");
        await api.getTbhResponse(userId, responseId);
    }, { userId: USER_ID });

    expect(requests).toEqual([
        { method: "GET", path: `/api/v1/users/${USER_ID}/feed/school?limit=100&sort=hottest`, body: null, authorization: "Bearer tbh-token" },
        { method: "PUT", path: `/api/v1/users/${USER_ID}/feed/reactions/42`, body: { reaction_type: "fire" }, authorization: "Bearer tbh-token" },
        { method: "DELETE", path: `/api/v1/users/${USER_ID}/feed/reactions/42`, body: null, authorization: "Bearer tbh-token" },
        { method: "GET", path: `/api/v1/users/${USER_ID}/feed/reactions/42?reaction_type=love`, body: null, authorization: "Bearer tbh-token" },
        { method: "GET", path: `/api/v1/users/${USER_ID}/feed/item/42`, body: null, authorization: "Bearer tbh-token" },
        { method: "PUT", path: `/api/v1/users/${USER_ID}/feed/activities/51111111-1111-1111-1111-111111111111/reaction`, body: { reaction_type: "funny" }, authorization: "Bearer tbh-token" },
        { method: "DELETE", path: `/api/v1/users/${USER_ID}/feed/activities/51111111-1111-1111-1111-111111111111/reaction`, body: null, authorization: "Bearer tbh-token" },
        { method: "GET", path: `/api/v1/users/${USER_ID}/feed/activities/51111111-1111-1111-1111-111111111111/reactions?reaction_type=eyes`, body: null, authorization: "Bearer tbh-token" },
        { method: "GET", path: `/api/v1/users/${USER_ID}/tbh-request-targets?search=Maya+Chen`, body: null, authorization: "Bearer tbh-token" },
        { method: "POST", path: `/api/v1/users/${USER_ID}/tbh-requests`, body: { recipient_user_id: "21111111-1111-1111-1111-111111111111", prompt_key: "your_vibe", idempotency_key: "61111111-1111-1111-1111-111111111111" }, authorization: "Bearer tbh-token" },
        { method: "GET", path: `/api/v1/users/${USER_ID}/tbh-requests/pending`, body: null, authorization: "Bearer tbh-token" },
        { method: "POST", path: `/api/v1/users/${USER_ID}/tbh-requests/31111111-1111-1111-1111-111111111111/open`, body: null, authorization: "Bearer tbh-token" },
        { method: "POST", path: `/api/v1/users/${USER_ID}/tbh-requests/31111111-1111-1111-1111-111111111111/dismiss`, body: null, authorization: "Bearer tbh-token" },
        { method: "POST", path: `/api/v1/users/${USER_ID}/tbh-suppressions/21111111-1111-1111-1111-111111111111`, body: null, authorization: "Bearer tbh-token" },
        { method: "POST", path: `/api/v1/users/${USER_ID}/tbh-requests/31111111-1111-1111-1111-111111111111/respond`, body: { body: "You make every room feel welcoming.", idempotency_key: "61111111-1111-1111-1111-111111111111" }, authorization: "Bearer tbh-token" },
        { method: "GET", path: `/api/v1/users/${USER_ID}/tbh-inbox`, body: null, authorization: "Bearer tbh-token" },
        { method: "GET", path: `/api/v1/users/${USER_ID}/tbh-sent`, body: null, authorization: "Bearer tbh-token" },
        { method: "GET", path: `/api/v1/users/${USER_ID}/tbh-school-feed?sort=hottest`, body: null, authorization: "Bearer tbh-token" },
        { method: "GET", path: `/api/v1/users/${USER_ID}/tbh-responses/41111111-1111-1111-1111-111111111111`, body: null, authorization: "Bearer tbh-token" },
    ]);
});

test("real adapter does not expose an upstream HTML error page", async ({ page }) => {
    await page.addInitScript((apiOrigin) => {
        window.VALID_API_BASE_URL = `${apiOrigin}/api/v1`;
    }, API_ORIGIN);
    await page.route(`${API_ORIGIN}/api/v1/config`, async (route) => {
        await route.fulfill({
            status: 502,
            contentType: "text/html",
            body: "<!DOCTYPE html><html><body>via_upstream</body></html>",
        });
    });
    await page.goto("/app/?signin=1");

    const error = await page.evaluate(async () => {
        const { ValidAPI } = await import("/app/api.js");
        try {
            await new ValidAPI().getConfig();
            return null;
        } catch (caught) {
            return { message: caught.message, status: caught.status, detail: caught.detail };
        }
    });

    expect(error).toEqual({
        message: "Valid is temporarily unavailable. Please try again in a moment.",
        status: 502,
        detail: "<!DOCTYPE html><html><body>via_upstream</body></html>",
    });
});

test("real adapter turns a FastAPI 422 detail array into a readable field message", async ({ page }) => {
    await page.addInitScript((apiOrigin) => {
        window.VALID_API_BASE_URL = `${apiOrigin}/api/v1`;
    }, API_ORIGIN);
    await page.route(`${API_ORIGIN}/api/v1/config`, (route) => route.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify({ detail: [{ loc: ["body", "username"], msg: "String should have at least 3 characters", type: "string_too_short" }] }),
    }));
    await page.goto("/app/?signin=1");
    const error = await page.evaluate(async () => {
        const { ValidAPI } = await import("/app/api.js");
        const { userMessage } = await import("/app/user-message.js");
        try { await new ValidAPI().getConfig(); return null; }
        catch (caught) { return { message: caught.message, status: caught.status, shown: userMessage(caught, "fallback") }; }
    });
    expect(error).toEqual({ message: "Username must be at least 3 characters.", status: 422, shown: "Username must be at least 3 characters." });
});

function profile(firstName = "Jordan", auraPoints = 500) {
    return {
        user_id: USER_ID,
        first_name: firstName,
        last_name: "Lee",
        username: firstName.toLowerCase(),
        school_id: 77,
        school_name: "Westview High School",
        grade: "Junior",
        gender: "non-binary",
        aura_points: auraPoints,
        vote_count: 4,
        current_streak: 1,
        can_change_information: true,
    };
}

async function installCredentialStub(page, operation) {
    await page.addInitScript((credentialOperation) => {
        class TestPublicKeyCredential {}
        Object.defineProperty(window, "PublicKeyCredential", { value: TestPublicKeyCredential });
        const bytes = (...values) => Uint8Array.from(values).buffer;
        const credential = {
            rawId: bytes(1, 2, 3, 4),
            response: credentialOperation === "get"
                ? {
                    authenticatorData: bytes(5, 6),
                    signature: bytes(7, 8),
                    clientDataJSON: bytes(9, 10),
                    userHandle: null,
                }
                : {
                    attestationObject: bytes(11, 12),
                    clientDataJSON: bytes(13, 14),
                    getPublicKey: () => bytes(15, 16),
                },
        };
        Object.defineProperty(Navigator.prototype, "credentials", {
            configurable: true,
            get: () => ({
                get: async () => credential,
                create: async () => credential,
            }),
        });
    }, operation);
}

async function installWebPushStub(page, { existing = true, permission = "granted" } = {}) {
    await page.addInitScript(({ hasExistingSubscription, initialPermission }) => {
        let currentSubscription = null;
        const subscription = {
            endpoint: "https://web.push.apple.com/test-subscription",
            options: {},
            toJSON: () => ({
                endpoint: "https://web.push.apple.com/test-subscription",
                keys: { p256dh: "browser-public-key-value", auth: "browser-auth-value" },
            }),
            unsubscribe: async () => {
                currentSubscription = null;
                return true;
            },
        };
        currentSubscription = hasExistingSubscription ? subscription : null;
        const pushManager = {
            getSubscription: async () => currentSubscription,
            subscribe: async () => {
                currentSubscription = subscription;
                return subscription;
            },
        };
        const serviceWorker = {
            ready: Promise.resolve({ pushManager }),
            register: async () => ({ pushManager }),
            addEventListener: () => {},
        };
        Object.defineProperty(window, "PushManager", { configurable: true, value: function PushManager() {} });
        Object.defineProperty(window, "Notification", {
            configurable: true,
            value: {
                permission: initialPermission,
                requestPermission: async () => { window.Notification.permission = "granted"; return "granted"; },
            },
        });
        Object.defineProperty(Navigator.prototype, "serviceWorker", {
            configurable: true,
            get: () => serviceWorker,
        });
    }, { hasExistingSubscription: existing, initialPermission: permission });
}

async function interceptProductionAPI(page, { signup = false, phoneProof = null, phoneExists = false, profileAura = 500, questionFailureCount = 0, webPushFailureCount = 0, feedLocked = false, wrappedAskTarget = false } = {}) {
    await useProductionApiOrigin(page);
    const imagePixel = readFileSync(new URL("../assets/pwa/icon-192.png", import.meta.url));
    await page.route("https://cdn.example/**", (route) => {
        if (route.request().url().includes("_thumb.")) return route.fulfill({ status: 404 });
        return route.fulfill({ status: 200, contentType: "image/png", body: imagePixel });
    });
    const requests = [];
    let questionAttempts = 0;
    let webPushAttempts = 0;
    const questionSubmissions = [
        {
            id: "61111111-1111-1111-1111-111111111111",
            status: "approved",
            question_text: "Who makes everyone feel included?",
            image_url: "https://cdn.example/question.png",
            aura_spent: 200,
            is_anonymous: false,
            submitted_at: "2026-09-01T12:00:00Z",
            reviewed_at: "2026-09-02T12:00:00Z",
            question_id: 99,
            question_is_active: true,
            vote_count: 8,
            results_visible: true,
            results_minimum_votes: 5,
            vote_results: [{ name: "Maya Chen", vote_count: 5 }, { name: "Noah Williams", vote_count: 3 }],
        },
        {
            id: "62222222-2222-2222-2222-222222222222",
            status: "pending",
            question_text: "Who has the most creative study routine?",
            image_url: null,
            aura_spent: 200,
            is_anonymous: true,
            submitted_at: "2026-09-04T12:00:00Z",
            reviewed_at: null,
            question_id: null,
            question_is_active: null,
            vote_count: 0,
            results_visible: false,
            results_minimum_votes: 5,
            vote_results: [],
        },
    ];
    await page.route(`${API_ORIGIN}/api/v1/**`, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const path = `${url.pathname}${url.search}`;
        let body = null;
        if (request.postData()) {
            try { body = request.postDataJSON(); } catch { body = request.postData(); }
        }
        requests.push({
            method: request.method(),
            path,
            body,
            authorization: request.headers().authorization || null,
            contentType: request.headers()["content-type"] || null,
            clientInstance: request.headers()["x-client-instance-id"] || null,
        });

        const fulfill = (payload, status = 200) => route.fulfill({
            status,
            contentType: "application/json",
            headers: status === 401 ? { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" } : {},
            body: payload === null ? "" : JSON.stringify(payload),
        });

        if (path === "/api/v1/auth/session") {
            return fulfill({ detail: "Authentication required" }, 401);
        }
        if (path === "/api/v1/auth/passkey/authenticate/challenge") {
            return fulfill({
                challenge: "AQIDBA==",
                rpId: "six7.lol",
                allowCredentials: null,
                timeout: 60_000,
                correlationId: "contract-correlation",
            });
        }
        if (path === "/api/v1/auth/passkey/authenticate") {
            return fulfill({ access_token: "session-token", user: { id: USER_ID, subscribed_user: false } });
        }
        if (path === "/api/v1/auth/passkey/status") return fulfill({ registered: true, credentialCount: 1 });
        if (path === "/api/v1/web-push/config") {
            return fulfill({ enabled: true, vapid_public_key: "BC31fbRg792qbDNr_PaGHMhLlTjBL2VYpOkkhRS85gA1ofvBUbi0Vmixqdr3V7Exm4820s27ZpvNbcTkuTHMDKM" });
        }
        if (path === "/api/v1/notification-preferences" && request.method() === "POST") {
            return fulfill({ user_id: USER_ID, soft_prompt_shown_count: 0 });
        }
        if (path === `/api/v1/users/${USER_ID}/web-push-subscriptions` && request.method() === "DELETE") {
            return fulfill(null, 204);
        }
        if (path === "/api/v1/notification-preferences/streak-warning-open" && request.method() === "POST") {
            return fulfill({ recorded: true });
        }
        if (path === `/api/v1/users/${USER_ID}/web-push-subscriptions` && request.method() === "POST") {
            webPushAttempts += 1;
            if (webPushAttempts <= webPushFailureCount) return fulfill({ detail: "Subscription write failed" }, 500);
            return fulfill({ registered: true });
        }
        if (path === "/api/v1/users/username-available/taylor_j") return fulfill({ available: true, username: "taylor_j" });
        if (path === "/api/v1/highschools/nearby?zip_code=90210&limit=50") {
            return fulfill({
                zip_code: "90210",
                schools: [{ id: 77, name: "Westview High School", city: "Los Angeles", state: "CA", logo_url: "", member_count: 12, min_grade: 9, max_grade: 12, distance_miles: 0.8 }],
            });
        }
        if (path === "/api/v1/highschools/77/kind") return fulfill({ school_id: 77, is_college: false });
        if (path === "/api/v1/highschools/request") {
            return fulfill({ school: { id: 77, name: body.school_name, city: body.city, state: body.state } });
        }
        if (path === "/api/v1/auth/passkey/signup/challenge") {
            return fulfill({
                challenge: "AQIDBA==",
                userId: USER_ID,
                userName: body.username,
                rpId: "six7.lol",
                rpName: "Valid",
            });
        }
        if (path === "/api/v1/users/phone-check") {
            return fulfill({
                exists: phoneExists,
                vote_count: 6,
                status: phoneExists ? "existing_complete_account" : "available",
                has_profile: phoneExists,
            });
        }
        if (path === "/api/v1/auth/phone/request/web") {
            return fulfill({
                phone_number: "4155550123",
                channel: "sms",
                status: "pending",
                attempt_count: 1,
                check_count: 0,
                last_sent_at: new Date().toISOString(),
                can_resend: false,
            });
        }
        if (path === "/api/v1/auth/phone/confirm") {
            return fulfill({
                phone_number: "4155550123",
                channel: "sms",
                status: "approved",
                attempt_count: 1,
                check_count: 1,
                last_sent_at: new Date().toISOString(),
                is_approved: true,
                // A server from before phone proofs answers none (the default).
                ...(phoneProof ? { signup_proof: typeof phoneProof === "function" ? phoneProof() : phoneProof } : {}),
            });
        }
        if (path === "/api/v1/auth/passkey/signup/complete") {
            return fulfill({ access_token: "session-token", user: { id: USER_ID, subscribed_user: false }, profile: profile("Taylor", profileAura) });
        }
        if (path === `/api/v1/users/${USER_ID}`) return fulfill({ id: USER_ID, subscribed_user: false });
        if (path === `/api/v1/users/${USER_ID}/profile`) return fulfill(profile(signup ? "Taylor" : "Jordan", profileAura));
        if (path === "/api/v1/users/21111111-1111-1111-1111-111111111111/profile") {
            return fulfill({ ...profile("Maya", 0), user_id: "21111111-1111-1111-1111-111111111111", last_name: "Chen", username: "maya_c", bio: "Student council and bad puns.", vote_count: 61 });
        }
        if (path === "/api/v1/users/21111111-1111-1111-1111-111111111111/ask-target") {
            const askTarget = { public_token: "maya-contract" };
            return fulfill(wrappedAskTarget ? { target: askTarget } : askTarget);
        }
        if (path === `/api/v1/users/${USER_ID}/classmates/status`) {
            return fulfill(feedLocked
                ? { is_unlocked: false, lock_reasons: ["votes"], votes_cast: 1, required_votes: 3 }
                : { is_unlocked: true, lock_reasons: [], votes_cast: 3, required_votes: 3 });
        }
        if (path === `/api/v1/users/${USER_ID}/feed?limit=20&offset=0`) return fulfill([]);
        if (path.startsWith(`/api/v1/users/${USER_ID}/feed?limit=20&offset=0&search=`)) return fulfill([]);
        if (path === `/api/v1/users/${USER_ID}/anonymous-inbox?limit=50&offset=0&include_sent=true`) {
            return fulfill({ questions: [], answers: [], sent: [] });
        }
        if (path === `/api/v1/users/${USER_ID}/questions/unanswered`) {
            return fulfill({ questions: [{ id: 201, question_text: "Who gives the best advice?", image_url: null }] });
        }
        // Play asks for 500; the Classmates screen asks for everyone, with no limit.
        if ([`/api/v1/users/${USER_ID}/classmates?limit=500`, `/api/v1/users/${USER_ID}/classmates`].includes(path)) {
            return fulfill([
                { user_id: "31111111-1111-1111-1111-111111111111", first_name: "Noah", last_name: "Williams", weekly_vote_count: 3, profile_picture_url: "https://cdn.example/noah.jpg" },
                { user_id: "41111111-1111-1111-1111-111111111111", first_name: "Ava", last_name: "Patel", weekly_vote_count: 100, profile_picture_url: "https://cdn.example/default.png" },
                { user_id: "21111111-1111-1111-1111-111111111111", first_name: "Maya", last_name: "Chen", grade: "Senior", weekly_vote_count: 22, profile_picture_url: "https://cdn.example/maya.jpg", profile_picture_url_thumb: "https://cdn.example/maya_thumb.jpg" },
                { user_id: "51111111-1111-1111-1111-111111111111", first_name: "Eli", last_name: "Brooks", weekly_vote_count: 50 },
            ]);
        }
        if (path === `/api/v1/users/${USER_ID}/contacts?limit=250&offset=0`) {
            return fulfill([
                { phone_number: "a".repeat(64), hashed_phone_number: null, name: "Riley Stone", is_six7_user: false, user_id: null, recommendation_strength: 2, vote_count: 0, visibility_boosts: [] },
            ]);
        }
        if (path === `/api/v1/users/${USER_ID}/blocks/profiles`) return fulfill([]);
        if (path.startsWith(`/api/v1/users/${USER_ID}/classmates?limit=10&search=`)) {
            return fulfill([{ user_id: "21111111-1111-1111-1111-111111111111", first_name: "Maya", last_name: "Chen", grade: "Senior" }]);
        }
        if (path === `/api/v1/users/${USER_ID}/invites/status`) return fulfill({ limit: 3, sent_today: 0, remaining: 3 });
        if (path === "/api/v1/config") return fulfill({
            nomination_aura_cost: 100,
            question_submission_aura_cost: 200,
            tbh_request_aura_cost: 100,
            enable_tbh_requests: true,
            max_custom_question_length: 280,
            max_skips_per_set: 3,
            play_lock_time_seconds: 60,
            turnstile_site_key: "public-site-key",
        });
        if (path === `/api/v1/users/${USER_ID}/question-answers`) {
            return fulfill({ aura_points_earned: 5, total_aura_points: 55, current_streak: 1, streak_multiplier: 1 });
        }
        if (path.startsWith(`/api/v1/users/${USER_ID}/top-questions?`)) return fulfill([]);
        if (path === `/api/v1/users/${USER_ID}/ask-link`) {
            return fulfill({ share_url: "https://validapp.lol/a/contract", is_active: true });
        }
        if (path === `/api/v1/users/${USER_ID}/tbh-request-targets`) {
            return fulfill({
                items: [{ user_id: "21111111-1111-1111-1111-111111111111", first_name: "Maya", last_name: "Chen", username: "maya_c", profile_picture_url: null, state: "eligible", active_request_id: null, next_allowed_at: null }],
                next_cursor: null,
            });
        }
        if (path === `/api/v1/users/${USER_ID}/ask-sender-access`) {
            return fulfill({ status: "allowed", timeout_until: null, warning_count: 0, timeout_count: 0, message: null });
        }
        if (path === `/api/v1/users/${USER_ID}/ask-safety-notices`) return fulfill([]);
        if (path === `/api/v1/users/${USER_ID}/ask-safety-notices?include_acknowledged=true`) return fulfill([]);
        if (path === `/api/v1/users/${USER_ID}/question-submissions?limit=100` && request.method() === "GET") {
            return fulfill(questionSubmissions);
        }
        if (path.startsWith(`/api/v1/users/${USER_ID}/question-submissions/`) && request.method() === "DELETE") {
            const submissionId = path.split("/").at(-1);
            const question = questionSubmissions.find((item) => item.id === submissionId);
            if (!question) return fulfill({ detail: "Question submission not found" }, 404);
            if (question.status === "approved") {
                question.question_is_active = false;
                return fulfill({ id: question.id, message: "Question deactivated and removed from future school questions. Existing polls and results were kept.", aura_refunded: 0, question_removed_from_school: true });
            }
            questionSubmissions.splice(questionSubmissions.indexOf(question), 1);
            return fulfill({ id: question.id, message: "Question deleted before approval and removed from review.", aura_refunded: question.aura_spent, question_removed_from_school: false });
        }
        if (path === `/api/v1/users/${USER_ID}/question-submissions` && request.method() === "POST") {
            questionAttempts += 1;
            if (questionAttempts <= questionFailureCount) return fulfill({ detail: "Temporary upstream failure" }, 500);
            return fulfill({
                id: "61111111-1111-1111-1111-111111111111",
                status: "pending",
                aura_spent: 200,
                is_duplicate: questionFailureCount > 0,
            });
        }
        if (url.pathname === "/api/v1/feedback" && request.method() === "GET") {
            return fulfill({
                feedback: [
                    {
                        id: "71111111-1111-1111-1111-111111111111",
                        user_id: USER_ID,
                        feedback_text: "Make the active tab easier to spot.",
                        created_at: "2026-09-03T14:00:00Z",
                        photo_url: null,
                        notice_type: "feedback_response",
                        report_subject_type: null,
                        responses: [
                            {
                                id: "72222222-2222-2222-2222-222222222222",
                                feedback_id: "71111111-1111-1111-1111-111111111111",
                                response_text: "Thanks — we improved the active navigation state.",
                                created_at: "2026-09-04T16:00:00Z",
                            },
                        ],
                    },
                ],
            });
        }
        if (path === "/api/v1/feedback" && request.method() === "POST") {
            return fulfill({
                id: "71111111-1111-1111-1111-111111111111",
                user_id: USER_ID,
                feedback_text: "Make the active tab easier to spot.",
                created_at: new Date().toISOString(),
                photo_url: null,
            }, 201);
        }
        if (path === `/api/v1/users/${USER_ID}/profile-picture`) return fulfill({ url: "https://cdn.example/avatar.jpg" });
        if (path === "/api/v1/auth/logout") return fulfill(null, 204);
        return fulfill({ detail: `Unexpected production-adapter request: ${request.method()} ${path}` }, 500);
    });
    return requests;
}

test("real adapter signs in, authenticates API calls, and revokes logout", async ({ page }) => {
    await installCredentialStub(page, "get");
    const requests = await interceptProductionAPI(page);

    await page.goto("/app/?signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();

    const assertion = requests.find((request) => request.path === "/api/v1/auth/passkey/authenticate");
    expect(assertion.authorization).toBeNull();
    expect(assertion.body).toMatchObject({
        credentialId: "AQIDBA==",
        authenticatorData: "BQY=",
        signature: "Bwg=",
        clientDataJSON: "CQo=",
        correlationId: "contract-correlation",
    });
    // The signed-in shell appears before its asynchronous profile read starts.
    await expect.poll(() => requests.some((request) => request.path.endsWith("/profile"))).toBe(true);
    const profileRequest = requests.find((request) => request.path.endsWith("/profile"));
    expect(profileRequest.authorization).toBe("Bearer session-token");

    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect.poll(() => requests.some((request) => request.path === "/api/v1/auth/logout")).toBe(true);
    const logout = requests.find((request) => request.path === "/api/v1/auth/logout");
    expect(logout.authorization).toBe("Bearer session-token");
});

test("Settings submits authenticated multipart feedback", async ({ page }) => {
    await page.addInitScript((apiOrigin) => {
        window.VALID_API_BASE_URL = `${apiOrigin}/api/v1`;
    }, API_ORIGIN);
    await installCredentialStub(page, "get");
    const requests = await interceptProductionAPI(page);

    await page.goto("/app/?signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Leave feedback" }).click();
    const dialog = page.getByRole("dialog", { name: "Feedback" });
    await dialog.getByLabel("We read every note").fill("Make the active tab easier to spot.");
    await dialog.getByLabel("Add a photo").setInputFiles({
        name: "screen.png",
        mimeType: "image/png",
        buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"),
    });
    await expect(dialog.getByText("Photo attached")).toBeVisible();
    await dialog.getByRole("button", { name: "Send" }).click();

    await expect(dialog).toBeHidden();
    const request = requests.find((candidate) => candidate.path === "/api/v1/feedback" && candidate.method === "POST");
    expect(request).toMatchObject({ method: "POST", authorization: "Bearer session-token" });
    expect(request.contentType).toMatch(/^multipart\/form-data; boundary=/);
    expect(request.body).toContain('name="feedback_text"');
    expect(request.body).toContain("Make the active tab easier to spot.");
    expect(request.body).toContain('filename="feedback.jpg"');
});

test("incomplete Web Push setup stays retryable until the backend confirms registration", async ({ page }) => {
    await page.addInitScript((apiOrigin) => {
        window.VALID_API_BASE_URL = `${apiOrigin}/api/v1`;
    }, API_ORIGIN);
    await installCredentialStub(page, "get");
    await installWebPushStub(page);
    const requests = await interceptProductionAPI(page, { webPushFailureCount: 1 });

    await page.goto("/app/?signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();

    // Settings → Notifications: until the backend confirms, the sheet's
    // banner stays up and its button retries.
    await page.locator("#notificationButton").click();
    const sheet = page.getByRole("dialog", { name: "Notifications" });
    const banner = sheet.locator("#notificationPermissionBanner");
    await expect(banner).toContainText("Notifications aren't on yet");
    await banner.getByRole("button", { name: "Turn on notifications" }).click();
    await expect(banner).toBeHidden();
    expect(requests.filter((request) => request.path.endsWith("/web-push-subscriptions"))).toHaveLength(2);
});

test("locked Feed shows received votes, vote-to-unlock, and notification activation", async ({ page }) => {
    await page.addInitScript((apiOrigin) => {
        window.VALID_API_BASE_URL = `${apiOrigin}/api/v1`;
    }, API_ORIGIN);
    await installCredentialStub(page, "get");
    // Not yet asked: a browser that already allows notifications is
    // subscribed quietly on load and never sees this button.
    await installWebPushStub(page, { existing: false, permission: "default" });
    const requests = await interceptProductionAPI(page, { feedLocked: true });

    await page.goto("/app/?signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();

    const gate = page.locator("#feedGateLock");
    // FeedVoteLockedView: the title follows the unread count; vote alerts sit below the card.
    await expect(gate.getByRole("heading", { name: /^(You got voted for|Feed is locked)$/ })).toBeVisible();
    await expect(gate.getByRole("button", { name: "Vote now to unlock Feed" })).toBeVisible();
    // FeedVoteLockedView "Vote alerts".
    const notificationButton = gate.getByRole("button", { name: "Vote alerts" });
    await expect(notificationButton).toBeVisible();
    await expect(notificationButton).toContainText("Know right away when someone picks you.");
    await notificationButton.click();
    // iOS: the card opens the soft prompt first; Allow asks the browser.
    await page.getByRole("button", { name: "Allow", exact: true }).click();

    await expect(notificationButton).toBeHidden();
    // The card hides once the browser allows; the subscription is sent just after.
    await expect.poll(() => requests.filter((request) => request.path.endsWith("/web-push-subscriptions")).length).toBe(1);
    // Exactly one: a duplicate subscription arriving just after must still fail.
    await page.waitForTimeout(1_000);
    expect(requests.filter((request) => request.path.endsWith("/web-push-subscriptions"))).toHaveLength(1);
});

test("allowed but unsubscribed browsers re-subscribe quietly once", async ({ page }) => {
    await page.addInitScript((apiOrigin) => {
        window.VALID_API_BASE_URL = `${apiOrigin}/api/v1`;
    }, API_ORIGIN);
    await installCredentialStub(page, "get");
    await installWebPushStub(page, { existing: false, permission: "granted" });
    const requests = await interceptProductionAPI(page);
    const subscriptionWrites = () => requests.filter((request) => request.path.endsWith("/web-push-subscriptions") && request.method === "POST");
    const resubscribeEvents = () => requests.filter((request) => request.path === "/api/v1/notification-preferences"
        && request.body?.action === "web_resubscribed");

    await page.goto("/app/?signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await expect.poll(() => subscriptionWrites().length).toBe(1);
    // Subscribed again: the Notifications sheet has no permission banner.
    await page.locator("#notificationButton").click();
    const sheet = page.getByRole("dialog", { name: "Notifications" });
    await expect(sheet.getByRole("switch", { name: "Votes" })).toBeVisible();
    await expect(sheet.locator("#notificationPermissionBanner")).toBeHidden();
    // Focus and visibility events while subscribed do not subscribe again.
    await page.evaluate(() => { dispatchEvent(new Event("focus")); dispatchEvent(new Event("focus")); });
    await page.waitForTimeout(300);
    expect(subscriptionWrites()).toHaveLength(1);
    expect(resubscribeEvents()).toHaveLength(1);
});

test("unified search debounces rapid typing into one bounded request pair", async ({ page }) => {
    await installCredentialStub(page, "get");
    const requests = await interceptProductionAPI(page);
    await page.goto("/app/?signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
    await expect.poll(() => requests.some((request) => request.path.endsWith("/feed?limit=20&offset=0"))).toBe(true);
    await expect(page.locator("#feedStatus")).toHaveText("");
    // Wait for the complete sign-in bootstrap, including its final feed load.
    // An earlier navigation load can finish before handlePasskeySignIn does.
    await expect(page.locator("#passkeyButton")).toBeEnabled();
    requests.length = 0;

    await page.getByPlaceholder("Search your inbox...").evaluate((input) => {
        for (const value of ["M", "Ma", "May", "Maya"]) {
            input.value = value;
            input.dispatchEvent(new InputEvent("input", { bubbles: true, data: value.at(-1), inputType: "insertText" }));
        }
    });
    await expect.poll(() => requests.filter((request) => request.path.includes("/classmates?limit=10&search=")).length).toBe(1);
    await page.waitForTimeout(450);
    expect(requests.filter((request) => request.path.includes("/classmates?limit=10&search=")).length).toBe(1);
    expect(requests.filter((request) => request.path.includes("/feed?limit=20&offset=0&search=")).length).toBe(1);
});

test("a restored account discards incoming and unfinished signup invites before expiry", async ({ page }) => {
    await page.route("https://**/*", route => route.abort());
    await installCredentialStub(page, "create");
    await installTurnstileStub(page);
    const requests = await interceptProductionAPI(page, { signup: true });
    await page.goto("/app/?signup=1&invite=first_invite");
    await expect(page.locator("#signupDialog")).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("valid:invite-token"))).toBe("first_invite");

    // An existing app window is navigated to a second invite after login in another tab.
    await page.route(`${API_ORIGIN}/api/v1/auth/session`, route => route.fulfill({
        json: { access_token: "session-token", user: { id: USER_ID } },
    }));
    await page.addInitScript(() => {
        // The tab router deliberately replaces the hash later. Inspect the scrub itself.
        const replace = history.replaceState.bind(history);
        history.replaceState = (...args) => {
            const before = location.search;
            replace(...args);
            if (before.includes("invite=") && !location.search.includes("invite=")) {
                window.scrubbed = location.search + location.hash;
            }
        };
    });
    await page.goto("/app/?signup=1&invite=second_invite&inviteToken=old_alias&tag=one&tag=two#keep");
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.scrubbed)).toBe("?signup=1&tag=one&tag=two#keep");
    expect(await page.evaluate(() => sessionStorage.getItem("valid:invite-token"))).toBeNull();

    await page.evaluate(() => window.dispatchEvent(new Event("valid:session-expired")));
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: "Cancel" }).click();
    const dialog = page.locator("#signupDialog");
    await fillProductionSignup(dialog);
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("button", { name: "Create passkey" }).click();
    await expect(dialog.getByRole("button", { name: "Let's Go!" })).toBeVisible();
    const completion = requests.find(r => r.path.endsWith("/auth/passkey/signup/complete"));
    expect(completion.body).not.toHaveProperty("inviteToken");
});

test("real adapter links signup only after Turnstile-backed SMS verification", async ({ page }) => {
    await installCredentialStub(page, "create");
    await installTurnstileStub(page);
    const requests = await interceptProductionAPI(page, { signup: true });

    // A friend opened their copied invitation directly in Chrome.
    await page.goto("/app/?signup=1&invite=demo_invite_888");
    const dialog = page.locator("#signupDialog");
    await expect(dialog).toBeVisible();
    expect(page.url()).not.toContain("demo_invite_888");
    await page.reload();
    await expect(dialog).toBeVisible();
    await fillProductionSignup(dialog);
    await dialog.getByLabel(/Profile photo/).setInputFiles("assets/valid_logo.png");
    await page.locator(".avatar-crop-dialog").getByRole("button", { name: "Use photo" }).click();
    await expect(dialog.locator("#signupPhotoPreview img")).toBeVisible();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("button", { name: "Create passkey" }).click();
    await dialog.getByRole("button", { name: "Let's Go!" }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();

    const challenge = requests.find((request) => request.path === "/api/v1/auth/passkey/signup/challenge");
    expect(challenge.body).toEqual({ username: "taylor_j" });
    expect(challenge.authorization).toBeNull();
    const completion = requests.find((request) => request.path === "/api/v1/auth/passkey/signup/complete");
    expect(completion.authorization).toBeNull();
    expect(completion.body.inviteToken).toBe("demo_invite_888");
    expect(await page.evaluate(() => sessionStorage.getItem("valid:invite-token"))).toBeNull();
    expect(completion.body).toMatchObject({
        userId: USER_ID,
        phoneNumber: "4155550123",
        credentialId: "AQIDBA==",
        attestationObject: "Cww=",
        clientDataJSON: "DQ4=",
        profile: {
            first_name: "Taylor",
            last_name: "Jordan",
            username: "taylor_j",
            gender: "non-binary",
            school_id: 77,
            // GradeSelectionView sends the label with its class year, as iOS does.
            grade: `Senior (C/O ${new Date().getFullYear() + (new Date().getMonth() >= 6 ? 1 : 0)})`,
            date_of_birth: `${new Date().getFullYear() - 16}-01-01T00:00:00Z`,
        },
    });
    expect(completion.body.deviceInstallationId.length).toBeGreaterThanOrEqual(8);
    const phoneCheck = requests.find((request) => request.path === "/api/v1/users/phone-check");
    expect(phoneCheck.authorization).toBeNull();
    expect(phoneCheck.body.phone_number).toBe("4155550123");
    expect(phoneCheck.body.device_installation_id).toBe(completion.body.deviceInstallationId);
    // Every request names the device by the SHA-256 of that same id, as iOS does.
    const installationHash = createHash("sha256").update(completion.body.deviceInstallationId).digest("hex");
    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests) expect(request.clientInstance, request.path).toBe(installationHash);
    const nearby = requests.find((request) => request.path === "/api/v1/highschools/nearby?zip_code=90210&limit=50");
    expect(nearby.authorization).toBeNull();
    expect(requests.some((request) => request.path === "/api/v1/highschools/request")).toBe(false);
    const photo = requests.find((request) => request.path.endsWith("/profile-picture"));
    expect(photo.authorization).toBe("Bearer session-token");
    expect(photo.contentType).toMatch(/^multipart\/form-data; boundary=/);
    const verificationRequest = requests.find((request) => request.path === "/api/v1/auth/phone/request/web");
    expect(verificationRequest.body).toEqual({
        phone_number: "4155550123",
        channel: "sms",
        turnstile_token: "verified-browser-token",
    });
    const verificationConfirmation = requests.find((request) => request.path === "/api/v1/auth/phone/confirm");
    // It asks for a phone proof; this server (one from before proofs) gives
    // none, so the completion goes on without one, as before.
    expect(verificationConfirmation.body).toEqual({ phone_number: "4155550123", code: "123456", want_signup_proof: true });
    expect("phoneProof" in completion.body).toBe(false);
});

for (const blocked of [false, true]) test("Android invite handoff at the last passkey step, blocked network " + blocked, async ({ page }) => {
    await installCredentialStub(page, "create");
    await installTurnstileStub(page);
    await page.addInitScript(() => Object.defineProperty(navigator, "userAgent", { value: "Linux; Android 13" }));
    const requests = await interceptProductionAPI(page, { signup: true });
    await page.goto("/app/?signup=1&invite=demo_invite_888");
    const dialog = page.locator("#signupDialog");
    await fillProductionSignup(dialog);
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await page.route("https://six7.lol/.well-known/webauthn", route => route.abort());
    await page.evaluate(blocked => {
        const unavailable = { get: async () => {}, create: async () => { throw new DOMException("Origin blocked", "SecurityError"); } };
        Object.defineProperty(navigator, "credentials", { value: blocked ? unavailable : undefined });
    }, blocked);
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(page.locator("#signupStatus")).toContainText(blocked ? "network is blocking" : "copy the link and paste it in Chrome");
    await expect(page.locator("#signupBrowserHelp")).toBeHidden();
    await expect(page.locator("#signupCopyInvite")).toBeVisible({ visible: !blocked });
    expect(requests.some(r => r.path.endsWith("/auth/passkey/signup/complete"))).toBe(false);
});

test('signup detects Android embedded browsers before requesting SMS', async ({ page }) => {
    await installCredentialStub(page, 'create');
    await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { value: 'Android; wv) Chrome/110 Instagram' }));
    const requests = await interceptProductionAPI(page, { signup: true });
    const dialog = await startProductionSignup(page);
    await dialog.locator('[data-signup-age="16"]').click();
    await dialog.getByRole('button', { name: 'Get Started!' }).click();
    await expect(page.locator('#signupStatus')).toContainText('Open Valid in Chrome');
    await expect(page.locator('#signupBrowserHelp')).toHaveAttribute('href', /intent:.*signup=1/);
    await expect(dialog.getByRole('button', { name: 'Get Started!' })).toBeVisible();
    expect(requests.some(request => /phone\/request|signup\/challenge/.test(request.path))).toBe(false);
});

for (const sessionAvailable of [true, false]) test(`signup connection loss restores session=${sessionAvailable} without duplicate completion`, async ({ page }) => {
    await installCredentialStub(page, 'create');
    await installTurnstileStub(page);
    await interceptProductionAPI(page, { signup: true });
    let completions = 0;
    await page.route(`${API_ORIGIN}/api/v1/auth/passkey/signup/complete`, route => { completions++; return route.abort('failed'); });
    await page.route(`${API_ORIGIN}/api/v1/auth/session`, route => route.fulfill({
        status: completions && sessionAvailable ? 200 : 401,
        headers: { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" },
        json: completions && sessionAvailable ? { user: { id: USER_ID, subscribed_user: false } } : { detail: 'Authentication required' },
    }));
    const dialog = await startProductionSignup(page);
    await fillProductionSignup(dialog);
    await dialog.getByRole('button', { name: 'Continue', exact: true }).click();
    await dialog.getByRole('button', { name: 'Create passkey', exact: true }).click();
    if (sessionAvailable) {
        await dialog.getByRole('button', { name: "Let's Go!" }).click();
        await expect(page.getByRole('button', { name: 'Feed', exact: true })).toBeVisible();
    } else {
        await expect(page.locator('#signupRecoverAccount')).toBeVisible();
        await expect(page.locator('#signupStatus')).toContainText('account may already exist');
        await expect(dialog.getByRole('button', { name: 'Create passkey', exact: true })).toBeDisabled();
        // The recovery tap starts sign-in immediately. Hold the simulated
        // credential picker open instead of accepting a registration as a login.
        await page.evaluate(() => {
            Object.defineProperty(navigator, "credentials", { configurable: true, value: {
                get: () => new Promise((_, reject) => { window.cancelPicker = () => reject(new DOMException("Cancelled", "NotAllowedError")); }),
                create: () => { throw new Error("Unexpected registration"); },
            } });
        });
        await page.locator('#signupRecoverAccount').click();
        await page.waitForFunction(() => Boolean(window.cancelPicker));
        await expect(page.getByRole('dialog', { name: 'Welcome Back' })).toBeVisible();
        await page.evaluate(() => window.cancelPicker());
    }
    expect(completions).toBe(1);
});

const SHARED = "Shared computer: sign me out after 12 hours";
const SHARED_CONFIG = { turnstile_site_key: "public-site-key", web_shared_computer_hours: 12, enable_web_phone_login: true };

/** Up to sign-up's last step, on a computer the server offers the box. */
async function signUpToTheLastStep(page, config = SHARED_CONFIG) {
    await installCredentialStub(page, "create");
    await installTurnstileStub(page);
    const requests = await interceptProductionAPI(page, { signup: true });
    await page.route(`${API_ORIGIN}/api/v1/config`, (route) => route.fulfill({ json: config }));
    const dialog = await startProductionSignup(page);
    await fillProductionSignup(dialog);
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(dialog.getByRole("heading", { name: "Keep your account" })).toBeVisible();
    return { dialog, requests, sent: (path) => requests.filter((request) => request.path === `/api/v1/auth/passkey/signup/${path}`) };
}

test.describe("signing up on a computer", () => {
    test.skip(({ isMobile }) => isMobile, "computers only");

    test("a shared one makes no passkey and says how to come back", async ({ page }) => {
        const { dialog, sent } = await signUpToTheLastStep(page);
        const box = dialog.getByRole("checkbox", { name: SHARED });
        await expect(box).not.toBeChecked();
        await expect(dialog).toContainText("Create a passkey so you can always sign back in");
        await box.check();
        await expect(dialog).toContainText("Next time, sign in with a text code.");
        for (const words of ["Create a passkey", "Your face stays private", "Required to finish setup"]) await expect(dialog.getByText(words)).toBeHidden();
        await box.uncheck();
        await expect(dialog.getByRole("button", { name: "Create passkey", exact: true })).toBeVisible();
        await expect(dialog.getByText("Your face stays private")).toBeVisible();
        await box.check();
        await dialog.getByRole("button", { name: "Create account", exact: true }).click();
        await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();
        await expect(dialog.getByRole("heading", { name: "Your account is secured" })).toBeHidden();
        expect(sent("challenge")).toEqual([]);
        const [{ body }] = sent("complete");
        expect(body).toMatchObject({ shared_computer: true, phoneNumber: "4155550123", profile: { username: "taylor_j" } });
        for (const field of ["userId", "credentialId", "publicKey", "attestationObject", "clientDataJSON"]) expect(body).not.toHaveProperty(field);
        await dialog.getByRole("button", { name: "Let's Go!" }).click();
        await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
        // Nor is one offered afterwards.
        expect(await page.evaluate(() => localStorage.getItem("valid:signed-in-by-phone"))).toBe(USER_ID);
        await page.waitForTimeout(1_200);
        await expect(page.locator("#passkeyEnrollmentDialog")).toBeHidden();
    });

    test("without the tick it is as before", async ({ page }) => {
        const { dialog, sent } = await signUpToTheLastStep(page);
        await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
        await expect(dialog.getByRole("heading", { name: "Your account is secured" })).toBeVisible();
        const [{ body }] = sent("complete");
        expect(body).not.toHaveProperty("shared_computer");
        expect(body.credentialId).toBeTruthy();
    });

    for (const [name, change] of [["other hours", { web_shared_computer_hours: 24 }], ["no text-code sign-in", { enable_web_phone_login: false }]]) {
        test(`no box with ${name}`, async ({ page }) => {
            const { dialog } = await signUpToTheLastStep(page, { ...SHARED_CONFIG, ...change });
            await expect(dialog.getByRole("button", { name: "Create passkey", exact: true })).toBeVisible();
            await expect(dialog.getByRole("checkbox", { name: SHARED })).toHaveCount(0);
        });
    }

    for (const [name, madeAgo] of [["the account was made", 0], ["another account is signed in", 3_600_000], ["nothing was made", null]]) {
        test(`a lost answer when ${name}`, async ({ page }) => {
            const { dialog } = await signUpToTheLastStep(page);
            const bodies = [];
            await page.route(`${API_ORIGIN}/api/v1/auth/passkey/signup/complete`, (route) => {
                bodies.push(route.request().postDataJSON());
                if (bodies.length === 1) return route.abort("failed");
                return route.fulfill({ status: 409, json: { detail: "An account already exists for this phone number. Sign in instead." } });
            });
            await page.route(`${API_ORIGIN}/api/v1/auth/session`, (route) => madeAgo === null || !bodies.length
                ? route.fulfill({ status: 401, headers: { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" }, json: { detail: "Authentication required" } })
                : route.fulfill({ json: { user: { id: USER_ID, subscribed_user: false, created_at: new Date(Date.now() - madeAgo).toISOString() } } }));
            await dialog.getByRole("checkbox", { name: SHARED }).check();
            const create = dialog.getByRole("button", { name: "Create account", exact: true });
            await create.click();
            if (madeAgo === 0) return expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();
            // Nothing about a passkey that was never made; the next tap is safe.
            await expect(page.locator("#signupStatus")).not.toBeEmpty();
            await expect(page.locator("#signupStatus")).not.toContainText("passkey");
            await expect(page.locator("#signupRecoverAccount")).toBeHidden();
            await create.click();
            await expect(page.locator("#signupStatus")).toHaveText("An account already exists for this phone number. Sign in instead.");
            expect(bodies.map((body) => body.shared_computer)).toEqual([true, true]);
        });
    }
});

// Android discards a background tab while the person reads the text (and Back
// leaves the page): the reload comes back to the code step, not the age screen.
test("signup resumes at the code step after a reload", async ({ page }) => {
    await installCredentialStub(page, "create");
    await installTurnstileStub(page);
    const requests = await interceptProductionAPI(page, { signup: true });
    let dialog = await startProductionSignup(page);
    await fillProductionSignupThroughGrade(dialog);
    await dialog.getByLabel("Phone number").fill("4155550123");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.locator("#signupCodeHint")).toHaveText("Sent to (415) 555-0123");

    await page.reload();
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: "Cancel" }).click();
    dialog = page.locator("#signupDialog");
    await expect(dialog.getByLabel("Verification code")).toBeVisible();
    await expect(dialog.locator("#signupCodeHint")).toHaveText("Sent to (415) 555-0123");
    expect(await page.evaluate(() => sessionStorage.getItem("valid:signup-draft:v2"))).not.toContain("123456");
    await dialog.getByLabel("Verification code").fill("123456");
    await dialog.getByRole("button", { name: "Verify Code" }).click();
    await expect(dialog.getByLabel("First name")).toBeVisible();
    await dialog.getByLabel("First name").fill("Taylor");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Last name").fill("Jordan");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Username").fill("taylor_j");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Non-binary" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Let's Go!" })).toBeVisible();

    // One text: the reload did not send another.
    expect(requests.filter((request) => request.path === "/api/v1/auth/phone/request/web")).toHaveLength(1);
    const completion = requests.find((request) => request.path === "/api/v1/auth/passkey/signup/complete");
    expect(completion.body.profile).toMatchObject({ school_id: 77, first_name: "Taylor", username: "taylor_j" });
    expect(completion.body.profile.date_of_birth).toBe(`${new Date().getFullYear() - 16}-01-01T00:00:00Z`);
    expect(await page.evaluate(() => sessionStorage.getItem("valid:signup-draft:v2"))).toBeNull();
});

test("signup whose approval ran out at the passkey step goes back to it with the same passkey", async ({ page }) => {
    await installCredentialStub(page, "create");
    await installTurnstileStub(page);
    // Real Turnstile answers again after reset(); the second text needs a token.
    await page.addInitScript(() => {
        let options = null;
        window.turnstile = {
            render(_selector, given) { options = given; setTimeout(() => options.callback("verified-browser-token"), 0); return "widget-1"; },
            getResponse() { return ""; },
            reset() { if (options) setTimeout(() => options.callback("verified-browser-token"), 0); },
            remove() { options = null; },
        };
    });
    const requests = await interceptProductionAPI(page, { signup: true });
    const completions = [];
    await page.route(`${API_ORIGIN}/api/v1/auth/passkey/signup/complete`, (route) => {
        completions.push(route.request().postDataJSON());
        if (completions.length === 1) return route.fulfill({ status: 400, json: { detail: "Phone verification has expired. Request a new code." } });
        return route.fallback();
    });
    const dialog = await startProductionSignup(page);
    await fillProductionSignup(dialog);
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(page.locator("#signupStatus")).toContainText("Your phone verification expired.");
    await expect(dialog.getByLabel("Phone number")).toBeVisible();

    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Verification code").fill("654321");
    await dialog.getByRole("button", { name: "Verify Code" }).click();
    // Straight back to the passkey: names, username, gender and photo are kept.
    await expect(dialog.getByRole("button", { name: "Create passkey", exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Let's Go!" })).toBeVisible();

    expect(completions).toHaveLength(2);
    expect(completions[1].credentialId).toBe(completions[0].credentialId);
    expect(completions[1].profile).toMatchObject({ first_name: "Taylor", username: "taylor_j" });
    // One passkey prompt: its challenge was asked for once.
    expect(requests.filter((request) => request.path === "/api/v1/auth/passkey/signup/challenge")).toHaveLength(1);
    expect(requests.filter((request) => request.path === "/api/v1/auth/phone/request/web")).toHaveLength(2);
});

const SIGNUP_DRAFT = "valid:signup-draft:v2";
const shownSignupStep = (page) => page.evaluate(() => [...document.querySelectorAll("[data-signup-step]")]
    .find((step) => !step.classList.contains("hidden"))?.dataset.signupStep);

async function reloadSignup(page) {
    await page.reload();
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: "Cancel" }).click();
    return page.locator("#signupDialog");
}

async function signupThroughCode(page) {
    const dialog = await startProductionSignup(page);
    await fillProductionSignupThroughGrade(dialog);
    await dialog.getByLabel("Phone number").fill("4155550123");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.locator("#signupCodeHint")).toHaveText("Sent to (415) 555-0123");
    return dialog;
}

// Real Turnstile answers again after reset(); a second text needs a token.
async function installResettableTurnstile(page) {
    await page.addInitScript(() => {
        let options = null;
        window.turnstile = {
            render(_selector, given) { options = given; setTimeout(() => options.callback("verified-browser-token"), 0); return "widget-1"; },
            getResponse() { return ""; },
            reset() { if (options) setTimeout(() => options.callback("verified-browser-token"), 0); },
            remove() { options = null; },
        };
    });
}

// This device's clock, moved forward by the test (no fake timers).
async function installMovableClock(page) {
    await page.addInitScript(() => {
        const realNow = Date.now.bind(Date);
        window.__clockOffset = 0;
        Date.now = () => realNow() + window.__clockOffset;
    });
}

test("signup resumes at the names step, and at the photo step from the photo or passkey step", async ({ page }) => {
    await installCredentialStub(page, "create");
    await installTurnstileStub(page);
    const requests = await interceptProductionAPI(page, { signup: true });
    let dialog = await signupThroughCode(page);
    await dialog.getByLabel("Verification code").fill("123456");
    await dialog.getByRole("button", { name: "Verify Code" }).click();
    await dialog.getByLabel("First name").fill("Taylor");
    await dialog.getByRole("button", { name: "Continue" }).click();

    dialog = await reloadSignup(page);
    await expect(dialog.getByLabel("Last name")).toBeVisible();
    await expect(dialog.getByLabel("First name")).toHaveValue("Taylor");
    await dialog.getByLabel("Last name").fill("Jordan");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Username").fill("taylor_j");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Non-binary" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel(/Profile photo/).setInputFiles("assets/valid_logo.png");
    await page.locator(".avatar-crop-dialog").getByRole("button", { name: "Use photo" }).click();
    await expect(dialog.locator("#signupPhotoPreview img")).toBeVisible();

    // The photo is never kept: back at the photo step, empty.
    dialog = await reloadSignup(page);
    expect(await shownSignupStep(page)).toBe("10");
    await expect(dialog.locator("#signupPhotoPreview img")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Create passkey", exact: true })).toBeVisible();

    // From the passkey step too, so a picked photo never vanishes unseen.
    dialog = await reloadSignup(page);
    expect(await shownSignupStep(page)).toBe("10");
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Let's Go!" })).toBeVisible();

    expect(requests.filter((request) => request.path === "/api/v1/auth/phone/request/web")).toHaveLength(1);
    const completion = requests.find((request) => request.path === "/api/v1/auth/passkey/signup/complete");
    expect(completion.body.profile).toMatchObject({ first_name: "Taylor", last_name: "Jordan", username: "taylor_j", gender: "non-binary", school_id: 77 });
    expect(await page.evaluate((key) => sessionStorage.getItem(key), SIGNUP_DRAFT)).toBeNull();
});

test("signup comes back at the code step after Back and Forward", async ({ page }) => {
    await installCredentialStub(page, "create");
    await installTurnstileStub(page);
    await interceptProductionAPI(page, { signup: true });
    await page.goto("/");
    await signupThroughCode(page);
    await page.goBack();
    await page.goForward();
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: "Cancel" }).click();
    const dialog = page.locator("#signupDialog");
    await expect(dialog.getByLabel("Verification code")).toBeVisible();
    await expect(dialog.locator("#signupCodeHint")).toHaveText("Sent to (415) 555-0123");
});

test("signup starts over from an old, corrupt, other-version, future-dated or under-13 draft", async ({ page }) => {
    await installCredentialStub(page, "create");
    await installTurnstileStub(page);
    await interceptProductionAPI(page, { signup: true });
    await signupThroughCode(page);
    const saved = JSON.parse(await page.evaluate((key) => sessionStorage.getItem(key), SIGNUP_DRAFT));
    expect(saved).toMatchObject({ step: "code", school: { id: 77, name: "Westview High School" }, verifiedPhone: null });
    expect(Object.keys(saved.school)).toEqual(["id", "name"]);
    expect(saved).not.toHaveProperty("voteCount");
    const variants = {
        old: JSON.stringify({ ...saved, savedAt: Date.now() - 31 * 60 * 1000 }),
        corrupt: "{not json",
        otherVersion: JSON.stringify({ ...saved, version: "web-v1" }),
        future: JSON.stringify({ ...saved, savedAt: Date.now() + 10 * 60 * 1000 }),
        under13: JSON.stringify({ ...saved, fields: { ...saved.fields, signupAge: "12" } }),
        unknownStep: JSON.stringify({ ...saved, step: "college" }),
    };
    // Firefox can restore form controls on reload independently of our draft.
    await page.addInitScript(() => {
        document.addEventListener("DOMContentLoaded", () => {
            document.getElementById("signupPhone").value = "(415) 555-0123";
        }, { once: true });
    });
    for (const [name, value] of Object.entries(variants)) {
        await page.evaluate(([key, draft]) => sessionStorage.setItem(key, draft), [SIGNUP_DRAFT, value]);
        const dialog = await reloadSignup(page);
        expect(await shownSignupStep(page), name).toBe("0");
        await expect(dialog.getByLabel("Phone number")).toHaveValue("");
        expect(await page.evaluate((key) => sessionStorage.getItem(key), SIGNUP_DRAFT), name).toBeNull();
    }
    // Under 13 stays off: the wheel has no "< 13" row.
    await expect(page.locator('#signupDialog [data-signup-age="12"]')).toHaveCount(0);
});

test("signup resumes at the phone step once the number's approval has run out", async ({ page }) => {
    await installCredentialStub(page, "create");
    await installResettableTurnstile(page);
    await installMovableClock(page);
    const requests = await interceptProductionAPI(page, { signup: true });
    let dialog = await signupThroughCode(page);
    await dialog.getByLabel("Verification code").fill("123456");
    await dialog.getByRole("button", { name: "Verify Code" }).click();
    await dialog.getByLabel("First name").fill("Taylor");
    await dialog.getByRole("button", { name: "Continue" }).click();
    // The mocked approval says nothing about its lifetime: 120 s is assumed.
    expect(JSON.parse(await page.evaluate((key) => sessionStorage.getItem(key), SIGNUP_DRAFT)).verifiedPhone).toBe("4155550123");
    await page.evaluate(() => sessionStorage.setItem("valid:test-clock", String(3 * 60 * 1000)));
    await page.addInitScript(() => { window.__clockOffset = Number(sessionStorage.getItem("valid:test-clock") || 0); });

    dialog = await reloadSignup(page);
    await expect(dialog.getByLabel("Phone number")).toBeVisible();
    await expect(page.locator("#signupStatus")).toContainText("Your phone verification expired.");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Verification code").fill("654321");
    await dialog.getByRole("button", { name: "Verify Code" }).click();
    // Back where the person was, the first name kept.
    await expect(dialog.getByLabel("Last name")).toBeVisible();
    await expect(dialog.getByLabel("First name")).toHaveValue("Taylor");
    expect(requests.filter((request) => request.path === "/api/v1/auth/phone/request/web")).toHaveLength(2);
});

// The phone proof ties the number's approval to this browser: kept with the
// sign-up from the code confirm, sent at completion, kept for a reload.
const PHONE_PROOF = "proof_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_xy";

async function finishSignupFromNames(page, dialog) {
    await dialog.getByLabel("Last name").fill("Jordan");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Username").fill("taylor_j");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Non-binary" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Let's Go!" })).toBeVisible();
}

test("signup sends the phone proof from the code confirm at completion", async ({ page }) => {
    await installCredentialStub(page, "create");
    await installTurnstileStub(page);
    const requests = await interceptProductionAPI(page, { signup: true, phoneProof: PHONE_PROOF });
    const dialog = await signupThroughCode(page);
    await dialog.getByLabel("Verification code").fill("123456");
    await dialog.getByRole("button", { name: "Verify Code" }).click();
    await dialog.getByLabel("First name").fill("Taylor");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await finishSignupFromNames(page, dialog);

    const confirm = requests.find((request) => request.path === "/api/v1/auth/phone/confirm");
    expect(confirm.body.want_signup_proof).toBe(true);
    const completion = requests.find((request) => request.path === "/api/v1/auth/passkey/signup/complete");
    expect(completion.body.phoneProof).toBe(PHONE_PROOF);
    expect(completion.body.phoneNumber).toBe("4155550123");
    // Cleared with the draft once the account exists.
    expect(await page.evaluate((key) => sessionStorage.getItem(key), SIGNUP_DRAFT)).toBeNull();
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain(PHONE_PROOF);
});

test("a reload after the code confirm still completes with the same phone proof", async ({ page }) => {
    await installCredentialStub(page, "create");
    await installTurnstileStub(page);
    const requests = await interceptProductionAPI(page, { signup: true, phoneProof: PHONE_PROOF });
    let dialog = await signupThroughCode(page);
    await dialog.getByLabel("Verification code").fill("123456");
    await dialog.getByRole("button", { name: "Verify Code" }).click();
    await dialog.getByLabel("First name").fill("Taylor");
    await dialog.getByRole("button", { name: "Continue" }).click();
    expect(JSON.parse(await page.evaluate((key) => sessionStorage.getItem(key), SIGNUP_DRAFT)).phoneProof).toBe(PHONE_PROOF);

    dialog = await reloadSignup(page);
    await expect(dialog.getByLabel("Last name")).toBeVisible();
    await finishSignupFromNames(page, dialog);

    expect(requests.filter((request) => request.path === "/api/v1/auth/phone/confirm")).toHaveLength(1);
    const completion = requests.find((request) => request.path === "/api/v1/auth/passkey/signup/complete");
    expect(completion.body.phoneProof).toBe(PHONE_PROOF);
    expect(await page.evaluate((key) => sessionStorage.getItem(key), SIGNUP_DRAFT)).toBeNull();
});

test("a draft whose approval ran out keeps no phone proof, and the new code's proof is sent", async ({ page }) => {
    await installCredentialStub(page, "create");
    await installResettableTurnstile(page);
    await installMovableClock(page);
    let confirms = 0;
    const requests = await interceptProductionAPI(page, { signup: true, phoneProof: () => `${PHONE_PROOF}-${++confirms}` });
    let dialog = await signupThroughCode(page);
    await dialog.getByLabel("Verification code").fill("123456");
    await dialog.getByRole("button", { name: "Verify Code" }).click();
    await dialog.getByLabel("First name").fill("Taylor");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await page.evaluate(() => sessionStorage.setItem("valid:test-clock", String(3 * 60 * 1000)));
    await page.addInitScript(() => { window.__clockOffset = Number(sessionStorage.getItem("valid:test-clock") || 0); });

    dialog = await reloadSignup(page);
    await expect(dialog.getByLabel("Phone number")).toBeVisible();
    expect(await page.evaluate((key) => sessionStorage.getItem(key), SIGNUP_DRAFT) || "").not.toContain(PHONE_PROOF);
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Verification code").fill("654321");
    await dialog.getByRole("button", { name: "Verify Code" }).click();
    await expect(dialog.getByLabel("Last name")).toBeVisible();
    await finishSignupFromNames(page, dialog);

    const completion = requests.find((request) => request.path === "/api/v1/auth/passkey/signup/complete");
    expect(completion.body.phoneProof).toBe(`${PHONE_PROOF}-2`);
});

test("after 'phone verification expired' the new code's phone proof replaces the old one", async ({ page }) => {
    await installCredentialStub(page, "create");
    await installResettableTurnstile(page);
    let confirms = 0;
    await interceptProductionAPI(page, { signup: true, phoneProof: () => `${PHONE_PROOF}-${++confirms}` });
    const completions = [];
    await page.route(`${API_ORIGIN}/api/v1/auth/passkey/signup/complete`, (route) => {
        completions.push(route.request().postDataJSON());
        if (completions.length === 1) return route.fulfill({ status: 400, json: { detail: "Phone verification has expired. Request a new code." } });
        return route.fallback();
    });
    const dialog = await startProductionSignup(page);
    await fillProductionSignup(dialog);
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(page.locator("#signupStatus")).toContainText("Your phone verification expired.");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Verification code").fill("654321");
    await dialog.getByRole("button", { name: "Verify Code" }).click();
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Let's Go!" })).toBeVisible();

    expect(completions.map((body) => body.phoneProof)).toEqual([`${PHONE_PROOF}-1`, `${PHONE_PROOF}-2`]);
});

// The server spends the passkey's challenge before it answers about the
// number: only "expired" gives it back, and its limits refuse before spending.
async function signupToFirstCompletion(page, firstAnswer) {
    await installCredentialStub(page, "create");
    await installResettableTurnstile(page);
    const requests = await interceptProductionAPI(page, { signup: true, phoneProof: PHONE_PROOF });
    const completions = [];
    await page.route(`${API_ORIGIN}/api/v1/auth/passkey/signup/complete`, (route) => {
        completions.push(route.request().postDataJSON());
        if (completions.length === 1) return route.fulfill(firstAnswer);
        return route.fallback();
    });
    const dialog = await startProductionSignup(page);
    await fillProductionSignup(dialog);
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    return { dialog, requests, completions };
}

const challengeRequests = (requests) => requests.filter((request) => request.path === "/api/v1/auth/passkey/signup/challenge");

test("after 'not verified' the next tap makes a new passkey (its challenge was spent)", async ({ page }) => {
    const { dialog, requests, completions } = await signupToFirstCompletion(page, { status: 400, json: { detail: "Phone number is not verified." } });
    await expect(dialog.getByLabel("Phone number")).toBeVisible();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Verification code").fill("654321");
    await dialog.getByRole("button", { name: "Verify Code" }).click();
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Let's Go!" })).toBeVisible();
    expect(completions).toHaveLength(2);
    expect(challengeRequests(requests)).toHaveLength(2);
    await expect(page.locator("#signupStatus")).not.toContainText("Passkey setup");
});

test("too many tries keeps the passkey and waits out Retry-After before sending again", async ({ page }) => {
    await installMovableClock(page);
    const { dialog, requests, completions } = await signupToFirstCompletion(page, {
        status: 429, headers: { "Retry-After": "40", "Access-Control-Expose-Headers": "Retry-After" },
        json: { detail: "Too many account attempts. Please try again shortly." },
    });
    await expect(page.locator("#signupStatus")).toHaveText("Too many requests. Try again in 40 seconds.");
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(page.locator("#signupStatus")).toHaveText("Too many requests. Try again in 40 seconds.");
    expect(completions).toHaveLength(1);

    await page.evaluate(() => { window.__clockOffset += 41_000; });
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Let's Go!" })).toBeVisible();
    expect(completions).toHaveLength(2);
    expect(completions[1].credentialId).toBe(completions[0].credentialId);
    expect(completions[1].phoneProof).toBe(PHONE_PROOF);
    expect(challengeRequests(requests)).toHaveLength(1);
});

test("a 503 from the server is a temporary failure, not 'your account may already exist'", async ({ page }) => {
    const { dialog, completions } = await signupToFirstCompletion(page, {
        status: 503, json: { detail: "Account creation is temporarily unavailable. Please try again shortly." },
    });
    await expect(page.locator("#signupStatus")).toHaveText("Valid is having trouble right now. Please try again in a moment.");
    await expect(page.locator("#signupRecoverAccount")).toBeHidden();
    await expect(dialog.getByRole("button", { name: "Create passkey", exact: true })).toBeEnabled();
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Let's Go!" })).toBeVisible();
    expect(completions).toHaveLength(2);
});

test("a second person in the same tab never sees an unfinished sign-up", async ({ page }) => {
    await page.addInitScript(() => {
        class TestPublicKeyCredential {}
        Object.defineProperty(window, "PublicKeyCredential", { value: TestPublicKeyCredential });
        const bytes = (...values) => Uint8Array.from(values).buffer;
        const made = { rawId: bytes(1, 2, 3, 4), response: { attestationObject: bytes(11, 12), clientDataJSON: bytes(13, 14), getPublicKey: () => bytes(15, 16) } };
        const used = { rawId: bytes(1, 2, 3, 4), response: { authenticatorData: bytes(5, 6), signature: bytes(7, 8), clientDataJSON: bytes(9, 10), userHandle: null } };
        Object.defineProperty(Navigator.prototype, "credentials", { configurable: true, get: () => ({ create: async () => made, get: async () => used }) });
    });
    await installTurnstileStub(page);
    const requests = await interceptProductionAPI(page, { signup: true });
    // Person A: number approved, first name typed.
    let dialog = await signupThroughCode(page);
    await dialog.getByLabel("Verification code").fill("123456");
    await dialog.getByRole("button", { name: "Verify Code" }).click();
    await dialog.getByLabel("First name").fill("Taylor");
    await dialog.getByRole("button", { name: "Continue" }).click();
    expect(await page.evaluate((key) => sessionStorage.getItem(key), SIGNUP_DRAFT)).not.toBeNull();

    // Person B signs in in the same tab, then signs out.
    await page.goto("/app/?signin=1&inviteToken=demo_invite_888");
    await expect(page.locator("#signInDialog")).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("valid:invite-token"))).toBe("demo_invite_888");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
    expect(await page.evaluate((key) => sessionStorage.getItem(key), SIGNUP_DRAFT)).toBeNull();
    expect(await page.evaluate(() => sessionStorage.getItem("valid:invite-token"))).toBeNull();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect.poll(() => requests.some((request) => request.path === "/api/v1/auth/logout")).toBe(true);
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: "Cancel" }).click();

    dialog = page.locator("#signupDialog");
    expect(await shownSignupStep(page)).toBe("0");
    await expect(dialog.getByLabel("Phone number")).toHaveValue("");
    await expect(dialog.getByLabel("First name")).toHaveValue("");
    expect(await page.evaluate((key) => sessionStorage.getItem(key), SIGNUP_DRAFT)).toBeNull();
    expect(await page.evaluate(() => sessionStorage.getItem("valid:invite-token"))).toBeNull();
});

async function signupUntilApprovalRunsOut(page, completeAnswers) {
    await installCredentialStub(page, "create");
    await installResettableTurnstile(page);
    const requests = await interceptProductionAPI(page, { signup: true });
    const completions = [];
    await page.route(`${API_ORIGIN}/api/v1/auth/passkey/signup/complete`, (route) => {
        completions.push(route.request().postDataJSON());
        const answer = completeAnswers[completions.length - 1];
        return answer ? route.fulfill({ status: 400, json: { detail: answer } }) : route.fallback();
    });
    const dialog = await startProductionSignup(page);
    await fillProductionSignup(dialog);
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(page.locator("#signupStatus")).toContainText("Your phone verification expired.");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Verification code").fill("654321");
    await dialog.getByRole("button", { name: "Verify Code" }).click();
    await expect(dialog.getByRole("button", { name: "Create passkey", exact: true })).toBeVisible();
    const challenges = () => requests.filter((request) => request.path === "/api/v1/auth/passkey/signup/challenge").length;
    return { dialog, completions, challenges };
}

test("a held passkey older than 3 minutes is not sent again", async ({ page }) => {
    await installMovableClock(page);
    const { dialog, completions, challenges } = await signupUntilApprovalRunsOut(page, ["Phone verification has expired. Request a new code."]);
    await page.evaluate(() => { window.__clockOffset += 4 * 60 * 1000; });
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Let's Go!" })).toBeVisible();
    expect(challenges()).toBe(2);
    expect(completions).toHaveLength(2);
});

test("a held passkey whose challenge ran out waits for a fresh tap", async ({ page }) => {
    const { dialog, completions, challenges } = await signupUntilApprovalRunsOut(page, [
        "Phone verification has expired. Request a new code.",
        "Invalid or expired passkey challenge",
    ]);
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(page.locator("#signupStatus")).toHaveText("Passkey setup was canceled or timed out. Try again when you’re ready.");
    expect(challenges()).toBe(1);
    expect(completions).toHaveLength(2);
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Let's Go!" })).toBeVisible();
    expect(challenges()).toBe(2);
    expect(completions).toHaveLength(3);
});

// Diagnostics leave only from the real origins, so the app is served as validapp.lol.
test.describe("signup security-check reporting", () => {
    test.use({ serviceWorkers: "block" });
    test("a failed security check is reported without the number", async ({ page }) => {
        const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
        const reports = [];
        await installCredentialStub(page, "create");
        await page.addInitScript(() => {
            window.turnstile = { render(_selector, options) { setTimeout(() => options["error-callback"](), 0); return "widget-1"; }, getResponse: () => "", reset() {}, remove() {} };
        });
        await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js?*", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "" }));
        const requests = await interceptProductionAPI(page, { signup: true });
        await page.route("https://validapp.lol/**", async (route) => {
            const url = new URL(route.request().url());
            if (url.pathname === "/api/v1/client-logs") {
                reports.push(route.request().postDataJSON());
                return route.fulfill({ status: 201, json: {} });
            }
            const path = url.pathname.endsWith("/") ? `${url.pathname}index.html` : url.pathname;
            try {
                const body = readFileSync(new URL(`..${path}`, import.meta.url));
                return route.fulfill({ status: 200, contentType: types[path.slice(path.lastIndexOf("."))] || "application/octet-stream", body });
            } catch (_) {
                return route.fulfill({ status: 404, body: "" });
            }
        });
        await page.goto("https://validapp.lol/app/?signin=1");
        await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: "Cancel" }).click();
        const dialog = page.locator("#signupDialog");
        await fillProductionSignupThroughGrade(dialog);
        await dialog.getByLabel("Phone number").fill("4155550123");
        await dialog.getByRole("button", { name: "Continue" }).click();
        await expect(page.locator("#signupStatus")).toHaveText("Security check failed to load. Please try again.");
        await expect.poll(() => reports.filter((report) => report.context?.stage === "turnstile").length).toBe(1);
        const report = reports.find((candidate) => candidate.context?.stage === "turnstile");
        expect(report.context).toMatchObject({ error_code: "turnstile_error", http_status: "0", flow: "authentication" });
        expect(JSON.stringify(reports)).not.toContain("4155550123");
        expect(requests.some((request) => request.path === "/api/v1/auth/phone/request/web")).toBe(false);
    });
});

// Safari shows the passkey sheet only while the tap's user activation lasts:
// the challenge is fetched before the tap, so the tap calls the browser at once.
test("sign-in fetches its passkey challenge before the tap; sign-up only at the tap", async ({ page }) => {
    await installCredentialStub(page, "create");
    await installTurnstileStub(page);
    const requests = await interceptProductionAPI(page, { signup: true });
    const count = (path) => requests.filter((request) => request.path === path).length;
    const dialog = await startProductionSignup(page);
    // The signed-out root and the sign-in sheet share one early sign-in challenge.
    await expect.poll(() => count("/api/v1/auth/passkey/authenticate/challenge")).toBe(1);
    await fillProductionSignup(dialog);
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Create passkey", exact: true })).toBeVisible();
    // The sign-up challenge is the funnel's "Started a passkey": only a tap makes it.
    await page.waitForTimeout(300);
    expect(count("/api/v1/auth/passkey/signup/challenge")).toBe(0);
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Let's Go!" })).toBeVisible();
    expect(count("/api/v1/auth/passkey/signup/challenge")).toBe(1);
    expect(count("/api/v1/auth/passkey/authenticate/challenge")).toBe(1);
});

test("the sign-in tap uses the challenge fetched when the sheet opened", async ({ page }) => {
    await installCredentialStub(page, "get");
    const requests = await interceptProductionAPI(page);
    const count = () => requests.filter((request) => request.path === "/api/v1/auth/passkey/authenticate/challenge").length;
    await page.goto("/app/?signin=1");
    await expect.poll(count).toBe(1);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
    expect(count()).toBe(1);
});

test("signup sends existing phone identities back to sign in", async ({ page }) => {
    await installCredentialStub(page, "get");
    const requests = await interceptProductionAPI(page, { signup: true, phoneExists: true });
    const dialog = await startProductionSignup(page);
    await fillProductionSignupThroughGrade(dialog);
    await dialog.getByLabel("Phone number").fill("4155550123");
    await dialog.getByRole("button", { name: "Continue" }).click();

    // LoginView opens over the flow (OnboardingFlowView keeps sign-up beneath).
    await expect(page.getByRole("dialog", { name: "Welcome Back" })).toBeVisible();
    await expect(page.locator("#authStatus")).toHaveText(
        "An account already exists for this phone number. Please log in.",
    );
    await expect(page.getByRole("button", { name: /^sign in$/i })).toBeFocused();
    expect(requests.some((request) => request.path === "/api/v1/auth/passkey/signup/challenge")).toBe(false);
});

test("real adapter submits a Play vote and multipart school question", async ({ page }) => {
    await installCredentialStub(page, "get");
    const requests = await interceptProductionAPI(page);

    await page.goto("/app/?signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(page.getByText("Who gives the best advice?")).toBeVisible();
    await page.locator("[data-choice]").first().click();
    await expect(page.getByRole("heading", { name: "Congrats", exact: true })).toBeVisible();
    const vote = requests.find((request) => request.path.endsWith("/question-answers"));
    expect(vote.authorization).toBe("Bearer session-token");
    expect(vote.body).toMatchObject({
        question_id: 201,
        is_nomination: false,
    });
    expect(vote.body.selected_contact_user_id || vote.body.selected_contact_phone).toBeTruthy();
    expect(vote.body.presented_options).toHaveLength(4);
    // The roster (contacts + classmates) is counted before questions start the play lock.
    const order = (fragment) => requests.findIndex((request) => request.path.includes(fragment));
    expect(order("/questions/unanswered")).toBeGreaterThan(order("/contacts?limit=250&offset=0"));
    expect(order("/questions/unanswered")).toBeGreaterThan(order("/classmates?limit=500"));

    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Classmates", exact: true }).click();
    const directory = page.getByRole("dialog", { name: "Classmates", exact: true });
    await directory.getByRole("button", { name: /Maya Chen/ }).click();
    const classmateProfile = page.getByRole("dialog", { name: "Profile", exact: true });
    await expect(classmateProfile.getByRole("heading", { name: "Maya Chen" })).toBeVisible();
    await expect.poll(() => requests.some((request) => request.path.endsWith("21111111-1111-1111-1111-111111111111/profile"))).toBe(true);
    await classmateProfile.getByRole("button", { name: "Back to classmates" }).click();
    await directory.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: /Submit a school question/i }).click();
    const dialog = page.getByRole("dialog", { name: "School Questions" });
    await dialog.getByLabel("What should your school vote on?").fill("Who makes everyone feel included?");
    await attachAndCropQuestionArtwork(page, dialog);
    await dialog.getByText("I have permission", { exact: true }).click();
    await expect(page.locator("#questionPermission")).toBeChecked();
    await dialog.getByRole("button", { name: "Submit for review" }).click();
    const confirmation = page.getByRole("dialog").filter({ hasText: "Submit this poll?" });
    await expect(confirmation.getByText("200 aura", { exact: true })).toBeVisible();
    await confirmation.getByRole("button", { name: "Spend 200 aura" }).click();
    await expect.poll(() => requests.some((request) => request.path.endsWith("/question-submissions"))).toBe(true);
    await expect(dialog).toBeHidden();
    await expect(page.locator("#toast")).toContainText("Question sent for review");

    const submission = requests.find((request) => request.path.endsWith("/question-submissions"));
    expect(submission.authorization).toBe("Bearer session-token");
    expect(submission.contentType).toMatch(/^multipart\/form-data; boundary=/);
    expect(String(submission.body)).toContain("Who makes everyone feel included?");
    expect(String(submission.body)).toContain("idempotency_key");
    expect(String(submission.body)).toContain("valid_logo-square.jpg");
});

test("question approval deep link opens the exact submission history and deactivates through the released contract", async ({ page }) => {
    await installCredentialStub(page, "get");
    const requests = await interceptProductionAPI(page, { feedLocked: true });

    await page.goto("/app/?signin=1&notification=question_submission&submission_id=61111111-1111-1111-1111-111111111111");
    await page.getByRole("button", { name: /^sign in$/i }).click();

    const dialog = page.getByRole("dialog", { name: "School Questions" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("tab", { name: "My Questions" })).toHaveAttribute("aria-selected", "true");
    const card = dialog.locator('[data-question-submission="61111111-1111-1111-1111-111111111111"]');
    await expect(card).toBeFocused();
    await expect(card).toContainText("Published");
    await expect(card).toContainText("8 votes");
    await expect(card).toContainText("Maya Chen");
    await expect(page).not.toHaveURL(/notification=|submission_id=/);

    await card.getByRole("button", { name: "Deactivate question" }).click();
    const confirmation = page.getByRole("dialog", { name: "Deactivate question?" });
    await expect(confirmation).toContainText("Existing polls, votes, and results will stay.");
    await confirmation.getByRole("button", { name: "Deactivate question" }).click();
    await expect(confirmation).toBeHidden();
    await expect(card).toContainText("Deactivated");
    await expect(card).toContainText("Existing votes and results are kept.");

    const pending = dialog.locator('[data-question-submission="62222222-2222-2222-2222-222222222222"]');
    await pending.getByRole("button", { name: "Delete submission" }).click();
    const deleteConfirmation = page.getByRole("dialog", { name: "Delete submission?" });
    await expect(deleteConfirmation).toContainText("refunds the aura you spent");
    await deleteConfirmation.getByRole("button", { name: "Delete submission" }).click();
    await expect(deleteConfirmation).toBeHidden();
    await expect(pending).toHaveCount(0);
    await expect(dialog.locator("#questionHistoryStatus")).toContainText("200 aura refunded");

    expect(requests.some((request) => request.method === "GET" && request.path.endsWith("/question-submissions?limit=100"))).toBe(true);
    expect(requests.some((request) => request.method === "DELETE" && request.path.endsWith("/question-submissions/61111111-1111-1111-1111-111111111111"))).toBe(true);
    expect(requests.some((request) => request.method === "DELETE" && request.path.endsWith("/question-submissions/62222222-2222-2222-2222-222222222222"))).toBe(true);
});

test("streak-warning deep link opens Play and records the authoritative receipt", async ({ page }) => {
    await installCredentialStub(page, "get");
    const requests = await interceptProductionAPI(page, { feedLocked: true });

    await page.goto("/app/?signin=1&tab=play&notification=streak_warning&streak_warning_id=71111111-1111-1111-1111-111111111111");
    await page.getByRole("button", { name: /^sign in$/i }).click();

    await expect(page.getByRole("button", { name: "Play", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("#playPanel")).toBeVisible();
    await expect.poll(() => requests.filter((request) => request.path === "/api/v1/notification-preferences/streak-warning-open").length).toBe(1);
    const receipt = requests.find((request) => request.path === "/api/v1/notification-preferences/streak-warning-open");
    expect(receipt).toMatchObject({
        method: "POST",
        body: { streak_warning_id: "71111111-1111-1111-1111-111111111111" },
        authorization: "Bearer session-token",
    });
    await expect(page).not.toHaveURL(/notification=|streak_warning_id=/);
    await expect(page).toHaveURL(/tab=play/);
});

test("feedback-response deep link opens the exact bounded history card", async ({ page }) => {
    await installCredentialStub(page, "get");
    const requests = await interceptProductionAPI(page, { feedLocked: true });

    await page.goto("/app/?signin=1&tab=profile&notification=feedback_response&feedback_id=71111111-1111-1111-1111-111111111111");
    await page.getByRole("button", { name: /^sign in$/i }).click();

    await expect(page.getByRole("button", { name: "Profile", exact: true })).toHaveAttribute("aria-current", "page");
    const dialog = page.getByRole("dialog", { name: "Feedback" });
    await expect(dialog).toBeVisible();
    const card = dialog.locator('[data-feedback-history="71111111-1111-1111-1111-111111111111"]');
    await expect(card).toBeFocused();
    await expect(card).toContainText("Make the active tab easier to spot.");
    await expect(card).toContainText("Thanks — we improved the active navigation state.");
    expect(requests.filter((request) => request.method === "GET" && request.path === "/api/v1/feedback?feedback_id=71111111-1111-1111-1111-111111111111")).toHaveLength(1);
    await expect(page).not.toHaveURL(/notification=|feedback_id=/);
    await expect(page).toHaveURL(/tab=profile/);
});

test("feedback history keeps response DOM growth bounded", async ({ page }) => {
    await installCredentialStub(page, "get");
    await interceptProductionAPI(page);
    await page.route(`${API_ORIGIN}/api/v1/feedback`, async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        const feedback = Array.from({ length: 25 }, (_, index) => ({
            id: `feedback-${index}`,
            user_id: USER_ID,
            feedback_text: `Feedback ${index}`,
            created_at: new Date(Date.UTC(2026, 8, 5 - index)).toISOString(),
            notice_type: "feedback_response",
            report_subject_type: null,
            responses: Array.from({ length: 8 }, (_unused, responseIndex) => ({
                id: `response-${index}-${responseIndex}`,
                feedback_id: `feedback-${index}`,
                response_text: `Response ${responseIndex}`,
                created_at: new Date(Date.UTC(2026, 8, 5 - index, responseIndex)).toISOString(),
            })),
        }));
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ feedback }) });
    });

    await page.goto("/app/?signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Leave feedback" }).click();

    const dialog = page.getByRole("dialog", { name: "Feedback" });
    await expect(dialog.locator(".feedback-history-card")).toHaveCount(20);
    await expect(dialog.locator(".feedback-team-response")).toHaveCount(100);
});

test("real adapter renders a classmate Ask Me link from the production response", async ({ page }) => {
    await installCredentialStub(page, "get");
    const requests = await interceptProductionAPI(page);

    await page.goto("/app/?signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Classmates", exact: true }).click();
    const directory = page.getByRole("dialog", { name: "Classmates", exact: true });
    await expect(directory.locator(".classmate-picker-copy strong")).toHaveText([
        "Maya Chen",
        "Noah Williams",
        "Ava Patel",
        "Eli Brooks",
    ]);
    const maya = directory.getByRole("button", { name: /Maya Chen/ });
    await expect(maya.locator("img")).toHaveAttribute("src", "https://cdn.example/maya.jpg");
    await expect.poll(() => maya.locator("img").evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
    await maya.click();
    const classmateProfile = page.getByRole("dialog", { name: "Profile", exact: true });
    await expect(classmateProfile.getByRole("link", { name: "Ask anonymously", exact: true })).toHaveAttribute("href", "../a/maya-contract");
    expect(requests.some((request) => request.path.endsWith("21111111-1111-1111-1111-111111111111/ask-target"))).toBe(true);
});

test("classmate directory mirrors the iOS contact, photo, and weekly-vote order", async ({ page }) => {
    await installCredentialStub(page, "get");
    await page.addInitScript(({ key, contactUserId }) => {
        localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data: [contactUserId] }));
    }, {
        key: `valid:pwa:v1:${USER_ID}:contact-classmates`,
        contactUserId: "31111111-1111-1111-1111-111111111111",
    });
    await interceptProductionAPI(page);

    await page.goto("/app/?signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Classmates", exact: true }).click();

    await expect(page.getByRole("dialog", { name: "Classmates", exact: true })
        .locator(".classmate-picker-copy strong"))
        .toHaveText(["Noah Williams", "Maya Chen", "Ava Patel", "Eli Brooks"]);
});

test("real adapter accepts the deployed wrapped classmate Ask Me response", async ({ page }) => {
    await installCredentialStub(page, "get");
    await interceptProductionAPI(page, { wrappedAskTarget: true });

    await page.goto("/app/?signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Classmates", exact: true }).click();
    const directory = page.getByRole("dialog", { name: "Classmates", exact: true });
    await directory.getByRole("button", { name: /Maya Chen/ }).click();

    await expect(page.getByRole("dialog", { name: "Profile", exact: true })
        .getByRole("link", { name: "Ask anonymously", exact: true }))
        .toHaveAttribute("href", "../a/maya-contract");
});

test("Request a TBH uses full classmate rows with profile pictures", async ({ page }) => {
    await installCredentialStub(page, "get");
    await interceptProductionAPI(page);

    await page.goto("/app/?signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: /Request a TBH for/ }).click();

    const dialog = page.getByRole("dialog", { name: "Request a TBH" });
    const maya = dialog.getByRole("button", { name: "Maya Chen, Senior" });
    await expect(maya).toBeVisible();
    await expect(maya.locator("img")).toHaveAttribute("src", "https://cdn.example/maya.jpg");
    await expect.poll(() => maya.locator("img").evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
    await expect(maya.getByText("Senior", { exact: true })).toBeVisible();
});

test("real adapter gives rate-limited users an actionable wait time", async ({ page }) => {
    await installCredentialStub(page, "get");
    await useProductionApiOrigin(page);
    await page.route(`${API_ORIGIN}/api/v1/auth/session`, (route) => route.fulfill({
        status: 401,
        headers: { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" },
        contentType: "application/json",
        body: JSON.stringify({ detail: "Authentication required" }),
    }));
    await page.route(`${API_ORIGIN}/api/v1/auth/passkey/authenticate/challenge`, (route) => route.fulfill({
        status: 429,
        contentType: "application/json",
        headers: {
            "Retry-After": "42",
            "Access-Control-Expose-Headers": "Retry-After",
        },
        body: JSON.stringify({ detail: "Too many requests. Please try again shortly." }),
    }));

    await page.goto("/app/?signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();

    await expect(page.locator("#authStatus")).toHaveText("Too many requests. Try again in 42 seconds.");
});

test("question submission refuses an aura overdraft before calling the API", async ({ page }) => {
    await installCredentialStub(page, "get");
    const requests = await interceptProductionAPI(page, { profileAura: 50 });
    await page.goto("/app/?signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    const submit = page.getByRole("button", { name: /Submit a school question/i });
    await expect(submit).toBeDisabled();
    await expect(submit).toHaveAccessibleName("Submit a school question for 200 aura. Need 150 more aura");
    expect(requests.filter((request) => request.path.endsWith("/question-submissions"))).toHaveLength(0);
});

test("ambiguous question retries reuse one idempotency key and never double-charge", async ({ page }) => {
    await installCredentialStub(page, "get");
    const requests = await interceptProductionAPI(page, { questionFailureCount: 1 });
    await page.goto("/app/?signin=1");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: /Submit a school question/i }).click();
    const dialog = page.getByRole("dialog", { name: "School Questions" });
    await dialog.getByLabel("What should your school vote on?").fill("Who always makes people feel included?");
    await attachAndCropQuestionArtwork(page, dialog);
    await dialog.getByText("I have permission", { exact: true }).click();
    await expect(page.locator("#questionPermission")).toBeChecked();
    await dialog.getByRole("button", { name: "Submit for review" }).click();
    await page.getByRole("dialog").filter({ hasText: "Submit this poll?" })
        .getByRole("button", { name: "Spend 200 aura" }).click();
    await expect(dialog.locator("#questionStatus")).toContainText("couldn't confirm the result");
    await dialog.getByRole("button", { name: "Check submission" }).click();
    await expect(page.locator("#toast")).toContainText("Already submitted");

    const submissions = requests.filter((request) => request.path.endsWith("/question-submissions"));
    expect(submissions).toHaveLength(2);
    const key = (body) => String(body).match(/name="idempotency_key"\r\n\r\n([^\r\n]+)/)?.[1];
    expect(key(submissions[0].body)).toBeTruthy();
    expect(key(submissions[1].body)).toBe(key(submissions[0].body));
});

test('expired verification returns to phone step without losing profile or resending automatically', async ({ page }) => {
    await installCredentialStub(page, 'create');
    await installTurnstileStub(page);
    const requests = await interceptProductionAPI(page, { signup: true });
    let completions = 0;
    await page.route(`${API_ORIGIN}/api/v1/auth/passkey/signup/complete`, route => {
        completions++; return route.fulfill({status:400,json:{detail:'Phone verification has expired. Request a new code.'}});
    });
    const dialog = await startProductionSignup(page);
    await fillProductionSignup(dialog);
    const sendsBefore = requests.filter(r => r.path === '/api/v1/auth/phone/request/web').length;
    await dialog.getByRole('button', {name:'Continue',exact:true}).click();
    await dialog.getByRole('button', {name:'Create passkey',exact:true}).click();
    await expect(dialog.getByLabel('Phone number')).toBeVisible();
    await expect(page.locator('#signupStatus')).toContainText('verification expired');
    await expect(dialog.locator('#signupFirstName')).toHaveValue('Taylor');
    await expect(dialog.locator('#signupPhone')).toHaveValue('(415) 555-0123');
    expect(completions).toBe(1);
    expect(requests.filter(r => r.path === '/api/v1/auth/phone/request/web').length).toBe(sendsBefore);
});

// The one-time Ask Me prompt (app/asks/prompt.js) reads the sign-up time from
// api.user: a session restored from the cookie carries only { id }, and the
// launch's GET /users/{id} (UserResponse.created_at) supplies it.
test("a session restored from the cookie carries the sign-up time, so the Ask Me prompt comes due", async ({ page }) => {
    await interceptProductionAPI(page);
    const signedUp = new Date(Date.now() - 2 * 86_400_000).toISOString();
    await page.route(`${API_ORIGIN}/api/v1/auth/session`, (route) => route.fulfill({
        status: 200, contentType: "application/json",
        body: JSON.stringify({ access_token: "session-token", user: { id: USER_ID, subscribed_user: false } }),
    }));
    await page.route(`${API_ORIGIN}/api/v1/users/${USER_ID}`, (route) => route.fulfill({
        status: 200, contentType: "application/json",
        body: JSON.stringify({ id: USER_ID, subscribed_user: false, created_at: signedUp }),
    }));
    await page.goto("/app/");
    await expect(page.locator("#feedPanel")).toBeVisible();
    await expect(page.getByRole("dialog", { name: "What would people ask you?" })).toBeVisible({ timeout: 10_000 });
});

test("a reload between creating the account and Let's Go resumes on Play once", async ({ page }) => {
    await installCredentialStub(page, "create");
    await installTurnstileStub(page);
    const requests = await interceptProductionAPI(page, { signup: true });
    const dialog = await startProductionSignup(page);
    await fillProductionSignup(dialog);
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await dialog.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Let's Go!" })).toBeVisible();
    await page.route(`${API_ORIGIN}/api/v1/auth/session`, route => route.fulfill({ json: { user: { id: USER_ID } } }));
    await page.reload();
    await expect(page.getByRole("button", { name: "Play", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("#playCard [data-choice]")).toHaveCount(4);
    await expect(page.locator("#friendsClassmatesDialog")).toBeHidden();
    expect(requests.filter(r => r.path.endsWith("/auth/passkey/signup/complete"))).toHaveLength(1);
    await page.goto("/app/");
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toHaveAttribute("aria-current", "page");
});
