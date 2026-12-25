import { test, expect } from '@playwright/test';

// A photo taken with a made filter in the shoot-first camera, from the shutter
// to the chat: filters/photo-actions.js and share.js's photo mode, through
// chat/index.js and the camera's own queue.
const fakeCamera = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, launchOptions: async ({ browserName }, use) => use(browserName === 'chromium' ? { args: fakeCamera } : {}) });
test.skip(({ browserName }) => browserName !== 'chromium', 'Synthetic camera device is Chromium-only.');

const shot = async (page, name) => { await page.waitForTimeout(400); await page.screenshot({ path: `artifacts/filters-photo/camera-${name}.png` }); };
const calls = (page, name) => page.evaluate((wanted) => (window.__demoFilters?.calls || []).filter((call) => call.name === wanted).map((call) => call.detail), name);
const tile = (page, name) => page.locator('.lens-carousel').getByRole('button', { name, exact: true });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const panel = (page) => page.getByRole('region', { name: 'Photo preview' });
const review = (page) => page.locator('.chat-media-review-actions');

async function shootFirst(page) {
    await page.addInitScript(() => {
        navigator.canShare = () => true; navigator.share = async () => {};
        const now = new Date();
        localStorage.setItem('valid.mementoPosted.demo-user', JSON.stringify({ date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`, chatIds: ['chat-friends', 'chat-mateo'] }));
        // Every moment the usual controls are on screen under a photo.
        window.usual = 0;
        const look = () => {
            const actions = document.querySelector('.chat-media-review-actions');
            if (actions && document.querySelector('[data-chat-media-dialog][open]:not(.is-capturing)') && actions.getClientRects().length) window.usual++;
            requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
    });
    await page.goto('/app/?demo=1&signin=1&stories=1&filters=1');
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.evaluate(async () => {
        const { DemoAPI } = await import('/app/demo-api.js');
        window.sends = [];
        const send = DemoAPI.prototype.sendChatMessage;
        DemoAPI.prototype.sendChatMessage = async function (...args) { if (args[2].media_asset_id) window.sends.push({ chatId: args[1], viewOnce: args[2].view_once }); return send.apply(this, args); };
    });
    await page.getByRole('button', { name: 'Camera', exact: true }).click();
    await expect(page.locator('[data-chat-camera] video')).toBeVisible();
    await expect(tile(page, 'Original')).toBeVisible({ timeout: 15_000 });
}
async function wear(page) {
    await tile(page, 'Explore').click();
    const explore = page.getByRole('dialog', { name: 'Explore filters' });
    await explore.getByRole('button', { name: /Old movie/ }).click();
    await button(explore, 'Wear it').click();
    await expect(tile(page, 'Old movie')).toHaveAttribute('aria-pressed', 'true');
}
async function take(page) {
    await expect(page.locator('[data-camera-shutter]')).toBeEnabled();
    await page.locator('[data-camera-shutter]').click();
}

test('its own controls at once; saved, sent to friends and queued, each counted once', async ({ page }) => {
    await shootFirst(page);
    await wear(page);
    await take(page);
    await expect(button(panel(page), 'Send photo')).toBeEnabled({ timeout: 15_000 });
    await expect(review(page)).toBeHidden();
    await shot(page, 'review');
    expect(await page.evaluate(() => usual)).toBe(0);
    await button(panel(page), 'Save photo').click();
    await expect(button(panel(page), 'Photo saved.')).toBeDisabled();
    await expect.poll(() => calls(page, 'event')).toEqual([expect.objectContaining({ kind: 'used_photo', where: 'saved' })]);
    await button(panel(page), 'Send photo').click();
    const sheet = page.locator('.filter-share');
    await expect(sheet.getByRole('heading', { level: 2 })).toHaveText('Send to friends');
    await expect(sheet.getByRole('img', { name: 'Story card preview' })).toBeVisible();
    await shot(page, 'send');
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(button(panel(page), 'Send photo')).toBeEnabled();
    await button(panel(page), 'Send photo').click();
    await sheet.getByRole('button', { name: /^Ava Patel/ }).click();
    await sheet.locator('.filter-share-strip').getByRole('button', { name: 'Noah Williams' }).click();
    await sheet.locator('.filter-share-send button').click();
    await expect(page.locator('[data-chat-media-dialog]')).toBeHidden();
    await expect.poll(() => page.evaluate(() => sends.length)).toBe(2);
    expect(await page.evaluate(() => sends.map(({ viewOnce }) => viewOnce))).toEqual([true, true]);
    await expect.poll(async () => (await calls(page, 'event')).map(({ kind, where }) => `${kind} ${where}`)).toEqual(['used_photo saved', 'used_photo chat']);
    // The next photo starts over.
    await page.getByRole('button', { name: 'Camera', exact: true }).click();
    await expect(panel(page)).toHaveCount(0);
});

test('Back to camera is the camera; with Original the usual controls; Post it is Send to', async ({ page }) => {
    await shootFirst(page);
    await wear(page);
    await take(page);
    await button(panel(page), 'Back to camera').click();
    await expect(page.locator('[data-chat-camera] video')).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    await expect(tile(page, 'Old movie')).toHaveAttribute('aria-pressed', 'true');
    await take(page);
    await button(panel(page), 'Post it').click();
    const sendTo = page.getByRole('dialog', { name: 'Send to' });
    await expect(sendTo.getByRole('button', { name: 'My Story', exact: true })).toBeVisible();
    await shot(page, 'post');
    await page.keyboard.press('Escape');
    await expect(sendTo).toBeHidden();
    await button(panel(page), 'Back to camera').click();
    await tile(page, 'Original').click();
    await expect(tile(page, 'Original')).toHaveAttribute('aria-pressed', 'true');
    await take(page);
    await expect(page.locator('.chat-media-publish')).toBeEnabled({ timeout: 15_000 });
    await expect(review(page)).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
});

test("a chat's own camera keeps its usual controls", async ({ page }) => {
    await shootFirst(page);
    await page.locator('[data-chat-media-dialog] [data-close-chat-media]:visible').first().click();
    await page.getByRole('button', { name: 'Chats', exact: true }).click();
    await page.getByRole('button', { name: /Noah Williams/ }).last().click();
    await page.getByRole('button', { name: 'Open camera' }).click();
    await expect(tile(page, 'Original')).toBeVisible({ timeout: 15_000 });
    await wear(page);
    await take(page);
    await expect(page.locator('.chat-media-publish')).toBeEnabled({ timeout: 15_000 });
    await expect(review(page)).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
});
