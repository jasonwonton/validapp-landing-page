import assert from "node:assert/strict";
import test from "node:test";
import {
    COPY, DIDNT_GET_IT_MS, addressProblem, ageAllowsVerification, createVerification, entryPoints, normalizedAddress, outcomeOf, schoolEmailRoutes,
} from "../../app/settings/school-email-model.js";

// Mirrors SchoolEmailAddressTests and SchoolEmailVerificationModelTests on the iPhone.
const NOW = Date.parse("2026-12-23T18:00:00Z");
const refusal = (status, code) => Object.assign(new Error("refused"), { status, detail: code ? { code: `school_email_${code}`, message: "server words" } : "Not found" });
const challenge = (extra = {}) => ({
    challenge_id: "c-1", masked_email: "m***@lincolnhs.org", code_expires_at: new Date(NOW + 600_000).toISOString(),
    resend_available_at: new Date(NOW + 60_000).toISOString(), checks_remaining: 5, code_length: 6, sender_address: "codes@verify.example", ...extra,
});

/** A run over scripted answers, a hand-moved clock and hand-fired timers. */
function run(answers, { alive = () => true } = {}) {
    const calls = [];
    const clock = { now: NOW, timers: new Map(), id: 0 };
    let ids = 0;
    const events = [];
    const request = async (path, options = {}) => {
        const method = options.method || "GET";
        calls.push({ method, path, body: options.body ? JSON.parse(options.body) : null });
        if (path.endsWith("/events")) return null;
        const answer = answers.shift();
        const value = typeof answer === "function" ? await answer() : answer;
        if (value instanceof Error) throw value;
        return value;
    };
    const model = createVerification({
        routes: schoolEmailRoutes(request, "u-1"), alive, onVerified: (how) => events.push(how), now: () => clock.now, uuid: () => `request-${++ids}`,
        later: (task, ms) => { clock.timers.set(++clock.id, { task, ms }); return clock.id; },
        cancel: (id) => clock.timers.delete(id),
    });
    return { model, calls, clock, events, starts: () => calls.filter((call) => call.path.endsWith("/challenges")) };
}
async function atEmail(answers, options) {
    const setup = run([{ state: "not_verified", eligible: true }, ...answers], options);
    await setup.model.load();
    return setup;
}
async function atCode(answers, options) {
    const setup = await atEmail([challenge(), ...answers], options);
    setup.model.setEmail("maya@lincolnhs.org");
    await setup.model.sendCode();
    assert.equal(setup.model.state.step, "code");
    return setup;
}

test("addresses: trimmed and lowercased by domain; personal and malformed ones are refused", () => {
    assert.equal(normalizedAddress("  Maya.R@LincolnHS.org. "), "Maya.R@lincolnhs.org");
    for (const bad of ["", "maya", "@school.org", "maya@school", "maya@school..org", "maya@-school.org", "ma ya@school.org", "maya@school .org", "a@b@school.org", "máya@school.org", "maya\u200b@school.org"]) {
        assert.equal(addressProblem(bad), "invalid", JSON.stringify(bad));
    }
    assert.equal(addressProblem("maya@gmail.com"), "personal");
    assert.equal(addressProblem("maya@mail.yahoo.com"), "personal");
    assert.equal(addressProblem("maya@notgmail.com"), null);
    assert.equal(addressProblem("maya@corp.example", ["corp.example"]), "personal", "the server's list wins");
    assert.equal(addressProblem("maya@gmail.com", ["corp.example"]), null);
});

test("entry points follow the switches, the badge, the age and the server's no", () => {
    const on = { school_email_verification_enabled: true, school_email_badge_enabled: true };
    const today = new Date(2026, 11, 23);
    const shows = (config, profile, unavailable) => entryPoints({ config, profile, unavailable, today });
    assert.deepEqual(shows(on, {}), { profile: "verify", settings: "verify" });
    assert.deepEqual(shows({}, {}), { profile: "hidden", settings: "hidden" });
    assert.deepEqual(shows(on, null), { profile: "hidden", settings: "hidden" });
    assert.deepEqual(shows(on, {}, true), { profile: "hidden", settings: "hidden" });
    assert.deepEqual(shows(on, { date_of_birth: "2014-01-02" }), { profile: "hidden", settings: "hidden" });
    assert.deepEqual(shows(on, { school_email_verified: true }), { profile: "verified", settings: "verified" });
    assert.deepEqual(shows({}, { school_email_verified: true }), { profile: "hidden", settings: "verified" }, "it can still be removed");
    assert.equal(ageAllowsVerification("2013-12-23T00:00:00", today), true, "13 today");
    assert.equal(ageAllowsVerification("2013-12-24", today), false);
    assert.equal(ageAllowsVerification(null, today), true, "unknown is the server's to answer");
});

test("opening resumes a pending code, starts at the address, or says unavailable", async () => {
    for (const [answer, step] of [
        [{ state: "pending", eligible: true, challenge: challenge() }, "code"],
        [{ state: "pending", eligible: true, challenge: challenge({ code_expires_at: new Date(NOW - 1).toISOString() }) }, "email"],
        [{ state: "not_verified", eligible: false }, "unavailable"],
        [{ state: "pending", eligible: false, challenge: challenge() }, "unavailable"],
        [refusal(404), "unavailable"],
        [refusal(503, "unavailable"), "email"],
        [{ state: "verified", eligible: true }, "verified"],
    ]) {
        const { model } = run([answer]);
        await model.load();
        assert.equal(model.state.step, step);
    }
});

