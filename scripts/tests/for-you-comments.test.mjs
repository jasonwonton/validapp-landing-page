// For You comments' state (app/for-you/comments-model.js), as the iPhone's
// ForYouCommentsModelTests check it. Run: node --test scripts/tests/for-you-comments.test.mjs
import assert from "node:assert/strict";
import test from "node:test";

import {
    CommentsModel, FlaggedModel, commentActions, deleteMessage, errorMessage, graphemeCount, profileRefusal,
    refusalText, reviewLine, sheetTitle, threadToggleText,
} from "../../app/for-you/comments-model.js";

const ME = "u-me";
const comment = (id, extra = {}) => ({
    id, post_id: "p1", body: `body ${id}`, created_at: "2026-12-16T10:00:00Z", like_count: 0, liked: false,
    author: { user_id: `a-${id}`, username: `user${id}`, identity_kind: "alt", is_mine: false },
    by_post_owner: false, held: false, can_delete: false, root_comment_id: null, parent_comment_id: null, reply_count: 0, ...extra,
});
const failure = (status, detail) => Object.assign(new Error("failed"), { status, detail });

function fakeData(overrides = {}) {
    const calls = [];
    const data = {
        calls,
        comments: async (postId, options) => { calls.push(["comments", options]); return { comments: [comment("c1", { reply_count: 2 }), comment("c2")], can_comment: true, next_cursor: null }; },
        replies: async (id, options) => { calls.push(["replies", id, options]); return { replies: [comment("r1", { root_comment_id: id, parent_comment_id: id })], next_cursor: options.cursor ? null : "n2" }; },
        add: async (postId, payload) => { calls.push(["add", payload]); return comment("new", { body: payload.body, author: { user_id: "i-me", username: "me", identity_kind: "alt", is_mine: true }, can_delete: true, root_comment_id: payload.parentId ? "c1" : null }); },
        remove: async (id) => { calls.push(["remove", id]); },
        setLike: async (id, liked) => { calls.push(["like", id, liked]); return liked ? 1 : 0; },
        report: async (id, reason) => { calls.push(["report", id, reason]); },
        requestReview: async () => { calls.push(["review"]); },
        blockAuthor: async (identityId, commentId) => { calls.push(["block", identityId, commentId]); },
        context: async () => { throw failure(404, { code: "comment_unavailable" }); },
        filtered: async () => ({ comments: [], next_cursor: null }),
        show: async () => null,
        ...overrides,
    };
    return data;
}

async function loaded(overrides = {}, post = { id: "p1", counts: { comments: 4 } }) {
    const deltas = [];
    const data = fakeData(overrides);
    const model = new CommentsModel({ userId: ME, post, data, onCountChange: (delta) => deltas.push(delta) });
    model.setRequiresProfile(true);
    model.setIdentity({ id: "i-me", username: "me" });
    await model.load();
    return { model, data, deltas };
}

test("the iPhone's words", () => {
    assert.equal(refusalText("comments_followers_only"), "Only followers can comment. Follow this profile to comment.");
    assert.equal(refusalText("anything"), "You can't comment on this post.");
    assert.equal(sheetTitle(0), "Comments");
    assert.equal(sheetTitle(1), "1 comment");
    assert.equal(sheetTitle(1500), "1.5K comments");
    assert.equal(threadToggleText(1, false), "View 1 reply");
    assert.equal(threadToggleText(3, false), "View 3 replies");
    assert.equal(threadToggleText(2, true), "View 2 more");
    assert.equal(deleteMessage(0), "");
    assert.equal(deleteMessage(1), "Its reply goes with it.");
    assert.equal(deleteMessage(4), "Its 4 replies go with it.");
    assert.equal(reviewLine("requested"), "Only you can see this · Review requested");
    assert.equal(graphemeCount("👍🏽ok"), 3);
});

test("CommentAction.available: the menu's rows in order", () => {
    const titles = (options) => commentActions(options).map((action) => action.title);
    assert.deepEqual(titles({ mine: false, canReply: true, hasText: true, canDelete: false, blockName: "@x" }), ["Reply", "Copy text", "Report…", "Block @x"]);
    assert.deepEqual(titles({ mine: true, canReply: true, hasText: true, canDelete: true, blockName: "@me" }), ["Reply", "Copy text", "Delete comment"]);
    assert.deepEqual(titles({ mine: false, canReply: false, hasText: false, canDelete: true, blockName: null }), ["Report…", "Delete comment"]);
});

