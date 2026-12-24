import { expect, test } from "@playwright/test";
import { modulePath } from "./fixtures/app-modules.js";
import { syntheticCamera } from "./fixtures/synthetic-camera.js";

// The bot check before a parent's code is texted (six7 parent_code_guard.py):
// the web's sign-up check, on each of the three screens that ask for a code.
// A single-use token goes with every request; a check that can't finish, or a
// server without a site key, sends none and the request still goes.

const ME = "3f2b6c1e-8d4a-4b7e-9c2f-1a2b3c4d5e6f";

/** `mode`: "ok" gives tokens in turn; "fail" reports a failed check. */
async function turnstile(page, mode = "ok") {
    await page.addInitScript((how) => {
        const log = window.checks = { rendered: [], removed: 0, count: 0 };
        window.turnstile = {
            render(slot, options) {
                const element = typeof slot === "string" ? document.querySelector(slot) : slot;
                log.rendered.push({ action: options.action, visible: Boolean(element?.isConnected && element.closest("dialog[open]")) });
                setTimeout(() => (how === "ok" ? options.callback(`token-${log.count += 1}`) : options["error-callback"]()), 0);
                return `widget-${log.rendered.length}`;
            },
            getResponse: () => "", reset() {}, remove() { log.removed += 1; },
        };
    }, mode);
}

async function server(page, { signedIn = false, siteKey = "test-site-key" } = {}) {
    const sent = [];
    await page.route("**/api/v1/**", (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname.replace(/^\/api\/v1/, "");
        const json = (body, status = 200, headers = {}) => route.fulfill({ status, headers, json: body });
        const session = { attempts_remaining: 4, resend_available_at: new Date(Date.now() - 1000).toISOString() };
        if (path === "/parent-access/request" || path === "/parent-links/phone/request") {
            sent.push(JSON.parse(request.postData()));
            return json(session);
        }
        if (path === "/auth/session") return signedIn ? json({ user: { id: ME } }) : json({ detail: "Authentication required" }, 401, { "WWW-Authenticate": "Bearer" });
        if (path === "/config") return json({ turnstile_site_key: siteKey });
        if (path === "/parent-approvals/policy") return json({ enabled: true });
        if (path === "/parent-approvals/my-status") return json({ status: "none", required: false, can_link: true });
        if (path === `/users/${ME}`) return json({ id: ME, first_name: "Fixture" });
        if (path === `/users/${ME}/profile`) return json({ user_id: ME, first_name: "Fixture", last_name: "One", username: "fixture_one", aura_points: 10 });
        if (path === `/users/${ME}/classmates/status`) return json({ is_unlocked: true, lock_reasons: [], votes_cast: 0, required_votes: 0 });
        if (path === `/users/${ME}/feed`) return json([]);
        return json({ detail: "not mocked" }, 404);
    });
    return sent;
}

async function parentSignIn(page) {
    await page.goto("/app/?signin=1&parents=1");
    await page.getByRole("button", { name: "Sign in as a parent" }).click();
    const dialog = page.locator("#parentSignInDialog");
    await dialog.getByLabel("Phone number").fill("4155550142");
    await dialog.getByRole("button", { name: "Send Code" }).click();
    await expect(dialog.getByLabel("Verification code")).toBeVisible();
    return dialog;
}

test("a parent signing in: each code request, and each resend, carries its own token", async ({ page }) => {
    await turnstile(page);
    const sent = await server(page);
    const dialog = await parentSignIn(page);
    expect(sent).toEqual([{ phone_number: "4155550142", turnstile_token: "token-1" }]);
    await dialog.getByRole("button", { name: /^Resend/ }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1].turnstile_token).toBe("token-2");
    const checks = await page.evaluate(() => window.checks);
    // The sign-up check's action, drawn where the parent can answer it, and taken away after.
    expect(checks.rendered).toEqual([{ action: "phone_otp_request", visible: true }, { action: "phone_otp_request", visible: true }]);
    expect(checks.removed).toBe(2);
});

test("a check that can't finish, or a server with no site key, still asks for the code, without a token", async ({ page, context }) => {
    await turnstile(page, "fail");
    const sent = await server(page);
    await parentSignIn(page);
    expect(sent).toEqual([{ phone_number: "4155550142" }]);

    const other = await context.newPage();
    await turnstile(other);
    const quiet = await server(other, { siteKey: "" });
    await parentSignIn(other);
    expect(quiet).toEqual([{ phone_number: "4155550142" }]);
    expect((await other.evaluate(() => window.checks)).rendered).toEqual([]);
});

