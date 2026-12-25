// The promise behind X-Valid-Online-Replies (app/for-you/reply-access.js): a
// video that answers a post or a comment is shown only while the server says
// so, asked for again when its minute ends, and saved only with its source's yes.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

// The page's own events, for a page that leaves the screen and comes back.
const page = Object.assign(new EventTarget(), { hidden: false });
const win = new EventTarget();
globalThis.document = page;
globalThis.addEventListener = win.addEventListener.bind(win);
const hide = (hidden) => { page.hidden = hidden; page.dispatchEvent(new Event("visibilitychange")); };

const access = await import("../../app/for-you/reply-access.js");
const { serverClock } = await import("../../app/server-clock.js");
const { createForYouAPI, readCards } = await import("../../app/for-you/api.js");
const { canSaveVideo } = await import("../../app/for-you/share.js");
const { SAVE_ERRORS, checkReplyAgain } = await import("../../app/for-you/save-video.js");

const START = 1_800_000_000_000;
const EDGE = "https://stories.validappcdn.com/p";
let made = 0;
/** A reply as alt_presenter.py sends it, `seconds` from the end of its minute. */
function reply(fields = {}, seconds = 60) {
    const end = Math.floor(Date.now() / 1000) + seconds;
    made += 1;
    return {
        id: `reply-${made}`, kind: "video", audience: "everyone", owner: { user_id: "profile", identity_kind: "alt", is_mine: false },
        requires_online_access: true, reply_source_allows_export: true, reply_access_expires_at: end, reply_to: { post_id: "source", username: "demo" },
        media: [{ content_type: "video/mp4", width: 720, height: 1280, url: `${EDGE}/${made}.mp4?e=${end}`, thumbnail_url: `${EDGE}/${made}.jpg?e=${end}`,
            variants: [{ rendition: "720p", url: `${EDGE}/${made}-720.mp4?e=${end}` }], request_headers: { "x-valid-media-key": "demo" } }],
        ...fields,
    };
}
const plain = () => ({ id: "plain", kind: "video", audience: "everyone", owner: { user_id: "profile", identity_kind: "alt" }, media: [{ content_type: "video/mp4", url: `${EDGE}/plain.mp4?e=1` }] });
const bare = (post) => post.media.every((item) => !item.url && !item.thumbnail_url && !item.variants && !item.request_headers);
function clock(t) {
    t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: START });
    // Lets go of what the test held, and of its timer, while the fake clock still runs.
    t.after(() => { hide(true); hide(false); });
}
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

test("a reply's minute ends at the earliest date it names, and one that names none is never shown", (t) => {
    clock(t);
    const post = reply();
    assert.equal(access.needsAccess(post), true);
    assert.equal(access.accessUntil(post), START + 60_000);
    assert.equal(access.isCovered(post), false);
    post.media[0].variants[0].url = `${EDGE}/early.mp4?e=${START / 1000 + 20}`;
    assert.equal(access.accessUntil(post), START + 20_000);
    for (const field of ["reply_to", "reply_to_comment", "requires_online_access"]) {
        const silent = { id: field, kind: "video", [field]: field === "requires_online_access" || {}, media: [{ content_type: "video/mp4", url: `${EDGE}/undated.mp4` }] };
        assert.equal(access.isCovered(silent), true, field);
        assert.equal(bare(silent), true);
    }
    assert.equal(access.isCovered(reply({ reply_access_expires_at: "soon" })), true);
    // Any other post is untouched, even with an old link.
    assert.equal(access.needsAccess(plain()), false);
    assert.equal(access.isCovered(plain()), false);
});

test("at the end its links leave the post and every screen is told; its shape and its date stay", (t) => {
    clock(t);
    const told = [];
    const stop = new AbortController();
    access.onReplyAccess((fresh) => told.push(fresh), { signal: stop.signal });
    const post = reply({}, 5), later = reply({}, 60), other = plain();
    [post, later, other].forEach(access.holdReply);
    t.mock.timers.tick(4_900);
    assert.equal(access.isCovered(post), false);
    assert.deepEqual(told, []);
    t.mock.timers.tick(200);
    assert.equal(access.isCovered(post), true);
    assert.deepEqual(post.media, [{ content_type: "video/mp4", width: 720, height: 1280 }]);
    assert.equal(post.reply_access_expires_at, START / 1000 + 5);
    assert.deepEqual(told, [false]);
    assert.equal(access.isCovered(later), false);
    assert.match(other.media[0].url, /plain/);
    t.mock.timers.tick(60_000);
    assert.equal(bare(later), true);
    stop.abort();
    access.announce();
    assert.equal(told.length, 2);
});