test("UserFacingError: the server's sentence, else the status's line", () => {
    assert.equal(errorMessage(failure(429, { code: "posts_rate_limited", message: "Too many tries. Wait a moment and try again." })), "Too many tries. Wait a moment and try again.");
    assert.equal(errorMessage(failure(503, "<html>oops</html>")), "Valid is temporarily unavailable. Please try again shortly.");
    assert.equal(errorMessage(failure(403, {})), "You don't have access to that anymore.");
    assert.equal(errorMessage(Object.assign(new TypeError("Failed to fetch"), { status: 0 })), "Couldn't reach Valid. Check your connection, then try again.");
    assert.deepEqual(profileRefusal(failure(403, { code: "for_you_profile_not_follower", message: "Switch to a profile that follows @a to do this." })),
        { title: "Can’t do this as this profile", message: "Switch to a profile that follows @a to do this.", offersSwitch: true });
});

test("send: shown at once and counted, then the server's comment in the same row", async () => {
    let release;
    const { model, deltas, data } = await loaded({
        add: (postId, payload) => new Promise((resolve) => { release = () => resolve(comment("s1", { body: payload.body, author: { user_id: "i-me", username: "me", identity_kind: "alt", is_mine: true } })); data.calls.push(["add", payload]); }),
    });
    model.draft = "  hi there  ";
    const sending = model.send();
    assert.equal(model.comments[0]._pending, true);
    assert.equal(model.comments[0].body, "hi there");
    assert.equal(model.draft, "");
    assert.deepEqual(deltas, [1]);
    release();
    await sending;
    assert.equal(model.comments[0].id, "s1");
    assert.equal(model.comments[0]._localId, data.calls.find((call) => call[0] === "add")[1].requestId);
    assert.equal(data.calls.find((call) => call[0] === "add")[1].nudge, "ask");
    assert.equal(model.title, "5 comments");
});

test("a held comment shows to its author, uncounted", async () => {
    const { model, deltas } = await loaded({ add: async () => comment("h1", { held: true, review: "available", author: { user_id: "i-me", is_mine: true } }) });
    model.draft = "hmm";
    await model.send();
    assert.equal(model.comments[0].held, true);
    assert.deepEqual(deltas, [1, -1]);
});

test("a refused send: taken back, the words and the reply return; Send again reuses the request id", async () => {
    let attempts = 0;
    const ids = [];
    const { model, deltas } = await loaded({
        add: async (postId, payload) => { ids.push(payload.requestId); attempts += 1; if (attempts === 1) throw failure(429, { code: "posts_rate_limited", message: "Too many tries. Wait a moment and try again." }); return comment("ok", { root_comment_id: "c1", parent_comment_id: "c1", author: { user_id: "i-me", is_mine: true } }); },
    });
    model.startReply(model.comments[0]);
    model.draft = "again";
    await model.send();
    assert.equal(model.draft, "again");
    assert.equal(model.replyTarget.id, "c1");
    assert.deepEqual(model.alert, { title: "Something went wrong", message: "Too many tries. Wait a moment and try again." });
    assert.deepEqual(deltas, [1, -1]);
    assert.equal(model.comments.find((item) => item.id === "c1").reply_count, 2);
    await model.send();
    assert.equal(ids[0], ids[1]);
});

test("403 closes the composer with the iPhone's line", async () => {
    const { model } = await loaded({ add: async () => { throw failure(403, { code: "comments_followers_only", message: "Only followers can comment." }); } });
    model.draft = "x";
    await model.send();
    assert.equal(model.canComment, false);
    assert.equal(model.refusal, "Only followers can comment. Follow this profile to comment.");
});

test("the nudge: nothing posted; Edit marks the next send edited; Post anyway sends posted_anyway", async () => {
    const answers = [];
    const { model } = await loaded({
        add: async (postId, payload) => { answers.push(payload.nudge); if (payload.nudge !== "posted_anyway") throw failure(409, { code: "comment_nudge", message: "" }); return comment("n1", { held: true, author: { user_id: "i-me", is_mine: true } }); },
    });
    model.draft = "you loser";
    await model.send();
    assert.equal(model.nudge.text, "you loser");
    assert.equal(model.nudge.message, "Comments like this can hurt the person who posted. Want to change it before it goes up?");
    assert.equal(model.comments.some((item) => item._pending), false);
    model.editAfterNudge();
    assert.equal(model.draft, "you loser");
    await model.send();
    await model.postAnyway();
    assert.deepEqual(answers, ["ask", "edited", "posted_anyway"]);
    assert.equal(model.nudge, null);
});

test("for_you_profile_required asks for setup; not a follower asks to switch", async () => {
    const { model } = await loaded({ add: async () => { throw failure(403, { code: "for_you_profile_required" }); } });
    model.draft = "x";
    await model.send();
    assert.equal(model.needsProfileToSend, true);
    assert.equal(model.alert, null);
});

