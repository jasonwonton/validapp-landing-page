import assert from "node:assert/strict";
import { test } from "node:test";
import { ValidAPI } from "../../app/api.js";
import { createChatRealtime } from "../../app/chat/realtime.js";

// "valid:chat-stream": when the event stream should be open and isn't, for
// "Connecting…" (ConnectionIndicatorSource.streamIsExpected / streamIsConnected).
test("the stream says when it is down, once per change", () => {
    const sources = [];
    globalThis.EventSource = class {
        constructor() { this.readyState = 0; sources.push(this); }
        addEventListener() {}
        close() { this.readyState = 2; }
    };
    const doc = new EventTarget(); doc.hidden = false;
    const win = new EventTarget(); win.navigator = { onLine: true };
    const told = [];
    win.addEventListener("valid:chat-stream", ({ detail }) => told.push(detail.down));
    let user = "u1";
    const realtime = createChatRealtime({ api: { chatEventsURL: () => "/events" }, getUserId: () => user, doc, win, schedule: () => 1, cancel: () => {} });
    const opened = () => { sources.at(-1).readyState = 1; sources.at(-1).onopen(); };

    realtime.start();
    assert.deepEqual(told, [true], "opening is not open yet");
    opened();
    assert.deepEqual(told, [true, false]);
    // Dropped and given up: down until the next one opens.
    sources[0].readyState = 2;
    sources[0].onerror();
    assert.deepEqual(told, [true, false, true]);
    // Hidden, offline or signed out: nobody expects a stream, so it isn't down.
    doc.hidden = true; doc.dispatchEvent(new Event("visibilitychange"));
    assert.deepEqual(told.slice(3), [false]);
    doc.hidden = false; doc.dispatchEvent(new Event("visibilitychange"));
    opened();
    assert.deepEqual(told.slice(4), [true, false]);
    win.navigator.onLine = false; win.dispatchEvent(new Event("offline"));
    assert.deepEqual(told.slice(6), []);
    win.navigator.onLine = true;
    user = null; realtime.refresh();
    assert.deepEqual(told.slice(6), []);
    realtime.stop();
    delete globalThis.EventSource;
});

test("the API is failing only when its latest outcome since then failed", () => {
    const failing = (state, time) => ValidAPI.prototype.failingSince.call(state, time);
    assert.equal(failing({}, 0), false, "nothing asked yet");
    assert.equal(failing({ lastFailureAt: 5 }, 10), false, "failed before the outage");
    assert.equal(failing({ lastFailureAt: 12 }, 10), true);
    assert.equal(failing({ lastFailureAt: 12, lastAnswerAt: 15 }, 10), false);
    assert.equal(failing({ lastFailureAt: 20, lastAnswerAt: 15 }, 10), true);
});
