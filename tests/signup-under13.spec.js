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
const OFFER = "Want to see their account?";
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

/** The phone is handed back: on to sign-up's own steps. */
async function handBack(dialog, flow) {
    await titled(flow, /Approved!/);
    await flow.getByRole("button", { name: "I’m the kid, let’s go" }).click();
    await expect(flow).toBeHidden();
}

/** Every screen up to sign-up's contacts, approved by the first photo. */
async function approve(page, query = "") {
    const { dialog, flow } = await openUnder13(page, query);
    await throughNotice(flow);
    await sendPhoto(flow);
    await handBack(dialog, flow);
    await expect(dialog.getByRole("heading", { name: "Pick a Couple Friends" })).toBeVisible();
    return { dialog, flow };
}

/** Sign-up's own phone step, in an approved child's words. The demo has no code step. */
async function ownNumber(dialog, number = CHILD) {
    await expect(dialog.getByRole("heading", { name: "Your phone number" })).toBeVisible();
    await expect(dialog.getByText("Use your own number, not your parent's")).toBeVisible();
    await dialog.getByLabel("Phone number").fill(number);
    await dialog.getByRole("button", { name: "Continue" }).click();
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

/** From sign-up's contacts to the account, and the parent's question after it. */
async function toOffer(dialog, flow) {
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await schoolAndGrade(dialog);
    await ownNumber(dialog);
    await nameAndPasskey(dialog);
    await titled(flow, OFFER);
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

test("a clear photo: no number is asked for before it, sign-up goes on as for everyone, and the parent is asked last", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await openUnder13(page);
    await watchAccount(page);
    await titled(flow, /Ask your parent/);
    await expect(flow.getByText("Because you’re under 13, we need your parent or guardian’s permission before you can create an account.")).toBeVisible();
    await expect(flow.getByText("Hand them your phone")).toBeVisible();
    await expect(flow.getByText("We check the photo right away, then delete it.")).toBeVisible();
    await flow.getByRole("button", { name: "My parent is here" }).click();

    // The server's notice, word for word, with the links.
    await expect(flow.getByText("Add your number at the end, and you can read their chats and polls, change what they can do, or delete their account.")).toBeVisible();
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
    await expect(flow.getByText("Now hand the phone back to your child so they can finish signing up with their own phone number.")).toBeVisible();
    await expect(flow.getByText("Approval photo deleted")).toBeVisible();
    await handBack(dialog, flow);

    // Contacts, school, grade, then their own number.
    await expect(dialog.getByRole("heading", { name: "Pick a Couple Friends" })).toBeVisible();
    // Last and optional, with the account made: no way back, and Skip ends it.
    await toOffer(dialog, flow);
    await expect(flow.getByText("Add your number to sign in and read their chats and feed. Optional.")).toBeVisible();
    await expect(flow.getByText("You can’t post, vote or message as your child. They’ll see a parent is linked.")).toBeVisible();
    await expect(flow.getByRole("button", { name: /^Back/ })).toHaveCount(0);
    // No keypad over the question.
    await expect(flow.getByLabel("Phone number")).not.toBeFocused();
    await flow.getByRole("button", { name: "Skip" }).click();
    await expect(flow).toBeHidden();
    await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();

    const profile = await page.evaluate(() => window.__signupProfile);
    expect(profile.date_of_birth).toBe(`${year - 12}-01-01T00:00:00Z`);
    expect(profile.parental_approval_token).toMatch(/^pa_[0-9a-f]{64}$/);
    expect(profile).not.toHaveProperty("major");
    // Nothing of the request is left in this browser.
    expect(await page.evaluate(() => localStorage.getItem("valid:parent-approval"))).toBeNull();
});

test("the last step: a parent adds their own number, never the child's", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await approve(page);
    await toOffer(dialog, flow);
    const number = flow.getByLabel("Phone number");
    const add = flow.getByRole("button", { name: "Add my number" });
    await expect(number).toHaveValue("");
    await expect(add).toBeDisabled();
    await number.pressSequentially("415555012");
    await expect(add).toBeDisabled();
    await number.pressSequentially("3");
    await expect(number).toHaveValue("(415) 555-0123");
    // The child's: said here, before anything is sent, and gone with the next digit.
    await add.click();
    await expect(flow.getByRole("alert")).toHaveText("Use your own number, not your child’s.");
    await titled(flow, OFFER);
    await number.press("End");
    await number.press("Backspace");
    await expect(flow.locator("#parentApprovalError")).toBeHidden();
    await expect(add).toBeDisabled();
    await number.fill(PARENT);
    await add.click();
    await titled(flow, "Check your texts.");
    await expect(flow.getByText("Enter the code sent to your phone.")).toBeVisible();
    await expect(flow.getByText("Attempts remaining: 4")).toBeVisible();
    await expect(flow.getByRole("button", { name: /Resend in \d+s/ })).toBeDisabled();
    const code = flow.getByLabel("Verification code");
    const confirm = flow.getByRole("button", { name: "Confirm my number" });
    await expect(code).toBeFocused();
    await expect(confirm).toBeDisabled();
    // A wrong code, and one that was used, each say so here.
    for (const [typed, words] of [["999999", "Invalid or expired code"], ["111111", "Verification code has expired. Request a new code."]]) {
        await code.fill(typed);
        await confirm.click();
        await expect(flow.getByRole("alert")).toHaveText(words);
        await titled(flow, "Check your texts.");
    }
    // Both ways back to the number, where Skip is; Escape and Android's Back too.
    for (const leave of [() => flow.getByRole("button", { name: "Back" }).click(), () => flow.getByRole("button", { name: "Change phone number" }).click(), () => page.keyboard.press("Escape")]) {
        await leave();
        await titled(flow, OFFER);
        await expect(number).toHaveValue("(415) 555-0188");
        await expect(flow.getByRole("button", { name: "Skip" })).toBeVisible();
        await add.click();
        await titled(flow, "Check your texts.");
    }
    await code.fill("123456");
    await code.press("Enter");
    await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();
});

