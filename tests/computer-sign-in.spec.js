import { expect, test } from "@playwright/test";
import { syntheticCamera } from "./fixtures/synthetic-camera.js";

// Sign in on a computer with a code its owner scans (app/computer-sign-in/),
// and the page a phone's own camera opens (/computer).

test.use({ serviceWorkers: "block" });

const CODE = "abcdefghijkmnopqrstuvwxyz-abcdefghijk_mnopq";
const ON = { web_computer_code_enabled: true, computer_sign_in_enabled: true, web_shared_computer_hours: 12, enable_web_phone_login: true, turnstile_site_key: "public-site-key", devices_page_enabled: true };
const refusal = (status, code, message = "From the server.") => ({ status, body: { detail: { code, message } } });

/**
 * A same-origin API. `server.answers[step]` is a list of answers, the last one
 * repeating: a body, or { status, body }. `server.account` is who the cookie signs in.
 */
async function serve(page, { config = ON, account = null, answers = {} } = {}) {
    const server = { account, answers, calls: [], urls: [], atOnce: 0, most: 0, made: 0 };
    server.bodies = (step) => server.calls.filter((call) => call.step === step).map((call) => call.body);
    page.on("request", (request) => server.urls.push(request.url()));
    await page.route("https://challenges.cloudflare.com/**", (route) => route.fulfill({ contentType: "application/javascript", body: "" }));
    await page.addInitScript(() => {
        let answer;
        const again = () => setTimeout(() => answer("robot-token"), 0);
        window.turnstile = { render: (_, options) => { answer = options.callback; again(); return "widget"; }, getResponse: () => "", reset: again, remove() {} };
        window.passkeyAsks = 0;
        Object.defineProperty(window, "PublicKeyCredential", { configurable: true, value: class {} });
        const bytes = (...values) => Uint8Array.from(values).buffer;
        Object.defineProperty(navigator, "credentials", { configurable: true, value: {
            create: async () => { throw new Error("not here"); },
            get: async () => {
                window.passkeyAsks++;
                if (window.passkeyFails) throw new DOMException("no", "NotAllowedError");
                return { rawId: bytes(1, 2), authenticatorAttachment: window.passkeyAttachment || "platform",
                    response: { authenticatorData: bytes(3), signature: bytes(4), clientDataJSON: bytes(5), userHandle: null } };
            },
        } });
    });
    await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, "");
        const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body),
            headers: status === 401 ? { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" } : {} });
        const step = path.match(/^\/auth\/computer-sign-in\/(\w+)$/)?.[1];
        const body = route.request().method() === "POST" ? route.request().postDataJSON() : null;
        const signIn = () => { server.account = "user-1"; return json({ user: { id: "user-1" }, session_id: "s", expires_at: "2027-01-01T00:00:00Z" }); };
        if (step) {
            server.calls.push({ step, body, at: Date.now() });
            const queue = server.answers[step] || [];
            let answer = queue.length > 1 ? queue.shift() : queue[0];
            if (typeof answer === "function") answer = answer(server);
            if (answer === "lost") { server.account = "user-1"; return route.abort("failed"); }
            if (step === "status") {
                server.most = Math.max(server.most, ++server.atOnce);
                await new Promise((resolve) => setTimeout(resolve, 30));
                server.atOnce--;
            }
            if (answer?.status) return json(answer.body, answer.status);
            if (step === "start") return json({ id: `code-${++server.made}`, qr_text: `https://validapp.lol/computer#${CODE}`, expires_in: 60, ask_every: 1, ...answer });
            if (step === "status") return json(answer || { state: "waiting", number: null, expires_in: 50 });
            if (step === "finish") return signIn();
            if (step === "scan") return json({ id: "asked-1", name: "Chrome on Windows", browser: "Chrome", computer: "Windows", place: "Austin, Texas", asked_at: new Date().toISOString(), expires_in: 60, ...answer });
            return json({ state: step === "approve" ? "approved" : "stopped" });
        }
        if (path === "/config") return json(config);
        if (path === "/auth/session") return server.account ? json({ user: { id: server.account } }) : json({ detail: "Authentication required" }, 401);
        if (path === "/auth/passkey/authenticate/challenge") return json({ challenge: "AQID", rpId: "127.0.0.1", allowCredentials: null, timeout: 60_000 });
        if (path === "/auth/passkey/authenticate" || path === "/auth/login/confirm/web") { server.calls.push({ step: path, body }); return signIn(); }
        if (path === "/auth/login/request/web") { server.calls.push({ step: path, body }); return json({ resend_available_at: new Date(Date.now() + 30_000).toISOString() }); }
        if (path === "/auth/passkey/status") return json({ registered: false, credentialCount: 0 });
        if (path === "/auth/devices") return json({ needs_code: false, phone_last4: "0100", devices: [{ id: "this", name: "Web · Chrome", kind: "web", last_used_at: new Date().toISOString(), this_device: true }] });
        if (server.account && path === `/users/${server.account}`) return json({ id: server.account, first_name: "Jules" });
        if (server.account && path === `/users/${server.account}/profile`) return json({ user_id: server.account, first_name: "Jules", last_name: "Rivera", username: "jules", aura_points: 10 });
        if (server.account && [`/users/${server.account}/feed`, `/users/${server.account}/classmates`].includes(path)) return json([]);
        if (server.account && path === `/users/${server.account}/questions/unanswered`) return json({ questions: [] });
        return json({ detail: "not mocked" }, 404);
    });
    return server;
}

