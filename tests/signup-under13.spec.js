import { expect, test } from "@playwright/test";
import { BUNDLED, moduleText } from "./fixtures/app-modules.js";

// Under-13 sign-up with parent approval: built, and OFF. With the switch off
// (app.js UNDER_13_WEB_SIGNUP) nothing under 13 is reachable; only the
// localhost demo with ?under13=1 turns it on, for these journeys. The last
// part serves app.js with the switch on, against a mocked server.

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

const PARENT = "4155550188";
const CHILD = "4155550123";
const NOT_YOURS = "That’s the number we have for your parent.";
const titled = (flow, name) => expect(flow.getByRole("heading", { name })).toBeVisible();

async function openUnder13(page, query = "") {
    await page.goto(`/app/?demo=1&signup=1&recap=off&under13=1${query}`);
    const dialog = page.locator("#signupDialog");
    await expect(dialog.getByRole("button", { name: "Get Started!" })).toBeVisible();
    return { dialog, flow: await chooseUnder13(page) };
}

async function chooseUnder13(page) {
    const dialog = page.locator("#signupDialog");
    await dialog.locator('[data-signup-age="12"]').click();
    await expect(dialog.locator("#signupAgeValue")).toHaveText("< 13");
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    return page.locator("#parentApprovalDialog");
}

async function throughNotice(flow) {
    await flow.getByRole("button", { name: "My parent is here" }).click();
    await agree(flow);
}

async function agree(flow) {
    await titled(flow, /Your child wants/);
    await expect(flow.getByRole("button", { name: "Agree & continue" })).toBeDisabled();
    await flow.getByLabel("I'm their parent or guardian, and I agree.").check();
    await flow.getByRole("button", { name: "Agree & continue" }).click();
    await titled(flow, /One quick/);
}

async function shoot(flow) {
    await expect(flow.locator('[data-pa-action="shutter"]')).toBeEnabled();
    await flow.locator('[data-pa-action="shutter"]').click();
    await titled(flow, "Looking good?");
    await expect(flow.getByRole("img", { name: "Your approval photo" })).toBeVisible();
}

async function sendPhoto(flow) {
    await flow.getByRole("button", { name: "Take photo" }).last().click();
    await shoot(flow);
    await flow.getByRole("button", { name: "Use this photo" }).click();
}

/** From the parent's phone screen: their number, their code, and the photo again. */
async function confirmParent(flow, number = PARENT) {
    await titled(flow, "Parent’s phone number.");
    await flow.getByLabel("Phone number").fill(number);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await titled(flow, "Check your texts.");
    await flow.getByLabel("Verification code").fill("123456");
    await flow.getByRole("button", { name: "Confirm", exact: true }).click();
    await titled(flow, /Thanks — now take/);
    await sendPhoto(flow);
}

async function toChildPhone(flow) {
    await titled(flow, /Approved!/);
    await flow.getByRole("button", { name: "I’m the kid, let’s go" }).click();
    await titled(flow, "Your phone number");
}

async function confirmChild(flow, number = CHILD) {
    await flow.getByLabel("Phone number").fill(number);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await titled(flow, "Enter the code we sent you");
    await flow.getByLabel("Verification code").fill("123456");
    await flow.getByRole("button", { name: "Verify Code" }).click();
    await expect(flow).toBeHidden();
}

/** Every screen up to sign-up's contacts, approved by the first photo. */
async function approve(page, query = "") {
    const { dialog, flow } = await openUnder13(page, query);
    await throughNotice(flow);
    await sendPhoto(flow);
    await toChildPhone(flow);
    await confirmChild(flow);
    await expect(dialog.getByRole("heading", { name: "Pick a Couple Friends" })).toBeVisible();
    return { dialog, flow };
}

