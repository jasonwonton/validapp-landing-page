// A challenge's leaderboard on the website: a round played here counts as one in the app does, and the card after it and
// the leaderboard say what the iPhone says. The rules for sending are in scripts/tests/challenge-scores.test.mjs.
import { expect, test } from '@playwright/test';
import { pretendReader } from './fixtures/pretend-reader.js';

test.use({ serviceWorkers: 'block', launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });
test.skip(({ browserName }) => browserName !== 'chromium', 'Synthetic browser camera is Chromium-only.');

const names = ['Sam Rivers', 'Maya Banks', 'Leo Hart', 'Zoe Miller', 'Ben Carter', 'Ava Stone', 'Theo Lane'];
const entries = [31, 28, 24, 22, 19, 17, 12].map((score, i) => ({ user_id: `player-${i + 1}`, rank: i + 1, name: names[i], score, picture_url: null }));
const board = (more = {}) => ({ unlocked: true, personal_best: 22, resets_at: new Date(Date.now() + 191_000_000).toISOString(), entries, me: entries[3], near: entries.slice(1, 6), ...more });
const OFFERS = /top spot|get on the board|your spot/i, OLD = /iPhone app scores|Practice/i;
const game = page => page.getByRole('dialog', { name: 'Weekly game' }), screen = page => page.getByRole('dialog', { name: 'Arm Sprint' });

/** The list of challenges, with a server that answers `boards` in turn (null: no answer) and notes every call. `starts` and
 *  `results`: what a round's start and its score get, in turn (a number is a refusal, 0 no connection, null never answers). */
async function open(page, { game: id = 'arm-sprint', starts = [], results = [], boards = [board()], best = 0, on = true, theme = 'light', width = 390, height = 844 } = {}) {
    await page.setViewportSize({ width, height }); await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.route('https://validappcdn.com/**', route => route.abort()); await pretendReader(page); await page.goto('/app/?signin=1');
    await page.evaluate(async ({ boards, best, on, starts, results }) => {
        window.calls = []; if (best) localStorage.setItem('valid.challenge-bests', JSON.stringify({ 'arm-sprint': best }));
        // Any other call is noted too, and fails.
        const next = (list, answer) => { const says = list.length ? list.shift() : answer; return says === null ? new Promise(() => {}) : typeof says === 'number' ? Promise.reject(Object.assign(new Error('no'), { status: says })) : says; };
        const api = new Proxy({ user: { id: 'player-4' } }, { get: (own, name) => own[name] ?? (async (...sent) => {
            calls.push(name === 'getWeeklyGameLeaderboard' ? [name, sent[0], sent[1]?.full] : [name, ...sent]);
            if (name === 'startWeeklyGameRun') return next(starts, { run_id: `run-${calls.length}` });
            if (name === 'finishWeeklyGameRun') return next(results, { score: 0 });
            const answer = boards.length > 1 ? boards.shift() : boards[0]; if (name !== 'getWeeklyGameLeaderboard' || !answer) throw new Error('offline'); return answer;
        }) });
        const { openChallenges } = await import('/app/weekly-game/challenges.js'); window.challenges = openChallenges({ boards: on ? api : null });
    }, { boards, best, on, starts, results });
    await page.locator(`[data-challenge="${id}"]`).click(); await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 20_000 });
}
const asked = page => page.evaluate(() => calls.map(([name]) => name));
/** Plays a round and waits for its video. */
async function play(page) { await game(page).locator('[data-start]').click(); const end = game(page).locator('[data-result]'); await expect(end).toBeVisible({ timeout: 45_000 }); return end; }
const fits = (page, selector) => page.locator(selector).evaluate(root => {
    const { width, height } = root.getBoundingClientRect(), out = [];
    for (const one of root.querySelectorAll('button, p, h1, b, small, strong, .game-board-place, .game-board-row')) {
        const box = one.getBoundingClientRect(); if (!box.width || one.closest('[hidden]')) continue;
        if (box.left < -1 || box.right > innerWidth + 1 || (one.matches('button') && one.scrollWidth > one.clientWidth + 1)) out.push(`${one.className || one.tagName}: ${one.textContent.trim().slice(0, 30)}`);
    }
    return { out, wide: root.scrollWidth > width + 1, tall: height > innerHeight + 1 };
});

