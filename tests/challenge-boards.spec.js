// A challenge's leaderboard on the website. Everybody can read it, and a round played here is never sent, so nothing
// may tell the player that it counts.
import { expect, test } from '@playwright/test';
import { pretendReader } from './fixtures/pretend-reader.js';

test.use({ serviceWorkers: 'block', launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });
test.skip(({ browserName }) => browserName !== 'chromium', 'Synthetic browser camera is Chromium-only.');

const names = ['Sam Rivers', 'Maya Banks', 'Leo Hart', 'Zoe Miller', 'Ben Carter', 'Ava Stone', 'Theo Lane'];
const entries = [31, 28, 24, 22, 19, 17, 12].map((score, i) => ({ user_id: `player-${i + 1}`, rank: i + 1, name: names[i], score, picture_url: null }));
const board = (more = {}) => ({ unlocked: true, counts: false, personal_best: 22, resets_at: new Date(Date.now() + 191_000_000).toISOString(), entries, me: entries[3], near: [], ...more });
const SAYS = /top spot|get on the board|your spot|at your school/i, COUNTS = 'Only iPhone app scores go on the leaderboard.';
const game = page => page.getByRole('dialog', { name: 'Weekly game' }), screen = page => page.getByRole('dialog', { name: 'Arm Sprint' });

/** The list of challenges, with a server that answers `boards` in turn (null: no answer) and notes every call. */
async function open(page, { boards = [board()], best = 0, on = true, theme = 'light', width = 390, height = 844 } = {}) {
    await page.setViewportSize({ width, height }); await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.route('https://validappcdn.com/**', route => route.abort()); await pretendReader(page); await page.goto('/app/?signin=1');
    await page.evaluate(async ({ boards, best, on }) => {
        window.calls = []; if (best) localStorage.setItem('valid.challenge-bests', JSON.stringify({ 'arm-sprint': best }));
        // Any other call than reading a board is noted too, and fails.
        const api = new Proxy({ user: { id: 'player-4' } }, { get: (own, name) => own[name] ?? (async (...sent) => {
            calls.push([name, sent[0], sent[1]?.full]); const answer = boards.length > 1 ? boards.shift() : boards[0];
            if (name !== 'getWeeklyGameLeaderboard' || !answer) throw new Error('offline'); return answer;
        }) });
        const { openChallenges } = await import('/app/weekly-game/challenges.js'); window.challenges = openChallenges({ boards: on ? api : null });
    }, { boards, best, on });
    await page.locator('[data-challenge="arm-sprint"]').click(); await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 20_000 });
}
const fits = (page, selector) => page.locator(selector).evaluate(root => {
    const { width, height } = root.getBoundingClientRect(), out = [];
    for (const one of root.querySelectorAll('button, p, h1, b, small, strong, .game-board-place, .game-board-row')) {
        const box = one.getBoundingClientRect(); if (!box.width || one.closest('[hidden]')) continue;
        if (box.left < -1 || box.right > innerWidth + 1 || (one.matches('button') && one.scrollWidth > one.clientWidth + 1)) out.push(`${one.className || one.tagName}: ${one.textContent.trim().slice(0, 30)}`);
    }
    return { out, wide: root.scrollWidth > width + 1, tall: height > innerHeight + 1 };
});

