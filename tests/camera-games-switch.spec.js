// The web's own switch for the camera games: /config web_camera_games_enabled.
// Missing or true: Explore in the camera and every game in the Feed. False: both
// places as they were before, with 67 Challenge and Scuba still playing.
import { expect, test } from '@playwright/test';
import { modulePath } from './fixtures/app-modules.js';
import { CHALLENGES } from '../app/weekly-game/challenges-list.js';

test.use({ serviceWorkers: 'block', launchOptions: async ({ browserName }, use) => use(browserName === 'chromium' ? { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } : {}) });
test.skip(({ browserName }) => browserName !== 'chromium', 'Synthetic browser camera is Chromium-only.');
test.beforeEach(({ page }) => page.route('https://validappcdn.com/**', route => route.abort()));

const HAND = CHALLENGES.find(({ release }) => release.game_id === 'hand-ninja').release;
const V2 = { title: 'Next Week Challenge', id: 'c'.repeat(64) };
const reader = /mediapipe-0\.10\.32\/|assets\/weekly-game\/tracker-/;
const loads = page => { const asked = []; page.on('request', r => { if (reader.test(r.url())) asked.push(new URL(r.url()).pathname.split('/').pop()); }); return asked; };
const goodLine = page => page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { effectiveType: '4g', downlink: 10 }, configurable: true }));

/** A server that has Hand Ninja, a game the web may not know, 67 and Scuba in its row, and swaps what this player says it can't host. */
async function openFeed(page, query = '', flag) {
    await page.goto('/app/?demo=1&signin=1' + query);
    await page.evaluate(async ({ demo, releases, hand, v2, flag }) => {
        const { DemoAPI } = await import(demo), { DEMO_RELEASE, DEMO_SCUBA_RELEASE } = await import(releases);
        const config = DemoAPI.prototype.getConfig; window.cameraGamesFlag = flag; window.gameReads = [];
        DemoAPI.prototype.getConfig = async function () { const own = await config.call(this); return window.cameraGamesFlag === undefined ? own : { ...own, web_camera_games_enabled: window.cameraGamesFlag }; };
        DemoAPI.prototype.getWeeklyGame = async ({ cameraGames = true } = {}) => {
            window.gameReads.push(cameraGames);
            const notice = { id: 'f'.repeat(64), runtime: 'web-v1', renderer_version: 1, game_id: 'update-required', score_validator: 'update-required-v1', title: 'Update Valid' };
            const next = { ...DEMO_SCUBA_RELEASE, ...v2, bundle: { ...DEMO_SCUBA_RELEASE.bundle, sha256: 'd'.repeat(64) } };
            const games = [cameraGames ? hand : notice, next, DEMO_RELEASE, DEMO_SCUBA_RELEASE].map((release, at) => ({ release, kind: at ? 'pinned' : 'weekly', ends_on: null, label: null }));
            return { release: DEMO_RELEASE, games, discovery_required: false };
        };
    }, { demo: modulePath('demo-api.js'), releases: modulePath('weekly-game/demo-release.js'), hand: HAND, v2: V2, flag });
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await expect(page.locator('[data-weekly-game-tile]').first()).toBeVisible({ timeout: 20_000 });
}
const tiles = page => page.locator('[data-weekly-game-tile]').evaluateAll(all => all.map(tile => tile.getAttribute('aria-label').split(',')[0]));

for (const flag of [undefined, true]) test(`the Feed has every game, and the hand model comes ahead, with the switch ${flag ? 'on' : 'missing'}`, async ({ page }) => {
    await goodLine(page); const asked = loads(page);
    await openFeed(page, '', flag);
    expect(await tiles(page)).toEqual([HAND.title, V2.title, '67 Challenge', 'Scuba Challenge']);
    await expect.poll(() => asked.filter(file => file.startsWith('hand_landmarker')).length, { timeout: 20_000 }).toBe(1);
    expect(await page.evaluate(() => window.gameReads)).toEqual([true]);
});