async function schoolAndGrade(dialog, school = /Westview High School/) {
    await dialog.getByPlaceholder("School, city, or ZIP").fill("90210");
    await dialog.getByRole("option", { name: school }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Freshman" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
}

async function nameAndPasskey(dialog) {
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
}

/** Keeps what sign-up hands the (demo) account call. */
async function watchAccount(page) {
    await page.evaluate(async () => {
        const { DemoAPI } = await import("/app/demo-api.js");
        const original = DemoAPI.prototype.demoSignup;
        DemoAPI.prototype.demoSignup = function (payload) {
            window.__signupProfile = structuredClone(payload.profile);
            return original.call(this, payload);
        };
    });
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

test("a clear photo: no parent's number, the child's own number next, then school and grade", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await openUnder13(page);
    await watchAccount(page);
    await titled(flow, /Ask your parent/);
    await expect(flow.getByText("Because you’re under 13, we need your parent or guardian’s permission before you can create an account.")).toBeVisible();
    await expect(flow.getByText("Hand them your phone")).toBeVisible();
    await expect(flow.getByText("We check the photo right away, then delete it.")).toBeVisible();
    await flow.getByRole("button", { name: "My parent is here" }).click();

    // The server's notice, word for word, with the links.
    await expect(flow.getByText("Name, age, phone number, school, and grade.")).toBeVisible();
    for (const title of ["What we collect", "What they share", "Who they can add", "Your privacy", "Your controls"]) await expect(flow.getByText(title, { exact: true })).toBeVisible();
    await expect(flow.getByRole("link", { name: "Questions? Read our FAQ for parents" })).toHaveAttribute("href", "https://validapp.lol/parents.html");
    await expect(flow.getByRole("link", { name: "Full Privacy Policy" })).toHaveAttribute("href", "https://validapp.lol/privacy-policy.html");
    await agree(flow);

    // The photo: a live camera, never a file picker.
    await expect(flow.getByText("Your child doesn’t need to be in the photo. Checked in seconds, then deleted. Not saved to your camera roll.")).toBeVisible();
    await expect(flow.locator('input[type="file"]')).toHaveCount(0);
    await sendPhoto(flow);
    await expect(flow.getByText("Checking your photo…")).toBeVisible();
    await titled(flow, /Approved!/);
    await expect(flow.getByText("Your parent sign-in")).toHaveCount(0);
    await expect(flow.getByText("Approval photo deleted")).toBeVisible();
    await flow.getByRole("button", { name: "I’m the kid, let’s go" }).click();

    // The child's number, before contacts, school and grade.
    await titled(flow, "Your phone number");
    await expect(flow.getByText("Use your own number, not your parent’s. We’ll text you a code.")).toBeVisible();
    await expect(flow.getByLabel("Phone number")).toBeFocused();
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await expect(flow.getByRole("alert")).toHaveText("Enter your 10-digit phone number.");
    await flow.getByLabel("Phone number").pressSequentially(CHILD);
    await expect(flow.getByLabel("Phone number")).toHaveValue("(415) 555-0123");
    await flow.getByLabel("Phone number").press("Enter");
    await titled(flow, "Enter the code we sent you");
    await expect(flow.getByText("Sent to (415) 555-0123")).toBeVisible();
    await expect(flow.getByText("Attempts remaining: 4")).toBeVisible();
    await expect(flow.getByRole("button", { name: /Resend in \d+s/ })).toBeDisabled();
    // A wrong code stays here, in words.
    await flow.getByLabel("Verification code").fill("000000");
    await flow.getByRole("button", { name: "Verify Code" }).click();
    await expect(flow.getByRole("alert")).toHaveText("Invalid or expired code");
    await titled(flow, "Enter the code we sent you");
    await flow.getByLabel("Verification code").fill("123456");
    await flow.getByRole("button", { name: "Verify Code" }).click();
    await expect(flow).toBeHidden();

    // Sign-up goes on from contacts, and doesn't ask for a number again.
    await expect(dialog.getByRole("heading", { name: "Pick a Couple Friends" })).toBeVisible();
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await schoolAndGrade(dialog);
    await expect(dialog.getByLabel("First name")).toBeVisible();
    await nameAndPasskey(dialog);

    // Last and optional, with the account made: no way back, and Skip ends it.
    await titled(flow, "Want to see their account?");
    await expect(flow.getByText("Add your number to sign in and read their chats and feed. Optional.")).toBeVisible();
    await expect(flow.getByRole("button", { name: /^Back/ })).toHaveCount(0);
    await flow.getByRole("button", { name: "Skip" }).click();
    await expect(flow).toBeHidden();
    await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();

    const profile = await page.evaluate(() => window.__signupProfile);
    expect(profile.date_of_birth).toBe(`${year - 12}-01-01T00:00:00Z`);
    expect(profile.parental_approval_token).toMatch(/^pa_[0-9a-f]{64}$/);
    expect(profile).not.toHaveProperty("major");
    // Nothing of the request is left in this browser.
    expect(await page.evaluate(() => [localStorage.getItem("valid:parent-approval"), sessionStorage.getItem("valid:parent-approval-child")])).toEqual([null, null]);
});

test("the last step: a parent adds their number, and it can't be the child's screen again", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await approve(page);
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await schoolAndGrade(dialog);
    await nameAndPasskey(dialog);
    await titled(flow, "Want to see their account?");
    await expect(flow.getByText("You can’t post, vote or message as your child. They’ll see a parent is linked.")).toBeVisible();
    await expect(flow.getByLabel("Phone number")).toHaveValue("");
    // Escape is Back everywhere else; here it only means "not now".
    await flow.getByLabel("Phone number").fill(PARENT);
    await flow.getByRole("button", { name: "Add my number" }).click();
    await titled(flow, "Check your texts.");
    await flow.getByLabel("Verification code").fill("999999");
    await flow.getByRole("button", { name: "Confirm my number" }).click();
    await expect(flow.getByRole("alert")).toHaveText("Invalid or expired code");
    await titled(flow, "Check your texts.");
    await flow.getByRole("button", { name: "Back" }).click();
    await titled(flow, "Want to see their account?");
    await flow.getByRole("button", { name: "Add my number" }).click();
    await flow.getByLabel("Verification code").fill("123456");
    await flow.getByRole("button", { name: "Confirm my number" }).click();
    await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();
});

test("on the demo switch, a 13-year-old's sign-up is today's: their number after the grade, and no token", async ({ page }) => {
    await page.goto("/app/?demo=1&signup=1&recap=off&under13=1");
    const dialog = page.locator("#signupDialog");
    await watchAccount(page);
    await dialog.locator('[data-signup-age="13"]').click();
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    await expect(page.locator("#parentApprovalDialog")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await schoolAndGrade(dialog);
    await expect(dialog.getByRole("heading", { name: "What's your phone number?" })).toBeVisible();
    await dialog.getByLabel("Phone number").fill(CHILD);
    await dialog.getByRole("button", { name: "Continue" }).click();
    await nameAndPasskey(dialog);
    await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();
    await expect(page.locator("#parentApprovalDialog")).toHaveCount(0);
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
    await sendPhoto(flow);
    await titled(flow, /A clearer photo/);
    await expect(flow.getByText("We can't see a thumbs-up. Hold it up next to your face.")).toBeVisible();
    await expect(flow.getByText("The previous photo has been deleted.")).toBeVisible();
    await flow.getByRole("button", { name: "Retake photo" }).click();
    await shoot(flow);
    await flow.getByRole("button", { name: "Use this photo" }).click();
    await titled(flow, /Approved!/);
});

test("a retake without a reason uses iOS's fallback words", async ({ page }) => {
    await fakeCamera(page);
    const { flow } = await openUnder13(page, "&u13Photo=noface");
    await throughNotice(flow);
    await sendPhoto(flow);
    await expect(flow.getByText("We couldn’t clearly see the face and thumbs-up in the photo. Ask your parent to retake it in good light.")).toBeVisible();
});

test("only when the photo needs it: the parent's number and code, the photo again, then the child's empty number", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await openUnder13(page, "&u13Photo=parentcode");
    await throughNotice(flow);
    await sendPhoto(flow);
    await titled(flow, "Parent’s phone number.");
    await expect(flow.getByText("Use your own number, not your child’s. We’ll text a code to confirm it’s you.")).toBeVisible();
    // Another photo instead leads here again.
    await flow.getByRole("button", { name: "Retake photo instead" }).click();
    await shoot(flow);
    await flow.getByRole("button", { name: "Use this photo" }).click();
    await titled(flow, "Parent’s phone number.");
    await flow.getByLabel("Phone number").fill(PARENT);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await flow.getByLabel("Verification code").fill("111111");
    await flow.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(flow.getByRole("alert")).toHaveText("Invalid or expired code");
    await flow.getByRole("button", { name: "Change phone number" }).click();
    await confirmParent(flow);
    await titled(flow, /Approved!/);
    await expect(flow.getByText("Your parent sign-in")).toBeVisible();
    await toChildPhone(flow);
    await expect(flow.getByLabel("Phone number")).toHaveValue("");
    await confirmChild(flow);
    // They confirmed a number on the way, so nobody asks for it at the end.
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await schoolAndGrade(dialog);
    await nameAndPasskey(dialog);
    await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();
    await expect(flow).toBeHidden();
});

