import { test, expect } from '@playwright/test';
import { CHALLENGES } from '../app/weekly-game/challenges-list.js';

test.use({ serviceWorkers: 'block', launchOptions: async ({ browserName }, use) => use(browserName === 'chromium' ? { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } : {}) });

// A resting face and one hand, as the reader reports them.
async function pretendReader(page) {
    await page.route('https://validappcdn.com/**', route => route.abort());
    await page.addInitScript(() => {
        const Native = window.Worker; window.readers = 0;
        const points = () => { const p = new Float32Array(956).fill(.5), tall = 9 / 16, put = (i, x, y) => { p[i * 2] = x; p[i * 2 + 1] = y; }, eye = (ids, at) => ids.forEach((id, k) => { const a = k / 16 * Math.PI * 2; put(id, at - Math.cos(a) * .04, .4 + Math.sin(a) * .012 * tall); }); eye([33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246], .42); eye([362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398], .58); put(10, .5, .4 - .12 * tall); put(2, .5, .4 + .12 * tall); put(1, .5, .4 + .09 * tall); return p; };
        window.Worker = class {
            constructor(url, options) { if (!String(url).includes('/assets/weekly-game/tracker-')) return new Native(url, options); window.readers++; }
            postMessage(data) { if (this.closed) return; if (data.type === 'init') { this.asks = data; setTimeout(() => this.onmessage?.({ data: { type: 'ready' } }), 0); return; } data.image.close(); const x = .5 + .3 * Math.sin(data.timestamp / 200); setTimeout(() => { if (!this.closed) this.onmessage?.({ data: { type: 'sample', timestamp: data.timestamp, pair: null, hands: this.asks.hands ? [x, .5] : [], face: this.asks.face ? { points: points(), jaw: 0 } : undefined } }); }, 4); }
            terminate() { this.closed = true; }
        };
        window.streams = []; window.asked = []; const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async c => { window.asked.push(c); const s = await original(c); window.streams.push(s); return s; };
    });
}
async function player(page) {
    await pretendReader(page);
    await page.goto('/app/?signin=1');
    await page.evaluate(async () => { const { openChallenges } = await import('/app/weekly-game/challenges.js'); window.closes = 0; window.challenges = openChallenges({ onClose: () => { window.closes++; } }); });
}
const released = page => expect.poll(() => page.evaluate(() => streams.flatMap(s => s.getTracks()).every(t => t.readyState === 'ended'))).toBe(true);

test('every challenge the web can play is in the list, and closing it hands the camera back', async ({ page }) => {
    await player(page);
    const list = page.getByRole('dialog', { name: 'Challenges' });
    await expect(list.locator('[data-challenge]')).toHaveCount(CHALLENGES.length - 1);
    await expect(list.locator('[data-challenge="zoo-tryouts"]')).toHaveCount(0);
    await expect(list.locator('[data-challenge="hand-ninja"]')).toContainText(CHALLENGES.find(c => c.release.game_id === 'hand-ninja').dare);
    await expect(list.locator('[data-challenge="hand-ninja"]').getByRole('img', { name: 'Uses your hands' })).toBeVisible();
    await list.getByRole('button', { name: 'Close' }).click(); await expect(list).toHaveCount(0);
    expect(await page.evaluate(() => closes)).toBe(1);
});

test('a hand challenge opens on its camera, plays, and keeps your best on this phone', async ({ page, browserName }) => {
    test.setTimeout(70_000); test.skip(browserName !== 'chromium', 'Synthetic browser camera is Chromium-only.');
    await player(page); await page.locator('[data-challenge="arm-sprint"]').click();
    const game = page.getByRole('dialog', { name: 'Weekly game' });
    await expect(game.locator('[data-line]')).toHaveText(CHALLENGES.find(c => c.release.game_id === 'arm-sprint').release.rules.instructions, { timeout: 15_000 });
    await expect(game.locator('[data-tracking]')).toHaveText('Hand found · Ready'); await expect(game.locator('[data-hand]:visible')).toHaveCount(1);
    // The camera fills the screen, and the page behind can't scroll it away.
    const sizes = await game.evaluate(d => { const c = d.querySelector('[data-canvas]').getBoundingClientRect(), r = d.getBoundingClientRect(); return { same: Math.abs(c.width - r.width) < 2 && Math.abs(c.height - r.height) < 2, scrolls: d.scrollHeight > d.clientHeight + 1 }; });
    expect(sizes).toEqual({ same: true, scrolls: false });
    await game.locator('[data-start]').click(); await expect(game.locator('[data-count]')).toHaveText(/[1-3]/);
    await expect(game.getByRole('button', { name: 'End round' })).toBeVisible({ timeout: 10_000 }); await expect(game.locator('[data-time]')).toHaveText(/^\d+s$/);
    await expect(game.locator('[data-result]')).toBeVisible({ timeout: 40_000 }); await expect(game.locator('[data-final-score]')).toHaveText(/^Best \d/);
    await expect(game).not.toContainText('PRACTICE'); await expect(game.locator('.weekly-game-result-actions button')).toHaveText(['Done', 'Play again']); await released(page);
    const best = await game.locator('[data-final-score]').textContent(); await game.getByRole('button', { name: 'Done' }).click();
    if (best !== 'Best 0') await expect(page.locator('[data-challenge="arm-sprint"] small')).toHaveText(best);
});