test('switched off, the Feed is the row it was: no gap, no dead button, nothing loaded ahead', async ({ page }) => {
    await goodLine(page); const asked = loads(page);
    await openFeed(page, '&cameragames=0');
    expect(await page.evaluate(() => window.gameReads)).toEqual([false]);
    expect(await tiles(page)).toEqual([V2.title, '67 Challenge', 'Scuba Challenge']);
    // The tiles sit side by side with one gap throughout.
    const boxes = await page.locator('[data-weekly-game-tile]').evaluateAll(all => all.map(tile => tile.getBoundingClientRect()).map(({ left, right }) => ({ left, right })));
    expect(Math.abs((boxes[1].left - boxes[0].right) - (boxes[2].left - boxes[1].right))).toBeLessThan(1);
    // Longer than the row waits before it loads ahead when on.
    await page.waitForTimeout(4000); expect(asked).toEqual([]);
    const home = page.getByRole('dialog', { name: 'Game of the Week' });
    await page.locator('[data-weekly-game-tile]').nth(0).click();
    await expect(home).toContainText('Valid iPhone app'); await expect(home.getByRole('button', { name: 'Play', exact: true })).toBeHidden();
    await home.getByRole('button', { name: 'Done' }).click();
    for (const at of [1, 2]) {
        await page.locator('[data-weekly-game-tile]').nth(at).click();
        await expect(home.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
        await page.waitForTimeout(1000); expect(asked).toEqual([]);
        await home.getByRole('button', { name: 'Done' }).click(); await expect(home).toHaveCount(0);
    }
});

// A whole round with it off, and no Send after it: weekly-game-reader.spec.js.
test('switched off, 67 Challenge still opens on the camera, and never asks for the hand model', async ({ page }) => {
    test.setTimeout(100_000); const asked = loads(page);
    await openFeed(page, '&cameragames=0');
    await page.locator('[data-weekly-game-tile]').nth(1).click();
    await page.getByRole('dialog', { name: 'Game of the Week' }).getByRole('button', { name: 'Play', exact: true }).click();
    const game = page.getByRole('dialog', { name: 'Weekly game' });
    await game.locator('[data-enable]').click({ timeout: 20_000 }); await expect(game.locator('[data-start]')).toBeVisible({ timeout: 40_000 });
    await expect.poll(() => asked.some(file => file.startsWith('pose_landmarker'))).toBe(true);
    expect(asked.filter(file => /hand_|face_/.test(file))).toEqual([]);
});

test('turning the switch reaches an app that is already open', async ({ page }) => {
    await openFeed(page);
    const comeBack = flag => page.evaluate(flag => {
        window.cameraGamesFlag = flag; const now = Date.now; Date.now = () => now() + 61_000;
        document.dispatchEvent(new Event('visibilitychange'));
    }, flag);
    await comeBack(false); await expect.poll(() => tiles(page)).toEqual([V2.title, '67 Challenge', 'Scuba Challenge']);
    await comeBack(true); await expect.poll(() => tiles(page)).toEqual([HAND.title, V2.title, '67 Challenge', 'Scuba Challenge']);
});

test('the camera row has Explore only while the switch is on, and is otherwise the row it was', async ({ page }) => {
    test.setTimeout(90_000);
    const row = async query => {
        await page.goto('/app/?demo=1&signin=1' + query); await page.getByRole('button', { name: /^sign in$/i }).click();
        await page.getByRole('button', { name: 'Chats', exact: true }).click(); await page.getByRole('button', { name: /Noah Williams/ }).click();
        await page.getByRole('button', { name: 'Open camera' }).click(); const dialog = page.locator('[data-chat-media-dialog]');
        await expect(dialog.locator('[data-lens-id="original"].is-selected')).toBeVisible({ timeout: 20_000 }); await page.waitForTimeout(600);
        return dialog.locator('.lens-carousel').evaluate(carousel => [...carousel.querySelectorAll('.lens-carousel-item')].map(item => [item.getAttribute('aria-label'), Math.round(item.getBoundingClientRect().left)]));
    };
    const before = await row(''), off = await row('&challenges=1&cameragames=0'), on = await row('&challenges=1');
    expect(on[0][0]).toBe('Explore'); expect(on.slice(1).map(([name]) => name)).toEqual(before.map(([name]) => name));
    expect(off).toEqual(before);
});