/** To the child's screen with the parent's number confirmed. */
async function withParentNumber(page) {
    await fakeCamera(page);
    const opened = await openUnder13(page, "&u13Photo=parentcode");
    await throughNotice(opened.flow);
    await sendPhoto(opened.flow);
    await confirmParent(opened.flow);
    await toChildPhone(opened.flow);
    return opened;
}

test("the parent's number again: a different number goes on with the same approval", async ({ page }) => {
    const { dialog, flow } = await withParentNumber(page);
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("valid:parent-approval"))?.token);
    const token = await saved();
    await flow.getByLabel("Phone number").fill(PARENT);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await titled(flow, NOT_YOURS);
    await expect(flow.getByText("Ask your parent to approve again with their own phone. Then you can use this number.")).toBeVisible();
    // Back returns to the number.
    await flow.getByRole("button", { name: "Back" }).click();
    await titled(flow, "Your phone number");
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await flow.getByRole("button", { name: "Use a different number" }).click();
    await titled(flow, "Your phone number");
    await expect(flow.getByLabel("Phone number")).toHaveValue("");
    await confirmChild(flow);
    await expect(dialog.getByRole("heading", { name: "Pick a Couple Friends" })).toBeVisible();
    expect(await saved()).toBe(token);
});

test("the parent's number again: the parent approves again, the old approval is over, and the number is free", async ({ page }) => {
    const { dialog, flow } = await withParentNumber(page);
    const stored = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("valid:demo:parent-approvals")).map(([token, { status }]) => ({ token, status })));
    await flow.getByLabel("Phone number").fill(PARENT);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await titled(flow, NOT_YOURS);
    await flow.getByRole("button", { name: "My parent is here" }).click();
    // A new request, read and agreed to again.
    await titled(flow, /Your child wants/);
    expect((await stored()).map(({ status }) => status)).toEqual(["withdrawn"]);
    expect(await page.evaluate(() => localStorage.getItem("valid:parent-approval"))).toBeNull();
    await agree(flow);
    await sendPhoto(flow);
    await confirmParent(flow, "4155550177");
    await toChildPhone(flow);
    // The number they asked for is still there.
    await expect(flow.getByLabel("Phone number")).toHaveValue("(415) 555-0188");
    await confirmChild(flow, PARENT);
    await expect(dialog.getByRole("heading", { name: "Pick a Couple Friends" })).toBeVisible();
    const requests = await stored();
    expect(requests.map(({ status }) => status)).toEqual(["withdrawn", "approved"]);
    expect(requests[1].token).not.toBe(requests[0].token);
});

test("another number than the confirmed one: a parent approves again, and it is still there for the child", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await approve(page);
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("valid:parent-approval"))?.token);
    const token = await saved();
    await dialog.getByRole("button", { name: "Back", exact: true }).click();
    await titled(flow, "Your phone number");
    await expect(flow.getByRole("button", { name: "My parent is here" })).toHaveCount(0);
    await flow.getByLabel("Phone number").fill(PARENT);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await expect(flow.getByRole("alert")).toHaveText("Use the number you confirmed.");
    await titled(flow, "Your phone number");
    // The confirmed one still goes straight on.
    await flow.getByLabel("Phone number").fill(CHILD);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await expect(dialog.getByRole("heading", { name: "Pick a Couple Friends" })).toBeVisible();
    await dialog.getByRole("button", { name: "Back", exact: true }).click();
    await expect(flow.getByRole("button", { name: "My parent is here" })).toHaveCount(0);
    await flow.getByLabel("Phone number").fill(PARENT);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await flow.getByRole("button", { name: "My parent is here" }).click();
    await agree(flow);
    await sendPhoto(flow);
    await toChildPhone(flow);
    await expect(flow.getByLabel("Phone number")).toHaveValue("(415) 555-0188");
    await confirmChild(flow, PARENT);
    await expect(dialog.getByRole("heading", { name: "Pick a Couple Friends" })).toBeVisible();
    expect(await saved()).not.toBe(token);
});

test("a number confirmed before this tab goes straight on, and a used code says so on its own screen", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await openUnder13(page);
    await throughNotice(flow);
    await sendPhoto(flow);
    await toChildPhone(flow);
    await flow.getByLabel("Phone number").fill(CHILD);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await flow.getByLabel("Verification code").fill("111111");
    await flow.getByRole("button", { name: "Verify Code" }).click();
    await expect(flow.getByRole("alert")).toHaveText("Verification code has expired. Request a new code.");
    await titled(flow, "Enter the code we sent you");
    await flow.getByLabel("Verification code").fill("123456");
    await flow.getByRole("button", { name: "Verify Code" }).click();
    await expect(dialog.getByRole("heading", { name: "Pick a Couple Friends" })).toBeVisible();
    // The tab was closed: the request is still here, the number isn't.
    await page.evaluate(() => sessionStorage.removeItem("valid:parent-approval-child"));
    await page.reload();
    await toChildPhone(flow);
    await flow.getByLabel("Phone number").fill(CHILD);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await expect(flow).toBeHidden();
    await expect(dialog.getByRole("heading", { name: "Pick a Couple Friends" })).toBeVisible();
});

