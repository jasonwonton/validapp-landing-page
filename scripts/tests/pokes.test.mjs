import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";
import {
    COPY, FAILURE, OPTIMISTIC_STATE, afterFailedPoke, afterFailedPokeBack, canSendPoke, failureMessage, initials, isIncoming,
    isPresentable, mergeRead, pokeItem, pokeItems, pokeState, pokesEnabled, profileButtons, profilePreview,
} from "../../app/pokes/model.js";
import { getPokeState, getPokes, sendPoke, sendPokeBack } from "../../app/pokes/api.js";

// Errors shaped as api.js's APIError and the demo's demoError.
const apiError = (status, detail) => Object.assign(new Error(typeof detail === "string" ? detail : detail?.message || "Request failed."), { name: "APIError", status, detail });
// six7 app/api/pokes.py:46-61 and app/services/people_rate_limit.py:36-43, as the server answers them.
const REFUSALS = {
    notFound: apiError(404, { code: "poke_not_found", message: "That poke is gone." }),
    unavailable: apiError(403, { code: "poke_unavailable", message: "You can't poke this person." }),
    already: apiError(409, { code: "poke_already_sent", message: "You already poked them. Wait for a poke back." }),
    daily: apiError(429, { code: "poke_daily_limit", message: "That's all your pokes for today." }),
    rate: apiError(429, { code: "people_rate_limited", message: "Too many tries. Wait a moment and try again." }),
    parent: apiError(403, { code: "people_parent_session_read_only", message: "Parents can't add people for an account." }),
    // _require_enabled: POKES_ENABLED off.
    off: apiError(404, "Not found"),
    // assert_user_access: another account's path.
    otherAccount: apiError(403, "Cannot access resources for another user."),
};

test("copy is iOS's PokeCopy, word for word", () => {
    assert.equal(COPY.title, "Pokes");
    assert.equal(COPY.poke, "Poke");
    assert.equal(COPY.pokeBack, "Poke back");
    assert.equal(COPY.poked, "Poked");
    assert.equal(COPY.pokedBack, "Poked back");
    assert.equal(COPY.emptyTitle, "No pokes yet");
    assert.equal(COPY.emptyMessage, "Poke someone from their profile. They’ll get to poke you back.");
    assert.equal(COPY.loadFailed, "Couldn’t load your pokes.");
    assert.equal(COPY.retry, "Try again");
    assert.equal(COPY.fallbackError, "Couldn’t poke. Try again.");
    assert.equal(COPY.waitingHint, "You can poke again after they poke you back.");
    assert.equal(COPY.pokedYou("Maya"), "Maya poked you");
    assert.equal(COPY.pokeLabel("Maya Chen"), "Poke Maya Chen");
    assert.equal(COPY.pokeBackLabel("Maya Chen"), "Poke back Maya Chen");
});

test("the switch is /config pokes_enabled, true only", () => {
    assert.equal(pokesEnabled({ pokes_enabled: true }), true);
    assert.equal(pokesEnabled({ pokes_enabled: false }), false);
    assert.equal(pokesEnabled({}), false);
    assert.equal(pokesEnabled(null), false);
    assert.equal(pokesEnabled({ pokes_enabled: "true" }), false);
});

test("pokeState normalises the server's PokeState", () => {
    assert.deepEqual(pokeState({ can_poke: true, waiting: false, incoming_poke_id: "p1" }), { can_poke: true, waiting: false, incoming_poke_id: "p1" });
    assert.deepEqual(pokeState({ can_poke: true }), { can_poke: true, waiting: false, incoming_poke_id: null });
    assert.deepEqual(pokeState({ can_poke: "yes", waiting: 1 }), { can_poke: false, waiting: false, incoming_poke_id: null });
    assert.equal(pokeState(null), null);
    assert.equal(pokeState("x"), null);
    assert.equal(isIncoming({ can_poke: true, waiting: false, incoming_poke_id: "p" }), true);
    assert.equal(isIncoming({ can_poke: true, waiting: true, incoming_poke_id: "p" }), false);
    assert.equal(isIncoming({ can_poke: true, waiting: false, incoming_poke_id: null }), false);
});

