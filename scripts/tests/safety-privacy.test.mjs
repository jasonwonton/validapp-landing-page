import assert from "node:assert/strict";
import test from "node:test";

// Locked states and Privacy's polls memory (iOS PollParticipation.swift).
const store = new Map();
globalThis.localStorage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: (key) => store.delete(key) };
const {
    POLL_PARTICIPATION_COPY, isPollsOffRefusal, loadPollParticipation, pollsOff, recordPollParticipation, savePollParticipation,
} = await import("../../app/safety/privacy-model.js");

const refusal = (status, detail) => Object.assign(new Error("x"), { status, detail });

test("only the server's exact polls-off refusal counts", () => {
    assert.equal(isPollsOffRefusal(refusal(403, "Polls are off for your account")), true);
    assert.equal(isPollsOffRefusal(refusal(403, " Polls are off for your account ")), true);
    assert.equal(isPollsOffRefusal(refusal(403, "Your parent paused your account.")), false);
    assert.equal(isPollsOffRefusal(refusal(409, "Polls are off for your account")), false);
    assert.equal(isPollsOffRefusal(refusal(403, { code: "x" })), false);
});

test("polls off is remembered per account", () => {
    recordPollParticipation("a", false);
    assert.equal(pollsOff("a"), true);
    assert.equal(pollsOff("b"), false);
    recordPollParticipation("a", true);
    assert.equal(pollsOff("a"), false);
});

test("a save that a parent's lock refused shows the lock, not an error", async () => {
    const api = {
        setPollParticipation: async () => { throw refusal(403, { code: "polls_off_locked_by_parent", message: "Set by your parent." }); },
        getPollParticipation: async () => ({ in_polls: false, available: true, locked_by_parent: true }),
    };
    const outcome = await savePollParticipation(api, "a", true);
    assert.equal(outcome.error, "");
    assert.equal(outcome.settings.locked_by_parent, true);
    assert.equal(pollsOff("a"), true);
});

test("unavailable and other failures say so in iOS's words", async () => {
    const api = (code) => ({
        setPollParticipation: async () => { throw refusal(409, { code, message: "x" }); },
        getPollParticipation: async () => ({ in_polls: true, available: true, locked_by_parent: false }),
    });
    assert.equal((await savePollParticipation(api("polls_off_unavailable"), "c", false)).error, POLL_PARTICIPATION_COPY.unavailable);
    assert.equal((await savePollParticipation(api("other"), "c", false)).error, POLL_PARTICIPATION_COPY.saveFailed);
    assert.equal(POLL_PARTICIPATION_COPY.unavailable, "Polls can’t be turned off for this account.");
});

test("a load is remembered only while the setting is available", async () => {
    recordPollParticipation("d", false);
    await loadPollParticipation({ getPollParticipation: async () => ({ in_polls: true, available: false }) }, "d");
    assert.equal(pollsOff("d"), true);
    await loadPollParticipation({ getPollParticipation: async () => ({ in_polls: true, available: true }) }, "d");
    assert.equal(pollsOff("d"), false);
});
