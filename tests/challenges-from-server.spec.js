// A challenge our server lists after this website was built: it plays here with no website release (live-list.js),
// from exactly the file our server named, in a frame that can reach nothing.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { CHALLENGES } from '../app/weekly-game/challenges-list.js';
import { scrollToFeedPost } from './fixtures/for-you-pager.js';
import { pretendReader } from './fixtures/pretend-reader.js';

test.use({ serviceWorkers: 'block', launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });
test.skip(({ browserName }) => browserName !== 'chromium', 'Synthetic browser camera is Chromium-only.');

const FILES = 'https://validappcdn.com/games/challenges/';
const own = id => CHALLENGES.find(({ release }) => release.game_id === id);
/** One of our games as if it were made after this website: another name, another file. */
function newGame(from, id, title, script = '') {
    const { release, ...entry } = structuredClone(own(from)), pkg = JSON.parse(readFileSync(new URL(`../assets/weekly-game/packages/${release.bundle.sha256}.six7game.json`, import.meta.url)));
    pkg.script += `\n;${script || `window.madeLater=${JSON.stringify(id)}`}`;
    const body = Buffer.from(JSON.stringify(pkg)), sha256 = createHash('sha256').update(body).digest('hex');
    return { body, listed: { ...entry, title, dare: title, release: { ...release, id: sha256, game_id: id, title, bundle: { url: `${FILES}${id}-${sha256}.six7game.json`, sha256, byte_size: body.length } } } };
}
const listed = id => own(id);

