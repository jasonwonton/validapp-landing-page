import test from "node:test";
import assert from "node:assert/strict";
import { connectProfileGate } from "../../app/for-you/profile-gate.js";
import { createRequestsModel } from "../../app/for-you/follow-requests.js";

const [a,b,c] = ["a","b","c"].map(id => ({id,username:id}));

test("two refused answers restore server order even when both were at index zero on tap", async () => {
    const first = Promise.withResolvers(), second = Promise.withResolvers();
    const model = createRequestsModel({
        followRequests: async () => ({requests:[a,b,c]}),
        approveRequest: () => first.promise,
        removeRequest: () => second.promise,
    },"mine");
    await model.refresh();
    const one = model.answer(a,true);
    const two = model.answer(b,false);
    assert.deepEqual(model.requests,[c]);
    first.reject({status:503});
    await one;
    second.reject({status:408});
    await two;
    assert.deepEqual(model.requests,[a,b,c]);
    assert.equal(model.approvals,0);
});

test("paging cannot resurrect a pending request or repeat a stalled cursor", async () => {
    const answer = Promise.withResolvers();
    const model = createRequestsModel({
        followRequests: async (_, {cursor} = {}) => ({requests:cursor ? [b,c] : [a,b], next_cursor:"same"}),
        approveRequest: () => answer.promise,
    },"mine");
    await model.refresh();
    const pending = model.answer(b,true);
    await model.loadMore();
    assert.deepEqual(model.requests,[a,c]);
    assert.equal(await model.answer(b,true),false);
    answer.resolve();
    await pending;
    assert.deepEqual(model.requests,[a,c]);
    assert.ok(!model.cursor || model.moreFailed);
    assert.equal(model.approvals,1);
});

test("a late page cannot restore an already answered row", async () => {
    const page = Promise.withResolvers();
    const model = createRequestsModel({
        followRequests: async (_, {cursor} = {}) => cursor ? page.promise : {requests:[a,b], next_cursor:"2"},
        removeRequest: async () => {},
    },"mine");
    await model.refresh();
    const loading = model.loadMore();
    await model.answer(b,false);
    page.resolve({requests:[b,c,c]});
    await loading;
    assert.deepEqual(model.requests,[a,c]);
});

test("lost approval reply recovers through Refresh without replaying the write", async () => {
    let writes = 0;
    const model = createRequestsModel({
        followRequests: async () => ({requests:writes ? [b] : [a,b]}),
        approveRequest: async () => { writes++; throw {status:408}; },
    },"mine");
    await model.refresh();
    await model.answer(a,true);
    assert.deepEqual(model.requests,[a,b]);
    assert.ok(model.error);
    await model.refresh();
    assert.deepEqual(model.requests,[b]);
    assert.equal(model.error,null);
    assert.equal(writes,1);
});

test("a later page denying access clears the private list", async () => {
    const model = createRequestsModel({
        followRequests: async (_, {cursor} = {}) => {
            if (cursor) throw {status:403};
            return {requests:[a],next_cursor:"2"};
        },
    },"mine");
    await model.refresh();
    await model.loadMore();
    assert.deepEqual(model.requests,[]);
    assert.equal(model.cursor,null);
    assert.equal(model.loaded,false);
    assert.ok(model.error);
});

test("a changed account cannot apply a late approval or send from the old model", async () => {
    let user = {id:"first"};
    connectProfileGate({getAPI: () => ({user})});
    try {
        const pending = Promise.withResolvers();
        let calls = 0;
        const model = createRequestsModel({
            followRequests: async () => ({requests:[a,b]}),
            approveRequest: () => { calls++; return pending.promise; },
        },"mine");
        await model.refresh();
        const first = model.answer(a,true);
        user = {id:"second"};
        pending.resolve();
        assert.equal(await first,false);
        assert.equal(model.approvals,0);
        assert.deepEqual(model.requests,[]);
        assert.equal(await model.answer(b,true),false);
        assert.equal(calls,1);
    } finally {
        connectProfileGate(null);
    }
});

test("a refresh and a pending approval cannot race", async () => {
    let reads = 0;
    const page = Promise.withResolvers(), answer = Promise.withResolvers();
    const model = createRequestsModel({
        followRequests: async () => ++reads === 1 ? {requests:[a,b]} : page.promise,
        approveRequest: () => answer.promise,
    },"mine");
    await model.refresh();
    const first = model.answer(a,true);
    await model.refresh();
    assert.equal(reads,1);
    answer.resolve();
    await first;
    const refresh = model.refresh();
    assert.equal(await model.answer(b,true),false);
    page.resolve({requests:[c]});
    await refresh;
    assert.deepEqual(model.requests,[c]);
});

test("first read can retry and a withdrawn request stays gone", async () => {
    let reads = 0;
    const model = createRequestsModel({
        followRequests: async () => {
            if (++reads === 1) throw {status:503};
            return {requests:[a,b]};
        },
        approveRequest: async () => { throw {status:404}; },
    },"mine");
    await model.refresh();
    assert.ok(model.error);
    await model.refresh();
    await model.answer(a,true);
    assert.deepEqual(model.requests,[b]);
    assert.equal(model.error,null);
    assert.equal(model.approvals,0);
});
