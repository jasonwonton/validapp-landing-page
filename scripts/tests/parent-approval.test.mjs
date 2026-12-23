import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
    confirmParentCode, fetchApprovalStatus, fetchPolicy, requestParentCode, startApproval, uploadApprovalPhoto,
} from "../../app/signup/parent-approval/api.js";
import {
    COPY, UNDER_THIRTEEN_AGE, errorMessage, isExpiredRefusal, isParentsNumber, newApprovalToken, noticeCards,
    phoneDigits, photoOutcome, stepForStatus, uploadSize,
} from "../../app/signup/parent-approval/model.js";

const appSource = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");

test("the under-13 web switch ships OFF, and only the localhost demo can turn it on", () => {
    assert.match(appSource, /^const UNDER_13_WEB_SIGNUP = false;$/m);
    const line = appSource.split("\n").find((text) => text.includes("const under13SignupOn"));
    assert.ok(line, "the switch is read in one place");
    assert.match(line, /UNDER_13_WEB_SIGNUP \|\| \(demoMode && /);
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

test("photo answers lead where iOS goes", () => {
    assert.equal(photoOutcome({ check: "passed", status: "approved" }), "status");
    assert.equal(photoOutcome({ check: "retake", needs_parent_code: false }), "retake");
    assert.equal(photoOutcome({ check: "retake", needs_parent_code: true }), "parentCode");
    assert.equal(photoOutcome({ status: "approved" }), "status");
    assert.equal(stepForStatus("approved"), "approved");
    assert.equal(stepForStatus("needs_photo"), "needsPhoto");
    for (const status of ["declined", "withdrawn", "expired"]) assert.equal(stepForStatus(status), "declined");
    assert.equal(stepForStatus("draft"), "photo");
    assert.equal(stepForStatus("pending"), "pending");
});

test("the child's own number is never the approving parent's", () => {
    assert.equal(isParentsNumber("(415) 555-0123", "4155550123"), true);
    assert.equal(isParentsNumber("+1 415 555 0123", "4155550123"), true);
    assert.equal(isParentsNumber("4155550124", "4155550123"), false);
    assert.equal(isParentsNumber("4155550123", null), false);
    assert.equal(phoneDigits("1 (415) 555-0123"), "4155550123");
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
    assert.equal(isExpiredRefusal({ status: 400, detail: "This approval request has expired. Please start again." }), true);
    assert.equal(isExpiredRefusal({ status: 400, detail: "Invalid or expired code" }), false);
    assert.equal(isExpiredRefusal({ status: 429, detail: "expired" }), false);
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
    assert.equal(COPY.childNumberMessage, "Use your own phone number, not your parent's.");
    assert.equal(COPY.childPhoneHint, "Use your own number, not your parent's");
    assert.equal(COPY.secondsBody, "We check the photo right away, then delete it.");
    for (const value of Object.values(COPY)) if (typeof value === "string") assert.doesNotMatch(value, /\bAI\b|Claude|Anthropic/);
});

test("api.js sends the capability header and the bodies the server reads", async () => {
    const calls = [];
    const request = async (path, options) => { calls.push({ path, options }); return {}; };
    const token = `pa_${"a".repeat(64)}`;
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" });
    await fetchPolicy(request);
    await startApproval(request, token, { age: 12, deviceInstallationId: "install-1234", noticeVersion: "parent-approval-2026-10-23a" });
    await requestParentCode(request, token, "4155550123");
    await confirmParentCode(request, token, "4155550123", "123456");
    await uploadApprovalPhoto(request, token, jpeg);
    await fetchApprovalStatus(request, token);
    assert.deepEqual(calls.map((call) => [call.options.method || "GET", call.path]), [
        ["GET", "/parent-approvals/policy"], ["POST", "/parent-approvals/request"], ["POST", "/parent-approvals/phone/request"],
        ["POST", "/parent-approvals/phone/confirm"], ["POST", "/parent-approvals/photo"], ["GET", "/parent-approvals/status"],
    ]);
    assert.equal(calls[0].options.headers, undefined);
    for (const call of calls.slice(1)) assert.equal(call.options.headers["X-Parent-Approval-Token"], token);
    assert.deepEqual(JSON.parse(calls[1].options.body), { age: 12, device_installation_id: "install-1234", notice_version: "parent-approval-2026-10-23a", consent: true });
    assert.deepEqual(JSON.parse(calls[2].options.body), { phone_number: "4155550123" });
    assert.deepEqual(JSON.parse(calls[3].options.body), { phone_number: "4155550123", code: "123456" });
    assert.equal(calls[4].options.body, jpeg);
    assert.equal(calls[4].options.headers["Content-Type"], "image/jpeg");
    for (const call of calls) assert.equal(call.options.auth, false);
});

test("the parent's code request carries the bot check's token when there is one", async () => {
    const bodies = [];
    const request = async (path, options) => { bodies.push(JSON.parse(options.body)); return {}; };
    await requestParentCode(request, "pa_x", "4155550123", "one-use-token");
    await requestParentCode(request, "pa_x", "4155550123", null);
    assert.deepEqual(bodies, [{ phone_number: "4155550123", turnstile_token: "one-use-token" }, { phone_number: "4155550123" }]);
});