test('the leaderboard opens beside Start, and Back returns to the camera', async ({ page }) => {
    await open(page, { best: 40 });
    await expect(game(page).locator('[data-camera] .weekly-game-pair button')).toHaveText(['Leaderboard', 'Start']);
    await game(page).getByRole('button', { name: 'Leaderboard' }).click(); const one = screen(page);
    await expect(one.locator('.game-board-place b')).toHaveText(['Maya B.', 'Sam R.', 'Leo H.']);
    await expect(one.locator('.game-board-row')).toHaveCount(4); await expect(one.locator('.game-board-row.me')).toHaveText(/^4.*You22$/);
    await expect(one).toContainText('Your school and contacts, this week'); await expect(one).toContainText('Resets in 2d 5h');
    await expect(one.locator('footer p')).toHaveText('Your best 22'); await expect(one).not.toContainText(OLD);
    expect(await page.evaluate(() => calls)).toEqual([['getWeeklyGameLeaderboard', 'challenge-arm-sprint-v1', true]]);
    // The phone's Back closes the leaderboard alone, and so does ✕, however fast it's tapped.
    await page.goBack(); await expect(one).toHaveCount(0); await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 10_000 });
    await game(page).getByRole('button', { name: 'Leaderboard' }).click(); await one.getByRole('button', { name: 'Close' }).evaluate(x => { x.click(); x.click(); });
    await expect(one).toHaveCount(0); await page.waitForTimeout(300); await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 10_000 });
    // Closing the game with the leaderboard open leaves the list, and no step behind.
    await game(page).getByRole('button', { name: 'Leaderboard' }).click(); await expect(one).toBeVisible(); await page.evaluate(() => challenges.close());
    await expect(page.locator('dialog[open]')).toHaveCount(0); await expect.poll(() => page.evaluate(() => history.state?.weeklyGame ?? null)).toBe(null);
});

for (const [height, seen] of [[667, 'hidden'], [812, 'visible']]) test(`the title never covers the score drawn in the video, ${height} tall`, async ({ page }) => {
    await open(page, { width: 375, height }); const title = game(page).locator('[data-header-title]'); await expect(title).toHaveCSS('visibility', 'visible');
    await game(page).locator('[data-start]').click(); await expect(game(page)).toHaveAttribute('data-phase', 'playing', { timeout: 15_000 }); await expect(title).toHaveCSS('visibility', seen);
});

test('after a round: the score is sent, and the card is your place with who is around you', async ({ page }) => {
    test.setTimeout(80_000); await open(page); const end = await play(page), card = end.locator('.weekly-game-card [data-board]');
    await expect(end.locator('[data-final-score]')).toHaveText('#4 at your school this week'); await expect(end).not.toContainText(OLD);
    await expect(end.locator('.weekly-game-neighbor')).toHaveText([/^3L\s*Leo\s*24$/, /^4Z\s*You\s*22$/, /^5B\s*Ben\s*19$/]); await expect(end.locator('.weekly-game-neighbor.me')).toHaveText(/You/);
    await expect(card).toHaveAccessibleName('#4 at your school this week. Rank 3, Leo Hart, 24 points. Rank 4, You, 22 points. Rank 5, Ben Carter, 19 points');
    // The round started on our server as Start was tapped. Its score goes without where the hands were.
    const calls = await page.evaluate(() => window.calls), sent = calls[1][3]; expect(calls.map(([name, id]) => [name, id])).toEqual(['startWeeklyGameRun', 'finishWeeklyGameRun', 'getWeeklyGameLeaderboard'].map(name => [name, 'challenge-arm-sprint-v1']));
    expect(calls[1][2]).toBe('run-1'); expect(sent).toEqual({ frames: 600, samples: [], score: expect.any(Number) }); expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.includes('scores')))).toEqual([]);
    await expect(end.locator('.weekly-game-pair button')).toHaveText(['Play again', 'Share']); await end.getByRole('button', { name: 'Share', exact: true }).click(); const places = game(page).getByRole('dialog', { name: 'Share' });
    await expect(places.locator('button:visible, a:visible')).toHaveText(['Snapchat', 'Save video', 'More']);
    const saved = page.waitForEvent('download'); await places.getByText('Save video').click(); expect((await saved).suggestedFilename()).toMatch(/^valid-arm-sprint-\d+\.(mp4|webm)$/); await expect(places).toBeHidden();
    await card.click(); await expect(screen(page).locator('.game-board-place')).toHaveCount(3);
    // Play goes back to the camera, for a round of its own.
    await screen(page).getByRole('button', { name: 'Play', exact: true }).click(); await expect(screen(page)).toHaveCount(0); await expect(end).toBeHidden(); await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 20_000 });
    await game(page).locator('[data-start]').click(); await expect.poll(() => asked(page)).toEqual(['startWeeklyGameRun', 'finishWeeklyGameRun', 'getWeeklyGameLeaderboard', 'getWeeklyGameLeaderboard', 'startWeeklyGameRun']);
});

