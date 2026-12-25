import test from "node:test";
import assert from "node:assert/strict";
import { createReview, items, mediaItems, summaryLines, textItem } from "../../app/settings/sign-out-unsent.js";

// The iPhone's own cases (SignOutUnsentItemsTests.swift), so both say the same.
const NAMES = { liam: { title: "Liam", isGroup: false }, maya: { title: "Maya", isGroup: false }, study: { title: "Study group", isGroup: true } };
const chatName = (id) => NAMES[id] || null;
const item = (kind, chatIds = [], sending = false) => ({ kind, chatIds, sending });
const words = (list, options) => summaryLines(list, chatName, options).map((line) => line.text);

test("each kind reads as what it is", () => {
    assert.deepEqual(words([item("photo", ["liam"])]), ["1 photo to Liam didn't send"]);
    assert.deepEqual(words([item("voiceNote", ["liam"], true)]), ["1 voice note to Liam still sending"]);
    assert.deepEqual(words([item("message", ["study"]), item("message", ["study"])]), ["2 messages in Study group didn't send"]);
    assert.deepEqual(words([item("memento", ["maya"])]), ["1 Memento to Maya didn't send"]);
    assert.deepEqual(words([item("memento", ["maya", "liam", "study"])]), ["1 Memento to 3 chats didn't send"]);
    assert.deepEqual(words([item("storyPost", [], true)]), ["1 Story post still sending"]);
    assert.deepEqual(words(items("memoriesSave", 2, false)), ["2 saves to Memories didn't send"]);
    assert.deepEqual(words(items("playVote", 3, true)), ["3 Play votes still sending"]);
    // A chat the inbox doesn't know is not named.
    assert.deepEqual(words([item("photo", ["elsewhere"])]), ["1 photo didn't send"]);
});

test("a mix groups by kind, chat and status, with what failed first", () => {
    const list = [item("message", ["study"], true), item("photo", ["liam"], true), item("message", ["study"], true), item("photo", ["liam"]), item("storyPost")];
    assert.deepEqual(summaryLines(list, chatName), [
        { text: "1 photo to Liam didn't send", status: "notSent" },
        { text: "1 Story post didn't send", status: "notSent" },
        { text: "1 photo to Liam still sending", status: "sending" },
        { text: "2 messages in Study group still sending", status: "sending" },
    ]);
    // While the sheet waits, the lines drop their status and merge.
    assert.deepEqual(words(list, { withStatus: false }), ["2 photos to Liam", "2 messages in Study group", "1 Story post"]);
});

test("more than four lines end with \"and N more\"", () => {
    const list = [item("photo", ["liam"]), item("voiceNote", ["liam"]), item("message", ["study"]), item("memento", ["maya"]), ...items("storyPost", 2, false), item("playVote", [], true)];
    assert.deepEqual(words(list), ["1 photo to Liam didn't send", "1 voice note to Liam didn't send", "1 message in Study group didn't send", "and 4 more"]);
    assert.equal(summaryLines(list, chatName).at(-1).status, null);
    assert.equal(words(list.slice(0, 4)).length, 4);
    assert.ok(!words(list.slice(0, 4)).at(-1).includes("more"));
});

test("saved records become what they are", () => {
    assert.equal(textItem({ chat_id: "study" }, false).kind, "message");
    assert.equal(textItem({ chat_id: "study", daily_entry_id: "d" }, false).kind, "memento");
    const kinds = (record) => mediaItems({ chat_id: "liam", ...record }, false).map((entry) => entry.kind);
    assert.deepEqual(kinds({ kind: "chat_media", content_type: "image/jpeg" }), ["photo"]);
    assert.deepEqual(kinds({ kind: "chat_media", content_type: "video/mp4" }), ["video"]);
    assert.deepEqual(kinds({ kind: "chat_media", content_type: "audio/webm;codecs=opus" }), ["voiceNote"]);
    assert.deepEqual(kinds({ kind: "story", content_type: "image/jpeg" }), ["storyPost"]);
    assert.deepEqual(kinds({ kind: "chat_photo_group", photos: [{}, {}, {}], caption: { body: "hi" } }), ["photo", "photo", "photo", "message"]);
    // Videos among them; what already went on its own is not unsent.
    assert.deepEqual(kinds({ kind: "chat_photo_group", photos: [{ kind: "photo", sent: true }, { kind: "video" }, { kind: "photo" }] }), ["video", "photo"]);
    assert.deepEqual(mediaItems({ kind: "memento", chat_id: "liam", chat_ids: ["liam", "maya"] }, true)[0].chatIds, ["liam", "maya"]);
    // A paste still being saved is not a send yet.
    assert.deepEqual(kinds({ kind: "pending_paste", content_type: "image/jpeg" }), []);
});