for (const [id, wrists] of [
    ['67-challenge', time => { const d = .15 * Math.cos(Math.PI * time / 1000); return [.25, .5 + d, .75, .5 - d]; }],
    ['scuba', time => [.4, .62, .72 + .1 * Math.sin(2 * Math.PI * 2.5 * time / 1000), .6]],
]) test(`${id} opens from its picture, plays to the end, and keeps your best`, async ({ page, browserName }) => {
    test.setTimeout(70_000); test.skip(browserName !== 'chromium', 'Synthetic browser camera is Chromium-only.');
    await player(page);
    // These two watch the body's wrists.
    await page.evaluate(source => {
        const wrists = (0, eval)(source), post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (data) {
            if (data.type !== 'frame') return post.call(this, data);
            data.image.close(); setTimeout(() => { if (!this.closed) this.onmessage?.({ data: { type: 'sample', timestamp: data.timestamp, pair: wrists(data.timestamp), hands: [] } }); }, 4);
        };
    }, `(${wrists})`);
    const { release } = CHALLENGES.find(c => c.release.game_id === id), game = page.getByRole('dialog', { name: 'Weekly game' });
    await page.locator(`[data-challenge="${id}"]`).click();
    await expect(game.locator('[data-line]')).toHaveText(release.rules.instructions, { timeout: 15_000 }); await expect(game.locator('[data-tracking]')).toHaveText('Hands in view');
    await expect(game.locator('[data-start]')).toBeEnabled({ timeout: 15_000 }); await game.locator('[data-start]').click();
    await expect(game.locator('[data-result]')).toBeVisible({ timeout: 45_000 }); await expect(game.locator('[data-final-score]')).toHaveText(/^Best [1-9]/);
    await expect(game).not.toContainText('PRACTICE'); await released(page); const best = await game.locator('[data-final-score]').textContent();
    await game.getByRole('button', { name: 'Done' }).click(); await expect(page.locator(`[data-challenge="${id}"] small`)).toHaveText(best);
});

test('every picture in the list opens its game, ready to start', async ({ page, browserName }) => {
    test.setTimeout(150_000); test.skip(browserName !== 'chromium', 'Synthetic browser camera is Chromium-only.');
    await player(page);
    await page.evaluate(() => { const post = Worker.prototype.postMessage; Worker.prototype.postMessage = function (data) { const say = this.onmessage; if (data.type === 'frame') this.onmessage = event => say?.({ data: { ...event.data, pair: [.4, .5, .6, .5] } }); const answer = post.call(this, data); return answer; }; });
    const list = page.getByRole('dialog', { name: 'Challenges' }), ids = await list.locator('[data-challenge]').evaluateAll(all => all.map(tile => tile.dataset.challenge));
    expect(ids).toEqual(CHALLENGES.map(c => c.release.game_id).filter(id => id !== 'zoo-tryouts'));
    for (const id of ids) await test.step(id, async () => {
        await list.locator(`[data-challenge="${id}"]`).click(); const game = page.getByRole('dialog', { name: 'Weekly game' });
        await expect(game.locator('[data-start]'), id).toBeEnabled({ timeout: 15_000 });
        await game.getByRole('button', { name: 'Close game' }).click(); await expect(game).toHaveCount(0); await expect(list).toBeVisible();
    });
    await released(page);
});

