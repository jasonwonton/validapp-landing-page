import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { request } from "node:http";
import { after, before, test } from "node:test";

import { createStaticOrigin } from "../serve-production.mjs";

let server;
let origin;

before(async () => {
    // VALID_DIST=<built dist> checks a release build before it is committed.
    server = await createStaticOrigin(process.env.VALID_DIST ? { root: process.env.VALID_DIST } : {});
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    await new Promise((resolve) => server.close(resolve));
});

function rawRequest(requestPath) {
    return new Promise((resolve, reject) => {
        const target = new URL(origin);
        const outgoing = request({ hostname: target.hostname, port: target.port, path: requestPath }, resolve);
        outgoing.once("error", reject);
        outgoing.end();
    });
}

test("serves the app shell with enforceable security and device policies", async () => {
    const response = await fetch(`${origin}/app/`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") || "", /^text\/html/);
    const policy = response.headers.get("content-security-policy") || "";
    assert.match(policy, /frame-ancestors 'none'/);
    assert.match(policy, /frame-src https:\/\/challenges\.cloudflare\.com/);
    assert.match(policy, /script-src 'self' https:\/\/challenges\.cloudflare\.com/);
    assert.match(policy, /style-src 'self'/);
    assert.doesNotMatch(policy, /'unsafe-inline'/);
    assert.match(response.headers.get("permissions-policy") || "", /camera=\(self\)/);
    assert.match(response.headers.get("permissions-policy") || "", /microphone=\(self\)/);
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("cache-control"), "no-cache");
    assert.match(await response.text(), /<title>Valid<\/title>/);
});

test("serves manifest and worker with exact types and HEAD semantics", async () => {
    const manifest = await fetch(`${origin}/app/manifest.webmanifest`);
    assert.match(manifest.headers.get("content-type") || "", /^application\/manifest\+json/);
    assert.equal((await manifest.json()).display, "standalone");

    const worker = await fetch(`${origin}/app/service-worker.js`, { method: "HEAD" });
    assert.equal(worker.status, 200);
    assert.match(worker.headers.get("content-type") || "", /^text\/javascript/);
    assert.equal(await worker.text(), "");
});

test("never proxies API requests and rejects traversal or write methods", async () => {
    assert.equal((await fetch(`${origin}/api/v1/config`)).status, 404);
    assert.equal((await rawRequest("/%2e%2e/package.json")).statusCode, 400);
    const post = await fetch(`${origin}/app/`, { method: "POST" });
    assert.equal(post.status, 405);
    assert.equal(post.headers.get("allow"), "GET, HEAD");
});

test("only existing immutable release scripts and styles receive long cache lifetimes", async () => {
    const manifest = await (await fetch(`${origin}/app/build-manifest.json`)).json();
    assert.ok(!manifest.testBuild, "A test build (VALID_BUILD_EXPOSE_TEST_MODULES) must never be served as a release");
    for (const original of ['/app/app.js', '/app/styles.css']) {
        const response = await fetch(`${origin}${manifest.assets[original]}`);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'public, max-age=31536000, immutable');
        assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    }
    for (const pathname of ['/app/', '/app/service-worker.js', '/app/app.js', '/app/build-manifest.json']) {
        assert.equal((await fetch(`${origin}${pathname}`)).headers.get('cache-control'), 'no-cache');
    }
    const missing = await fetch(`${origin}${manifest.prefix}missing.js`);
    assert.equal(missing.status, 404);
    assert.notEqual(missing.headers.get('cache-control'), 'public, max-age=31536000, immutable');
});

test("Smartest School opens on both paths and serves its assets from the release build", async t => {
    if (!process.env.VALID_DIST) return t.skip("Requires the release build");
    for (const path of ["/quiz", "/quiz/"]) {
        const page = await fetch(origin + path);
        assert.equal(page.status, 200);
        assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);
        assert.match(await page.text(), /src="\/quiz\/open.js"/);
    }
    for (const name of ["open.js", "guest.js", "game.js", "practice.js", "rank-story.js", "style.css", "brain.svg", "trophy.svg", "bolt.svg"]) {
        const asset = await fetch(origin + "/quiz/" + name);
        assert.equal(asset.status, 200, name);
    }
});

