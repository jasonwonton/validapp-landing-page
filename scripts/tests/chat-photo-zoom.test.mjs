import assert from "node:assert/strict";
import test from "node:test";
import { drift, panRange, pinchZoom, stretched } from "../../app/chat/viewer-gestures.js";

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.001, `${actual} is not ${expected}`);

test("a photo longer than the screen stops with its edges at the screen's", () => {
    // 520 px of photo from 150, in a stage centred at 402, on an 844 px screen.
    const [least, most] = panRange(150, 520, 844, 402, 3);
    const top = pan => 402 + (150 - 402) * 3 + pan;
    close(top(most), 0);
    close(top(least) + 520 * 3, 844);
});

test("a shorter photo has one place: where it was, then the middle as it fills the screen", () => {
    const place = zoom => panRange(150, 520, 844, 402, zoom);
    assert.deepEqual(place(1), [0, 0]);
    const [least, most] = place(844 / 520 - 0.0001);
    assert.equal(least, most);
    const middle = 402 + (410 - 402) * (844 / 520) + most;
    assert.ok(Math.abs(middle - 422) < 0.1, `centred, not at ${middle}`);
});

test("zoom and pan give past an end, less and less", () => {
    assert.equal(pinchZoom(2), 2);
    assert.ok(pinchZoom(0.5) > 0.5 && pinchZoom(0.5) < 1);
    assert.ok(pinchZoom(8) > 5 && pinchZoom(8) < 8);
    assert.equal(stretched(40, [-100, 100], 390), 40);
    const near = stretched(150, [-100, 100], 390), far = stretched(400, [-100, 100], 390);
    assert.ok(near > 100 && near < 150 && far > near && far < 400);
    close(stretched(-150, [-100, 100], 390), -near);
});

test("a flick glides on, slows, and past the edge comes back to rest on it", () => {
    let at = 0, speed = 1.5, furthest = 0;
    for (let frame = 0; frame < 400 && (speed || at !== 200); frame++) {
        [at, speed] = drift(at, speed, 16, [-200, 200]);
        furthest = Math.max(furthest, at);
    }
    assert.ok(furthest > 200 && furthest < 260, `overshoots a little: ${furthest}`);
    assert.deepEqual([at, speed], [200, 0]);
});
