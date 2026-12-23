import assert from "node:assert/strict";
import { test } from "node:test";
import { createReposts } from "../../app/for-you/reposts.js";

function setup() {
    const config = { for_you_saves_enabled: true, for_you_reposts_public: true };
    const selection = { identity_id: "a", for_you_mode: "profile" };
    const post = { id: "post", saved_by_me: false, counts: { saves: 7, likes: 1 } };
    const calls = [], states = [], changes = [];
    let off = false;
    const api = {
        userId: () => "viewer",
        async setRepost(...args) { calls.push(args); },
    };
    const reposts = createReposts({ api, config: () => config, selection: () => selection, onChange: () => changes.push(true), turnOff: () => { off = true; } });
    reposts.subscribe((id, state) => states.push(state));
    return { api, config, selection, post, calls, states, changes, reposts, isOff: () => off };
}

test("rapid taps serialize across players and a failed undo restores only the confirmed count", async () => {
    const { api, post, calls, states, changes, reposts } = setup();
    let release;
    api.setRepost = async (...args) => {
        calls.push(args);
        if (calls.length === 1) return new Promise((resolve) => { release = resolve; });
        throw new Error("offline");
    };
    reposts.toggle(post);
    const last = reposts.toggle(structuredClone(post));
    await Promise.resolve();
    assert.deepEqual(calls, [["post", true, "a"]]);
    assert.deepEqual(states.map(({ count }) => count), [8, 7]);
    release();
    await last;
    assert.deepEqual(calls[1], ["post", false, null]);
    assert.equal(changes.length, 1);
    assert.equal(states.at(-1).failed, true);
    assert.equal(states.at(-1).count, 8);
    assert.equal(states.at(-1).saved, true);
    assert.equal(reposts.preview(post.id), undefined);
});

test("an earlier error can't change the final tap or double count it", async () => {
    const { api, post, states, reposts } = setup();
    let attempts = 0;
    api.setRepost = async () => { if (++attempts === 2) throw new Error("offline"); };
    reposts.toggle(post);
    reposts.toggle(post);
    await reposts.toggle(post);
    assert.deepEqual(states.map(({ count }) => count), [8, 7, 8, 8]);
    assert.equal(states.at(-1).failed, false);
});

test("a closed player keeps its cached post correct after a failed write", async () => {
    const { api, post, reposts } = setup();
    api.setRepost = async () => { throw new Error("offline"); };
    const unsubscribe = reposts.subscribe((id, state) => reposts.apply(post, state));
    const task = reposts.toggle(post);
    assert.equal(post.saved_by_me, true);
    unsubscribe();
    await task;
    assert.equal(post.saved_by_me, false);
    assert.deepEqual(post.counts, { saves: 7, likes: 1 });
});

test("queued writes stop on sign-out, profile change or a disabled switch", async () => {
    for (const change of ["logout", "profile", "disabled", "viewer"]) {
        const { api, calls, config, selection, post, reposts } = setup();
        const task = reposts.toggle(post);
        if (change === "logout") reposts.reset();
        if (change === "profile") selection.identity_id = "b";
        if (change === "disabled") config.for_you_saves_enabled = false;
        if (change === "viewer") api.userId = () => "another";
        await task;
        assert.deepEqual(calls, []);
    }
});

test("a private tap cannot turn public while queued or on retry", async () => {
    const { api, calls, config, post, states, reposts } = setup();
    config.for_you_reposts_public = false;
    api.setRepost = async (...args) => { calls.push(args); throw new Error("offline"); };
    const task = reposts.toggle(post);
    config.for_you_reposts_public = true;
    await task;
    await reposts.toggle(post, states.at(-1).retry);
    assert.deepEqual(calls, [["post", true, null], ["post", true, null]]);
});

test("a parent restriction turns the player off, and a late answer after reset is ignored", async () => {
    for (const reset of [false, true]) {
        const { api, post, changes, reposts, isOff } = setup();
        api.setRepost = async () => {
            if (reset) reposts.reset();
            throw { detail: { code: "for_you_parent_off" } };
        };
        await reposts.toggle(post);
        assert.equal(isOff(), !reset);
        assert.deepEqual(changes, []);
    }
});

test("a missing selection is retried before a public repost, never silently saved privately", async () => {
    const { api, post, config, calls } = setup();
    let selection, reads = 0;
    const states = [];
    const queue = createReposts({ api, config: () => config, selection: () => selection,
        ensureSelection: async () => {
            if (++reads === 2) selection = { for_you_mode: "profile", identity_id: "a" };
        }, onChange() {}, turnOff() {} });
    queue.subscribe((id, state) => states.push(state));
    await queue.toggle(post);
    assert.deepEqual(calls, []);
    assert.equal(states.at(-1).failed, true);
    await queue.toggle(post, states.at(-1).retry);
    assert.deepEqual(calls, [["post", true, "a"]]);
});