test("the profile shows Poke, the tick or Poke back only where iOS does", () => {
    const can = { can_poke: true, waiting: false, incoming_poke_id: null };
    const base = { enabled: true, isSelf: false, blockedByViewer: false };
    assert.deepEqual(profileButtons({ ...base, state: can }), { round: "poke", row: null });
    assert.deepEqual(profileButtons({ ...base, state: { ...can, waiting: true } }), { round: "waiting", row: null });
    assert.deepEqual(profileButtons({ ...base, state: { ...can, incoming_poke_id: "p" } }), { round: null, row: "back" });
    // Nothing: pokes off, their own profile, someone they blocked, no read yet, or the server says no
    // (a block either way, an under-13 outside their reach, the adult-minor gate, a deleted or bot account).
    const none = { round: null, row: null };
    assert.deepEqual(profileButtons({ ...base, enabled: false, state: can }), none);
    assert.deepEqual(profileButtons({ ...base, isSelf: true, state: can }), none);
    assert.deepEqual(profileButtons({ ...base, blockedByViewer: true, state: can }), none);
    assert.deepEqual(profileButtons({ ...base, state: null }), none);
    assert.deepEqual(profileButtons({ ...base, state: { can_poke: false, waiting: true, incoming_poke_id: "p" } }), none);
});

test("one poke at a time: no tap while busy, waiting or not allowed", () => {
    const can = { can_poke: true, waiting: false, incoming_poke_id: null };
    assert.equal(canSendPoke(can, false), true);
    assert.equal(canSendPoke({ ...can, incoming_poke_id: "p" }, false), true);
    assert.equal(canSendPoke(can, true), false);
    assert.equal(canSendPoke({ ...can, waiting: true }, false), false);
    assert.equal(canSendPoke({ ...can, can_poke: false }, false), false);
    assert.equal(canSendPoke(null, false), false);
    assert.deepEqual({ ...OPTIMISTIC_STATE }, { can_poke: true, waiting: true, incoming_poke_id: null });
});

test("a failed poke puts the button back with the server's words; 409 waits; a cancel is silent", () => {
    const before = { can_poke: true, waiting: false, incoming_poke_id: "p" };
    assert.deepEqual(afterFailedPoke(REFUSALS.already, before), { state: { ...OPTIMISTIC_STATE }, message: null });
    assert.deepEqual(afterFailedPoke(REFUSALS.unavailable, before), { state: before, message: "You can't poke this person." });
    assert.deepEqual(afterFailedPoke(REFUSALS.daily, before), { state: before, message: "That's all your pokes for today." });
    assert.deepEqual(afterFailedPoke(REFUSALS.rate, before), { state: before, message: "Too many tries. Wait a moment and try again." });
    assert.deepEqual(afterFailedPoke(REFUSALS.parent, before), { state: before, message: "Parents can't add people for an account." });
    assert.deepEqual(afterFailedPoke(REFUSALS.off, before), { state: before, message: "Not found" });
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    assert.deepEqual(afterFailedPoke(abort, before), { state: before, message: null });
});

