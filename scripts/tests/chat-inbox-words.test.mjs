import assert from "node:assert/strict";
import { test } from "node:test";
import { chatInboxStatus, chatInboxStatusDate, chatInboxStatusLabel } from "../../app/chat/models.js";

const pair = { membership_status: "accepted", accepted_count: 2, pending_count: 0, member_cap: 2, pair_display_name: "Priya Shah", updated_at: "2026-12-24T09:00:00Z" };
const group = { membership_status: "accepted", accepted_count: 3, pending_count: 0, name: "Art Club", member_cap: 50, chat_type: "group" };

test("an empty 1:1 says Say hi, a group No messages yet (ChatInboxRowModel.sayHi)", () => {
    assert.deepEqual(chatInboxStatus(pair), { kind: "plain", text: "Say hi 👋" });
    assert.deepEqual(chatInboxStatus(group), { kind: "plain", text: "No messages yet" });
});

test("a 1:1 waiting for their answer is Requested, with no time (isAwaitingTheirAcceptance)", () => {
    const waiting = { ...pair, accepted_count: 1, pending_count: 1, last_message_kind: "text", last_message_body: "hey", last_message_is_mine: true };
    const status = chatInboxStatus(waiting);
    assert.deepEqual(status, { kind: "requested", firstName: "Priya" });
    assert.equal(chatInboxStatusDate(status, waiting), null);
    assert.equal(chatInboxStatusLabel(status), "Requested. Waiting for Priya to accept.");
    // An add request, whatever the counts say.
    assert.equal(chatInboxStatus({ ...pair, people_request: "requested" }).kind, "requested");
    // A failed send still comes first; a group keeps its own line.
    assert.equal(chatInboxStatus(waiting, { hasSendFailure: true }).kind, "failed");
    assert.deepEqual(chatInboxStatus({ ...group, accepted_count: 1, pending_count: 2 }), { kind: "plain", text: "Waiting for them to accept" });
});
