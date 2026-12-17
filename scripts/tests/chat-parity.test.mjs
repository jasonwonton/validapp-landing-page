import test from 'node:test';
import assert from 'node:assert/strict';
import { historyVisible, canSaveMessage, createHistoryReceipts, historyReceiptAnswer, historyReceiptRetryDelay } from '../../app/chat/history.js';
import { viewOncePresentation } from '../../app/chat/view-once.js';
const message = { id: 'm', room_sequence: 1, kind: 'text', status: 'active', delivery_state: 'sent' };
const storage = () => { const data = new Map(); return { get length(){return data.size}, key:n=>[...data.keys()][n], getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k) }; };
test('server deadlines hide unsaved content while preserving Mementos and disallowing ephemeral saves', () => {
 assert.equal(historyVisible({...message,history_expires_at:new Date(100).toISOString()},101),false);
 assert.equal(historyVisible({...message,status:'history_cleared'}),false);
 assert.equal(historyVisible({...message,kind:'memento',history_expires_at:new Date(100).toISOString()},101),true);
 assert.equal(canSaveMessage(message),true);
 for(const patch of [{view_once:true},{kind:'memento'},{kind:'story'},{delivery_state:'sending'},{status:'deleted_by_author'}]) assert.equal(canSaveMessage({...message,...patch}),false);
});
test('native view-once labels distinguish sender, fresh, current-session replay, consumed and expired', () => {
 const m={kind:'photo',view_once:true,view_once_remaining_views:2,view_once_available:true};
 assert.equal(viewOncePresentation(m).label,'Tap to view');
 assert.equal(viewOncePresentation({...m,view_once_remaining_views:1}).label,'Opened');
 assert.equal(viewOncePresentation({...m,view_once_remaining_views:1},{canReplay:true}).label,'Hold to replay');
 assert.equal(viewOncePresentation({...m,view_once_remaining_views:1},{canReplay:true,armed:true}).label,'Tap to replay');
 assert.equal(viewOncePresentation({...m,view_once_remaining_views:0,view_once_available:false}).label,'Opened');
 assert.equal(viewOncePresentation({...m,view_once_available:false}).label,'Expired');
 assert.equal(viewOncePresentation({...m,viewer_is_sender:true}).label,'Delivered');
 assert.equal(viewOncePresentation({...m,viewer_is_sender:true,view_once_opened_count:2,view_once_recipient_count:2}).label,'Opened by everyone');
});
test('exact view receipts survive a failed exit and recover after a crashed lease, without ending another live tab', async () => {
 const saved=storage(), calls=[];let fail=false,now=1000;
 const api={user:{id:'user'},recordChatHistoryViews:async(u,c,sequences,ended)=>{calls.push({u,c,sequences,ended});if(fail)throw Error('offline');return{ok:true};}};
 const first=createHistoryReceipts({api,userId:'user',storage:saved,now:()=>now,sessionId:'one'});
 first.viewed('chat',[1,2,2,0,3.5]);await first.flush();
 assert.deepEqual(calls[0],{u:'user',c:'chat',sequences:[1,2],ended:false});
 const second=createHistoryReceipts({api,userId:'user',storage:saved,now:()=>now,sessionId:'two'});await second.flush();assert.equal(calls.length,1);await second.close();
 fail=true;await first.close();assert(saved.length>0);
 now+=121000;fail=false;
 const recovered=createHistoryReceipts({api,userId:'user',storage:saved,now:()=>now,sessionId:'three'});await recovered.flush();
 assert.deepEqual(calls.at(-1),{u:'user',c:'chat',sequences:[1,2],ended:true});assert.equal(saved.length,0);await recovered.close();
});
test('view receipts chunk at 200 and never cross an account switch', async () => {
 const calls=[];const api={user:{id:'a'},recordChatHistoryViews:async(u,c,seq,ended)=>{calls.push({u,seq,ended});return{ok:true};}};
 const receipts=createHistoryReceipts({api,userId:'a',storage:storage()});receipts.viewed('chat',Array.from({length:450},(_,i)=>i+1));await receipts.flush();assert.deepEqual(calls.map(c=>c.seq.length),[200,200,50]);api.user={id:'b'};await receipts.close();assert.equal(calls.length,3);
});

