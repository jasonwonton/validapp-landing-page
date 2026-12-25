import { expect, test } from "@playwright/test";

// Sign-up at parity with iOS onboarding: the age wheel's "Select your age"
// and "55+", the grade step's school-kind check (never a guess), graduation
// years at a college, the optional major, and the grade refusals.

const year = new Date().getFullYear();
const firstClass = new Date().getMonth() >= 6 ? year + 1 : year;

async function openRoot(page, query = "") {
    await page.goto(`/app/?demo=1&signup=1&recap=off${query}`);
    const dialog = page.locator("#signupDialog");
    await expect(dialog.getByRole("button", { name: "Get Started!" })).toBeVisible();
    return dialog;
}

async function throughSchool(dialog, { age = "16" } = {}) {
    await dialog.locator(`[data-signup-age="${age}"]`).click();
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await dialog.getByPlaceholder("School, city, or ZIP").fill("90210");
    await dialog.getByRole("option", { name: /Westview High School/ }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
}

async function finishDemoSignup(dialog, page) {
    await dialog.getByLabel("Phone number").fill("4155550123");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("First name").fill("Taylor");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Last name").fill("Jordan");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Username").fill("taylor_j");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Girl" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("button", { name: "Skip for now" }).click();
    await dialog.getByRole("button", { name: "Create passkey" }).click();
    await dialog.getByRole("button", { name: "Let's Go!" }).click();
    const friends = page.getByRole("dialog", { name: /Friends & Classmates|Classmates/ });
    await friends.getByRole("button", { name: "Continue" }).click();
    await friends.getByRole("button", { name: "Get Started!" }).click();
    // Contacts were picked, so inviting them comes next, as on iOS.
    await page.getByRole("dialog", { name: "Invite Friends" }).getByRole("button", { name: "Done" }).click();
}

test("the age wheel starts on Select your age and ends at 55+", async ({ page }) => {
    const dialog = await openRoot(page);
    const start = dialog.getByRole("button", { name: "Get Started!" });
    await expect(dialog.locator("#signupAgeValue")).toHaveText("How old are you?");
    await expect(dialog.locator('[data-signup-age="0"]')).toHaveText("Select your age");
    await expect(start).toBeDisabled();
    await expect(dialog.locator('[data-signup-age="12"]')).toHaveCount(0);
    await expect(dialog.getByText("< 13")).toHaveCount(0);
    await dialog.locator('[data-signup-age="55"]').click();
    await expect(dialog.locator("#signupAgeValue")).toHaveText("55+");
    await expect(dialog.locator("#signupAge")).toHaveValue("55");
    await expect(start).toBeEnabled();
    // Scrolling back to the top row unpicks the age again.
    await dialog.locator("#signupAgeWheel").evaluate((wheel) => { wheel.scrollTop = 0; });
    await expect(dialog.locator("#signupAgeValue")).toHaveText("How old are you?");
    await expect(start).toBeDisabled();
    await dialog.locator("#signupAgeWheel").evaluate((wheel) => { wheel.scrollTop = 4 * 40; });
    await expect(dialog.locator("#signupAgeValue")).toHaveText("16");
    await expect(start).toBeEnabled();
});

