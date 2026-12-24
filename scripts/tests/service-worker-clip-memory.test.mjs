// A For You clip is downloaded once in Chrome (app/service-worker.js, keptClip):
// the worker feeds the player as it arrives, keeps what came in memory, picks a
// stopped download up where it was, and never goes back to the network for
// bytes it has.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../../app/service-worker.js", import.meta.url), "utf8");
const ORIGIN = "https://validapp.lol";
const EDGE = "https://stories.validappcdn.com";
const KEY = { "x-valid-media-key": "tag.20261217.proof" };
const page = { type: "window", url: `${ORIGIN}/app/?tab=feed` };
const link = (name, extra = "t=1") => `${EDGE}/p/${name}.mp4?v=tag&${extra}`;
const later = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

/** A worker, and an edge holding `size` bytes a clip that go out 10,000 at a time. */
async function harness({ chrome = true, memory = 8, size = 100_000 } = {}) {
    const listeners = {}, asked = [];
    const edge = { size, status: 206, cutAfter: Infinity, offline: false };
    const byte = (at) => (at * 7 + 3) % 251;
    const self = {
        location: { origin: ORIGIN }, registration: { scope: `${ORIGIN}/app/` },
        navigator: { deviceMemory: memory, ...(chrome ? { userAgentData: {} } : {}) },
        addEventListener: (name, fn) => { (listeners[name] ||= []).push(fn); },
        clients: { claim() {}, matchAll: async () => [] },
    };
    const clock = { ahead: 0 };
    const fetch = async (url, init = {}) => {
        if (typeof url !== "string") return new Response("passed through");
        const range = init.headers.get("range"), one = { name: new URL(url).pathname.slice(3, -4), range, sent: 0, stopped: false, url };
        asked.push(one);
        await later();
        if (edge.hang) { await new Promise((resolve) => edge.hang.push(resolve)); throw new TypeError("Failed to fetch"); }
        if (edge.offline) throw new TypeError("Failed to fetch");
        if (edge.status !== 206) return new Response("Revoked", { status: edge.status });
        let at = Number(/^bytes=(\d+)-/.exec(range)?.[1] || 0);
        const from = at;
        init.signal?.addEventListener("abort", () => { one.stopped = true; });
        return new Response(new ReadableStream({
            pull(controller) {
                if (one.stopped) return;
                if (at - from >= edge.cutAfter) return controller.error(new TypeError("network error"));
                const piece = new Uint8Array(Math.min(10_000, edge.size - at)).map((_, index) => byte(at + index));
                at += piece.length; one.sent += piece.length;
                controller.enqueue(piece);
                if (at >= edge.size) controller.close();
            },
        }, { highWaterMark: 0 }), { status: 206, headers: { "content-type": "video/mp4", "content-range": `bytes ${from}-${edge.size - 1}/${edge.size}` } });
    };
    const caches = { open: async () => ({ match: async () => undefined, addAll: async () => {} }), delete: async () => true, keys: async () => [], match: async () => undefined };
    const indexedDB = { open() { const open = {}; setTimeout(() => open.onerror?.(), 0); return open; } };
    vm.runInNewContext(source, { self, URL, URLSearchParams, Headers, Response, ReadableStream, AbortController, Uint8Array, fetch, caches, queueMicrotask, setTimeout, clearTimeout, indexedDB, Date: class extends Date { static now() { return super.now() + clock.ahead; } } });
    const message = async (data, from = page) => {
        const waits = [];
        for (const listener of listeners.message) listener({ data, source: from, ports: [], waitUntil: (promise) => waits.push(promise) });
        await Promise.all(waits);
    };
    const play = async (url, range = "bytes=0-", destination = "video") => {
        let answer;
        const request = { url, method: "GET", destination, headers: new Headers(range ? { range } : {}) };
        for (const listener of listeners.fetch) listener({ request, respondWith: (promise) => { answer = promise; }, waitUntil() {} });
        return answer;
    };
    const bytes = async (response, from = 0) => {
        const body = new Uint8Array(await response.arrayBuffer());
        assert.ok(body.every((value, index) => value === byte(from + index)), "every byte is the clip's own");
        return body.length;
    };
    await message({ type: "VALID_MEDIA_KEY", origin: EDGE, headers: KEY });
    return { asked, edge, clock, message, play, bytes };
}

test("a clip played again, or after its player went to another clip, asks the network for nothing", async () => {
    const worker = await harness();
    const first = await worker.play(link("a"));
    assert.equal(first.status, 206);
    assert.equal(first.headers.get("content-range"), "bytes 0-99999/100000");
    assert.equal(await worker.bytes(first), 100_000);
    // A new link for the same clip is still the same clip.
    assert.equal(await worker.bytes(await worker.play(link("a", "t=2"))), 100_000);
    assert.equal(await worker.bytes(await worker.play(link("a"), "bytes=60001-"), 60_001), 39_999);
    assert.equal(await worker.bytes(await worker.play(link("a"), "bytes=10-19"), 10), 10);
    assert.deepEqual(worker.asked.map((one) => one.range), ["bytes=0-"]);
});

