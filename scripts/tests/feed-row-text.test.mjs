import { test } from "node:test";
import assert from "node:assert/strict";
import { askSender, rowTime } from "../../app/feed-sender.js";

// What RelativeDateTimeFormatter's abbreviated English says for the same ages.
test("a row's time reads as on iPhone", () => {
    const now = new Date(2026, 11, 23, 12, 0, 0);
    const ago = (seconds) => rowTime(new Date(now - seconds * 1000).toISOString(), now);
    for (const [seconds, label] of [
        [30, "30s ago"], [60, "1m ago"], [480, "8m ago"], [3_599, "59m ago"], [3_600, "1h ago"], [86_399, "23h ago"],
        [86_400, "1d ago"], [604_799, "6d ago"], [604_800, "1w ago"], [2_000_000, "3w ago"], [2_592_000, "1mo ago"],
        [5_400_000, "2mo ago"], [20_000_000, "7mo ago"], [31_536_000, "1y ago"], [70_000_000, "2y ago"],
    ]) assert.equal(ago(seconds), label, String(seconds));
    assert.equal(ago(-5), "0s ago", "a phone clock behind the server");
    assert.equal(rowTime("not a date", now), "");
});

// AnonymousQuestionFeedRow.sender, with ProfileTabForYouTests' cases.
test("an Ask Me row says who it is from once", () => {
    assert.equal(askSender({ provenance_label: "Anonymous message", source_platform: null }), "Anonymous");
    assert.equal(askSender({ provenance_label: "From an 8th grade boy", source_platform: null }), "From an 8th grade boy");
    assert.equal(askSender({ provenance_label: "Anonymous message", source_platform: "instagram" }), "From Instagram");
    assert.equal(askSender({}), "Anonymous");
});
