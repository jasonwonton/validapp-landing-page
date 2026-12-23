import test from "node:test";
import assert from "node:assert/strict";
import { sendEach } from "../../app/chat/creation-delivery.js";

const person = id => ({ id, first: id, name: id });
const pair = id => ({ id: "chat-" + id, membership_status: "accepted", member_previews: [{ user_id: id }] });
const reject = (code, status = 403) => { throw Object.assign(new Error(), { detail: { code }, status }); };
const success = payload => {
    const chat = pair(payload.member_user_ids[0]);
    return { ...chat, initial_message: { id: "ack", chat_id: chat.id, client_request_id: payload.initial_message.client_request_id } };
};
function fixture(ids, open = success) {
    const writes = [], texts = [], requests = [];
    const options = {
        people: ids.map(person), groups: [], chats: [], owner: "viewer", body: "hey", attempts: new Map(),
        api: { request: async (url, init) => {
            assert.equal(url, "/users/viewer/chats");
            const payload = JSON.parse(init.body);
            writes.push(payload);
            return open(payload);
        } },
        queue: async text => { texts.push(text); return true; },
        eligible: () => true, liveChats: () => options.chats,
        store: { state: {}, canAddPeople: () => true, relation: () => "none", noteChatSend() {},
            requestFromChat: async (_, id) => { requests.push(id); return { relation: "requested" }; } },
    };
    return { options, writes, texts, requests };
}

test("retries keep the atomic route and both IDs across a lost response and a new room", async () => {
    const { options, writes, texts } = fixture(["x"], payload => writes.length === 1 ? { id: "empty" } : success(payload));
    assert.equal((await sendEach(options))[0].retryable, true);
    options.chats = [pair("x")];
    assert.equal((await sendEach(options))[0].outcome, "sent");
    assert.deepEqual(writes[1], writes[0]);
    assert.equal(texts.length, 0);
    assert.equal(options.attempts.size, 0);
});

test("an edited retry is a new intent, with new room and text IDs", async () => {
    const { options, writes } = fixture(["x"], () => reject("retry", 503));
    await sendEach(options);
    options.body = "different";
    await sendEach(options);
    assert.notEqual(writes[1].client_request_id, writes[0].client_request_id);
    assert.notEqual(writes[1].initial_message.client_request_id, writes[0].initial_message.client_request_id);
});

test("held messages only retry the request even when the pair becomes writable", async () => {
    const { options, writes, texts } = fixture(["x"], () => reject("chat_add_first"));
    let count = 0;
    options.store.requestFromChat = async () => ++count === 1 ? reject("busy", 503) : { relation: "added" };
    assert.equal((await sendEach(options))[0].retryable, true);
    options.chats = [pair("x")];
    assert.equal((await sendEach(options))[0].outcome, "requestOnly");
    assert.equal(count, 2);
    assert.equal(writes.length, 1);
    assert.equal(texts.length, 0);
});

for (const [name, change] of Object.entries({
    removed: () => [], replaced: () => [{ ...pair("y"), id: "different" }],
    held: () => [{ ...pair("y"), people_request_messages_held: true }],
    blocked: () => [{ ...pair("y"), has_viewer_blocked_member: true }],
    ended: () => [{ ...pair("y"), friendship: "ended" }],
    readOnly: () => [{ ...pair("y"), read_only: true }],
})) {
    test(`a ${name} room is never queued on stale permissions`, async () => {
        const { options, texts } = fixture(["x", "y"], payload => {
            options.chats = change();
            return success(payload);
        });
        options.chats = [pair("y")];
        const results = await sendEach(options);
        assert.equal(texts.length, 0);
        assert.equal(results[1].outcome, "failed");
    });
}

test("an add cap still lets remaining friends through with at most one open per remaining add", async () => {
    const { options, writes, requests } = fixture(["x", "y", "z"], payload =>
        payload.member_user_ids[0] === "x" ? reject("people_too_many_requests", 429) : success(payload));
    options.store.state.addsRemaining = 1;
    options.store.relation = id => id === "z" ? "added" : "none";
    assert.deepEqual((await sendEach(options)).map(r => r.outcome), ["limited", "limited", "sent"]);
    assert.deepEqual(writes.map(row => row.member_user_ids[0]), ["x", "z"]);
    assert.deepEqual(requests, []);
});

test("no fallback on an adult gate, a generic refusal or an unavailable initial message", async () => {
    const { options, requests } = fixture(["adult", "phone", "unavailable"], payload =>
        reject({ adult: "friends_reach_unavailable", phone: "phone_number_warning", unavailable: "chat_initial_message_unavailable" }[payload.member_user_ids[0]]));
    assert.deepEqual((await sendEach(options)).map(r => r.retryable), [false, false, false]);
    assert.deepEqual(requests, []);
});
