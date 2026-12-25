// Explore, links and usage counts for the filters people make: the parts with
// no screen (the screens are in tests/filters-explore.spec.js).
import test from "node:test";
import assert from "node:assert/strict";
import { filterSharesKey, linkFromSearch, openLink, PENDING_LIFETIME_MS, rememberFilterShare } from "../../app/routes/deep-links.js";
import { forgetFilterShare, keepFilterLink, openFilterLink, pendingFilterLink, sharedTokens } from "../../app/filters/link.js";
import { countsLine, createFilterList, drawnBox, FILTER_REPORT_REASONS, ownerOf, wearsLine, wordScale } from "../../app/filters/page.js";
import { KINDS, searchTerm } from "../../app/filters/explore.js";
import { createLinkDelivery, recentChats, sendTitle } from "../../app/filters/share.js";
import { storyLine, storyMessage } from "../../app/filters/story-card.js";
import { createFilterUsage, SHARED, uses } from "../../app/filters/usage.js";
import { addedFilters, filterName } from "../../app/filters/yours.js";

const memory = () => {
    const kept = new Map();
    return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value)), removeItem: (key) => kept.delete(key), kept };
};
const row = (id, more = {}) => ({ filter: { id: String(id) }, wears: 0, ...more });
const later = () => { let settle; const promise = new Promise((resolve, reject) => { settle = { resolve, reject }; }); return { promise, ...settle }; };
const token = (n) => `token-number-${n}`;

// MARK: Links

test("a filter link opens the camera only where the caller can, and is kept either way", async () => {
    const link = linkFromSearch(`?filter=${token(1)}`), opened = [];
    assert.deepEqual(link, { kind: "filter", value: token(1) });
    const off = memory();
    assert.equal(await openLink(link, { userId: () => "ANA", storage: off }), "opened");
    assert.deepEqual([...off.kept], [[filterSharesKey("ana"), JSON.stringify([token(1)])]], "off: kept, and nothing else is written");
    const on = memory();
    assert.equal(await openLink(link, { userId: () => "ana", storage: on, openFilter: async (value) => { opened.push(value); } }), "opened");
    assert.deepEqual(opened, [token(1)]);
    assert.deepEqual(sharedTokens(on, "ana"), [token(1)]);
    for (const openFilter of [() => { throw new Error("no camera"); }, async () => { throw new Error("no camera"); }]) {
        assert.equal(await openLink(link, { userId: () => "ana", storage: memory(), openFilter }), "opened", "a camera that can't open doesn't bring the link back");
    }
});

test("the links are one account's, newest first, twelve at most, and one can be forgotten", () => {
    const storage = memory();
    for (let n = 1; n <= 14; n++) rememberFilterShare(storage, "ana", token(n));
    rememberFilterShare(storage, "ana", token(5));
    assert.equal(sharedTokens(storage, "ana").length, 12);
    assert.deepEqual(sharedTokens(storage, "ana").slice(0, 3), [token(5), token(14), token(13)]);
    assert.deepEqual(sharedTokens(storage, "ben"), []);
    assert.equal(forgetFilterShare(storage, "ana", token(14)).includes(token(14)), false);
    assert.equal(sharedTokens(storage, "ana").length, 11);
    storage.setItem(filterSharesKey("ana"), "not json");
    assert.deepEqual(sharedTokens(storage, "ana"), []);
    storage.setItem(filterSharesKey("ana"), JSON.stringify(["short", 7, token(1)]));
    assert.deepEqual(sharedTokens(storage, "ana"), [token(1)]);
    assert.deepEqual(sharedTokens(null, "ana"), []);
});

test("a link waits for the camera once, for its own account, a day at most", () => {
    const storage = memory(), now = 1_800_000_000_000;
    assert.equal(keepFilterLink(storage, "ANA", token(1), now), true);
    assert.equal(pendingFilterLink(storage, "ben", now), null);
    assert.equal(pendingFilterLink(storage, "ana", now + 1000), token(1));
    assert.equal(pendingFilterLink(storage, "ana", now + 1000), null, "read once");
    assert.deepEqual(sharedTokens(storage, "ana"), [token(1)], "still under Yours");
    keepFilterLink(storage, "ana", token(2), now);
    assert.equal(pendingFilterLink(storage, "ana", now + PENDING_LIFETIME_MS), null);
    assert.equal(keepFilterLink(storage, "ana", "../../elsewhere", now), false);
    assert.equal(keepFilterLink(storage, null, token(1), now), false);
});

