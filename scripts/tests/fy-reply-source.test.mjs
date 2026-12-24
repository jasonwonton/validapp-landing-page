import assert from "node:assert/strict";
import { test } from "node:test";
import { fixedFrame, movableFrame, replySource } from "../../app/for-you/reply-source.js";

const on = { for_you_video_replies_enabled: true };
const to = { post_id: "p", username: "maya", identity_id: "m", kind: "video" };
const reply = (reply_to) => ({ id: "r", kind: "video", reply_to });

test("a reply to a post has the chip, or its movable card, only while video replies are on", () => {
    assert.equal(replySource(reply(to), {}), null);
    assert.equal(replySource({ id: "x", kind: "video" }, on), null);
    assert.deepEqual(replySource(reply(to), on), {
        kind: "chip", movable: false, placement: undefined, postId: "p", title: "Reply to @maya", hint: "Opens the video this replies to",
    });
    assert.equal(replySource(reply({ ...to, kind: "carousel" }), on).hint, "Opens the post this replies to");
    assert.equal(replySource(reply({ ...to, username: "" }), on).title, "Reply to a video");
    const card = { ...to, native_sticker: true };
    assert.deepEqual([replySource(reply(card), on).kind, replySource(reply(card), on).title], ["card", "Reply to @maya’s video"]);
    assert.equal(replySource(reply({ ...card, kind: "carousel" }), on).title, "Reply to @maya");
});

test("a reply to a comment has the comment, whatever the post switch says", () => {
    const quote = { comment_id: "c", post_id: "p", root_comment_id: "t", body: "how?", author: { user_id: "m", username: "maya" }, native_sticker: true };
    const source = replySource({ ...reply(to), reply_to_comment: quote }, {});
    assert.deepEqual([source.kind, source.title, source.body, source.postId, source.commentId, source.rootCommentId, source.movable],
        ["comment", "Reply to @maya’s comment", "how?", "p", "c", "t", true]);
    assert.equal(replySource({ ...reply(null), reply_to_comment: { ...quote, author: null } }, {}).title, "Reply to a comment");
});

// Numbers from ForYouPlacedSticker and ForYouReplyStickerFrame on a 402 x 874 screen.
test("the card sits where its creator put it, and moves only to stay clear of the rail and caption", () => {
    const phone = { width: 402, height: 874 }, portrait = { width: 720, height: 1565 };
    const first = movableFrame(phone, portrait, true, null);
    assert.ok(Math.abs(first.unit - 1) < .001 && Math.abs(first.width - 301.5) < .1);
    const at = first.at(200, 60);
    assert.ok(Math.abs(at.x - 12) < .1 && Math.abs(at.y - 160) < .1);
    const low = movableFrame(phone, portrait, true, { x: .9, y: .9, scale: 1 }).at(300, 400);
    assert.ok(Math.abs(low.x - (402 * .82 - 300)) < .1 && Math.abs(low.y - (874 * .69 - 400)) < .5);
    // A landscape clip keeps its bars: the card stays on the picture.
    const wide = movableFrame(phone, { width: 1280, height: 720 }, false, null);
    assert.ok(wide.at(50, 20).y > (874 - 402 * 720 / 1280) / 2);
    assert.deepEqual(Object.values(fixedFrame(phone, null, true)).map(Math.round), [12, 160]);
});