test("failure words follow UserFacingError: the server's sentence, else iOS's status line, else the fallback", () => {
    assert.equal(failureMessage(REFUSALS.notFound), "That poke is gone.");
    assert.equal(failureMessage(REFUSALS.otherAccount), "Cannot access resources for another user.");
    // No sentence: the status's line.
    assert.equal(failureMessage(apiError(403, { code: "x" })), FAILURE.status[403]);
    assert.equal(failureMessage(apiError(404, "")), "That's no longer available.");
    assert.equal(failureMessage(apiError(429, "<html>")), "Too many attempts. Please wait a moment and try again.");
    // The browser's own timeout (api.js: 408, no detail) is iOS's connection line.
    assert.equal(failureMessage(apiError(408, null)), FAILURE.connection);
    assert.equal(failureMessage(apiError(504, null)), "That took too long. Please try again.");
    // A 422 (detail list), a 5xx page, a network failure, anything else.
    assert.equal(failureMessage(apiError(422, [{ loc: ["body"], msg: "bad" }])), COPY.fallbackError);
    assert.equal(failureMessage(apiError(500, "Internal Server Error")), "Valid is temporarily unavailable. Please try again shortly.");
    assert.equal(failureMessage(apiError(503, { message: "Down" })), "Valid is temporarily unavailable. Please try again shortly.");
    assert.equal(failureMessage(apiError(0, "Could not reach Valid.")), FAILURE.connection);
    assert.equal(failureMessage(new TypeError("Failed to fetch")), FAILURE.connection);
    assert.equal(failureMessage(new Error("boom")), COPY.fallbackError);
    assert.equal(failureMessage(null), COPY.fallbackError);
    assert.equal(isPresentable("Failed to decode: {}"), false);
    assert.equal(isPresentable("The operation couldn’t be completed. (NSURLErrorDomain error -1001.)"), false);
    assert.equal(isPresentable("x".repeat(201)), false);
    assert.equal(isPresentable("That poke is gone."), true);
});

test("list rows: malformed and repeated pokes dropped, names fall back as the server's do", () => {
    const row = (id, sender) => ({ poke_id: id, created_at: "2026-12-16T10:00:00Z", sender });
    const items = pokeItems({ pokes: [
        row("p1", { user_id: "u1", first_name: "Maya", display_name: "Maya Chen", username: "maya_c", avatar_url: "https://x/a.jpg" }),
        row("p1", { user_id: "u1", first_name: "Maya", display_name: "Maya Chen" }),
        row("p2", { user_id: "u2", first_name: " ", display_name: "", username: "" }),
        row(null, { user_id: "u3" }),
        { poke_id: "p4" },
        null,
    ] });
    assert.deepEqual(items.map((item) => item.poke_id), ["p1", "p2"]);
    assert.deepEqual(items[0].sender, { user_id: "u1", first_name: "Maya", display_name: "Maya Chen", username: "maya_c", avatar_url: "https://x/a.jpg" });
    assert.deepEqual(items[1].sender, { user_id: "u2", first_name: "Friend", display_name: "Friend", username: null, avatar_url: null });
    assert.deepEqual(pokeItems({}), []);
    assert.deepEqual(pokeItems(null), []);
    assert.equal(pokeItem({ poke_id: "p", sender: {} }), null);
});

test("a fresh read keeps only the rows answered here (they stay as Poked back)", () => {
    const item = (id) => ({ poke_id: id, sender: { user_id: `u-${id}` } });
    const previous = [item("a"), item("b"), item("c")];
    const read = [item("d"), item("a")];
    assert.deepEqual(mergeRead(read, previous, new Set(["b", "a"])).map((x) => x.poke_id), ["d", "a", "b"]);
    // A row gone from the server (a block, answered elsewhere) and not answered here goes.
    assert.deepEqual(mergeRead([], previous, new Set()).map((x) => x.poke_id), []);
});

test("a failed poke back: 409 is answered, a refusal is the banner's words", () => {
    assert.deepEqual(afterFailedPokeBack(REFUSALS.already), { answered: true, message: null });
    assert.deepEqual(afterFailedPokeBack(REFUSALS.notFound), { answered: false, message: "That poke is gone." });
    assert.deepEqual(afterFailedPokeBack(REFUSALS.unavailable), { answered: false, message: "You can't poke this person." });
    assert.deepEqual(afterFailedPokeBack(apiError(500, "x")), { answered: false, message: "Valid is temporarily unavailable. Please try again shortly." });
    assert.deepEqual(afterFailedPokeBack(Object.assign(new Error(), { name: "AbortError" })), { answered: false, message: null });
});

