import assert from "node:assert/strict";
import test from "node:test";
import { displayRow } from "../../app/chat/photo-groups.js";
import { currentChoice, plainHearts, reactionMarks, rowLayout, rowStickers, withChoice, withServerReactions } from "../../app/chat/sticker-reactions.js";

const sticker = (id) => ({ sticker_id: id, image_url: `https://media.test/${id}.webp` });
const message = (extra) => ({ id: "m", reaction_count: 0, reaction_summary: {}, current_user_reaction: null, ...extra });
const ids = (list) => list.map((item) => item.sticker_id || item);

test("love counts plain hearts and stickers together", () => {
    const row = message({ reaction_count: 5, reaction_summary: { love: 4, fire: 1 }, reaction_stickers: { count: 3, newest: [sticker("a"), sticker("b")], mine: null } });
    assert.equal(plainHearts(row), 1);
    assert.deepEqual(ids(reactionMarks(row)), ["a", "b", "fire"], "the newest stickers, then the kinds, three at most");
    assert.deepEqual(ids(reactionMarks({ ...row, reaction_summary: { love: 3 } })), ["a", "b"], "no heart when every heart is a sticker");
    assert.deepEqual(reactionMarks({ ...row, reaction_summary: { love: 3 }, reaction_stickers: { count: 3, newest: [], mine: null } }), ["love"]);
});

test("choosing, swapping and taking off a sticker keep the counts right", () => {
    const start = message({ reaction_count: 2, reaction_summary: { love: 2 }, reaction_stickers: { count: 1, newest: [sticker("theirs")], mine: null } });
    const mine = withChoice(start, sticker("mine"));
    assert.equal(mine.reaction_count, 3);
    assert.equal(mine.reaction_summary.love, 3);
    assert.equal(plainHearts(mine), 1);
    assert.equal(currentChoice(mine).sticker_id, "mine");
    assert.deepEqual(ids(mine.reaction_stickers.newest), ["mine", "theirs"]);
    const other = withChoice(mine, sticker("other"));
    assert.equal(other.reaction_count, 3);
    assert.deepEqual(ids(other.reaction_stickers.newest), ["other", "theirs"]);
    const heart = withChoice(other, "love");
    assert.equal(currentChoice(heart), "love");
    assert.equal(heart.reaction_count, 3);
    assert.equal(plainHearts(heart), 2);
    const fire = withChoice(other, "fire");
    assert.deepEqual(fire.reaction_summary, { love: 2, fire: 1 });
    assert.deepEqual(withChoice(other, null), start);
    assert.equal(withChoice(withChoice(message(), sticker("mine")), null).reaction_stickers, null);
});

test("an answer without reaction_stickers clears the sticker shown and nothing else", () => {
    const row = withChoice(message({ body: "hi", saved_in_chat: true }), sticker("mine"));
    const next = withServerReactions(row, { id: "m", body: "old", reaction_count: 1, reaction_summary: { love: 1 }, current_user_reaction: "love" });
    assert.equal(next.reaction_stickers, null);
    assert.equal(currentChoice(next), "love");
    assert.equal(plainHearts(next), 1);
    assert.equal(next.body, "hi");
    assert.equal(next.saved_in_chat, true);
});

test("a block of photos shows its stickers as one", () => {
    const photos = [
        message({ id: "1", reaction_count: 1, reaction_summary: { love: 1 }, reaction_stickers: { count: 1, newest: [sticker("theirs")], mine: null } }),
        withChoice(message({ id: "2" }), sticker("mine")),
    ];
    const row = displayRow({ id: "1", group_photos: photos }, (photo) => photo);
    assert.equal(row.reaction_count, 2);
    assert.equal(plainHearts(row), 0);
    assert.equal(row.reaction_stickers.count, 2);
    assert.equal(currentChoice(row).sticker_id, "mine");
});

test("the row leads with their newest eight, after the one on the message", () => {
    const own = [..."abcdefghij"].map(sticker);
    assert.deepEqual(ids(rowStickers(own, null)), [..."abcdefgh"]);
    assert.deepEqual(ids(rowStickers(own, sticker("b"))), [..."bacdefgh"]);
    assert.deepEqual(ids(rowStickers(own, sticker("j"))), [..."jabcdefgh"]);
    assert.deepEqual(rowStickers([], null), []);
});

test("tiles sit side by side while they fit, then slide with half of the next in sight", () => {
    // The six on the narrowest phone.
    assert.deepEqual(rowLayout(234, 6), { tile: (234 - 20) / 6, slides: false });
    const { tile, slides } = rowLayout(256, 14);
    assert.equal(slides, true);
    assert.ok(tile >= 44);
    const whole = Math.floor(256 / (tile + 4));
    assert.ok(Math.abs(256 - whole * (tile + 4) - tile / 2) < .01);
});
