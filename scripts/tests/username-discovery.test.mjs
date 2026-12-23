import assert from "node:assert/strict";
import test from "node:test";
import { usernameDiscovery } from "../../app/safety/username-discovery.js";

const known = { available: true, setting: "known", default: "known", locked_by_age: false, locked_by_parent: false };
function fixture(request) {
    let current = true;
    const api = { request };
    const model = usernameDiscovery({ api, userId: "viewer", current: () => current, draw() {} });
    return { model, expire() { current = false; } };
}

test("no editable row on older, disabled, inconsistent or incomplete responses", async () => {
    for (const data of [null, {}, { ...known, available: false }, { ...known, setting: "wider" },
        { ...known, locked_by_parent: undefined }, { ...known, default: null }, { ...known, setting: "anyone", locked_by_age: true }]) {
        const { model } = fixture(async () => data);
        await model.load();
        assert.equal(model.row(), null);
    }
});

test("expired session and delayed refresh cannot submit a setting", async () => {
    const events = [];
    let finish, pick;
    const { model, expire } = fixture(async (path, options) => {
        assert.equal(path, "/users/viewer/username-discovery");
        events.push(options?.method || "GET");
        if (events.length === 2) return new Promise(resolve => { finish = resolve; });
        return known;
    });
    await model.load();
    const opening = model.open((_, render, choose) => {
        pick = choose;
        assert.equal(render().saving, true);
        return { redraw() { assert.fail(); } };
    });
    await pick("anyone");
    expire();
    finish(known);
    await opening;
    await pick("anyone");
    assert.deepEqual(events, ["GET", "GET"]);
});

test("a lock refusal followed by stale unlocked data closes the sheet", async () => {
    let pick, closed = false;
    const { model } = fixture(async (_, options) => {
        if (options) throw { status: 403, detail: { code: "username_discovery_locked" } };
        return known;
    });
    await model.load();
    await model.open((_, render, choose) => {
        pick = choose;
        return { redraw() {}, close() { closed = true; } };
    });
    globalThis.window = {};
    try { await pick("anyone"); } finally { delete globalThis.window; }
    assert.equal(closed, true);
    assert.equal(model.row(), null);
    assert.ok(model.error);
});
