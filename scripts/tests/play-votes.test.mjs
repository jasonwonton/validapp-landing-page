import assert from "node:assert/strict";
import test from "node:test";
import { VOTE_LIFETIME_MS, canRetryLater, refusalFor, retryDelay } from "../../app/play-votes/rules.js";
import { createVoteSender } from "../../app/play-votes/sender.js";
import { createVoteStore } from "../../app/play-votes/store.js";

// The rules of six7 ios VoteSubmitRetryPolicy, PendingVoteStore and PendingVoteSender.

const failure = (status, detail, extra = {}) => Object.assign(new Error(String(detail || "failed")), { status, detail, ...extra });
const tick = () => new Promise((resolve) => setImmediate(resolve));

// One device: a store and Web Locks that every tab shares.
function device() {
    const records = new Map();
    const held = new Set();
    const waiting = [];
    let time = 1_000_000;
    const live = (record) => time - record.createdAt < VOTE_LIFETIME_MS;
    const grant = async (name, use) => {
        held.add(name);
        try { return await use({ name }); } finally {
            held.delete(name);
            const next = waiting.findIndex((entry) => entry.name === name);
            if (next >= 0) waiting.splice(next, 1)[0].go();
        }
    };
    return {
        records,
        advance(ms) { time += ms; },
        tab({ userId = "a", post, storageWaitMs = 50, broken = false, hang = null }) {
            const session = { userId, revision: 0 };
            const outcomes = [];
            const sender = createVoteSender({
                now: () => time, storageWaitMs, sleep: tick,
                store: {
                    close() {},
                    async list(user) { return [...records.values()].filter((record) => record.userId === user && live(record)); },
                    async has(id) { return records.has(id) && live(records.get(id)); },
                    async put({ id, userId: owner, questionId, body, createdAt }) {
                        if (hang) { hang.puts += 1; await new Promise(() => {}); }
                        if (broken) throw new Error("full");
                        records.set(id, { id, userId: owner, questionId, body, createdAt });
                    },
                    async remove(id) { records.delete(id); },
                },
                locks: { async request(name, { ifAvailable }, use) {
                    if (held.has(name)) {
                        if (ifAvailable) return use(null);
                        await new Promise((go) => waiting.push({ name, go }));
                    }
                    return grant(name, use);
                } },
                post,
                scope() {
                    const { userId: user, revision } = session;
                    return user ? { userId: user, current: () => session.userId === user && session.revision === revision } : null;
                },
                settled: (vote, outcome) => outcomes.push([vote.id, outcome.kind]),
            });
            return { sender, session, outcomes, async vote(id) {
                const vote = { id, userId: session.userId, questionId: 1, body: { client_request_id: id, question_id: 1 } };
                await sender.save(vote);
                return vote;
            } };
        },
    };
}

test("only the server's own refusals end a vote; anything else keeps it", () => {
    assert.equal(refusalFor(failure(410, "Question is no longer active")), "cardUnavailable");
    assert.equal(refusalFor(failure(400, "Selected contact is not available for polls")), "pickAnother");
    assert.equal(refusalFor(failure(400, "Insufficient aura for nomination. Cost: 100, Available: 4")), "pickAnother");
    assert.equal(refusalFor(failure(422, [{ msg: "bad" }])), "cardUnavailable");
    for (const other of [failure(0), failure(408), failure(503), failure(403, "Forbidden"), failure(404, "<html>"), failure(401, "Not authenticated")]) assert.equal(refusalFor(other), null);
    assert.deepEqual([0, 408, 429, 500, 403].map((status) => canRetryLater(failure(status))), [true, true, true, true, false]);
});

test("at once: three attempts, and only when the server can't have started on it", () => {
    assert.equal(retryDelay(failure(0), 1, () => 1), 500);
    assert.equal(retryDelay(failure(0), 2, () => 1), 1000);
    assert.equal(retryDelay(failure(0), 3), null);
    assert.equal(retryDelay(failure(503, "", { retryAfterSeconds: 2 }), 1, () => 0), 2000);
    assert.equal(retryDelay(failure(429, "", { retryAfterSeconds: 11 }), 1), null);
    for (const status of [408, 500, 503]) assert.equal(retryDelay(failure(status), 1), null);
});