test("a pending profile read cannot repost after a reset", async () => {
    const { api, post, config, calls } = setup();
    let selection;
    const queue = createReposts({ api, config: () => config, selection: () => selection,
        ensureSelection: async () => {
            queue.reset();
            selection = { for_you_mode: "profile", identity_id: "a" };
        }, onChange() {}, turnOff() {} });
    await queue.toggle(post);
    assert.deepEqual(calls, []);
});

test("unrelated errors never recommend a follower profile or misdiagnose the post", async () => {
    for (const error of [
        { status: 403, detail: { code: "for_you_profile_not_follower", message: "Switch to @example" } },
        { status: 404, detail: "Not found" },
        { status: 500, detail: { code: "post_unavailable" } },
        { status: 403, detail: { code: "posts_rate_limited" } },
    ]) {
        const { api, post, states, reposts } = setup();
        api.setRepost = async () => { throw error; };
        await reposts.toggle(post);
        assert.equal(states.at(-1).notice, undefined);
        assert.deepEqual(states.at(-1).retry, { saved: true, profile: "a" });
    }
});

test("a captured retry from a previous profile cannot be replayed or look successful", async () => {
    const { api, calls, post, states, selection, reposts } = setup();
    api.setRepost = async (...args) => { calls.push(args); throw new Error("offline"); };
    const notices = [];
    reposts.subscribe((id, state, notice) => { if (notice) notices.push(notice); });
    await reposts.toggle(post);
    const stale = states.at(-1).retry;
    selection.identity_id = "b";
    reposts.sync();
    const transitions = states.length;
    await reposts.toggle(post, stale);
    assert.equal(states.length, transitions);
    assert.equal(calls.length, 1);
    assert.deepEqual(notices, ["Profile changed. Tap Repost again."]);
});

test("only the most recent retry survives rebuilding cards and reset clears it", async () => {
    const { api, post, states, reposts } = setup();
    api.setRepost = async () => { throw new Error("offline"); };
    await reposts.toggle(post);
    const old = states.at(-1).retry;
    const next = { ...post, id: "next" };
    await reposts.toggle(next);
    const transitions = states.length;
    await reposts.toggle(post, old);
    assert.equal(states.length, transitions);
    assert.equal(reposts.retryFor(post), undefined);
    assert.deepEqual(reposts.retryFor(structuredClone(next)), { saved: true, profile: "a" });
    reposts.reset();
    assert.equal(reposts.retryFor(next), undefined);
});

async function lostRepost({ initial = false, status = 408, undoError = { status: 0 } } = {}) {
    const context = setup();
    const { api, post, calls, reposts } = context;
    post.saved_by_me = initial;
    const other = structuredClone(post);
    const server = { saved: initial };
    reposts.subscribe((id, state) => {
        if (!state) return;
        for (const copy of [post, other]) reposts.apply(copy, state);
    });
    let release;
    api.setRepost = async (...args) => {
        calls.push(args);
        if (calls.length === 1) {
            if (status !== 403) server.saved = args[1];
            await new Promise(resolve => { release = resolve; });
            throw { status };
        }
        if (calls.length === 2 && undoError) throw undoError;
        server.saved = args[1];
    };
    reposts.toggle(post);
    await Promise.resolve();
    const undo = reposts.toggle(other);
    release();
    await undo;
    return { ...context, server, other };
}

test("Undo after a lost repost reply offers an explicit removal retry across players", async () => {
    const { calls, server, post, other, reposts, states, changes } = await lostRepost();
    assert.deepEqual(calls, [["post", true, "a"], ["post", false, null]]);
    assert.equal(server.saved, true);
    assert.equal(states.at(-1).failed, true);
    assert.deepEqual(changes, []);
    assert.deepEqual(post.counts, { saves: 7, likes: 1 });
    const retry = reposts.retryFor(other);
    assert.deepEqual(retry, { saved: false, profile: null });
    assert.equal(reposts.retryFor(post), retry);
    const refreshed = structuredClone(post);
    assert.equal(reposts.retryFor(refreshed), undefined);
    await reposts.toggle(refreshed, retry);
    assert.equal(calls.length, 2);
    await reposts.toggle(post, retry);
    await reposts.toggle(other, retry);
    assert.deepEqual(calls.slice(2), [["post", false, null]]);
    assert.equal(server.saved, false);
    assert.equal(reposts.retryFor(other), undefined);
    assert.equal(other.counts.saves, 7);
});

