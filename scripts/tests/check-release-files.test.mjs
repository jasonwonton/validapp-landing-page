import assert from "node:assert/strict";
import test from "node:test";
import { lostFiles, versions } from "../check-release-files.mjs";

const page = (version) => `<meta name="valid-app-version" content="web-v${version}">`;
const worker = (version) => "const CACHE_NAME = `${CACHE_PREFIX}v" + version + "`;";
const blob = (hash, file) => `100644 blob ${hash}\tdist/app/_static/${file}`;

test("reads the version from the page and the worker, and says when one is missing", () => {
    assert.deepEqual(versions(page(131), worker(130)), { page: "131", worker: "130" });
    assert.deepEqual(versions("<title>Valid</title>", ""), { page: null, worker: null });
});

test("a removed or changed release file is lost; a new release is not", () => {
    const before = [blob("a1", "one/app.js"), blob("b1", "one/app.css"), blob("c1", "two/app.js")].join("\n");
    assert.deepEqual(lostFiles(before, `${before}\n${blob("d1", "three/app.js")}\n`), []);
    assert.deepEqual(lostFiles(before, [blob("a1", "one/app.js"), blob("b2", "one/app.css")].join("\n")),
        ["dist/app/_static/one/app.css", "dist/app/_static/two/app.js"]);
});