test("like: at once, the server's count; refused: back", async () => {
    const { model } = await loaded();
    await model.toggleLike(model.comments[1]);
    assert.equal(model.comments[1].liked, true);
    assert.equal(model.comments[1].like_count, 1);
    const failing = await loaded({ setLike: async () => { throw failure(500, "x"); } });
    await failing.model.toggleLike(failing.model.comments[1]);
    assert.equal(failing.model.comments[1].liked, false);
    assert.equal(failing.model.comments[1].like_count, 0);
});

test("delete: a top comment takes its replies; refused: back where it was", async () => {
    const { model, deltas } = await loaded({ comments: async () => ({ comments: [comment("c1", { can_delete: true, reply_count: 2 }), comment("c2")], can_comment: true }) });
    assert.equal(await model.delete(model.comments[0]), true);
    assert.deepEqual(deltas, [-3]);
    assert.deepEqual(model.notice, { kind: "done", title: "Comment deleted" });
    const failing = await loaded({
        comments: async () => ({ comments: [comment("c1"), comment("c2", { can_delete: true })], can_comment: true }),
        remove: async () => { throw failure(500, "x"); },
    });
    assert.equal(await failing.model.delete(failing.model.comments[1]), false);
    assert.deepEqual(failing.model.comments.map((item) => item.id), ["c1", "c2"]);
    assert.equal(failing.model.notice.title, "Couldn't delete the comment");
});

test("report: out of this viewer's list and the title, not the rail; a failure puts it back", async () => {
    const { model, deltas } = await loaded();
    assert.equal(await model.report(model.comments[0], "spam"), true);
    assert.deepEqual(deltas, []);
    assert.equal(model.hiddenForViewer, 3);
    assert.equal(model.title, "1 comment");
    const failing = await loaded({ report: async () => { throw failure(429, "x"); } });
    await failing.model.report(failing.model.comments[0], "spam");
    assert.equal(failing.model.comments[0].id, "c1");
    assert.equal(failing.model.hiddenForViewer, 0);
    assert.equal(failing.model.notice.detail, "You've sent a lot of reports. Try again in a little while.");
});

test("block: their comments leave, and For You is told", async () => {
    const blocked = [];
    const data = fakeData();
    const model = new CommentsModel({ userId: ME, post: { id: "p1", counts: { comments: 2 } }, data, onBlocked: (id) => blocked.push(id) });
    await model.load();
    assert.equal(await model.blockAuthor(model.comments[1]), true);
    assert.deepEqual(blocked, ["a-c2"]);
    assert.deepEqual(model.comments.map((item) => item.id), ["c1"]);
    assert.equal(model.notice.title, "Blocked @userc2");
});

test("threads: open, page with the cursor, hide and reopen without a read", async () => {
    const { model, data } = await loaded();
    await model.loadReplies(model.comments[0]);
    assert.equal(model.shownReplies(model.comments[0]).length, 1);
    assert.equal(model.hiddenReplyCount(model.comments[0]), 1);
    await model.loadReplies(model.comments[0]);
    assert.deepEqual(data.calls.filter((call) => call[0] === "replies").map((call) => call[2]), [{ offset: 0 }, { cursor: "n2" }]);
    model.hideReplies(model.comments[0]);
    assert.equal(model.shownReplies(model.comments[0]).length, 0);
    await model.loadReplies(model.comments[0]);
    assert.equal(data.calls.filter((call) => call[0] === "replies").length, 2);
});

test("a gone notification comment says so", async () => {
    const { model } = await loaded();
    await model.focus("missing");
    assert.equal(model.focusNotice, "unavailable");
});

test("flagged: Show puts it back for everyone; a missing Show turns it off", async () => {
    const shown = [];
    const notices = [];
    const flagged = new FlaggedModel({
        postId: "p1", onShown: (item) => shown.push(item.id), onNotice: (notice) => notices.push(notice.title),
        data: { filtered: async () => ({ comments: [comment("f1", { can_delete: true })], next_cursor: null }), show: async () => comment("f1"), remove: async () => {} },
    });
    await flagged.load();
    assert.equal(flagged.isAvailable, true);
    await flagged.show(flagged.comments[0]);
    assert.deepEqual(shown, ["f1"]);
    assert.deepEqual(notices, ["Comment shown"]);
    const old = new FlaggedModel({ postId: "p1", data: { filtered: async () => ({ comments: [comment("f2")] }), show: async () => { throw failure(405, ""); } }, onNotice: (notice) => notices.push(notice.title) });
    await old.load();
    await old.show(old.comments[0]);
    assert.equal(old.canShow, false);
    assert.equal(notices.at(-1), "Show isn't available yet");
});

