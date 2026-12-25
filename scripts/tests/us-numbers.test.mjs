import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { globSync } from "node:fs";
import test from "node:test";

// The app is in English for people in the US: 1,204, whatever language the
// browser is set to ("1.204" in some). Dates give their own options.
test("big numbers are written the US way in any browser language", async () => {
    const files = globSync("app/**/*.js", { cwd: new URL("../../", import.meta.url).pathname }).filter((file) => !/^app\/(weekly-game|_static)\//.test(file));
    assert.ok(files.length > 100);
    const wrong = [];
    for (const file of files) if ((await readFile(new URL(`../../${file}`, import.meta.url), "utf8")).includes(".toLocaleString()")) wrong.push(file);
    assert.deepEqual(wrong, []);
});