test('a sound challenge downloads no camera reader, asks for raw sound, and can be stopped early', async ({ page, browserName }) => {
    test.setTimeout(40_000); test.skip(browserName !== 'chromium', 'Synthetic browser camera is Chromium-only.');
    await player(page); await page.locator('[data-challenge="loud-duck"]').click();
    const game = page.getByRole('dialog', { name: 'Weekly game' }); await expect(game.locator('[data-start]')).toBeEnabled({ timeout: 15_000 });
    expect(await page.evaluate(() => ({ readers, audio: asked[0].audio }))).toEqual({ readers: 0, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    await game.locator('[data-start]').click(); await game.getByRole('button', { name: 'Cancel countdown' }).click();
    await expect(game.locator('[data-status]')).toHaveText('Round ended early.'); await released(page);
});

test('a sound challenge says so when the microphone is refused', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Synthetic browser camera is Chromium-only.');
    await player(page); await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError'); }; });
    await page.locator('[data-challenge="loud-duck"]').click(); const game = page.getByRole('dialog', { name: 'Weekly game' });
    await expect(game.locator('[data-status]')).toContainText('camera and microphone access'); await expect(game.getByRole('button', { name: 'Try again' })).toBeEnabled();
});

test('a face challenge waits for a face', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Synthetic browser camera is Chromium-only.');
    await player(page); await page.locator('[data-challenge="frog-lunch"]').click(); const game = page.getByRole('dialog', { name: 'Weekly game' });
    await expect(game.locator('[data-start]')).toBeEnabled({ timeout: 15_000 }); await expect(game.locator('[data-tracking]')).toBeHidden();
    await page.evaluate(() => { window.Worker.prototype.postMessage = function (data) { data.image?.close(); setTimeout(() => this.onmessage?.({ data: { type: 'sample', timestamp: data.timestamp, pair: null, hands: [], face: null } }), 4); }; });
    await expect(game.locator('[data-tracking]')).toHaveText('Get your face in the picture'); await expect(game.locator('[data-start]')).toBeDisabled();
});

test('Explore is first in the chat camera, opens Challenges, and closing gives the camera back', async ({ page, browserName }) => {
    test.setTimeout(60_000); test.skip(browserName !== 'chromium', 'Synthetic browser camera is Chromium-only.');
    await page.route('https://validappcdn.com/**', route => route.abort());
    const chatCamera = async path => {
        await page.goto(path); await page.getByRole('button', { name: /^sign in$/i }).click();
        await page.getByRole('button', { name: 'Chats', exact: true }).click(); await page.getByRole('button', { name: /Noah Williams/ }).click();
        await page.getByRole('button', { name: 'Open camera' }).click(); const dialog = page.locator('[data-chat-media-dialog]');
        await expect(dialog.locator('[data-lens-id="original"]')).toBeVisible({ timeout: 20_000 }); return dialog;
    };
    expect(await (await chatCamera('/app/?demo=1&signin=1')).locator('[data-lens-explore]').count()).toBe(0);
    const dialog = await chatCamera('/app/?demo=1&signin=1&challenges=1'), explore = dialog.getByRole('button', { name: 'Explore' });
    await expect(explore).toBeVisible(); expect(await dialog.locator('.lens-carousel-item').first().getAttribute('data-lens-explore')).not.toBeNull();
    await explore.click(); const list = page.getByRole('dialog', { name: 'Challenges' }); await expect(list).toBeVisible();
    await list.getByRole('button', { name: 'Close' }).click(); await expect(list).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Take photo', exact: true })).toBeEnabled({ timeout: 15_000 });
});