test('67 sends where the hands were, as the app does, so our server counts it again', async ({ page }) => {
    test.setTimeout(80_000); await page.addInitScript(() => { window.pairAt = at => { const up = Math.sin(at / 250) * .2; return [.3, .5 + up, .7, .5 - up]; }; });
    await open(page, { game: '67-challenge', starts: [400, { run_id: 'counted' }] }); let end = await play(page); const best = Number((await end.locator('[data-final-score]').textContent()).slice(5)); expect(best).toBeGreaterThan(5);
    await end.getByRole('button', { name: 'Play again' }).click(); await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 20_000 }); end = await play(page); await expect(end.locator('[data-final-score]')).toHaveText(/^#4/);
    const [, , , sent] = await page.evaluate(() => calls.find(([name]) => name === 'finishWeeklyGameRun')); expect(Object.keys(sent)).toEqual(['frames', 'samples']); expect(sent.frames).toBe(600);
    expect(sent.samples.length).toBeGreaterThan(50); for (const row of sent.samples) { expect([1, 5]).toContain(row.length); expect(row.every(Number.isInteger)).toBe(true); }
});

test('no connection when the score is sent: the iPhone’s words, and Retry', async ({ page }) => {
    test.setTimeout(80_000); await open(page, { results: [0, null] }); const end = await play(page), again = end.getByRole('button', { name: 'Play again' }), retry = end.getByRole('button', { name: 'Retry saving score' });
    await expect(end.locator('[data-final-score]')).toHaveText('Score not saved yet'); await expect(end).toContainText('Your last score is saved on this phone. Reconnect and retry before playing again.');
    await expect(end.locator('.weekly-game-card [data-board]')).toBeDisabled(); await expect(again).toBeEnabled(); await retry.click();
    await expect(end.locator('[data-final-score]')).toHaveText('Saving score…'); await expect(retry).toBeHidden(); await expect(again).toBeDisabled(); await expect(end.getByRole('button', { name: 'Share', exact: true })).toBeEnabled();
});

test('Retry puts the score on the leaderboard', async ({ page }) => {
    test.setTimeout(80_000); await open(page, { results: [503] }); const end = await play(page); await end.getByRole('button', { name: 'Retry saving score' }).click();
    await expect(end.locator('[data-final-score]')).toHaveText('#4 at your school this week'); await expect(end.locator('[data-save-error]')).toBeHidden(); expect((await asked(page)).filter(name => name === 'finishWeeklyGameRun')).toHaveLength(2);
});

for (const [why, more] of [['our server didn’t start the round', { starts: [400] }], ['our server doesn’t take the score', { results: [400] }]]) test(`${why}: only your best, with no error`, async ({ page }) => {
    test.setTimeout(80_000); await open(page, more); const end = await play(page); await expect(end.locator('[data-final-score]')).toHaveText(/^Best \d+$/); await expect(end.locator('[data-save-error]')).toBeHidden(); await expect(end.locator('[data-save]')).toBeHidden(); await expect(end.locator('.weekly-game-card [data-board]')).toBeEnabled();
});

test('nobody has played, no answer, a player who isn’t on it, and scores from the website switched off', async ({ page }) => {
    const without = entries.filter(({ rank }) => rank !== 4); await open(page, { boards: [null, board({ entries: [], me: null }), null, board({ entries: without, me: null, personal_best: 0 }), board({ entries: without, me: null, counts: false })] });
    const see = () => game(page).getByRole('button', { name: 'Leaderboard' }).click(), one = screen(page), shut = () => one.getByRole('button', { name: 'Close' }).click();
    await see(); await expect(one).toContainText('Couldn’t load scores. Please retry.'); await one.getByRole('button', { name: 'Retry leaderboard' }).click();
    await expect(one).toContainText('No scores yet this week'); await expect(one).toContainText('Play first and take the top spot.'); await expect(one).not.toContainText('Your best'); await shut();
    // What was read before stays up when the next answer doesn't come.
    await see(); await expect.poll(() => asked(page)).toHaveLength(3); await expect(one).toContainText('No scores yet this week'); await shut();
    await see(); await expect(one.locator('.game-board-row')).toHaveCount(3); await expect(one.locator('.game-board-spot')).toHaveText(/Your spot\s*Play to get on the board/); await expect(one).not.toContainText('Your best'); await shut();
    await see(); await expect(one.locator('.game-board-spot')).toHaveCount(0); await expect(one).not.toContainText(OFFERS);
});

