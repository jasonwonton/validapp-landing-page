import test from "node:test";
import assert from "node:assert/strict";
import { allowanceFrom } from "../../app/filters/api.js";
import { countText, createTries, exhaustedText } from "../../app/filters/tries.js";

const row = (values = {}) => ({ requiresTry: true, dailyLimit: 3, remaining: 3, resetAt: 2_000, godMode: false, upgradeAvailable: true, ...values });

test("the count is the server's, one try in its own words", () => {
    assert.equal(countText({ allowance: row() }), "3 tries left today");
    assert.equal(countText({ allowance: row({ remaining: 1 }) }), "1 try left today");
    assert.equal(countText({ allowance: row({ dailyLimit: 25, remaining: 24, godMode: true }) }), "24 tries left today");
    assert.equal(countText({ allowance: row({ remaining: 0 }) }), "You've used today's 3 tries.");
    assert.equal(exhaustedText(row({ dailyLimit: 25, remaining: 0, upgradeAvailable: false })), "You've used today's 25 tries. Come back tomorrow.");
    assert.equal(countText({ allowance: { requiresTry: false } }), "", "tries aren't counted: nothing to say");
    assert.equal(countText({ allowance: null, error: "Offline." }), "Offline.");
    assert.equal(countText({ allowance: null, error: null }), "");
});

test("an older answer never replaces a later one", async () => {
    const answers = [];
    const tries = createTries({ api: { allowance: () => new Promise((resolve) => answers.push(resolve)) }, setTimer: () => 0 });
    const first = tries.refresh(), second = tries.refresh();
    answers[1](row({ remaining: 1 }));
    answers[0](row({ remaining: 3 }));
    assert.deepEqual(await Promise.all([first, second]), [false, true]);
    assert.equal(tries.allowance.remaining, 1);
});

test("a refusal's numbers win over a count still on its way", async () => {
    let answer;
    const tries = createTries({ api: { allowance: () => new Promise((resolve) => { answer = resolve; }) }, setTimer: () => 0 });
    const asked = tries.refresh();
    tries.declined(row({ remaining: 0 }));
    answer(row({ remaining: 3 }));
    await asked;
    assert.equal(tries.allowance.remaining, 0);
    assert.equal(tries.over, "upgrade");
});

test("out of tries: God Mode where it is on offer, else come back tomorrow", async () => {
    for (const [allowance, over] of [[row({ remaining: 0 }), "upgrade"], [row({ remaining: 0, godMode: true, upgradeAvailable: false, dailyLimit: 25 }), "limit"], [row({ remaining: 0, upgradeAvailable: false }), "limit"]]) {
        const tries = createTries({ api: { allowance: async () => allowance }, setTimer: () => 0 });
        assert.equal(await tries.canStart(), false);
        assert.equal(tries.over, over);
        assert.equal(tries.isOut, true);
    }
    const free = createTries({ api: { allowance: async () => ({ requiresTry: false }) }, setTimer: () => 0 });
    assert.equal(await free.canStart(), true);
});

test("an unknown count doesn't start anything, and says why", async () => {
    const tries = createTries({ api: { allowance: async () => { throw Object.assign(new Error("Make a Filter is resting."), { name: "APIError", status: 422 }); } }, setTimer: () => 0 });
    assert.equal(await tries.canStart(), false);
    assert.equal(tries.over, null);
    assert.equal(tries.text, "Make a Filter is resting.");
});

test("the count is asked again at the reset, and closes the limit once tries are back", async () => {
    let remaining = 0, timer;
    const tries = createTries({ api: { allowance: async () => row({ remaining, upgradeAvailable: false }) }, now: () => 1_990_000, setTimer: (action, ms) => { timer = { action, ms }; return 1; }, clearTimer: () => {} });
    await tries.canStart();
    assert.equal(tries.over, "limit");
    assert.equal(timer.ms, 10_000);
    remaining = 3;
    timer.action();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(tries.over, null);
    assert.equal(tries.text, "3 tries left today");
});

test("after sign-out nothing of the count stays or comes back", async () => {
    let answer;
    const tries = createTries({ api: { allowance: () => new Promise((resolve) => { answer = resolve; }) }, setTimer: () => 0 });
    const asked = tries.refresh();
    tries.end();
    answer(row());
    assert.equal(await asked, false);
    assert.equal(tries.allowance, null);
});

test("the server's answer is read whole", () => {
    assert.deepEqual(allowanceFrom({ requires_try: true, daily_limit: 25, remaining: 7, reset_at: 9, god_mode: true, upgrade_available: false }),
        { requiresTry: true, dailyLimit: 25, remaining: 7, resetAt: 9, godMode: true, upgradeAvailable: false });
});