/** Answers for our file server: these files, readable by a page, and nothing else. */
async function serve(page, games, fetched = []) {
    await page.route('https://validappcdn.com/**', route => {
        const game = games.find(({ listed: { release } }) => release.bundle.url === route.request().url());
        if (!game) return route.abort();
        fetched.push(route.request().url());
        return route.fulfill({ body: game.sent || game.body, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    return fetched;
}
/** The list of challenges, with our server's answer being `games` (or silence, or an error). */
async function player(page, games, { after = 0, fails = false } = {}) {
    await pretendReader(page); await page.goto('/app/?signin=1');
    await page.evaluate(async ({ games, after, fails }) => {
        const { openChallenges, loadChallenges } = await import('/app/weekly-game/challenges.js');
        window.asks = 0;
        window.api = { getWebChallenges: async () => { window.asks++; await new Promise(done => setTimeout(done, after)); if (fails) throw new Error('offline'); return { games }; } };
        window.openList = async () => { const started = performance.now(); await loadChallenges(window.api); window.waited = performance.now() - started; window.challenges = openChallenges(); };
        await window.openList();
    }, { games, after, fails });
}
const list = page => page.getByRole('dialog', { name: 'Challenges' }), game = page => page.getByRole('dialog', { name: 'Weekly game' });
const shown = page => list(page).locator('[data-challenge]').evaluateAll(all => all.map(tile => tile.dataset.challenge));
const came = CHALLENGES.map(({ release }) => release.game_id).filter(id => id !== 'zoo-tryouts');

test('a new game comes in our server’s order, plays to the end and keeps your best', async ({ page }) => {
    test.setTimeout(90_000);
    // A point a second, which the file it was made from doesn't give.
    const made = newGame('arm-sprint', 'desk-sprint', 'Run at your desk', '{const own=window.Six7Camera;window.Six7Camera={...own,frame:p=>({...own.frame(p),score:Math.floor(p.elapsed_ms/1000)})};}');
    const fetched = await serve(page, [made]);
    await player(page, [listed('scuba'), made.listed, listed('loud-duck')]);
    expect(await shown(page)).toEqual(['scuba', 'desk-sprint', 'loud-duck']);
    await expect(list(page).locator('[data-challenge="desk-sprint"]')).toContainText('Run at your desk');
    await page.locator('[data-challenge="desk-sprint"]').click();
    await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 20_000 });
    expect(fetched).toContain(made.listed.release.bundle.url);
    const frame = game(page).locator('iframe.weekly-game-sandbox');
    expect(await frame.evaluate(element => [element.getAttribute('sandbox'), element.getAttribute('allow'), element.src.includes('/assets/weekly-game/host/')])).toEqual(['allow-scripts', '', true]);
    await game(page).locator('[data-start]').click();
    await expect(game(page).locator('[data-result]')).toBeVisible({ timeout: 50_000 });
    await expect(game(page).locator('[data-final-score]')).toHaveText(/^Best (9|10)$/);
    const best = await game(page).locator('[data-final-score]').textContent();
    await game(page).getByRole('button', { name: 'Close game' }).click();
    await expect(page.locator('[data-challenge="desk-sprint"] small')).toHaveText(best);
});

test('in its frame a game reaches nothing, and no second script starts', async ({ page }) => {
    const made = newGame('arm-sprint', 'desk-sprint', 'Run at your desk'); await serve(page, [made]);
    await player(page, [made.listed]); await page.locator('[data-challenge="desk-sprint"]').click();
    await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 20_000 });
    const frame = page.frames().find(one => one.url().includes('/assets/weekly-game/host/'));
    expect(await frame.evaluate(async () => {
        const tried = {}, attempt = async (name, does) => { try { tried[name] = await does(); } catch (error) { tried[name] = error.name; } };
        const script = (src, words) => new Promise(done => { const tag = document.createElement('script'); if (words) tag.textContent = words; else tag.src = src; tag.onload = () => done('ran'); tag.onerror = () => done('refused'); document.body.append(tag); if (words) done(window.inlined ? 'ran' : 'refused'); });
        await attempt('blob', () => script(URL.createObjectURL(new Blob(['window.second=1'], { type: 'text/javascript' }))));
        await attempt('inline', () => script('', 'window.inlined=1'));
        await attempt('eval', () => (0, eval)('1'));
        await attempt('network', () => fetch('https://validappcdn.com/games/challenges/catalog.json').then(() => 'answered'));
        await attempt('storage', () => localStorage.length);
        await attempt('camera', () => navigator.mediaDevices.getUserMedia({ video: true }).then(() => 'on'));
        await attempt('parent', () => parent.document.title);
        return { ...tried, calls: Object.getOwnPropertyNames(self).filter(name => /RTC|WebTransport/.test(name)), second: window.second ?? null, made: window.madeLater, origin: self.origin };
    })).toEqual({ blob: 'refused', inline: 'refused', eval: 'EvalError', network: 'TypeError', storage: 'SecurityError', camera: 'SecurityError', parent: 'SecurityError', calls: [], second: null, made: 'desk-sprint', origin: 'null' });
    // The game still answers after the second rule.
    await game(page).locator('[data-start]').click(); await expect(game(page).locator('[data-time]')).toHaveText(/^\d+s/, { timeout: 20_000 });
});

test('a file that isn’t the one our server named never runs', async ({ page }) => {
    const made = newGame('arm-sprint', 'desk-sprint', 'Run at your desk');
    const swapped = Buffer.from(made.body); swapped[swapped.length - 9] ^= 1;
    await serve(page, [{ ...made, sent: swapped }]);
    await player(page, [made.listed]); await page.locator('[data-challenge="desk-sprint"]').click();
    await expect(game(page).locator('[data-status]')).toHaveText('The game download was incomplete. Please retry.');
    await expect(page.locator('iframe.weekly-game-sandbox')).toHaveCount(0); expect(await page.evaluate(() => streams.length)).toBe(0);
});

test('a game that breaks as it loads says so, before the camera is asked for', async ({ page }) => {
    const made = newGame('arm-sprint', 'desk-sprint', 'Run at your desk', 'window.Six7Camera=null'); await serve(page, [made]);
    await player(page, [made.listed]); await page.locator('[data-challenge="desk-sprint"]').click();
    await expect(game(page).locator('[data-status]')).toHaveText('This game could not start. Please retry.'); expect(await page.evaluate(() => streams.length)).toBe(0);
});