test("Make your own game opens on both paths, with its own rules, and every file it names is there", async t => {
    if (!process.env.VALID_DIST) return t.skip("Requires the release build");
    for (const path of ["/make", "/make/"]) {
        const page = await fetch(origin + path);
        assert.equal(page.status, 200);
        assert.equal(page.headers.get("x-frame-options"), "DENY");
        assert.equal(page.headers.get("referrer-policy"), "no-referrer");
        const html = await page.text();
        assert.match(html, /http-equiv="Content-Security-Policy" content="default-src 'none'/);
        const [first] = html.match(/<script [^>]*>/), alone = first.match(/^<script src="(\/make\/alone-[a-f0-9]{10}\.js)">$/)[1];
        assert.match(await (await fetch(origin + alone)).text(), /window\.top !== window\.self/, "the page shows only by itself");
        const [script] = html.match(/\/make\/page-[a-f0-9]{10}\.js/), [style] = html.match(/\/make\/page-[a-f0-9]{10}\.css/);
        const code = await (await fetch(origin + script)).text(), rules = await (await fetch(origin + style)).text();
        assert.doesNotMatch(code, /\/v1\//, "the page asks our server for nothing");
        const named = [...new Set((html + rules).match(/\/make\/[a-z0-9-]+-[a-f0-9]{10}\.(?:webp|jpg|woff2)/g))];
        assert.ok(named.length >= 11, "the lesson, the steps, two games, the font and the card for a shared link");
        for (const file of named) {
            const got = await fetch(origin + file);
            assert.equal(got.status, 200, file);
            assert.match(got.headers.get("content-type"), /^(image|font)\//, file);
        }
    }
    const list = await fetch(origin + "/make/docs/"), docs = await list.text(), pictures = [...new Set(docs.match(/[a-z0-9-]+-[a-f0-9]{10}\.(?:mp4|webp|js|css)/g))];
    assert.equal(list.status, 200);
    assert.equal(list.headers.get("x-frame-options"), "DENY");
    assert.ok(pictures.length >= 139, "a picture of everything it can do");
    assert.match(docs.match(/<script [^>]*>/)[0], /^<script src="\/make\/docs\/alone-[a-f0-9]{10}\.js">$/);
    for (const file of pictures) assert.equal((await fetch(`${origin}/make/docs/${file}`, { method: "HEAD" })).status, 200, file);
    const link = await fetch(origin + "/make/sdk.txt"), words = await link.text();
    assert.equal(link.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.match(words, /Valid Game SDK/);
    const sdk = await fetch(origin + new URL(words.match(/https:\/\/validapp\.lol\/make\/[a-z-]+\.mjs/)[0]).pathname);
    assert.equal(sdk.status, 200);
    const kit = await sdk.text();
    assert.match(kit, /^\/\/ Valid Game SDK/);
    // The SDK takes these eight files from here, and wants the very ones it was built with.
    const sums = JSON.parse(kit.match(/\{\s*"vision_bundle\.mjs":[^}]+\}/)[0]);
    assert.equal(Object.keys(sums).length, 8);
    for (const [name, sum] of Object.entries(sums)) {
        const file = await fetch(`${origin}/assets/weekly-game/mediapipe-0.10.32/${name}`);
        assert.equal(file.status, 200, name);
        if (/js$/.test(name)) assert.equal(file.headers.get("content-type"), "text/javascript; charset=utf-8", `${name}: a browser runs it only with this type`);
        assert.equal(createHash("sha256").update(Buffer.from(await file.arrayBuffer())).digest("hex"), sum, `${name} has changed: build the SDK again`);
    }
});

test("the race game is one file with its own rules, and only a link leads to it", async () => {
    for (const path of ["/race-game", "/race-game/", "/race-game/index.html"]) {
        const page = await fetch(origin + path);
        assert.equal(page.status, 200);
        assert.equal(page.headers.get("x-frame-options"), "DENY");
        assert.equal(page.headers.get("referrer-policy"), "no-referrer");
        const html = await page.text();
        assert.match(html, /http-equiv="Content-Security-Policy" content="default-src 'none'[^"]*connect-src 'none'/, "it asks no server for anything");
        assert.match(html, /<meta name="robots" content="noindex,nofollow">/);
        assert.doesNotMatch(html.split("<script>")[0], /(?:src|href)="(?!data:|#)/, "nothing to fetch beside it");
    }
    const made = await readFile(new URL("../../race-game/index.html", import.meta.url));
    if (!process.env.VALID_DIST) assert.ok(made.equals(await readFile(new URL("../../dist/race-game/index.html", import.meta.url))), "copy race-game/index.html to dist/race-game/ too");
    for (const file of ["index.html", "sitemap.xml", "robots.txt"]) assert.doesNotMatch(await readFile(new URL(`../../${file}`, import.meta.url), "utf8"), /race-game/);
});

test("shared links hand off to the route protected by the existing app headers", async () => {
    const publicPage = await (await fetch(origin + "/quiz/")).text();
    assert.doesNotMatch(publicPage, /guest\.js/);
    const play = await fetch(origin + "/app/quiz/");
    assert.equal(play.status, 200);
    assert.match(play.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    assert.match(await play.text(), /src="\/quiz\/guest.js"/);
});
