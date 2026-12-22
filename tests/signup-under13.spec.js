import { expect, test } from "@playwright/test";

// Under-13 sign-up with parent approval: built, and OFF. With the switch off
// (app.js UNDER_13_WEB_SIGNUP) nothing under 13 is reachable; only the
// localhost demo with ?under13=1 turns it on, for these journeys.

const year = new Date().getFullYear();

/** A camera that works in headless Chrome: a drawn canvas as the stream. */
async function fakeCamera(page, mode = "ok") {
    await page.addInitScript((cameraMode) => {
        if (cameraMode === "missing") {
            Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
            return;
        }
        const devices = navigator.mediaDevices || {};
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: devices });
        devices.getUserMedia = async () => {
            if (cameraMode === "denied") throw Object.assign(new Error("denied"), { name: "NotAllowedError" });
            const canvas = document.createElement("canvas");
            canvas.width = 640;
            canvas.height = 480;
            const context = canvas.getContext("2d");
            const paint = () => {
                context.fillStyle = "#f4b183";
                context.fillRect(0, 0, 640, 480);
                context.fillStyle = "#333";
                context.beginPath();
                context.arc(320, 200, 90, 0, Math.PI * 2);
                context.fill();
                context.fillRect(460, 260, 60, 120);
            };
            paint();
            setInterval(paint, 100);
            return canvas.captureStream(10);
        };
    }, mode);
}

async function openUnder13(page, query = "") {
    await page.goto(`/app/?demo=1&signup=1&recap=off&under13=1${query}`);
    const dialog = page.locator("#signupDialog");
    await expect(dialog.getByRole("button", { name: "Get Started!" })).toBeVisible();
    await dialog.locator('[data-signup-age="12"]').click();
    await expect(dialog.locator("#signupAgeValue")).toHaveText("< 13");
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    const flow = page.locator("#parentApprovalDialog");
    await expect(flow.getByRole("heading", { name: /Ask your parent/ })).toBeVisible();
    return { dialog, flow };
}

async function throughNotice(flow) {
    await flow.getByRole("button", { name: "My parent is here" }).click();
    await expect(flow.getByRole("heading", { name: /Your child wants/ })).toBeVisible();
    await expect(flow.getByRole("button", { name: "Agree & continue" })).toBeDisabled();
    await flow.getByLabel("I'm their parent or guardian, and I agree.").check();
    await flow.getByRole("button", { name: "Agree & continue" }).click();
    await expect(flow.getByRole("heading", { name: "Want to see their account?" })).toBeVisible();
}

async function takePhoto(flow) {
    await flow.getByRole("button", { name: "Take photo" }).last().click();
    await expect(flow.locator("[data-pa-video]")).toBeVisible();
    await expect(flow.locator('[data-pa-action="shutter"]')).toBeEnabled();
    await flow.locator('[data-pa-action="shutter"]').click();
    await expect(flow.getByRole("heading", { name: "Looking good?" })).toBeVisible();
    await expect(flow.getByRole("img", { name: "Your approval photo" })).toBeVisible();
}