test("a row opens the person: a preview the profile screen can draw", () => {
    assert.deepEqual(profilePreview({ user_id: "u1", first_name: "Maya", display_name: "Maya Chen", username: "maya_c", avatar_url: "a.jpg" }),
        { user_id: "u1", first_name: "Maya", last_name: "Chen", username: "maya_c", profile_picture_url: "a.jpg" });
    assert.deepEqual(profilePreview({ user_id: "u2", first_name: "Friend", display_name: "Friend", username: null, avatar_url: null }),
        { user_id: "u2", first_name: "Friend", last_name: "", username: null, profile_picture_url: null });
    assert.equal(initials("Maya Chen"), "MC");
    assert.equal(initials("élan"), "É");
    assert.equal(initials(""), "?");
});

test("requests: the server's paths, methods and bodies, ids encoded", async () => {
    const calls = [];
    const request = async (path, options = {}) => { calls.push({ path, options }); return {}; };
    await getPokes(request, "me");
    await getPokeState(request, "me", "them/../x");
    await sendPoke(request, "me", "u1");
    await sendPokeBack(request, "me", "p1");
    assert.deepEqual(calls, [
        { path: "/users/me/pokes", options: {} },
        { path: "/users/me/pokes/state/them%2F..%2Fx", options: {} },
        { path: "/users/me/pokes", options: { method: "POST", body: JSON.stringify({ recipient_user_id: "u1" }) } },
        { path: "/users/me/pokes", options: { method: "POST", body: JSON.stringify({ poke_id: "p1" }) } },
    ]);
    // Exactly one target each (PokeSendRequest._one_target).
    for (const call of calls.slice(2)) assert.equal(Object.keys(JSON.parse(call.options.body)).length, 1);
});

// The demo answers as app/repositories/postgres/pokes.py does; the Playwright spec relies on it.
async function demo(search = "") {
    globalThis.location = { search };
    const { createDemo, demoConfig } = await import(`../../app/pokes/demo.js?${encodeURIComponent(search)}`);
    return { router: createDemo({ user: { id: "demo-user" } }), config: demoConfig() };
}
const refused = async (promise) => { try { await promise; return null; } catch (error) { return error; } };

test("demo: the pair rule, one open poke per direction and poke back", async () => {
    const { router, config } = await demo("?pokes=full");
    const request = router.request;
    assert.deepEqual(config, { pokes_enabled: true });
    assert.deepEqual(await getPokeState(request, "demo-user", "classmate-1"), { can_poke: true, waiting: false, incoming_poke_id: null });
    assert.deepEqual(await getPokeState(request, "demo-user", "classmate-5"), { can_poke: false, waiting: false, incoming_poke_id: null });
    assert.deepEqual(await getPokeState(request, "demo-user", "demo-user"), { can_poke: false, waiting: false, incoming_poke_id: null });
    const sent = await sendPoke(request, "demo-user", "classmate-1");
    assert.equal(sent.poked_back, false);
    assert.deepEqual(sent.state, { can_poke: true, waiting: true, incoming_poke_id: null });
    assert.equal((await refused(sendPoke(request, "demo-user", "classmate-1"))).status, 409);
    assert.equal((await refused(sendPoke(request, "demo-user", "classmate-5"))).detail.code, "poke_unavailable");
    const list = await getPokes(request, "demo-user");
    assert.deepEqual(list.pokes.map((poke) => poke.sender.first_name), ["Noah", "Ava"]);
    const back = await sendPokeBack(request, "demo-user", "poke-noah");
    assert.equal(back.poked_back, true);
    assert.equal((await refused(sendPokeBack(request, "demo-user", "poke-noah"))).status, 409);
    assert.equal((await refused(sendPokeBack(request, "demo-user", "nope"))).detail.code, "poke_not_found");
    assert.equal((await refused(request("/users/other/pokes"))).status, 403);
});

