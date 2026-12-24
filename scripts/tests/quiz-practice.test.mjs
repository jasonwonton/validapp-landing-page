import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// The practice round answers with the server's snapshots, on the server's clock and points.
const deck = (name, rival) => ({ questions: Array.from({ length: 5 }, (_, i) => ({
    category: "Math", prompt: `${name} ${i}`, options: ["A", "B", "C", "D"], correct: 1 })), rival });
const even = Array(5).fill([1, 4000]);
let now = 0, stored = {}, decks = [];
performance.now = () => now;
globalThis.localStorage = { getItem: key => stored[key] ?? null, setItem: (key, value) => { stored[key] = value; } };
globalThis.fetch = async path => {
    assert.equal(path, "/quiz/instant.json");
    return { ok: decks.length > 0, json: async () => ({ v: 1, decks }) };
};
let copy = 0;
async function start(...list) {
    decks = list;
    const { load } = await import(`../../quiz/practice.js?${++copy}`);
    return load();
}
// Answer every question the same number of milliseconds in, then sleep through the rest.
function finish(play, choice, ms) {
    for (let index = 0; index < 5; index++) {
        now += play({ op: "sync" }).phase === "matched" ? 1000 : 0;
        const asked = now;
        now = asked + ms;
        play({ op: "answer", index, choice });
        now = asked + Math.max(ms, 4000) + 1800;
        play({ op: "sync" });
    }
    return play({ op: "sync" });
}

test("a round shows an intro, a private lock, both picks and the server's points", async () => {
    const play = (await start(deck("One", even)))();
    assert.deepEqual(play({ op: "sync" }), { match: "practice", mode: "practice", score: 0, rival_score: 0,
        phase: "matched", matchup: true, remaining: 1000 });
    now += 1000;
    const question = play({ op: "sync" });
    assert.equal(question.remaining, 10000);
    assert.equal(question.rival_in, 4000);
    assert.equal(question.rival_locked, false);
    assert.deepEqual(question.question, { category: "Math", prompt: "One 0", options: ["A", "B", "C", "D"], flags: [] });
    assert.ok(!("key" in question) && !("rival_selected" in question));
    now += 1500;
    const locked = play({ op: "answer", index: 0, choice: 1 });
    assert.deepEqual([locked.phase, locked.selected, locked.sync_in], ["question", 1, 2500]);
    // A second answer or one for another question changes nothing.
    play({ op: "answer", index: 0, choice: 2 });
    play({ op: "answer", index: 1, choice: 2 });
    now += 2500;
    const reveal = play({ op: "sync" });
    assert.deepEqual([reveal.phase, reveal.key, reveal.answer, reveal.selected, reveal.rival_selected], ["reveal", 1, "B", 1, 1]);
    assert.deepEqual([reveal.points, reveal.rival_points, reveal.score, reveal.rival_score], [117, 112, 117, 112]);
    assert.equal(reveal.remaining, 1800);
    now += 1800;
    assert.equal(play({ op: "sync" }).index, 1);
});

test("a wrong pick or no pick scores zero, and a sleeping tab catches up", async () => {
    const play = (await start(deck("One", even)))();
    now += 1000;
    play({ op: "answer", index: 0, choice: 3 });
    now += 10 * 60_000;
    const result = play({ op: "sync" });
    assert.deepEqual([result.phase, result.score, result.rival_score, result.correct, result.result], ["result", 0, 560, 0, "loss"]);
    assert.ok(!("rating" in result) && !("weekly" in result));
});

test("equal points go to the faster right answers, like the server", async () => {
    // 4000 ms and 3800 ms both earn 112 points.
    const win = finish((await start(deck("One", even)))(), 1, 3800);
    assert.deepEqual([win.score, win.rival_score, win.result, win.tiebreak_ms, win.correct], [560, 560, "win", 1000, 5]);
    const loss = finish((await start(deck("One", even)))(), 1, 4200);
    assert.deepEqual([loss.score, loss.rival_score, loss.result, loss.tiebreak_ms], [560, 560, "loss", 1000]);
    const draw = finish((await start(deck("One", even)))(), 1, 4000);
    assert.deepEqual([draw.result, draw.tiebreak_ms], ["draw", 0]);
});

test("every deck is played before one repeats, with or without storage", async () => {
    const list = ["a", "b", "c", "d"].map(name => deck(name, even));
    const name = play => { now += 1000; return play({ op: "sync" }).question.prompt[0]; };
    stored = {};
    const deal = await start(...list);
    assert.equal(new Set([1, 2, 3, 4].map(() => name(deal()))).size, 4);
    const next = await start(...list);
    const after = JSON.parse(stored["valid:quiz-decks"]);
    assert.ok(!after.slice(-3).map(i => "abcd"[i]).includes(name(next())));
    stored = { "valid:quiz-decks": "not json" };
    assert.ok(name((await start(...list))()));
    globalThis.localStorage = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
    const blocked = await start(...list);
    assert.equal(new Set([1, 2, 3, 4].map(() => name(blocked()))).size, 4);
});

test("a missing or broken file is refused", async () => {
    await assert.rejects(start());
    await assert.rejects(start({ questions: [], rival: [] }));
});

test("both game pages carry the picture and the words for a shared plain link", () => {
    for (const page of ["quiz/index.html", "app/quiz/index.html"]) {
        const html = readFileSync(new URL(`../../${page}`, import.meta.url), "utf8");
        for (const tag of ['property="og:image" content="https://validapp.lol/og/quiz.jpg"', 'property="og:image:width" content="1200"',
            'property="og:image:height" content="630"', 'property="og:title" content="Which school is the smartest?"',
            'property="og:description" content="Represent your school in Trivia!"', 'name="twitter:card" content="summary_large_image"'])
            assert.ok(html.includes(`<meta ${tag}>`), `${page}: ${tag}`);
        assert.doesNotMatch(html, /<script(?![^>]*src=)|style=/);
    }
});
