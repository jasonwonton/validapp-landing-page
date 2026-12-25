// routes/push-links.js: where "your filter is ready" lands. The other links
// are browser-tested (tests/push-links.spec.js).
import assert from "node:assert/strict";
import test from "node:test";
import { openPushLink } from "../../app/routes/push-links.js";

const params = new URLSearchParams("signin=1&tab=feed&open=activity");
function app({ on = true, current = () => true, panel = "feed", open = async () => undefined } = {}) {
    const calls = [];
    return { calls, api: { user: { id: "me" } }, current, state: { activePanel: panel },
        switchPanel: (name, options) => calls.push([name, options.historyMode]),
        activity: () => on ? Promise.resolve({ open: () => { calls.push("list"); return open(); } }) : null };
}

test("the bell's list opens over Chats", async () => {
    const feed = app();
    await openPushLink(params, feed);
    assert.deepEqual(feed.calls, [["chats", "replace"], "list"]);
    const chats = app({ panel: "chats", open: async () => { throw new Error("offline"); } });
    await openPushLink(params, chats);
    assert.deepEqual(chats.calls, ["list"]);
});

test("with Activity off, or another account by now, the person stays on the link's tab", async () => {
    const off = app({ on: false });
    await openPushLink(params, off);
    assert.deepEqual(off.calls, []);
    let checks = 0;
    const left = app({ current: () => ++checks < 2 });
    await openPushLink(params, left);
    assert.deepEqual(left.calls, []);
});

test("a filter that is ready opens the camera with it on, where Make a Filter is on", async () => {
    const id = "0f8fad5b-d9cb-469f-a165-70867728950e", tapped = new URLSearchParams(`${params}&made=${id}`), opened = [];
    const on = { ...app(), openCamera: (options) => opened.push(options) };
    on.state.config = { enable_web_make_a_filter: true };
    await openPushLink(tapped, on);
    assert.deepEqual([opened, on.calls], [[{ filter: { id, mine: true } }], []]);
    on.state.config = {};
    await openPushLink(tapped, on);
    assert.deepEqual([opened.length, on.calls], [1, [["chats", "replace"], "list"]]);
});