test('the leaderboard opens beside Start, says web rounds are practice, and Back returns to the camera', async ({ page }) => {
    await open(page, { best: 40 });
    await expect(game(page).locator('[data-camera] .weekly-game-pair button')).toHaveText(['Leaderboard', 'Start']);
    await game(page).getByRole('button', { name: 'Leaderboard' }).click(); const one = screen(page);
    await expect(one.locator('.game-board-place b')).toHaveText(['Maya B.', 'Sam R.', 'Leo H.']);
    await expect(one.locator('.game-board-row')).toHaveCount(4); await expect(one.locator('.game-board-row.me')).toHaveText(/^4.*You22$/);
    await expect(one).toContainText('Your school and contacts, this week'); await expect(one).toContainText('Resets in 2d 5h');
    await expect(one.locator('footer')).toContainText('Your best 40'); await expect(one.locator('footer')).toContainText(COUNTS); await expect(one).not.toContainText(SAYS);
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

test('after a round: your best, the leaderboard, Share, and nothing sent to our server', async ({ page }) => {
    test.setTimeout(80_000); await open(page); await game(page).locator('[data-start]').click(); const end = game(page).locator('[data-result]');
    await expect(end).toBeVisible({ timeout: 45_000 }); await expect(end.locator('[data-final-score]')).toHaveText(/^Best \d/); await expect(end).toContainText(COUNTS); await expect(end).not.toContainText(SAYS);
    expect(await page.evaluate(() => calls)).toEqual([]); await expect(end.locator('.weekly-game-pair button')).toHaveText(['Play again', 'Share']);
    await end.getByRole('button', { name: 'Share', exact: true }).click(); const places = game(page).getByRole('dialog', { name: 'Share' });
    await expect(places.locator('button:visible, a:visible')).toHaveText(['Snapchat', 'Save video', 'More']);
    const saved = page.waitForEvent('download'); await places.getByText('Save video').click(); expect((await saved).suggestedFilename()).toMatch(/^valid-arm-sprint-\d+\.(mp4|webm)$/); await expect(places).toBeHidden();
    await end.locator('[data-board]').click(); await expect(screen(page).locator('.game-board-place')).toHaveCount(3);
    // Play goes back to the camera.
    await screen(page).getByRole('button', { name: 'Play', exact: true }).click(); await expect(screen(page)).toHaveCount(0); await expect(end).toBeHidden();
    await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 20_000 }); expect((await page.evaluate(() => calls)).map(([name]) => name)).toEqual(['getWeeklyGameLeaderboard']);
});

test('nobody has played, no answer, and a player who isn’t on it: never a promise of a place', async ({ page }) => {
    await open(page, { boards: [board({ entries: [], me: null }), null, board({ entries: entries.filter(({ rank }) => rank !== 4), me: null })] });
    const see = () => game(page).getByRole('button', { name: 'Leaderboard' }).click(), one = screen(page), shut = () => one.getByRole('button', { name: 'Close' }).click();
    await see(); await expect(one).toContainText('No scores yet this week'); await expect(one).toContainText(COUNTS); await expect(one).not.toContainText(SAYS); await expect(one).not.toContainText('Your best'); await shut();
    await see(); await expect(one).toContainText('Couldn’t load scores. Please retry.'); await one.getByRole('button', { name: 'Retry leaderboard' }).click();
    await expect(one.locator('.game-board-row')).toHaveCount(3); await expect(one).not.toContainText(SAYS); await expect(one.locator('.me')).toHaveCount(0);
});

test('with leaderboards switched off there is no button, and the ending is only your best', async ({ page }) => {
    test.setTimeout(70_000); await open(page, { on: false }); await expect(game(page).getByRole('button', { name: 'Leaderboard' })).toHaveCount(0);
    await game(page).locator('[data-start]').click(); const end = game(page).locator('[data-result]'); await expect(end).toBeVisible({ timeout: 45_000 });
    await expect(end.locator('.weekly-game-card')).toHaveText(/^Best \d+$/, { useInnerText: true }); await expect(end.locator('.weekly-game-card')).toBeDisabled();
});

for (const [width, height, theme] of [[320, 568, 'light'], [320, 568, 'dark'], [412, 915, 'dark'], [1280, 800, 'light']]) test(`everything fits · ${width} ${theme}`, async ({ page }) => {
    await open(page, { width, height, theme, best: 1234 }); expect(await fits(page, '.weekly-game-dialog[data-challenge]')).toEqual({ out: [], wide: false, tall: false });
    await game(page).getByRole('button', { name: 'Leaderboard' }).click(); await expect(screen(page).locator('.game-board-row')).toHaveCount(4);
    expect(await fits(page, '.challenge-board')).toEqual({ out: [], wide: false, tall: false }); await expect(screen(page).getByRole('button', { name: 'Play', exact: true })).toBeInViewport({ ratio: 1 });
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
