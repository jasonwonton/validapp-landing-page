import test from "node:test";
import assert from "node:assert/strict";
import { createDrafts, forgetDrafts, latestSequence, unsentPlace } from "../../app/chat/unsent.js";

function tab() {
    const data = new Map();
    return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key), size: () => data.size };
}

test("a draft belongs to one room, comes back after a reload and goes when it is empty", () => {
    const storage = tab(), drafts = createDrafts(storage);
    drafts.set("ana", "one", { text: "hello", replyId: "m-1" });
    drafts.set("ana", "two", { text: "other" });
    const reloaded = createDrafts(storage);
    assert.deepEqual(reloaded.get("ana", "one"), { text: "hello", replyId: "m-1" });
    assert.equal(reloaded.get("ana", "two").text, "other");
    assert.equal(reloaded.get("ana", "three"), null);
    reloaded.set("ana", "one", { text: "  " });
    reloaded.set("ana", "two");
    assert.equal(createDrafts(storage).get("ana", "one"), null);
    assert.equal(storage.size(), 0);
});

test("another account never reads a draft, and asking removes it", () => {
    const storage = tab(), drafts = createDrafts(storage);
    drafts.set("ana", "one", { text: "private" });
    assert.equal(drafts.get("ben", "one"), null);
    assert.equal(drafts.get("ana", "one"), null);
    drafts.set("ana", "one", { text: "private" });
    assert.equal(createDrafts(storage).get("ben", "one"), null);
    assert.equal(storage.size(), 0);
});

test("sign-out removes drafts, and blocked or damaged storage only costs the reload", () => {
    const storage = tab(), drafts = createDrafts(storage);
    drafts.set("ana", "one", { text: "private" });
    forgetDrafts(storage);
    assert.equal(createDrafts(storage).get("ana", "one"), null);
    drafts.clear();
    assert.equal(drafts.get("ana", "one"), null);
    storage.setItem("valid:chat-drafts", "{");
    assert.equal(createDrafts(storage).get("ana", "one"), null);
    const blocked = createDrafts({ getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } });
    blocked.set("ana", "one", { text: "kept here" });
    assert.equal(blocked.get("ana", "one").text, "kept here");
});

test("the oldest of many drafts goes first", () => {
    const drafts = createDrafts(tab());
    for (let index = 0; index < 35; index += 1) drafts.set("ana", `room-${index}`, { text: `${index}` });
    assert.equal(drafts.get("ana", "room-4"), null);
    assert.equal(drafts.get("ana", "room-5").text, "5");
});

test("only the server's messages say how far a room goes; unsent bubbles keep their order after them", () => {
    const messages = [{ id: "m-41", room_sequence: 41 }, { id: "m-42", room_sequence: 42 }];
    for (const id of ["a", "b", "c"]) messages.push({ id: `pending:${id}`, room_sequence: unsentPlace(messages) });
    assert.equal(latestSequence(messages), 42);
    const places = messages.slice(2).map((message) => message.room_sequence);
    assert.deepEqual(places, [...places].sort((left, right) => left - right));
    assert.equal(new Set(places).size, 3);
    assert.ok(places.every((place) => place > 42 && place < 43));
    // A new message arrived meanwhile: the next unsent one goes below it.
    messages.push({ id: "m-43", room_sequence: 43 });
    assert.ok(unsentPlace(messages) > 43);
    assert.equal(latestSequence([]), 0);
    assert.equal(unsentPlace([]), 0.5);
});