test("a vote that can't be sent waits, is resent unchanged, and leaves once stored", async () => {
    const phone = device();
    const bodies = [];
    let down = true;
    const post = async (_user, body) => { bodies.push(body); if (down) throw failure(500); return {}; };
    const first = phone.tab({ post });
    await first.sender.send(await first.vote("v1"));
    assert.deepEqual(first.outcomes, [["v1", "failed"]]);
    assert.deepEqual(Object.keys(phone.records.get("v1")).sort(), ["body", "createdAt", "id", "questionId", "userId"]);
    // The page is gone; the next launch sends it.
    down = false;
    const next = phone.tab({ post });
    await next.sender.resume();
    assert.deepEqual(next.outcomes, [["v1", "stored"]]);
    assert.deepEqual(bodies[1], bodies[0]);
    await next.sender.resume();
    assert.equal(bodies.length, 2);
    assert.equal(phone.records.size, 0);
});

test("a 409 is stored, a refusal ends it, and a day-old vote is dropped", async () => {
    const phone = device();
    let error = failure(409, "Question already answered");
    let sent = 0;
    const tab = phone.tab({ post: async () => { sent += 1; throw error; } });
    await tab.sender.send(await tab.vote("v1"));
    error = failure(410, "Question is no longer active");
    await tab.sender.send(await tab.vote("v2"));
    assert.deepEqual(tab.outcomes, [["v1", "already"], ["v2", "refused"]]);
    assert.equal(phone.records.size, 0);
    error = failure(500);
    await tab.sender.send(await tab.vote("v3"));
    phone.advance(VOTE_LIFETIME_MS);
    await tab.sender.resume();
    assert.equal(sent, 3);
});

test("two tabs: one sends, and the tab that cast it hears it was settled", async () => {
    const phone = device();
    let down = true;
    let sent = 0;
    let answer;
    const post = async () => {
        sent += 1;
        if (down) throw failure(500);
        await new Promise((resolve) => { answer = resolve; });
        return {};
    };
    const caster = phone.tab({ post });
    const other = phone.tab({ post });
    // Not while its first send is still out, either.
    const vote = await caster.vote("v1");
    await other.sender.resume();
    assert.equal(sent, 0);
    await caster.sender.send(vote);
    down = false;
    const all = [other.sender.resume(), caster.sender.resume()];
    while (!answer) await tick();
    await other.sender.resume();
    answer();
    await Promise.all(all);
    assert.equal(sent, 2);
    assert.deepEqual([...caster.outcomes, ...other.outcomes].map(([, kind]) => kind).sort(), ["elsewhere", "failed", "stored"]);
});

test("a late answer or resend never crosses accounts", async () => {
    const phone = device();
    let answer;
    const posts = [];
    const tab = phone.tab({ post: (user) => { posts.push(user); return new Promise((resolve, reject) => { answer = { resolve, reject }; }); } });
    const sending = tab.sender.send(await tab.vote("v1"));
    await tick();
    tab.sender.forget();
    phone.records.clear();
    Object.assign(tab.session, { userId: "b", revision: 1 });
    answer.reject(failure(0));
    await sending;
    assert.deepEqual(tab.outcomes, []);
    // Another account's record is never this one's to send.
    phone.records.set("old", { id: "old", userId: "a", questionId: 1, body: {}, createdAt: 1_000_000 });
    await tab.sender.resume();
    assert.deepEqual(posts, ["a"]);
});

test("a vote that can't be saved is still sent once, and never waits", async () => {
    const phone = device();
    let sent = 0;
    const tab = phone.tab({ broken: true, post: async () => { sent += 1; throw failure(500); } });
    const vote = await tab.vote("v1");
    assert.equal(vote.saved, false);
    await tab.sender.send(vote);
    await tab.sender.resume();
    assert.equal(sent, 1);
    await tab.sender.resend(vote);
    assert.equal(sent, 2);
});

test("storage that hangs costs one wait, then votes skip it", async () => {
    const hang = { puts: 0 };
    let sent = 0;
    const tab = device().tab({ hang, post: async () => { sent += 1; return {}; } });
    for (const id of ["v1", "v2"]) await tab.sender.send(await tab.vote(id));
    assert.equal(hang.puts, 1);
    assert.equal(sent, 2);
});

test("a dropped database connection is opened again", async () => {
    let opens = 0;
    const databases = { open() {
        const request = {};
        const dropped = ++opens === 1;
        queueMicrotask(() => {
            request.result = { close() {}, transaction() {
                if (dropped) throw new Error("InvalidStateError");
                const transaction = { objectStore: () => ({ put: () => ({}) }) };
                setImmediate(() => transaction.oncomplete());
                return transaction;
            } };
            request.onsuccess();
        });
        return request;
    } };
    const marks = [];
    await createVoteStore({ databases, mark: (user) => marks.push(user) }).put({ id: "v1", userId: "a", questionId: 1, body: {}, createdAt: 1 });
    assert.equal(opens, 2);
    assert.deepEqual(marks, ["a"]);
});