test("demo: each refusal state answers as the server does", async () => {
    for (const [state, status, code] of [["limit", 429, "poke_daily_limit"], ["refused", 403, "poke_unavailable"], ["taken", 409, "poke_already_sent"], ["rate", 429, "people_rate_limited"]]) {
        const { router } = await demo(`?pokes=${state}`);
        const error = await refused(sendPoke(router.request, "demo-user", "classmate-1"));
        assert.equal(error.status, status, state);
        assert.equal(error.detail.code, code, state);
    }
    const { router: gone } = await demo("?pokes=gone");
    assert.equal((await refused(sendPokeBack(gone.request, "demo-user", "poke-noah"))).detail.code, "poke_not_found");
    const { router: off, config } = await demo("?pokes=off");
    assert.deepEqual(config, { pokes_enabled: false });
    assert.equal((await refused(getPokes(off.request, "demo-user"))).status, 404);
    const { router: fail } = await demo("?pokes=fail");
    assert.equal((await refused(getPokes(fail.request, "demo-user"))).status, 500);
    const { router: empty } = await demo("?pokes=empty");
    assert.deepEqual((await getPokes(empty.request, "demo-user")).pokes, []);
});

test("view: a name, username or server message with markup is escaped everywhere", async () => {
    globalThis.location = { search: "" };
    const { listMarkup, profileSlotMarkup, roundButtonMarkup } = await import("../../app/pokes/view.js");
    const evil = "<img src=x onerror=alert(1)>\"'&";
    const item = pokeItem({ poke_id: "p\"><b>", created_at: null, sender: { user_id: "u\"><i>", first_name: evil, display_name: evil, username: evil, avatar_url: null } });
    const markup = listMarkup({ phase: "list", items: [item], error: evil });
    const profile = profileSlotMarkup({ error: evil, row: "back", name: evil }) + roundButtonMarkup({ kind: "poke", name: evil });
    for (const html of [markup, profile]) {
        assert.doesNotMatch(html, /<img src=x/);
        assert.doesNotMatch(html, /<b>|<i>/);
        assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;&quot;&#39;&amp;/);
    }
    assert.match(markup, /data-poke-back="p&quot;&gt;&lt;b&gt;"/);
    assert.match(markup, /data-poke-person="u&quot;&gt;&lt;i&gt;"/);
});

test("the service worker opens the Pokes list for a poke or poke-back push", async () => {
    const source = await readFile(new URL("../../app/service-worker.js", import.meta.url), "utf8");
    const listeners = {};
    const shown = [];
    const self = {
        location: { origin: "https://validapp.lol" },
        navigator: { userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/140 Mobile", setAppBadge: async () => {}, clearAppBadge: async () => {} },
        addEventListener: (name, fn) => { (listeners[name] ||= []).push(fn); },
        skipWaiting() {},
        registration: { showNotification: async (title, options) => { shown.push({ title, ...options }); }, getNotifications: async () => [] },
        clients: { matchAll: async () => [], openWindow: async () => {} },
    };
    vm.runInNewContext(source, { self, URL, URLSearchParams, indexedDB: undefined, fetch: async () => ({ ok: false }), queueMicrotask, caches: { open: async () => ({}) } });
    const push = async (payload) => {
        const waits = [];
        for (const listener of listeners.push) listener({ data: { json: () => payload }, waitUntil: (promise) => waits.push(promise) });
        await Promise.all(waits.map((promise) => promise.catch(() => null)));
    };
    // The server's link for pokes (six7 app/services/web_push.py _notification_url): the Feed.
    await push({ title: "Maya poked you 👉", body: "Tap to poke back.", type: "poke", url: "/app/?signin=1&notification=feed&tab=feed", tag: "valid-poke", data: { type: "poke", poke_id: "p1" } });
    await push({ title: "Maya poked you back 👉", body: "Your turn.", type: "poke_back", url: "/app/?signin=1&notification=feed&tab=feed", data: { type: "poke_back" } });
    await push({ title: "x", type: "vote_reacted", url: "/app/?signin=1&notification=feed&tab=feed" });
    const urls = shown.map((notification) => new URL(notification.data.url));
    assert.equal(urls[0].search, "?signin=1&notification=pokes");
    assert.equal(urls[1].search, "?signin=1&notification=pokes");
    assert.equal(urls[2].search, "?signin=1&notification=feed&tab=feed");
});