test("@ suggestions: the handle being typed at the caret, and the pick in its place", async () => {
    const { typedHandle, insertMention } = await import("../../app/for-you/comments-model.js");
    assert.deepEqual(typedHandle("hi @ma"), { handle: "ma", start: 3, end: 6 });
    assert.equal(typedHandle("maya@x"), null);
    assert.equal(typedHandle("hi @"), null);
    assert.equal(typedHandle("hi @mayamakes", 6), null, "inside a word");
    assert.deepEqual(typedHandle("@ma rest", 3), { handle: "ma", start: 0, end: 3 });
    assert.deepEqual(insertMention("hi @ma", null, "maya.makes"), { text: "hi @maya.makes ", cursor: 15 });
    assert.deepEqual(insertMention("hi @ma there", 6, "maya"), { text: "hi @maya there", cursor: 9 });
});

test("a comment's links: resolved @handles only, #tags the server would store, never inside a web link", async () => {
    const { commentLinks, normalizeTag } = await import("../../app/for-you/comments-model.js");
    const mentions = [{ username: "maya", identity_id: "i1" }];
    assert.deepEqual(commentLinks("yo @Maya. and @nobody", mentions), [{ start: 3, end: 8, kind: "mention", identityId: "i1" }]);
    assert.deepEqual(commentLinks("me@maya.com", mentions), []);
    assert.deepEqual(commentLinks("#Skate #fyp site.com/#about #12 #a", [], { tags: true }).map((span) => span.tag), ["skate"]);
    assert.deepEqual(commentLinks("#skate", [], { tags: false }), []);
    assert.equal(normalizeTag("#Homecoming"), "homecoming");
    assert.equal(normalizeTag("viral"), null);
});

test("a photo is checked before the comment goes out; blocked keeps it out, a failed check reruns on the same upload", async () => {
    const { CommentImageError } = await import("../../app/for-you/comments-model.js");
    const calls = [];
    let next = "failed";
    const { model } = await loaded({
        uploadPhoto: async () => { calls.push("upload"); return { id: "img1", state: next }; },
        retryCheck: async (id) => { calls.push(`check:${id}`); return { id, state: "passed" }; },
        add: async (postId, payload) => { calls.push(`add:${payload.imageId}`); return comment("withImage", { author: { user_id: "i-me", is_mine: true } }); },
    });
    await model.attachPhoto({}, async () => ({ blob: { size: 1 }, url: "blob:one", width: 10, height: 10 }));
    assert.equal(model.images.attachment.kind, "photo");
    model.draft = "";
    await model.send();
    assert.equal(model.alert.title, "Couldn't check this image");
    assert.equal(model.images.attachment.url, "blob:one");
    model.alert = null;
    await model.send();
    assert.deepEqual(calls, ["upload", "check:img1", "add:img1"]);
    assert.ok(CommentImageError);
});

test("a GIF goes instead of an image; gif_unavailable says pick another; age hides GIFs", async () => {
    const answers = [];
    const { model } = await loaded({ add: async (postId, payload) => { answers.push(payload.gifId); throw failure(409, { code: "gif_unavailable" }); } });
    model.attachGif({ id: "g1", still_url: "x" });
    await model.send();
    assert.deepEqual(answers, ["g1"]);
    assert.equal(model.gifs.errorMessage, "That GIF isn't available anymore. Pick another one.");
    assert.equal(model.gifs.attachment, null);
    const aged = await loaded({ add: async () => { throw failure(403, { code: "giphy_gifs_age" }); } });
    aged.model.attachGif({ id: "g2" });
    await aged.model.send();
    assert.equal(aged.model.gifs.blocked, true);
    assert.equal(aged.model.gifs.errorMessage, "GIFs aren't available on your account.");
});

test("rapid heart taps on a comment keep one write in flight and the confirmed count on rollback", async () => {
    const writes = [];
    let accept;
    const { model } = await loaded({ setLike: (id, liked) => {
        writes.push(liked);
        if (liked) return new Promise(resolve => { accept = resolve; });
        throw failure(503, "try again");
    } });
    const first = model.toggleLike(model.comments[1]);
    const last = model.toggleLike(model.comments[1]);
    assert.deepEqual(writes, [true]);
    assert.equal(model.comments[1].liked, false);
    accept(14);
    await Promise.all([first, last]);
    assert.deepEqual(writes, [true, false]);
    assert.equal(model.comments[1].liked, true);
    assert.equal(model.comments[1].like_count, 14);
});

test("comment hearts coalesce repeated taps and discard a pending undo after sign-out", async () => {
    for (const signedOut of [true, false]) {
        let accept;
        const writes = [];
        const { model } = await loaded({ setLike: (id, liked) => {
            writes.push(liked);
            return new Promise(resolve => { accept = resolve; });
        } });
        const first = model.toggleLike(model.comments[1]);
        model.toggleLike(model.comments[1]);
        if (signedOut) model.canWriteLike = () => false;
        else model.toggleLike(model.comments[1]);
        accept(11);
        await first;
        assert.deepEqual(writes, [true]);
        if (!signedOut) assert.equal(model.comments[1].like_count, 11);
    }
});
