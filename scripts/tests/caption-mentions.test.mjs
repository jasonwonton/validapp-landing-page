import { test } from "node:test";
import assert from "node:assert/strict";
import { activeMentionQuery, inferredMentions, insertMention, mentionMatches, reconcileMentions, spokenCaption, validatedMentions } from "../../app/camera/caption-mentions.js";
import { mergedStoryTags } from "../../app/camera/review-editor.js";

test("the @query being typed (CaptionMentionEditing.activeQuery)", () => {
    assert.deepEqual(activeMentionQuery("hi @ma", 6), { location: 3, length: 3, text: "ma" });
    assert.equal(activeMentionQuery("me@school", 9), null);
    assert.equal(activeMentionQuery("hi @ma ya", 9), null);
    assert.equal(activeMentionQuery("@Maya Chen", 10, [{ user_id: "u", location: 0, length: 10 }]), null);
});

test("insert, reconcile and read back", () => {
    const query = activeMentionQuery("hi @ma", 6);
    const inserted = insertMention({ userId: "u1", name: "Maya  Chen", query, text: "hi @ma", mentions: [], characterLimit: 160 });
    assert.equal(inserted.text, "hi @Maya Chen ");
    assert.deepEqual(inserted.mentions, [{ user_id: "u1", location: 3, length: 10 }]);
    assert.equal(inserted.cursor, 14);
    // Deleting into the token takes it all.
    const deleted = reconcileMentions("hi @Maya Chen", "hi @Maya Che", inserted.mentions);
    assert.deepEqual(deleted, { text: "hi ", mentions: [] });
    // Typing inside drops the mention but keeps the text.
    assert.deepEqual(reconcileMentions("hi @Maya Chen", "hi @Mayxa Chen", inserted.mentions).mentions, []);
    // Text before shifts it.
    assert.deepEqual(reconcileMentions("hi @Maya Chen", "oh hi @Maya Chen", inserted.mentions).mentions, [{ user_id: "u1", location: 6, length: 10 }]);
    assert.equal(spokenCaption("hi @Maya Chen!", [{ user_id: "u1", location: 3, length: 10 }]), "hi mention, Maya Chen!");
});

test("inferred from a Story's tags, whole words only; validation drops bad spans", () => {
    assert.deepEqual(inferredMentions("with @Maya Chen and @Maya Chenx", [{ user_id: "u1", name: "Maya Chen" }]), [{ user_id: "u1", location: 5, length: 10 }]);
    assert.deepEqual(validatedMentions([{ user_id: "u", location: 0, length: 3 }], "abc"), []);
    assert.ok(mentionMatches("mä", "Maya Chen", null)); // accents ignored, as on iOS
    assert.ok(!mentionMatches("ya", "Maya Chen", null));
    assert.ok(mentionMatches("che", "Maya Chen", null));
    assert.ok(mentionMatches("ma", "Zed", "maya_c"));
});

test("Story tags: mentions first, then picks, each once, at most five", () => {
    assert.deepEqual(mergedStoryTags(["a", "b"], ["b", "c", "d", "e", "f"]), ["a", "b", "c", "d", "e"]);
});