// ---- What the server's answers do to the receipt queue (ChatHistoryReceiptPolicy on iPhone) ----
const refusal = (status, detail) => Object.assign(new Error('refused'), { status, detail });
const forbidden = () => refusal(403, { code: 'chat_forbidden', message: 'You are not a member of this chat' });
const mementoLocked = () => refusal(423, { code: 'chat_memento_required', message: "Post today's Memento to open this chat" });
function receiptHarness(t, answer) {
    t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
    const calls = [], saved = storage();
    const api = { user: { id: 'user' }, recordChatHistoryViews: async (u, chat, sequences, ended) => {
        calls.push({ chat, sequences, ended });
        const error = answer({ chat, sequences, ended });
        if (error) throw error;
        return { ok: true };
    } };
    const receipts = createHistoryReceipts({ api, userId: 'user', storage: saved, sessionId: 'one' });
    // Two turns of the 30 s retry timer, with the queue allowed to drain after each.
    const later = async (turns = 2) => { for (let i = 0; i < turns; i++) { t.mock.timers.tick(30_000); for (let turn = 0; turn < 3; turn++) await new Promise(resolve => setImmediate(resolve)); } };
    return { calls, receipts, saved, later, api };
}
test('the answer is read from the status and the code, never from the wording', () => {
    assert.equal(historyReceiptAnswer(forbidden()), 'not_member');
    assert.equal(historyReceiptAnswer(refusal(403, { code: 'chat_forbidden', message: 'reworded' })), 'not_member');
    assert.equal(historyReceiptAnswer(refusal(403, 'Cannot access resources for another user.')), 'other_account');
    assert.equal(historyReceiptAnswer(mementoLocked()), 'locked');
    assert.equal(historyReceiptAnswer(refusal(422, [{ msg: 'bad' }])), 'rejected');
    assert.equal(historyReceiptAnswer(refusal(400, { code: 'chat_timezone_invalid' })), 'rejected');
    // Kept for a retry: a proxy's bare 403, another 403 code, offline, a 5xx, a rate limit.
    for (const error of [refusal(403, '<html>Forbidden</html>'), refusal(403, { code: 'chat_restricted' }), refusal(0), refusal(503, 'down'), refusal(429, 'slow'), new Error('offline')]) {
        assert.equal(historyReceiptAnswer(error), null);
    }
});
test('a room the server refuses (403 chat_forbidden) is asked once: no retry on the timer, on new rows, or after a restart', async (t) => {
    const { calls, receipts, saved, later } = receiptHarness(t, () => forbidden());
    receipts.viewed('gone', [1, 2]); await receipts.flush();
    assert.equal(calls.length, 1);
    await later();
    receipts.viewed('gone', [3, 4]); await receipts.flush();
    await later();
    assert.equal(calls.length, 1);
    // Nothing is left on disk for the next session to resend.
    assert.equal(saved.length, 0);
    // Leaving sends nothing for it either; opening the room again may ask, once.
    await receipts.leave('gone');
    assert.equal(calls.length, 1);
    receipts.viewed('gone', [9]); await receipts.flush();
    assert.equal(calls.length, 1);
    receipts.entered('gone');
    receipts.viewed('gone', [5]); await receipts.flush(); await later();
    assert.deepEqual(calls.map(c => c.sequences), [[1, 2], [5]]);
    await receipts.close();
    assert.equal(calls.length, 2);
});
test('a refused room does not hold up another room\'s receipts', async (t) => {
    const { calls, receipts } = receiptHarness(t, ({ chat }) => chat === 'gone' ? forbidden() : null);
    receipts.viewed('gone', [1]); receipts.viewed('fine', [7]); await receipts.flush(); await receipts.flush();
    assert.deepEqual(calls.filter(c => c.chat === 'fine'), [{ chat: 'fine', sequences: [7], ended: false }]);
    await receipts.close();
});
test('a room waiting for today\'s Memento (423) sends no views until it is unlocked, then sends what is on screen once', async (t) => {
    let isLocked = true;
    const { calls, receipts, later } = receiptHarness(t, ({ ended }) => isLocked && !ended ? mementoLocked() : null);
    receipts.viewed('daily', [1, 2]); await receipts.flush();
    assert.equal(calls.length, 1);
    // Locked: more rows come on screen, the timer turns; nothing is sent.
    receipts.viewed('daily', [3]); await receipts.flush();
    await later();
    assert.equal(calls.length, 1);
    // An unlock for another room changes nothing here.
    receipts.unlocked('other'); await receipts.flush();
    assert.equal(calls.length, 1);
    isLocked = false;
    receipts.unlocked('daily'); await receipts.flush();
    assert.deepEqual(calls.at(-1), { chat: 'daily', sequences: [1, 2, 3], ended: false });
    assert.equal(calls.length, 2);
    // Once, not again on the timer or on a second unlock.
    receipts.unlocked('daily'); await later();
    assert.equal(calls.length, 2);
    await receipts.close();
    assert.deepEqual(calls.at(-1), { chat: 'daily', sequences: [1, 2, 3], ended: true });
});
test('leaving a locked room still reports the exit, which the server accepts', async (t) => {
    const { calls, receipts, saved } = receiptHarness(t, ({ ended }) => ended ? null : mementoLocked());
    receipts.viewed('daily', [4, 5]); await receipts.flush();
    await receipts.leave('daily');
    assert.deepEqual(calls, [{ chat: 'daily', sequences: [4, 5], ended: false }, { chat: 'daily', sequences: [4, 5], ended: true }]);
    assert.equal(saved.length, 0);
    await receipts.close();
});
test('a room that is not locked is unchanged: views go at once, new rows go alone, a dropped connection is retried', async (t) => {
    let offline = false;
    const { calls, receipts, later } = receiptHarness(t, () => offline ? new Error('offline') : null);
    receipts.viewed('open', [1, 2]); await receipts.flush();
    receipts.viewed('open', [2, 3]); await receipts.flush();
    assert.deepEqual(calls, [{ chat: 'open', sequences: [1, 2], ended: false }, { chat: 'open', sequences: [3], ended: false }]);
    offline = true;
    receipts.viewed('open', [4]); await receipts.flush();
    offline = false;
    await later();
    assert.deepEqual(calls.at(-1), { chat: 'open', sequences: [4], ended: false });
    assert.equal(calls.length, 4);
    await receipts.close();
});
test('a request the server calls malformed (422) is dropped, not resent while its rows stay on screen', async (t) => {
    const { calls, receipts, later } = receiptHarness(t, ({ ended }) => ended ? null : refusal(422, [{ msg: 'bad' }]));
    receipts.viewed('odd', [1]); await receipts.flush();
    receipts.viewed('odd', [1]); await later();
    assert.equal(calls.length, 1);
    await receipts.close();
});
test('an answer for another account holds every resend until the next view', async (t) => {
    let wrong = true;
    const { calls, receipts, later } = receiptHarness(t, () => wrong ? refusal(403, 'Cannot access resources for another user.') : null);
    receipts.viewed('chat', [1]); await receipts.flush();
    await later();
    assert.equal(calls.length, 1);
    wrong = false;
    receipts.viewed('chat', [2]); await receipts.flush();
    assert.deepEqual(calls.at(-1), { chat: 'chat', sequences: [1, 2], ended: false });
    await receipts.close();
});

