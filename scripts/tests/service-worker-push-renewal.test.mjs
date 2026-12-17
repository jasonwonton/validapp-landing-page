// pushsubscriptionchange: the browser replaced (or dropped) the subscription;
// the worker registers the new one for the account that held the old one.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../../app/service-worker.js", import.meta.url), "utf8");
const ORIGIN = "https://validapp.lol";

function harness() {
    const listeners = {};
    const kv = new Map();
    const fetches = [];
    const subscribed = [];
    const indexedDB = {
        open() {
            const request = {};
            queueMicrotask(() => {
                request.result = {
                    close() {},
                    transaction() {
                        const transaction = {};
                        transaction.objectStore = () => ({
                            get(key) { const r = { result: kv.get(key) }; queueMicrotask(() => transaction.oncomplete?.()); return r; },
                            put(value, key) { kv.set(key, value); const r = {}; queueMicrotask(() => transaction.oncomplete?.()); return r; },
                        });
                        return transaction;
                    },
                };
                request.onsuccess?.();
            });
            return request;
        },
    };
    const subscription = (endpoint) => ({ endpoint, toJSON: () => ({ endpoint, keys: { p256dh: "p", auth: "a" } }) });
    const self = {
        location: { origin: ORIGIN },
        navigator: { userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/140 Mobile" },
        addEventListener: (name, fn) => { (listeners[name] ||= []).push(fn); },
        skipWaiting() {},
        registration: {
            showNotification: async () => {},
            getNotifications: async () => [],
            pushManager: { subscribe: async (options) => { subscribed.push(options); return subscription("https://fcm.googleapis.com/fcm/send/renewed"); } },
        },
        clients: { matchAll: async () => [], openWindow: async () => null },
    };
    const fetch = async (url, init) => { fetches.push({ url, ...init, body: init?.body ? JSON.parse(init.body) : null }); return { ok: true }; };
    vm.runInNewContext(source, { self, URL, URLSearchParams, indexedDB, fetch, queueMicrotask, caches: { open: async () => ({}) } });
    const fire = async (name, event) => {
        const waits = [];
        for (const listener of listeners[name] || []) listener({ ...event, waitUntil: (promise) => waits.push(promise) });
        await Promise.all(waits);
    };
    return {
        fetches, subscribed, subscription,
        message: (data) => fire("message", { data, source: { id: "page" } }),
        change: (event) => fire("pushsubscriptionchange", event),
    };
}

test("a replaced subscription is registered for the account that held the old one", async () => {
    const worker = harness();
    await worker.message({ type: "VALID_PUSH_OWNER", userId: "user-1" });
    await worker.change({ oldSubscription: worker.subscription("https://fcm.googleapis.com/fcm/send/old"), newSubscription: worker.subscription("https://fcm.googleapis.com/fcm/send/new") });
    assert.equal(worker.fetches.length, 1);
    const [request] = worker.fetches;
    assert.equal(request.url, `${ORIGIN}/api/v1/users/user-1/web-push-subscriptions`);
    assert.equal(request.method, "POST");
    assert.equal(request.credentials, "include");
    assert.equal(request.body.endpoint, "https://fcm.googleapis.com/fcm/send/new");
    assert.equal(worker.subscribed.length, 0);
});

test("a dropped subscription with no replacement is made again with the same key, then registered", async () => {
    const worker = harness();
    await worker.message({ type: "VALID_PUSH_OWNER", userId: "user-1" });
    const key = new Uint8Array([4, 1, 2]).buffer;
    await worker.change({ oldSubscription: { ...worker.subscription("https://fcm.googleapis.com/fcm/send/old"), options: { applicationServerKey: key } }, newSubscription: null });
    assert.equal(worker.subscribed.length, 1);
    assert.equal(worker.subscribed[0].userVisibleOnly, true);
    assert.equal(worker.subscribed[0].applicationServerKey, key);
    assert.equal(worker.fetches[0].body.endpoint, "https://fcm.googleapis.com/fcm/send/renewed");
});

test("with no account recorded for the subscription, nothing is sent", async () => {
    const worker = harness();
    await worker.change({ oldSubscription: null, newSubscription: worker.subscription("https://fcm.googleapis.com/fcm/send/new") });
    await worker.message({ type: "VALID_PUSH_OWNER", userId: null });
    await worker.change({ oldSubscription: null, newSubscription: worker.subscription("https://fcm.googleapis.com/fcm/send/new") });
    assert.deepEqual(worker.fetches, []);
});
