// Copies a race game's file into the website:
//   node scripts/weekly-game/copy-race.mjs <late-bell-….six7game.json>
// The last two stay, so a page opened before a website release still finds the one it started with.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url), list = new URL('scripts/weekly-game/race-copies.json', root);
const at = sha => new URL(`assets/weekly-game/packages/${sha}.six7game.json`, root);
const bytes = await readFile(process.argv[2]), game = JSON.parse(bytes);
if (game.format !== 1 || typeof game.script !== 'string' || !game.script) throw Error('Not a game file');
const sha256 = createHash('sha256').update(bytes).digest('hex');
const before = JSON.parse(await readFile(list, 'utf8').catch(() => '[]')).filter(copy => copy.sha256 !== sha256);
await writeFile(at(sha256), bytes);
for (const old of before.slice(1)) await rm(at(old.sha256));
await writeFile(list, `${JSON.stringify([{ sha256, byte_size: bytes.length }, ...before.slice(0, 1)], null, 4)}\n`);
execFileSync(process.execPath, [fileURLToPath(new URL('build-race-host.mjs', import.meta.url))], { stdio: 'inherit' });