test("a teen linking a parent sends the token with the number", async ({ page }) => {
    await turnstile(page);
    const sent = await server(page, { signedIn: true });
    await page.goto("/app/?tab=profile");
    await page.locator("#privacyButton").evaluate((button) => button.click());
    await page.locator("dialog.privacy-screen:not(.parents-access)").getByRole("button", { name: /^Parent access/ }).click();
    const flow = page.getByRole("dialog", { name: "Link a parent" });
    await flow.getByRole("button", { name: "Continue" }).click();
    await flow.getByLabel("Phone number").fill("4155550182");
    await flow.getByRole("button", { name: "Send code" }).click();
    await expect(flow.getByLabel("Verification code")).toBeVisible();
    expect(sent).toEqual([{ phone_number: "4155550182", turnstile_token: "token-1" }]);
    expect((await page.evaluate(() => window.checks)).rendered).toEqual([{ action: "phone_otp_request", visible: true }]);
});

// Off in production (app.js UNDER_13_WEB_SIGNUP), so the screens are mounted on their own.
test("under-13 sign-up: the request, the photo and each code carry their own token; leaving during the check sends nothing", async ({ page }) => {
    await syntheticCamera(page);
    await page.goto("/app/?demo=1&signup=1&recap=off&u13Photo=parentcode");
    await expect(page.locator("#signupDialog").getByRole("button", { name: "Get Started!" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.evaluate(async ([path, demoPath]) => {
        const [{ createParentApproval }, { createDemo }] = await Promise.all([import(path), import(demoPath)]);
        const demo = createDemo();
        window.sent = [];
        const api = { request: (route, options = {}) => {
            const check = options.headers?.["X-Turnstile-Token"] || (typeof options.body === "string" && JSON.parse(options.body).turnstile_token);
            if (/(photo|\/request)$/.test(route)) window.sent.push([route, check]);
            return demo.request(route, options);
        } };
        let checks = 0;
        window.approval = createParentApproval({ getAPI: () => api, demoMode: false, getInstallId: () => "test-install-id",
            checkNumber: async () => ({ vote_count: 0 }), onHasAccount() {}, onApproved() {}, onViewDone() {}, onBackToAge() {},
            botCheck: (slot) => new Promise((resolve) => {
                window.checkSlot = Boolean(slot?.isConnected);
                const answer = () => resolve(`token-${checks += 1}`);
                if (window.holdChecks) window.finishCheck = answer; else answer();
            }) });
        await window.approval.open();
    }, [modulePath("signup/parent-approval/index.js"), modulePath("signup/parent-approval/demo.js")]);
    const flow = page.locator("#parentApprovalDialog");
    const photo = async () => {
        await flow.getByRole("button", { name: "Take photo" }).last().click();
        await expect(flow.locator('[data-pa-action="shutter"]')).toBeEnabled();
        await flow.locator('[data-pa-action="shutter"]').click();
        await flow.getByRole("button", { name: "Use this photo" }).click();
    };
    await flow.getByRole("button", { name: "My parent is here" }).click();
    await flow.getByLabel("I'm their parent or guardian, and I agree.").check();
    await flow.getByRole("button", { name: "Agree & continue" }).click();
    await photo();
    await flow.getByLabel("Phone number").fill("4155550199");
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await flow.getByLabel("Verification code").fill("123456");
    await flow.getByRole("button", { name: "Confirm", exact: true }).click();
    await photo();
    await flow.getByRole("button", { name: "I’m the kid, let’s go" }).click();
    expect(await page.evaluate(() => window.checkSlot)).toBe(true);

    // Left while the check was still running: no code is texted.
    await page.evaluate(() => { window.holdChecks = true; });
    await flow.getByLabel("Phone number").fill("4155550123");
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await expect.poll(() => page.evaluate(() => typeof window.finishCheck)).toBe("function");
    await flow.getByRole("button", { name: "Back" }).click();
    await page.evaluate(() => { window.finishCheck(); window.holdChecks = false; });
    await page.waitForTimeout(400);
    const before = [["/parent-approvals/request", "token-1"], ["/parent-approvals/photo", "token-2"], ["/parent-approvals/phone/request", "token-3"], ["/parent-approvals/photo", "token-4"]];
    expect(await page.evaluate(() => window.sent)).toEqual(before);

    await flow.getByRole("button", { name: "I’m the kid, let’s go" }).click();
    await flow.getByLabel("Phone number").fill("4155550123");
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await expect(flow.getByRole("heading", { name: "Enter the code we sent you" })).toBeVisible();
    expect(await page.evaluate(() => window.sent)).toEqual([...before, ["/parent-approvals/child-phone/request", "token-6"]]);
});