test("high school: the school's grades with their class years, sent as iOS sends them", async ({ page }) => {
    const dialog = await openRoot(page);
    await throughSchool(dialog);
    await expect(dialog.getByRole("heading", { name: "What grade are you in?" })).toBeVisible();
    await expect(dialog.getByText("This will affect who shows up in your polls!")).toBeVisible();
    await expect(dialog.getByRole("radio")).toHaveCount(4);
    await expect(dialog.getByRole("radio", { name: "Senior" })).toContainText(`C/O ${firstClass}`);
    await expect(dialog.getByRole("radio", { name: "Freshman" })).toContainText(`C/O ${firstClass + 3}`);
    await expect(dialog.getByRole("button", { name: "In college? Choose your college" })).toBeVisible();
    await dialog.getByRole("radio", { name: "Senior" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.getByRole("heading", { name: "What's your phone number?" })).toBeVisible();
    // No major for a high school, and back lands on the grade list, not a major picker.
    await dialog.getByRole("button", { name: "Back" }).click();
    await expect(dialog.getByRole("radio", { name: "Senior" })).toHaveAttribute("aria-checked", "true");
    await dialog.getByRole("button", { name: "In college? Choose your college" }).click();
    await expect(dialog.getByRole("heading", { name: "Pick your school" })).toBeVisible();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Senior" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await finishDemoSignup(dialog, page);
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await expect(page.locator("#profileCard")).toContainText(`Senior (C/O ${firstClass})`);
});

test("college: graduation years, then a major, and the profile keeps the year", async ({ page }) => {
    const dialog = await openRoot(page, "&signupKind=college");
    await throughSchool(dialog, { age: "55" });
    await expect(dialog.getByRole("heading", { name: "When do you graduate?" })).toBeVisible();
    await expect(dialog.getByText("Pick your class year.")).toBeVisible();
    await expect(dialog.getByRole("radio")).toHaveCount(8);
    await expect(dialog.getByRole("radio").first()).toHaveAccessibleName(`Class of ${firstClass}`);
    await expect(dialog.getByRole("radio").last()).toHaveAccessibleName(`Class of ${firstClass + 7}`);
    await expect(dialog.getByRole("radio").first()).toContainText(`${firstClass}Class of`);
    await expect(dialog.getByRole("button", { name: "Change school" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "In college? Choose your college" })).toHaveCount(0);
    await dialog.getByRole("radio", { name: `Class of ${firstClass + 1}` }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();

    await expect(dialog.getByRole("heading", { name: "What are you studying?" })).toBeVisible();
    await expect(dialog.getByText("Optional. Helps you see people in your classes!")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Skip" })).toBeVisible();
    await expect(dialog.locator("#signupMajorContinue")).toBeHidden();
    await expect(dialog.locator("[data-signup-major]").first()).toHaveText("Undeclared");
    await expect(dialog.locator("[data-signup-major]")).toHaveCount(119);
    await dialog.getByPlaceholder("Search majors").fill("zzzz");
    await expect(dialog.getByText('No match. Try "Other".')).toBeVisible();
    await dialog.getByPlaceholder("Search majors").fill("NEURO");
    await expect(dialog.locator("[data-signup-major]")).toHaveCount(1);
    await dialog.getByRole("radio", { name: "Neuroscience" }).click();
    await expect(dialog.getByRole("radio", { name: "Neuroscience" })).toHaveAttribute("aria-checked", "true");
    await dialog.locator("#signupMajorContinue").click();
    await expect(dialog.getByRole("heading", { name: "What's your phone number?" })).toBeVisible();

    // Back returns to the major, then to the years, with the picks kept.
    await dialog.getByRole("button", { name: "Back" }).click();
    await expect(dialog.getByRole("radio", { name: "Neuroscience" })).toHaveAttribute("aria-checked", "true");
    await dialog.getByRole("button", { name: "Back" }).click();
    await expect(dialog.getByRole("radio", { name: `Class of ${firstClass + 1}` })).toHaveAttribute("aria-checked", "true");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.locator("#signupMajorContinue").click();
    await finishDemoSignup(dialog, page);

    const grade = `Class of ${firstClass + 1} (C/O ${firstClass + 1})`;
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await expect(page.locator("#profileCard")).toContainText(grade);
    // Profile information keeps the year as a valid grade: another edit still saves.
    await page.getByRole("button", { name: "Profile information" }).click();
    const sheet = page.locator("#profileDialog");
    await expect(sheet.locator("#profileGradeValue")).toHaveText(grade);
    await expect(sheet.locator("#profileGradeBadge")).toHaveText("");
    await sheet.getByRole("button", { name: /Gender Girl/ }).click();
    await sheet.getByRole("radio", { name: "Non-binary" }).click();
    await sheet.getByRole("button", { name: "Done" }).click();
    await sheet.getByRole("button", { name: "Review 1 change" }).click();
    await sheet.getByRole("button", { name: "Confirm and save" }).click();
    await expect(page.locator("#toast")).toContainText("Profile updated");
});

test("college without a major: Skip goes on, and a failed majors list never traps", async ({ page }) => {
    const dialog = await openRoot(page, "&signupKind=college&signupMajors=fail");
    await throughSchool(dialog);
    await dialog.getByRole("radio").first().click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.getByRole("heading", { name: "What are you studying?" })).toBeVisible();
    await expect(dialog.getByText("Couldn't load majors.")).toBeVisible();
    await expect(dialog.getByPlaceholder("Search majors")).toBeDisabled();
    await dialog.getByRole("button", { name: "Try again" }).click();
    await expect(dialog.getByText("Couldn't load majors.")).toBeVisible();
    await dialog.getByRole("button", { name: "Skip" }).click();
    await expect(dialog.getByRole("heading", { name: "What's your phone number?" })).toBeVisible();
});

test("the kind check: Checking your school… with no list and no Continue", async ({ page }) => {
    const dialog = await openRoot(page, "&signupKind=pending");
    await throughSchool(dialog);
    await expect(dialog.getByRole("heading", { name: "Your school" })).toBeVisible();
    await expect(dialog.getByText("Making sure we show the right list.")).toBeVisible();
    await expect(dialog.getByText("Checking your school…")).toBeVisible();
    await expect(dialog.getByRole("radio")).toHaveCount(0);
    await expect(dialog.locator("#signupGradeContinue")).toBeHidden();
});

test("a failed kind check offers Try again, then shows the right list", async ({ page }) => {
    const dialog = await openRoot(page, "&signupKind=failonce");
    await throughSchool(dialog);
    await expect(dialog.getByText("Couldn't check your school")).toBeVisible();
    await expect(dialog.getByRole("radio")).toHaveCount(0);
    await expect(dialog.locator("#signupGradeContinue")).toBeHidden();
    await dialog.getByRole("button", { name: "Try again" }).click();
    await expect(dialog.getByRole("heading", { name: "What grade are you in?" })).toBeVisible();
    await expect(dialog.getByRole("radio")).toHaveCount(4);
});

test("a college added during sign-up gets graduation years", async ({ page }) => {
    const dialog = await openRoot(page);
    await dialog.locator('[data-signup-age="19"]').click();
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await dialog.getByLabel("ZIP code").fill("90210");
    await dialog.getByPlaceholder("School, city, or ZIP").fill("Ridgeview University");
    // The ZIP code was already searched, so nothing stands before adding.
    await dialog.getByRole("button", { name: "Add your school" }).click();
    const sheet = page.getByRole("dialog", { name: "Add Your School" });
    // The name says college: no grade range, the graduation year comes next (SchoolRequestView.collegeNote).
    const note = sheet.getByText("We'll list it as a college. Next you'll pick your graduation year.");
    await expect(note).toBeVisible();
    await expect(sheet.getByRole("group", { name: "Grade Range" })).toBeHidden();
    await sheet.getByLabel("School Name").fill("College Park High School");
    await expect(note).toBeHidden();
    await expect(sheet.getByRole("group", { name: "Grade Range" })).toBeVisible();
    await sheet.getByLabel("School Name").fill("Ridgeview University");
    await expect(note).toBeVisible();
    await sheet.getByRole("button", { name: "Add School" }).click();
    await sheet.getByRole("button", { name: "Select Ridgeview University" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.getByRole("heading", { name: "When do you graduate?" })).toBeVisible();
    await dialog.getByRole("button", { name: "Change school" }).click();
    await expect(dialog.getByRole("heading", { name: "Pick your school" })).toBeVisible();
});

// A sign-up kept for a reload (valid:signup-draft:v2) never holds a chosen
// college major: that path starts over after a reload, as before.
test("production: a college sign-up with a major is not kept for a reload", async ({ page }) => {
    test.skip(test.info().project.name !== "desktop", "one browser is enough");
    await page.addInitScript(() => {
        class TestPublicKeyCredential {}
        Object.defineProperty(window, "PublicKeyCredential", { configurable: true, value: TestPublicKeyCredential });
        window.turnstile = { render(_selector, options) { setTimeout(() => options.callback("browser-token"), 0); return "widget-1"; }, getResponse: () => "", reset() {}, remove() {} };
    });
    await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js?*", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "" }));
    await page.route("**/api/v1/**", async (route) => {
        const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, "");
        const json = (payload, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(payload) });
        if (path === "/auth/session") return route.fulfill({ status: 401, headers: { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" }, contentType: "application/json", body: '{"detail":"Authentication required"}' });
        if (path === "/config") return json({ turnstile_site_key: "public-site-key" });
        if (path === "/highschools/nearby") return json({ schools: [{ id: 501, name: "Ridgeview University", city: "Los Angeles", state: "CA", min_grade: 9, max_grade: 12 }] });
        if (path === "/highschools/501/kind") return json({ school_id: 501, is_college: true });
        if (path === "/majors") return json({ version: "v", areas: [{ key: "neuroscience", label: "Neuroscience", emoji: "🧠" }], majors: [{ key: "neuroscience", label: "Neuroscience", emoji: "🧠", area: "neuroscience" }] });
        if (path === "/users/phone-check") return json({ exists: false, vote_count: 0 });
        if (path === "/auth/phone/request/web") return json({ phone_number: "4155550123", channel: "sms", status: "pending", attempt_count: 1, check_count: 0, last_sent_at: new Date().toISOString(), attempts_remaining: 5 });
        return json({ detail: "not mocked" }, 404);
    });
    await page.goto("/app/?signin=1");
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: "Cancel" }).click();
    const dialog = page.locator("#signupDialog");
    await dialog.locator('[data-signup-age="19"]').click();
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("ZIP code").fill("90210");
    await dialog.getByRole("option", { name: /Ridgeview University/ }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: `Class of ${firstClass + 2}` }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Neuroscience" }).click();
    await dialog.locator("#signupMajorContinue").click();
    await dialog.getByLabel("Phone number").fill("4155550123");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.locator("#signupCodeHint")).toHaveText("Sent to (415) 555-0123");
    expect(await page.evaluate(() => sessionStorage.getItem("valid:signup-draft:v2"))).toBeNull();
    await page.reload();
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: "Cancel" }).click();
    await expect(dialog.getByRole("button", { name: "Get Started!" })).toBeVisible();
});

