import { mkdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';

// Out of tries: God Mode's offer, led by its Make a Filter card
// (GodModePitchView from .cameraFilterLimit); elsewhere that card comes last.
const fakeCamera = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
test.use({ serviceWorkers: 'block', launchOptions: async ({ browserName }, use) => use(browserName === 'chromium' ? { args: fakeCamera } : {}) });
test.skip(({ browserName }) => browserName !== 'chromium', 'Synthetic camera device is Chromium-only.');

const SHOTS = 'artifacts/filters-god-mode';
mkdirSync(SHOTS, { recursive: true });
const pitch = (page) => page.locator('#godModePitchDialog');
const titles = (page) => pitch(page).locator('.god-mode-benefit-card h3').allInnerTexts();
async function signIn(page, query) {
    await page.goto(`/app/?demo=1&signin=1${query}`);
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await expect(page.getByRole('button', { name: 'Feed', exact: true })).toBeVisible();
}
async function runOut(page) {
    await signIn(page, '&filters=1&filtertries=0&filtermatch=0');
    await page.getByRole('button', { name: 'Chats', exact: true }).click();
    await page.getByRole('button', { name: /Noah Williams/ }).click();
    await page.getByRole('button', { name: 'Open camera' }).click();
    await page.locator('.lens-carousel').getByRole('button', { name: 'Make a Filter', exact: true }).click({ timeout: 15_000 });
    const sheet = page.getByRole('dialog', { name: 'Make a Filter' });
    await sheet.getByRole('textbox', { name: 'What should your filter do?' }).fill('Golden glow');
    await sheet.getByRole('button', { name: 'Create filter', exact: true }).click();
    await expect(pitch(page)).toBeVisible();
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(400);
}

for (const [width, height, scheme] of [[320, 640, 'light'], [360, 740, 'light'], [360, 800, 'light'], [390, 844, 'light'], [390, 844, 'dark'], [412, 915, 'light'], [430, 932, 'light']]) {
    test(`no tries left at ${width}x${height} ${scheme}: the line, its card first, and Start God Mode in view`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: scheme });
        await runOut(page);
        await page.screenshot({ path: `${SHOTS}/out-${width}x${height}-${scheme}.png` });
        await expect(pitch(page).getByText('You\'ve used today\'s 3 tries.')).toBeVisible();
        const first = pitch(page).locator('.god-mode-benefit-card').first();
        await expect(first.locator('h2')).toHaveText(/Make more filters with\s*God Mode/);
        await expect(first.locator('h3')).toHaveText('Make 25 filters a day');
        await expect(first.locator('p')).toHaveText('Make up to 25 filters a day instead of 3.');
        expect((await titles(page)).filter((title) => title === 'Make 25 filters a day')).toHaveLength(1);
        await expect(pitch(page).locator('.god-mode-page-dots span')).toHaveCount((await titles(page)).length);
        const button = await pitch(page).getByRole('button', { name: /Start God Mode/ }).boundingBox();
        expect(button.y + button.height).toBeLessThanOrEqual(height);
        // From a usual phone up, the terms too: nothing to scroll.
        if (height >= 790) expect(await pitch(page).evaluate((dialog) => dialog.scrollHeight - dialog.clientHeight)).toBeLessThanOrEqual(1);
    });
}

for (const [query, last] of [['&filters=1', 'Make 25 filters a day'], ['', 'Get boosted']]) {
    test(`from Profile with filters ${query ? 'on: its card last, no line above' : 'off: no such card'}`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await signIn(page, `${query}&tab=profile`);
        await page.locator('[data-open-god-mode]').first().click();
        await expect(pitch(page)).toBeVisible();
        await expect(pitch(page).locator('.god-mode-context')).toHaveCount(0);
        expect((await titles(page)).at(-1)).toMatch(query ? last : /Get boosted|Memify/);
        expect((await titles(page)).includes('Make 25 filters a day')).toBe(Boolean(query));
    });
}
