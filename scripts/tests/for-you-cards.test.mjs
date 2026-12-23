import test from "node:test";
import assert from "node:assert/strict";
import { FeedList } from "../../app/for-you/model.js";

const post = (id, feed_source) => ({ id, feed_source, owner: { identity_kind: "alt", user_id: id } });
const append = (list, ...posts) => list.append({ posts });

test("local to popular across pages and replay each add one card, never an extra post", () => {
    for (const source of ["friends", "following", "school", "contacts"]) {
        const list = new FeedList();
        append(list, post("a", source), post("b", "because"));
        append(list, post("a", "global"), post("c", "nearby"), post("d", "global"));
        append(list, post("e", "replay"), post("f", "replay"));
        assert.deepEqual([...list.cards], [["caught-up", "c"], ["replay", "e"]]);
        assert.equal(list.posts.length, 6);
        assert.equal(list.popularPill, false);
        list.removePost("c");
        list.blockOwner("e");
        assert.deepEqual([...list.cards], [["caught-up", "d"], ["replay", "f"]]);
        list.removePost("f");
        append(list, post("g", "replay"));
        assert.deepEqual([...list.cards], [["caught-up", "d"]]);
    }
});

test("the pill uses only the first page's eligible posts and resets per feed session", () => {
    const list = new FeedList();
    list.blockOwner("blocked");
    list.append({ posts: [post("blocked", "school"), post("bad", "following"), post("ok", "global")] }, { playable: p => p.id !== "bad" });
    assert.equal(list.popularPill, true);
    assert.equal(list.cards.size, 0);
    list.reset();
    append(list, post("x", "nearby"), post("b", "friends"), post("c", "global"));
    assert.equal(list.popularPill, false);
    assert.deepEqual([...list.cards], [["caught-up", "c"]]);
    list.reset();
    append(list);
    append(list, post("a", "global"));
    assert.equal(list.popularPill, false);
    assert.equal(list.cards.size, 0);
});