test("a personal or malformed address never sends, and the text stays", async () => {
    const { model, starts } = await atEmail([]);
    model.setEmail("maya@gmail.com");
    await model.sendCode();
    assert.equal(model.state.error, COPY.personal);
    model.setEmail("maya@");
    await model.sendCode();
    assert.equal(model.state.error, COPY.invalid);
    assert.equal(model.state.email, "maya@");
    assert.equal(starts().length, 0);
});

test("a failed delivery or lost connection retries as the same submit; a refusal starts a new one", async () => {
    const { model, starts } = await atEmail([refusal(503, "delivery_failed"), refusal(0), refusal(429, "rate_limited"), challenge()]);
    model.setEmail(" Maya@LincolnHS.org ");
    const errors = [];
    for (let i = 0; i < 4; i++) { await model.sendCode(); errors.push(model.state.error); }
    assert.deepEqual(errors, [COPY.deliveryFailed, COPY.connection, COPY.rateLimited, ""]);
    assert.deepEqual(starts().map((call) => call.body), [1, 1, 1, 2].map((n) => ({ email: "Maya@lincolnhs.org", request_id: `request-${n}` })));
});

test("an address not accepted yet offers one request for the school", async () => {
    const { model, calls } = await atEmail([refusal(422, "unsupported_domain"), refusal(422, "no_mailbox")]);
    model.setEmail("maya@unlisted.org");
    await model.sendCode();
    assert.equal(model.state.error, COPY.unsupported);
    model.requestSchool();
    model.requestSchool();
    assert.equal(model.state.requested, true);
    assert.deepEqual(calls.filter((call) => call.path.endsWith("/events")).map((call) => call.body), [{ event: "domain_requested", email: "maya@unlisted.org" }]);
    await model.sendCode();
    assert.equal(model.state.error, COPY.noMailbox);
    assert.equal(model.state.offersRequest, false, "a typo, not a school to request");
});

test("only a code the server confirms verifies; every refusal keeps the code step", async () => {
    const refusals = [["code_incorrect", 400, COPY.incorrect], ["too_many_attempts", 429, COPY.tooManyAttempts], ["code_expired", 410, COPY.expired],
        ["challenge_inactive", 410, COPY.expired], ["contact_support", 409, COPY.contactSupport]];
    const { model, events, calls } = await atCode([...refusals.map(([code, status]) => refusal(status, code)), { state: "verified", eligible: true }]);
    model.setCode("12 3a");
    assert.equal(model.state.code, "123");
    assert.equal(model.canVerify(), false);
    model.setCode("123 4567");
    assert.equal(model.state.code, "123456");
    for (const [, , message] of refusals) {
        await model.verify();
        assert.equal(model.state.error, message);
        assert.equal(model.state.step, "code");
    }
    assert.deepEqual(events, []);
    await model.verify();
    assert.equal(model.state.step, "verified");
    assert.deepEqual(events, [{ justNow: true }]);
    // Only bodies ever carry the address or the code.
    for (const { path } of calls) assert.doesNotMatch(path, /maya|lincolnhs|123456|@|%40/i);
});

test("resend waits for the server's time; the address is kept for Change email", async () => {
    const { model, clock, calls } = await atCode([challenge({ challenge_id: "c-1", resend_available_at: new Date(NOW + 121_000).toISOString() })]);
    assert.equal(model.resendWait(), 60);
    await model.resend();
    assert.equal(calls.filter((call) => call.path.endsWith("/resend")).length, 0);
    clock.now += 61_000;
    model.setCode("111");
    await model.resend();
    assert.equal(calls.at(-1).path, "/users/u-1/school-email/challenges/c-1/resend");
    assert.equal(model.state.code, "");
    assert.equal(model.resendWait(), 60);
    model.changeEmail();
    assert.equal(model.state.step, "email");
    assert.equal(model.state.email, "maya@lincolnhs.org");
});

test("Didn't get it? shows 45 s after the latest send until the code is typed", async () => {
    const { model, clock } = await atCode([]);
    const [[, timer]] = clock.timers;
    assert.equal(timer.ms, DIDNT_GET_IT_MS);
    assert.equal(model.showsDidntGetIt(), false);
    timer.task();
    assert.equal(model.showsDidntGetIt(), true);
    model.setCode("123456");
    assert.equal(model.showsDidntGetIt(), false);
    // A code resumed 50 s after its send shows it at once.
    const resumed = run([{ state: "pending", eligible: true, challenge: challenge({ resend_available_at: new Date(NOW + 10_000).toISOString() }) }]);
    await resumed.model.load();
    assert.equal(resumed.model.showsDidntGetIt(), true);
    assert.equal(resumed.clock.timers.size, 0);
});

test("an answer after the account changed changes nothing", async () => {
    let signedIn = true;
    let answer;
    const { model, events } = await atCode([() => new Promise((resolve) => { answer = resolve; })], { alive: () => signedIn });
    model.setCode("123456");
    const verifying = model.verify();
    await Promise.resolve();
    signedIn = false;
    answer({ state: "verified", eligible: true });
    await verifying;
    assert.equal(model.state.step, "code");
    assert.deepEqual(events, []);
});

test("a refusal without a code reads as its status, never as the raw error", () => {
    assert.deepEqual(outcomeOf(refusal(404)), { unavailable: true });
    assert.deepEqual(outcomeOf(refusal(403, "not_eligible")), { unavailable: true });
    assert.equal(outcomeOf(refusal(429)).message, COPY.rateLimited);
    assert.equal(outcomeOf(refusal(503)).message, COPY.unavailable);
    assert.equal(outcomeOf(refusal(500)).message, COPY.other);
    assert.equal(outcomeOf(new TypeError("x@y.org")).message, COPY.connection);
});
