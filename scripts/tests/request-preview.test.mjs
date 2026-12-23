import assert from "node:assert/strict";
import test from "node:test";
import { readRequestPreview } from "../../app/chat/request-preview.js";

const chat = { id: "room", owner_user_id: "sender", membership_status: "invited", people_request: "added_you" };
const card = { user_id: "sender", chat_id: "room", held: true, messages_held: false };
const empty = { html: "", count: 0 };
const row = (room_sequence, kind, body) => ({
    id: "row-" + room_sequence, room_sequence, kind, body, sender_user_id: "sender",
    created_at: "2026-12-01T10:00:00Z",
});
const page = { chat_id: "room", held: false, messages: [row(1, "text", "Hello")] };
const read = (request, options) => readRequestPreview({
    api: { request }, viewer: "viewer", chat, card, current: () => true, ...options,
});

test("one uncached people read, ordered plain text, inert links, locked media with no payload", async () => {
    const calls = [];
    const { html, count } = await read(async (...args) => {
        calls.push(args);
        return { ...page, messages: [
            row(9, "text", "Last"), row(1, "text", "First <img> & https://example.org/"),
            ...["photo", "video", "audio", "sticker", "story", "memento", "story"].map((kind, i) => ({
                ...row(i + 2, kind, "PRIVATE"), url: "PRIVATE", view_once: true, story_share_context: i === 4 ? "reply" : null,
            })),
        ] };
    });
    assert.deepEqual(calls, [["/users/viewer/people/requests/sender/messages", { cache: "no-store" }]]);
    assert.equal(count, 9);
    assert.match(html, /First &lt;img&gt; &amp;[\s\S]*Photo[\s\S]*Video[\s\S]*Voice note[\s\S]*Accept to listen[\s\S]*Sticker[\s\S]*Replied to your Story[\s\S]*Memento[\s\S]*Story[\s\S]*Last/);
    assert.equal(html.match(/Accept to view/g)?.length, 6);
    assert.match(html, /<time/);
    assert.doesNotMatch(html, /PRIVATE|<img|<a\b|<button|<video|<audio|data-message-id/);
});

test("no fetch for held, empty, mismatched, blocked, group, accepted or stale invitations", async () => {
    let calls = 0;
    for (const options of [
        { card: { ...card, messages_held: true } }, { card: { user_id: "sender", held: true } },
        { card: { ...card, request_message_count: 0 } }, { card: { ...card, chat_id: "other" } },
        { card: { ...card, user_id: "other" } }, { card: null, chat: { ...chat, people_request_messages_held: true } },
        { chat: { ...chat, has_viewer_blocked_member: true } }, { chat: { ...chat, membership_status: "accepted" } },
        { chat: { ...chat, name: "Group" } }, { chat: { ...chat, people_request: null } }, { current: () => false },
    ]) assert.deepEqual(await read(() => { calls++; return page; }, options), empty);
    assert.equal(calls, 0);
});

test("missing card still checks the requester, ignores stale and unsafe responses", async () => {
    assert.equal((await read(() => page, { card: null })).count, 1);
    for (const data of [
        { held: true }, { held: null }, { chat_id: "other" }, { messages: [] },
        { messages: [{ ...page.messages[0], sender_user_id: "other" }] },
    ]) assert.deepEqual(await read(() => ({ ...page, ...data })), empty);
    const changed = { ...chat };
    assert.deepEqual(await read(() => { changed.id = "different"; return page; }, { chat: changed }), empty);
    let live = true;
    assert.deepEqual(await read(() => { live = false; return page; }, { current: () => live }), empty);
});

test("only an unsupported route permits legacy fallback, never a refused or stale request", async () => {
    const failure = (status, detail) => () => { throw { status, detail }; };
    assert.equal(await read(failure(404)), null);
    assert.equal(await read(failure(404, "Not Found")), null);
    for (const fail of [failure(404, { code: "people_not_found" }), failure(403), failure(503), failure(0)]) {
        assert.deepEqual(await read(fail), empty);
    }
    let live = true;
    assert.deepEqual(await read(() => { live = false; throw { status: 404 }; }, { current: () => live }), empty);
});
