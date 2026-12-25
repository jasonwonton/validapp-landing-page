import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
    cancelApproval, childNumber, fetchApprovalStatus, fetchPolicy, parentNumber, startApproval, uploadApprovalPhoto, viewNumber,
} from "../../app/signup/parent-approval/api.js";
import {
    COPY, UNDER_THIRTEEN_AGE, errorMessage, formatPhone, isOpen, isSameNumberRefusal, isSettledRefusal, newApprovalToken,
    noticeCards, numberRefusal, phoneDigits, photoOutcome, previousStep, statusStepFor, stepForStatus, uploadSize,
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

test("the web is open only when parent approval and the web's own switch both are", () => {
    assert.equal(isOpen({ enabled: true, web_signup_enabled: true }), true);
    for (const policy of [null, {}, { enabled: true }, { enabled: true, web_signup_enabled: false }, { enabled: false, web_signup_enabled: true }]) assert.equal(isOpen(policy), false);
});

test("Back goes one screen back, and off the flow only where a phone changes hands or a request ends", () => {
    const order = { notice: "intro", photo: "notice", needsPhoto: "photo", parentPhone: "photo", parentCode: "parentPhone", childPhone: "approved", childCode: "childPhone", sameNumber: "childPhone", monitoringCode: "monitoring" };
    for (const [step, before] of Object.entries(order)) assert.equal(previousStep(step), before);
    for (const step of ["intro", "loading", "approved", "pending", "declined", "monitoring"]) assert.equal(previousStep(step), null);
});

test("a refused code keeps its own screen while the request is still good for it", () => {
    for (const step of ["childPhone", "childCode", "sameNumber"]) assert.equal(statusStepFor(step), stepForStatus("approved"));
    for (const step of ["notice", "photo", "parentPhone", "parentCode"]) assert.equal(statusStepFor(step), stepForStatus("draft"));
    assert.equal(isSettledRefusal({ status: 409 }), true);
    assert.equal(isSettledRefusal({ status: 429 }), false);
    assert.equal(isSameNumberRefusal({ status: 400, detail: "Use your own phone number, not your parent's." }), true);
    assert.equal(isSameNumberRefusal({ status: 400, detail: "Invalid or expired code" }), false);
    assert.equal(isSameNumberRefusal({ status: 422, detail: [{ msg: "x" }] }), false);
});

test("a number no code can change goes back to its screen; only one of them needs a parent again", () => {
    assert.equal(numberRefusal({ status: 400, detail: "Use the number you confirmed." }), "otherNumber");
    assert.equal(numberRefusal({ status: 400, detail: "A parent is already linked to this account" }), "alreadyLinked");
    for (const other of [{ status: 400, detail: "Verification code has expired. Request a new code." }, { status: 429, detail: "Use the number you confirmed." }, { status: 422, detail: [{ msg: "x" }] }, null]) {
        assert.equal(numberRefusal(other), null);
    }
});

test("a phone number is formatted while it is typed", () => {
    assert.equal(phoneDigits("1 (415) 555-0123"), "4155550123");
    assert.deepEqual(["415", "41555", "4155550123", "+1 415 555 0123"].map(formatPhone), ["415", "(415) 55", "(415) 555-0123", "(415) 555-0123"]);
});

test("the browser keeps the request and, in this tab, the confirmed number; anything odd reads as nothing", () => {
    const memory = () => { const values = new Map(); return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key), values }; };
    const local = memory();
    const session = memory();
    const receipt = createReceipt({ local: () => local, session: () => session });
    const token = newApprovalToken();
    assert.equal(receipt.read(), null);
    receipt.save({ token, age: 12, phone: "4155550188" });
    assert.deepEqual([...local.values.values()].map((value) => JSON.parse(value)), [{ token, age: 12 }]);
    assert.deepEqual(receipt.read(), { token, age: 12, childPhone: null });
    receipt.saveChildPhone(token, "4155550123");
    assert.deepEqual(receipt.read(), { token, age: 12, childPhone: "4155550123" });
    // Another request's number is not this one's.
    receipt.save({ token: newApprovalToken(), age: 12 });
    assert.equal(receipt.read().childPhone, null);
    receipt.forget();
    assert.equal(receipt.read(), null);
    assert.equal(local.values.size + session.values.size, 0);
    for (const odd of ["{", "null", '{"token":"pa_x","age":12}', JSON.stringify({ token, age: 13 })]) { local.setItem("valid:parent-approval", odd); assert.equal(receipt.read(), null); }
    const blocked = createReceipt({ local: () => { throw new Error("blocked"); }, session: () => { throw new Error("blocked"); } });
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
    assert.equal(COPY.parentPhoneSubtitle, "Use your own number, not your child’s. We’ll text a code to confirm it’s you.");
    assert.equal(COPY.childPhoneTitle, "Your phone number");
    assert.equal(COPY.childPhoneSubtitle, "Use your own number, not your parent’s. We’ll text you a code.");
    assert.equal(COPY.sameNumberTitle, "That’s the number we have for your parent.");
    assert.equal(COPY.sameNumberBody, "Ask your parent to approve again with their own phone. Then you can use this number.");
    assert.equal(COPY.differentNumber, "Use a different number");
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
    for (const number of [parentNumber, childNumber, viewNumber]) {
        await number.request(request, token, "4155550123");
        await number.confirm(request, token, "4155550123", "123456");
    }
    await fetchApprovalStatus(request, token);
    await cancelApproval(request, token);
    assert.deepEqual(calls.map((call) => [call.options.method || "GET", call.path.replace("/parent-approvals/", "")]), [
        ["GET", "policy"], ["POST", "request"], ["POST", "photo"], ["POST", "phone/request"], ["POST", "phone/confirm"],
        ["POST", "child-phone/request"], ["POST", "child-phone/confirm"], ["POST", "parent-view/request"], ["POST", "parent-view/confirm"],
        ["GET", "status"], ["POST", "cancel"],
    ]);
    assert.equal(calls[0].options.headers, undefined);
    for (const call of calls.slice(1)) assert.equal(call.options.headers["X-Parent-Approval-Token"], token);
    assert.deepEqual(JSON.parse(calls[1].options.body), { age: 12, device_installation_id: "install-1234", notice_version: "parent-approval-2026-10-23a", consent: true });
    assert.equal(calls[1].options.headers["X-Turnstile-Token"], "first-token");
    assert.equal(calls[2].options.body, jpeg);
    assert.equal(calls[2].options.headers["Content-Type"], "image/jpeg");
    assert.equal(calls[2].options.headers["X-Turnstile-Token"], "one-use-token");
    for (const index of [3, 5, 7]) {
        assert.deepEqual(JSON.parse(calls[index].options.body), { phone_number: "4155550123" });
        assert.deepEqual(JSON.parse(calls[index + 1].options.body), { phone_number: "4155550123", code: "123456" });
    }
    for (const call of calls) assert.equal(call.options.auth, false);
});

test("a code request carries the bot check's token when there is one", async () => {
    const bodies = [];
    const request = async (path, options) => { bodies.push(JSON.parse(options.body)); return {}; };
    await childNumber.request(request, "pa_x", "4155550123", "one-use-token");
    await childNumber.request(request, "pa_x", "4155550123", null);
    assert.deepEqual(bodies, [{ phone_number: "4155550123", turnstile_token: "one-use-token" }, { phone_number: "4155550123" }]);
});