test("with the switch off, nothing under 13 is reachable, on production or the plain demo", async ({ page }) => {
    const seen = [];
    page.on("request", (request) => seen.push(request.url()));
    await page.route("**/api/v1/**", (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith("/auth/session")) return route.fulfill({ status: 401, headers: { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" }, contentType: "application/json", body: '{"detail":"Authentication required"}' });
        return route.fulfill({ status: 404, contentType: "application/json", body: '{"detail":"not mocked"}' });
    });
    // Production (not the demo), even asking for it by URL.
    await page.goto("/app/?under13=1");
    const dialog = page.locator("#signupDialog");
    await expect(dialog.getByRole("button", { name: "Get Started!" })).toBeVisible();
    await expect(dialog.locator('[data-signup-age="12"]')).toHaveCount(0);
    await expect(dialog.getByText("< 13")).toHaveCount(0);
    await expect(dialog.locator("[data-signup-age]").nth(1)).toHaveAttribute("data-signup-age", "13");
    // Scrolling or keying above 13 never lands under it.
    await dialog.locator('[data-signup-age="13"]').click();
    await dialog.locator("#signupAgeWheel").press("ArrowUp");
    await expect(dialog.locator("#signupAge")).toHaveValue("0");
    await expect(dialog.getByRole("button", { name: "Get Started!" })).toBeDisabled();
    // The plain demo (no ?under13=1).
    await page.goto("/app/?demo=1&signup=1&recap=off");
    await expect(page.locator("#signupDialog").getByRole("button", { name: "Get Started!" })).toBeVisible();
    await expect(page.locator('#signupDialog [data-signup-age="12"]')).toHaveCount(0);
    await expect(page.locator("#parentApprovalDialog")).toHaveCount(0);
    expect(seen.filter((url) => /parent-approval/.test(url))).toEqual([]);
});

test("the demo switch: < 13 opens parent approval, approved first try, then the child signs up", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await openUnder13(page);
    await expect(flow.getByText("Because you’re under 13, we need your parent or guardian’s permission before you can create an account.")).toBeVisible();
    await expect(flow.getByText("Hand them your phone")).toBeVisible();
    await expect(flow.getByText("We check the photo right away, then delete it.")).toBeVisible();
    await flow.getByRole("button", { name: "My parent is here" }).click();

    // The server's notice, word for word, with the links.
    await expect(flow.getByText("Name, age, phone number, school, and grade.")).toBeVisible();
    for (const title of ["What we collect", "What they share", "Who they can add", "Your privacy", "Your controls"]) await expect(flow.getByText(title, { exact: true })).toBeVisible();
    await expect(flow.getByRole("link", { name: "Questions? Read our FAQ for parents" })).toHaveAttribute("href", "https://validapp.lol/parents.html");
    await expect(flow.getByRole("link", { name: "Full Privacy Policy" })).toHaveAttribute("href", "https://validapp.lol/privacy-policy.html");
    await flow.getByLabel("I'm their parent or guardian, and I agree.").check();
    await flow.getByRole("button", { name: "Agree & continue" }).click();

    // The optional number: add it, confirm the code.
    await expect(flow.getByText("You can’t post, vote or message as your child. They’ll see a parent is linked.")).toBeVisible();
    await flow.getByRole("button", { name: "Add my number" }).click();
    await expect(flow.getByText("Enter your 10-digit phone number.")).toBeVisible();
    await flow.getByLabel("Phone number").fill("4155550199");
    await flow.getByRole("button", { name: "Add my number" }).click();
    await expect(flow.getByRole("heading", { name: "Check your texts." })).toBeVisible();
    await expect(flow.getByText("Attempts remaining: 4")).toBeVisible();
    await expect(flow.getByRole("button", { name: /Resend in \d+s/ })).toBeDisabled();
    await flow.getByLabel("Verification code").fill("000000");
    await flow.getByRole("button", { name: "Confirm my number" }).click();
    await expect(flow.getByText("Invalid or expired code")).toBeVisible();
    await flow.getByLabel("Verification code").fill("123456");
    await flow.getByRole("button", { name: "Confirm my number" }).click();

    // The photo: a live camera, never a file picker.
    await expect(flow.getByRole("heading", { name: /One quick/ })).toBeVisible();
    await expect(flow.getByText("Your child doesn’t need to be in the photo. Checked in seconds, then deleted. Not saved to your camera roll.")).toBeVisible();
    await expect(flow.locator('input[type="file"]')).toHaveCount(0);
    await takePhoto(flow);
    await flow.getByRole("button", { name: "Use this photo" }).click();
    await expect(flow.getByText("Checking your photo…")).toBeVisible();

    await expect(flow.getByRole("heading", { name: /Approved!/ })).toBeVisible();
    await expect(flow.getByText("Your parent sign-in")).toBeVisible();
    await expect(flow.getByText("Approval photo deleted")).toBeVisible();
    await flow.getByRole("button", { name: "I’m the kid, let’s go" }).click();
    await expect(flow).toBeHidden();

    // Back into sign-up, with the child's phone words and number rule.
    await expect(dialog.getByRole("heading", { name: "Pick a Couple Friends" })).toBeVisible();
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByPlaceholder("School, city, or ZIP").fill("90210");
    await dialog.getByRole("option", { name: /Westview High School/ }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Freshman" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.getByRole("heading", { name: "Your phone number" })).toBeVisible();
    await expect(dialog.getByText("Use your own number, not your parent's")).toBeVisible();
    await dialog.getByLabel("Phone number").fill("4155550199");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.locator("#signupStatus")).toHaveText("Use your own phone number, not your parent's.");
    await dialog.getByLabel("Phone number").fill("4155550123");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("First name").fill("Sam");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Last name").fill("Rivera");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Username").fill("sam_r");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Boy" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("button", { name: "Skip for now" }).click();
    await dialog.getByRole("button", { name: "Create passkey" }).click();
    await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();
});