test("a clip nobody waits for stops, and goes on where it stopped", async () => {
    const worker = await harness();
    const reader = (await worker.play(link("a"))).body.getReader();
    await reader.read(); await reader.read();
    await reader.cancel();
    await later(400);
    assert.equal(worker.asked[0].stopped, true);
    assert.ok(worker.asked[0].sent <= 30_000, "it waited when the player did");
    const had = worker.asked[0].sent;
    assert.equal(await worker.bytes(await worker.play(link("a"))), 100_000);
    assert.equal(worker.asked.length, 2);
    const from = Number(/\d+/.exec(worker.asked[1].range)[0]);
    assert.ok(from > 0 && from <= had, "only what was missing is asked for");
});

test("Chrome asking again at another place straight away keeps the same download", async () => {
    const worker = await harness();
    const reader = (await worker.play(link("a"))).body.getReader();
    await reader.read();
    await reader.cancel();
    assert.equal(await worker.bytes(await worker.play(link("a"), "bytes=50000-"), 50_000), 50_000);
    assert.deepEqual(worker.asked.map((one) => one.range), ["bytes=0-"]);
});

test("a dropped connection is picked up once, then left alone for a while", async () => {
    const worker = await harness();
    worker.edge.cutAfter = 30_000;
    assert.equal(await worker.bytes(await worker.play(link("a"))), 100_000, "each cut is picked up where it was");
    assert.deepEqual(worker.asked.map((one) => one.range), ["bytes=0-", "bytes=30000-", "bytes=60000-", "bytes=90000-"]);
    worker.edge.cutAfter = Infinity;
    const reader = (await worker.play(link("b"))).body.getReader();
    await reader.read();
    worker.edge.cutAfter = 0; worker.edge.offline = true;
    await reader.cancel();
    await later(400);
    const before = worker.asked.length;
    await assert.rejects(worker.play(link("b")).then((answer) => answer.arrayBuffer()));
    assert.equal(worker.asked.length, before + 2, "one retry");
    for (let i = 0; i < 20; i++) assert.equal((await worker.play(link("b"), "bytes=10000-")).type, "error");
    assert.equal(worker.asked.length, before + 2, "the player's own retries never reach the network");
    worker.edge.offline = false; worker.edge.cutAfter = Infinity; worker.clock.ahead = 60_000;
    assert.equal(await worker.bytes(await worker.play(link("b"))), 100_000);
});

test("a new link ends the wait the old one earned, and goes on where the clip stopped", async () => {
    for (const failure of [{ offline: true }, { status: 503 }, { status: 403 }]) {
        const worker = await harness();
        const reader = (await worker.play(link("a"))).body.getReader();
        await reader.read();
        await reader.cancel();
        await later(200);
        const had = worker.asked[0].sent, asks = (extra) => worker.play(link("a", extra)).then((answer) => answer.arrayBuffer());
        Object.assign(worker.edge, failure);
        await assert.rejects(asks("t=1"));
        // It fails for the new link too, then for the one after that: each starts afresh.
        for (const extra of ["t=2", "t=3"]) {
            const before = worker.asked.length;
            await assert.rejects(asks(extra));
            assert.equal(worker.asked.length, before + 2);
            assert.equal((await worker.play(link("a", extra))).type, "error", "the same link again waits");
            assert.equal(worker.asked.length, before + 2);
        }
        // Only the usual second to wait, after three failures.
        worker.clock.ahead = 1_100;
        Object.assign(worker.edge, { offline: false, status: 206 });
        assert.equal(await worker.bytes(await worker.play(link("a", "t=3"))), 100_000);
        assert.equal(worker.asked.at(-1).range, `bytes=${had}-`);
        // Recovered is recovered: the same link has no wait left over.
        assert.equal(await worker.bytes(await worker.play(link("a", "t=3"), "bytes=5000-"), 5000), 95_000);
    }
});

test("a new link that comes while the old one is still failing gets its own try", async () => {
    const worker = await harness();
    const reader = (await worker.play(link("a"))).body.getReader();
    await reader.read();
    await reader.cancel();
    await later(200);
    worker.edge.hang = [];
    const old = worker.play(link("a", "t=1")).then((answer) => answer.arrayBuffer()).catch(() => null);
    await later(20);
    // The old link's first try fails; its second hangs as the new link arrives.
    worker.edge.hang.shift()();
    await later(20);
    const fresh = worker.play(link("a", "t=2"));
    await later(20);
    const { hang } = worker.edge;
    worker.edge.hang = null;
    hang.shift()();
    assert.equal(await worker.bytes(await fresh), 100_000);
    assert.match(worker.asked.at(-1).url, /t=2/);
    await old;
});