test.describe('nothing leaves the camera on or the player stuck', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'Synthetic browser camera is Chromium-only.');
    const game = page => page.getByRole('dialog', { name: 'Weekly game' });
    const live = page => page.evaluate(() => streams.flatMap(s => s.getTracks()).filter(t => t.readyState === 'live').length);

    test('signing out in a round stops the camera', async ({ page }) => {
        await player(page); await page.locator('[data-challenge="arm-sprint"]').click(); await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 15_000 });
        await game(page).locator('[data-start]').click(); expect(await live(page)).toBeGreaterThan(0);
        // What showSignedOut does.
        await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(d => d.close()));
        await released(page); await expect(page.locator('.weekly-game-dialog')).toHaveCount(0); expect(await page.evaluate(() => closes)).toBe(1);
    });

    test('a challenge that finishes loading behind another tab leaves the camera off', async ({ page }) => {
        await player(page); let go; const held = new Promise(r => { go = r; });
        await page.route('**/assets/weekly-game/packages/**', async route => { await held; await route.continue(); });
        await page.locator('[data-challenge="arm-sprint"]').click();
        await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); }); go();
        await expect(game(page).locator('[data-enable]')).toBeEnabled({ timeout: 15_000 }); expect(await page.evaluate(() => asked.length)).toBe(0);
        await page.evaluate(() => { delete document.hidden; }); await game(page).getByRole('button', { name: 'Enable camera' }).click(); await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 15_000 });
    });

    test('a game that failed to download loads again from its own button', async ({ page }) => {
        await player(page); let broken = true; await page.route('**/assets/weekly-game/packages/**', route => broken ? route.abort() : route.continue());
        await page.locator('[data-challenge="arm-sprint"]').click(); const again = game(page).getByRole('button', { name: 'Reload game' }); await expect(again).toBeEnabled({ timeout: 15_000 });
        broken = false; await again.click(); await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 15_000 });
        await game(page).getByRole('button', { name: 'Close game' }).click(); await released(page); await expect(page.getByRole('dialog', { name: 'Challenges' })).toBeVisible();
    });

    test('a camera another app is using says so in our words, and opens once it is free', async ({ page }) => {
        await player(page); await page.evaluate(() => { const open = navigator.mediaDevices.getUserMedia; window.busy = true; navigator.mediaDevices.getUserMedia = c => busy ? Promise.reject(new DOMException('Could not start video source', 'NotReadableError')) : open(c); });
        await page.locator('[data-challenge="arm-sprint"]').click(); await expect(game(page).locator('[data-status]')).toHaveText('Could not start the camera. Please retry.', { timeout: 15_000 });
        await page.evaluate(() => { busy = false; }); await game(page).getByRole('button', { name: 'Try again' }).click(); await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 15_000 });
    });

    for (const [name, how] of [['a phone call freezes the camera', () => { const track = streams.at(-1).getVideoTracks()[0]; Object.defineProperty(track, 'muted', { get: () => true }); track.dispatchEvent(new Event('mute')); }],
        ['another app takes the camera', () => streams.at(-1).getVideoTracks()[0].dispatchEvent(new Event('ended'))],
        ['a Valid call comes in', () => { const call = document.createElement('dialog'); call.className = 'call-overlay'; document.body.append(call); call.showModal(); }],
        ['you switch to another app', () => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); }],
        ['the phone runs out of memory for the reader', () => { window.lowMemory = true; }]]) test(`${name} mid-round: the round stops, the camera goes off, and nothing is recorded`, async ({ page }) => {
        await player(page); await page.evaluate(() => { const post = Worker.prototype.postMessage; Worker.prototype.postMessage = function (data) { if (!window.lowMemory || data.type !== 'frame') return post.call(this, data); data.image.close(); setTimeout(() => this.onmessage?.({ data: { type: 'error', loaded: true } }), 0); }; });
        await page.locator('[data-challenge="arm-sprint"]').click(); await expect(game(page).locator('[data-start]')).toBeEnabled({ timeout: 15_000 }); await game(page).locator('[data-start]').click();
        await expect(game(page).getByRole('button', { name: 'End round' })).toBeVisible({ timeout: 10_000 }); await page.evaluate(how); await released(page);
        await expect(game(page).getByRole('button', { name: 'Try again' })).toBeEnabled(); await expect(game(page).locator('[data-result]')).toBeHidden(); expect(await game(page).evaluate(d => Boolean(d.videoFile))).toBe(false);
    });

    test('flipping to a camera that won’t open gives back the front one, and Flip still works', async ({ page }) => {
        await player(page); await page.evaluate(() => { const list = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices); navigator.mediaDevices.enumerateDevices = async () => { const all = await list(); return [...all, ...all.filter(d => d.kind === 'videoinput')]; }; const open = navigator.mediaDevices.getUserMedia; window.busy = true; navigator.mediaDevices.getUserMedia = c => busy && c.video.facingMode === 'environment' ? Promise.reject(new DOMException('In use', 'NotReadableError')) : open(c); });
        await page.locator('[data-challenge="arm-sprint"]').click(); const flip = game(page).getByRole('button', { name: 'Flip camera' }); await expect(flip).toBeEnabled({ timeout: 15_000 });
        await flip.click(); await expect(game(page).locator('[data-status]')).toContainText('Could not start the camera'); await released(page);
        await page.evaluate(() => { busy = false; }); await game(page).getByRole('button', { name: 'Try again' }).click(); await expect(flip).toBeEnabled({ timeout: 15_000 });
        await flip.click(); await expect.poll(() => page.evaluate(() => asked.at(-1).video.facingMode)).toBe('environment'); await expect(flip).toBeEnabled();
    });

    test('a phone with no graphics for the reader says so instead of looking for hands forever', async ({ page }) => {
        await player(page); await page.route('**/assets/weekly-game/tracker-page-*.html', route => route.fulfill({ contentType: 'text/html', body: '<script>onmessage = e => { const p = e.ports[0]; p.onmessage = () => p.postMessage({ type: "no-graphics" }); }</script>' }));
        await page.evaluate(() => { window.Worker.prototype.postMessage = function (data) { if (data.type === 'init') setTimeout(() => this.onmessage?.({ data: { type: 'no-graphics' } }), 0); }; });
        await page.locator('[data-challenge="arm-sprint"]').click(); await expect(game(page).locator('[data-status]')).toContainText('could not start on this browser', { timeout: 15_000 }); await released(page);
        await expect(game(page).getByRole('button', { name: 'Try again' })).toBeEnabled();
    });
});