test("uncertain Undo retry survives another failure and expires on actor change, reset or disable", async () => {
    for (const cancel of ["actor", "reset", "disable", "owner"]) {
        const { api, calls, post, reposts, config, selection } = await lostRepost({ initial: true, status: 503 });
        const retry = reposts.retryFor(post);
        assert.deepEqual(retry, { saved: true, profile: "a" });
        api.setRepost = async (...args) => { calls.push(args); throw { status: 0 }; };
        await reposts.toggle(post, retry);
        assert.deepEqual(calls[2], ["post", true, "a"]);
        const latest = reposts.retryFor(post);
        assert.ok(latest && latest !== retry);
        if (cancel === "actor") selection.identity_id = "b";
        if (cancel === "reset") reposts.reset();
        if (cancel === "disable") config.for_you_saves_enabled = false;
        if (cancel === "owner") api.userId = () => "other";
        reposts.sync();
        await reposts.toggle(post, latest);
        assert.equal(calls.length, 3);
        assert.equal(reposts.retryFor(post), undefined);
    }
});

test("a confirmed Undo or a known initial refusal never creates an unnecessary retry", async () => {
    for (const options of [{ status: 0, undoError: null }, { status: 403 }]) {
        const { post, server, states, reposts } = await lostRepost(options);
        assert.equal(server.saved, false);
        assert.equal(states.at(-1).failed, false);
        assert.equal(reposts.retryFor(post), undefined);
    }
});

test("a rate-limited Undo still offers removal after a lost public reply and honors Retry-After", async t => {
    const clock = t.mock.method(Date, "now", () => 1_000);
    const undoError = { status: 429, detail: { code: "posts_rate_limited" }, retryAfterSeconds: 5 };
    const { reposts, post, states, calls, server } = await lostRepost({ undoError });
    assert.equal(server.saved, true);
    assert.equal(states.at(-1).notice, "Too many tries. Wait a moment and try again.");
    const retry = reposts.retryFor(post);
    assert.deepEqual(retry, { saved: false, profile: null });
    await reposts.toggle(post, retry);
    assert.equal(calls.length, 2);
    assert.equal(reposts.retryFor(post), retry);
    clock.mock.mockImplementation(() => 6_000);
    await reposts.toggle(post, retry);
    assert.deepEqual(calls.slice(2), [["post", false, null]]);
    assert.equal(server.saved, false);
    assert.equal(reposts.retryFor(post), undefined);
});

test("a refused repost still shows only the rate-limit notice", async () => {
    const { api, post, states, reposts } = setup();
    api.setRepost = async () => { throw { status: 429, detail: { code: "posts_rate_limited" } }; };
    await reposts.toggle(post);
    assert.equal(states.at(-1).notice, "Too many tries. Wait a moment and try again.");
    assert.equal(reposts.retryFor(post), undefined);
});

test("a read-only Undo preserves only the uncertain removal until an explicit retry", async () => {
    const undoError = { status: 403, accountReadOnly: true };
    const { reposts, post, states, calls, server } = await lostRepost({ undoError });
    assert.equal(server.saved, true);
    assert.equal(states.at(-1).notice, "Your account is read-only");
    const retry = reposts.retryFor(post);
    assert.deepEqual(retry, { saved: false, profile: null });
    assert.equal(calls.length, 2);
    await reposts.toggle(post, retry);
    assert.deepEqual(calls.slice(2), [["post", false, null]]);
    assert.equal(server.saved, false);
    assert.equal(reposts.retryFor(post), undefined);
});

test("a definite read-only rejection does not offer a retry on a new repost or removal", async () => {
    for (const initial of [false, true]) {
        const { api, post, states, reposts } = setup();
        post.saved_by_me = initial;
        api.setRepost = async () => { throw { status: 403, accountReadOnly: true }; };
        await reposts.toggle(post);
        assert.equal(states.at(-1).notice, "Your account is read-only");
        assert.equal(post.saved_by_me, initial);
        assert.equal(reposts.retryFor(post), undefined);
    }
});

for (const alt of [true, false]) test("one read confirms a saved post after the reply is lost, alt=" + alt, async () => {
    const { api, post, calls, states, changes, reposts } = setup();
    post.owner = { identity_kind: alt ? "alt" : "main" };
    api.setRepost = async (...args) => { calls.push(args); throw { status: 408 }; };
    const reads = [];
    const card = { id: post.id, saved_by_me: true, counts: { saves: 13 } };
    if (alt) api.refreshPosts = async ids => { reads.push(ids); return { posts: [{ id: "other" }, card] }; };
    else api.post = async id => { reads.push([id]); return card; };
    await reposts.toggle(post);
    assert.deepEqual(calls, [[post.id, true, "a"]]);
    assert.deepEqual(reads, [[post.id]]);
    assert.equal(post.saved_by_me, true);
    assert.equal(post.counts.saves, 13);
    assert.equal(changes.length, 1);
    assert.equal(states.at(-1).failed, false);
    assert.equal(reposts.retryFor(post), undefined);
});