test("a refused clip is refused: nothing is kept and nothing is asked twice", async () => {
    const worker = await harness();
    worker.edge.status = 403;
    assert.equal((await worker.play(link("a"))).status, 403);
    assert.equal(worker.asked.length, 1);
    worker.edge.status = 206;
    assert.equal(await worker.bytes(await worker.play(link("a"))), 100_000);
});

test("signing out, another account's key, and a post that left take the clips with them", async () => {
    for (const gone of [
        (worker) => worker.message({ type: "VALID_CLEAR_MEDIA_KEYS" }).then(() => worker.message({ type: "VALID_MEDIA_KEY", origin: EDGE, headers: KEY })),
        (worker) => worker.message({ type: "VALID_MEDIA_KEY", origin: EDGE, headers: { "x-valid-media-key": "other" } }),
        (worker) => worker.message({ type: "VALID_FORGET_CLIPS", urls: [link("a", "t=9")] }),
    ]) {
        const worker = await harness();
        await worker.bytes(await worker.play(link("a")));
        await gone(worker);
        await worker.bytes(await worker.play(link("a")));
        assert.equal(worker.asked.length, 2);
    }
    const worker = await harness();
    await worker.bytes(await worker.play(link("a")));
    await worker.message({ type: "VALID_FORGET_CLIPS", urls: [] });
    await worker.message({ type: "VALID_FORGET_CLIPS", urls: [link("a")] }, { type: "window", url: "https://elsewhere.example/" });
    await worker.message({ type: "VALID_MEDIA_KEY", origin: EDGE, headers: KEY });
    await worker.bytes(await worker.play(link("a")));
    assert.equal(worker.asked.length, 1);
});

test("the oldest clips go first at the limit, never one that plays, and a huge one is not kept", async () => {
    const worker = await harness({ memory: 4, size: 11 * 1024 * 1024 });
    for (const name of ["a", "b", "c"]) await worker.bytes(await worker.play(link(name)));
    const before = worker.asked.length;
    await worker.bytes(await worker.play(link("c")));
    await worker.bytes(await worker.play(link("b")));
    assert.equal(worker.asked.length, before, "30 MB holds the last two");
    await worker.bytes(await worker.play(link("a")));
    assert.equal(worker.asked.length, before + 1);
    const huge = await harness({ memory: 4, size: 16 * 1024 * 1024 });
    await huge.bytes(await huge.play(link("a")));
    await huge.bytes(await huge.play(link("a")));
    assert.equal(huge.asked.length, 2);
});

test("a clip kept for over ten minutes is asked for again", async () => {
    const worker = await harness();
    await worker.bytes(await worker.play(link("a")));
    worker.clock.ahead = 11 * 60_000;
    await worker.bytes(await worker.play(link("a")));
    assert.equal(worker.asked.length, 2);
});

test("any message lets go of clips unused for ten minutes, and a word from the page of all that nobody plays", async () => {
    const kept = async (worker, name) => { const before = worker.asked.length; await worker.bytes(await worker.play(link(name))); return worker.asked.length === before; };
    const worker = await harness();
    for (const name of ["a", "b"]) await worker.bytes(await worker.play(link(name)));
    worker.clock.ahead = 9 * 60_000;
    assert.equal(await kept(worker, "b"), true);
    worker.clock.ahead = 11 * 60_000;
    await worker.message({ type: "VALID_BADGE_SYNC", count: 0 });
    // Back in time, so only that message can have done it.
    worker.clock.ahead = 9 * 60_000;
    assert.equal(await kept(worker, "a"), false);
    assert.equal(await kept(worker, "b"), true);
    const reader = (await worker.play(link("c"))).body.getReader();
    await reader.read();
    await worker.message({ type: "VALID_FORGET_CLIPS", unused: true }, { type: "window", url: "https://elsewhere.example/" });
    assert.equal(await kept(worker, "a"), true);
    await worker.message({ type: "VALID_FORGET_CLIPS", unused: true });
    assert.equal(await kept(worker, "a"), false);
    const before = worker.asked.length;
    for (let done = false; !done;) ({ done } = await reader.read());
    assert.equal(worker.asked.length, before, "the one that plays goes on with its download");
});

test("sound, far seeks and other browsers pass straight through", async () => {
    const worker = await harness();
    await worker.play(link("a"), "bytes=0-", "audio");
    await worker.play(link("a"), "bytes=0-", "audio");
    await worker.play(link("far"), "bytes=5000000-");
    assert.equal(worker.asked.length, 3);
    const safari = await harness({ chrome: false });
    await safari.play(link("a"), "bytes=0-1");
    await safari.play(link("a"));
    assert.deepEqual(safari.asked.map((one) => one.range), ["bytes=0-1", "bytes=0-"]);
});
