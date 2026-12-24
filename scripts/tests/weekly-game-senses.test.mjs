import test from 'node:test';
import assert from 'node:assert/strict';
import { FaceSignal, RoundSenses, SoundSignal, decibels, faceShape, pitch } from '../../app/weekly-game/senses.js';
import { cameraPart, watching } from '../../app/weekly-game/tracker.js';
import { LOOKS_TO_JUDGE, slowPhone } from '../weekly-game/slow-phone.js';

// The expected numbers are in the iPhone's units.
const REST = { x: 0.5, y: 0.55, width: 0.4, tilt: 0, turn: 0, jaw: 0, lipGap: 0.05, mouthWidth: 0.82, cornerLift: -0.13, brow: 0.34, eyeLeft: 0.28, eyeRight: 0.28 };
/** At rest through the countdown, then doing this for a third of a second. */
function after(doing, rest = {}) {
    const face = new FaceSignal(); let row = null;
    for (let t = 0; t < 1500; t += 33) face.learn(t, { ...REST, ...rest });
    for (let t = 1500; t < 1850; t += 33) row = face.row(t, { ...REST, ...rest, ...doing });
    return row;
}
const [MOUTH, SMILE, BROW, EYES] = [5, 6, 7, 8];

test('a resting face reads as nothing doing', () => assert.deepEqual(after({}), [5000, 5500, 4000, 0, 0, 0, 0, 0, 1000]));

test('each move changes its own number', () => {
    assert.ok(after({ lipGap: 0.8 })[MOUTH] > 900 && after({ jaw: 0.6 })[MOUTH] > 900);
    assert.ok(after({ mouthWidth: 1, cornerLift: -0.05 })[SMILE] > 700);
    assert.ok(after({ mouthWidth: 1, cornerLift: -0.05, lipGap: 0.35 })[MOUTH] < 100, 'a toothy grin is not an open mouth');
    assert.ok(after({ brow: 0.44 })[BROW] > 700);
    assert.ok(after({ eyeLeft: 0.08, eyeRight: 0.08 })[EYES] < 50);
});

test('it learns this person: small eyes and high brows are theirs, not a move', () => {
    const row = after({}, { eyeLeft: 0.17, eyeRight: 0.17, brow: 0.43 });
    assert.equal(row[EYES], 1000); assert.equal(row[BROW], 0);
});

test('one missed picture is not a lost face, and a lost one says so', () => {
    const face = new FaceSignal(); for (let t = 0; t < 400; t += 33) face.row(t, REST);
    assert.equal(face.row(500, null), null); assert.deepEqual(face.row(700, null), []); assert.equal(face.row(733, REST).length, 9);
});

test('the picture is mirrored, and points that cannot be a face are refused', () => {
    const points = new Float32Array(956).fill(0.5), put = (i, x, y) => { points[i * 2] = x; points[i * 2 + 1] = y; }, tall = 9 / 16;
    const eye = (ids, at, open) => ids.forEach((id, k) => { const a = k / ids.length * Math.PI * 2; put(id, at - Math.cos(a) * 0.04, 0.4 + Math.sin(a) * open * tall); });
    eye([33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246], 0.42, 0.012);
    eye([362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398], 0.58, 0.002);
    put(10, 0.5, 0.4 - 0.12 * tall); put(2, 0.5, 0.4 + 0.12 * tall); put(1, 0.45, 0.4 + 0.09 * tall);
    const shape = faceShape({ points, jaw: 0 });
    assert.ok(shape.turn > 20, 'a nose towards the photo’s left is a look to screen right');
    assert.ok(shape.eyeLeft < shape.eyeRight * 0.4, 'the eye on the photo’s right is on screen left');
    assert.equal(faceShape({ points: new Float32Array(956), jaw: 0 }), null);
});

const tone = (hz, size, rate = 48000) => Float32Array.from({ length: rate * 0.05 }, (_, i) => Math.sin(i * 2 * Math.PI * hz / rate) * size);
test('notes and loudness are the app’s', () => {
    for (const rate of [44100, 48000]) for (const hz of [90, 220, 440, 900]) assert.ok(Math.abs(pitch(tone(hz, 0.3, rate), rate) - hz) < hz * 0.01, `${hz} at ${rate}`);
    assert.equal(pitch(new Float32Array(2400), 48000), 0); assert.ok(Math.abs(decibels(tone(300, 0.5)) + 9) < 0.1);
    const room = new SoundSignal(); for (let t = 0; t < 3000; t += 33) room.learn(t, t % 990 < 200 ? -20 : -52);
    assert.deepEqual(room.row(-50, 200), [0, 0], 'this room’s own noise is silence'); room.row(-12, 200); room.row(-12, 200);
    const [level, hz] = room.row(-12, 210); assert.ok(level > 900 && hz === 200, 'one odd note is ignored');
});

test('nothing before the round or after its end reaches the game', () => {
    const senses = new RoundSenses({ face: true, sound: true }, 10);
    assert.equal(senses.hear(500, -20, 0), null); senses.begin(1000);
    assert.equal(senses.hear(900, -20, 0), null); assert.equal(senses.hear(1200, -20, 0)[0], 200); assert.equal(senses.hear(11_000, -20, 0), null);
    assert.equal(senses.inView(1000), false); senses.face.seenAt = 1000;
    assert.equal(senses.inView(1700), false); assert.equal(senses.inView(1700, 900), true, 'a slow phone gets longer');
});

test('each game asks only for what it uses', () => {
    const of = (camera_mode, game, profile) => watching({ camera_mode, rules: { game, camera_tracking: profile && { version: 1, sample_rate_hz: 30, profile } } });
    assert.deepEqual(of('hand-package-v1'), { hands: 'wrists', oneHand: false, face: false, sound: false, senses: false, fill: false, longSide: 960 });
    assert.equal(of('hand-package-v2', { hands: 1 }, 'hands').hands, 'centers'); assert.equal(of('hand-package-v2', { hands: 1 }, 'hands').oneHand, true);
    const loud = of('hand-package-v4', { hands: 0, sound: true }, 'balanced'); assert.equal(loud.hands, ''); assert.equal(loud.face, false); assert.equal(loud.sound, true);
    assert.deepEqual(cameraPart(1280, 720, true), { x: 437.5, y: 0, width: 405, height: 720 }); assert.deepEqual(cameraPart(1280, 720, false), { x: 0, y: 0, width: 1280, height: 720 });
});

test('a slow phone is known by its middle look, once, and a single hitch is not one', () => {
    const judge = looks => { const isSlow = slowPhone(); return looks.map(isSlow); };
    assert.equal(LOOKS_TO_JUDGE, 5);
    assert.deepEqual(judge([210, 180, 240, 190, 200, 300, 300]), [false, false, false, false, true, false, false]);
    assert.ok(!judge([900, 40, 45, 300, 50, 400, 400]).includes(true));
});
