// Plays published challenges on this computer's camera, exactly as the website does once our server names them: the
// real file from our file server, checked, in the locked frame. Somebody plays a game here before it goes on the
// website (six7 scripts/deployment/web_challenges.py --played).
//
//   npm run games:play -- <game id> […]     opens Chrome on the list, with these games in it
//   npm run games:play -- --check […]       only loads each one, out of sight and with a pretend camera
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const LIST = 'https://validappcdn.com/games/challenges/catalog.json', PORT = Number(process.env.PORT || 4397), ORIGIN = `http://localhost:${PORT}`;
const args = process.argv.slice(2), check = args.includes('--check'), wanted = args.filter(arg => !arg.startsWith('--'));
const { games } = await (await fetch(LIST, { redirect: 'error', signal: AbortSignal.timeout(30_000) })).json();
const missing = wanted.filter(id => !games.some(({ game_id }) => game_id === id));
if (!wanted.length || missing.length) { console.error(`${missing.length ? `Not published: ${missing.join(', ')}` : 'Which game?'}\nPublished: ${games.map(({ game_id }) => game_id).join(', ')}`); process.exit(2); }
// As our server answers it (six7 app/services/web_challenges.py).
const entries = wanted.map(id => games.find(({ game_id }) => game_id === id)).map(({ game_id, title, tile, bundle, release, board = 1 }) => ({
    title, dare: tile?.dare || title, uses: tile?.uses ?? null, sheet: tile?.sheet_url ? { url: tile.sheet_url, columns: tile.columns, rows: tile.rows, frames: tile.frames, fps: tile.fps } : null, board,
    release: { ...release, id: bundle.sha256, game_id, title, bundle: { url: bundle.url, sha256: bundle.sha256, byte_size: bundle.byte_size } },
}));

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: fileURLToPath(new URL('../../', import.meta.url)), stdio: 'ignore' });
let browser, failed = 0;
try {
    for (let tries = 0; ; tries++) { try { if ((await fetch(`${ORIGIN}/app/`)).ok) break; } catch { if (tries > 40) throw Error(`Port ${PORT} doesn't answer`); } await new Promise(done => setTimeout(done, 150)); }
    browser = await chromium.launch(check ? { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } : { headless: false, channel: 'chrome' });
    const context = await browser.newContext({ viewport: { width: 412, height: 860 }, permissions: ['camera', 'microphone'], serviceWorkers: 'block' }), page = await context.newPage(), fetched = new Set();
    // As if this website had no copy of any of them, so each comes from our file server, as a new game does.
    await page.route('**/app/weekly-game/camera-hosts.js', async route => route.fulfill({ contentType: 'text/javascript', body: (await (await route.fetch()).text()).replace(/export const CAMERA_HOSTS=\{[\s\S]*?\n\};/, 'export const CAMERA_HOSTS={};') }));
    page.on('response', response => { if (response.ok()) fetched.add(response.url()); });
    await page.goto(`${ORIGIN}/app/?signin=1`);
    const shown = await page.evaluate(async list => {
        const { openChallenges, loadChallenges } = await import('/app/weekly-game/challenges.js');
        await loadChallenges({ getWebChallenges: async () => ({ games: list }) }); openChallenges();
        return [...document.querySelectorAll('[data-challenge]')].map(tile => tile.dataset.challenge);
    }, entries);
    for (const id of wanted.filter(id => !shown.includes(id))) { failed++; console.error(`${id}: the website can't play this one`); }
    if (check) for (const id of wanted.filter(id => shown.includes(id))) {
        await page.locator(`[data-challenge="${id}"]`).click();
        const game = page.getByRole('dialog', { name: 'Weekly game' }), loaded = await game.locator('[data-start]').waitFor({ timeout: 40_000 }).then(() => true, () => false);
        if (!loaded) failed++;
        console.log(`${id}: ${loaded ? `loads and starts${fetched.has(entries.find(({ release }) => release.game_id === id).release.bundle.url) ? ', from our file server' : ''}` : await game.locator('[data-status]').textContent()}`);
        await game.getByRole('button', { name: 'Close game' }).click();
    } else { console.log('Play each one to the end, then close the window.'); await page.waitForEvent('close', { timeout: 0 }); }
} finally { await browser?.close().catch(() => {}); server.kill(); }
process.exit(failed ? 1 : 0);
