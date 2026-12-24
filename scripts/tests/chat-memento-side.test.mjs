import assert from "node:assert/strict";
import test from "node:test";

import { insetCut, isOfflineFailure, sideNotice } from "../../app/chat/memento-side.js";

test("a side says what the iPhone's says", () => {
    const text = (load, preview, waited = false) => sideNotice({ load, preview, waited })?.text;
    assert.equal(text("loaded", true, true), undefined);
    assert.equal(text("loading", true), undefined);
    assert.equal(text("loading", true, true), "Loading full photo…");
    assert.equal(text("offline", true), "Offline — showing preview");
    assert.equal(text("offline", false), "Offline — this photo loads when you're back online");
    assert.equal(text("failed", true), "Couldn't load the full photo — showing preview");
    assert.equal(text("failed", false), "Couldn't load this photo");
    assert.deepEqual(["loading", "offline", "failed"].map((load) => sideNotice({ load, preview: true, waited: true }).retry), [false, true, true]);
});

test("only a Memento's composite has the other camera inside it, cut inside its border", () => {
    assert.deepEqual(insetCut(1080, 1440), { x: 700, y: 56, width: 324, height: 443 });
    assert.deepEqual(insetCut(540, 720), { x: 350, y: 28, width: 162, height: 221.5 });
    assert.equal(insetCut(1080, 1080), null);
    assert.equal(insetCut(0, 0), null);
});

test("a timeout or an unreached server is the connection; a refused photo isn't", () => {
    assert.equal(isOfflineFailure({ timedOut: true }), true);
    assert.equal(isOfflineFailure({ status: 0 }), true);
    assert.equal(isOfflineFailure({ mediaFailed: true }), false);
    assert.equal(isOfflineFailure({ status: 503 }), false);
});
