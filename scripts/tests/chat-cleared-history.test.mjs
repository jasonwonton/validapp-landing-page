import { test } from "node:test";
import assert from "node:assert/strict";
import { createClearedHistory } from "../../app/chat/history.js";
import { chatInboxStatus } from "../../app/chat/models.js";

// "History cleared" and "3 unread · Open chat" (ChatInboxRowModel.status and
// ChatHistoryRetention.hidesPreview on iPhone). The chat list never says a
// message was cleared; the room's history answer does.

const at = (minute) => new Date(Date.UTC(2030, 0, 1, 12, minute)).toISOString();
const ms = (minute) => Date.parse(at(minute));
const memory = () => { const data = new Map(); return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }; };
const row = (patch = {}) => ({ id: "c", membership_status: "accepted", accepted_count: 2, pending_count: 0, regular_unread_count: 0,
    last_regular_message_kind: "text", last_regular_message_is_mine: false, last_regular_message_at: at(1), ...patch });
const cleared = (sequence, minute) => ({ room_sequence: sequence, cleared: true, history_expires_at: null, created_at: at(minute) });
const due = (sequence, minute, deadline) => ({ room_sequence: sequence, cleared: false, history_expires_at: at(deadline), created_at: at(minute) });

test("a hidden preview reads History cleared, or how many are unread", () => {
    assert.deepEqual(chatInboxStatus(row(), { hidesHistoryPreview: true }), { kind: "plain", text: "History cleared" });
    assert.deepEqual(chatInboxStatus(row({ regular_unread_count: 3 }), { hidesHistoryPreview: true }), { kind: "plain", text: "3 unread · Open chat" });
    assert.equal(chatInboxStatus(row()).kind, "yourMove");
});

test("a failed send, an invitation and a missed call still come first", () => {
    const hidden = { hidesHistoryPreview: true, callsEnabled: true };
    assert.equal(chatInboxStatus(row(), { ...hidden, hasSendFailure: true }).kind, "failed");
    assert.match(chatInboxStatus(row({ membership_status: "invited" }), hidden).text, /invited you/);
    assert.equal(chatInboxStatus(row({ unacknowledged_missed_call_id: "call" }), hidden).kind, "missedCall");
});

test("the row's latest message is hidden until something newer than the cleared one arrives", () => {
    const history = createClearedHistory(memory());
    assert.equal(history.hidesPreview("u", row(), ms(9)), false);
    assert.equal(history.note("u", "c", [cleared(2, 5), cleared(1, 4)], { now: ms(9) }), true);
    // An older saved message or Memento is what the list still answers with.
    assert.equal(history.hidesPreview("u", row(), ms(9)), true);
    // Nothing left: the list has no latest message at all.
    assert.equal(history.hidesPreview("u", row({ last_regular_message_kind: null, last_regular_message_at: null }), ms(9)), true);
    assert.equal(history.hidesPreview("u", row({ last_regular_message_at: at(6) }), ms(9)), false);
    // An answer from before regular messages were told apart.
    assert.equal(history.hidesPreview("u", { id: "c", last_message_kind: "text", last_message_at: at(6) }, ms(9)), false);
    assert.equal(history.hidesPreview("u", { id: "c", last_message_kind: "text", last_message_at: at(5) }, ms(9)), true);
    assert.equal(history.hidesPreview("u", row({ id: "other" }), ms(9)), false);
    assert.equal(history.note("u", "c", [cleared(1, 4), cleared(2, 5)], { now: ms(9) }), false, "the same answer changes nothing");
});

test("a deadline hides the preview when it passes, without another answer", () => {
    const history = createClearedHistory(memory());
    history.note("u", "c", [due(1, 1, 30), due(2, 2, 40)], { now: ms(9) });
    assert.equal(history.hidesPreview("u", row(), ms(29)), false);
    assert.equal(history.hidesPreview("u", row(), ms(30)), true);
    assert.equal(history.hidesPreview("u", row({ last_regular_message_at: at(2) }), ms(30)), false);
    assert.equal(history.hidesPreview("u", row({ last_regular_message_at: at(2) }), ms(40)), true);
});

test("saving the message, or keeping history, drops its deadline; what is cleared stays cleared", () => {
    const history = createClearedHistory(memory());
    history.note("u", "c", [cleared(1, 1), due(2, 2, 30)], { now: ms(9) });
    history.note("u", "c", [], { now: ms(10) });
    assert.equal(history.clearedAt("u", "c", ms(60)), ms(1));
    // Later pages of one read add to it.
    history.note("u", "c", [due(2, 2, 30)], { now: ms(11) });
    history.note("u", "c", [due(3, 3, 35)], { first: false, now: ms(11) });
    assert.equal(history.clearedAt("u", "c", ms(30)), ms(2));
    assert.equal(history.clearedAt("u", "c", ms(35)), ms(3));
});

test("it outlives the page, per account, and holds times only", () => {
    const storage = memory();
    createClearedHistory(storage).note("u", "c", [cleared(1, 1), ...Array.from({ length: 300 }, (_, n) => due(n + 2, 2, 30))], { now: ms(9) });
    const later = createClearedHistory(storage);
    assert.equal(later.hidesPreview("u", row(), ms(9)), true);
    assert.equal(later.hidesPreview("someone-else", row(), ms(9)), false);
    assert.deepEqual([...storage.data.values()], [JSON.stringify({ c: { at: ms(1), due: [[ms(30), ms(2)]] } })]);
});

test("a browser that keeps nothing shows the row as before", () => {
    const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
    const history = createClearedHistory(blocked);
    assert.equal(history.note("u", "c", [cleared(1, 1)], { now: ms(9) }), false);
    assert.equal(history.hidesPreview("u", row(), ms(9)), false);
});
