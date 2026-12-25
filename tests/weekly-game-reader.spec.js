// Who reads the camera, when its files arrive, and where a finished round goes.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const release = JSON.parse(readFileSync('tests/fixtures/weekly-game-v2/release.json'));
test.use({ serviceWorkers: 'block', launchOptions: async ({ browserName }, use) => use(browserName === 'chromium' ? { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } : {}) });
test.beforeEach(({ browserName }) => test.skip(browserName !== 'chromium', 'Synthetic browser camera is Chromium-only.'));

async function open(page, query = '') {
    await page.goto(`/app/?signin=1${query}`);
    await page.evaluate(async release => {
        const { createWeeklyGame } = await import('/app/weekly-game/index.js'); window.sent = [];
        window.weeklyGame = createWeeklyGame({ api: { getWeeklyGame: async () => ({ release }), getWeeklyGameLeaderboard: async () => ({ entries: [] }) }, sending: () => window.noSend ? null : video => sent.push(video) });
        await window.weeklyGame.open({ launch: true });
    }, release);
}
/** Two readers: the processor takes 150 ms a look, the graphics chip 20 ms and `off` of the picture away. */
async function readers(page, { off = 0, dies = false, cpu = 150 } = {}) {
    await page.addInitScript(({ off, dies, cpu }) => {
        // The test browser only pretends to have a chip.
        const ask = WebGL2RenderingContext.prototype.getParameter; WebGL2RenderingContext.prototype.getParameter = function (p) { return p === 37446 ? 'Test chip' : ask.call(this, p); };
        const Native = window.Worker; window.readers = [];
        window.Worker = class {
            constructor(url, options) { if (!String(url).includes('/assets/weekly-game/tracker-')) return new Native(url, options); window.readers.push(this); this.looks = 0; }
            postMessage(data) {
                if (this.closed) return;
                if (data.type === 'init') { this.chip = data.chip; setTimeout(() => this.onmessage?.({ data: { type: 'ready' } }), 0); return; }
                if (data.type !== 'frame') return;
                data.image.close(); this.looks++;
                const gpu = this.chip === 'GPU', move = gpu ? off : 0, hands = [.4 + move, .62, .72 + .1 * Math.sin(2 * Math.PI * 2.5 * data.timestamp / 1000) + move, .6];
                if (dies && gpu && window.dieNow) { setTimeout(() => this.onmessage?.({ data: { type: 'error', loaded: true } }), 0); return; }
                setTimeout(() => this.onmessage?.({ data: { type: 'sample', timestamp: data.timestamp, pair: hands, hands, ms: gpu ? 20 : cpu } }), 4);
            }
            terminate() { this.closed = true; }
        };
    }, { off, dies, cpu });
}
const reading = page => page.evaluate(() => readers.filter(r => !r.closed).map(r => r.chip));
const ready = async page => { await page.locator('[data-enable]').click(); await expect(page.locator('[data-start]')).toBeEnabled({ timeout: 15_000 }); };

test('the graphics chip takes over before the round, and the processor steps back in if it lets go', async ({ page }) => {
    test.setTimeout(60_000);
    await readers(page, { dies: true }); await open(page, '&readout=1'); await ready(page);
    await expect.poll(() => reading(page)).toEqual(['GPU']);
    await page.locator('[data-start]').click(); await expect(page.locator('[data-status]')).toHaveText('Go!', { timeout: 10_000 });
    await page.waitForTimeout(2000); await page.evaluate(() => { window.dieNow = true; });
    await expect.poll(() => reading(page)).toEqual(['CPU']);
    await expect(page.locator('[data-result]')).toBeVisible({ timeout: 40_000 });
    expect(Number((await page.locator('[data-final-score]').textContent()).match(/^\d+/)[0])).toBeGreaterThan(20);
    await expect(page.locator('[data-readout]')).toContainText('looks a second');
    // And it is not asked again on this phone.
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('valid.camera-reader')).wrists)).toBe('CPU');
});
test('a graphics chip that sees something else is turned down, and only our own address shows the readout', async ({ page }) => {
    await readers(page, { off: .2 }); await open(page); await ready(page);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('valid.camera-reader'))?.wrists)).toBe('CPU');
    expect(await reading(page)).toEqual(['CPU']);
    await page.getByRole('button', { name: 'Close game' }).last().click(); expect(await reading(page)).toEqual([]);
    await expect(page.locator('[data-readout]')).toHaveCount(0);
});
test('a processor that keeps up is left alone', async ({ page }) => {
    await readers(page, { cpu: 20 }); await open(page); await ready(page); await page.waitForTimeout(1500);
    expect(await page.evaluate(() => readers.map(r => r.chip))).toEqual(['CPU']); expect(await page.evaluate(() => localStorage.getItem('valid.camera-reader'))).toBeNull();
});
test('leaving during the comparison holds nothing against the chip', async ({ page }) => {
    await readers(page); await open(page); await page.locator('[data-enable]').click();
    await expect.poll(() => page.evaluate(() => readers.length)).toBe(2);
    await page.evaluate(() => window.weeklyGame.close()); expect(await reading(page)).toEqual([]);
    expect(['GPU', 0]).toContain(await page.evaluate(() => JSON.parse(localStorage.getItem('valid.camera-reader')).wrists));
});
test('Send hands the finished video over and closes the game', async ({ page }) => {
    test.setTimeout(60_000);
    await readers(page); await open(page); await ready(page); await page.locator('[data-start]').click();
    await expect(page.locator('[data-result]')).toBeVisible({ timeout: 40_000 });
    await page.locator('.weekly-game-dialog').getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.locator('.weekly-game-dialog')).toHaveCount(0);
    const video = await page.evaluate(() => { const [{ file, durationMs, poster, game }] = sent; return { bytes: file.size, type: file.type, durationMs, poster: poster?.type, game, count: sent.length }; });
    expect(video).toMatchObject({ count: 1, game: 'scuba', poster: 'image/jpeg' }); expect(video.bytes).toBeGreaterThan(10_000); expect(video.type).toMatch(/^video\//); expect(video.durationMs).toBeGreaterThan(10_000);
});