// The production request path (mocked network): the kind and majors calls,
// the profile the web sends, and a grade refusal back on the grade step.
test("production: a 55+ college sign-up sends the year and major, and a refused year returns to the list", async ({ page }) => {
    test.skip(test.info().project.name !== "desktop", "one browser is enough for the request contract");
    const requests = [];
    await page.addInitScript(() => {
        class TestPublicKeyCredential {}
        Object.defineProperty(window, "PublicKeyCredential", { configurable: true, value: TestPublicKeyCredential });
        const bytes = (...values) => Uint8Array.from(values).buffer;
        const credential = { rawId: bytes(1, 2, 3, 4), response: { attestationObject: bytes(11, 12), clientDataJSON: bytes(13, 14), getPublicKey: () => bytes(15, 16) } };
        Object.defineProperty(Navigator.prototype, "credentials", { configurable: true, get: () => ({ create: async () => credential, get: async () => credential }) });
        window.turnstile = { render(_selector, options) { setTimeout(() => options.callback("browser-token"), 0); return "widget-1"; }, getResponse: () => "", reset() {}, remove() {} };
    });
    await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js?*", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "" }));
    await page.route("**/api/v1/**", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname.replace(/^.*\/api\/v1/, "");
        let body = null;
        try { body = request.postDataJSON(); } catch { body = null; }
        requests.push({ method: request.method(), path, body });
        const json = (payload, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(payload) });
        if (path === "/auth/session") return route.fulfill({ status: 401, headers: { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" }, contentType: "application/json", body: '{"detail":"Authentication required"}' });
        if (path === "/config") return json({ turnstile_site_key: "public-site-key" });
        if (path === "/highschools/nearby") return json({ schools: [{ id: 501, name: "Ridgeview University", city: "Los Angeles", state: "CA", min_grade: 9, max_grade: 12 }] });
        if (path === "/highschools/501/kind") return json({ school_id: 501, is_college: true });
        if (path === "/majors") {
            return json({ version: "v", areas: [{ key: "neuroscience", label: "Neuroscience", emoji: "🧠" }], majors: [{ key: "undeclared", label: "Undeclared", emoji: "🤷", area: "undeclared" }, { key: "neuroscience", label: "Neuroscience", emoji: "🧠", area: "neuroscience" }] });
        }
        if (path === "/users/phone-check") return json({ exists: false, vote_count: 0 });
        if (path === "/auth/phone/request/web") return json({ phone_number: "4155550123", channel: "sms", status: "pending", attempt_count: 1, check_count: 0, last_sent_at: new Date().toISOString(), attempts_remaining: 5 });
        if (path === "/auth/phone/confirm") return json({ phone_number: "4155550123", is_approved: true });
        if (path.startsWith("/users/username-available/")) return json({ available: true, username: "taylor_j" });
        if (path === "/auth/passkey/signup/challenge") return json({ challenge: "AQIDBA==", userId: "11111111-1111-4111-8111-111111111111", userName: "taylor_j", rpId: "localhost", rpName: "Valid" });
        if (path === "/auth/passkey/signup/complete") return json({ detail: "Select a graduation year from the list." }, 400);
        return json({ detail: "not mocked" }, 404);
    });

    await page.goto("/app/?signin=1");
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: "Cancel" }).click();
    const dialog = page.locator("#signupDialog");
    await dialog.locator('[data-signup-age="55"]').click();
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("ZIP code").fill("90210");
    await dialog.getByRole("option", { name: /Ridgeview University/ }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: `Class of ${firstClass + 2}` }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Neuroscience" }).click();
    await dialog.locator("#signupMajorContinue").click();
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
    await dialog.getByRole("radio", { name: "Girl" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("button", { name: "Skip for now" }).click();
    await dialog.getByRole("button", { name: "Create passkey" }).click();

    // The refusal in iOS's words, back on the year list.
    await expect(dialog.getByRole("heading", { name: "When do you graduate?" })).toBeVisible();
    await expect(dialog.locator("#signupStatus")).toHaveText("Select a graduation year from the list.");

    const kind = requests.find((request) => request.path === "/highschools/501/kind");
    expect(kind.method).toBe("GET");
    expect(requests.some((request) => request.path === "/majors")).toBe(true);
    const completion = requests.find((request) => request.path === "/auth/passkey/signup/complete");
    expect(completion.body.profile).toMatchObject({
        school_id: 501,
        grade: `Class of ${firstClass + 2} (C/O ${firstClass + 2})`,
        major: "neuroscience",
        date_of_birth: `${year - 55}-01-01T00:00:00Z`,
    });
    expect(completion.body.profile).not.toHaveProperty("parental_approval_token");
    // Nothing under 13 is asked for outside the demo switch, nor whether parents can sign in.
    expect(requests.some((request) => request.path.startsWith("/parent-approvals"))).toBe(false);
});

// Accounts made on the web before 2026-12-16 hold a bare grade ("Junior"); the
// demo account is one. Profile information still reads it, highlights it,
// saves other edits, and a new pick is sent in iOS's "Senior (C/O YYYY)" shape.
test("a bare-grade account edits its information", async ({ page }) => {
    await page.goto("/app/?demo=1&signin=1&recap=off");
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Profile information" }).click();
    const sheet = page.locator("#profileDialog");
    await expect(sheet.locator("#profileGradeValue")).toHaveText("Junior");
    await expect(sheet.locator("#profileGradeBadge")).toHaveText("");
    await sheet.locator("#profileGradeValue").click();
    await expect(sheet.getByRole("radio", { name: /Junior/ })).toHaveAttribute("aria-checked", "true");
    await expect(sheet.getByRole("button", { name: "Done" })).toBeEnabled();
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet.locator("#profileGradeBadge")).toHaveText("");
    await sheet.locator("#profileGradeValue").click();
    await sheet.getByRole("radio", { name: /Senior/ }).click();
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet.locator("#profileGradeValue")).toHaveText(`Senior (C/O ${firstClass})`);
    await expect(sheet.locator("#profileGradeBadge")).toHaveText("Changed");
    await sheet.getByRole("button", { name: "Review 1 change" }).click();
    await sheet.getByRole("button", { name: "Confirm and save" }).click();
    await expect(page.locator("#toast")).toContainText("Profile updated");
    await expect(page.locator("#profileCard")).toContainText(`Senior (C/O ${firstClass})`);
});