test("out of sight nothing of a reply stays, nor does one that arrives there; coming back asks at once", (t) => {
    clock(t);
    const told = [];
    const stop = new AbortController();
    access.onReplyAccess((fresh) => told.push(fresh), { signal: stop.signal });
    const post = reply();
    access.holdReply(post);
    hide(true);
    assert.equal(access.isCovered(post), true);
    assert.equal(bare(post), true);
    const late = reply();
    access.holdReply(late);
    assert.equal(bare(late), true);
    told.length = 0;
    hide(false);
    assert.deepEqual(told, [true]);
    assert.equal(access.isCovered(post), true);

    // Kept by the browser for Back, a page can show its last picture before any code runs.
    const kept = reply();
    access.holdReply(kept);
    win.dispatchEvent(new Event("pagehide"));
    assert.equal(bare(kept), true);
    win.dispatchEvent(new Event("pageshow"));
    const next = reply();
    access.holdReply(next);
    assert.equal(access.isCovered(next), false);
    stop.abort();
});

test("a new answer shows it again with what the server says now; one already over stays covered", (t) => {
    clock(t);
    const post = reply({ liked_by_me: true }, 1);
    access.holdReply(post);
    t.mock.timers.tick(1_500);
    assert.equal(access.isCovered(post), true);
    access.renewReply(post, { ...reply({ audience: "followers", reply_source_allows_export: false, reply_to: { post_id: "source", username: "renamed" } }), id: post.id,
        owner: { user_id: "profile", identity_kind: "alt", avatar_url: "/new.jpg" } });
    assert.equal(access.isCovered(post), false);
    assert.equal(post.audience, "followers");
    assert.equal(post.reply_source_allows_export, false);
    assert.equal(post.reply_to.username, "renamed");
    assert.equal(post.owner.avatar_url, "/new.jpg");
    assert.equal(post.liked_by_me, true);
    assert.match(post.media[0].url, /\.mp4/);
    // The new minute ends too.
    t.mock.timers.tick(61_000);
    assert.equal(bare(post), true);
    access.renewReply(post, { ...reply({}, -5), id: post.id });
    assert.equal(access.isCovered(post), true);
    assert.equal(bare(post), true);
    // A field the server stopped sending goes.
    const { reply_to: _gone, ...without } = reply();
    access.renewReply(post, { ...without, id: post.id });
    assert.equal("reply_to" in post, false);
});

test("the server's clock decides, not a device clock that is set wrong", (t) => {
    clock(t);
    const at = performance.now();
    // The device runs ten minutes ahead of the server.
    serverClock.record({ serverTime: START - 600_000, sentAt: at - 20, receivedAt: at });
    try {
        const now = access.replyNow();
        assert.ok(Math.abs(now - (START - 600_000)) < 2_000);
        const post = reply({ reply_access_expires_at: (START - 600_000) / 1000 + 60, media: [{ content_type: "video/mp4", url: `${EDGE}/a.mp4` }] });
        assert.equal(access.isCovered(post), false);
        const over = reply({ reply_access_expires_at: (START - 600_000) / 1000 - 10, media: [{ content_type: "video/mp4", url: `${EDGE}/a.mp4` }] });
        assert.equal(access.isCovered(over), true);
    } finally {
        // The wall clock jumps, so the sample is dropped.
        t.mock.timers.setTime(START + 60_000);
        access.replyNow();
    }
    assert.equal(access.replyNow(), START + 60_000);
});

