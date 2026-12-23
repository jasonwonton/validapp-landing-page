import assert from "node:assert/strict";
import { test } from "node:test";
import { readVideoReplies, readVideoReplyEntry, videoRepliesEnabled, videoReplyError } from "../../app/for-you/video-replies.js";

const post = { id: "p", kind: "video", owner: { user_id: "other", identity_kind: "alt", username: "other" } };
const config = () => ({ for_you_video_replies_enabled: true });
const selection = () => ({ for_you_mode: "profile", identity_id: "me" });
const video = { id: "v", kind: "video", reply_to: { post_id: "p", username: "other", identity_id: "other" } };
const comment = { id: "c", can_video_reply: true };
const quote = { post_id: "p", comment_id: "c", body: "text", author: { username: "author" } };
const fake = request => ({ userId: () => "viewer", request });

test("a profile may browse replies to photos and videos, never Hangouts or main posts", () => {
    const options = { post, config, selection };
    assert.equal(videoRepliesEnabled(options), true);
    assert.equal(videoRepliesEnabled({ ...options, post: { ...post, kind: "carousel" } }), true);
    for (const change of [
        { config: () => ({}) }, { config: () => ({ ...config(), posting_identities_enabled: false }) },
        { selection: () => null }, { selection: () => ({ ...selection(), for_you_mode: "watch_only" }) },
        { post: { ...post, hangout: {} } }, { post: { ...post, owner: { ...post.owner, username: " " } } },
        { post: { ...post, owner: { ...post.owner, identity_kind: "main" } } },
    ]) assert.equal(videoRepliesEnabled({ ...options, ...change }), false);
});

test("the optional row follows a filtered page and keeps only distinct current videos in server order", async () => {
    const calls = [];
    const { signal } = new AbortController();
    const api = fake(async (path, options) => {
        calls.push(path);
        assert.equal(options.signal, signal);
        assert.equal(options.cache, "no-store");
        return calls.length === 1
            ? { posts: [null, post, { ...video, id: "other", reply_to: { post_id: "elsewhere" } },
                { ...video, id: "old", reply_access_expires_at: 123 }, { ...video, kind: "carousel" }, { ...video, hangout: {} }],
                next_cursor: "a+b", can_reply_with_video: true }
            : { posts: [video, { ...video, id: "v2" }, video], next_cursor: "next", can_reply_with_video: true };
    });
    assert.deepEqual(await readVideoReplies({ api, post, signal }), {
        posts: [video, { ...video, id: "v2" }], next_cursor: "next", can_reply_with_video: true,
    });
    assert.deepEqual(calls, ["/users/viewer/posts/p/video-replies", "/users/viewer/posts/p/video-replies?cursor=a%2Bb"]);
});

test("a disabled page clears the row and a looping cursor stops", async () => {
    const disabled = fake(async () => ({ posts: [video], next_cursor: "c", can_reply_with_video: false }));
    assert.deepEqual(await readVideoReplies({ api: disabled, post }), { posts: [], next_cursor: null, can_reply_with_video: false });
    let reads = 0;
    const api = fake(async () => ({ posts: [], next_cursor: ++reads === 1 ? "b" : "a" }));
    const result = await readVideoReplies({ api, post, cursor: "a" });
    assert.equal(reads, 2);
    assert.equal(result.next_cursor, null);
    assert.notEqual(result.can_reply_with_video, true);
});

test("the camera uses only approved target IDs, never cached quote text or media grants", async () => {
    const calls = [];
    const { signal } = new AbortController();
    const api = fake(async (path, options) => {
        calls.push(path);
        assert.equal(options.signal, signal);
        assert.equal(options.cache, "no-store");
        return calls.length === 1 ? video : { reply_to_comment: quote };
    });
    assert.deepEqual(await readVideoReplyEntry({ api, post, signal }), { kind: "reply", target: "post", post_id: "p" });
    assert.deepEqual(await readVideoReplyEntry({ api, post, comment, signal }), { kind: "reply", target: "comment", post_id: "p", comment_id: "c" });
    assert.deepEqual(calls, ["/users/viewer/posts/p/video-reply-target", "/users/viewer/posts/p/video-reply-target?comment_id=c"]);
});

test("a mismatched, expired, or denied target cannot open the recorder", async () => {
    for (const target of [
        { ...quote, post_id: "different" }, { ...quote, comment_id: "different" }, { ...quote, sticker_display_expires_at: 1 },
    ]) {
        await assert.rejects(readVideoReplyEntry({ api: fake(async () => ({ reply_to_comment: target })), post, comment }), { status: 404 });
    }
    await assert.rejects(readVideoReplyEntry({ api: fake(async () => ({ reply_to_comment: quote })), post }), { status: 404 });
    await assert.rejects(readVideoReplyEntry({ api: fake(async () => ({ reply_to: { ...video.reply_to, post_id: "elsewhere" } })), post }), { status: 404 });
});

test("a viewer change or aborted tap invalidates an in-flight authorization", async () => {
    let viewer = "before";
    const api = { userId: () => viewer, request: async () => { viewer = "after"; return video; } };
    await assert.rejects(readVideoReplyEntry({ api, post }));
    const controller = new AbortController();
    const cancelled = fake(async () => { controller.abort(); return video; });
    await assert.rejects(readVideoReplyEntry({ api: cancelled, post, signal: controller.signal }), { name: "AbortError" });
});

test("a refusal names the right target while transient failures invite a retry", () => {
    assert.equal(videoReplyError({ status: 404 }), "You can't reply to this post with a video.");
    assert.equal(videoReplyError({ status: 403 }, comment), "You can't reply to this comment with a video.");
    for (const status of [0, 401, 408, 429, 500]) assert.equal(videoReplyError({ status }), "Couldn't open the camera. Try again.");
});