test("a link's filter goes on the camera of the account that opened it", async () => {
    const storage = globalThis.localStorage = memory(), worn = [];
    const recipe = { render_mode: "live_recipe", schema_version: 6, renderer_kind: "generic", asset_parts: [], sticker_kind: "star", sticker_count: 3 };
    const filter = { id: "f1", name: "Star rain", recipe, minimumRenderer: 1, artURL: null, shareToken: token(1), colors: ["#FFFFFF", "#000000"] };
    const context = { userId: () => "ana", api: { shared: async () => filter }, camera: { filters: { wear: async (one) => { worn.push(one.id); return true; } } } };
    const told = [];
    assert.equal(await openFilterLink(context, token(1), { onWear: (one) => told.push(one.id) }), "worn");
    assert.deepEqual([worn, told], [["f1"], ["f1"]]);
    assert.deepEqual(sharedTokens(storage, "ana"), [token(1)]);
    let reader = "ana";
    const left = { ...context, userId: () => reader, api: { shared: async () => { reader = "ben"; return filter; } } };
    assert.equal(await openFilterLink(left, token(1)), "gone");
    assert.deepEqual(worn, ["f1"], "nothing goes on for the next account");
    assert.equal(await openFilterLink({ ...context, userId: () => null }, token(1)), "gone");
    delete globalThis.localStorage;
});

test("added filters leave out ones that are gone or can't be drawn here", async () => {
    const storage = memory(), recipe = { render_mode: "live_recipe", schema_version: 6, renderer_kind: "generic", asset_parts: [] };
    for (const n of [3, 2, 1]) rememberFilterShare(storage, "ana", token(n));
    const answers = { [token(1)]: { id: "a", recipe, minimumRenderer: 1 }, [token(2)]: { id: "b", recipe: { ...recipe, background_style: "photo" }, minimumRenderer: 1 } };
    const api = { shared: async (one) => { if (!answers[one]) throw Object.assign(new Error("Filter not found"), { status: 404 }); return answers[one]; } };
    assert.deepEqual((await addedFilters({ api, userId: "ana" }, storage)).map(({ id }) => id), ["a"]);
});

// MARK: The list

test("pages add up, each filter once, until the last", async () => {
    const pages = { 0: { filters: [row(1), row(2)], nextOffset: 2 }, 2: { filters: [row(2), row(3)], nextOffset: null } }, asked = [];
    const list = createFilterList({ read: async (what) => { asked.push(what); return pages[what.offset]; } });
    assert.equal(list.loading, true, "loading before the first answer, never empty");
    await list.load(true, { tab: "popular" });
    await list.load(false);
    assert.deepEqual(list.entries.map(({ filter }) => filter.id), ["1", "2", "3"]);
    await list.load(false);
    assert.deepEqual(asked.map(({ tab, offset }) => [tab, offset]), [["popular", 0], ["popular", 2]]);
});

test("a page with nothing this browser draws is passed by itself, a few in a row at most", async () => {
    const asked = [], list = createFilterList({ read: async ({ offset }) => { asked.push(offset); return { filters: offset === 40 ? [row(9)] : [], nextOffset: offset + 20 }; } });
    await list.load(true, {});
    assert.deepEqual([asked, list.entries.length, list.nextOffset], [[0, 20, 40], 1, 60]);
    asked.length = 0;
    await list.load(false);
    assert.deepEqual(asked, [60, 80, 100, 120]);
    assert.deepEqual([list.entries.length, list.loading, list.failed], [1, false, false]);
    const none = createFilterList({ read: async ({ offset }) => { if (offset) throw new Error("offline"); return { filters: [], nextOffset: 20 }; } });
    await none.load(true, {});
    assert.equal(none.failed, true, "nothing to show and more behind it that can't be read: failed, not empty");
});

test("an older answer never lands in a newer list, and only the newest ends the spinner", async () => {
    const answers = { popular: later(), new: later() }, signals = {};
    const list = createFilterList({ read: ({ tab, signal }) => { signals[tab] = signal; return answers[tab].promise; } });
    const first = list.load(true, { tab: "popular" }), second = list.load(true, { tab: "new" });
    assert.equal(signals.popular.aborted, true);
    answers.popular.resolve({ filters: [row("old")], nextOffset: 5 });
    await first;
    assert.deepEqual([list.entries, list.loading, list.nextOffset], [[], true, null]);
    answers.new.resolve({ filters: [row("new")], nextOffset: null });
    await second;
    assert.deepEqual([list.entries.map(({ filter }) => filter.id), list.loading], [["new"], false]);
    const stopped = later(), closed = createFilterList({ read: () => stopped.promise });
    const waiting = closed.load(true, {});
    closed.stop();
    stopped.resolve({ filters: [row(1)], nextOffset: null });
    await waiting;
    assert.deepEqual(closed.entries, []);
});

test("a first page that fails says so; a later one keeps what is there and can be asked for again", async () => {
    let fails = true;
    const list = createFilterList({ read: async ({ offset }) => { if (fails) throw new Error("offline"); return { filters: [row(offset)], nextOffset: offset + 1 }; } });
    await list.load(true, {});
    assert.deepEqual([list.failed, list.loading, list.entries], [true, false, []]);
    fails = false;
    await list.load(true);
    fails = true;
    await list.load(false);
    assert.deepEqual([list.failed, list.entries.length, list.nextOffset], [false, 1, 1]);
    fails = false;
    await list.load(false);
    assert.equal(list.entries.length, 2);
});

// MARK: Usage