test("offline it stays covered and asks ever more rarely; the connection back asks at once", async (t) => {
    clock(t);
    const stop = new AbortController();
    const post = reply({}, 0);
    let online = false, asks = 0;
    const run = access.keepAsking({
        signal: stop.signal,
        wanted: () => (access.isCovered(post) ? [post] : []),
        async ask() {
            asks += 1;
            if (!online) throw new Error("offline");
            access.renewReply(post, { ...reply(), id: post.id });
        },
    });
    access.onReplyAccess((fresh) => run(fresh), { signal: stop.signal });
    await run();
    // Every other announcement in the meantime starts nothing.
    for (let i = 0; i < 5; i++) await run();
    assert.equal(asks, 1);
    for (const [seconds, count] of [[2, 2], [5, 3], [15, 4], [30, 5], [60, 6], [120, 7], [120, 8]]) {
        t.mock.timers.tick(seconds * 1000 - 1);
        await settle();
        assert.equal(asks, count - 1, `${seconds} s`);
        t.mock.timers.tick(1);
        await settle();
        assert.equal(asks, count, `${seconds} s`);
        assert.equal(access.isCovered(post), true);
    }
    online = true;
    win.dispatchEvent(new Event("online"));
    await settle();
    assert.equal(asks, 9);
    assert.equal(access.isCovered(post), false);
    stop.abort();
});

test("asks for ten at a time, once each, and never loops on an answer that is already over", async (t) => {
    clock(t);
    const stop = new AbortController();
    const posts = Array.from({ length: 13 }, () => reply({}, 0));
    const asked = [];
    let seconds = 60;
    const run = access.keepAsking({
        signal: stop.signal,
        wanted: () => posts.filter(access.isCovered),
        async ask(batch) { asked.push(batch.length); for (const post of batch) access.renewReply(post, { ...reply({}, seconds), id: post.id }); },
    });
    await run();
    await settle();
    assert.deepEqual(asked, [10, 3]);
    t.mock.timers.tick(61_000);
    asked.length = 0;
    seconds = -30;
    await run();
    await settle();
    for (let i = 0; i < 5; i++) await run();
    assert.deepEqual(asked, [10]);
    stop.abort();
    t.mock.timers.tick(600_000);
    await settle();
    assert.deepEqual(asked, [10]);
});

test("every For You call asks for replies, and a fresh read leaves out a source that is gone", async () => {
    const calls = [];
    const post = reply();
    const answers = { "/for-you-profile-posts/refresh": { posts: [] } };
    const api = createForYouAPI({
        getUserId: () => "viewer",
        getAPI: () => ({ baseURL: "/api/v1", async request(path, options) {
            calls.push([options.method, path.split("?")[0], options.headers["X-Valid-Online-Replies"]]);
            return Object.entries(answers).find(([end]) => path.endsWith(end))?.[1] ?? {};
        } }),
    });
    await api.page();
    await api.raw("/users/viewer/liked-posts?identity_id=a");
    await api.savedVideo(post.id);
    await api.profilePosts("profile");
    await api.post(post.id);
    const cards = await readCards(api, [post], new AbortController().signal);
    assert.equal(cards.has(post.id), false);
    assert.deepEqual(calls.map(([method]) => method), ["GET", "GET", "POST", "GET", "GET", "POST"]);
    assert.ok(calls.every(([, , header]) => header === "1"), JSON.stringify(calls));
    const real = globalThis.fetch;
    let sent;
    globalThis.fetch = async (_url, options) => { sent = options.headers; return {}; };
    try { await api.postEvents({ events: [] }, { keepalive: true }); } finally { globalThis.fetch = real; }
    assert.equal(sent["X-Valid-Online-Replies"], "1");
});

test("a main account's post that is gone or was made private is left out, and the others still get their answer", async () => {
    const main = { id: "main", owner: { user_id: "friend", identity_kind: "main" } }, alt = reply();
    const failed = (status, code) => Object.assign(new Error("no"), { status, detail: { code } });
    let answer;
    const api = { refreshPosts: async () => ({ posts: [alt] }), post: async () => { throw answer; } };
    for (const code of ["post_unavailable", "post_private"]) {
        answer = failed(404, code);
        assert.deepEqual([...(await readCards(api, [main, alt])).keys()], [alt.id], code);
    }
    // Anything else is no answer.
    for (const other of [failed(0), failed(503), failed(404, "for_you_web_off")]) {
        answer = other;
        await assert.rejects(readCards(api, [main, alt]), (error) => error === other);
    }
});

