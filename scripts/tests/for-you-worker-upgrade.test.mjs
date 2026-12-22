import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

// web-v128 was installed before the live worker CSP allowed viewer-bound
// fetches. Changing the response headers alone does not reinstall a worker.
test("upgrades the worker and cached shell installed with the old media policy", async () => {
    for (const root of ["", "dist/"]) {
        const read = (file) => readFile(new URL("../../" + root + file, import.meta.url), "utf8");
        const html = await read("app/index.html");
        const version = html.match(/name="valid-app-version" content="web-v(\d+)"/)?.[1];
        assert.ok(Number(version) > 128, root + "must replace the pre-policy shell");
        const worker = await read("app/service-worker.js");
        assert.ok(worker.includes("${CACHE_PREFIX}v" + version + (root ? "-" : "`")));
        for (const content of [html, await read("_headers")]) {
            const hosts = content.match(/connect-src ([^;]+)/)?.[1].split(/\s+/) || [];
            assert.ok(hosts.includes("https://stories.validappcdn.com"));
        }
    }
});