test('entries that aren’t ours, or that this player can’t run, never show', async ({ page }) => {
    const made = newGame('arm-sprint', 'desk-sprint', 'Run at your desk'), change = (part, more = {}) => ({ ...made.listed, ...more, release: { ...made.listed.release, ...part } }), { bundle } = made.listed.release;
    await serve(page, []);
    await player(page, [
        change({ game_id: 'studio-shark-hat', bundle: { ...bundle, url: bundle.url.replace('desk-sprint', 'studio-shark-hat') } }), change({ bundle: { ...bundle, url: bundle.url.replace('validappcdn.com', 'example.com') } }),
        change({ bundle: { ...bundle, sha256: 'f'.repeat(64) } }), change({ camera_mode: 'hand-package-v5' }), change({ max_score: 1e9 }), change({ rules: null }), change({}, { title: '' }), null, 'desk-sprint', {},
        listed('zoo-tryouts'), listed('scuba'),
    ]);
    expect(await shown(page)).toEqual(['scuba']);
});

test('with no answer, an error or an empty list, the games this website came with stay', async ({ page }) => {
    await serve(page, []); await player(page, [], { fails: true }); expect(await shown(page)).toEqual(came);
    // It doesn't ask again at once.
    await page.evaluate(async () => { challenges.close(); await openList(); }); expect(await page.evaluate(() => asks)).toBe(1);
    await player(page, []); expect(await shown(page)).toEqual(came);
    // A slow server never keeps the list waiting for more than a moment, and its answer is there the next time.
    await player(page, [listed('scuba')], { after: 3000 }); expect(await shown(page)).toEqual(came);
    expect(await page.evaluate(() => waited)).toBeLessThan(2600);
    await page.waitForTimeout(2000); await page.evaluate(async () => { challenges.close(); await openList(); });
    expect(await shown(page)).toEqual(['scuba']); expect(await page.evaluate(() => asks)).toBe(1);
});

test('a video made in a new game has its Play button, and one our server took down has none', async ({ page }) => {
    const made = newGame('hand-ninja', 'soup-ninja', 'Slice the soup'); await serve(page, [made]);
    await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ reducedMotion: 'reduce' });
    const open = async id => {
        await page.goto(`/app/?demo=1&signin=1&recap=off&tab=feed&foryou=1&fychallenge=${id}`);
        await page.evaluate(async games => { const { DemoAPI } = await import('/app/demo-api.js'); DemoAPI.prototype.getWebChallenges = async () => ({ games }); }, [made.listed]);
        await page.getByRole('button', { name: /^sign in$/i }).first().click();
        const post = page.locator('[data-fy-pager] [data-fy-page]').nth(5); await expect(post).toBeAttached({ timeout: 20_000 }); await scrollToFeedPost(page, 5);
        await expect.poll(() => page.evaluate(() => { const { posts, current } = window.__validForYou.debug(); return posts.indexOf(current); })).toBe(5);
        return post.locator('.fy-challenge-tag');
    };
    const tag = await open('soup-ninja'); await expect(tag).toHaveText('Play: Slice the soup');
    await tag.click(); await expect(game(page).locator('[data-start]')).toBeVisible({ timeout: 20_000 }); await expect(game(page)).toContainText('Slice the soup');
    const gone = await open('hand-ninja'); await page.waitForTimeout(1800); await expect(gone).toHaveCount(0);
});

test('switched off, the website asks our server for nothing', async ({ page }) => {
    await serve(page, []); await pretendReader(page); await page.goto('/app/?signin=1');
    expect(await page.evaluate(async () => {
        const [{ setCameraGames }, { loadChallenges, playableChallenges }] = await Promise.all([import('/app/weekly-game/compat.js'), import('/app/weekly-game/challenges.js')]);
        let asks = 0; setCameraGames(false); await loadChallenges({ getWebChallenges: async () => { asks++; return { games: [] }; } });
        return [asks, playableChallenges().map(({ release }) => release.game_id)];
    })).toEqual([0, ['67-challenge', 'scuba']]);
});
