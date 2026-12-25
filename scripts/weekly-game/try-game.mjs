// Plays a game's file the way the web app does, in the locked frame, in Chrome: it loads, starts, plays one round to
// the end, saves the score, draws its picture and starts a second round. Passes or fails.
//
//   npm run games:try -- <game id>-<SHA-256>.six7game.json […]
//
// A release next to a file (<game id>.release.json) says what our server would. Without one it is taken for a
// self-reported game that takes any score up to a million.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url)), folder = path.join(root, 'artifacts/try-games');
const args = process.argv.slice(2), files = args.filter(arg => !arg.startsWith('--')), games = [];
if (!files.length) { console.error('Which file? npm run games:try -- <game id>-<SHA-256>.six7game.json'); process.exit(2); }
await mkdir(folder, { recursive: true });
for (const file of files) {
    const [, game_id, named] = path.basename(file).match(/^([a-z0-9][a-z0-9-]{0,59})-([a-f0-9]{64})\.six7game\.json$/) || [];
    if (!game_id) { console.error(`${path.basename(file)} isn't named <game id>-<SHA-256>.six7game.json, as our publishing script names it`); process.exit(1); }
    const bytes = await readFile(file), sha256 = createHash('sha256').update(bytes).digest('hex');
    if (sha256 !== named) { console.error(`${game_id}: the file isn't the one its name says`); process.exit(1); }
    const said = await readFile(path.join(path.dirname(file), `${game_id}.release.json`), 'utf8').then(JSON.parse, () => null);
    if (said && (said.game_id !== game_id || said.bundle?.sha256 !== sha256 || said.bundle?.byte_size !== bytes.length)) { console.error(`${game_id}: its release is for another file`); process.exit(1); }
    await copyFile(file, path.join(folder, path.basename(file)));
    games.push({ file: path.basename(file), release: {
        title: game_id, score_validator: 'self-reported-v1', max_score: 1_000_000, rules: {}, uses_profile_photo: false,
        ...said, runtime: 'web-v1', renderer_version: 1, game_id, bundle: { url: `https://validappcdn.com/games/${path.basename(file)}`, sha256, byte_size: bytes.length },
    } });
}
const list = path.join(folder, 'list.json');
await writeFile(list, JSON.stringify(games, null, 1));
// --list: only get them ready, to run tests/try-game.spec.js somewhere else.
if (args.includes('--list')) process.exit(0);
const { status } = spawnSync('npx', ['playwright', 'test', 'tests/try-game.spec.js', '--project=android', '--workers=2'], { cwd: root, stdio: 'inherit' });
await writeFile(list, '[]');
process.exit(status ?? 1);