test("no Save video when what it answers says no, whoever may see it and whoever made it", () => {
    const own = { user_id: "profile", identity_kind: "alt", is_mine: true };
    assert.equal(canSaveVideo(reply(), "viewer"), true);
    assert.equal(canSaveVideo(reply({ owner: own }), "viewer"), true);
    for (const allows of [false, undefined, null]) {
        assert.equal(canSaveVideo(reply({ reply_source_allows_export: allows }), "viewer"), false);
        assert.equal(canSaveVideo(reply({ reply_source_allows_export: allows, owner: own }), "viewer"), false);
    }
    assert.equal(canSaveVideo(reply({ audience: "followers" }), "viewer"), false);
    assert.equal(canSaveVideo(plain(), "viewer"), true);
});

test("a downloaded reply is asked about again before it is handed over", async () => {
    const post = reply({ reply_to: undefined, reply_to_comment: { comment_id: "c1", post_id: "source" } });
    const { signal } = new AbortController();
    const check = (card, options = {}) => checkReplyAgain({
        api: { refreshPosts: async () => { if (card instanceof Error) throw card; return { posts: card ? [{ ...card, id: post.id }] : [] }; } },
        post, signal, allowed: (fresh) => canSaveVideo(fresh, "viewer"), ...options,
    });
    const comment = { reply_to: undefined, reply_to_comment: { comment_id: "c1", post_id: "source" } };
    assert.ok(await check(reply(comment)) > Date.now());
    const says = (message) => (error) => error.saveProblem === message;
    await assert.rejects(check(null), says(SAVE_ERRORS.unavailable));
    await assert.rejects(check(reply({ ...comment, reply_source_allows_export: false })), says(SAVE_ERRORS.privatePost));
    await assert.rejects(check(reply(comment, -1)), says(SAVE_ERRORS.unavailable));
    await assert.rejects(check(reply({ ...comment, reply_to_comment: undefined })), says(SAVE_ERRORS.unavailable));
    await assert.rejects(check(reply({ ...comment, owner: { user_id: "another", identity_kind: "alt" } })), says(SAVE_ERRORS.unavailable));
    await assert.rejects(check(Object.assign(new Error("offline"), { status: 0 })), says(SAVE_ERRORS.transfer));
    await assert.rejects(check(reply(comment), { signal: AbortSignal.abort() }).then(() => { throw new Error("handed over"); }), /./);
});

test("the service worker keeps no copy of a reply's video, its picture or the answer that named them", async () => {
    const source = await readFile(new URL("../../app/service-worker.js", import.meta.url), "utf8");
    const listeners = {}, kept = [];
    const origin = "https://validapp.lol";
    const self = {
        location: { origin }, registration: { scope: `${origin}/app/` }, clients: { claim() {}, matchAll: async () => [] },
        addEventListener: (name, listener) => { (listeners[name] ||= []).push(listener); },
    };
    const cache = { match: async () => undefined, put: async (request) => { kept.push(String(request.url || request)); }, keys: async () => [], delete: async () => true, addAll: async () => {} };
    vm.runInNewContext(source, {
        self, URL, URLSearchParams, Headers, Response, Request, queueMicrotask, setTimeout, clearTimeout, indexedDB: { open: () => ({}) }, Date,
        caches: { open: async () => cache, match: async () => undefined, keys: async () => [], delete: async () => true },
        fetch: async () => new Response("bytes", { status: 200 }),
    });
    const end = Math.floor(Date.now() / 1000) + 60;
    const answered = [];
    for (const [url, destination] of [
        [`${EDGE}/clip.mp4?i=a&v=tag&e=${end}&t=x`, "video"], [`${EDGE}/clip.jpg?i=a&v=tag&e=${end}&t=x`, "image"],
        [`${origin}/api/v1/users/viewer/for-you?ring=for_you`, ""],
    ]) {
        const waiting = [];
        const event = {
            request: { url, destination, method: "GET", mode: destination ? "no-cors" : "cors", headers: new Headers() },
            respondWith: (answer) => waiting.push(answer), waitUntil: (work) => waiting.push(work),
        };
        for (const listener of listeners.fetch) listener(event);
        answered.push(waiting.length > 0);
        await Promise.race([Promise.allSettled(waiting), new Promise((done) => setTimeout(done, 200))]);
    }
    assert.equal(answered[2], false, "the API is never answered by the worker");
    assert.deepEqual(kept, []);
});
