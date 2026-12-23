import assert from "node:assert/strict";
import { test } from "node:test";
import { createFriendsStore } from "../../app/friends/store.js";
import { addGroupFriends } from "../../app/friends/api.js";
import { groupCandidates, groupSummary } from "../../app/chat/group-friends.js";

const member = user_id => ({ user_id, status: "accepted" });
const fixture = (request, getUserId = () => "u1") => createFriendsStore({ getUserId, request });
const pending = { incoming: [member("crossed")], outgoing: [member("asked")] };

test("a paged graph is shared across rooms; skips self, friends, outgoing, unaccepted, forgotten and blocked", async () => {
    let pages = 0;
    const store = fixture(async path => {
        if (path.endsWith("requests")) return pending;
        pages++;
        return path.endsWith("cursor=next") ? { friends: [member("already")], next_cursor: null, total: 2 }
            : { friends: [member("friend")], next_cursor: "next", total: 2 };
    });
    const [known] = await Promise.all([store.groupKnown(), store.groupKnown()]);
    assert.deepEqual(await store.groupKnown(), known);
    assert.equal(pages, 2);
    store.forget("gone");
    const members = ["already", "friend", "asked", "u1", "gone", "blocked", "crossed", "new"].map(member);
    members.push({ ...member("invited"), status: "invited" }, { ...member("blocked2"), is_blocked_by_viewer: true });
    assert.deepEqual(groupCandidates(members, "u1", known, store, id => id === "blocked").map(m => m.user_id), ["crossed", "new"]);
});

test("an incomplete graph, malformed outgoing list or failed read suppresses the chip", async () => {
    let pages = 0;
    const endless = fixture(async path => path.endsWith("requests") ? pending : { friends: [], total: 2001, next_cursor: String(++pages) });
    assert.equal(await endless.groupKnown(), null);
    assert.equal(pages, 4);
    for (const data of [null, { friends: [], total: 2 }, { friends: [{}], total: 1 }]) {
        assert.equal(await fixture(async path => path.endsWith("requests") ? pending : data).groupKnown(), null);
    }
    assert.equal(await fixture(async () => { throw new Error("offline"); }).groupKnown(), null);
    assert.equal(await fixture(async () => ({ friends: [], total: 0 })).groupKnown(), null);
});

test("empty and oversized batches never become a server-wide selection", () => {
    let calls = 0;
    for (const ids of [[], Array.from({ length: 50 }, (_, n) => String(n))]) {
        assert.throws(() => addGroupFriends(() => { calls++; }, "u1", "chat", ids), RangeError);
    }
    assert.equal(calls, 0);
});

test("results count only new requests and crossed acceptances, withholding failures, unselected and unknown ids", () => {
    const status = ["requested", "accepted", "friends", "unavailable", "rate_limited", "other", "requested"];
    const results = status.map((status, index) => ({ user_id: String(index), status }));
    const summary = groupSummary(results, results.slice(0, 6));
    assert.equal(summary.title, "1 request sent · 1 new friend");
    assert.deepEqual(summary.rows.map(r => r.label), ["Requested", "Friends", "Friends"]);
    assert.equal(summary.limited, true);
});

test("a late answer cannot carry requests or friendships to a new session", async () => {
    let resolve, viewer = "u1";
    const store = fixture(() => new Promise(done => { resolve = done; }), () => viewer);
    const sent = store.addGroupFriends("room", [member("target")]);
    store.reset();
    viewer = "u2";
    resolve({ results: [{ user_id: "target", status: "accepted" }] });
    assert.equal(await sent, null);
    assert.equal(store.relation("target"), null);
    assert.deepEqual(store.friendItems(), []);
});