test("Escape on the last question only means not now", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await approve(page);
    await toOffer(dialog, flow);
    await page.keyboard.press("Escape");
    await expect(flow).toBeHidden();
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

test("a photo that isn't clear: what helps, then another parent, then approved, and no number on the way", async ({ page }) => {
    await fakeCamera(page);
    const { flow } = await openUnder13(page, "&u13Photo=unclear");
    await throughNotice(flow);
    await sendPhoto(flow);
    for (const words of ["We couldn’t see you clearly. Face the light and take off hats or sunglasses.", "Still not working? Ask another parent or guardian to take the photo."]) {
        await expect(flow.getByText(words)).toBeVisible();
        await titled(flow, /A clearer photo/);
        await expect(flow.getByText("The previous photo has been deleted.")).toBeVisible();
        // The retake is the only way on.
        expect(await flow.locator("[data-pa-actions] button").allTextContents()).toEqual(["Retake photo"]);
        await expect(flow.locator("input")).toHaveCount(0);
        await flow.getByRole("button", { name: "Retake photo" }).click();
        await shoot(flow);
        await flow.getByRole("button", { name: "Use this photo" }).click();
        await expect(flow.getByText("Checking your photo…")).toBeVisible();
        await expect(flow.getByText("Checking your photo…")).toBeHidden();
    }
    await titled(flow, /Approved!/);
});

test("the last step when a parent is linked already: the server's words, and Skip", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await approve(page, "&u13Linked=1");
    await toOffer(dialog, flow);
    await flow.getByLabel("Phone number").fill(PARENT);
    await flow.getByRole("button", { name: "Add my number" }).click();
    await expect(flow.getByRole("alert")).toHaveText("A parent is already linked to this account");
    await flow.getByRole("button", { name: "Skip" }).click();
    await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();
});

test("Back works on every screen, to the age step and forward again without starting over", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await openUnder13(page, "&u13Photo=retake");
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
    await titled(flow, /A clearer photo/);
    // Escape and Android's Back are Back too.
    await page.keyboard.press("Escape");
    await titled(flow, /One quick/);
    await sendPhoto(flow);
    await titled(flow, /Approved!/);
    await back();
    // Off the flow and into it again: the approval is still there.
    await expect(flow).toBeHidden();
    await expect(dialog.locator("#signupAgeValue")).toHaveText("How old are you?");
    await chooseUnder13(page);
    await handBack(dialog, flow);
    // From sign-up's first step: the age, still picked, and the approval once more.
    const signupBack = dialog.getByRole("button", { name: "Back", exact: true });
    await signupBack.click();
    await expect(dialog.locator("#signupAgeValue")).toHaveText("< 13");
    await dialog.getByRole("button", { name: "Get Started!" }).click();
    await handBack(dialog, flow);
    // And through sign-up's own steps, as for everyone.
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await schoolAndGrade(dialog);
    await ownNumber(dialog);
    await expect(dialog.getByLabel("First name")).toBeVisible();
    await signupBack.click();
    await expect(dialog.getByRole("heading", { name: "Your phone number" })).toBeVisible();
    await expect(dialog.getByLabel("Phone number")).toHaveValue("(415) 555-0123");
    await signupBack.click();
    await expect(dialog.getByRole("radio", { name: "Freshman" })).toHaveAttribute("aria-checked", "true");
});

