// The ringing-call re-alert ships OFF (CALL_REALERT = false). These run the
// worker with it on, against fake timers and notifications.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const original = await readFile(new URL("../../app/service-worker.js", import.meta.url), "utf8");
const ORIGIN = "https://validapp.lol";

test("the re-alert ships off", () => {
    assert.match(original, /^const CALL_REALERT = false;$/m);
});

function harness({ on = true, userAgent = "Mozilla/5.0 (Linux; Android 14) Chrome/140 Mobile", clients = [] } = {}) {
    const source = on ? original.replace(/^const CALL_REALERT = false;$/m, "const CALL_REALERT = true;") : original;
    const listeners = {};
    const shown = [];
    let now = 0;
    const timers = [];
    const tray = new Map(); // tag -> notification
    const self = {
        location: { origin: ORIGIN },
        navigator: { userAgent },
        addEventListener: (name, fn) => { (listeners[name] ||= []).push(fn); },
        skipWaiting() {},
        registration: {
            showNotification: async (title, options) => { shown.push({ title, ...options, at: now }); tray.set(options.tag, { title, data: options.data, close() { tray.delete(options.tag); } }); },
            getNotifications: async ({ tag }) => (tray.has(tag) ? [tray.get(tag)] : []),
        },
        clients: { matchAll: async () => clients, openWindow: async () => null },
    };
    const setTimeout = (fn, ms) => { timers.push({ at: now + ms, fn }); };
    vm.runInNewContext(source, {
        self, URL, URLSearchParams, queueMicrotask, setTimeout, performance: { now: () => now },
        indexedDB: { open() { const r = {}; queueMicrotask(() => r.onerror?.()); return r; } },
        fetch: async () => ({ ok: false }), caches: { open: async () => ({}) },
    });
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    const fire = (name, event) => {
        const waits = [];
        for (const listener of listeners[name] || []) listener({ ...event, waitUntil: (promise) => waits.push(promise) });
        return Promise.all(waits);
    };
    return {
        shown, tray,
        push: (payload) => fire("push", { data: { json: () => payload } }),
        click: (data, action = "") => fire("notificationclick", { action, notification: { data, close() {} } }),
        close: (data) => fire("notificationclose", { notification: { data } }),
        async advance(ms) {
            const end = now + ms;
            for (;;) {
                await settle(); await settle();
                timers.sort((a, b) => a.at - b.at);
                if (!timers.length || timers[0].at > end) break;
                const timer = timers.shift();
                now = timer.at;
                timer.fn();
            }
            now = end;
            await settle(); await settle();
        },
    };
}

const ring = (extra = {}) => ({ title: "Maya is calling", body: "Incoming voice call", type: "incoming_call",
    url: "/app/?signin=1&tab=chats&chat=c1&call=call-7", tag: "valid-call-call-7",
    data: { type: "incoming_call", call_id: "call-7", chat_id: "c1", ...extra } });
const ringsOf = (worker) => worker.shown.filter((n) => n.data?.type === "incoming_call");

test("on, a ring re-alerts every 5 s for the default 45 s window, then stops", async () => {
    const worker = harness();
    const done = worker.push(ring());
    await worker.advance(60_000);
    await done;
    const rings = ringsOf(worker);
    // The first notice plus one re-alert per 5 s before 45 s (5…40 s).
    assert.equal(rings.length, 9);
    assert.ok(rings.every((n) => n.renotify === true && n.tag === "valid-call-call-7" && n.requireInteraction === true));
    assert.deepEqual(rings.map((n) => n.at), [0, 5000, 10000, 15000, 20000, 25000, 30000, 35000, 40000]);
});

test("the server's ring_seconds_left sets the window, capped at 120 s", async () => {
    const short = harness();
    const a = short.push(ring({ ring_seconds_left: 12 }));
    await short.advance(30_000); await a;
    assert.equal(ringsOf(short).length, 3);
    const long = harness();
    const b = long.push(ring({ ring_seconds_left: 600 }));
    await long.advance(200_000); await b;
    assert.equal(ringsOf(long).length, 24);
});

for (const [name, stop] of [
    ["call_ended", (worker) => worker.push({ title: "Maya", body: "Missed voice call", type: "call_ended", url: "/app/?tab=chats&chat=c1", data: { type: "call_ended", call_id: "call-7", chat_id: "c1", reason: "missed" } })],
    ["a tap", (worker) => worker.click({ type: "incoming_call", callId: "call-7", chatId: "c1", url: `${ORIGIN}/app/?call=call-7` })],
    ["a close", (worker) => worker.close({ type: "incoming_call", callId: "call-7" })],
    ["the notification disappearing", async (worker) => { worker.tray.clear(); }],
]) {
    test(`${name} stops the re-alert`, async () => {
        const worker = harness();
        const done = worker.push(ring());
        await worker.advance(11_000);
        assert.equal(ringsOf(worker).length, 3);
        await stop(worker);
        await worker.advance(60_000);
        await done;
        assert.equal(ringsOf(worker).length, 3);
    });
}

test("a visible Valid window stops the re-alert", async () => {
    const clients = [];
    const worker = harness({ clients });
    const done = worker.push(ring());
    await worker.advance(6_000);
    clients.push({ id: "w1", url: `${ORIGIN}/app/`, focused: true, visibilityState: "visible", postMessage() {} });
    await worker.advance(60_000);
    await done;
    assert.equal(ringsOf(worker).length, 2);
});

test("off (as shipped), and always on Safari, a ring is shown once", async () => {
    for (const worker of [harness({ on: false }), harness({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1" })]) {
        const done = worker.push(ring());
        await worker.advance(60_000);
        await done;
        assert.equal(ringsOf(worker).length, 1);
    }
});