test("a use is counted for each place that took it", () => {
    assert.deepEqual(uses({ video: true, places: ["chat", "story"] }), [{ kind: "used_video", where: "chat" }, { kind: "used_video", where: "story" }]);
    assert.deepEqual(uses({ places: ["saved", "elsewhere"] }), [{ kind: "used_photo", where: "saved" }]);
});

test("an event is tried once more, then dropped, and none is sent after the account has gone", async () => {
    const sent = [];
    let failures = 1;
    const api = { event: async (...event) => { sent.push(event); if (failures-- > 0) throw new Error("offline"); } };
    const usage = createFilterUsage({ api, retryDelay: 1 });
    await usage.report("f1", [SHARED]);
    assert.deepEqual(sent, [["f1", "shared", undefined], ["f1", "shared", undefined]]);
    sent.length = 0; failures = 2;
    await usage.report("f1", uses({ places: ["post", "chat"] }));
    assert.deepEqual(sent.map(([, , where]) => where), ["post", "post", "chat"]);
    await usage.report(null, [SHARED]);
    assert.equal(sent.length, 3, "a built-in lens has no id: nothing is sent");
    sent.length = 0; failures = 1;
    const slow = createFilterUsage({ api, retryDelay: 60_000 }), waiting = slow.report("f1", uses({ places: ["chat", "story"] }));
    await new Promise((resolve) => setImmediate(resolve));
    slow.end();
    await waiting;
    await slow.report("f1", [SHARED]);
    assert.equal(sent.length, 1);
});

// MARK: Sharing

test("sending again after a failure keeps the request ids and skips the chats already told", async () => {
    let made = 0, fails = true;
    const sent = [], delivery = createLinkDelivery(() => `r${++made}`);
    const send = async (chat, request) => { if (chat === "b" && fails) { sent.push([chat, request, "lost"]); throw new Error("offline"); } sent.push([chat, request]); };
    await assert.rejects(delivery.deliver(["a", "b", "c"], send));
    fails = false;
    await delivery.deliver(["a", "b", "c"], send);
    assert.deepEqual(sent, [["a", "r1"], ["b", "r2", "lost"], ["b", "r2"], ["c", "r3"]]);
});

test("the share sheet's button and its recent chats are the iPhone's", () => {
    assert.deepEqual([[], ["Riley"], ["Riley", "Kai"]].map(sendTitle), ["Send", "Send to Riley", "Send to 2 chats"]);
    const chats = Array.from({ length: 8 }, (_, id) => ({ id }));
    assert.equal(recentChats({ chats, people: [] }, "").length, 6);
    assert.deepEqual(recentChats({ chats, people: [] }, "ri"), []);
    assert.deepEqual(recentChats({ chats: chats.slice(0, 3), people: [] }, ""), [], "the list alone shows them");
    assert.equal(recentChats({ chats: chats.slice(0, 3), people: [{}] }, "").length, 3);
});

// MARK: Words and pictures

test("the words are the iPhone's", () => {
    assert.deepEqual([wearsLine(1), wearsLine(0), wearsLine(4812), wearsLine(undefined)], ["1 wear", "0 wears", "4,812 wears", "0 wears"]);
    assert.equal(countsLine({ wears: 412, posts: 1 }), "412 wears · 1 post");
    assert.deepEqual(KINDS.map(([, label]) => label), ["Crowns & hats", "Glasses", "Characters", "Spooky", "Makeup", "Stickers"]);
    assert.deepEqual(FILTER_REPORT_REASONS.map(({ value }) => value), ["nudity", "bullying", "violence", "hate", "spam", "impersonation", "minor_safety", "other"]);
    assert.deepEqual([searchTerm(" a "), searchTerm(" ab "), searchTerm("abc", false)], [null, "ab", null]);
    assert.deepEqual([filterName("  Hi  "), filterName("x".repeat(60)).length], ["Hi", 48]);
    assert.deepEqual([ownerOf({ userId: "ANA" }), ownerOf({ userId: () => null })], ["ana", ""]);
});

test("words too wide for a tile are drawn smaller, to a point", () => {
    assert.deepEqual([wordScale(89, 80, .85), wordScale(89, 89, .85), wordScale(89, 95, .85), wordScale(89, 200, .85), wordScale(0, 0, .8)], [1, 1, .93, .85, 1]);
});

test("a drawing is cut to what is drawn, with a small margin", () => {
    const alpha = (x, y) => (x >= 40 && x < 60 && y >= 10 && y < 20 ? 255 : x === 0 ? 8 : 0);
    assert.deepEqual(drawnBox(alpha, 100, 50), { x: 38, y: 8, width: 24, height: 14 });
    assert.equal(drawnBox(() => 0, 10, 10), null);
    assert.deepEqual(drawnBox(() => 255, 10, 10), { x: 0, y: 0, width: 10, height: 10 });
});

test("a photo's story card says whose filter it is, and a message carries the link", () => {
    assert.equal(storyLine(true), "Try my filter on Valid");
    assert.equal(storyLine(false), "Try this filter on Valid");
    assert.equal(storyMessage(true, "https://validapp.lol/f/abc"), "Try my filter on Valid \u2728 https://validapp.lol/f/abc");
});