test('with leaderboards switched off there is no button, and the ending is only your best', async ({ page }) => {
    test.setTimeout(70_000); await open(page, { on: false }); await expect(game(page).getByRole('button', { name: 'Leaderboard' })).toHaveCount(0);
    const end = await play(page); await expect(end.locator('.weekly-game-card')).toHaveText(/^Best \d+$/, { useInnerText: true }); await expect(end.locator('.weekly-game-card [data-board]')).toBeDisabled(); expect(await asked(page)).toEqual([]);
});

for (const [width, height, theme] of [[320, 568, 'light'], [320, 568, 'dark'], [412, 915, 'dark'], [1280, 800, 'light']]) test(`everything fits · ${width} ${theme}`, async ({ page }) => {
    await open(page, { width, height, theme, best: 1234 }); expect(await fits(page, '.weekly-game-dialog[data-challenge]')).toEqual({ out: [], wide: false, tall: false });
    await game(page).getByRole('button', { name: 'Leaderboard' }).click(); await expect(screen(page).locator('.game-board-row')).toHaveCount(4);
    expect(await fits(page, '.challenge-board')).toEqual({ out: [], wide: false, tall: false }); await expect(screen(page).getByRole('button', { name: 'Play', exact: true })).toBeInViewport({ ratio: 1 });
    test.setTimeout(80_000); await screen(page).getByRole('button', { name: 'Close' }).click(); await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 15_000 }); const end = await play(page);
    await expect(end.locator('.weekly-game-neighbor')).toHaveCount(3); expect(await fits(page, '.weekly-game-dialog[data-challenge]')).toEqual({ out: [], wide: false, tall: false });
    for (const name of await end.locator('.weekly-game-neighbor :is(small,strong)').all()) expect(await name.evaluate(x => x.scrollWidth <= x.clientWidth + 1)).toBe(true);
});

test('the chat camera and a video’s Play button open a game with its leaderboard', async ({ page }) => {
    test.setTimeout(70_000); await page.route('https://validappcdn.com/**', route => route.abort()); await pretendReader(page);
    await page.goto('/app/?demo=1&signin=1&challenges=1'); await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.getByRole('button', { name: 'Chats', exact: true }).click(); await page.getByRole('button', { name: /Noah Williams/ }).click(); await page.getByRole('button', { name: 'Open camera' }).click();
    await page.locator('[data-chat-media-dialog]').getByRole('button', { name: 'Explore' }).click({ timeout: 20_000 }); await page.locator('[data-challenge="arm-sprint"]').click();
    await game(page).getByRole('button', { name: 'Leaderboard' }).click({ timeout: 20_000 }); await expect(screen(page).locator('.game-board-place b')).toHaveText(['Noah W.', 'Maya C.', 'Ava P.']);
    // From For You: the same, only while the switch is on.
    for (const on of [true, false]) {
        await page.goto('/app/?signin=1');
        await page.evaluate(async on => { const { playChallenge } = await import('/app/for-you/challenge-tag.js'); void playChallenge({ camera_challenge: { game: 'arm-sprint' } }, { api: { user: {}, getWeeklyGameLeaderboard: async () => ({ entries: [], me: null }) }, config: { challenge_leaderboards_enabled: on } }); }, on);
        await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 20_000 }); await expect(game(page).getByRole('button', { name: 'Leaderboard' })).toHaveCount(on ? 1 : 0);
    }
});

test('the whole board is asked for by the challenge’s own name', async ({ page }) => {
    await page.goto('/app/?signin=1');
    expect(await page.evaluate(async () => {
        const all = Object.values(await import('/app/api.js')).find(one => one?.prototype?.getWeeklyGameLeaderboard), asked = [], api = Object.create(all.prototype); api.request = async (path, options) => { asked.push([path, options]); };
        await api.getWeeklyGameLeaderboard('challenge-loud-duck-v2', { full: true }); await api.getWeeklyGameLeaderboard('a'.repeat(4)); return asked;
    })).toEqual([['/easter-egg/releases/challenge-loud-duck-v2/leaderboard?full=true', {}], ['/easter-egg/releases/aaaa/leaderboard', {}]]);
});
