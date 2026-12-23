import test from "node:test";
import assert from "node:assert/strict";
import { createRepeatPicks } from "../../app/repeat-picks/index.js";

function setup(t, knownChat, ensureBlocks = () => true) {
    const events = new EventTarget();
    globalThis.addEventListener = events.addEventListener.bind(events);
    globalThis.removeEventListener = events.removeEventListener.bind(events);
    globalThis.document = { querySelector: () => true };
    const root = {
        classList: { toggle() {} }, innerHTML:"",
        replaceChildren() { this.innerHTML = ""; },
        querySelectorAll: () => [],
    };
    const user = { id:"viewer" };
    const blocked = new Map();
    const calls = { reads:0, images:0, details:0, updates:0 };
    const api = {
        sessionRevision:1,
        async request() {
            calls.reads++;
            return { prompt:{ state:"matched", match_id:"mutual", chat_id:"room", expires_at:new Date().toISOString(),
                partner:{ user_id:"peer", first_name:"Alex", avatar_url:"/avatar" } } };
        },
        assetURL() { calls.images++; return ""; },
        async getChat() {
            calls.details++;
            return {chat:{id:"room",status:"active",membership_status:"accepted"},
                members:["viewer","peer"].map(user_id=>({user_id,status:"accepted"}))};
        },
    };
    const model = createRepeatPicks({
        root, api, userId: () => user.id, knownChat, ensureBlocks,
        getConfig: () => ({ enable_chats:true, enable_web_chats:true, repeat_pick_connect_enabled:true }),
        isBlocked: (viewer, person) => blocked.get(viewer) === person,
        updateChat() { calls.updates++; },
    });
    t.after(() => {
        model.reset();
        delete globalThis.document;
        delete globalThis.addEventListener;
        delete globalThis.removeEventListener;
    });
    return { root, model, user, api, blocked, calls, refreshBlocks: () => events.dispatchEvent(new Event("valid:blocked-people-updated")) };
}

test("An account block predating Chats suppresses a matched peer missing from the first page", async t => {
    const { root, model, blocked, calls, user, api } = setup(t);
    blocked.set(user.id, "peer");
    await model.refresh();
    assert.equal(root.innerHTML, "");
    assert.equal(model.visible(), false);
    assert.deepEqual(calls, { reads:1, images:0, details:0, updates:0 });
    user.id = "another";
    api.sessionRevision++;
    await model.refresh();
    assert.match(root.innerHTML, /Alex/);
    assert.equal(calls.images, 1);
});

test("A later block-list read removes only the matching peer without fetching the card again", async t => {
    const { root, model, blocked, calls, refreshBlocks } = setup(t, () => ({status:"active",membership_status:"accepted"}));
    await model.refresh();
    assert.match(root.innerHTML, /Alex/);
    blocked.set("viewer", "unrelated");
    blocked.set("another", "peer");
    refreshBlocks();
    assert.match(root.innerHTML, /Alex/);
    blocked.set("viewer", "peer");
    refreshBlocks();
    assert.equal(root.innerHTML, "");
    assert.equal(model.visible(), false);
    assert.deepEqual(calls, { reads:1, images:1, details:0, updates:0 });
});

test("A block discovered during a pending-room read prevents the row repair and the reveal", async t => {
    const { root, model, api, blocked, calls, refreshBlocks } = setup(t, () => ({status:"pending",membership_status:"invited"}));
    const getChat = api.getChat;
    api.getChat = async () => {
        const result = await getChat();
        blocked.set("viewer", "peer");
        refreshBlocks();
        return result;
    };
    await model.refresh();
    assert.deepEqual(calls, { reads:1, images:0, details:1, updates:0 });
    assert.equal(root.innerHTML, "");
});

test("A fresh-account match never resolves a name or avatar before the block list", async t => {
    let finish;
    const gate = new Promise(resolve => { finish = resolve; });
    const { root, model, blocked, calls } = setup(t, undefined, () => gate);
    const pending = model.refresh();
    await new Promise(setImmediate);
    assert.equal(root.innerHTML, "");
    assert.equal(calls.images, 0);
    blocked.set("viewer", "peer");
    finish(true);
    await pending;
    assert.equal(root.innerHTML, "");
    assert.equal(calls.images, 0);
});

test("A failed block read cannot reveal or reconcile a matched room", async t => {
    const conflict = () => ({status:"pending",membership_status:"invited"});
    const { root, model, calls } = setup(t, conflict, async () => false);
    await model.refresh();
    assert.equal(root.innerHTML, "");
    assert.deepEqual(calls, { reads:1, images:0, details:0, updates:0 });
});

test("An older host without the block readiness check cannot reveal a match", async t => {
    const { root, model, calls } = setup(t, undefined, null);
    await model.refresh();
    assert.equal(root.innerHTML, "");
    assert.equal(calls.images, 0);
});

test("A block read finishing after sign-out cannot reveal or repair the old room", async t => {
    let finish;
    const gate = new Promise(resolve => { finish = resolve; });
    const conflict = () => ({status:"pending",membership_status:"invited"});
    const { root, model, api, calls } = setup(t, conflict, () => gate);
    const pending = model.refresh();
    await new Promise(setImmediate);
    api.sessionRevision++;
    finish(true);
    await pending;
    assert.equal(root.innerHTML, "");
    assert.deepEqual(calls, { reads:1, images:0, details:0, updates:0 });
});
