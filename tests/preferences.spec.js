import { test, expect } from '@playwright/test';

async function profile(page) {
    await page.goto('/app/?demo=1&signin=1');
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.getByRole('button', { name: 'Profile', exact: true }).click();
}

async function contrast(page, selector, property = 'color') {
    return page.locator(selector).first().evaluate((node, property) => {
        const rgba = value => value.match(/[\d.]+/g).map(Number);
        const over = (front, back) => front.slice(0, 3).map((v, i) => v * (front[3] ?? 1) + back[i] * (1 - (front[3] ?? 1)));
        const surface = property === 'backgroundColor' ? node.parentElement : node;
        const ancestors = []; for (let el = surface; el; el = el.parentElement) ancestors.unshift(el);
        let bg = [255, 255, 255];
        for (const el of ancestors) bg = over(rgba(getComputedStyle(el).backgroundColor), bg);
        const fg = over(rgba(getComputedStyle(node)[property]), bg);
        const luminance = rgb => rgb.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
        const a = luminance(fg), b = luminance(bg);
        return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    }, property);
}

for (const colorScheme of ['light', 'dark']) test(`switch thumbs stay distinct in both positions in ${colorScheme}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.emulateMedia({ colorScheme });
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Android test browser' });
        Object.defineProperty(navigator, 'vibrate', { configurable: true, value: () => true });
    });
    async function checkSwitch(selector, name) {
        const toggle = page.locator(selector);
        const thumb = selector + ' .settings-switch > span';
        for (const on of [true, false]) {
            if (!on) await toggle.click();
            await expect(toggle).toHaveAttribute('aria-checked', String(on));
            await expect(toggle).toBeEnabled();
            const state = `${name}-${on ? 'on' : 'off'}-${colorScheme}`;
            await toggle.screenshot({ path: info.outputPath(state + '.png'), scale: 'css', animations: 'disabled' });
            const target = await toggle.boundingBox();
            expect(Math.min(target.width, target.height), state).toBeGreaterThanOrEqual(44);
            await expect.poll(() => page.locator(thumb).evaluate(node => {
                const track = node.parentElement.getBoundingClientRect();
                const knob = node.getBoundingClientRect();
                return knob.left + knob.width / 2 > track.left + track.width / 2;
            })).toBe(on);
            const ratio = await contrast(page, thumb, 'backgroundColor');
            expect.soft(ratio, state).toBeGreaterThanOrEqual(3);
        }
    }
    await page.goto('/app/?demo=1&signin=1&recap=off&tab=profile&foryou=1');
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
    await checkSwitch('.profile-ask [role=switch]', 'profile');
    await page.locator('[data-profile-settings]').click();
    await checkSwitch('#hapticsToggle', 'haptics');

    await page.goto('/app/?demo=1&signin=1&recap=off');
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.locator('[data-inbox-filter="ask_me"]').click();
    await checkSwitch('[data-ask-card] [role=switch]', 'inbox');
});

test('manual appearance overrides the system, survives reload and returns to System', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await profile(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Use light appearance' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', '#ccf7f4');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.getByRole('button', { name: 'Profile', exact: true }).click();
    await page.getByRole('button', { name: 'Use dark appearance' }).click();
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Use system appearance' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('dark text and surface pairs remain readable across Profile, Feed and Play', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await profile(page);
    await page.getByRole('button', { name: 'Use dark appearance' }).click();
    for (const selector of ['.full-profile-card h3', '.profile-identity-line', '.profile-bio-button', '.profile-school-meta', '.profile-stat-card strong', '.profile-stat-card > span', '.ask-link-heading > div > span', '#appearanceHint', '.appearance-options button[aria-pressed="true"]', '.profile-share-button.snapchat', '.profile-share-button.messages']) {
        expect(await contrast(page, selector), selector).toBeGreaterThanOrEqual(4.5);
    }
    await page.getByRole('button', { name: 'Feed', exact: true }).click();
    for (const selector of ['.segment:not(.active)', '.segment.active', '.personal-inbox-filter-rail button:not(.active)']) expect(await contrast(page, selector), selector).toBeGreaterThanOrEqual(4.5);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    for (const selector of ['.play-streak-chip', '.play-aura-chip', '.choice-button']) expect(await contrast(page, selector), selector).toBeGreaterThanOrEqual(4.5);
});

test('Android haptics have bounded tap feedback, a test control and a persistent opt-out', async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Android test browser' });
        window.pulses = [];
        Object.defineProperty(navigator, 'vibrate', { configurable: true, value: pattern => { pulses.push(pattern); return true; } });
    });
    await profile(page);
    const toggle = page.getByRole('switch', { name: /Haptic feedback/ });
    await expect(toggle).toBeChecked();
    await expect.poll(() => page.evaluate(() => pulses.length)).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Test vibration' }).click();
    await expect(page.locator('#hapticsStatus')).toContainText('Vibration requested');
    expect(await page.evaluate(() => pulses.filter(Array.isArray).every(p => p.length <= 3 && p.every(n => n <= 40)))).toBe(true);
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await page.evaluate(() => pulses.length = 0);
    await page.getByRole('button', { name: 'Feed', exact: true }).click();
    expect(await page.evaluate(() => pulses)).toEqual([]);
    await page.reload();
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.getByRole('button', { name: 'Profile', exact: true }).click();
    await expect(toggle).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Test vibration' })).toBeDisabled();
});

test('missing vibration and denied preference storage never block the app', async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'vibrate', { configurable: true, value: undefined });
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
            if (key === 'valid:appearance' || key === 'valid:haptics') throw new DOMException('Denied', 'SecurityError');
            return original.call(this, key, value);
        };
    });
    await profile(page);
    for (const id of ['hapticsToggle', 'testHaptics', 'hapticsStatus']) await expect(page.locator(`#${id}`)).toBeHidden();
    await expect(page.getByRole('switch', { name: /Haptic feedback/ })).toHaveCount(0);
    await expect(page.locator('#hapticsHint')).toContainText('unavailable');
    await page.getByRole('button', { name: 'Use dark appearance' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Chats', exact: true }).click();
    await expect(page.locator('.chat-page-header')).toBeVisible();
});

test('iPhone taps use the native switch tick without offering a haptics setting', async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
        Object.defineProperty(navigator, 'vibrate', { configurable: true, value: undefined });
        Object.defineProperty(HTMLInputElement.prototype, 'switch', { configurable: true, get() { return this.hasAttribute('switch'); } });
        window.toggles = 0; window.leakedClicks = 0;
        const click = HTMLLabelElement.prototype.click;
        HTMLLabelElement.prototype.click = function() { if (this.querySelector('input[switch]')) { window.toggles += 1; window.lastToggleAt = performance.now(); } return click.call(this); };
        document.addEventListener('click', event => { if (event.target.closest?.('label') && event.target.closest('label').querySelector('input[switch]')) window.leakedClicks += 1; });
    });
    await profile(page);
    // iPhone web apps cannot promise haptics, so no setting is offered there.
    for (const id of ['hapticsToggle', 'testHaptics', 'hapticsStatus']) await expect(page.locator(`#${id}`)).toBeHidden();
    // Taps still play the native switch tick where iOS allows it, without leaking clicks.
    await page.evaluate(() => { window.toggles = 0; });
    // One tick per 80 ms at most (preferences.js): let the Profile tap's tick pass first.
    await page.waitForFunction(() => performance.now() - (window.lastToggleAt || 0) > 100);
    await page.getByRole('button', { name: 'Feed', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.toggles)).toBe(1);
    expect(await page.evaluate(() => window.leakedClicks)).toBe(0);
    expect(await page.evaluate(() => window.ValidPreferences.HAPTIC_KINDS)).toEqual(['selection', 'light', 'medium', 'heavy', 'success', 'warning', 'error']);
});
