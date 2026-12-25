import test from "node:test";
import assert from "node:assert/strict";
import { adjusted, cropRect, fitted, shownSize, WHOLE } from "../../app/filters/picture.js";
import { createIdeaMatches, matchesSubtitle, wearsText } from "../../app/filters/create-matches.js";

test("a picture starts as the whole square in its middle", () => {
    assert.deepEqual(cropRect(WHOLE, { width: 1280, height: 960 }), { x: 160, y: 0, side: 960 });
    assert.deepEqual(cropRect(WHOLE, { width: 500, height: 1000 }), { x: 0, y: 250, side: 500 });
    assert.deepEqual(shownSize({ width: 1280, height: 640 }, 2), { width: 4, height: 2 });
    assert.deepEqual(fitted(4032, 3024), { width: 1280, height: 960 });
    assert.deepEqual(fitted(300, 200), { width: 300, height: 200 }, "a small picture is never enlarged");
});

test("a crop never leaves the picture, however far it is moved or zoomed", () => {
    const size = { width: 1280, height: 960 };
    let crop = adjusted(WHOLE, size, { dx: 9, dy: 9 });
    assert.equal(crop.y, 0, "nothing to move where the picture is as tall as the box");
    assert.deepEqual(cropRect(crop, size), { x: 0, y: 0, side: 960 });
    crop = adjusted(WHOLE, size, { zoom: 100 });
    assert.equal(crop.zoom, 4);
    crop = adjusted(crop, size, { dx: -99, dy: -99 });
    assert.deepEqual(cropRect(crop, size), { x: 1040, y: 720, side: 240 });
    assert.deepEqual(adjusted(crop, size, { zoom: 0.01 }), { x: -(1280 / 960 - 1) / 2, y: 0, zoom: 1 });
    for (let i = 0; i < 200; i++) {
        const any = { width: 1 + Math.floor(Math.random() * 1280), height: 1 + Math.floor(Math.random() * 1280) };
        const { x, y, side } = cropRect(adjusted(WHOLE, any, { dx: Math.random() * 4 - 2, dy: Math.random() * 4 - 2, zoom: 1 + Math.random() * 4 }), any);
        assert.ok(side >= 1 && x >= 0 && y >= 0 && x + side <= any.width && y + side <= any.height, JSON.stringify({ any, x, y, side }));
    }
});

test("Ready now: at most three, once for the same words, and never a long wait", async () => {
    const asked = [], rows = [1, 2, 3, 4].map((id) => ({ id, mine: false }));
    const matches = createIdeaMatches({ api: { matches: async (prompt) => { asked.push(prompt); return rows; } }, wait: () => new Promise(() => {}) });
    assert.equal((await matches.find("  tiny stars ")).length, 3);
    assert.deepEqual(asked, ["tiny stars"]);
    assert.deepEqual(await matches.find("tiny stars"), [], "the same words build at once");
    assert.deepEqual(await matches.find("   "), []);
    assert.deepEqual(await matches.find("x".repeat(501)), []);
    const slow = createIdeaMatches({ api: { matches: () => new Promise(() => {}) }, wait: async () => {} });
    assert.deepEqual(await slow.find("tiny stars"), []);
});

test("Ready now switched off isn't asked again for half an hour; another failure is", async () => {
    let now = 5_000_000, asked = 0, status = 500;
    const matches = createIdeaMatches({ api: { matches: async () => { asked++; throw Object.assign(new Error("x"), { status }); } }, now: () => now, wait: () => new Promise(() => {}) });
    await matches.find("a");
    status = 404;
    await matches.find("a");
    await matches.find("a");
    assert.equal(asked, 2);
    now += 30 * 60_000;
    await matches.find("a");
    assert.equal(asked, 3);
});

test("the words of a match", () => {
    assert.equal(matchesSubtitle([{ mine: true }, { mine: true }]), "You made this before");
    assert.equal(matchesSubtitle([{ mine: true }, { mine: false }]), "Someone already made this");
    assert.equal(wearsText(1), "1 wear");
    assert.equal(wearsText(4812), "4,812 wears");
});
