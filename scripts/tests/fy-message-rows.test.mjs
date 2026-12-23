import { test } from "node:test";
import assert from "node:assert/strict";
import { timeBreak, receipts } from "../../app/for-you-chat/rows.js";

test("For You puts the clock on the first message and only after more than 30 minutes", () => {
    const now = new Date(2026, 10, 3, 8, 0);
    const ago = ms => ({ created_at: new Date(now.getTime() - ms).toISOString() });
    assert.match(timeBreak(ago(0), null, now), /^Today /);
    assert.equal(timeBreak(ago(0), ago(1800000), now), "");
    assert.match(timeBreak(ago(0), ago(1800001), now), /^Today /);
    assert.match(timeBreak(ago(86400000), null, now), /^Yesterday /);
    assert.equal(timeBreak({}, null, now), "");
});

test("only confirmed latest outgoing gets Sent and only an open chat grants Seen", () => {
    const older = { sequence: 1, mine: true }, newer = { sequence: 2, mine: true };
    const room = { state: "open", peer_read_sequence: 1 };
    const mine = m => m.mine;
    const labels = (rows, pending = false) => receipts(rows, room, mine, pending);
    assert.deepEqual(labels([older, newer]), { seen: older, sent: newer });
    assert.deepEqual(labels([older]), { seen: older, sent: undefined });
    assert.equal(labels([older, newer], true).sent, undefined);
    assert.equal(labels([older, newer, { sequence: 3 }]).sent, undefined);
    room.state = "request_sent";
    assert.deepEqual(labels([older]), { seen: undefined, sent: older });
});
