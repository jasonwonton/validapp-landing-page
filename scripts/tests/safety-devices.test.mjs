import assert from "node:assert/strict";
import test from "node:test";
import {
    ALL_OTHERS, DEVICES_COPY, codeMessage, confirmMessage, confirmTitle, createDevices, lastUsed, resendLabel,
} from "../../app/safety/devices-model.js";

// Privacy > Devices (iOS DevicesModel.swift, DevicesCopy; server app/api/signed_in_devices.py).
const NOW = new Date(2026, 11, 24, 9, 0);
const here = { id: "a", name: "Web · Chrome", kind: "web", last_used_at: NOW.toISOString(), this_device: true };
const phone = { id: "b", name: "iPhone", kind: "phone", last_used_at: new Date(2026, 11, 3, 23, 0).toISOString(), this_device: false };
const older = { id: "older", name: "Older logins", kind: "older", last_used_at: null, this_device: false };
const refusal = (status, code, message) => Object.assign(new Error("api"), { status, detail: { code, message } });

function setup({ needsCode = false, answers = {}, devices = [here, phone, older] } = {}) {
    const calls = [];
    const seen = { changes: 0, loggedOut: 0, signedIn: true };
    const model = createDevices({
        current: () => seen.signedIn, changed: () => { seen.changes += 1; }, loggedOut: () => { seen.loggedOut += 1; },
        async request(path, options = {}) {
            const body = options.body ? JSON.parse(options.body) : null;
            calls.push([options.method || "GET", path, ...(body ? [body] : [])]);
            const answer = answers[path]?.shift?.();
            if (answer instanceof Error) throw answer;
            if (answer) return answer;
            if (path === "/auth/devices/code") return { phone_last4: "0100", resend_at: new Date(Date.now() + 30_000).toISOString() };
            const left = path === "/auth/devices" ? devices : devices.filter((device) => device.this_device || (!body.all_others && device.id !== body.device_id));
            return { devices: left, needs_code: path === "/auth/devices" && needsCode, phone_last4: "0100" };
        },
    });
    return { model, calls, seen };
}

test("when a device was last used, in the iPhone's words", () => {
    const at = (...parts) => lastUsed(new Date(...parts).toISOString(), NOW, "en-US");
    assert.equal(lastUsed(null, NOW), "Not used lately");
    assert.equal(at(2026, 11, 24, 0, 1), "Last used today");
    assert.equal(at(2026, 11, 24, 23, 0), "Last used today");
    assert.equal(at(2026, 11, 23, 0, 1), "Last used yesterday");
    assert.equal(at(2026, 11, 3, 12, 0), "Last used Dec 3");
    assert.equal(at(2025, 11, 3, 12, 0), "Last used Dec 3, 2025");
    assert.equal(lastUsed(new Date(2026, 11, 31, 12).toISOString(), new Date(2027, 0, 1, 9), "en-US"), "Last used yesterday");
});

test("each confirmation says what is logged out, and that a code comes first", () => {
    const say = (target, needsCode, last4 = "0100") => confirmMessage(target, { needsCode, last4, now: NOW, locale: "en-US" });
    assert.deepEqual([phone, older, ALL_OTHERS].map(confirmTitle), ["Log out this device?", "Log out older logins?", "Log out all other devices?"]);
    assert.equal(say(phone, false), "iPhone. Last used Dec 3.");
    assert.equal(say(older, false), "Phones and browsers you haven’t used lately.");
    assert.equal(say(ALL_OTHERS, false), "Only this device stays logged in.");
    assert.equal(say(phone, true), "iPhone. Last used Dec 3.\n\nFirst, we’ll text a code to your number ending in 0100.");
    assert.equal(say(ALL_OTHERS, true, null), "Only this device stays logged in.\n\nFirst, we’ll text you a code.");
    // The computers it let in go with it.
    const letIn = (computers) => say({ ...phone, computers }, false);
    assert.equal(letIn(0), "iPhone. Last used Dec 3.");
    assert.equal(letIn(1), "iPhone. Last used Dec 3. This also logs out the computer it let in.");
    assert.equal(letIn(3), "iPhone. Last used Dec 3. This also logs out the computers it let in.");
    assert.equal(say({ ...phone, computers: 1 }, true), "iPhone. Last used Dec 3. This also logs out the computer it let in.\n\nFirst, we’ll text a code to your number ending in 0100.");
    assert.equal(codeMessage("0100"), "We texted it to your number ending in 0100.");
    assert.equal(codeMessage(null), "We texted it to your number.");
    assert.deepEqual([resendLabel(12), resendLabel(0)], ["Text me again in 12s", "Text me again"]);
});