test('two quick taps on Explore open one list, and a photo taken meanwhile is kept', async ({ page, browserName }) => {
    test.setTimeout(60_000); test.skip(browserName !== 'chromium', 'Synthetic browser camera is Chromium-only.');
    await page.route('https://validappcdn.com/**', route => route.abort()); let go, held = new Promise(r => { go = r; });
    // Held by what's in it: a finished build gives the list's code a name of its own.
    await page.route(/\/app\/.*\.js(\?|$)/, async route => { const response = await route.fetch(), body = await response.text(); if (body.includes('data-challenge')) await held; await route.fulfill({ response, body }); });
    await page.goto('/app/?demo=1&signin=1&challenges=1'); await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.getByRole('button', { name: 'Chats', exact: true }).click(); await page.getByRole('button', { name: /Noah Williams/ }).click(); await page.getByRole('button', { name: 'Open camera' }).click();
    const dialog = page.locator('[data-chat-media-dialog]'), explore = dialog.getByRole('button', { name: 'Explore' }); await expect(explore).toBeVisible({ timeout: 20_000 });
    await explore.click(); await dialog.getByRole('button', { name: 'Take photo', exact: true }).click(); await expect(dialog.getByRole('img', { name: 'Photo preview' })).toBeVisible();
    go(); await page.waitForTimeout(700); await expect(page.getByRole('dialog', { name: 'Challenges' })).toHaveCount(0);
    await dialog.locator('[data-retake-chat-photo]').click(); await expect(explore).toBeVisible({ timeout: 20_000 });
    await explore.evaluate(b => { b.click(); b.click(); }); await expect(page.getByRole('dialog', { name: 'Challenges' })).toHaveCount(1);
});

test('a finished challenge is sent like any other video', async ({ page, browserName }) => {
    test.setTimeout(100_000); test.skip(browserName !== 'chromium', 'Synthetic browser camera is Chromium-only.');
    await pretendReader(page); await page.goto('/app/?demo=1&signin=1&challenges=1&ingest=1'); await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.getByRole('button', { name: 'Chats', exact: true }).click(); await page.getByRole('button', { name: /Noah Williams/ }).click(); await page.getByRole('button', { name: 'Open camera' }).click();
    const dialog = page.locator('[data-chat-media-dialog]'); await dialog.getByRole('button', { name: 'Explore' }).click({ timeout: 20_000 });
    await page.locator('[data-challenge="arm-sprint"]').click(); const game = page.getByRole('dialog', { name: 'Weekly game' });
    await expect(game.locator('[data-start]')).toBeEnabled({ timeout: 15_000 }); await game.locator('[data-start]').click();
    await expect(game.locator('[data-result]')).toBeVisible({ timeout: 50_000 }); await game.getByRole('button', { name: 'Send', exact: true }).click();
    // The camera's own review, with nothing left over it and no camera left on.
    await expect(game).toHaveCount(0); await expect(page.getByRole('dialog', { name: 'Challenges' })).toHaveCount(0);
    await expect(dialog.getByLabel('Video preview')).toBeVisible({ timeout: 15_000 }); await expect(dialog.locator('.review-duration')).toHaveText(/^1\d\.\ds$/); await released(page);
    await expect(dialog.locator('.chat-media-publish')).toBeEnabled(); await dialog.locator('.chat-media-publish').click(); await expect(dialog).toBeHidden({ timeout: 15_000 });
});