test("the last step when a parent is linked already: the server's words, and Skip", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await approve(page, "&u13Linked=1");
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await schoolAndGrade(dialog);
    await nameAndPasskey(dialog);
    await titled(flow, "Want to see their account?");
    await flow.getByLabel("Phone number").fill(PARENT);
    await flow.getByRole("button", { name: "Add my number" }).click();
    await expect(flow.getByRole("alert")).toHaveText("A parent is already linked to this account");
    await expect(flow.getByRole("button", { name: "My parent is here" })).toHaveCount(0);
    await flow.getByRole("button", { name: "Skip" }).click();
    await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();
});

test("a number that already has an account opens Log in, with this screen still under it", async ({ page }) => {
    await fakeCamera(page);
    const { flow } = await openUnder13(page);
    await throughNotice(flow);
    await sendPhoto(flow);
    await toChildPhone(flow);
    await flow.getByLabel("Phone number").fill("4155550100");
    await flow.getByRole("button", { name: "Text me a code" }).click();
    const signIn = page.getByRole("dialog", { name: "Welcome Back" });
    await expect(signIn.getByText("An account already exists for this phone number. Please log in.")).toBeVisible();
    await signIn.getByRole("button", { name: "Cancel" }).click();
    await titled(flow, "Your phone number");
    await flow.getByLabel("Phone number").fill(CHILD);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await titled(flow, "Enter the code we sent you");
});

test("Back works on every screen, to the age step and forward again without starting over", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await openUnder13(page, "&u13Photo=parentcode");
    const back = () => flow.getByRole("button", { name: /^Back/ }).first().click();
    await flow.getByRole("button", { name: "My parent is here" }).click();
    await titled(flow, /Your child wants/);
    await back();
    await titled(flow, /Ask your parent/);
    await throughNotice(flow);
    // The camera, and the picture taken, each close first.
    await flow.getByRole("button", { name: "Take photo" }).last().click();
    await expect(flow.locator("[data-pa-video]")).toBeVisible();
    await back();
    await expect(flow.locator("[data-pa-video]")).toHaveCount(0);
    await flow.getByRole("button", { name: "Take photo" }).last().click();
    await shoot(flow);
    await back();
    await titled(flow, /One quick/);
    await back();
    await titled(flow, /Your child wants/);
    await expect(flow.getByLabel("I'm their parent or guardian, and I agree.")).toBeChecked();
    await flow.getByRole("button", { name: "Agree & continue" }).click();
    await sendPhoto(flow);
    await titled(flow, "Parent’s phone number.");
    await back();
    await titled(flow, /One quick/);
    await sendPhoto(flow);
    await flow.getByLabel("Phone number").fill(PARENT);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await titled(flow, "Check your texts.");
    await back();
    await titled(flow, "Parent’s phone number.");
    await confirmParent(flow);
    await toChildPhone(flow);
    await back();
    await titled(flow, /Approved!/);
    await back();
    // Off the flow and into it again: the approval is still there.
    await expect(flow).toBeHidden();
    await expect(dialog.locator("#signupAgeValue")).toHaveText("How old are you?");
    await chooseUnder13(page);
    await toChildPhone(flow);
    await flow.getByLabel("Phone number").fill(CHILD);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await titled(flow, "Enter the code we sent you");
    // Escape and Android's Back are Back too.
    await page.keyboard.press("Escape");
    await titled(flow, "Your phone number");
    await page.keyboard.press("Escape");
    await titled(flow, /Approved!/);
    await toChildPhone(flow);
    await confirmChild(flow);
    // From sign-up's first step: the number again, which needs no second code.
    await expect(dialog.getByRole("heading", { name: "Pick a Couple Friends" })).toBeVisible();
    const signupBack = dialog.getByRole("button", { name: "Back", exact: true });
    await signupBack.click();
    await titled(flow, "Your phone number");
    await expect(flow.getByLabel("Phone number")).toHaveValue("(415) 555-0123");
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await expect(flow).toBeHidden();
    // Past the grade, Back skips sign-up's own number and code, which they never had.
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await schoolAndGrade(dialog);
    await expect(dialog.getByLabel("First name")).toBeVisible();
    await signupBack.click();
    await expect(dialog.getByRole("radio", { name: "Freshman" })).toHaveAttribute("aria-checked", "true");
    await signupBack.click();
    await expect(dialog.getByRole("heading", { name: "Pick your school" })).toBeVisible();
});

test("a reload comes back to the request at every step, and never ends in a blank page", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await openUnder13(page, "&u13Photo=parentcode");
    // Before a parent agrees nothing is kept: the age step again.
    await flow.getByRole("button", { name: "My parent is here" }).click();
    await titled(flow, /Your child wants/);
    await page.reload();
    await expect(dialog.getByRole("button", { name: "Get Started!" })).toBeVisible();
    await expect(flow).toHaveCount(0);
    await chooseUnder13(page);
    await throughNotice(flow);
    // Agreed: the photo step comes back by itself.
    await page.reload();
    await titled(flow, /One quick/);
    await sendPhoto(flow);
    await flow.getByLabel("Phone number").fill(PARENT);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await titled(flow, "Check your texts.");
    await page.reload();
    await titled(flow, /One quick/);
    await sendPhoto(flow);
    await confirmParent(flow);
    await titled(flow, /Approved!/);
    await page.reload();
    await toChildPhone(flow);
    await flow.getByLabel("Phone number").fill(CHILD);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await titled(flow, "Enter the code we sent you");
    await page.reload();
    await toChildPhone(flow);
    // The parent's-number screen, too.
    await flow.getByLabel("Phone number").fill(PARENT);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await titled(flow, NOT_YOURS);
    await page.reload();
    await toChildPhone(flow);
    await confirmChild(flow);
    // Confirmed: on to sign-up, with no second code, and Back still reaches the number.
    await page.reload();
    await expect(dialog.getByRole("heading", { name: "Pick a Couple Friends" })).toBeVisible();
    await dialog.getByRole("button", { name: "Back", exact: true }).click();
    await titled(flow, "Your phone number");
    await expect(flow.getByLabel("Phone number")).toHaveValue("(415) 555-0123");
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await expect(dialog.getByRole("heading", { name: "Pick a Couple Friends" })).toBeVisible();
});

