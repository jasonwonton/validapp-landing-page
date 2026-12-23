import test from "node:test";
import assert from "node:assert/strict";
import { offersSuggested } from "../../app/friends/intro.js";

test("Suggested hint starts on the local 13th birthday", () => {
    const today = new Date(2026, 11, 23);
    assert.equal(offersSuggested("2013-12-23", today), true);
    assert.equal(offersSuggested("2013-12-24", today), false);
    assert.equal(offersSuggested("2012-12-24", today), true);
});

test("unknown, invalid and placeholder birthdays do not suggest discovery", () => {
    for (const value of [null, undefined, "not a date", 0, "1970-01-01", "2010-02-29", "2000-13-02"]) {
        assert.equal(offersSuggested(value), false);
    }
});
