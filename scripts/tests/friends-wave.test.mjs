import assert from "node:assert/strict";
import test from "node:test";

import { sentRequest, showsWave, waveAnnouncement, waveLabel, waveTitle } from "../../app/friends/wave.js";

// WaveNudgeModel's words and SentFriendRequest's rules (iOS WaveNudgeModel.swift).

const person = { user_id: "p1", first_name: "Liam", last_name: "Ng" };
const nudge = (overrides = {}, request = {}) => ({
    id: 1, messageRequestId: "x", phase: "offered", failed: false,
    request: { viewerId: "me", personId: "p1", chatId: "c1", firstName: "Liam", canWave: true, ...request }, ...overrides,
});

test("a sent request: only Requested with a room; Wave only when messages wait for the accept", () => {
    assert.deepEqual(sentRequest({ viewerId: "me", person, outcome: { relation: "requested", chat_id: "c1", request_messages: "on_accept" } }),
        { viewerId: "me", personId: "p1", chatId: "c1", firstName: "Liam", canWave: true });
    assert.equal(sentRequest({ viewerId: "me", person, outcome: { relation: "requested", chat_id: "c1", request_messages: "held" } }).canWave, false);
    assert.equal(sentRequest({ viewerId: "me", person, outcome: { relation: "requested", chat_id: null } }), null);
    assert.equal(sentRequest({ viewerId: "me", person, outcome: { relation: "added", chat_id: "c1" } }), null);
    assert.equal(sentRequest({ viewerId: "me", person: { user_id: "p2", first_name: " ", last_name: "Ng" }, outcome: { relation: "requested", chat_id: "c" } }).firstName, "Ng");
});

test("the toast's words", () => {
    assert.equal(waveTitle(nudge(), true), "Requested Liam");
    assert.equal(waveTitle(nudge(), false), "Requested");
    assert.equal(waveTitle(nudge({}, { firstName: "" }), true), "Requested");
    assert.equal(waveTitle(nudge({ phase: "waved" }), true), "Waved 👋");
    assert.equal(waveTitle(nudge({ failed: true }), true), "Wave didn't send. Try again.");
    assert.equal(waveAnnouncement(nudge()), "Friend request sent to Liam. Wave available.");
    assert.equal(waveAnnouncement(nudge({}, { canWave: false })), "Friend request sent to Liam.");
    assert.equal(waveAnnouncement(nudge({}, { firstName: "" })), "Friend request sent. Wave available.");
    assert.equal(waveAnnouncement(nudge({ phase: "waved" })), "Waved at Liam");
    assert.equal(waveLabel(nudge()), "Wave at Liam");
    assert.equal(showsWave(nudge({ phase: "waved" })), false);
    assert.equal(showsWave(nudge({ phase: "sending" })), true);
});
