import { expect, test } from "@playwright/test";


test.use({ serviceWorkers: "block" });


test("web SMS requests use the Turnstile-only backend contract", async ({ page }) => {
    let requestBody = null;
    await page.route("**/api/v1/auth/phone/request/web", async (route) => {
        requestBody = route.request().postDataJSON();
        await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
                phone_number: "4155550123",
                channel: "sms",
                status: "pending",
                attempt_count: 1,
                check_count: 0,
                last_sent_at: new Date().toISOString(),
            }),
        });
    });
    await page.goto("/app/?demo=1&signin=1");

    await page.evaluate(async () => {
        const { ValidAPI } = await import("/app/api.js");
        const api = new ValidAPI();
        await api.requestPhoneVerification("4155550123", "single-use-turnstile-token");
    });

    expect(requestBody).toEqual({
        phone_number: "4155550123",
        channel: "sms",
        turnstile_token: "single-use-turnstile-token",
    });
});


test("production CSP permits only Cloudflare's Turnstile script and frame host", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1");

    const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
    const directives = policy.split(";").map(value => value.trim().split(/\s+/));
    const sources = name => directives.find(([key]) => key === name)?.slice(1).sort();
    const challenge = ["'self'", "https://challenges.cloudflare.com"];
    expect(sources("script-src")).toEqual(challenge);
    expect(sources("frame-src")).toEqual(challenge);
    expect(sources("connect-src")).toEqual([
        "'self'", 'https://stories.validappcdn.com', 'https://9472d27fa2e1a3762bd91728bb7d9437.r2.cloudflarestorage.com',
        'https://api.six7.lol', 'https://api.validappcdn.com', 'https://validappcdn.com', 'https://six7.lol', 'wss://live.validappcdn.com', 'wss://livekit.six7.lol',
        'wss://livekit-staging-150-136-43-223.sslip.io', 'wss://livekit-prod-150-136-43-223.sslip.io',
    ].sort());
});


test("signup exchanges a browser challenge token before sending SMS", async ({ page }) => {
    let otpRequest = null;
    let hintWhileSending = null;
    await page.addInitScript(() => {
        // This tests the SMS step in a passkey-capable browser, not credential
        // creation. Linux WebKit does not provide WebAuthn, so model the required
        // capability explicitly without weakening the application's guard.
        Object.defineProperty(window, "PublicKeyCredential", { configurable: true, value: class {} });
        Object.defineProperty(navigator, "credentials", { configurable: true, value: {
            create: async () => { throw new Error("The SMS test must not create a credential"); },
            get: async () => { throw new Error("The SMS test must not request a credential"); },
        } });
        window.turnstile = {
            render(selector, options) {
                setTimeout(() => options.callback("verified-browser-token"), 0);
                return "widget-1";
            },
            getResponse() {
                return "";
            },
            reset() {},
            remove() {},
        };
    });
    await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js?*", (route) => (
        route.fulfill({ status: 200, contentType: "application/javascript", body: "" })
    ));
    await page.route("**/api/v1/**", async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith("/auth/session")) {
            return route.fulfill({ status: 401, headers: { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" }, contentType: "application/json", body: '{"detail":"Authentication required"}' });
        }
        if (url.pathname.endsWith("/config")) {
            return route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({ turnstile_site_key: "public-site-key" }),
            });
        }
        if (url.pathname.endsWith("/highschools/77/kind")) {
            return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ school_id: 77, is_college: false }) });
        }
        if (url.pathname.endsWith("/highschools/nearby")) {
            return route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({
                    schools: [{
                        id: 77,
                        name: "Westview High School",
                        city: "San Diego",
                        state: "CA",
                        min_grade: 9,
                        max_grade: 12,
                    }],
                }),
            });
        }
        if (url.pathname.endsWith("/users/phone-check")) {
            return route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({ exists: false }),
            });
        }
        if (url.pathname.endsWith("/auth/phone/request/web")) {
            otpRequest = route.request().postDataJSON();
            // Nothing claims the text was sent before this request answers.
            hintWhileSending = await page.locator("#signupCodeHint").textContent();
            return route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({
                    phone_number: "4155550123",
                    channel: "sms",
                    status: "pending",
                    attempt_count: 1,
                    check_count: 0,
                    last_sent_at: new Date().toISOString(),
                    can_resend: false,
                }),
            });
        }
        return route.fulfill({ status: 404, contentType: "application/json", body: '{"detail":"not mocked"}' });
    });

    await page.goto("/app/?signin=1");
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: "Cancel" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator('[data-signup-age="16"]').click();
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    // No contact picker in this browser: the friends card offers an invite, then Continue.
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("ZIP code").fill("90210");
    await dialog.getByRole("option", { name: /Westview High School/ }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: /Senior/ }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Phone number").fill("4155550123");
    await dialog.getByRole("button", { name: "Continue" }).click();

    await expect(dialog.locator("#signupCodeHint")).toHaveText("Sent to (415) 555-0123");
    expect(otpRequest.turnstile_token).toBe("verified-browser-token");
    expect(hintWhileSending).toBe("Sending…");
});


