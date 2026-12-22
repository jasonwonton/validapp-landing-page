import assert from "node:assert/strict";
import { test } from "node:test";
import { createStoryViewReceipts } from "../../app/stories/view-receipts.js";

const accepted = ids => ({ views: ids.map(story_id => ({ story_id, created: true })) });
const refused = status => Object.assign(new Error("refused"), { status });
const segment = id => ({ id, viewer_has_viewed: false });

function fixture(batch, single) {
    const api = { recordStoryViews: batch, recordStoryView: single, sessionRevision: 1 };
    const user = { id: "viewer" };
    const config = { enable_stories: true, enable_web_stories: true };
    const draws = [];
    const queue = createStoryViewReceipts({ api, getUser: () => user, getConfig: () => config, onViewed: () => draws.push(1) });
    function show(...segments) {
        const item = segments.length === 1 ? segments[0] : { viewer_has_viewed: false };
        const author = { items: [item], has_unviewed: true };
        queue.record(author, item, segments);
        return author;
    }
    return { queue, show, user, api, config, draws };
}

test("a recording and a fast run of taps share requests of up to 50, with one in flight and one rail redraw per batch", async () => {
    const calls = [];
    let resume;
    const first = new Promise(resolve => { resume = resolve; });
    const { queue, show, draws } = fixture(async (owner, ids) => {
        assert.equal(owner, "viewer");
        calls.push(ids);
        if (calls.length === 1) await first;
        return accepted(ids);
    });
    const recording = show(segment("a"), segment("b"), { id: "old", viewer_has_viewed: true });
    const duplicate = show(segment("0"));
    const next = Array.from({ length: 51 }, (_, i) => show(segment(String(i))));
    assert.deepEqual(calls, [["a", "b"]]);
    assert.equal(recording.has_unviewed, true);
    resume();
    await queue.settled();
    assert.deepEqual(calls.map(ids => ids.length), [2, 50, 1]);
    assert.equal(draws.length, 3);
    assert.equal(duplicate.has_unviewed, true);
    assert.equal(recording.has_unviewed, false);
    assert.ok(next.every(author => !author.has_unviewed));
    assert.equal(show(segment("a")).has_unviewed, false);
    assert.equal(calls.length, 3);
});

test("skip own and feed-viewed items but a chat's placeholder still records a real view", async () => {
    const calls = [];
    const { queue, show } = fixture(async (_, ids) => { calls.push(ids); return accepted(ids); });
    queue.record({ is_owner: true }, {}, [segment("mine")]);
    show({ id: "seen", viewer_has_viewed: true });
    show({ id: "chat", viewer_has_viewed: true, sharedFromChat: true });
    await queue.settled();
    assert.deepEqual(calls, [["chat"]]);
});

for (const status of [404, 405]) test(`a ${status} uses the old route once per segment and remembers the fallback`, async () => {
    const calls = [];
    const { queue, show } = fixture(async () => { calls.push("batch"); throw refused(status); }, async (_, id) => {
        calls.push(id);
        if (id === "gone") throw refused(404);
    });
    const first = show(segment("gone"), segment("b"));
    await queue.settled();
    const second = show(segment("c"));
    await queue.settled();
    assert.deepEqual(calls, ["batch", "gone", "b", "c"]);
    assert.equal(first.has_unviewed, true);
    assert.equal(second.has_unviewed, false);
});

test("a busy server gets neither a retry loop nor a burst of singles, and retries stop after three attempts", async () => {
    const calls = [];
    const { queue, show } = fixture(async (_, ids) => { calls.push(ids); throw refused(503); }, async () => calls.push("single"));
    for (const id of ["a", "b", "c", "d"]) {
        show(segment(id));
        await queue.settled();
    }
    assert.deepEqual(calls, [["a"], ["b", "a"], ["c", "b", "a"], ["d", "c", "b"]]);
});

test("a transient failure rides along with the next view, and omitted ids never count as accepted", async () => {
    let count = 0;
    const { queue, show } = fixture(async (_, ids) => {
        if (++count === 1) throw refused(503);
        return accepted(ids.filter(id => id !== "hidden"));
    });
    const first = show(segment("first"));
    await queue.settled();
    assert.equal(first.has_unviewed, true);
    const second = show(segment("second"), segment("hidden"));
    await queue.settled();
    assert.equal(first.has_unviewed, false);
    assert.equal(second.has_unviewed, true);
    show(segment("hidden"));
    await queue.settled();
    assert.equal(count, 2);
});

for (const change of ["account", "session", "disabled", "reset"]) test(`${change} change ignores late receipts and cancels queued writes`, async () => {
    const calls = [];
    const { queue, show, user, api, config, draws } = fixture(async (_, ids) => { calls.push(ids); return accepted(ids); });
    const author = show(segment("first"));
    show(segment("queued"));
    if (change === "reset") queue.reset();
    if (change === "account") user.id = "other";
    if (change === "session") api.sessionRevision++;
    if (change === "disabled") config.enable_web_stories = false;
    await queue.settled();
    assert.deepEqual(calls, [["first"]]);
    assert.equal(draws.length, 0);
    assert.equal(author.has_unviewed, true);
});
