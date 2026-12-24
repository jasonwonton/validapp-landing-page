import assert from "node:assert/strict";
import test from "node:test";
import { pendingCallTitle } from "../../app/chat/pending-call.js";

// Six7Core ChatPendingCallNoticePolicy.notice and CallModelsPolicyTests.
test("the card names who hasn't accepted, as the iPhone does", () => {
    assert.equal(pendingCallTitle(["Alex Morgan"], 1), "Alex hasn’t accepted this chat yet");
    assert.equal(pendingCallTitle([" "], 1), "1 person hasn’t accepted this chat yet");
    assert.equal(pendingCallTitle(["Alex Morgan", "Jordan Lee"], 2), "Alex and Jordan haven’t accepted yet");
    assert.equal(pendingCallTitle(["Alex Morgan"], 2), "Alex and 1 other haven’t accepted yet");
    assert.equal(pendingCallTitle(["Alex Morgan", "Jordan Lee"], 3), "Alex and 2 others haven’t accepted yet");
    assert.equal(pendingCallTitle([], 4), "4 people haven’t accepted this chat yet");
});