test("a kept request that is over is forgotten: the age step, and a new request from the start", async ({ page }) => {
    await fakeCamera(page);
    await page.addInitScript(() => localStorage.setItem("valid:parent-approval", JSON.stringify({ token: `pa_${"a".repeat(64)}`, age: 12 })));
    await page.goto("/app/?demo=1&signup=1&recap=off&under13=1");
    const dialog = page.locator("#signupDialog");
    await expect(dialog.getByRole("button", { name: "Get Started!" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("valid:parent-approval"))).toBeNull();
    await expect(page.locator("#parentApprovalDialog")).toBeHidden();
    await titled(await chooseUnder13(page), /Ask your parent/);
});

test("rate limited: the server's words under the photo, and nothing approves", async ({ page }) => {
    await fakeCamera(page);
    const { flow } = await openUnder13(page, "&u13Rate=1");
    await throughNotice(flow);
    await sendPhoto(flow);
    await expect(flow.getByText("Too many photos for now. Please wait a bit and try again.")).toBeVisible();
    await titled(flow, "Looking good?");
});

test("an expired request ends on We couldn’t accept this approval", async ({ page }) => {
    await fakeCamera(page);
    const { flow } = await openUnder13(page, "&u13Expired=1");
    await throughNotice(flow);
    await sendPhoto(flow);
    await titled(flow, /We couldn’t accept/);
    await expect(flow.getByText("This request may have expired. Ask your parent or guardian to contact our team if they need help.")).toBeVisible();
    await expect(flow.getByRole("link", { name: "support@validapp.lol" })).toHaveAttribute("href", "mailto:support@validapp.lol");
    await flow.getByRole("button", { name: "Back to age selection" }).last().click();
    await expect(flow).toBeHidden();
});

for (const [mode, words] of [["denied", "Camera access is off. Enable it in Settings, then try again."], ["missing", "Camera unavailable. Please use a phone with a camera."]]) {
    test(`camera ${mode}: iOS's words, no file picker instead, and Back still works`, async ({ page }) => {
        await fakeCamera(page, mode);
        const { flow } = await openUnder13(page);
        await throughNotice(flow);
        await flow.getByRole("button", { name: "Take photo" }).last().click();
        await expect(flow.getByRole("alert")).toHaveText(words);
        await expect(flow.locator('input[type="file"]')).toHaveCount(0);
        await expect(flow.getByRole("button", { name: "Take photo" }).last()).toBeEnabled();
        await flow.getByRole("button", { name: "Back" }).click();
        await titled(flow, /Your child wants/);
    });
}

/** Each screen in turn, with `check(name)` run on it. */
async function everyScreen(page, check) {
    const { flow } = await openUnder13(page, "&u13Photo=parentcode");
    await titled(flow, /Ask your parent/);
    await expect(flow.getByRole("button", { name: "My parent is here" })).toBeEnabled();
    await check("1-ask-your-parent");
    await flow.getByRole("button", { name: "My parent is here" }).click();
    await titled(flow, /Your child wants/);
    await check("2-notice");
    await agree(flow);
    await check("3-photo");
    await flow.getByRole("button", { name: "Take photo" }).last().click();
    await expect(flow.locator('[data-pa-action="shutter"]')).toBeEnabled();
    await check("3b-camera");
    await shoot(flow);
    await check("3c-review");
    await flow.getByRole("button", { name: "Use this photo" }).click();
    await titled(flow, "Parent’s phone number.");
    await check("4-parents-number");
    await flow.getByLabel("Phone number").fill(PARENT);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await titled(flow, "Check your texts.");
    await check("4b-parents-code");
    await flow.getByLabel("Verification code").fill("123456");
    await flow.getByRole("button", { name: "Confirm", exact: true }).click();
    await titled(flow, /Thanks — now take/);
    await sendPhoto(flow);
    await titled(flow, /Approved!/);
    await check("4c-approved");
    await toChildPhone(flow);
    await check("5-your-number");
    await flow.getByLabel("Phone number").fill(PARENT);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await titled(flow, NOT_YOURS);
    await check("5c-same-number");
    await flow.getByRole("button", { name: "Use a different number" }).click();
    await flow.getByLabel("Phone number").fill(CHILD);
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await titled(flow, "Enter the code we sent you");
    await check("5b-your-code");
    await flow.getByLabel("Verification code").fill("123456");
    await flow.getByRole("button", { name: "Verify Code" }).click();
    await page.locator("#signupDialog").getByRole("button", { name: "Back", exact: true }).click();
    await flow.getByLabel("Phone number").fill("4155550177");
    await flow.getByRole("button", { name: "Text me a code" }).click();
    await expect(flow.getByRole("button", { name: "My parent is here" })).toBeEnabled();
    await check("5d-another-number");

    // The last step is only there when no parent's number was confirmed: a new sign-up, with a clear photo.
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    const { dialog } = await approve(page);
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await schoolAndGrade(dialog);
    await nameAndPasskey(dialog);
    await titled(flow, "Want to see their account?");
    await check("6-see-their-account");
    await flow.getByLabel("Phone number").fill(PARENT);
    await flow.getByRole("button", { name: "Add my number" }).click();
    await titled(flow, "Check your texts.");
    await check("6b-their-code");
}

/** What is wrong with the screen in front: sideways scrolling, a button off it, small or unnamed controls, words cut off. */
function screenProblems() {
    const dialog = document.querySelector("#parentApprovalDialog");
    const problems = [];
    const root = document.scrollingElement;
    if (root.scrollWidth > innerWidth) problems.push(`page scrolls sideways: ${root.scrollWidth} > ${innerWidth}`);
    const body = dialog.querySelector("[data-pa-body]");
    if (body.scrollWidth > body.clientWidth + 1) problems.push(`the screen scrolls sideways: ${body.scrollWidth} > ${body.clientWidth}`);
    const name = (element) => (element.getAttribute("aria-label") || element.labels?.[0]?.textContent || element.textContent || "").trim();
    for (const element of dialog.querySelectorAll("button, input, a")) {
        const box = element.getBoundingClientRect();
        if (!box.width) continue;
        const target = element.type === "checkbox" ? element.closest("label").getBoundingClientRect() : box;
        if (!name(element)) problems.push(`no name: ${element.outerHTML.slice(0, 80)}`);
        if (element.tagName !== "A" && target.height < 43.5) problems.push(`small: ${name(element)} ${Math.round(target.height)}px`);
        if (box.left < -0.5 || box.right > innerWidth + 0.5) problems.push(`off the side: ${name(element)}`);
        if (element.matches("#parentApprovalPhone, #parentApprovalCode") && getComputedStyle(element).fontSize !== getComputedStyle(root).fontSize) problems.push(`doesn't grow with larger text: ${name(element)}`);
        if (element.tagName === "BUTTON" && element.scrollWidth > element.clientWidth + 1) problems.push(`cut off: ${name(element)}`);
    }
    for (const button of dialog.querySelectorAll("[data-pa-actions] button")) {
        const box = button.getBoundingClientRect();
        if (box.top < 0 || box.bottom > innerHeight + 0.5) problems.push(`off the screen: ${name(button)}`);
    }
    const title = dialog.querySelector("#parentApprovalTitle");
    if (!title?.textContent.trim() || dialog.getAttribute("aria-labelledby") !== title.id) problems.push("the screen has no name");
    // Words on the screen's own ground, or on their card or button, at 4.5 to 1.
    const channel = (value) => { const part = value / 255; return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4; };
    const luminance = ([red, green, blue]) => 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
    const parse = (color) => (color.match(/[\d.]+/g) || []).map(Number);
    for (const element of dialog.querySelectorAll("h2, p, strong, small, label > span, a, button")) {
        if (!element.textContent.trim() || !element.getBoundingClientRect().width || element.disabled || element.classList.contains("visually-hidden")) continue;
        let ground = element;
        while (ground && (parse(getComputedStyle(ground).backgroundColor)[3] ?? 1) < 1) ground = ground.parentElement;
        if (!ground) continue;
        const [one, two] = [luminance(parse(getComputedStyle(element).color)), luminance(parse(getComputedStyle(ground).backgroundColor))].sort((a, b) => b - a);
        const ratio = (one + 0.05) / (two + 0.05);
        const large = parseFloat(getComputedStyle(element).fontSize) >= 24;
        if (ratio < (large ? 3 : 4.5)) problems.push(`faint: ${element.textContent.trim().slice(0, 40)} ${ratio.toFixed(2)}`);
    }
    return problems;
}

for (const { name, width, height, colorScheme = "light", text = 1 } of [
    { name: "320 wide", width: 320, height: 568 },
    { name: "360 wide, dark", width: 360, height: 640, colorScheme: "dark" },
    { name: "390 wide", width: 390, height: 844 },
    { name: "390 wide, dark", width: 390, height: 844, colorScheme: "dark" },
    { name: "390 wide, larger text", width: 390, height: 844, text: 1.5 },
    { name: "a computer", width: 1280, height: 800 },
    { name: "a computer, dark", width: 1280, height: 800, colorScheme: "dark" },
]) {
    test(`every screen fits and reads: ${name}`, async ({ page }) => {
        test.slow();
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        await page.setViewportSize({ width, height });
        await fakeCamera(page);
        if (text !== 1) await page.addInitScript((scale) => addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${scale * 100}%`; }), text);
        const problems = {};
        await everyScreen(page, async (screen) => {
            const found = await page.evaluate(screenProblems);
            if (found.length) problems[screen] = found;
            await page.evaluate(() => document.fonts.ready);
            await page.screenshot({ path: `artifacts/under13/${width}-${colorScheme}${text === 1 ? "" : "-large"}/${screen}.png` });
        });
        expect(problems).toEqual({});
    });
}

// With both switches on: app.js served with its constant on, and a mocked server.
const SWITCH = "const UNDER_13_WEB_SIGNUP = false;";

async function builtOn(page, { offered = true, server = {} } = {}) {
    const requests = [];
    await page.addInitScript(() => {
        class TestPublicKeyCredential {}
        Object.defineProperty(window, "PublicKeyCredential", { configurable: true, value: TestPublicKeyCredential });
        const bytes = (...values) => Uint8Array.from(values).buffer;
        const credential = { rawId: bytes(1, 2, 3, 4), response: { attestationObject: bytes(11, 12), clientDataJSON: bytes(13, 14), getPublicKey: () => bytes(15, 16) } };
        Object.defineProperty(Navigator.prototype, "credentials", { configurable: true, get: () => ({ create: async () => credential, get: async () => credential }) });
        let checks = 0;
        window.turnstile = { render(_slot, options) { setTimeout(() => options.callback(`token-${checks += 1}`), 0); return "widget-1"; }, getResponse: () => "", reset() {}, remove() {} };
    });
    await page.route("**/app/app.js*", (route) => {
        const source = moduleText("app.js");
        expect(source).toContain(SWITCH);
        return route.fulfill({ contentType: "text/javascript", body: source.replace(SWITCH, SWITCH.replace("false", "true")) });
    });
    await page.route("**/api/v1/**", (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname.replace(/^.*\/api\/v1/, "");
        const headers = request.headers();
        let body = null;
        if (headers["content-type"] === "application/json") try { body = request.postDataJSON(); } catch { body = null; }
        requests.push({ method: request.method(), path, body, token: headers["x-parent-approval-token"], check: body?.turnstile_token || headers["x-turnstile-token"] });
        const json = (payload, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(payload) });
        const answer = server[path]?.(body, requests);
        if (answer) return json(...answer);
        const session = { attempts_remaining: 4, resend_available_at: new Date(Date.now() + 60_000).toISOString() };
        const status = { id: "1", status: "approved", reason: null, monitoring: false, photo_deleted: true, expires_at: null };
        if (path === "/auth/session") return route.fulfill({ status: 401, headers: { "WWW-Authenticate": "Bearer", "Access-Control-Expose-Headers": "WWW-Authenticate" }, contentType: "application/json", body: '{"detail":"Authentication required"}' });
        if (path === "/config") return json({ turnstile_site_key: "public-site-key", enable_sms_opt_in_prompt: true, web_under_13_signup_enabled: offered });
        if (path === "/parent-approvals/policy") return json({ version: "test-notice", account: "A", sharing: "S", choices: "C", statement: "I'm their parent or guardian, and I agree.", enabled: true, web_signup_enabled: true });
        if (path === "/parent-approvals/request") return json({ ...status, status: "draft" });
        if (path === "/parent-approvals/photo") return json({ ...status, check: "passed", needs_parent_code: false });
        if (path === "/parent-approvals/status") return json(status);
        if (/^\/parent-approvals\/(child-phone|parent-view)\/request$/.test(path)) return json(session);
        if (/^\/parent-approvals\/(child-phone|parent-view)\/confirm$/.test(path)) return json(status);
        if (path === "/highschools/nearby") return json({ schools: [{ id: 501, name: "Ridgeview High School", city: "Los Angeles", state: "CA", min_grade: 9, max_grade: 12 }] });
        if (path === "/highschools/501/kind") return json({ school_id: 501, is_college: false });
        if (path === "/users/phone-check") return json({ exists: false, vote_count: 2 });
        if (path.startsWith("/users/username-available/")) return json({ available: true, username: "sam_r" });
        if (path === "/auth/passkey/signup/challenge") return json({ challenge: "AQIDBA==", userId: "11111111-1111-4111-8111-111111111111", userName: "sam_r", rpId: "localhost", rpName: "Valid" });
        return json({ detail: "not mocked" }, 404);
    });
    await page.goto("/app/?signin=1");
    await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: "Cancel" }).click();
    const dialog = page.locator("#signupDialog");
    await expect(dialog.getByRole("button", { name: "Get Started!" })).toBeVisible();
    return { requests, dialog, flow: page.locator("#parentApprovalDialog") };
}

async function schoolByZip(dialog) {
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByLabel("ZIP code").fill("90210");
    await dialog.getByRole("option", { name: /Ridgeview High School/ }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("radio", { name: "Freshman" }).click();
    await dialog.getByRole("button", { name: "Continue" }).click();
}

test.describe("with the switch on", () => {
    // The service worker fetches app.js itself: a reload would get the real one, with its switch off.
    test.use({ serviceWorkers: "block" });

    test("a web app with its switch on still offers nothing until the server does", async ({ page }) => {
        test.skip(BUNDLED, "the bundle has no switch to turn");
        const { requests, dialog } = await builtOn(page, { offered: false });
        await expect.poll(() => requests.some(({ path }) => path === "/config")).toBe(true);
        await page.waitForLoadState("networkidle");
        await expect(dialog.locator('[data-signup-age="12"]')).toHaveCount(0);
        expect(requests.filter(({ path }) => path.startsWith("/parent-approvals"))).toEqual([]);
    });

    test("both switches on: a bot check on the request, the photo and each code, and one approval all the way to the account", async ({ page }) => {
        test.skip(BUNDLED, "the bundle has no switch to turn");
        await fakeCamera(page);
        const id = "11111111-1111-4111-8111-111111111111";
        const { requests, dialog, flow } = await builtOn(page, { server: { "/auth/passkey/signup/complete": () => [{ user: { id }, profile: {} }] } });
        await chooseUnder13(page);
        await titled(flow, /Ask your parent/);
        await throughNotice(flow);
        await sendPhoto(flow);
        await toChildPhone(flow);
        await confirmChild(flow);
        await schoolByZip(dialog);
        await nameAndPasskey(dialog);
        await titled(flow, "Want to see their account?");
        await flow.getByLabel("Phone number").fill(PARENT);
        await flow.getByRole("button", { name: "Add my number" }).click();
        await flow.getByLabel("Verification code").fill("123456");
        await flow.getByRole("button", { name: "Confirm my number" }).click();
        await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();

        const approval = requests.filter(({ path }) => path.startsWith("/parent-approvals"));
        expect(approval.map(({ path }) => path.replace("/parent-approvals/", ""))).toEqual(["policy", "request", "photo", "child-phone/request", "child-phone/confirm", "parent-view/request", "parent-view/confirm"]);
        // One use each, never shared between requests.
        expect(approval.filter(({ check }) => check).map(({ path, check }) => [path.replace("/parent-approvals/", ""), check])).toEqual([["request", "token-1"], ["photo", "token-2"], ["child-phone/request", "token-3"], ["parent-view/request", "token-4"]]);
        const [token, ...others] = new Set(approval.slice(1).map((request) => request.token));
        expect(token).toMatch(/^pa_[0-9a-f]{64}$/);
        expect(others).toEqual([]);
        // Nothing about the child's school, name or number before the approval, and no code from sign-up's own step.
        const paths = requests.map(({ path }) => path);
        const approved = paths.indexOf("/parent-approvals/photo");
        expect(paths.slice(0, approved).filter((path) => /^\/(highschools|users|auth\/phone)/.test(path))).toEqual([]);
        expect(paths.filter((path) => path.startsWith("/auth/phone"))).toEqual([]);
        const { body } = requests.find(({ path }) => path === "/auth/passkey/signup/complete");
        expect(body.phoneNumber).toBe(CHILD);
        expect(body.profile).toMatchObject({ parental_approval_token: token, date_of_birth: `${year - 12}-01-01T00:00:00Z` });
        // Never asked, so never answered.
        expect(body).not.toHaveProperty("smsOptedIn");
        expect(body).not.toHaveProperty("smsOptInRespondedAt");
    });

    test("both switches on: past the grade a reload keeps sign-up's own draft, and the approval with it", async ({ page }) => {
        test.skip(BUNDLED, "the bundle has no switch to turn");
        await fakeCamera(page);
        const { requests, dialog, flow } = await builtOn(page, { server: { "/auth/passkey/signup/complete": () => [{ user: { id: "11111111-1111-4111-8111-111111111111" }, profile: {} }] } });
        await chooseUnder13(page);
        await throughNotice(flow);
        await sendPhoto(flow);
        await toChildPhone(flow);
        await confirmChild(flow);
        await schoolByZip(dialog);
        await dialog.getByLabel("First name").fill("Sam");
        await dialog.getByRole("button", { name: "Continue" }).click();
        await page.reload();
        await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: "Cancel" }).click();
        await expect(dialog.getByLabel("Last name")).toBeVisible();
        await expect(flow).toHaveCount(0);
        await dialog.getByRole("button", { name: "Back", exact: true }).click();
        await expect(dialog.getByLabel("First name")).toHaveValue("Sam");
        // Back past the grade skips the number: it was confirmed with the approval.
        await dialog.getByRole("button", { name: "Back", exact: true }).click();
        await expect(dialog.getByRole("radio", { name: "Freshman" })).toHaveAttribute("aria-checked", "true");
        await dialog.getByRole("button", { name: "Continue" }).click();
        await nameAndPasskey(dialog);
        await titled(flow, "Want to see their account?");
        await flow.getByRole("button", { name: "Skip" }).click();
        await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();
        const { body } = requests.find(({ path }) => path === "/auth/passkey/signup/complete");
        const { token } = requests.find(({ path }) => path === "/parent-approvals/photo");
        expect(body.profile.parental_approval_token).toBe(token);
        expect(body.phoneNumber).toBe(CHILD);
    });

    test("both numbers confirmed already: no code is asked for, and none is said to be coming", async ({ page }) => {
        test.skip(BUNDLED, "the bundle has no switch to turn");
        await fakeCamera(page);
        const already = () => [{ status: "approved", is_approved: true }];
        const { requests, dialog, flow } = await builtOn(page, { server: {
            "/parent-approvals/child-phone/request": already, "/parent-approvals/parent-view/request": already,
            "/auth/passkey/signup/complete": () => [{ user: { id: "11111111-1111-4111-8111-111111111111" }, profile: {} }],
        } });
        const titles = () => page.evaluate(() => window.__titles);
        await page.evaluate(() => {
            window.__titles = [];
            new MutationObserver(() => {
                const title = document.querySelector("#parentApprovalDialog[open] #parentApprovalTitle")?.textContent;
                if (title && window.__titles.at(-1) !== title) window.__titles.push(title);
            }).observe(document.body, { subtree: true, childList: true, characterData: true });
        });
        await chooseUnder13(page);
        await throughNotice(flow);
        await sendPhoto(flow);
        await toChildPhone(flow);
        await flow.getByLabel("Phone number").fill(CHILD);
        await flow.getByRole("button", { name: "Text me a code" }).click();
        await expect(flow).toBeHidden();
        expect(requests.filter(({ path }) => path === "/users/phone-check")).toHaveLength(1);
        await schoolByZip(dialog);
        await nameAndPasskey(dialog);
        await titled(flow, "Want to see their account?");
        await flow.getByLabel("Phone number").fill(PARENT);
        await flow.getByRole("button", { name: "Add my number" }).click();
        await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();
        expect(requests.filter(({ path }) => path.endsWith("/confirm"))).toEqual([]);
        const seen = await titles();
        expect(seen).toContain("Your phone number");
        expect(seen.filter((title) => /code|texts/i.test(title))).toEqual([]);
        expect(requests.find(({ path }) => path === "/auth/passkey/signup/complete").body.phoneNumber).toBe(CHILD);
    });

    test("the account is refused though the approval reads as good: why, and a parent can approve again", async ({ page }) => {
        test.skip(BUNDLED, "the bundle has no switch to turn");
        await fakeCamera(page);
        const { requests, dialog, flow } = await builtOn(page, { server: {
            "/auth/passkey/signup/complete": () => [{ detail: "Parent approval is required for this signup" }, 400],
        } });
        await chooseUnder13(page);
        await throughNotice(flow);
        await sendPhoto(flow);
        await toChildPhone(flow);
        await confirmChild(flow);
        await schoolByZip(dialog);
        await nameAndPasskey(dialog);
        await expect(flow.getByRole("alert")).toHaveText("Parent approval is required for this signup");
        await flow.getByRole("button", { name: "My parent is here" }).click();
        await titled(flow, /Your child wants/);
        expect(requests.filter(({ path }) => path === "/parent-approvals/cancel")).toHaveLength(1);
    });

    for (const [name, refusal, title] of [
        ["the approval ended", [{ detail: "Parent approval is required for this signup" }, 400], /We couldn’t accept/],
        ["the number is the parent's", [{ detail: "Use your own phone number, not your parent's." }, 400], NOT_YOURS],
        ["the number has no code", [{ detail: "Verify this phone number by SMS before creating an account." }, 428], "Your phone number"],
    ]) {
        test(`the account is refused because ${name}: back to the screen that can fix it`, async ({ page }) => {
            test.skip(BUNDLED, "the bundle has no switch to turn");
            await fakeCamera(page);
            let over = false;
            const { dialog, flow } = await builtOn(page, { server: {
                "/auth/passkey/signup/complete": () => { over = true; return refusal; },
                "/parent-approvals/status": () => [{ id: "1", status: over && name === "the approval ended" ? "withdrawn" : "approved", reason: null, monitoring: false }],
            } });
            await chooseUnder13(page);
            await throughNotice(flow);
            await sendPhoto(flow);
            await toChildPhone(flow);
            await confirmChild(flow);
            await schoolByZip(dialog);
            await nameAndPasskey(dialog);
            await titled(flow, title);
            if (title !== "Your phone number") return;
            // A new code, and straight back to the passkey.
            await confirmChild(flow);
            await expect(dialog.getByRole("button", { name: "Create passkey" })).toBeVisible();
        });
    }
});
