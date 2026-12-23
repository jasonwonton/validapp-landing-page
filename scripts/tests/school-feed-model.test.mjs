import assert from "node:assert/strict";
import test from "node:test";
import { movedHangouts, schoolFeedPage, showSchoolPosts } from "../../app/memento/school-feed-model.js";

const viewerId = "viewer";
const plan = "83006df5-04f9-42d7-bb64-77628403da9f";
const at = "2026-11-14T17:00:00Z";
const postId = key => "b95acb8f-f7c5-4246-8717-004051547ba" + key;
const row = (id, timestamp = at, planId, moved = false) => ({
    item_type: "school_memento_post", question_answer_id: 0, timestamp,
    memento_post: { moved, post: { id: postId(id), hangout: planId ? { plan_id: planId } : null } },
});

test("school posts require the switch and an unfiltered Recent school feed", () => {
    const state = {
        config: { plans_school_post_enabled: true }, feedType: "school", schoolFeedSort: "recent",
        schoolFeedContent: "all", feedSearch: " ", myVotesOnly: false,
    };
    assert.ok(showSchoolPosts(state));
    for (const change of [
        { config: null }, { config: { plans_school_post_enabled: false } }, { feedType: "personal" },
        { schoolFeedSort: "hottest" }, { schoolFeedContent: "tbhs" }, { myVotesOnly: true }, { feedSearch: "a" },
    ]) assert.equal(showSchoolPosts({ ...state, ...change }), false);
});

test("only the original polls page the feed, even with a trailing post or a broken envelope", () => {
    const polls = Array.from({ length: 20 }, (_, i) => ({ question_answer_id: 20 - i, timestamp: at }));
    const items = [row("a"), ...polls, null, row("", at), row("x"), row("c", "bad"), row("d", [at]), { ...row("x"), memento_post: null }, row("b")];
    const page = schoolFeedPage(items, { viewerId, reset: true });
    assert.deepEqual(page.polls, polls);
    assert.deepEqual(page.posts.map(p => p.id), ["a", "b"].map(postId));
    assert.deepEqual(page.posts[0], { id: postId("a"), timestamp: at, moved: false, post: items[0].memento_post.post });
    assert.deepEqual(schoolFeedPage([row("c")], { viewerId, previous: page }).polls, []);
});

test("later copies win, sorted by time then ID, without retaining another viewer's posts", () => {
    const previous = schoolFeedPage([row("b"), row("a"), row("c", "2026-11-14T18:00:00Z")], { viewerId, reset: true });
    const update = row("b", "2026-11-14T20:00:00+01:00");
    const page = schoolFeedPage([row("d"), update], { viewerId, previous });
    assert.deepEqual(page.posts.map(p => p.id), ["b", "c", "a", "d"].map(postId));
    assert.equal(page.posts[0].post, update.memento_post.post);
    assert.deepEqual(previous.posts.map(p => p.id), ["c", "a", "b"].map(postId));
    assert.deepEqual(schoolFeedPage([], { previous, viewerId, reset: true }).posts, []);
    assert.deepEqual(schoolFeedPage([], { previous, viewerId: "other" }).posts, []);
});

test("only valid moved Hangouts from this viewer's first page go into the header", () => {
    const another = "40000000-0000-0000-0000-000000000000";
    const first = schoolFeedPage([
        row("a", at, plan, true), row("b", at, another), row("c", at, plan, true),
        row("d", at, plan + ",junk", true), row("e", at, [another], true), row("f", at, another, "true"),
    ], { viewerId, reset: true });
    const next = schoolFeedPage([row("0", at, another, true)], { previous: first, viewerId });
    assert.deepEqual(movedHangouts(first, viewerId, false), [plan]);
    assert.deepEqual(movedHangouts(next, viewerId, false), [plan]);
    assert.deepEqual(movedHangouts(next, viewerId, true), []);
    assert.deepEqual(movedHangouts(next, "other", false), []);
    assert.deepEqual(movedHangouts(null, viewerId, true), []);
    assert.deepEqual(schoolFeedPage([], { previous: next, viewerId, reset: true }).moved, []);
});

test("a broken photo list or malformed Hangout cannot take the School feed down", () => {
    const bad = [row("0"), row("1", at, "wrong"), row("2", at, plan), row("3", at, plan)];
    bad[0].memento_post.post.media = {};
    bad[2].memento_post.post.hangout.items = [null];
    bad[3].memento_post.post.hangout.people = { name: "not a list" };
    const poll = { question_answer_id: 2 };
    const result = schoolFeedPage([...bad, poll, row("4")], { viewerId, reset: true });
    assert.deepEqual(result.polls, [poll]);
    assert.deepEqual(result.posts.map(item => item.id), [postId("4")]);
});