for (const off of [false, true]) test(off ? 'with the camera games switched off, a finished game has no Send' : 'in the app, a finished game goes to the camera review and on to Send to', async ({ page }) => {
    test.setTimeout(100_000);
    await readers(page, { cpu: 20 }); await page.goto('/app/?demo=1&signin=1&ingest=1' + (off ? '&cameragames=0' : '')); await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.locator('[data-weekly-game-open], [data-weekly-game-tile]').first().click({ timeout: 20_000 });
    await page.getByRole('dialog', { name: 'Game of the Week' }).getByRole('button', { name: 'Play', exact: true }).click();
    const game = page.getByRole('dialog', { name: 'Weekly game' }); await game.locator('[data-enable]').click({ timeout: 20_000 });
    await expect(game.locator('[data-start]')).toBeEnabled({ timeout: 15_000 }); await game.locator('[data-start]').click();
    await expect(game.locator('[data-result]')).toBeVisible({ timeout: 60_000 }); await page.screenshot({ path: 'artifacts/game-result.png' });
    if (off) { await expect(game.getByRole('button', { name: 'Play again' })).toBeVisible(); await expect(game.getByRole('button', { name: 'Send', exact: true })).toBeHidden(); return; }
    await game.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.locator('.weekly-game-dialog')).toHaveCount(0);
    const review = page.locator('[data-chat-media-dialog]'); await expect(review.getByLabel('Video preview')).toBeVisible({ timeout: 15_000 }); await page.screenshot({ path: 'artifacts/game-review.png' });
    await expect(review.locator('.chat-media-publish')).toBeEnabled(); await review.locator('.chat-media-publish').click();
    await expect(page.getByRole('dialog', { name: /Send to/ })).toBeVisible({ timeout: 15_000 }); await page.screenshot({ path: 'artifacts/game-send-to.png' });
});

const big = /mediapipe-0\.10\.32\/|assets\/weekly-game\/tracker-/;
for (const [name, line, comes] of [['a good line', { effectiveType: '4g', downlink: 10 }, true], ['data saver', { saveData: true, effectiveType: '4g', downlink: 10 }, false], ['a slow line', { effectiveType: '3g', downlink: 1 }, false]]) test(`the reader ${comes ? 'comes ahead' : 'waits for the tap'} on ${name}`, async ({ page }) => {
    await page.addInitScript(line => Object.defineProperty(navigator, 'connection', { value: line, configurable: true }), line);
    const asked = []; page.on('request', r => { if (big.test(r.url())) asked.push(r.url().split('/').pop()); });
    await page.goto('/app/?signin=1');
    await page.evaluate(async release => {
        const { whenSeen } = await import('/app/weekly-game/seen.js'), row = Object.assign(document.createElement('div'), { textContent: 'Games' });
        row.style.cssText = 'position:fixed;inset:0 0 auto;height:60px'; document.body.append(row); whenSeen(row, () => [release]); whenSeen(row, () => [release]);
    }, release);
    await page.waitForTimeout(1000); expect(asked).toEqual([]);
    if (comes) await expect.poll(() => asked.length, { timeout: 20_000 }).toBe(4); else { await page.waitForTimeout(4000); expect(asked).toEqual([]); }
});
test('a first visit opens a game on an address that answers only with its cookie', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'preview', value: 'yes', url: baseURL }]); const refused = [];
    await context.route(`${baseURL}/**`, async route => {
        const headers = await route.request().allHeaders();
        if (/preview=yes/.test(headers.cookie ?? '')) return route.fallback();
        refused.push(route.request().url()); return route.fulfill({ status: 403, body: 'no' });
    });
    await open(page); await expect(page.locator('[data-enable]')).toBeEnabled({ timeout: 15_000 });
    expect(refused).toEqual([]);
});
