import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";

const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
const root = new URL("../../", import.meta.url);
const matrix = { android: "chromium", desktop: "chromium", "desktop-firefox": "firefox", "desktop-webkit": "webkit" };

function list(t, browsers, args, ci = "true") {
    const dir = mkdtempSync(join(tmpdir(), "valid-browser-list-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const env = { ...process.env, CI: ci, PLAYWRIGHT_BROWSERS_PATH: dir };
    delete env.TEST_WORKER_INDEX;
    delete env.PLAYWRIGHT_DIST;
    const run = args => spawnSync(process.execPath, args, { cwd: root, env, encoding: "utf8" });
    // Ask this checkout's Playwright where it would look on the current OS.
    // Empty files can satisfy config discovery only. --list launches no browsers.
    const probe = run(["--input-type=module", "-e", `
        import * as pw from "@playwright/test";
        for (const name of ${JSON.stringify(browsers)}) console.log(pw[name].executablePath());
    `]);
    assert.equal(probe.status, 0, probe.stderr);
    for (const file of probe.stdout.trim().split(/\r?\n/).filter(Boolean)) {
        assert.ok(!relative(dir, file).startsWith(".."));
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, "", { flag: "wx" });
    }
    const result = run([cli, "test", "--list", ...args]);
    return { status: result.status, output: result.stdout + result.stderr };
}

const spec = "tests/android-actions.spec.js";
for (const [project, browser] of Object.entries(matrix)) {
    test(`matrix --project=${project} lists only its own tests with just ${browser}`, t => {
        const { status, output } = list(t, [browser], [`--project=${project}`, spec, "--retries=0"]);
        assert.equal(status, 0, output);
        assert.deepEqual([...new Set([...output.matchAll(/\[([^\]]+)\] › /g)].map(m => m[1]))], [project]);
    });
}

test("a separate project argument still selects the requested browser", t => {
    const { status, output } = list(t, ["webkit"], [spec, "--project", "desktop-webkit"]);
    assert.equal(status, 0, output);
    assert.match(output, /\[desktop-webkit\]/);
});

test("CI fails if the explicitly selected browser is missing, including Chromium", t => {
    for (const [project, present] of [["android", ["firefox", "webkit"]], ["desktop-firefox", ["chromium", "webkit"]]]) {
        const { status, output } = list(t, present, [`--project=${project}`, spec]);
        assert.notEqual(status, 0, output);
        assert.match(output, new RegExp(project));
    }
});

test("unscoped, wildcard and multi-project CI cannot silently skip an absent target", t => {
    for (const args of [[], ["--project=*"], ["--project=android", "--project=desktop-webkit"]]) {
        const { status, output } = list(t, ["chromium", "firefox"], [spec, ...args]);
        assert.notEqual(status, 0, output);
        assert.match(output, /desktop-webkit/);
    }
    const { status, output } = list(t, ["chromium", "firefox", "webkit"], [spec]);
    assert.equal(status, 0, output);
    for (const name of Object.keys(matrix)) assert.ok(output.includes(`[${name}]`), output);
});

test("developer machines retain Chrome fallback and explicit missing-engine warning", t => {
    const { status, output } = list(t, [], [spec], "");
    assert.equal(status, 0, output);
    assert.match(output, /\[android\]/);
    assert.match(output, /\[desktop\]/);
    assert.match(output, /skipping desktop-firefox and desktop-webkit/);
});
