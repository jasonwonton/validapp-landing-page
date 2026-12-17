import assert from "node:assert/strict";
import test from "node:test";

import {
    PENDING_KEY, PENDING_LIFETIME_MS, clearPending, linkUsername, readPending, savePending, searchWithoutLink, shareURL,
    showsShare, stateForError, targetFromSearch,
} from "../../app/add-link/model.js";

// The iPhone's rules (Six7Core AddLinks.swift, AddLinkTests.swift).

function memoryStorage() {
    const map = new Map();
    return {
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => map.set(key, String(value)),
        removeItem: (key) => map.delete(key),
        map,
    };
}

test("usernames: the ValidUsername rule, any case in a link", () => {
    assert.equal(linkUsername("Lena.O"), "lena.o");
    assert.equal(linkUsername("a_b.c_d"), "a_b.c_d");
    for (const bad of ["ab", "a".repeat(31), ".lead", "trail.", "two..dots", "@lena", "has space", "<b>x", "", null]) {
        assert.equal(linkUsername(bad), null, String(bad));
    }
});

test("the query: add=<username>, s=qr for a scanned code", () => {
    assert.deepEqual(targetFromSearch("?add=Lena.O"), { username: "lena.o", origin: "link" });
    assert.deepEqual(targetFromSearch("?install=1&signup=1&add=lena.o&s=qr"), { username: "lena.o", origin: "qr" });
    assert.deepEqual(targetFromSearch("?add=lena.o&s=QR"), { username: "lena.o", origin: "qr" });
    assert.deepEqual(targetFromSearch("?add=lena.o&s=other"), { username: "lena.o", origin: "link" });
    assert.equal(targetFromSearch("?add=x"), null);
    assert.equal(targetFromSearch("?tab=chats"), null);
    assert.equal(searchWithoutLink("?install=1&add=lena.o&s=qr&signup=1"), "?install=1&signup=1");
    assert.equal(searchWithoutLink("?add=lena.o"), "");
});

test("the share link", () => {
    assert.equal(shareURL("Jules"), "https://validapp.lol/add/jules");
    assert.equal(shareURL(null), null);
});

test("Share shows while add links are on and the account is 13 or older", () => {
    const now = new Date("2026-12-17T12:00:00");
    assert.equal(showsShare({ addLinksEnabled: false, dateOfBirth: null, now }), false);
    assert.equal(showsShare({ addLinksEnabled: true, dateOfBirth: null, now }), true);
    assert.equal(showsShare({ addLinksEnabled: true, dateOfBirth: "2013-12-17", now }), true);
    assert.equal(showsShare({ addLinksEnabled: true, dateOfBirth: "2013-12-18", now }), false);
    assert.equal(showsShare({ addLinksEnabled: true, dateOfBirth: "2000-01-01", now }), true);
});

test("an opened link's failures (AddLinkProfileModel.state(for:))", () => {
    assert.deepEqual(stateForError({ status: 404, detail: { code: "add_link_not_found" } }), { kind: "inactive" });
    assert.deepEqual(stateForError({ status: 404, detail: "Not Found" }), { kind: "inactive" });
    assert.deepEqual(stateForError({ status: 403, detail: { code: "people_adding_unavailable" } }), { kind: "unavailable" });
    assert.deepEqual(stateForError({ status: 403, detail: { code: "people_parent_session_read_only" } }), { kind: "unavailable" });
    assert.deepEqual(stateForError({ status: 403 }), { kind: "unavailable" });
    assert.deepEqual(stateForError({ status: 429 }), { kind: "failed", message: "Too many tries. Wait a moment and try again." });
    assert.deepEqual(stateForError({ status: 503 }), { kind: "failed", message: "Couldn't open that link. Try again." });
    assert.deepEqual(stateForError(new TypeError("offline")), { kind: "failed", message: "Couldn't open that link. Try again." });
});

test("the waiting link: kept a day, newest wins, unreadable dropped", () => {
    const storage = memoryStorage();
    const now = 1_000_000_000_000;
    savePending(storage, { username: "lena.o", origin: "qr" }, now);
    savePending(storage, { username: "priya_n", origin: "link" }, now + 1);
    assert.deepEqual(readPending(storage, now + 2), { username: "priya_n", origin: "link" });
    assert.equal(readPending(storage, now + 1 + PENDING_LIFETIME_MS), null);
    assert.equal(storage.map.has(PENDING_KEY), false);
    storage.setItem(PENDING_KEY, "{not json");
    assert.equal(readPending(storage, now), null);
    assert.equal(storage.map.has(PENDING_KEY), false);
    storage.setItem(PENDING_KEY, JSON.stringify({ username: "<b>", origin: "link", savedAt: now }));
    assert.equal(readPending(storage, now), null);
    savePending(storage, { username: "lena.o", origin: "link" }, now);
    clearPending(storage);
    assert.equal(readPending(storage, now), null);
    // Storage that throws: nothing kept, nothing thrown.
    const broken = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); }, removeItem() { throw new Error("denied"); } };
    savePending(broken, { username: "lena.o", origin: "link" }, now);
    assert.equal(readPending(broken, now), null);
});