// A returning visitor never has to pick an age to log in, at the smallest phone.
test("Log in works from the age step with no age picked, and a picked age survives the sign-in sheet", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/app/?demo=1&signup=1&recap=off");
    const dialog = page.locator("#signupDialog");
    const start = dialog.getByRole("button", { name: "Get Started!" });
    const login = dialog.getByRole("button", { name: /Already have an account\? Log in/ });
    await expect(start).toBeDisabled();
    await expect(start).toBeInViewport({ ratio: 1 });
    await expect(login).toBeInViewport({ ratio: 1 });
    expect(await dialog.locator('[data-signup-step="0"]').evaluate((step) => step.scrollHeight <= step.clientHeight + 1)).toBe(true);
    // A picked age, then the sign-in sheet and back: the row and the button stay.
    await dialog.locator('[data-signup-age="16"]').click();
    await expect(start).toBeEnabled();
    await page.goto("/app/?demo=1&signin=1&recap=off");
    const sheet = page.getByRole("dialog", { name: "Welcome Back" });
    await expect(sheet).toBeVisible();
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog.locator("#signupAgeValue")).toHaveText("How old are you?");
    await dialog.locator('[data-signup-age="16"]').click();
    await dialog.getByRole("button", { name: /Already have an account\? Log in/ }).click();
    // The demo passkey signs straight in.
    await expect(page.getByRole("button", { name: "Feed", exact: true })).toBeVisible();
});

test("sign-up keeps no progress across a reload: it starts on Select your age", async ({ page }) => {
    await page.goto("/app/?demo=1&signup=1&recap=off");
    const dialog = page.locator("#signupDialog");
    await dialog.locator('[data-signup-age="19"]').click();
    await expect(dialog.getByRole("button", { name: "Get Started!" })).toBeEnabled();
    await page.reload();
    await expect(dialog.locator("#signupAgeValue")).toHaveText("How old are you?");
    await expect(dialog.locator("#signupAge")).toHaveValue("0");
    await expect(dialog.getByRole("button", { name: "Get Started!" })).toBeDisabled();
});
