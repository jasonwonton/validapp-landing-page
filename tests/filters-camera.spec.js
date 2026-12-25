import { mkdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { scrollToFeedPost } from './fixtures/for-you-pager.js';

// Filters people make, from the camera's own tiles to what a photo carries: the
// whole path through app/filters/index.js and chat/index.js, over the demo's
// pretend filter server (app/filters/demo.js) and Chromium's synthetic camera.
const fakeCamera = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, launchOptions: async ({ browserName }, use) => use(browserName === 'chromium' ? { args: fakeCamera } : {}) });
test.skip(({ browserName }) => browserName !== 'chromium', 'Synthetic camera device is Chromium-only.');

const SHOTS = 'artifacts/filters-camera';
mkdirSync(SHOTS, { recursive: true });
const shot = async (page, name) => { await page.waitForTimeout(400); await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const id = (n) => `f1000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const calls = (page, name) => page.evaluate((wanted) => (window.__demoFilters?.calls || []).filter((call) => call.name === wanted).map((call) => call.detail), name);
const tile = (page, name) => page.locator('.lens-carousel').getByRole('button', { name, exact: true });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

async function signIn(page, query = '&filters=1') {
    await page.goto(`/app/?demo=1&signin=1${query}`);
    await page.getByRole('button', { name: /^sign in$/i }).click();
}
async function chatCamera(page, query) {
    await signIn(page, query);
    await page.getByRole('button', { name: 'Chats', exact: true }).click();
    await page.getByRole('button', { name: /Noah Williams/ }).click();
    await page.getByRole('button', { name: 'Open camera' }).click();
    await expect(page.locator('[data-chat-camera] video')).toBeVisible();
    await expect(tile(page, 'Original')).toBeVisible({ timeout: 15_000 });
}
async function takePhoto(page) {
    await expect(page.locator('[data-camera-shutter]')).toBeEnabled();
    await page.locator('[data-camera-shutter]').click();
    await expect(page.locator('.chat-media-publish')).toBeEnabled({ timeout: 15_000 });
}

test('off: no Make a Filter, Explore is the challenges, and nothing asks for filters', async ({ page }) => {
    await chatCamera(page, '&challenges=1');
    await expect(tile(page, 'Make a Filter')).toHaveCount(0);
    await expect(tile(page, 'Explore')).toBeVisible();
    await tile(page, 'Explore').click();
    await expect(page.getByRole('dialog', { name: 'Explore filters' })).toHaveCount(0);
    expect(await page.evaluate(() => performance.getEntriesByType('resource').filter(({ name }) => name.includes('/filters/')).map(({ name }) => name))).toEqual([]);
});

test('made, on the face, taken, saved and sent: each place counts once', async ({ page }) => {
    test.slow(); // a face model, a photo, a save and a send in one go
    // The phone's share sheet, where a saved photo goes.
    await page.addInitScript(() => { navigator.canShare = () => true; navigator.share = async () => {}; });
    await chatCamera(page);
    await shot(page, 'row');
    await tile(page, 'Make a Filter').click();
    const sheet = page.getByRole('dialog', { name: 'Make a Filter' });
    await sheet.getByRole('textbox', { name: 'What should your filter do?' }).fill('Golden glow');
    await button(sheet, 'Create filter').click();
    await button(page.getByRole('dialog', { name: 'Ready now' }), 'Keep making mine').click();
    await button(page.getByRole('dialog', { name: 'Make your filter?' }), 'Create filter').click();
    await expect(page.locator('.filter-return').getByText('Take a pic with it')).toBeVisible({ timeout: 20_000 });
    await shot(page, 'made');
    await takePhoto(page);
    await shot(page, 'taken');
    await page.locator('[data-save-chat-media]').click();
    await expect.poll(() => calls(page, 'event')).toEqual([expect.objectContaining({ kind: 'used_photo', where: 'saved' })]);
    await page.locator('.chat-media-publish').click();
    await expect.poll(async () => (await calls(page, 'event')).map(({ where }) => where)).toEqual(['saved', 'chat']);
    const [made] = await calls(page, 'event');
    expect(made.filterId).toMatch(/^f1000000-/);
});

test('Explore: a filter goes on, a plain photo after Original counts nothing', async ({ page }) => {
    await chatCamera(page);
    await tile(page, 'Explore').click();
    const explore = page.getByRole('dialog', { name: 'Explore filters' });
    await expect(explore.getByText('Challenges').first()).toBeVisible();
    await shot(page, 'explore');
    await explore.getByRole('button', { name: /Old movie/ }).click();
    await button(explore, 'Wear it').click();
    await expect(explore).toBeHidden();
    await expect(tile(page, 'Old movie')).toHaveAttribute('aria-pressed', 'true');
    await shot(page, 'worn');
    await tile(page, 'Original').click();
    await expect(tile(page, 'Original')).toHaveAttribute('aria-pressed', 'true');
    await takePhoto(page);
    await page.locator('.chat-media-publish').click();
    await expect(page.locator('[data-chat-media-dialog]')).toBeHidden();
    await page.waitForTimeout(500);
    expect(await calls(page, 'event')).toEqual([]);
});

test('a filter\'s link opens the camera wearing it; one that is gone says so', async ({ page }) => {
    await signIn(page, '&filters=1&filter=demo-filter-9');
    await expect(tile(page, 'Old movie')).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 });
    expect(await calls(page, 'shared')).toEqual(['demo-filter-9']);
    await signIn(page, '&filters=1&filter=demo-filter-404');
    await expect(page.getByText("That filter isn't available.")).toBeVisible({ timeout: 20_000 });
});

test('"your filter is ready" opens the camera with it on; with the switch off, the bell\'s list', async ({ page }) => {
    const push = (query) => `${query}&open=activity&made=${id(3)}`;
    await signIn(page, push('&filters=1'));
    await expect(page.locator('.lens-carousel .is-made')).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 });
    expect(new URL(page.url()).searchParams.has('made')).toBe(false);
    await signIn(page, push(''));
    await expect(page.locator('[data-chat-media-dialog]')).toBeHidden();
    await expect(page.locator('#activityScreen, [data-activity-screen], .activity-screen').first()).toBeVisible({ timeout: 15_000 });
});

test('"Made with" under a For You post opens the camera wearing it; closing goes back to the post', async ({ page }) => {
    await signIn(page, '&filters=1&recap=off&tab=feed&foryou=1&fymadewith=Golden%20hour');
    const post = page.locator('[data-fy-pager] [data-fy-page]').nth(4), video = post.locator('video');
    await expect(post).toBeAttached({ timeout: 20_000 });
    await scrollToFeedPost(page, 4);
    await post.locator('[data-fy-caption-text]').click();
    await button(post, 'Made with Golden hour').click();
    await expect(page.locator('[data-chat-camera] video')).toBeVisible();
    await expect(tile(page, 'Golden hour')).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 });
    if (await video.count()) expect(await video.evaluate((one) => one.paused)).toBe(true);
    await shot(page, 'made-with');
    await page.locator('[data-chat-media-dialog]').getByRole('button', { name: 'Close camera' }).click();
    await expect(page.locator('[data-chat-camera] video')).toBeHidden();
    await expect(button(post, 'Made with Golden hour')).toBeVisible();
});