test("one device, then all others, are logged out and the server's list is shown", async () => {
    const { model, calls, seen } = setup();
    await model.load();
    assert.equal(model.thisDevice.name, "Web · Chrome");
    assert.deepEqual(model.others.map((device) => device.name), ["iPhone", "Older logins"]);
    assert.equal(model.offersAllOthers, true);
    await model.logOut(phone);
    assert.deepEqual(model.others.map((device) => device.id), ["older"]);
    assert.equal(model.offersAllOthers, false, "one other device has its own Log out");
    await model.logOut(ALL_OTHERS);
    assert.deepEqual(model.others, []);
    assert.deepEqual(calls, [["GET", "/auth/devices"], ["POST", "/auth/devices/logout", { device_id: "b" }], ["POST", "/auth/devices/logout", { all_others: true }]]);
    assert.equal(seen.loggedOut, 2);
});

test("a login that never entered a code is texted one first, and it goes with the logout", async () => {
    const { model, calls } = setup({ needsCode: true, answers: { "/auth/devices/logout": [refusal(400, "wrong_code", "That code didn't work. Check it, or get a new one.")] } });
    await model.load();
    await model.logOut(phone);
    assert.equal(model.codeTarget, phone);
    assert.ok(model.resendWait() > 28);
    assert.equal(model.canSubmit("123"), false);
    await model.submitCode("123");
    assert.equal(calls.length, 2, "three digits send nothing");
    await model.submitCode("999999");
    assert.equal(model.error, "That code didn't work. Check it, or get a new one.");
    assert.equal(model.codeTarget, phone);
    await model.submitCode("123456");
    assert.deepEqual([model.codeTarget, model.error], [null, ""]);
    assert.deepEqual(calls.at(-1), ["POST", "/auth/devices/logout", { device_id: "b", code: "123456" }]);
    assert.equal(model.needsCode(ALL_OTHERS), false, "once per login");
});

test("a computer this phone signed in needs no code, even while the others do", async () => {
    const computer = { ...phone, id: "c", name: "Web · Chrome", kind: "web", needs_code: false };
    const { model, calls } = setup({ needsCode: true, devices: [here, { ...phone, needs_code: true }, computer] });
    await model.load();
    assert.deepEqual(model.others.map(model.needsCode), [true, false]);
    assert.equal(model.needsCode(ALL_OTHERS), true);
    assert.equal(model.needsCode(phone), true, "a server that doesn't say so for each: the page's answer");
    await model.logOut(computer);
    assert.equal(model.codeTarget, null);
    assert.deepEqual(calls.at(-1), ["POST", "/auth/devices/logout", { device_id: "c" }]);
});

test("a list from before the server wanted a code asks for one as usual", async () => {
    const { model, calls } = setup({ answers: { "/auth/devices/logout": [refusal(403, "text_code_needed", "Enter the code we text you first.")] } });
    await model.load();
    await model.logOut(ALL_OTHERS);
    assert.equal(model.codeTarget, ALL_OTHERS);
    assert.equal(model.error, "");
    assert.equal(calls.at(-1)[1], "/auth/devices/code");
});

test("failures: the server's own words, else ours; a list already on screen stays", async () => {
    const down = Object.assign(new Error("Failed to fetch"), { status: 0 });
    const { model } = setup({ needsCode: true, answers: { "/auth/devices": [down], "/auth/devices/code": [down, refusal(429, "too_many_codes", "That's a lot of codes. Try again later.")] } });
    await model.load();
    assert.deepEqual([model.loadFailed, model.page], [true, null]);
    await model.load();
    assert.equal(model.loadFailed, false);
    await model.logOut(phone);
    assert.deepEqual([model.error, model.codeTarget], [DEVICES_COPY.codeFailed, null]);
    await model.logOut(phone);
    assert.equal(model.error, "That's a lot of codes. Try again later.");

    const proven = setup({ answers: { "/auth/devices/logout": [down] } });
    await proven.model.load();
    await proven.model.logOut(phone);
    assert.equal(proven.model.error, DEVICES_COPY.logOutFailed);
    assert.equal(proven.model.others.length, 2);
});

test("one request at a time, and nothing is drawn after the account is gone", async () => {
    const { model, calls, seen } = setup();
    await model.load();
    await Promise.all([model.logOut(phone), model.logOut(older)]);
    assert.equal(calls.filter(([, path]) => path.endsWith("/logout")).length, 1);
    const drawn = seen.changes;
    const page = model.page;
    seen.signedIn = false;
    await model.load();
    assert.equal(seen.changes, drawn);
    assert.equal(model.page, page);
});