test("queued Undo aborts recovery and sends a single removal", async () => {
    const { api, post, calls, reposts } = setup();
    let started;
    const reading = new Promise(resolve => { started = resolve; });
    api.setRepost = async (...args) => { calls.push(args); if (args[1]) throw { status: 0 }; };
    api.post = async (id, { signal }) => new Promise((_, reject) => {
        started(signal);
        signal.addEventListener("abort", () => reject({ status: 0 }), { once: true });
    });
    reposts.toggle(post);
    const signal = await reading;
    const done = reposts.toggle(post);
    assert.equal(signal.aborted, true);
    await done;
    assert.deepEqual(calls, [[post.id, true, "a"], [post.id, false, null]]);
    assert.equal(post.saved_by_me, false);
    assert.equal(post.counts.saves, 7);
    assert.equal(reposts.retryFor(post), undefined);
});

// post_saves is keyed by user and post. Only the initial public write is
// profile-specific. A recovery read must never repeat it on another profile.
for (const confirmed of [true, false]) {
    test("switching profiles during recovery never republishes, saved_by_me=" + confirmed, async () => {
        const { api, post, calls, changes, states, reposts, selection } = setup();
        api.setRepost = async (...args) => {
            calls.push([selection.identity_id, ...args]);
            throw { status: 503 };
        };
        let reads = 0;
        api.post = async id => {
            reads++;
            selection.identity_id = "another";
            reposts.sync();
            return { id, saved_by_me: confirmed, counts: { saves: 13 } };
        };
        await reposts.toggle(post);
        assert.deepEqual(calls, [["a", post.id, true, "a"]]);
        assert.equal(reads, 1);
        assert.equal(post.saved_by_me, confirmed);
        assert.equal(post.counts.saves, confirmed ? 13 : 7);
        assert.equal(states.at(-1).failed, !confirmed);
        assert.equal(changes.length, confirmed ? 1 : 0);
        assert.equal(reposts.preview(post.id), undefined);
        assert.equal(reposts.retryFor(post), undefined);
    });
}

for (const mode of ["wrong id", "not saved", "missing", "offline", "disabled", "reset", "owner"]) {
    test("a lost write never confirms an untrusted or stale result: " + mode, async () => {
        const { api, post, calls, changes, reposts, config } = setup();
        api.setRepost = async (...args) => { calls.push(args); throw { status: 503 }; };
        let reads = 0;
        api.post = async (id, { signal }) => {
            reads++;
            if (mode === "offline") throw { status: 408 };
            if (mode === "missing") return { id };
            if (mode === "disabled") config.for_you_saves_enabled = false;
            if (mode === "owner") api.userId = () => "another";
            if (mode === "reset") { reposts.reset(); assert.equal(signal.aborted, true); }
            return { id: mode === "wrong id" ? "wrong" : id, saved_by_me: mode !== "not saved" };
        };
        await reposts.toggle(post);
        assert.equal(reads, 1);
        assert.equal(calls.length, 1);
        assert.equal(post.saved_by_me, false);
        assert.equal(changes.length, 0);
        assert.equal(reposts.preview(post.id), undefined);
        assert.equal(Boolean(reposts.retryFor(post)), ["wrong id", "not saved", "offline", "missing"].includes(mode));
    });
}

test("explicit refusals and a normal success never trigger recovery reads", async () => {
    for (const status of [403, 404, 429, 204]) {
        const { api, post, reposts } = setup();
        let reads = 0;
        api.post = async () => { reads++; };
        api.setRepost = async () => { if (status !== 204) throw { status }; };
        await reposts.toggle(post);
        assert.equal(reads, 0);
        assert.equal(post.saved_by_me, status === 204);
    }
});

test("a public repost for a profile another device has left asks for a fresh tap as the new one", async () => {
    const { api, config, selection, post } = setup();
    const calls = [], states = [], checks = [];
    let selected = selection;
    const reposts = createReposts({
        api, config: () => config, selection: () => selected, onChange() {}, turnOff() {},
        async actorCheck(fresh) { checks.push(Boolean(fresh)); if (fresh) selected = { identity_id: "b", for_you_mode: "profile" }; return !fresh; },
    });
    reposts.subscribe((id, state, notice) => states.push({ ...state, notice: notice ?? state?.notice }));
    api.setRepost = async (...args) => { calls.push(args); if (args[2] === "a") throw { status: 409, detail: { code: "for_you_profile_changed" } }; };
    await reposts.toggle(post);
    assert.deepEqual(calls, [["post", true, "a"]], "never replayed as the other profile");
    assert.deepEqual(checks, [false, true]);
    assert.equal(post.saved_by_me, false);
    assert.equal(states.at(-1).notice, "Profile changed. Tap Repost again.");
    assert.equal(states.at(-1).retry, undefined);
    await reposts.toggle(post);
    assert.deepEqual(calls[1], ["post", true, "b"]);
    assert.equal(post.saved_by_me, true);
});
