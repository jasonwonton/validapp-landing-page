// A challenge's score on its way to the leaderboard (app/weekly-game/score-outbox.js), against a pretend server.
import assert from 'node:assert/strict';
import test from 'node:test';

const store = new Map();
globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => { if (globalThis.full) throw new Error('QuotaExceededError'); store.set(key, value); }, removeItem: key => store.delete(key) };
const { createBoardRound, placeAtSchool, neighbors } = await import('../../app/weekly-game/score-outbox.js');
const BOARD = 'challenge-hoop-shot-v1', PENDING = /saved on this phone/, no = status => Object.assign(new Error('no'), { status });
const evidence = score => ({ frames: 1800, samples: [], score });

/** `starts` and `results` are answered in turn: a number is a refusal with that status, anything else works. */
function server({ user = 'ana', starts = [], results = [] } = {}) {
    const calls = []; let rounds = 0;
    const api = { user: { id: user }, calls,
        async startWeeklyGameRun(board) { calls.push(`start ${board}`); const next = starts.shift(); if (typeof next === 'number') throw no(next); return next ?? { run_id: `run-${user}-${++rounds}` }; },
        async finishWeeklyGameRun(board, run, sent) { calls.push(`send ${run} ${sent.score}`); const next = results.shift(); if (typeof next === 'number') throw no(next); return { score: sent.score }; },
        async getWeeklyGameLeaderboard(board) { calls.push('read'); return { board }; } };
    return api;
}
const round = (api, more = {}) => createBoardRound({ api, board: BOARD, wait: async () => {}, ...more });
test.beforeEach(() => { store.clear(); globalThis.full = false; });

test('a round starts on the server, its score is sent once, and the leaderboard is read', async () => {
    const api = server(), one = round(api);
    await one.start(); assert.deepEqual(await one.save(evidence(12)), { board: BOARD });
    assert.deepEqual(api.calls, [`start ${BOARD}`, 'send run-ana-1 12', 'read']); assert.equal(store.size, 0);
});

test('without a start on the server the score stays this device’s best, with no error', async () => {
    for (const [starts, asked] of [[[400], 1], [[0, 0, 0], 3], [[500, 503, 408], 3]]) {
        const api = server({ starts }), one = round(api); await one.start(); assert.equal(await one.save(evidence(3)), null);
        assert.equal(api.calls.length, asked, String(starts)); assert.equal(store.size, 0);
    }
    const twice = server({ starts: [0] }), late = round(twice); await late.start(); assert.ok(await late.save(evidence(3)));
    // Nobody signed in: nothing is asked.
    const nobody = server({ user: '' }), alone = round(nobody); await alone.start(); assert.equal(await alone.save(evidence(3)), null); assert.deepEqual(nobody.calls, []);
});

test('a start that answers after the round is over is no start, and a round given up isn’t used by the next', async () => {
    let answer; const api = server(), slow = { ...api, startWeeklyGameRun: () => new Promise(done => { answer = done; }) }, one = round(slow);
    const asked = one.start(); await new Promise(setImmediate); assert.equal(await one.save(evidence(3)), null); answer({ run_id: 'late' }); await asked; assert.equal(await one.save(evidence(3)), null);
    const next = server(), again = round(next); await again.start(); await again.start(); await again.save(evidence(5)); assert.ok(next.calls.includes('send run-ana-2 5'));
});

test('a score the server no longer takes is dropped quietly', async () => {
    for (const status of [400, 404]) { const api = server({ results: [status] }), one = round(api); await one.start(); assert.equal(await one.save(evidence(999)), null); assert.equal(store.size, 0); assert.equal(await one.save(evidence(999)), null); assert.equal(api.calls.length, 2); }
});

test('no connection: the score waits on the device, Retry sends it, and so does the next round or opening the leaderboard', async () => {
    const api = server({ results: [0, 503] }), one = round(api); await one.start();
    await assert.rejects(one.save(evidence(7)), error => PENDING.test(error.message) && error.kind === 'pending'); assert.equal(store.size, 1);
    await assert.rejects(one.save(evidence(7)), PENDING); assert.deepEqual(await one.save(evidence(7)), { board: BOARD }); assert.equal(store.size, 0);
    for (const later of [one => one.start(), one => one.read()]) {
        const down = server({ results: [0] }), first = round(down); await first.start(); await assert.rejects(first.save(evidence(8))); down.calls.length = 0;
        await later(round(down)); assert.equal(down.calls[0], 'send run-ana-1 8'); assert.equal(store.size, 0);
    }
});

