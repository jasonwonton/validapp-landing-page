import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
    confirmViewCode, fetchApprovalStatus, fetchPolicy, requestViewCode, startApproval, uploadApprovalPhoto,
} from "../../app/signup/parent-approval/api.js";
import { createDemo } from "../../app/signup/parent-approval/demo.js";
import {
    COPY, UNDER_THIRTEEN_AGE, errorMessage, formatPhone, isOpen, isSettledRefusal, isWholeCode, isWholeNumber,
    newApprovalToken, noticeCards, phoneDigits, previousStep, stepForStatus, uploadSize,
} from "../../app/signup/parent-approval/model.js";
import { createReceipt } from "../../app/signup/parent-approval/receipt.js";

const appSource = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");

test("the under-13 web switch ships OFF, and only the localhost demo can turn it on", () => {
    assert.match(appSource, /^const UNDER_13_WEB_SIGNUP = false;$/m);
    const line = appSource.split("\n").find((text) => text.includes("const under13SignupBuilt"));
    assert.ok(line, "the switch is read in one place");
    assert.match(line, /UNDER_13_WEB_SIGNUP \|\| \(demoMode && /);
    // Even with it on, the server decides whether the row is offered.
    assert.match(appSource, /if \(!under13SignupBuilt \|\| !\(demoMode \|\| state\.config\?\.web_under_13_signup_enabled === true\)\) return;/);
    // The flow is imported in exactly one place, behind that switch.
    const imports = appSource.match(/import\("\.\/signup\/parent-approval\/index\.js"\)/g) || [];
    assert.equal(imports.length, 1);
    assert.doesNotMatch(appSource, /\/parent-approvals\//, "app.js never calls the approval routes itself");
});

test("the approval token is pa_ + 64 hex made on the device", () => {
    const token = newApprovalToken();
    assert.match(token, /^pa_[0-9a-f]{64}$/);
    assert.notEqual(newApprovalToken(), token);
    assert.equal(newApprovalToken((bytes) => bytes.fill(255)), `pa_${"ff".repeat(32)}`);
    assert.equal(UNDER_THIRTEEN_AGE, 12);
});

test("a request's status shows iOS's screen for it", () => {
    assert.equal(stepForStatus("approved"), "approved");
    assert.equal(stepForStatus("needs_photo"), "needsPhoto");
    for (const status of ["declined", "withdrawn", "expired"]) assert.equal(stepForStatus(status), "declined");
    assert.equal(stepForStatus("draft"), "photo");
    assert.equal(stepForStatus("pending"), "pending");
    assert.equal(isSettledRefusal({ status: 409 }), true);
    assert.equal(isSettledRefusal({ status: 429 }), false);
});

test("the web is open only when both switches are, on a server with these screens' order", () => {
    const open = { enabled: true, web_signup_enabled: true, parent_view_last: true };
    assert.equal(isOpen(open), true);
    for (const missing of Object.keys(open)) {
        assert.equal(isOpen({ ...open, [missing]: false }), false);
        assert.equal(isOpen({ ...open, [missing]: undefined }), false);
    }
    assert.equal(isOpen(null), false);
});

test("Back goes one screen back, and off the flow only where a phone changes hands or a request ends", () => {
    for (const [step, before] of Object.entries({ notice: "intro", photo: "notice", needsPhoto: "photo", monitoringCode: "monitoring" })) assert.equal(previousStep(step), before);
    for (const step of ["intro", "loading", "approved", "pending", "declined", "monitoring"]) assert.equal(previousStep(step), null);
});

test("the number goes at ten digits and the code at four", () => {
    assert.deepEqual(["415555012", "4155550123"].map((phone) => isWholeNumber({ phone })), [false, true]);
    assert.deepEqual(["123", "1234", "123456"].map((code) => isWholeCode({ code })), [false, true, true]);
});

test("a phone number is formatted while it is typed", () => {
    assert.equal(phoneDigits("1 (415) 555-0123"), "4155550123");
    assert.deepEqual(["415", "41555", "4155550123", "+1 415 555 0123"].map(formatPhone), ["415", "(415) 55", "(415) 555-0123", "(415) 555-0123"]);
});

test("the browser keeps the request, never a number; anything odd reads as nothing", () => {
    const values = new Map();
    const local = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
    const receipt = createReceipt(() => local);
    const token = newApprovalToken();
    assert.equal(receipt.read(), null);
    receipt.save({ token, age: 12, phone: "4155550188" });
    assert.deepEqual([...values.values()].map((value) => JSON.parse(value)), [{ token, age: 12 }]);
    assert.deepEqual(receipt.read(), { token, age: 12 });
    receipt.forget();
    assert.equal(receipt.read(), null);
    assert.equal(values.size, 0);
    for (const odd of ["{", "null", '{"token":"pa_x","age":12}', JSON.stringify({ token, age: 13 })]) { local.setItem("valid:parent-approval", odd); assert.equal(receipt.read(), null); }
    const blocked = createReceipt(() => { throw new Error("blocked"); });
    blocked.save({ token, age: 12 });
    blocked.forget();
    assert.equal(blocked.read(), null);
});

test("the photo goes up at most 1200 px on its longest side", () => {
    assert.deepEqual(uploadSize(4032, 3024), { width: 1200, height: 900 });
    assert.deepEqual(uploadSize(720, 1280), { width: 675, height: 1200 });
    assert.deepEqual(uploadSize(640, 480), { width: 640, height: 480 });
});

test("refusals read as iOS shows them", () => {
    assert.equal(errorMessage({ status: 0 }), "Unable to reach Valid.");
    assert.equal(errorMessage({ status: 408 }), "Unable to reach Valid.");
    assert.equal(errorMessage({ status: 429, detail: "Too many photos for now. Please wait a bit and try again." }), "Too many photos for now. Please wait a bit and try again.");
    assert.equal(errorMessage({ status: 400, detail: "Invalid or expired code" }), "Invalid or expired code");
    assert.equal(errorMessage({ status: 503, detail: "We couldn't check the photo just now. Please try again." }), "We couldn't check the photo just now. Please try again.");
    assert.equal(errorMessage({ status: 500, detail: "boom" }), "Couldn’t complete this request. Try again.");
    assert.equal(errorMessage({ status: 422, detail: [{ msg: "x" }] }), "Couldn’t complete this request. Try again.");
});

test("the notice cards follow the server's notice, in iOS's order", () => {
    const cards = noticeCards({ account: "A", sharing: "S", connections: "C", privacy: "P", choices: "Ch" });
    assert.deepEqual(cards.map((card) => card.title), ["What we collect", "What they share", "Who they can add", "Your privacy", "Your controls"]);
    assert.deepEqual(noticeCards({ account: "A", sharing: "S", choices: "Ch" }).map((card) => card.title), ["What we collect", "What they share", "Your controls"]);
    assert.deepEqual(noticeCards(null), []);
});

test("copy is iOS's, curly apostrophes included, and never says AI", () => {
    assert.equal(COPY.introSubtitle, "Because you’re under 13, we need your parent or guardian’s permission before you can create an account.");
    assert.equal(COPY.imTheKid, "I’m the kid, let’s go");
    assert.equal(COPY.monitoringTitle, "Want to see\ntheir account?");
    assert.equal(COPY.childNumber, "Use your own number, not your child’s.");
    assert.equal(COPY.secondsBody, "We check the photo right away, then delete it.");
    for (const value of Object.values(COPY)) if (typeof value === "string") assert.doesNotMatch(value, /\bAI\b|Claude|Anthropic/);
});

test("api.js sends the capability header and the bodies the server reads", async () => {
    const calls = [];
    const request = async (path, options) => { calls.push({ path, options }); return {}; };
    const token = `pa_${"a".repeat(64)}`;
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" });
    await fetchPolicy(request);
    await startApproval(request, token, { age: 12, deviceInstallationId: "install-1234", noticeVersion: "parent-approval-2026-10-23a" }, "first-token");
    await uploadApprovalPhoto(request, token, jpeg, "one-use-token");
    await fetchApprovalStatus(request, token);
    await requestViewCode(request, token, "4155550123", "view-token");
    await requestViewCode(request, token, "4155550123", null);
    await confirmViewCode(request, token, "4155550123", "123456");
    assert.deepEqual(calls.map((call) => [call.options.method || "GET", call.path.replace("/parent-approvals/", "")]), [
        ["GET", "policy"], ["POST", "request"], ["POST", "photo"], ["GET", "status"],
        ["POST", "parent-view/request"], ["POST", "parent-view/request"], ["POST", "parent-view/confirm"],
    ]);
    assert.equal(calls[0].options.headers, undefined);
    for (const call of calls.slice(1)) assert.equal(call.options.headers["X-Parent-Approval-Token"], token);
    assert.deepEqual(JSON.parse(calls[1].options.body), { age: 12, device_installation_id: "install-1234", notice_version: "parent-approval-2026-10-23a", consent: true });
    assert.equal(calls[1].options.headers["X-Turnstile-Token"], "first-token");
    assert.equal(calls[2].options.body, jpeg);
    assert.equal(calls[2].options.headers["Content-Type"], "image/jpeg");
    assert.equal(calls[2].options.headers["X-Turnstile-Token"], "one-use-token");
    assert.deepEqual(calls.slice(4).map((call) => JSON.parse(call.options.body)), [
        { phone_number: "4155550123", turnstile_token: "view-token" }, { phone_number: "4155550123" }, { phone_number: "4155550123", code: "123456" },
    ]);
    for (const call of calls) assert.equal(call.options.auth, false);
});

test("a request the server deleted reads as over; any other failure is a failure", async () => {
    const refuse = (status) => async () => { throw Object.assign(new Error("refused"), { status }); };
    assert.deepEqual(await fetchApprovalStatus(refuse(400), "pa_x"), { status: "expired", reason: null });
    await assert.rejects(fetchApprovalStatus(refuse(503), "pa_x"), { status: 503 });
});

test("the demo answers a photo that isn't clear as the server does, and never asks for a code", async () => {
    globalThis.location = { search: "?u13Photo=unclear" };
    globalThis.sessionStorage = { getItem: () => null, setItem() {} };
    const { request } = createDemo();
    const token = newApprovalToken();
    const policy = await fetchPolicy(request);
    assert.equal(isOpen(policy), true);
    assert.equal(policy.choices, "Add your number at the end, and you can read their chats and polls, change what they can do, or delete their account.");
    await startApproval(request, token, { age: 12, deviceInstallationId: "install-1234", noticeVersion: policy.version });
    const answers = [];
    for (let photo = 0; photo < 3; photo += 1) answers.push(await uploadApprovalPhoto(request, token, new Blob(["x"])));
    assert.deepEqual(answers.map(({ check, reason, needs_parent_code: code }) => [check, reason, code]), [
        ["retake", "We couldn’t see you clearly. Face the light and take off hats or sunglasses.", false],
        ["retake", "Still not working? Ask another parent or guardian to take the photo.", false],
        ["passed", null, false],
    ]);
});
