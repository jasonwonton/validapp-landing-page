// For You's viewer-bound media key in the service worker (six7
// for-you-web-contract §3): which origins it is used for, who may hand it
// over, how long it lives, and that a clear always wins.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../../app/service-worker.js", import.meta.url), "utf8");
const ORIGIN = "https://validapp.lol";
const EDGE = "https://stories.validappcdn.com";
const KEY = { "x-valid-media-key": "tag.20261217.proof" };
const profileVideo = `${EDGE}/p/clip.mp4?i=abc&v=tag&e=1797000000&t=x.y`;

// A small IndexedDB: one "state" store; `hold()` keeps the next request from
// finishing until `release()`, to put a clear in the middle of a store.
function fakeIndexedDB() {
    const data = new Map();
    let gate = null;
    const later = (fn) => setTimeout(fn, 0);
    const indexedDB = {
        open() {
            const open = { result: null };
            later(() => {
                open.result = {
                    close() {},
                    transaction() {
                        const transaction = {};
                        const finish = (request, apply) => {
                            const run = () => later(() => { request.result = apply(); transaction.oncomplete?.(); });
                            if (gate) gate.waiting.push(run); else run();
                            return request;
                        };
                        transaction.objectStore = () => ({
                            get: (key) => finish({}, () => structuredClone(data.get(key))),
                            put: (value, key) => finish({}, () => { data.set(key, structuredClone(value)); }),
                            delete: (key) => finish({}, () => { data.delete(key); }),
                        });
                        return transaction;
                    },
                };
                open.onsuccess?.();
            });
            return open;
        },
    };
    return {
        indexedDB, data,
        hold() { gate = { waiting: [] }; },
        release() { const waiting = gate?.waiting || []; gate = null; waiting.forEach((run) => run()); },
    };
}

function harness({ db = fakeIndexedDB(), now = () => Date.now() } = {}) {
    const listeners = {};
    const fetched = [];
    const self = {
        location: { origin: ORIGIN }, registration: { scope: `${ORIGIN}/app/` },
        addEventListener: (name, fn) => { (listeners[name] ||= []).push(fn); },
        clients: { claim() {}, matchAll: async () => [] },
    };
    class FakeHeaders {
        constructor(init = {}) { this.map = new Map(Object.entries(init).map(([k, v]) => [k.toLowerCase(), v])); }
        get(name) { return this.map.get(name.toLowerCase()) ?? null; }
        set(name, value) { this.map.set(name.toLowerCase(), value); }
        has(name) { return this.map.has(name.toLowerCase()); }
    }
    const fetch = async (request, init) => {
        fetched.push({ url: typeof request === "string" ? request : request.url, headers: init?.headers || null, mode: init?.mode || null });
        return { ok: true, type: "basic", status: 200, headers: new FakeHeaders(), clone() { return this; } };
    };
    const caches = { open: async () => ({ match: async () => undefined, put: async () => {}, keys: async () => [], delete: async () => true, addAll: async () => {} }), delete: async () => true, keys: async () => [], match: async () => undefined };
    const DateShim = class extends Date { static now() { return now(); } };
    vm.runInNewContext(source, { self, URL, URLSearchParams, Headers: FakeHeaders, fetch, caches, queueMicrotask, setTimeout, clearTimeout, indexedDB: db.indexedDB, Date: DateShim });

    async function get(url, { range = null } = {}) {
        const request = { url, method: "GET", destination: "video", mode: "no-cors", cache: "default", headers: { get: (name) => (name === "range" ? range : null), has: (name) => name === "range" && Boolean(range) } };
        let responded = null;
        for (const listener of listeners.fetch) listener({ request, respondWith: (promise) => { responded = promise; }, waitUntil() {} });
        if (responded) await responded;
        return { intercepted: Boolean(responded) };
    }
    async function message(data, source = { type: "window", url: `${ORIGIN}/app/?tab=feed` }, ports = []) {
        const waits = [];
        for (const listener of listeners.message) listener({ data, source, ports, waitUntil: (promise) => waits.push(promise) });
        await Promise.all(waits);
    }
    const keyed = () => fetched.filter((item) => item.headers?.get?.("x-valid-media-key"));
    return { get, message, fetched, keyed, db };
}

test("a key is used only for the For You edge, with the Range header, and never for another host", async () => {
    const worker = harness();
    await worker.message({ type: "VALID_MEDIA_KEY", origin: EDGE, headers: KEY });
    await worker.get(profileVideo, { range: "bytes=0-1" });
    assert.equal(worker.keyed().length, 1);
    assert.equal(worker.keyed()[0].headers.get("range"), "bytes=0-1");
    assert.equal(worker.keyed()[0].mode, "cors");

    // A key offered for another origin is refused, and never attached there.
    const other = "https://evil.example";
    await worker.message({ type: "VALID_MEDIA_KEY", origin: other, headers: KEY });
    const result = await worker.get(`${other}/x.mp4?v=tag`);
    assert.equal(result.intercepted, false);
    assert.equal(worker.keyed().filter((item) => item.url.startsWith(other)).length, 0);
    assert.deepEqual(Object.keys(worker.db.data.get("mediaKeys")), [EDGE]);
});

