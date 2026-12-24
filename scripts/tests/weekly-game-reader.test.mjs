import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const kept = new Map(); globalThis.localStorage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
const { apart, chipFor, chooseChip, keepChip, lastTry, reviewRound } = await import('../../app/weekly-game/reader-chip.js');
const { FULL, LIGHT, LIGHTEST, effortFor } = await import('../../app/weekly-game/effort.js');
const { readerFiles, slowLine } = await import('../../app/weekly-game/ahead.js');
const { READER, unpacked } = await import('../../app/weekly-game/reader-files.js');

const looks = (cpu, gpu, far) => [{ cpu: 900, gpu: 3000, apart: 1 }, ...Array.from({ length: 4 }, () => ({ cpu, gpu, apart: far }))];

test('the graphics chip takes over only when it is clearly quicker and sees the same points', () => {
    assert.equal(chooseChip(looks(150, 110, .003).slice(0, 4)), null); assert.equal(chooseChip(looks(150, 110, .003)).chip, 'GPU');
    // An obvious winner is picked sooner.
    assert.equal(chooseChip(looks(150, 30, .003).slice(0, 2)), null); assert.equal(chooseChip(looks(150, 30, .003).slice(0, 3)).chip, 'GPU');
    assert.equal(chooseChip(looks(30, 28, .003)).chip, 'CPU');
    assert.equal(chooseChip(looks(150, 30, .3)).chip, 'CPU');
    // A fast hand blurs a few looks; a chip that never lands in the same place is wrong.
    const blurred = looks(150, 30, .05); assert.equal(chooseChip(blurred).chip, 'CPU');
    blurred[2].apart = blurred[4].apart = .01; assert.equal(chooseChip(blurred).chip, 'GPU');
    // Losing the hand now and then doesn't count; losing it nearly always does.
    const losing = looks(150, 110, .01); losing[3].apart = 1; assert.equal(chooseChip(losing), null); assert.equal(chooseChip([...losing, losing[2]]).chip, 'GPU');
    assert.equal(chooseChip([...losing.slice(0, 4), ...Array(18).fill({ cpu: 150, gpu: 30, apart: 1 })]).chip, 'CPU');
});
test('looks are compared point by point, and an empty picture says nothing', () => {
    assert.equal(apart({ hands: [] }, { hands: [.5, .5] }), null);
    assert.equal(apart({ hands: [.5, .5] }, { hands: [] }), 1);
    assert.ok(Math.abs(apart({ hands: [.5, .5, .7, .7] }, { hands: [.5, .5, .73, .74] }) - .05) < 1e-9);
    assert.ok(apart({ hands: [], face: { points: [.1, .1] } }, { hands: [], face: { points: [.1, .2] } }) > .09);
});
test('the answer is kept per kind of game, and a slower round takes it back', () => {
    keepChip('centers', 'GPU'); keepChip('centers, tried', { cpu: 150, gpu: 30, apart: 0 });
    assert.equal(chipFor('centers'), 'GPU'); assert.equal(chipFor('wrists'), 0); assert.equal(lastTry('centers').cpu, 150);
    reviewRound('centers', Array(30).fill(40)); assert.equal(chipFor('centers'), 'GPU');
    reviewRound('centers', Array(30).fill(200)); assert.equal(chipFor('centers'), 'CPU');
    kept.set('valid.camera-reader', JSON.stringify({ reader: 'an older one', centers: 'GPU' })); assert.equal(chipFor('centers'), 0);
});
test('a slow phone draws and records less', () => {
    assert.equal(effortFor({ lookMs: 28, screenMs: 17 }), FULL); assert.equal(effortFor({}), FULL);
    assert.equal(effortFor({ lookMs: 76, screenMs: 17 }), LIGHT); assert.equal(effortFor({ lookMs: 20, screenMs: 30 }), LIGHT); assert.equal(effortFor({ lookMs: 370, screenMs: 40 }), LIGHTEST);
});
test('nothing is fetched ahead with data saver on or on a slow line', () => {
    for (const line of [{ saveData: true }, { type: 'cellular' }, { effectiveType: '3g' }, { effectiveType: '4g', downlink: 2 }]) assert.equal(slowLine(line), true);
    assert.equal(slowLine({ effectiveType: '4g', downlink: 10 }), false); assert.equal(slowLine(undefined), false);
});
test('every file fetched ahead is there, and the smaller hand model is the same model', async () => {
    const all = new Set([{ hands: 'centers', face: true }, { hands: 'wrists' }].flatMap(readerFiles)); assert.equal(all.size, 6);
    for (const file of all) assert.ok((await readFile(`.${file}`)).length > 1000, file);
    assert.deepEqual(readerFiles({ hands: '', face: false }), []);
    const [small, whole] = await Promise.all(['hand_landmarker.task.gz', 'hand_landmarker.task'].map(file => readFile(`.${READER}${file}`)));
    assert.ok(small.length < whole.length * .76); assert.ok(whole.equals(await unpacked(small))); assert.equal(await unpacked(whole), whole);
});
