// Read-only release gate: OPTIONS only, no credentials, object reads or writes.
import assert from 'node:assert/strict';

const endpoint = 'https://9472d27fa2e1a3762bd91728bb7d9437.r2.cloudflarestorage.com/six7-private-media/browser-upload-preflight';
const UPLOAD = { methods: ['PUT'], headers: ['cache-control', 'content-type'] };
// Reading: a library sound mixed into a For You video (its link is signed and expires).
const READ = { methods: ['GET', 'HEAD'], headers: [] };
for (const [origin, method, approved] of [
    ['https://validapp.lol', 'PUT', UPLOAD],
    ['https://staging.validapp.lol', 'PUT', UPLOAD],
    ['https://validapp.lol', 'GET', READ],
    ['https://staging.validapp.lol', 'GET', READ],
    ['https://validapp.lol', 'HEAD', READ],
    ['https://untrusted.invalid', 'PUT', null],
    ['https://untrusted.invalid', 'GET', null],
    ['https://validapp.lol', 'DELETE', null],
]) {
    const response = await fetch(endpoint, {
        method: 'OPTIONS', redirect: 'error', signal: AbortSignal.timeout(10_000),
        headers: {
            Origin: origin, 'Access-Control-Request-Method': method,
            ...(method === 'PUT' || method === 'DELETE' ? { 'Access-Control-Request-Headers': 'content-type,cache-control' } : {}),
        },
    });
    const result = {
        requestedOrigin: origin, requestedMethod: method, status: response.status,
        origin: response.headers.get('access-control-allow-origin'),
        methods: response.headers.get('access-control-allow-methods'),
        headers: response.headers.get('access-control-allow-headers'),
    };
    console.log(JSON.stringify(result));
    await response.body?.cancel();
    if (!approved) {
        assert.equal(result.origin, null, 'Unapproved browser access must remain denied');
        assert.ok(response.status >= 400, 'Unapproved preflight unexpectedly succeeded');
        continue;
    }
    assert.ok(response.ok, `${origin} ${method} preflight rejected`);
    assert.equal(result.origin, origin, 'The allowed origin must be exact, never wildcard');
    assert.deepEqual(result.methods?.toUpperCase().split(/,\s*/).sort(), approved.methods);
    assert.deepEqual((result.headers?.toLowerCase().split(/,\s*/) ?? []).filter(Boolean).sort(), approved.headers);
}
console.log('PASS: production/staging upload and read CORS, and negative-access checks (signed upload/finalize still needs a real-account smoke test)');