test("only a window of this app can hand a key over", async () => {
    for (const source of [null, { type: "worker", url: `${ORIGIN}/app/x.js` }, { type: "window", url: `${ORIGIN}/elsewhere/` }]) {
        const worker = harness();
        await worker.message({ type: "VALID_MEDIA_KEY", origin: EDGE, headers: KEY }, source);
        await worker.get(profileVideo);
        assert.equal(worker.keyed().length, 0, JSON.stringify(source));
    }
});

test("Stories and chat media are untouched by the keyed path", async () => {
    const worker = harness();
    await worker.message({ type: "VALID_MEDIA_KEY", origin: EDGE, headers: KEY });
    // A Story's media on the same edge has no v= (it is s=/e=/t=): not re-fetched with the key.
    const story = `${EDGE}/s/abc.mp4?s=story1&e=1797000000&t=sig`;
    const storyResult = await worker.get(story);
    assert.equal(worker.keyed().length, 0);
    assert.ok(!storyResult.intercepted || worker.fetched.every((item) => !item.headers?.get?.("x-valid-media-key")));
    // Chat media (private R2, presigned) never carries the key either.
    await worker.get("https://9472d27fa2e1a3762bd91728bb7d9437.r2.cloudflarestorage.com/six7-private-media/chat-attachments/u/a/photo.jpeg?X-Amz-Signature=x&v=1");
    assert.equal(worker.keyed().length, 0);
});

test("a clear that arrives while a key is being stored wins, in memory and at rest", async () => {
    const worker = harness();
    worker.db.hold();
    const storing = worker.message({ type: "VALID_MEDIA_KEY", origin: EDGE, headers: KEY });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const clearing = worker.message({ type: "VALID_CLEAR_MEDIA_KEYS" });
    worker.db.release();
    await Promise.all([storing, clearing]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(worker.db.data.has("mediaKeys"), false);
    await worker.get(profileVideo);
    assert.equal(worker.keyed().length, 0);
});

test("a stored key lives 24 hours, and a sign-out drops it", async () => {
    let clock = Date.parse("2026-12-17T18:00:00Z");
    const db = fakeIndexedDB();
    const first = harness({ db, now: () => clock });
    await first.message({ type: "VALID_MEDIA_KEY", origin: EDGE, headers: KEY });
    assert.ok(db.data.get("mediaKeys")?.[EDGE]?.at, "stored with its time");

    // A restarted worker reads it back while it is fresh...
    clock += 23 * 3600_000;
    const restarted = harness({ db, now: () => clock });
    await restarted.get(profileVideo);
    assert.equal(restarted.keyed().length, 1);
    // ...and not once a day has passed (a browser closed and reopened later).
    clock += 2 * 3600_000;
    const stale = harness({ db, now: () => clock });
    await stale.get(profileVideo);
    assert.equal(stale.keyed().length, 0);
    // A key stored before this change (no time) is never used.
    db.data.set("mediaKeys", { [EDGE]: KEY });
    const old = harness({ db, now: () => clock });
    await old.get(profileVideo);
    assert.equal(old.keyed().length, 0);

    const signedIn = harness({ db, now: () => clock });
    await signedIn.message({ type: "VALID_MEDIA_KEY", origin: EDGE, headers: KEY });
    await signedIn.message({ type: "VALID_SIGNED_OUT" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(db.data.has("mediaKeys"), false);
    await signedIn.get(profileVideo);
    assert.equal(signedIn.keyed().length, 0);
});

test("the worker confirms the key only once the first range request can use it", async () => {
    const worker = harness();
    worker.db.hold();
    const acknowledgements = [];
    const port = { postMessage: value => acknowledgements.push(value) };
    const storing = worker.message({ type: "VALID_MEDIA_KEY", origin: EDGE, headers: KEY }, undefined, [port]);
    assert.deepEqual(acknowledgements, []);
    worker.db.release();
    await storing;
    assert.deepEqual(acknowledgements, [true]);
    await worker.get(profileVideo, { range: "bytes=0-1" });
    assert.equal(worker.keyed().length, 1);
});

test("keyed sounds load in cors mode, as videos do: Firefox sends a plain one past the worker, without the key", async () => {
    for (const file of ["carousel-sound", "discover", "post-sound"]) {
        const code = await readFile(new URL(`../../app/for-you/${file}.js`, import.meta.url), "utf8");
        assert.match(code, /setVideoSource\(\w+, [^;]*request_headers: detail\.audio_request_headers \}\);/, file);
        assert.doesNotMatch(code, /\.src = [^;]*(audio_url|\burl;\n\s+waiting)/, file);
    }
});
