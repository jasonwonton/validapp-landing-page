import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const root = new URL('../../', import.meta.url);
test('HTML and response CSP both allow every browser API recovery origin', () => {
  const recovery = readFileSync(new URL('app/auth-route-recovery.js', root), 'utf8');
  const origins = [...new Set([...recovery.matchAll(/https:\/\/([a-z0-9.]+)\/api\/v1/g)].map(match => `https://${match[1]}`))];
  assert.equal(origins.length, 2);
  for (const path of ['app/index.html', 'dist/app/index.html', '_headers', 'dist/_headers']) {
    const content = readFileSync(new URL(path, root), 'utf8');
    const policy = content.match(/connect-src ([^;]+)/)?.[1].split(/\s+/) || [];
    for (const origin of origins) assert.ok(policy.includes(origin), `${path} blocks ${origin}`);
  }
});
// A browser obeys both, so an address in only one of them is blocked.
test('the app page and its response header allow the same addresses', () => {
  const read = path => readFileSync(new URL(path, root), 'utf8');
  const rules = policy => Object.fromEntries(policy.split(';').map(rule => rule.trim().split(/\s+/)).filter(([name]) => name).map(([name, ...values]) => [name, values.sort()]));
  const page = rules(read('app/index.html').match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1]);
  const header = rules(read('_headers').match(/^\/app\/\*\n(?:[ \t].*\n)*?[ \t]+Content-Security-Policy: (.+)$/m)[1]);
  // A page can't say this one about itself.
  assert.deepEqual(header['frame-ancestors'], ["'none'"]);
  delete header['frame-ancestors'];
  assert.deepEqual(page, header);
});