// A source whose items are whatever `list` holds when read.
function outboxes(list, afterRetry = null) {
    const box = { list, retries: 0, chatName, items: async () => box.list, retry: async () => { box.retries += 1; if (afterRetry) box.list = afterRetry; } };
    return box;
}
const review = (box, pause = async () => {}) => createReview(box, box.list, { pause });

test("Try again shows when something didn't send, and signs out once everything went out", async () => {
    const box = outboxes([item("photo", ["liam"]), item("message", ["study"], true)], []);
    const sheet = review(box);
    assert.equal(sheet.message, "These haven't gone out yet. Signing out now discards them.");
    assert.equal(sheet.offersRetry, true);
    assert.equal(sheet.offersWait, false);
    sheet.tryAgain();
    assert.equal(sheet.message, "Trying again. You'll be signed out once everything has gone out.");
    assert.equal(sheet.offersRetry, false);
    assert.deepEqual(sheet.lines.map((line) => line.text), ["1 photo to Liam", "1 message in Study group"]);
    await sheet.settled();
    assert.equal(box.retries, 1);
    assert.equal(sheet.outcome, "signOut");
});

test("Try again that still fails comes back with the list as it is now", async () => {
    const box = outboxes([item("photo", ["liam"]), item("photo", ["liam"]), item("storyPost")], [item("photo", ["liam"])]);
    const sheet = review(box);
    sheet.tryAgain();
    await sheet.settled();
    assert.equal(sheet.outcome, null);
    assert.equal(sheet.phase, "review");
    assert.deepEqual(sheet.lines.map((line) => line.text), ["1 photo to Liam didn't send"]);
    assert.equal(sheet.offersRetry, true);
});

test("Wait shows only when everything is still sending; it retries nothing and follows the list", async () => {
    const box = outboxes([item("message", ["study"], true), item("playVote", [], true)]);
    let pauses = 0;
    const sheet = review(box, async () => { pauses += 1; box.list = box.list.slice(1); });
    assert.equal(sheet.offersRetry, false);
    assert.equal(sheet.offersWait, true);
    sheet.wait();
    assert.equal(sheet.message, "Waiting for these to send. You'll be signed out once they have.");
    await sheet.settled();
    assert.equal(box.retries, 0);
    assert.equal(pauses, 2);
    assert.equal(sheet.outcome, "signOut");
});

test("Wait comes back when what was sending failed", async () => {
    const box = outboxes([item("message", ["study"], true)]);
    const sheet = review(box, async () => { box.list = [item("message", ["study"])]; });
    sheet.wait();
    await sheet.settled();
    assert.equal(sheet.outcome, null);
    assert.deepEqual(sheet.lines.map((line) => line.text), ["1 message in Study group didn't send"]);
    assert.equal(sheet.offersRetry, true);
});

test("the first choice stands, and nothing starts after Cancel", () => {
    const leaving = review(outboxes([item("photo", ["liam"])]));
    leaving.signOutAnyway();
    leaving.cancel();
    assert.equal(leaving.outcome, "signOut");
    const box = outboxes([item("photo", ["liam"])]);
    const staying = review(box);
    staying.cancel();
    staying.tryAgain();
    assert.equal(staying.outcome, "cancel");
    assert.equal(staying.phase, "review");
    assert.equal(box.retries, 0);
});

test("an emptied list never signs out another account", async () => {
    const box = outboxes([item("photo", ["liam"])], []);
    box.current = () => false;
    const sheet = review(box);
    sheet.tryAgain();
    await sheet.settled();
    assert.equal(sheet.outcome, "cancel");
});