test("a reload comes back to the request at every step, and never ends in a blank page", async ({ page }) => {
    await fakeCamera(page);
    const { dialog, flow } = await openUnder13(page, "&u13Photo=retake");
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
    await titled(flow, /A clearer photo/);
    await page.reload();
    await titled(flow, /One quick/);
    await sendPhoto(flow);
    await flow.getByRole("button", { name: "Retake photo" }).click();
    await shoot(flow);
    await flow.getByRole("button", { name: "Use this photo" }).click();
    await titled(flow, /Approved!/);
    await page.reload();
    await handBack(dialog, flow);
    // Before the child's number: the approval again, then sign-up from its first step.
    await dialog.getByRole("button", { name: "Choose Friends" }).click();
    await expect(dialog.getByPlaceholder("School, city, or ZIP")).toBeVisible();
    await page.reload();
    await handBack(dialog, flow);
    await toOffer(dialog, flow);
    // After the account nothing is left to come back to: the question isn't asked again.
    await page.reload();
    await expect(page.locator("#parentApprovalDialog")).toHaveCount(0);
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
    const { dialog, flow } = await openUnder13(page, "&u13Photo=unclear");
    await titled(flow, /Ask your parent/);
    await expect(flow.getByRole("button", { name: "My parent is here" })).toBeEnabled();
    await check("02-ask-your-parent");
    await flow.getByRole("button", { name: "My parent is here" }).click();
    await titled(flow, /Your child wants/);
    await check("03-notice");
    await flow.getByLabel("I'm their parent or guardian, and I agree.").check();
    await check("04-notice-agreed");
    await flow.getByRole("button", { name: "Agree & continue" }).click();
    await titled(flow, /One quick/);
    await check("05-photo");
    await flow.getByRole("button", { name: "Take photo" }).last().click();
    await expect(flow.locator('[data-pa-action="shutter"]')).toBeEnabled();
    await check("05b-camera");
    for (const screen of ["07-not-clear", "08-still-not-clear"]) {
        await shoot(flow);
        if (screen === "07-not-clear") await check("06-review");
        await flow.getByRole("button", { name: "Use this photo" }).click();
        await expect(flow.getByText("Checking your photo…")).toBeVisible();
        await titled(flow, /A clearer photo/);
        await check(screen);
        await flow.getByRole("button", { name: "Retake photo" }).click();
    }
    await shoot(flow);
    await flow.getByRole("button", { name: "Use this photo" }).click();
    await titled(flow, /Approved!/);
    await check("09-approved");
    await handBack(dialog, flow);
    await toOffer(dialog, flow);
    await check("16-see-their-account");
    await flow.getByLabel("Phone number").fill(CHILD);
    await flow.getByRole("button", { name: "Add my number" }).click();
    await expect(flow.getByRole("alert")).toBeVisible();
    await check("17-the-childs-number");
    await flow.getByLabel("Phone number").fill(PARENT);
    await flow.getByRole("button", { name: "Add my number" }).click();
    await titled(flow, "Check your texts.");
    await check("17b-their-code");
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
    const error = dialog.querySelector("#parentApprovalError:not([hidden])")?.getBoundingClientRect();
    if (error && (error.top < body.getBoundingClientRect().top - 0.5 || error.bottom > body.getBoundingClientRect().bottom + 0.5)) problems.push("what went wrong is out of sight");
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
        if (path === "/parent-approvals/policy") return json({ version: "test-notice", account: "A", sharing: "S", choices: "C", statement: "I'm their parent or guardian, and I agree.", enabled: true, web_signup_enabled: true, parent_view_last: true });
        if (path === "/parent-approvals/request") return json({ ...status, status: "draft" });
        if (path === "/parent-approvals/photo") return json({ ...status, check: "passed", needs_parent_code: false });
        if (path === "/parent-approvals/status") return json(status);
        if (path === "/parent-approvals/parent-view/request" || path === "/auth/phone/request/web") return json(session);
        if (path === "/parent-approvals/parent-view/confirm") return json(status);
        if (path === "/auth/phone/confirm") return json({ ...session, is_approved: true });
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

/** From the hand-over to sign-up's last step: school, their own number with its code, and the rest. */
async function signUp(dialog, flow) {
    await handBack(dialog, flow);
    await schoolByZip(dialog);
    await ownNumber(dialog);
    await dialog.getByLabel("Verification code").fill("123456");
    await dialog.getByRole("button", { name: "Verify Code" }).click();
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

    const ACCOUNT = { "/auth/passkey/signup/complete": () => [{ user: { id: "11111111-1111-4111-8111-111111111111" }, profile: {} }] };

    test("both switches on: a bot check on the request, the photo and the code, and one approval all the way to the account", async ({ page }) => {
        test.skip(BUNDLED, "the bundle has no switch to turn");
        await fakeCamera(page);
        const { requests, dialog, flow } = await builtOn(page, { server: ACCOUNT });
        await chooseUnder13(page);
        await titled(flow, /Ask your parent/);
        await throughNotice(flow);
        await sendPhoto(flow);
        await signUp(dialog, flow);
        await nameAndPasskey(dialog);
        await titled(flow, OFFER);
        await flow.getByLabel("Phone number").fill(PARENT);
        await flow.getByRole("button", { name: "Add my number" }).click();
        await flow.getByLabel("Verification code").fill("654321");
        await flow.getByRole("button", { name: "Confirm my number" }).click();
        await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();

        const approval = requests.filter(({ path }) => path.startsWith("/parent-approvals"));
        const short = ({ path }) => path.replace("/parent-approvals/", "");
        expect(approval.map(short)).toEqual(["policy", "request", "photo", "parent-view/request", "parent-view/confirm"]);
        // One use each, never shared between requests.
        const checked = requests.filter(({ check }) => check);
        expect(checked.map(short)).toEqual(["request", "photo", "/auth/phone/request/web", "parent-view/request"]);
        expect(new Set(checked.map(({ check }) => check)).size).toBe(checked.length);
        const [token, ...others] = new Set(approval.slice(1).map((request) => request.token));
        expect(token).toMatch(/^pa_[0-9a-f]{64}$/);
        expect(others).toEqual([]);
        // Nothing about the child's school, name or number before the approval.
        const paths = requests.map(({ path }) => path);
        expect(paths.slice(0, paths.indexOf("/parent-approvals/photo")).filter((path) => /^\/(highschools|users|auth\/phone)/.test(path))).toEqual([]);
        // The parent's number only once the account is made.
        expect(paths.indexOf("/parent-approvals/parent-view/request")).toBeGreaterThan(paths.indexOf("/auth/passkey/signup/complete"));
        expect(approval.at(-1).body).toEqual({ phone_number: PARENT, code: "654321" });
        const { body } = requests.find(({ path }) => path === "/auth/passkey/signup/complete");
        expect(body.phoneNumber).toBe(CHILD);
        expect(body.profile).toMatchObject({ parental_approval_token: token, date_of_birth: `${year - 12}-01-01T00:00:00Z` });
    });

    test("both switches on: past the grade a reload keeps sign-up's own draft, and the approval with it", async ({ page }) => {
        test.skip(BUNDLED, "the bundle has no switch to turn");
        await fakeCamera(page);
        const { requests, dialog, flow } = await builtOn(page, { server: ACCOUNT });
        await chooseUnder13(page);
        await throughNotice(flow);
        await sendPhoto(flow);
        await signUp(dialog, flow);
        await dialog.getByLabel("First name").fill("Sam");
        await dialog.getByRole("button", { name: "Continue" }).click();
        await page.reload();
        await page.getByRole("dialog", { name: "Welcome Back" }).getByRole("button", { name: "Cancel" }).click();
        await expect(dialog.getByLabel("Last name")).toBeVisible();
        await expect(flow).toHaveCount(0);
        const back = dialog.getByRole("button", { name: "Back", exact: true });
        await back.click();
        await expect(dialog.getByLabel("First name")).toHaveValue("Sam");
        await back.click();
        await expect(dialog.getByRole("heading", { name: "Your phone number" })).toBeVisible();
        await dialog.getByRole("button", { name: "Continue" }).click();
        await dialog.getByLabel("Verification code").fill("123456");
        await dialog.getByRole("button", { name: "Verify Code" }).click();
        await nameAndPasskey(dialog);
        await titled(flow, OFFER);
        // The child's number is still known after the reload.
        await flow.getByLabel("Phone number").fill(CHILD);
        await flow.getByRole("button", { name: "Add my number" }).click();
        await expect(flow.getByRole("alert")).toHaveText("Use your own number, not your child’s.");
        await flow.getByRole("button", { name: "Skip" }).click();
        await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();
        const { body } = requests.find(({ path }) => path === "/auth/passkey/signup/complete");
        const { token } = requests.find(({ path }) => path === "/parent-approvals/photo");
        expect(body.profile.parental_approval_token).toBe(token);
        expect(requests.filter(({ path }) => path.startsWith("/parent-approvals/parent-view"))).toEqual([]);
    });

    test("a parent's number confirmed before: no code is said to be coming", async ({ page }) => {
        test.skip(BUNDLED, "the bundle has no switch to turn");
        await fakeCamera(page);
        const { requests, dialog, flow } = await builtOn(page, { server: { ...ACCOUNT, "/parent-approvals/parent-view/request": () => [{ status: "approved", is_approved: true }] } });
        await chooseUnder13(page);
        await throughNotice(flow);
        await sendPhoto(flow);
        await signUp(dialog, flow);
        await nameAndPasskey(dialog);
        await titled(flow, OFFER);
        await flow.getByLabel("Phone number").fill(PARENT);
        await flow.getByRole("button", { name: "Add my number" }).click();
        await expect(dialog.getByRole("heading", { name: "Welcome to Valid!" })).toBeVisible();
        await expect(flow).toBeHidden();
        expect(requests.filter(({ path }) => path.endsWith("/parent-view/confirm"))).toEqual([]);
    });

    test("a server with another order offers nothing past the first screen", async ({ page }) => {
        test.skip(BUNDLED, "the bundle has no switch to turn");
        await fakeCamera(page);
        const { requests, flow } = await builtOn(page, { server: { "/parent-approvals/policy": () => [{ version: "test-notice", account: "A", sharing: "S", choices: "C", statement: "I agree.", enabled: true, web_signup_enabled: true, parent_view_last: false }] } });
        await chooseUnder13(page);
        await expect(flow.getByText("Parent approval isn’t available yet. Please try again when it’s available.")).toBeVisible();
        await expect(flow.getByRole("button", { name: "My parent is here" })).toBeDisabled();
        expect(requests.filter(({ method, path }) => method === "POST" && path.startsWith("/parent-approvals"))).toEqual([]);
    });

    for (const [state, status, title] of [
        ["ran out", () => [{ id: "1", status: "expired", reason: null }], /We couldn’t accept/],
        ["was deleted", () => [{ detail: "Approval request not found" }, 400], /We couldn’t accept/],
        ["still reads as good", () => [{ id: "1", status: "approved", reason: null }], /Approved!/],
    ]) {
        test(`the account is refused for its approval, which ${state}: the parent's screens, over the step sign-up is on`, async ({ page }) => {
            test.skip(BUNDLED, "the bundle has no switch to turn");
            await fakeCamera(page);
            let refused = 0;
            const { dialog, flow } = await builtOn(page, { server: {
                "/auth/passkey/signup/complete": () => { refused += 1; return [{ detail: "Parent approval is required for this signup" }, 400]; },
                "/parent-approvals/status": status,
            } });
            await chooseUnder13(page);
            await throughNotice(flow);
            await sendPhoto(flow);
            await signUp(dialog, flow);
            await nameAndPasskey(dialog);
            await titled(flow, title);
            expect(refused).toBe(1);
            if (state === "still reads as good") {
                await handBack(dialog, flow);
                await expect(dialog.getByRole("button", { name: "Create passkey" })).toBeVisible();
                return;
            }
            expect(await page.evaluate(() => localStorage.getItem("valid:parent-approval"))).toBeNull();
            await flow.getByRole("button", { name: "Back to age selection" }).last().click();
            await expect(flow).toBeHidden();
            await expect(dialog.locator("#signupAgeValue")).toHaveText("How old are you?");
            await chooseUnder13(page);
            await titled(flow, /Ask your parent/);
        });
    }
});
