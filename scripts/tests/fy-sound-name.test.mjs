import assert from "node:assert/strict";
import test from "node:test";

import { cleanTitle, fitTitle, isUnnamed, nameMarkup, soundTitle } from "../../app/for-you/sound-name.js";

test("a sound's name is one line, single spaces, at most the server's 40 characters", () => {
    assert.equal(cleanTitle("  late \n  night\tkeys "), "late night keys");
    assert.equal(cleanTitle("   "), "");
    assert.equal(cleanTitle("a".repeat(60)), "a".repeat(40));
    assert.equal(cleanTitle(`${"a".repeat(39)} b`), "a".repeat(39));
});

test("an emoji made of several parts is kept whole or left out", () => {
    const family = "👨‍👩‍👧";
    assert.equal([...family].length, 5);
    assert.equal(fitTitle(`${"a".repeat(35)}${family}`), `${"a".repeat(35)}${family}`);
    assert.equal(fitTitle(`${"a".repeat(36)}${family}`), "a".repeat(36));
});

test("unnamed is empty or the server's original sound", () => {
    for (const title of ["", null, undefined, "  ", "original sound", " Original Sound "]) assert.equal(isUnnamed(title), true);
    assert.equal(isUnnamed("late night keys"), false);
    assert.equal(soundTitle({ title: " " }), "original sound");
});

test("only the viewer's own sound can be named, and its name is escaped", () => {
    assert.equal(nameMarkup({ title: "<b>keys</b>", is_mine: false }), "<h2>&lt;b&gt;keys&lt;/b&gt;</h2>");
    assert.match(nameMarkup({ title: "", is_mine: true }), />Name your sound</);
    assert.match(nameMarkup({ title: "keys", is_mine: true }), /aria-label="Rename your sound"/);
});
