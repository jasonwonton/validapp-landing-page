import test from 'node:test';
import assert from 'node:assert/strict';

const lines = [];
globalThis.WebSocket = class {
    static OPEN = 1;
    constructor(url, protocols) { Object.assign(this,{url,protocols,readyState:0,sent:[]}); lines.push(this); }
    send(text) { this.sent.push(JSON.parse(text)); }
    close() { this.readyState = 3; }
    open() { this.readyState = 1; this.onopen(); }
    hear(view) { this.onmessage({data:JSON.stringify(view)}); }
    end(code) { this.readyState = 3; this.onclose({code}); }
};
const {connect} = await import('../../quiz/live.js');
const settle = () => new Promise(setImmediate);

function start(t, again = async () => ({live:{url:'wss://b',pass:'2'}})) {
    t.mock.timers.enable({apis:['setTimeout']});
    lines.length = 0;
    const seen = [], failed = [], asked = [];
    const line = connect({url:'wss://a',pass:'1'},{
        again: match => { asked.push(match); return again(match); },
        show: (view, live) => seen.push([view.phase,live]), fail: (...why) => failed.push(why)
    });
    return {line, seen, failed, asked, async pass(ms) { t.mock.timers.tick(ms); await settle(); await settle(); }};
}

test('shows what the room says and stops when it is over',t => {
    const {seen,failed} = start(t);
    assert.deepEqual(lines[0].protocols,['valid-live','1']);
    lines[0].open();
    lines[0].hear({phase:'question',match:'m',remaining:9000});
    lines[0].hear({phase:'result',match:'m'});
    lines[0].end(1000);
    assert.deepEqual([seen,failed,lines.length],[[['question',true],['result',true]],[],1]);
});

test('a line that never opens gives up at once, so the game can start without it',async t => {
    for (const how of [line => line.end(1006),line => line.onerror(),null]) {
        const game = start(t);
        if (how) how(lines[0]);
        else await game.pass(2500);
        assert.deepEqual([game.failed.length,game.failed[0][1],game.asked],[1,undefined,[]]);
        t.mock.timers.reset();
    }
});

test('a dropped line comes back to its match and says the last answer again',async t => {
    const game = start(t);
    lines[0].open();
    lines[0].hear({phase:'question',match:'m',remaining:9000});
    lines[0].end(1006);
    game.line.say({index:0,choice:2});
    await game.pass(250);
    assert.deepEqual([game.asked,lines[1].url],[['m'],'wss://b']);
    lines[1].open();
    assert.deepEqual(lines[1].sent,[{index:0,choice:2}]);
    lines[0].onmessage({data:'{"phase":"late"}'});
    assert.equal(game.seen.length,1,'the old line has nothing more to say');
});

test('a dead line that looks open is noticed: soon after an answer, or once the room is overdue',async t => {
    const game = start(t);
    lines[0].open();
    lines[0].hear({phase:'question',match:'m',remaining:9000});
    game.line.say({index:0,choice:1});
    await game.pass(2500);
    await game.pass(250);
    assert.equal(lines.length,2);
    lines[1].open();
    lines[1].hear({phase:'question',match:'m',remaining:5000});
    await game.pass(8999);
    assert.equal(game.asked.length,1);
    await game.pass(1);
    await game.pass(500);
    assert.equal(game.asked.length,2);
});

test('a match that ended meanwhile shows its result; six drops are enough',async t => {
    const over = start(t,async () => ({phase:'result'}));
    lines[0].open();
    lines[0].hear({phase:'reveal',match:'m',remaining:0});
    lines[0].end(1011);
    await over.pass(250);
    assert.deepEqual(over.seen.at(-1),['result',false]);
    t.mock.timers.reset();

    const lost = start(t,async () => { throw new Error('offline'); });
    lines[0].open();
    lines[0].hear({phase:'question',match:'m',remaining:9000});
    lines[0].end(1006);
    for (let i = 1; i <= 7; i++) await lost.pass(250*i);
    assert.deepEqual([lost.asked.length,lost.failed],[6,[[0,'m']]]);
});

test('look again asks for someone else; another screen, a match that is gone and a closed game do not come back',async t => {
    const apart = start(t);
    lines[0].open();
    lines[0].hear({phase:'waiting',remaining:2000});
    lines[0].end(4001);
    await apart.pass(0);
    assert.deepEqual([apart.asked,lines.length],[[undefined],2]);
    t.mock.timers.reset();
    for (const code of [4000,4004,4009]) {
        const game = start(t);
        lines[0].open();
        lines[0].hear({phase:'question',match:'m',remaining:9000});
        lines[0].end(code);
        assert.deepEqual([game.failed,game.asked],[[[code,'m']],[]]);
        t.mock.timers.reset();
    }
    const closed = start(t);
    lines[0].open();
    closed.line.close();
    assert.equal(lines[0].readyState,3);
    await closed.pass(60000);
    assert.deepEqual([closed.failed,closed.asked],[[],[]]);
});
