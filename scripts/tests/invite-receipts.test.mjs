import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { inviteReceipts } from "../../app/invite-receipts.js";

function fixture(t) {
    const disk = new Map(), calls = [], numbers = [], owner = "user-one", prefix = "valid:pwa:v1:user-one:invite-sent:";
    const storage = {
        getItem:key=>disk.get(key) ?? null, setItem:(key,value)=>disk.set(key,value), removeItem:key=>disk.delete(key),
    };
    const previous = Object.getOwnPropertyDescriptor(globalThis,"localStorage");
    Object.defineProperty(globalThis,"localStorage",{configurable:true,value:storage});
    t.after(()=>{
        if (previous) Object.defineProperty(globalThis,"localStorage",previous);
        else delete globalThis.localStorage;
    });
    function open(send = async()=>{}) {
        const api = { recordInviteSent(who,id,{sendEventId,recipients}) {
            assert.equal(who,owner);
            calls.push([id,sendEventId]);
            numbers.push(recipients);
            return send(id);
        } };
        const queue=inviteReceipts({api, owner, current:()=>true, prefix, keys:()=>[...disk.keys()].filter(k=>k.startsWith(prefix))});
        t.after(()=>queue.close());
        return queue;
    }
    return {disk,calls,numbers,storage,prefix,open};
}

test("a failing old link does not starve a fresh one",async t=>{
    const {open,calls,disk}=fixture(t);
    const stuck=randomUUID(), next=randomUUID();
    const q=open(async id=>{ if(id===stuck) throw {status:503}; });
    await q.record(stuck);
    await q.flush();
    await q.flush();
    await q.record(next);
    assert.equal(calls.filter(([id])=>id===next).length,1);
    assert.equal(disk.size,1);
});

test("a fresh share joining an unsuccessful send gets its own attempt",async t=>{
    const {open,calls}=fixture(t);
    let fail;
    const first=randomUUID(), next=randomUUID();
    const q=open(id=>id===first?new Promise((_,reject)=>{fail=reject;}):Promise.resolve());
    const active=q.record(first);
    q.record(next);
    fail({status:408});
    await active;
    assert.deepEqual(calls.map(([id])=>id),[first,next]);
});

test("a reconnect in another tab finds only this account's receipts",async t=>{
    const {open,calls,disk}=fixture(t);
    const other=open(), tab=open(async()=>{throw {status:0};});
    await tab.record(randomUUID());
    tab.close();
    disk.set("another-user:"+randomUUID(),"untouched");
    await other.flush();
    assert.equal(calls.length,2);
    assert.deepEqual(calls[0],calls[1]);
    assert.deepEqual([...disk.values()],["untouched"]);
});

test("retry-after covers new sends and foreground retries",async t=>{
    const {open,calls,disk}=fixture(t);
    const q=open(async()=>{throw {status:429,retryAfterSeconds:30};});
    await q.record(randomUUID());
    await q.record(randomUUID());
    await q.flush();
    assert.equal(calls.length,1);
    assert.equal(disk.size,2);
});

test("only ids and creation time persist, a permanent rejection ends the retry",async t=>{
    const {open,calls,disk,prefix}=fixture(t);
    const q=open(async()=>{ throw {status:0}; });
    const id=randomUUID();
    await q.record(id);
    const saved=JSON.parse(disk.get(prefix+calls[0][1]));
    assert.deepEqual(Object.keys(saved).sort(),["at","id"]);
    assert.equal(saved.id,id);
    q.close();
    const after=open(async()=>{throw {status:403};});
    await after.flush();
    assert.equal(disk.size,0);
    assert.deepEqual(calls[0],calls[1]);
});

test("restart rejects expired and malformed receipts and holds only 100",async t=>{
    const {open,disk,prefix,calls}=fixture(t);
    const now=Date.now(), old=randomUUID();
    for(let i=1;i<=102;i++) disk.set(prefix+randomUUID(),JSON.stringify({id:randomUUID(),at:now-i}));
    disk.set(prefix+randomUUID(),"invalid");
    disk.set(prefix+randomUUID(),JSON.stringify({id:"../invalid",at:now}));
    disk.set(prefix+randomUUID(),JSON.stringify({id:old,at:now-8*86400000}));
    const q=open();
    await q.flush();
    assert.equal(calls.length,100);
    assert.ok(calls.every(([id])=>id!==old));
    assert.equal(disk.size,0);
});

test("a closed queue cannot process a late completion",async t=>{
    const {open,disk,calls}=fixture(t);
    const q=open();
    q.close();
    await q.record(randomUUID());
    assert.equal(calls.length,0);
    assert.equal(disk.size,0);
});

test("storage refusal preserves in-memory retries and the original event id", async t=>{
    const {open,storage,disk,calls}=fixture(t);
    storage.setItem=()=>{throw new Error("quota");};
    let offline=true;
    const q=open(async()=>{if(offline)throw {status:0};});
    await q.record(randomUUID());
    offline=false;
    await q.flush();
    assert.deepEqual(calls[0],calls[1]);
    assert.equal(disk.size,0);
});

test("a new share finishing while a restored send succeeds is not dropped", async t=>{
    const {open,calls,disk}=fixture(t);
    let resolve;
    const first=randomUUID(), next=randomUUID();
    const q=open(id=>id===first?new Promise(done=>{resolve=done;}):Promise.resolve());
    const active=q.record(first);
    q.record(next);
    q.flush();
    resolve();
    await active;
    assert.deepEqual(calls.map(([id])=>id),[first,next]);
    assert.equal(disk.size,0);
});

test("the number an invite went to is sent with its receipt and never stored",async t=>{
    const {open,numbers,disk}=fixture(t);
    let down=true;
    const q=open(async()=>{ if(down) throw {status:503}; });
    await q.record(randomUUID(),["+14155550111"]);
    assert.equal([...disk.values()].join().includes("5550111"),false);
    down=false;
    await q.flush();
    assert.deepEqual(numbers,[["+14155550111"],["+14155550111"]]);
    assert.equal(disk.size,0);
});