test("the approved child's sign-up carries the token and the age-12 birthday; nothing else does", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await openUnder13(page);
    // Watch what sign-up hands the (demo) account call.
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const original = DemoAPI.prototype.demoSignup;
        DemoAPI.prototype.demoSignup = function (payload) {
            window.__signupProfile = structuredClone(payload.profile);
            return original.call(this, payload);
        };
    });
    await throughNotice(flow);
    await flow.getByRole("button", { name: "Skip" }).click();
    await takePhoto(flow);
    await flow.getByRole("button", { name: "Use this photo" }).click();
    await expect(flow.getByRole("heading", { name: /Approved!/ })).toBeVisible();
    // No parent number: no parent sign-in card.
    await expect(flow.getByText("Your parent sign-in")).toHaveCount(0);
    await flow.getByRole("button", { name: "I’m the kid, let’s go" }).click();
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByPlaceholder("School, city, or ZIP").fill("90210");
    await dialog.getByRole("option", { name: /Westview High School/ }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Freshman" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Phone number").fill("4155550123");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("First name").fill("Sam");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Last name").fill("Rivera");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Username").fill("sam_r");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Boy" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("button", { name: "Skip for now" }).click();
    await dialog.getByRole("button", { name: "Create passkey" }).click();
    await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();
    const profile = await page.evaluate(() => window.__signupProfile);
    expect(profile.date_of_birth).toBe(`${year - 12}-01-01T00:00:00Z`);
    expect(profile.parental_approval_token).toMatch(/^pa_[0-9a-f]{64}$/);
    expect(profile).not.toHaveProperty("major");
});

test("on the demo switch, a 13-year-old's sign-up never sends a token", async ({ page }) => {
    await page.goto("/app/?demo=1&signup=1&recap=off&under13=1");
    const dialog = page.locator("#signupDialog");
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const original = DemoAPI.prototype.demoSignup;
        DemoAPI.prototype.demoSignup = function (payload) {
            window.__signupProfile = structuredClone(payload.profile);
            return original.call(this, payload);
        };
    });
    await dialog.locator('[data-signup-age="13"]').click();
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    await expect(page.locator("#parentApprovalDialog")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByPlaceholder("School, city, or ZIP").fill("90210");
    await dialog.getByRole("option", { name: /Westview High School/ }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Freshman" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.getByRole("heading", { name: "What's your phone number?" })).toBeVisible();
    await dialog.getByLabel("Phone number").fill("4155550123");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("First name").fill("Sam");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Last name").fill("Rivera");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("Username").fill("sam_r");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Boy" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("button", { name: "Skip for now" }).click();
    await dialog.getByRole("button", { name: "Create passkey" }).click();
    await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();
    const profile = await page.evaluate(() => window.__signupProfile);
    expect(profile.date_of_birth).toBe(`${year - 13}-01-01T00:00:00Z`);
    expect(profile).not.toHaveProperty("parental_approval_token");
});

test("policy disabled: My parent is here stays off with iOS's note", async ({ page }) => {
    await fakeCamera(page);
    const { flow } = await openUnder13(page, "&u13Policy=disabled");
    await expect(flow.getByText("Parent approval isn’t available yet. Please try again when it’s available.")).toBeVisible();
    await expect(flow.getByRole("button", { name: "My parent is here" })).toBeDisabled();
    await flow.getByRole("button", { name: "Back to age selection" }).click();
    await expect(flow).toBeHidden();
    await expect(page.locator("#signupDialog #signupAgeValue")).toHaveText("How old are you?");
});

test("a retake: the server's reason, the photo deleted, then approved", async ({ page }) => {
    await fakeCamera(page);
    const { flow } = await openUnder13(page, "&u13Photo=retake");
    await throughNotice(flow);
    await flow.getByRole("button", { name: "Skip" }).click();
    await takePhoto(flow);
    await flow.getByRole("button", { name: "Use this photo" }).click();
    await expect(flow.getByRole("heading", { name: /A clearer photo/ })).toBeVisible();
    await expect(flow.getByText("We can't see a thumbs-up. Hold it up next to your face.")).toBeVisible();
    await expect(flow.getByText("The previous photo has been deleted.")).toBeVisible();
    await flow.getByRole("button", { name: "Retake photo" }).click();
    await expect(flow.locator('[data-pa-action="shutter"]')).toBeEnabled();
    await flow.locator('[data-pa-action="shutter"]').click();
    await flow.getByRole("button", { name: "Use this photo" }).click();
    await expect(flow.getByRole("heading", { name: /Approved!/ })).toBeVisible();
});

