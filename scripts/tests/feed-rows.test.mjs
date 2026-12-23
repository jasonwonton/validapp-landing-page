import { test } from "node:test";
import assert from "node:assert/strict";
import { pickRows } from "../../app/for-you/feed-rows.js";

test("row prefers nearby school and friend posts without replaying a previous row", () => {
    const posts = Array.from({ length: 45 }, (_, id) => ({ id, feed_source: "global" }));
    posts[7].feed_source = "school";
    posts[8].feed_source = "friends";
    posts[13].recommendation = { source: "friends_engaged" };
    posts[43].feed_source = "friends";
    assert.deepEqual(pickRows(posts, 1, new Set([3, 8]), p => p.id !== 2), [7, 13, 1, 4, 5]);
    assert.deepEqual(pickRows(posts, 43, new Set([43]), () => true), [44]);
    assert.deepEqual(pickRows(posts, 45, new Set(), () => true), []);
});