const sheet = (page) => page.locator("#signInDialog");
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const logIn = (page) => page.locator("[data-signup-login]").click();
async function openSheet(page) {
    await page.goto("/app/");
    await logIn(page);
    await expect(sheet(page)).toBeVisible();
}
const hide = (page, hidden) => page.evaluate((value) => {
    Object.defineProperty(document, "hidden", { configurable: true, value });
    document.dispatchEvent(new Event("visibilitychange"));
}, hidden);
const secretKept = async (page, server) => {
    expect(server.urls.filter((url) => url.includes(CODE))).toEqual([]);
    expect(await page.evaluate((code) => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href, history.state]).includes(code), CODE)).toBe(false);
};

test.describe("on a computer", () => {
    test.skip(({ isMobile }) => isMobile, "the computer's sheet");

    test("a scanned code shows the number, then opens the app, with no passkey to make", async ({ page }) => {
        const server = await serve(page, { answers: { status: [{ state: "waiting", number: null, expires_in: 50 }, { state: "scanned", number: "07", expires_in: 45 }, { state: "scanned", number: "07", expires_in: 44 }, { state: "approved", number: null, expires_in: 43 }] } });
        await openSheet(page);
        await expect(sheet(page).getByRole("heading", { name: "Welcome Back" })).toBeVisible();
        await expect(sheet(page)).toContainText("Scan this with your phone.");
        await expect(sheet(page).getByRole("img", { name: /^QR code/ })).toBeVisible();
        await expect(sheet(page)).toContainText(/New code in \d+s/);
        expect(await page.evaluate(() => window.passkeyAsks)).toBe(0);
        await expect(sheet(page).getByRole("heading", { name: "Type this on your phone" })).toBeVisible();
        await expect(sheet(page).locator(".computer-number")).toHaveText("07");
        await expect(page.locator("#appView")).toBeVisible();
        await expect(sheet(page)).toBeHidden();
        expect(server.bodies("start")).toEqual([{}]);
        expect(server.bodies("finish")).toEqual([{ id: "code-1" }]);
        expect(server.most).toBe(1);
        await page.waitForTimeout(1_200);
        await expect(page.locator("#passkeyEnrollmentDialog")).toBeHidden();
        const asked = server.bodies("status").length;
        await page.waitForTimeout(1_500);
        expect(server.bodies("status").length).toBe(asked);
        await secretKept(page, server);
        // The next visit isn't offered one either.
        await page.reload();
        await expect(page.locator("#appView")).toBeVisible();
        await page.waitForTimeout(1_200);
        await expect(page.locator("#passkeyEnrollmentDialog")).toBeHidden();
    });

    test("the shared computer box goes with every way to sign in, only when ticked", async ({ page }) => {
        const server = await serve(page, { answers: { status: [{ state: "waiting", number: null, expires_in: 50 }] } });
        await openSheet(page);
        const box = sheet(page).getByRole("checkbox", { name: "Shared computer: sign me out after 12 hours" });
        await expect(box).not.toBeChecked();
        await box.check();
        // Closing the sheet forgets the tick.
        await button(sheet(page), "Cancel").first().click();
        await logIn(page);
        await expect(box).not.toBeChecked();
        await box.check();
        server.answers.status = [{ state: "approved", number: null, expires_in: 50 }];
        await expect(page.locator("#appView")).toBeVisible();
        expect(server.bodies("finish")).toEqual([{ id: "code-2", shared_computer: true }]);
    });

    test("Text me a code works from the same sheet, and Back keeps the code on screen", async ({ page }) => {
        const server = await serve(page);
        await openSheet(page);
        await sheet(page).getByRole("checkbox").check();
        await button(sheet(page), "Text me a code").click();
        await expect(sheet(page).getByRole("heading", { name: "Sign in with Phone" })).toBeVisible();
        const asked = server.bodies("status").length;
        await page.waitForTimeout(1_500);
        expect(server.bodies("status").length).toBeLessThanOrEqual(asked + 1);
        await button(sheet(page), "Back").click();
        await expect(sheet(page).getByRole("img", { name: /^QR code/ })).toBeVisible();
        expect(server.bodies("start")).toHaveLength(1);
        await button(sheet(page), "Text me a code").click();
        await page.locator("#signInPhone").fill("4155550123");
        await page.locator("#signInSendCode").click();
        await page.locator("#signInCode").fill("123456");
        await page.locator("#signInVerify").click();
        await expect(page.locator("#appView")).toBeVisible();
        expect(server.bodies("/auth/login/confirm/web")).toEqual([{ phone_number: "4155550123", code: "123456", shared_computer: true }]);
        expect(server.bodies("finish")).toEqual([]);
        // A text code does get the passkey offer.
        await expect(page.locator("#passkeyEnrollmentDialog")).toBeVisible();
    });

    test("Passkey on this computer starts at its tap, and a cancelled one leaves the code", async ({ page }) => {
        const server = await serve(page);
        await openSheet(page);
        await page.evaluate(() => { window.passkeyFails = true; });
        await button(sheet(page), "Passkey on this computer").click();
        await expect(sheet(page)).toContainText("No passkey found. Please sign in with your phone number.");
        await expect(sheet(page).getByRole("img", { name: /^QR code/ })).toBeVisible();
        await page.evaluate(() => { window.passkeyFails = false; window.passkeyAttachment = "cross-platform"; });
        await sheet(page).getByRole("checkbox").check();
        await button(sheet(page), "Passkey on this computer").click();
        await expect(page.locator("#appView")).toBeVisible();
        expect(server.bodies("/auth/passkey/authenticate")).toEqual([expect.objectContaining({ shared_computer: true, from_phone: true })]);
    });

    test("codes renew themselves five times, then wait for a tap", async ({ page }) => {
        const over = (server) => ({ state: Date.now() - server.calls.filter((call) => call.step === "start").at(-1).at > 900 ? "expired" : "waiting", number: null, expires_in: 1 });
        const server = await serve(page, { answers: { start: [{ expires_in: 1 }], status: [over] } });
        await openSheet(page);
        await expect(sheet(page).getByRole("heading", { name: "That code ran out" })).toBeVisible({ timeout: 25_000 });
        expect(server.bodies("start")).toHaveLength(5);
        const calls = server.calls.length;
        await page.waitForTimeout(2_500);
        expect(server.calls.length).toBe(calls);
        await expect(button(sheet(page), "Text me a code")).toBeVisible();
        server.answers.start = [{}];
        server.answers.status = [{ state: "waiting", number: null, expires_in: 50 }];
        await button(sheet(page), "Show a new code").click();
        await expect(sheet(page).getByRole("img", { name: /^QR code/ })).toBeVisible();
        expect(server.bodies("start")).toHaveLength(6);
    });

    test("nothing is asked while the page is hidden", async ({ page }) => {
        const server = await serve(page);
        await openSheet(page);
        await expect.poll(() => server.bodies("status").length).toBeGreaterThan(1);
        await hide(page, true);
        await page.waitForTimeout(300);
        const calls = server.calls.length;
        await page.waitForTimeout(2_600);
        expect(server.calls.length).toBe(calls);
        await hide(page, false);
        await expect.poll(() => server.calls.length).toBeGreaterThan(calls);
    });

    test("a no from the phone, and Cancel at the number, both lead to a new code", async ({ page }) => {
        const server = await serve(page, { answers: { status: [{ state: "scanned", number: "47", expires_in: 50 }, { state: "stopped", number: null, expires_in: 0 }] } });
        await openSheet(page);
        await expect(sheet(page).getByRole("heading", { name: "Sign-in stopped" })).toBeVisible();
        await expect(sheet(page)).toContainText("Your phone said no.");
        server.answers.status = [{ state: "scanned", number: "52", expires_in: 50 }];
        await button(sheet(page), "Start again").click();
        await expect(sheet(page).locator(".computer-number")).toHaveText("52");
        server.answers.status = [{ state: "waiting", number: null, expires_in: 50 }];
        await button(sheet(page), "Cancel").click();
        await expect(sheet(page).getByRole("img", { name: /^QR code/ })).toBeVisible();
        expect(server.bodies("start")).toHaveLength(3);
        expect(server.bodies("finish")).toEqual([]);
    });

    test("a code that ends at the number says so", async ({ page }) => {
        await serve(page, { answers: { status: [{ state: "scanned", number: "47", expires_in: 50 }, { state: "expired", number: null, expires_in: 0 }] } });
        await openSheet(page);
        await expect(sheet(page).getByRole("heading", { name: "That code ran out" })).toBeVisible();
    });

    for (const [name, answer] of [["switched off", { status: 404, body: { detail: "Not Found" } }], ["too many codes", refusal(429, "too_many_codes")], ["busy", refusal(503, "try_again")], ["a failed robot check", refusal(400, "robot_check_failed")]]) {
        test(`no code (${name}): Text me a code comes first`, async ({ page }) => {
            const server = await serve(page, { answers: { start: [answer] } });
            await openSheet(page);
            await expect(sheet(page).locator(".primary-button:visible")).toHaveText("Text me a code");
            await expect(sheet(page).getByText("Scan this with your phone.")).toBeHidden();
            await expect(sheet(page).locator(".status-message:visible")).toHaveCount(0);
            await expect(button(sheet(page), "Passkey on this computer")).toBeVisible();
            await button(sheet(page), "Text me a code").click();
            await expect(sheet(page).getByRole("heading", { name: "Sign in with Phone" })).toBeVisible();
            expect(server.bodies("status")).toEqual([]);
            expect(server.bodies("start").length).toBeLessThanOrEqual(3);
        });
    }

    test("the robot check runs when the server asks for it", async ({ page }) => {
        const server = await serve(page, { answers: { start: [refusal(403, "robot_check_needed"), {}] } });
        await openSheet(page);
        await expect(sheet(page).getByRole("img", { name: /^QR code/ })).toBeVisible();
        expect(server.bodies("start")).toEqual([{}, { turnstile_token: "robot-token" }]);
    });

    test("too fast is waited out quietly", async ({ page }) => {
        const server = await serve(page, { answers: { status: [refusal(429, "slow_down"), { state: "waiting", number: null, expires_in: 50 }] } });
        await openSheet(page);
        await expect.poll(() => server.bodies("status").length, { timeout: 12_000 }).toBeGreaterThan(1);
        const [first, second] = server.calls.filter((call) => call.step === "status");
        expect(second.at - first.at).toBeGreaterThan(4_500);
        await expect(sheet(page).getByRole("img", { name: /^QR code/ })).toBeVisible();
        await expect(sheet(page).locator(".status-message:visible")).toHaveCount(0);
    });

    test("a lost answer to the sign-in still opens the app; a late one asks for a new code; a refusal is said", async ({ page }) => {
        const approved = { state: "approved", number: null, expires_in: 50 };
        const server = await serve(page, { answers: { status: [approved], finish: [refusal(410, "code_expired"), { status: 403, body: { detail: "This account is suspended." } }, "lost"] } });
        await openSheet(page);
        await expect(sheet(page).getByRole("heading", { name: "That code ran out" })).toBeVisible();
        await button(sheet(page), "Show a new code").click();
        await expect(sheet(page)).toContainText("This account is suspended.");
        await expect(sheet(page).locator(".primary-button:visible")).toHaveText("Text me a code");
        await button(sheet(page), "Text me a code").click();
        await button(sheet(page), "Back").click();
        await expect(page.locator("#appView")).toBeVisible();
        expect(server.bodies("finish")).toHaveLength(3);
    });

    test("while the server offers nothing new, Log in is as it was", async ({ page }) => {
        const server = await serve(page, { config: { enable_web_phone_login: true, enable_web_phone_scan_sign_in: true } });
        await page.goto("/app/");
        await expect(page.locator("#signupDialog")).toBeVisible();
        await page.waitForLoadState("networkidle");
        await logIn(page);
        await expect(page.locator("#appView")).toBeVisible();
        expect(await page.evaluate(() => window.passkeyAsks)).toBe(1);
        expect(server.calls.map((call) => call.step)).toEqual(["/auth/passkey/authenticate"]);
        const [body] = server.bodies("/auth/passkey/authenticate");
        expect(body).not.toHaveProperty("shared_computer");
        expect(body).not.toHaveProperty("from_phone");
    });

    test("with codes off, the ordinary sheet gets the box and nothing else", async ({ page }) => {
        const server = await serve(page, { config: { ...ON, web_computer_code_enabled: false } });
        await openSheet(page);
        await sheet(page).getByRole("checkbox", { name: "Shared computer: sign me out after 12 hours" }).check();
        await expect(sheet(page).locator(".computer-qr")).toBeHidden();
        expect(await page.evaluate(() => window.passkeyAsks)).toBe(0);
        await page.locator("#passkeyButton").click();
        await expect(page.locator("#appView")).toBeVisible();
        expect(server.calls.map((call) => call.step)).toEqual(["/auth/passkey/authenticate"]);
        expect(server.bodies("/auth/passkey/authenticate")[0].shared_computer).toBe(true);
    });

    test("any number of hours but 12 hides the box", async ({ page }) => {
        await serve(page, { config: { ...ON, web_shared_computer_hours: 24 } });
        await openSheet(page);
        await expect(sheet(page).getByRole("img", { name: /^QR code/ })).toBeVisible();
        await expect(sheet(page).getByRole("checkbox")).toHaveCount(0);
    });

    test("a phone-sized window keeps the ordinary sheet", async ({ page }) => {
        const server = await serve(page);
        await page.setViewportSize({ width: 400, height: 800 });
        await page.goto("/app/");
        await page.waitForLoadState("networkidle");
        await logIn(page);
        await expect(page.locator("#appView")).toBeVisible();
        expect(await page.evaluate(() => window.passkeyAsks)).toBe(1);
        expect(server.bodies("start")).toEqual([]);
    });

    test("the sheet fits a small laptop without scrolling", async ({ page }) => {
        await serve(page);
        await page.setViewportSize({ width: 1280, height: 600 });
        await openSheet(page);
        await expect(sheet(page).getByRole("img", { name: /^QR code/ })).toBeVisible();
        const [seen, whole] = await sheet(page).evaluate((dialog) => [dialog.clientHeight, dialog.scrollHeight]);
        expect(whole).toBeLessThanOrEqual(seen + 1);
    });

    test("/computer on a computer is the ordinary sign-in", async ({ page }) => {
        const server = await serve(page);
        await page.goto(`/computer/#${CODE}`);
        await expect(page).toHaveURL(/\/app\/\?signin=1$/);
        await expect(sheet(page).getByRole("heading", { name: "Welcome Back" })).toBeVisible();
        await secretKept(page, server);
    });
});

