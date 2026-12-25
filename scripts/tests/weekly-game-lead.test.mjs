import test from 'node:test';
import assert from 'node:assert/strict';
import { HandLead } from '../../app/weekly-game/hand-lead.js';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const at = (key, x, y, more = {}) => ({ key, x, y, vx: 0, vy: 0, ...more });
/** Two looks, and what the game drew after each. */
function lead(looks, frames) { const l = new HandLead(); looks.forEach(([t, ...hands], i) => { l.look(hands, t); l.answered(frames[i], t); }); return l; }

test('a blade on the hand is drawn ahead by 0.7 of its speed, for at most 100 ms', () => {
    const tip = at('trail', .5, .6), l = lead([[1, .4, .6], [1.05, .5, .6]], [[at('trail', .4, .6)], [at('trail', .4, .6), tip]]);
    near(l.ahead(tip, 1.05).x, .5); near(l.ahead(tip, 1.1).x, .5 + 2 * .7 * .05); near(l.ahead(tip, 3).x, .5 + 2 * .7 * .1); near(l.ahead(tip, 1.1).y, .6);
    assert.equal(tip.x, .5); // The game's own answer is never changed.
});
test('a basket between two hands moves with them, and an earlier dab, a falling berry and a heart do not', () => {
    const basket = at('basket', .5, .55), berry = at('berry', .5, .56, { vy: -.4 }), heart = at('heart', .5, .55), dab = at('trail', .1, .5);
    const l = lead([[2, .2, .5, .6, .5], [2.06, .3, .5, .7, .5]], [[at('basket', .4, .55), at('berry', .5, .58, { vy: -.4 }), at('heart', .5, .55)], [basket, berry, heart, dab]]);
    assert.ok(l.ahead(basket, 2.1).x > .53); for (const s of [berry, heart, dab]) assert.equal(l.ahead(s, 2.1), s);
});
test('nothing is guessed when looks are far apart, a hand came or went, or the hand is still', () => {
    for (const looks of [[[1, .4, .6], [1.2, .5, .6]], [[1, .4, .6, .8, .6], [1.05, .5, .6]], [[1, .5, .6], [1.05, .5, .601]]]) {
        const tip = at('trail', looks[1][1], looks[1][2]); assert.equal(lead(looks, [[], [tip]]).ahead(tip, 1.3), tip);
    }
});
