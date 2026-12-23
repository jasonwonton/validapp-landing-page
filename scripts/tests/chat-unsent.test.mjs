import test from "node:test";
import assert from "node:assert/strict";
import { createDrafts, forgetDrafts } from "../../app/chat/unsent.js";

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