test("/computer on an iPhone says how to scan it in Valid, and drops the rest of the address", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block",
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1" });
    const page = await context.newPage();
    const urls = [];
    page.on("request", (request) => urls.push(request.url()));
    await page.goto(`${test.info().project.use.baseURL}/computer/#${CODE}`);
    await expect(page.getByRole("heading", { name: "Scan it in Valid" })).toBeVisible();
    await expect(page.getByText("Open Settings, Privacy, Devices, then Sign in on a computer.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Open Valid" })).toHaveAttribute("href", "validapp://computer");
    await expect(page.getByRole("link", { name: "Update Valid" })).toHaveAttribute("href", /^https:\/\/apps\.apple\.com\//);
    await expect(page.getByText("Or tap “Text me a code” on your computer.")).toBeVisible();
    expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe("/computer/");
    expect(await page.content()).not.toContain(CODE);
    expect(urls.filter((url) => url.includes(CODE) || url.includes("/api/"))).toEqual([]);
    await context.close();
});

test.describe("on a phone", () => {
    test.skip(({ isMobile }) => !isMobile, "the phone's scanner");

    const scanner = (page) => page.locator("dialog.computer-scan");
    /** What the camera sees next: window.sees = "text". */
    async function camera(page) {
        await syntheticCamera(page);
        await page.addInitScript(() => {
            window.sees = null;
            window.BarcodeDetector = class {
                static async getSupportedFormats() { return ["qr_code"]; }
                async detect() { return window.sees ? [{ rawValue: window.sees }] : []; }
            };
        });
    }
    const see = (page, text = `https://validapp.lol/computer#${CODE}`) => page.evaluate((value) => { window.sees = value; }, text);
    const cameraOff = (page) => page.evaluate(() => window.cameraStreams.every((stream) => stream.getTracks().every((track) => track.readyState === "ended")));

    test("/computer opens the scanner for someone signed in, and the number signs the computer in", async ({ page }) => {
        await camera(page);
        const server = await serve(page, { account: "user-1" });
        await page.goto(`/computer/#${CODE}`);
        await expect(scanner(page).getByRole("heading", { name: "Sign in on a computer" })).toBeVisible();
        await expect(page).toHaveURL(/\/app\/$/);
        await expect(scanner(page)).toContainText("Point at the code on your computer");
        expect(server.bodies("scan")).toEqual([]);
        await see(page);
        await expect(scanner(page).getByRole("heading", { name: "Sign in on this computer?" })).toBeVisible();
        for (const words of ["Chrome on Windows", "Near Austin, Texas", "Just now", "Only if it’s in front of you. Never for a code someone sent you.", "Number on the computer"]) await expect(scanner(page)).toContainText(words);
        expect(await cameraOff(page)).toBe(true);
        await expect(button(scanner(page), "Sign in")).toBeDisabled();
        const number = scanner(page).getByRole("textbox", { name: "Number on the computer" });
        await expect(number).toHaveValue("");
        await number.pressSequentially("4x7");
        await expect(scanner(page).locator(".computer-boxes b")).toHaveText(["4", "7"]);
        await button(scanner(page), "Sign in").click();
        await expect(scanner(page).getByRole("heading", { name: "Your computer is signed in" })).toBeVisible();
        await expect(scanner(page)).toContainText("Log it out any time in Settings, Privacy, Devices.");
        await button(scanner(page), "Done").click();
        await expect(scanner(page)).toHaveCount(0);
        expect(server.bodies("scan")).toEqual([{ code: CODE }]);
        expect(server.bodies("approve")).toEqual([{ id: "asked-1", number: "47" }]);
        expect(server.bodies("refuse")).toEqual([]);
        await secretKept(page, server);
    });

    test("signed out, /computer signs in first and comes back to the scanner", async ({ page }) => {
        await camera(page);
        const server = await serve(page);
        await page.goto(`/computer/#${CODE}`);
        await expect(sheet(page)).toBeVisible();
        await expect(sheet(page).locator(".computer-qr")).toHaveCount(0);
        await page.locator("#passkeyButton").click();
        await expect(scanner(page).getByRole("heading", { name: "Sign in on a computer" })).toBeVisible();
        expect(server.bodies("start")).toEqual([]);
        await secretKept(page, server);
    });

    test("only a code Valid drew is sent", async ({ page }) => {
        await camera(page);
        const server = await serve(page, { account: "user-1" });
        await page.goto("/app/?manage=computer");
        await expect(scanner(page)).toBeVisible();
        for (const text of ["https://example.com", `http://validapp.lol/computer#${CODE}`, `https://validapp.lol.example.com/computer#${CODE}`, `https://validapp.lol/computer#${CODE}x`, `https://validapp.lol/computer?a=1#${CODE}`]) {
            await see(page, null);
            await expect(scanner(page)).toContainText("Point at the code on your computer", { timeout: 6_000 });
            await see(page, text);
            await expect(scanner(page)).toContainText("That's not a Valid code");
        }
        expect(server.bodies("scan")).toEqual([]);
    });

    test("No, stop, Cancel and Back each say no", async ({ page }) => {
        await camera(page);
        const server = await serve(page, { account: "user-1", answers: { scan: [{ place: null }] } });
        for (const [count, leave] of [() => button(scanner(page), "No, stop").click(), () => button(scanner(page), "Cancel").click(), () => page.keyboard.press("Escape")].entries()) {
            await page.goto("/app/?manage=computer");
            await expect(scanner(page)).toBeVisible();
            await see(page);
            await expect(scanner(page).getByRole("heading", { name: "Sign in on this computer?" })).toBeVisible();
            // No rough place: no line for it.
            await expect(scanner(page)).not.toContainText("Near");
            await leave();
            await expect(scanner(page)).toHaveCount(0);
            await expect.poll(() => server.bodies("refuse")).toHaveLength(count + 1);
        }
        expect(server.bodies("refuse")[0]).toEqual({ id: "asked-1" });
        expect(server.bodies("approve")).toEqual([]);
    });

    test("a wrong number, a late code and too many tries are each said plainly", async ({ page }) => {
        await camera(page);
        const server = await serve(page, { account: "user-1", answers: { scan: [{}, refusal(410, "code_expired"), refusal(503, "try_again", "That didn't work. Try again."), refusal(429, "too_many_tries", "Too many tries. Use a text code on your computer.")], approve: [refusal(409, "wrong_number")] } });
        await page.goto("/app/?manage=computer");
        await see(page);
        await scanner(page).getByRole("textbox").fill("12");
        await see(page, null);
        await button(scanner(page), "Sign in").click();
        await expect(scanner(page).getByRole("heading", { name: "Sign-in stopped" })).toBeVisible();
        await expect(scanner(page)).toContainText("That’s not the number. Scan the new code.");
        await button(scanner(page), "Scan again").click();
        await expect(scanner(page)).toContainText("Point at the code on your computer");
        await see(page);
        await expect(scanner(page).getByRole("heading", { name: "That code ran out" })).toBeVisible();
        await expect(scanner(page)).toContainText("Scan the new one on your computer.");
        await button(scanner(page), "Scan again").click();
        await expect(scanner(page)).toContainText("That didn't work. Try again.");
        await button(scanner(page), "Scan again").click();
        await expect(scanner(page)).toContainText("Too many tries. Use a text code on your computer.");
        await button(scanner(page), "Done").click();
        await expect(scanner(page)).toHaveCount(0);
        expect(server.bodies("refuse")).toEqual([]);
    });

    test("no camera, and a browser that can't read codes, are said plainly", async ({ page }) => {
        await camera(page);
        await serve(page, { account: "user-1" });
        await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("no", "NotAllowedError"); }; });
        await page.goto("/app/?manage=computer");
        await expect(scanner(page).getByRole("heading", { name: "Camera access is off" })).toBeVisible();
        await expect(button(scanner(page), "Try again")).toBeVisible();
        await page.addInitScript(() => { delete window.BarcodeDetector; });
        await page.goto("/app/?manage=computer");
        await expect(scanner(page).getByRole("heading", { name: "This browser can’t scan" })).toBeVisible();
        await expect(scanner(page)).toContainText("Use “Text me a code” on your computer.");
    });

    test("Devices offers it only while the server does, and the scanner's camera stops when hidden", async ({ page }) => {
        await camera(page);
        let config = { ...ON, computer_sign_in_enabled: false };
        await serve(page, { account: "user-1" });
        await page.route("**/api/v1/config", (route) => route.fulfill({ json: config }));
        const openDevices = async () => {
            await page.goto("/app/?tab=profile");
            await page.locator("#privacyButton").click();
            await page.locator("[data-privacy-devices]").click();
            await expect(page.getByRole("dialog", { name: "Devices", exact: true })).toContainText("You’re only logged in here.");
        };
        await openDevices();
        await expect(page.locator("[data-devices-scan]")).toHaveCount(0);
        await page.goto("/app/?manage=computer");
        await expect(page.locator("#appView")).toBeVisible();
        await page.waitForTimeout(800);
        await expect(scanner(page)).toHaveCount(0);
        config = ON;
        await openDevices();
        await button(page.getByRole("dialog", { name: "Devices", exact: true }), "Sign in on a computer").click();
        await expect(scanner(page)).toBeVisible();
        await expect.poll(() => cameraOff(page)).toBe(false);
        await hide(page, true);
        await expect.poll(() => cameraOff(page)).toBe(true);
        await hide(page, false);
        await expect.poll(() => cameraOff(page)).toBe(false);
        await button(scanner(page), "Cancel").click();
        await expect.poll(() => cameraOff(page)).toBe(true);
        await expect(page.getByRole("dialog", { name: "Devices", exact: true })).toBeVisible();
    });
});