const TURNSTILE_SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?*";

test("a signed-in start never requests the Turnstile script", async ({ page }) => {
    const turnstileRequests = [];
    await page.route(TURNSTILE_SCRIPT, (route) => {
        turnstileRequests.push(route.request().url());
        return route.fulfill({ status: 200, contentType: "application/javascript", body: "" });
    });
    await page.route("**/api/v1/**", (route) => {
        if (new URL(route.request().url()).pathname.endsWith("/auth/session")) {
            return route.fulfill({ json: { user: { id: "test-user", first_name: "Test", username: "test" } } });
        }
        return route.fulfill({ json: {} });
    });
    await page.goto("/app/");
    await expect(page.locator("#appView")).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(turnstileRequests).toEqual([]);
    expect(await page.evaluate(() => [...document.scripts].some((script) => script.src.includes("challenges.cloudflare.com")))).toBe(false);
});

test("a signed-out start loads Turnstile once, after app.js, without blocking the screen", async ({ page }) => {
    const turnstileRequests = [];
    await page.route(TURNSTILE_SCRIPT, (route) => {
        turnstileRequests.push(route.request().url());
        return route.fulfill({ status: 200, contentType: "application/javascript", body: "" });
    });
    await page.route("**/api/v1/**", (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith("/auth/session")) {
            return route.fulfill({ status: 401, headers: { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" }, json: { detail: "Authentication required" } });
        }
        if (path.endsWith("/config")) return route.fulfill({ json: { turnstile_site_key: "public-site-key", enable_web_phone_login: true } });
        return route.fulfill({ status: 404, json: { detail: "not mocked" } });
    });
    await page.goto("/app/?signin=1");
    const signIn = page.getByRole("dialog", { name: "Welcome Back" });
    await expect(signIn).toBeVisible();
    await expect.poll(() => turnstileRequests.length).toBe(1);
    expect(turnstileRequests[0]).toBe("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit");
    // Async and injected: it never sat in the document ahead of app.js.
    expect(await page.evaluate(() => [...document.scripts].filter((script) => script.src.includes("challenges.cloudflare.com")).map((script) => script.async))).toEqual([true]);
    await signIn.getByRole("button", { name: "Sign in with phone number" }).click();
    await page.waitForLoadState("networkidle");
    expect(turnstileRequests).toHaveLength(1);
});

test("a blocked Turnstile script keeps today's wording, and the next try asks for it again", async ({ page }) => {
    test.setTimeout(60_000);
    let turnstileRequests = 0;
    await page.route(TURNSTILE_SCRIPT, (route) => {
        turnstileRequests++;
        return route.abort("blockedbyclient");
    });
    let loginRequests = 0;
    await page.route("**/api/v1/**", (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith("/auth/session")) {
            return route.fulfill({ status: 401, headers: { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" }, json: { detail: "Authentication required" } });
        }
        if (path.endsWith("/config")) return route.fulfill({ json: { turnstile_site_key: "public-site-key", enable_web_phone_login: true } });
        if (path.includes("/auth/phone/")) loginRequests++;
        return route.fulfill({ status: 404, json: { detail: "not mocked" } });
    });
    await page.goto("/app/?signin=1");
    const signIn = page.getByRole("dialog", { name: "Welcome Back" });
    await signIn.getByRole("button", { name: "Sign in with phone number" }).click();
    await signIn.getByLabel("Phone number").fill("4155550123");
    const send = signIn.locator("#signInSendCode");
    await send.click();
    // The existing loading state shows while the check waits.
    await expect(send).toContainText("Sending…");
    await expect(signIn.locator("#signInPhoneStatus")).toHaveText("Security check could not load. Please try again.", { timeout: 20_000 });
    const firstTry = turnstileRequests;
    expect(firstTry).toBeGreaterThanOrEqual(1);
    await send.click();
    await expect.poll(() => turnstileRequests).toBeGreaterThan(firstTry);
    expect(loginRequests).toBe(0);
});