test('a refusal that lands after the person left does not silence the next visit', async (t) => {
    t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
    const calls = []; let member = false, release;
    const gate = new Promise(resolve => { release = resolve; });
    const api = { user: { id: 'user' }, recordChatHistoryViews: async (u, chat, sequences, ended) => {
        calls.push({ sequences, ended });
        if (calls.length === 1) await gate;
        if (!member) throw forbidden();
        return { ok: true };
    } };
    const receipts = createHistoryReceipts({ api, userId: 'user', storage: storage(), sessionId: 'one' });
    receipts.viewed('room', [1]);
    const leaving = receipts.leave('room');
    release(); await leaving;
    assert.equal(calls.length, 1);
    // Added back before the next visit: opening the room reports again.
    member = true;
    receipts.entered('room');
    receipts.viewed('room', [5, 6]); await receipts.flush();
    assert.deepEqual(calls.at(-1), { sequences: [5, 6], ended: false });
    assert.equal(calls.length, 2);
    await receipts.close();
});
test('a room the account has left is forgotten: nothing queued is sent, nothing new is recorded, until it is opened again', async (t) => {
    let fail = true;
    const { calls, receipts, saved, later } = receiptHarness(t, () => fail ? new Error('offline') : null);
    receipts.viewed('left', [1, 2]); await receipts.flush();
    assert.equal(calls.length, 1);
    fail = false;
    receipts.forget('left');
    assert.equal(saved.length, 0);
    receipts.viewed('left', [3]); await receipts.leave('left'); await later(12);
    assert.equal(calls.length, 1);
    receipts.entered('left');
    receipts.viewed('left', [4]); await receipts.flush();
    assert.deepEqual(calls.at(-1), { chat: 'left', sequences: [4], ended: false });
    await receipts.close();
});
test('failures that may pass back off from 30 seconds to 5 minutes', async (t) => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 20].map(historyReceiptRetryDelay), [30_000, 60_000, 120_000, 240_000, 300_000, 300_000, 300_000]);
    for (const error of [refusal(503, 'down'), refusal(404, 'Not Found'), refusal(408), new Error('offline')]) {
        await t.test(String(error.status ?? 'offline'), async (t) => {
            let failing = true;
            const { calls, receipts, later } = receiptHarness(t, () => failing ? error : null);
            receipts.viewed('chat', [1]); await receipts.flush();
            // 30 minutes of the 30 s timer: tries at 0:00, 0:30, 1:30, 3:30, 7:30, 12:30, 17:30, 22:30, 27:30.
            const seen = [];
            for (let turn = 1; turn <= 60; turn++) { const before = calls.length; await later(1); if (calls.length > before) seen.push(turn * 30); }
            assert.deepEqual(seen, [30, 90, 210, 450, 750, 1050, 1350, 1650]);
            assert.equal(calls.length, 9); // every 30 s it was 61
            // Rows that come on screen meanwhile wait for the retry; they do not each ask.
            receipts.viewed('chat', [2]); receipts.viewed('chat', [3]);
            for (let turn = 0; turn < 3; turn++) await new Promise(resolve => setImmediate(resolve));
            assert.equal(calls.length, 9);
            // A reconnect tries at once, and a success ends the back-off.
            failing = false;
            await receipts.retry({ immediately: true });
            assert.deepEqual(calls.at(-1), { chat: 'chat', sequences: [1, 2, 3], ended: false });
            failing = true;
            receipts.viewed('chat', [4]); await receipts.flush();
            const before = calls.length;
            await later(1);
            assert.equal(calls.length, before + 1); // back at 30 s
            failing = false;
            await receipts.close();
        });
    }
});
test('a lock from yesterday is asked again on the new day, once', async (t) => {
    let isLocked = true;
    const { calls, receipts, later } = receiptHarness(t, ({ ended }) => isLocked && !ended ? mementoLocked() : null);
    receipts.viewed('daily', [1]); await receipts.flush();
    await later(10);
    assert.equal(calls.length, 1);
    t.mock.timers.tick(24 * 60 * 60_000);
    for (let turn = 0; turn < 3; turn++) await new Promise(resolve => setImmediate(resolve));
    await later(10);
    assert.equal(calls.length, 2); // asked on the new day, locked again, then quiet
    isLocked = false;
    await receipts.close();
});
test('a saved queue from an older session for a refused room is sent once, then gone', async (t) => {
    t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
    const saved = storage(), calls = [];
    saved.setItem('valid:chat-history-views:v1:user:old', JSON.stringify({ at: Date.now() - 10 * 60_000, rooms: [{ chat: 'left-room', open: [1, 2, 3], ended: [4] }, { chat: 'ok-room', open: [9], ended: [] }] }));
    const api = { user: { id: 'user' }, recordChatHistoryViews: async (u, chat, sequences, ended) => { calls.push({ chat, ended }); if (chat === 'left-room') throw forbidden(); return { ok: true }; } };
    const receipts = createHistoryReceipts({ api, userId: 'user', storage: saved, sessionId: 'new' });
    for (let i = 0; i < 10; i++) { t.mock.timers.tick(30_000); for (let turn = 0; turn < 4; turn++) await new Promise(resolve => setImmediate(resolve)); }
    assert.equal(calls.filter(call => call.chat === 'left-room').length, 1);
    assert.deepEqual(calls.filter(call => call.chat === 'ok-room'), [{ chat: 'ok-room', ended: true }]);
    assert.equal(saved.length, 0);
    await receipts.close();
});
