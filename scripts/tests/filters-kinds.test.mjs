import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DRAWS, kindsIn } from "../../app/filters/model.js";

// The same made-up recipes and answers as the server's (six7
// app/tests/fixtures/camera_filter_kinds.json): copy that file here when it
// changes. A kind the two read differently would reach a browser half drawn.
const { cases } = JSON.parse(readFileSync(new URL("./fixtures/filter-kinds.json", import.meta.url), "utf8"));

test("the kinds in a recipe are the server's", () => {
    assert.ok(cases.length >= 50);
    for (const { name, recipe, kinds } of cases) assert.deepEqual([...kindsIn(recipe)].sort(), [...kinds].sort(), name);
});

test("every kind this browser says it draws is one the server knows", () => {
    const known = new Set(cases.flatMap(({ kinds }) => kinds));
    assert.deepEqual(DRAWS.filter((kind) => !known.has(kind)), []);
});
