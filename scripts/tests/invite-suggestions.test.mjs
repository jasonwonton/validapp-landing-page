import assert from "node:assert/strict";
import test from "node:test";
import { pickLinkMarkup, slotMarkup, slotName, suggestions, tint } from "../../app/profile/invite-suggestions.js";

const keyOf = (contact) => contact.key;
const people = ["a", "b", "c", "d"].map((key) => ({ key }));
const pick = (options) => suggestions(people, { keyOf, invitedBefore: new Set(), invitedHere: new Set(), limit: 6, ...options }).map(keyOf);

test("keeps the list's order, skips people invited before, and stops at the empty slots", () => {
    assert.deepEqual(pick({}), ["a", "b", "c", "d"]);
    assert.deepEqual(pick({ invitedBefore: new Set(["a", "c"]) }), ["b", "d"]);
    assert.deepEqual(pick({ limit: 2 }), ["a", "b"]);
    // Invited from this card: recorded, but the slot stays theirs.
    assert.deepEqual(pick({ invitedBefore: new Set(["b"]), invitedHere: new Set(["b"]) }), ["a", "b", "c", "d"]);
});

test("a first name and two initials, as the iPhone cuts them", () => {
    assert.deepEqual(slotName("Maya Lopez Sample"), { first: "Maya", initials: "ML" });
    assert.deepEqual(slotName("élan"), { first: "élan", initials: "É" });
});

test("a contact keeps one colour, and five are used", () => {
    // ProfileInviteSlotView.tint: reduce(0) { ($0 &* 31 &+ value) & 0xFFFF } % 5.
    assert.equal(tint("a"), 97 % 5);
    assert.equal(tint("ab"), (97 * 31 + 98) % 5);
    assert.equal(new Set(Array.from({ length: 40 }, (_, index) => tint(`hash-${index}`))).size, 5);
});

test("the slot escapes a contact's name and reads out what a tap does", () => {
    const escape = (text) => String(text).replaceAll("<", "&lt;").replaceAll('"', "&quot;");
    const open = slotMarkup({ key: "k", name: '<b>"Al Demo', invited: false }, escape);
    assert.ok(!open.includes("<b>"));
    assert.match(slotMarkup({ key: "k", name: "Al Demo", invited: false }, escape), /aria-label="Invite Al" >/);
    assert.match(slotMarkup({ key: "k", name: "Al Demo", invited: true }, escape), /aria-label="Al, Invited" disabled>/);
    assert.match(pickLinkMarkup(true), />pick someone else</);
    assert.match(pickLinkMarkup(false), />pick from your contacts</);
});
