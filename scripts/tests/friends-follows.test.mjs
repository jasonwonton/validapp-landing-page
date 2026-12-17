import assert from "node:assert/strict";
import test from "node:test";

import {
    actionLabel, emptyCopy, explainer, filterRows, followTabs, followerReason, followerRows, followingCount, followingRows, shownTab, tabTitle,
} from "../../app/friends/follows.js";

// MyFollowLists / MyFollowsCopy (iOS MyFollowsModel.swift, MyFollowsScreen.swift).

const p = (id, extra = {}) => ({ user_id: id, first_name: id, last_name: "", ...extra });

test("tabs: three, or Friends | Sent with For You profiles; a hidden tab opens as the shown one", () => {
    assert.deepEqual(followTabs({ postingIdentitiesEnabled: false }), ["followers", "following", "friends"]);
    assert.deepEqual(followTabs({ postingIdentitiesEnabled: true }), ["friends", "sent"]);
    assert.equal(shownTab("followers", ["friends", "sent"]), "friends");
    assert.equal(shownTab("following", ["friends", "sent"]), "sent");
    assert.equal(tabTitle("followers", 1234), "1,234 Followers");
    assert.equal(tabTitle("following", null), "Following");
});

test("followers: waiting, then fans, then friends, one row each; friends wait for every fan page", () => {
    const rows = followerRows({ waiting: [p("a"), p("f1")], fans: [p("b"), p("a")], friends: [p("f1"), p("f2")] });
    assert.deepEqual(rows.map((row) => [row.person.user_id, row.kind]), [["a", "waiting"], ["b", "fan"], ["f1", "friend"], ["f2", "friend"]]);
    assert.deepEqual(followerRows({ waiting: [], fans: [p("b")], fansComplete: false, friends: [p("f1")] }).map((row) => row.kind), ["fan"]);
});

test("following: your adds (Following for a public account), then friends", () => {
    const rows = followingRows({ requested: [p("r"), p("z")], publicFollowing: [p("z"), p("y")], friends: [p("f"), p("r2")] });
    assert.deepEqual(rows.map((row) => [row.person.user_id, row.kind]), [["r", "requested"], ["z", "following"], ["y", "following"], ["f", "friend"], ["r2", "friend"]]);
    assert.equal(followingCount(4, 2), 6);
    assert.equal(followingCount(null, 2), null);
});

test("the row's one button and the words", () => {
    assert.equal(actionLabel("friend", "friends"), "Friends");
    assert.equal(actionLabel("friend", "following"), "Friends");
    assert.equal(actionLabel("friend", "followers"), "Remove");
    assert.equal(actionLabel("following", "following"), "Following");
    assert.equal(actionLabel("requested", "sent"), "Requested");
    assert.equal(actionLabel("fan", "followers"), "Remove");
    assert.equal(explainer("followers", true), "People who follow you. Follow back to be friends.");
    assert.equal(explainer("followers", false), "People who follow you. New requests wait in Requests.");
    assert.equal(emptyCopy("sent").title, "No requests waiting");
});

test("why a follower is here: where the add came from, then two ways you're connected", () => {
    assert.equal(followerReason({ source: "link", connection: { in_contacts: true, same_school: true, mutual_count: 3 } }), "Used your add link · In your contacts · Goes to your school");
    assert.equal(followerReason({ source: "group", source_chat_name: " Bio 101 ", connection: {} }), "Added you from Bio 101");
    assert.equal(followerReason({ source: "group", connection: {} }), "Added you from a group chat");
    assert.equal(followerReason({ source: "qr", connection: { mutual_count: 1 } }), "Scanned your QR code · 1 mutual friend");
    assert.equal(followerReason({ source: null, connection: null }), "No mutual friends");
});

test("search: name or @username, any case, accents ignored", () => {
    const rows = [{ person: p("1", { first_name: "Zoë", username: "zoem" }) }, { person: p("2", { first_name: "Ava", username: "avap" }) }];
    assert.deepEqual(filterRows(rows, "zoe").map((row) => row.person.user_id), ["1"]);
    assert.deepEqual(filterRows(rows, "@AVA").map((row) => row.person.user_id), ["2"]);
    assert.equal(filterRows(rows, "  ").length, 2);
});