test('while an earlier score of this game can’t be sent, a new one isn’t kept in its place', async () => {
    const api = server({ results: [0, 0, 0] }), one = round(api); await one.start(); await assert.rejects(one.save(evidence(8)));
    await one.start(); await assert.rejects(one.save(evidence(9)), PENDING); assert.equal(JSON.parse([...store.values()][0]).length, 1);
    api.calls.length = 0; assert.ok(await one.save(evidence(9))); assert.deepEqual(api.calls, ['send run-ana-1 8', 'send run-ana-2 9', 'read']); assert.equal(store.size, 0);
});

test('a score waits an hour, only for the account and the game it was played on', async () => {
    const api = server({ results: [0] }), one = round(api); await one.start(); await assert.rejects(one.save(evidence(8)));
    const ben = server({ user: 'ben' }); await round(ben).read(); assert.deepEqual(ben.calls, ['read']);
    const other = server(); await createBoardRound({ api: other, board: 'challenge-loud-duck-v1' }).read(); assert.deepEqual(other.calls, ['read']);
    const [key, value] = [...store][0]; assert.match(key, /ana$/); store.set(key, JSON.stringify(JSON.parse(value).map(entry => ({ ...entry, at: Date.now() - 3_601_000 }))));
    const later = server(); await round(later).read(); assert.deepEqual(later.calls, ['read']);
    // Signed in as somebody else since the round: it isn't sent under their name.
    const changed = server(), mine = round(changed); await mine.start(); changed.user.id = 'ben'; await assert.rejects(mine.save(evidence(4)), /Sign back into the account/); assert.ok(!changed.calls.some(call => call.startsWith('send')));
});

test('a browser that keeps nothing still sends, and Retry still has the score', async () => {
    globalThis.full = true; const api = server({ results: [0] }), one = round(api); await one.start(); await assert.rejects(one.save(evidence(6)), PENDING); assert.equal(store.size, 0);
    assert.ok(await one.save(evidence(6))); assert.deepEqual(api.calls.filter(call => call.startsWith('send')), ['send run-ana-1 6', 'send run-ana-1 6']);
    for (const junk of ['nonsense', '{"a":1}', '[null,{"run":3}]']) { globalThis.full = false; store.set('valid:challenge-scores.ana', junk); const next = server(); await round(next).read(); assert.deepEqual(next.calls, ['read']); }
});

test('a score asked for twice at once is one send, and the leaderboard failing doesn’t lose it', async () => {
    const api = server(), one = round(api); await one.start(); await Promise.all([one.save(evidence(6)), one.read()]); assert.equal(api.calls.filter(call => call.startsWith('send')).length, 1);
    const down = server(), two = round(down); down.getWeeklyGameLeaderboard = async () => { throw no(503); }; await two.start(); assert.equal(await two.save(evidence(6)), null); assert.equal(store.size, 0);
});

test('the place counts classmates, and shows up to three of them with the player in the middle', () => {
    const near = [3, 4, 5, 6, 7].map(rank => ({ user_id: `u${rank}`, rank })), ranks = (list, user) => neighbors({ near: list }, user).map(entry => entry.rank);
    assert.equal(placeAtSchool({ near, me: { rank: 9 } }, 'u5'), 5); assert.equal(placeAtSchool({ near: [], me: { rank: 9 } }, 'u5'), null); assert.equal(placeAtSchool({ me: { rank: 9 } }, 'u5'), 9); assert.equal(placeAtSchool(null, 'u5'), null);
    assert.deepEqual(ranks(near, 'u5'), [4, 5, 6]); assert.deepEqual(ranks(near, 'u3'), [3, 4, 5]); assert.deepEqual(ranks(near, 'u7'), [5, 6, 7]); assert.deepEqual(ranks(near.slice(0, 1), 'u3'), [3]); assert.deepEqual(ranks(near, 'u9'), []); assert.deepEqual(neighbors({}, 'u3'), []);
});
