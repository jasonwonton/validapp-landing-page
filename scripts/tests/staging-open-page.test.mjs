// The camera check page on the test address: open without the preview cookie, with exactly
// the files it loads, and shut again by itself. Everything else stays behind the cookie.
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { request } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { createStagingOrigin } from '../serve-staging.mjs';

const secret = 'cd'.repeat(32), END = Date.parse('2026-12-28T00:00:00-08:00');
const PAGE = '/camera-check.html', KIT = '/assets/weekly-game/mediapipe-0.10.32/';
const FILES = ['face_landmarker.task', 'vision_bundle.mjs', ...['', 'nosimd_'].flatMap(kind => ['js', 'wasm'].map(type => `wasm/vision_wasm_${kind}internal.${type}`))].map(file => KIT + file);
const OPEN = [PAGE, ...FILES];
let server, cookie, clock, upstream = 0;

before(async () => {
    server = await createStagingOrigin({ secret, now: () => clock, upstreamRequest() { upstream += 1; throw new Error('must not reach the API'); } });
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    clock = END - 1;
    cookie = (await send(`/preview/${secret}`)).headers['set-cookie'][0].split(';')[0];
});
beforeEach(() => { clock = END - 1; });
after(async () => { server.closeAllConnections(); await new Promise(done => server.close(done)); });

function send(path, { method = 'GET', headers = {} } = {}) {
    return new Promise((resolve, reject) => {
        const asked = request({ hostname: '127.0.0.1', port: server.address().port, path, method, headers: { host: 'staging.validapp.lol', ...headers } }, answer => {
            const parts = []; answer.on('data', part => parts.push(part)); answer.on('end', () => resolve({ status: answer.statusCode, headers: answer.headers, body: Buffer.concat(parts) }));
        });
        asked.on('error', error => reject(new Error(`${method} ${path}: ${error.message}`))); asked.end();
    });
}

test('the page opens without the cookie, is never kept or indexed, and may use the camera', async () => {
    const answer = await send(PAGE), page = await readFile(new URL('../staging-pages/camera-check.html', import.meta.url));
    assert.equal(answer.status, 200); assert.deepEqual(answer.body, page);
    assert.equal(answer.headers['content-type'], 'text/html; charset=utf-8');
    assert.equal(answer.headers['cache-control'], 'no-store');
    assert.match(answer.headers['x-robots-tag'], /noindex/); assert.match(page.toString(), /<meta name="robots" content="noindex/);
    assert.match(answer.headers['permissions-policy'], /camera=\(self\)/);
    // Its inline script and its worker from a blob need a policy that doesn't name scripts or workers.
    assert.equal(answer.headers['content-security-policy'], "frame-ancestors 'none'");
    assert.equal(answer.headers['set-cookie'], undefined);
    // An app adds its own words to a link.
    assert.equal((await send(`${PAGE}?fbclid=1`)).status, 200);
});

test('its files open whole, are kept by the phone alone, and scripts are sent as scripts', async () => {
    for (const path of FILES) {
        const answer = await send(path);
        assert.equal(answer.status, 200, path);
        assert.equal(answer.body.length, (await stat(new URL(`../..${path}`, import.meta.url))).size, path);
        assert.equal(answer.headers['cache-control'], 'private, max-age=300', path);
        if (/\.m?js$/.test(path)) assert.match(answer.headers['content-type'], /^text\/javascript/, path);
        if (path.endsWith('.wasm')) assert.equal(answer.headers['content-type'], 'application/wasm', path);
        assert.equal((await send(path, { headers: { 'if-none-match': answer.headers.etag } })).status, 304, path);
    }
    for (const path of OPEN) { const answer = await send(path, { method: 'HEAD' }); assert.equal(answer.status, 200, path); assert.equal(answer.body.length, 0, path); }
});

test('everything else still needs the cookie', async () => {
    const shut = [
        '/', '/index.html', '/app/', '/app/index.html', '/app/app.js', '/api/v1/config', '/api/v1/easter-egg/featured', '/preview/signup-enable',
        // Neighbours of the open files, and their folders.
        '/assets/', '/assets/weekly-game/', KIT, KIT.slice(0, -1), `${KIT}wasm`, `${KIT}wasm/`, ...['hand_landmarker.task', 'hand_landmarker.task.gz', 'pose_landmarker_lite.task', 'face_detector.tflite'].map(file => KIT + file),
        '/assets/weekly-game/README.md', '/scripts/staging-pages/camera-check.html', '/staging-pages/camera-check.html',
        ...OPEN.flatMap(path => [
            `${path}/`, `${path}.`, `${path}%00`, `${path};a`, `${path}#a`, `/${path}`, `/.${path}`, path.toUpperCase(),
            path.replace(/\/(\w)([^/]*)$/, (_, first, rest) => `/%${first.charCodeAt(0).toString(16)}${rest}`), `/${path.slice(1).replaceAll('/', '%2f')}%20`, `/%2f${path.slice(1)}`, `/\\${path.slice(1)}`,
            `/app/..${path}`, `/app/%2e%2e${path}`, `/x/../${path.slice(1)}`, `${path}/../../app/index.html`, `${path}/..%2f..%2fapp/index.html`,
            `https://staging.validapp.lol${path}`,
        ]),
        ...['..', '%2e%2e', '..%2f'].map(up => `${KIT}${up}/${up}/${up}/app/index.html`),
    ];
    for (const path of shut) assert.equal((await send(path)).status, 403, path);
    // Node refuses an address that doesn't start with a slash before the server sees it.
    for (const path of OPEN) for (const odd of [path.replaceAll('/', '%2f'), path.replaceAll('/', '\\')]) assert.equal((await send(odd)).status, 400, odd);
    for (const path of OPEN) for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) assert.equal((await send(path, { method })).status, 403, `${method} ${path}`);
    for (const path of OPEN) assert.equal((await send(path, { headers: { host: 'evil.test' } })).status, 421, path);
    assert.equal((await send('/app/', { headers: { cookie: `${cookie}x` } })).status, 403);
    assert.equal(upstream, 0);
});

test('it ends by itself at midnight on 12-28 Pacific, for the page and every file', async () => {
    for (const path of OPEN) assert.equal((await send(path)).status, 200, path);
    for (const at of [END, END + 1, END + 365 * 86_400_000]) {
        clock = at;
        for (const path of OPEN) for (const method of ['GET', 'HEAD']) {
            const answer = await send(path, { method });
            assert.equal(answer.status, 403, `${method} ${path}`); assert.equal(answer.headers['cache-control'], 'no-store', path);
        }
    }
    // Behind the cookie the address goes on as before: the games' files are there and the page is not.
    for (const path of FILES) assert.equal((await send(path, { headers: { cookie } })).status, 200, path);
    assert.equal((await send(PAGE, { headers: { cookie } })).status, 404);
    assert.equal((await send('/app/', { headers: { cookie } })).status, 200);
});
