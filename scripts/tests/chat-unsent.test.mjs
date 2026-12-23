import test from "node:test";
import assert from "node:assert/strict";
import { createDrafts, forgetDrafts, latestSequence, pendingMediaId, unsentPlace, withUnsent } from "../../app/chat/unsent.js";
import { chatTextSendIsRefused, mediaToPrune } from "../../app/chat/outbox.js";
import { roomRows } from "../../app/chat/photo-groups.js";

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

test("a room read again keeps only this viewer's own unsent bubbles", () => {
    const page = [
        { id: "m-1", room_sequence: 1, sender_user_id: "ben", kind: "text" },
        { id: "m-2", room_sequence: 2, sender_user_id: "ana", kind: "text", client_request_id: "arrived" },
        { id: "m-3", room_sequence: 3, sender_user_id: "ana", kind: "memento", memento_ledger_date: "2026-12-23" },
    ];
    const unsent = (id, extra = {}) => ({ id: `pending:${id}`, client_request_id: id, room_sequence: 3.5, sender_user_id: "ana", kind: "text", delivery_state: "failed", ...extra });
    const current = [
        { id: "m-deleted", room_sequence: 2, sender_user_id: "ana", kind: "text", delivery_state: "sent" },
        unsent("arrived"), unsent("waiting"), unsent("sending", { delivery_state: "sending", room_sequence: 3.501 }), unsent("theirs", { sender_user_id: "ben" }),
        unsent("memento:today", { client_request_id: null, kind: "memento", memento_ledger_date: "2026-12-23" }),
        unsent("memento:other", { client_request_id: null, kind: "memento", memento_ledger_date: "2026-12-22" }),
    ];
    const kept = withUnsent(page, current, "ana").slice(page.length).map((message) => message.id);
    assert.deepEqual(kept, ["pending:waiting", "pending:sending", "pending:memento:other"]);
    // A newer page of the room is loaded: they go below it, still in order.
    const later = withUnsent([{ id: "m-90", room_sequence: 90 }, { id: "m-91", room_sequence: 91 }], current, "ana").slice(2);
    assert.ok(later.every((message) => message.room_sequence > 91 && message.room_sequence < 92));
    assert.equal(later[0].id, "pending:arrived");
    assert.ok(later[0].room_sequence < later[1].room_sequence);
});

test("a Story and several chats all wait for a connection; long videos and old uploads don't pile up", () => {
    const now = 1_800_000_000_000, MB = 1024 * 1024;
    const saved = (count, bytes, user = "ana", age = 0) => Array.from({ length: count }, (_, index) => ({
        id: `${user}-${index}`, user_id: user, created_at: now - age - (count - index) * 1000, file_bytes: { byteLength: bytes }, thumbnail_bytes: null,
    }));
    assert.equal(mediaToPrune(saved(12, 8 * MB), now).size, 0);
    assert.deepEqual([...mediaToPrune(saved(14, MB), now)], ["ana-1", "ana-0"]);
    assert.equal(mediaToPrune(saved(3, 50 * MB), now).size, 0);
    assert.deepEqual([...mediaToPrune(saved(5, 50 * MB), now)], ["ana-1", "ana-0"]);
    assert.equal(mediaToPrune(saved(2, MB, "ana", 25 * 3_600_000), now).size, 2);
    assert.equal(mediaToPrune([...saved(12, MB), ...saved(12, MB, "ben")], now).size, 4);
});

test("only an answer that can't change ends a text's retries", () => {
    for (const status of [400, 403, 404, 422]) assert.equal(chatTextSendIsRefused({ status }), true, String(status));
    for (const status of [0, 401, 408, 409, 423, 425, 429, 500, 503]) assert.equal(chatTextSendIsRefused({ status }), false, String(status));
    assert.equal(chatTextSendIsRefused(new TypeError("Failed to fetch")), false);
});

test("a block of photos waiting to go stays whole, once and in its place when the room is read again", () => {
    const said = (sequence, extra) => ({ id: `m-${sequence}`, room_sequence: sequence, sender_user_id: "ben", kind: "text", ...extra });
    const own = (id, place, extra) => ({ id: `pending:${id}`, client_request_id: id, room_sequence: place, sender_user_id: "ana", delivery_state: "failed", status: "active", kind: "photo", ...extra });
    const photos = [0, 1, 2].map((index) => own(`p${index}`, 10.5 + index / 1000, { photo_group_id: "g", photo_index: index, photo_count: 3 }));
    const words = own("words", 10.503, { kind: "text", follows_group: "g" }), later = own("later", 10.504, { kind: "text" });
    const current = [said(10), ...photos, words, later];
    const order = (items) => [...items].sort((left, right) => left.room_sequence - right.room_sequence).map((message) => message.id);

    assert.deepEqual(order(withUnsent([said(10), said(11)], current, "ana")), ["m-10", "pending:p0", "pending:p1", "pending:p2", "pending:words", "pending:later", "m-11"]);
    // A page from after the block: below it, still together and in order.
    const far = withUnsent([said(200), said(201)], current, "ana");
    assert.deepEqual(order(far), ["m-200", "m-201", "pending:p0", "pending:p1", "pending:p2", "pending:words", "pending:later"]);
    assert.equal(roomRows(far.sort((left, right) => left.room_sequence - right.room_sequence)).filter((row) => row.group_photos).length, 1);
    assert.equal(latestSequence(far), 201);
    // The server has the photos by now: only the words are still to go.
    const arrived = [said(10), ...[0, 1, 2].map((index) => said(11 + index, { sender_user_id: "ana", client_request_id: `p${index}`, photo_group_id: "g", photo_index: index, photo_count: 3 }))];
    assert.deepEqual(order(withUnsent(arrived, [said(10), ...photos, words], "ana")).filter((id) => id.startsWith("pending:")), ["pending:words"]);
    // The saved block is one record; its name is no photo's bubble.
    assert.equal(pendingMediaId({ kind: "chat_photo_group", photo_group_id: "g" }), "pending:photos:g");
});

test("twelve full blocks of photos wait like twelve photos do", () => {
    const now = 1_800_000_000_000;
    const blocks = Array.from({ length: 13 }, (_, index) => ({ id: `b${index}`, user_id: "ana", kind: "chat_photo_group", created_at: now - (13 - index) * 1000, file_bytes: { byteLength: 8 * 1024 * 1024 } }));
    assert.deepEqual([...mediaToPrune(blocks, now)], ["b0"]);
});