test("a retake without a reason uses iOS's fallback words", async ({ page }) => {
    await fakeCamera(page);
    const { flow } = await openUnder13(page, "&u13Photo=noface");
    await throughNotice(flow);
    await flow.getByRole("button", { name: "Skip" }).click();
    await takePhoto(flow);
    await flow.getByRole("button", { name: "Use this photo" }).click();
    await expect(flow.getByText("We couldn’t clearly see the face and thumbs-up in the photo. Ask your parent to retake it in good light.")).toBeVisible();
});

test("needs the parent's code: confirm with their phone, retake, approved", async ({ page }) => {
    await fakeCamera(page);
    const { flow } = await openUnder13(page, "&u13Photo=parentcode");
    await throughNotice(flow);
    await flow.getByRole("button", { name: "Skip" }).click();
    await takePhoto(flow);
    await flow.getByRole("button", { name: "Use this photo" }).click();
    await expect(flow.getByRole("heading", { name: /Confirm with your/ })).toBeVisible();
    await expect(flow.getByText("The photo was deleted.")).toBeVisible();
    await flow.getByRole("button", { name: "Confirm with parent’s phone" }).click();
    await expect(flow.getByRole("heading", { name: "Parent’s phone number." })).toBeVisible();
    await expect(flow.getByRole("button", { name: "Retake photo instead" })).toBeVisible();
    await flow.getByLabel("Phone number").fill("4155550188");
    await flow.getByRole("button", { name: "Text me a code" }).click();
    // Code wrong first, then right.
    await flow.getByLabel("Verification code").fill("111111");
    await flow.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(flow.getByText("Invalid or expired code")).toBeVisible();
    await flow.getByLabel("Verification code").fill("123456");
    await flow.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(flow.getByRole("heading", { name: /Thanks — now take/ })).toBeVisible();
    await takePhoto(flow);
    await flow.getByRole("button", { name: "Use this photo" }).click();
    await expect(flow.getByRole("heading", { name: /Approved!/ })).toBeVisible();
    await expect(flow.getByText("Your parent sign-in")).toBeVisible();
});

test("rate limited: the server's words under the photo, and nothing approves", async ({ page }) => {
    await fakeCamera(page);
    const { flow } = await openUnder13(page, "&u13Rate=1");
    await throughNotice(flow);
    await flow.getByRole("button", { name: "Skip" }).click();
    await takePhoto(flow);
    await flow.getByRole("button", { name: "Use this photo" }).click();
    await expect(flow.getByText("Too many photos for now. Please wait a bit and try again.")).toBeVisible();
    await expect(flow.getByRole("heading", { name: "Looking good?" })).toBeVisible();
});

test("an expired request ends on We couldn’t accept this approval", async ({ page }) => {
    await fakeCamera(page);
    const { flow } = await openUnder13(page, "&u13Expired=1");
    await throughNotice(flow);
    await flow.getByRole("button", { name: "Skip" }).click();
    await takePhoto(flow);
    await flow.getByRole("button", { name: "Use this photo" }).click();
    await expect(flow.getByRole("heading", { name: /We couldn’t accept/ })).toBeVisible();
    await expect(flow.getByText("This request may have expired. Ask your parent or guardian to contact our team if they need help.")).toBeVisible();
    await expect(flow.getByRole("link", { name: "support@validapp.lol" })).toHaveAttribute("href", "mailto:support@validapp.lol");
    await flow.getByRole("button", { name: "Back to age selection" }).last().click();
    await expect(flow).toBeHidden();
});

for (const [mode, words] of [["denied", "Camera access is off. Enable it in Settings, then try again."], ["missing", "Camera unavailable. Please use a phone with a camera."]]) {
    test(`camera ${mode}: iOS's words, and no file picker instead`, async ({ page }) => {
        await fakeCamera(page, mode);
        const { flow } = await openUnder13(page);
        await throughNotice(flow);
        await flow.getByRole("button", { name: "Skip" }).click();
        await flow.getByRole("button", { name: "Take photo" }).last().click();
        await expect(flow.getByText(words)).toBeVisible();
        await expect(flow.locator('input[type="file"]')).toHaveCount(0);
    });
}
