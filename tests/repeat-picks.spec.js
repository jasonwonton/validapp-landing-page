import { expect, test } from '@playwright/test';
import { modulePath } from './fixtures/app-modules.js';

const card = '.chat-repeat-picks';
const demo = '/app/?demo=1&signin=1&recap=off&social=1';

async function inbox(page, wait = false) {
    await page.goto(demo);
    if (wait) await page.evaluate(async path => {
        const { DemoAPI } = await import(path);
        const request = DemoAPI.prototype.request;
        DemoAPI.prototype.request = async function (path, options) {
            if (path.includes('/repeat-picks/') && options.method === 'POST') {
                return { prompt: { match_id: 'demo-mutual', state: 'waiting', expires_at: new Date(Date.now() + 60_000).toISOString() } };
            }
            return request.call(this, path, options);
        };
    }, modulePath('demo-api.js'));
    await page.getByRole('button', { name: /^sign in$/i }).first().click();
    await page.getByRole('button', { name: 'Chats', exact: true }).click();
    await expect(page.locator(card)).toContainText("They'll only know if you both say yes.");
}

for (const width of [320, 390]) for (const theme of ['light', 'dark']) {
    test(`anonymous to mutual at ${width} in ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
        await page.emulateMedia({ colorScheme: theme });
        await inbox(page);
        const section = page.locator(card);
        const capture = async state => {
            await page.evaluate(() => document.fonts.ready);
            await section.scrollIntoViewIfNeeded();
            expect(await section.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
            for (const button of await section.getByRole('button').all()) {
                expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
            }
            await page.screenshot({ path: test.info().outputPath(`match-${state}-${width}-${theme}.png`) });
        };
        await capture('open');
        await section.getByRole('button', { name: 'Connect' }).click();
        await expect(section).toContainText('You and Noah picked each other');
        await capture('matched');
        await section.getByRole('button', { name: /Say hi/ }).click();
        await expect(page.locator('.chat-room-screen')).toBeVisible();
        await expect(page.locator('.chat-room-header').filter({ visible: true })).toContainText('Noah');
        await expect(section).toBeEmpty();
    });
}

test('waiting stays anonymous and clears for search', async ({ page }) => {
    await inbox(page, true);
    const section = page.locator(card);
    await section.getByRole('button', { name: 'Connect' }).click();
    await expect(section).toContainText("You're in");
    await expect(section.locator('img, button')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    for (const [width, theme] of [[320, 'light'], [390, 'dark']]) {
        await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
        await page.locator('html').evaluate((node, value) => node.dataset.theme = value, theme);
        await section.scrollIntoViewIfNeeded();
        await page.screenshot({ path: test.info().outputPath(`match-waiting-${width}-${theme}.png`) });
    }
    await page.getByRole('button', { name: 'Search chats', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Search chats & messages' }).fill('noah');
    await expect(section).toBeHidden();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(section).toBeVisible();
});

test('decline removes the prompt and leaves the inbox available', async ({ page }) => {
    await inbox(page);
    const section = page.locator(card);
    await section.getByRole('button', { name: 'Not now' }).click();
    await expect(section).toBeEmpty();
    await expect(page.locator('.chat-list-screen')).toBeVisible();
    await expect(page.locator('.chat-room-screen')).toBeHidden();
});

// Deliberately over-specified anonymous payloads catch accidental avatar
// requests and identity leaks even if the backend contract regresses.
async function fixture(page) {
    await page.goto('/app/?demo=1&signin=1');
    await page.evaluate(async path => {
        const { createRepeatPicks } = await import(path);
        const root = document.createElement('section');
        root.className = 'chat-repeat-picks';
        document.body.prepend(root);
        const state = window.fixture = {
            uid: 'viewer', config: { enable_chats: true, enable_web_chats: true, repeat_pick_connect_enabled: true },
            requests: [], opens: [], haptics: 0, images: [],
            prompt: {
                match_id: 'match-1', expires_at: new Date(Date.now() + 60_000).toISOString(), state: 'open',
                partner: { user_id: 'private-id', first_name: 'PrivateName', avatar_url: '/private.png' },
                chat_id: 'private-room',
            },
        };
        state.model = createRepeatPicks({
            root, getConfig: () => state.config, userId: () => state.uid,
            ensureBlocks: () => true, isBlocked: () => false,
            softHaptic: () => state.haptics++, knownChat: () => state.chat,
            openChat: id => state.opens.push(id),
            api: {
                assetURL(url) { state.images.push(url); return new URL(url, location.href).href; },
                async request(path, options) {
                    state.requests.push([path, options.body && JSON.parse(options.body)]);
                    if (state.fail) throw { status: state.fail };
                    if (state.pause) return new Promise(resolve => { state.respond = prompt => resolve({ prompt }); });
                    return { prompt: options.method === 'POST' ? state.answer : state.prompt };
                },
            },
        });
    }, modulePath('repeat-picks/index.js'));
}

test('model guards consent, anonymous waiting, expiry and double taps', async ({ page }) => {
    await fixture(page);
    const details = await page.evaluate(async () => {
        const f = window.fixture;
        await f.model.refresh();
        const root = document.querySelector('.chat-repeat-picks');
        const open = root.innerHTML;
        f.pause = true;
        const yes = root.querySelector('[data-match=yes]');
        yes.click();
        yes.click();
        root.querySelector('[data-match=no]').click();
        await f.model.refresh();
        const locked = root.querySelectorAll('button:disabled').length;
        f.respond({ ...f.prompt, state: 'waiting', expires_at: new Date(Date.now() + 1200).toISOString() });
        return { open, locked, requests: f.requests, haptics: f.haptics, zone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    });
    expect(details.open).not.toMatch(/private|PrivateName|img/);
    expect(details.locked).toBe(2);
    expect(details.haptics).toBe(1);
    expect(details.requests).toEqual([
        ['/users/viewer/repeat-picks/match', undefined],
        ['/users/viewer/repeat-picks/match/match-1/answer?timezone_name=' + encodeURIComponent(details.zone), { answer: 'yes' }],
    ]);
    await expect(page.locator(card)).toContainText("If they say yes too, we'll open a chat.");
    expect(await page.locator(card).innerHTML()).not.toMatch(/private|PrivateName|img|button/);
    expect(await page.evaluate(() => fixture.images)).toEqual([]);
    await expect(page.locator(card)).toBeEmpty();
});

test('model gates config, caches null, ignores malformed matches and late responses across sessions', async ({ page }) => {
    await fixture(page);
    const calls = await page.evaluate(async () => {
        const f = window.fixture;
        for (const flag of Object.keys(f.config)) {
            f.config[flag] = false;
            await f.model.refresh();
            f.config[flag] = true;
        }
        const disabled = f.requests.length;
        const matched = { ...f.prompt, state: 'matched' };
        f.prompt = null;
        await f.model.refresh();
        await f.model.refresh();
        const control = f.requests.length;
        const visible = [];
        for (const invalid of [{ ...matched, chat_id: null }, { ...matched, partner: null }, { ...matched, state: 'unknown' }]) {
            f.prompt = invalid;
            f.model.reset();
            await f.model.refresh();
            visible.push(f.model.visible());
        }
        f.prompt = matched;
        f.chat = { membership_status: 'accepted', status: 'active', has_viewer_blocked_member: true };
        f.model.reset();
        await f.model.refresh();
        visible.push(f.model.visible());
        f.chat = null;
        f.model.reset();
        f.pause = true;
        const first = f.model.refresh();
        await f.model.refresh();
        f.model.reset();
        f.respond(matched);
        await first;
        return { disabled, control, visible, count: f.requests.length, images: f.images };
    });
    expect(calls).toEqual({ disabled: 0, control: 1, visible: [false, false, false, false], count: 6, images: [] });
    await expect(page.locator(card)).toBeEmpty();
});

test('model retries a failed decline, suppresses stale and mismatched answers and remembers opened matches per viewer', async ({ page }) => {
    await fixture(page);
    const results = await page.evaluate(async () => {
        const f = window.fixture;
        const root = document.querySelector('.chat-repeat-picks');
        const matched = { ...f.prompt, state: 'matched', expires_at: new Date(0).toISOString() };
        const act = async key => {
            root.querySelector('[data-match=' + key + ']').click();
            await new Promise(resolve => setTimeout(resolve, 0));
        };
        await f.model.refresh();
        f.fail = 503;
        await act('no');
        const error = root.innerText;
        f.fail = 0;
        await act('check');
        f.answer = null;
        await act('no');
        const decline = [root.innerText, f.requests.at(-1)[1], f.haptics];
        f.model.reset();
        await f.model.refresh();
        f.answer = { ...matched, match_id: 'wrong' };
        await act('yes');
        const ignored = root.innerText;
        f.model.reset();
        await f.model.refresh();
        f.pause = true;
        await act('yes');
        f.uid = 'second';
        f.respond(matched);
        await new Promise(resolve => setTimeout(resolve, 0));
        const late = root.innerText;
        f.pause = false;
        f.prompt = matched;
        await f.model.refresh();
        await act('open');
        f.model.reset();
        await f.model.refresh();
        const seen = f.model.visible();
        f.uid = 'viewer';
        await f.model.refresh();
        return { error, decline, ignored, late, seen, opens: f.opens, otherViewer: f.model.visible() };
    });
    expect(results.error).toContain("Couldn’t confirm your answer.");
    expect(results.error).not.toContain('Connect');
    expect(results.decline).toEqual(['', { answer: 'no' }, 0]);
    expect(results.ignored).toBe('');
    expect(results.late).toBe('');
    expect(results.seen).toBe(false);
    expect(results.opens).toEqual(['private-room']);
    expect(results.otherViewer).toBe(true);
});

test('a disabled experiment discards a delayed answer check', async ({ page }) => {
    await fixture(page);
    await page.evaluate(async () => {
        await fixture.model.refresh();
        fixture.fail = 503;
        document.querySelector('[data-match=yes]').click();
    });
    const section = page.locator(card);
    const check = section.locator('[data-match=check]');
    await expect(check).toBeEnabled();
    await page.evaluate(() => {
        fixture.fail = 0;
        fixture.pause = true;
        document.querySelector('[data-match=check]').click();
    });
    await expect(check).toBeDisabled();
    await page.evaluate(() => {
        fixture.config.repeat_pick_connect_enabled = false;
        fixture.respond({ ...fixture.prompt, state: 'matched' });
    });
    await expect(section).toBeEmpty();
    expect(await page.evaluate(() => fixture.images)).toEqual([]);
    expect(await page.evaluate(() => fixture.requests.map(([, body]) => body?.answer || 'read')))
        .toEqual(['read', 'yes', 'read', 'read']);
});

for (const changed of [false, true]) test("Connect across a refresh with " + (changed ? "another match" : "the same match"), async ({ page }) => {
    await page.goto(demo);
    await page.evaluate(async ({ path, changed }) => {
        const { DemoAPI } = await import(path);
        const original = DemoAPI.prototype.request;
        window.matchReplies = [];
        window.matchReads = 0;
        DemoAPI.prototype.request = async function (url, options = {}) {
            if (url.includes("/repeat-picks/match")) {
                if (options.method === "POST") window.matchReplies.push(JSON.parse(options.body));
                else if (++window.matchReads === 2) {
                    await new Promise(resolve => { window.finishRefresh = resolve; });
                    if (changed) return { prompt: { match_id: "another", state: "open", expires_at: new Date(Date.now() + 3600000).toISOString() } };
                }
            }
            return original.call(this, url, options);
        };
    }, { path: modulePath("demo-api.js"), changed });
    await page.getByRole("button", { name: /^sign in$/i }).first().click();
    await page.getByRole("button", { name: "Chats", exact: true }).click();
    const button = page.locator(card).getByRole("button", { name: "Connect" });
    await expect(button).toBeVisible();
    await page.evaluate(() => {
        const now = Date.now;
        Date.now = () => now() + 301000;
        dispatchEvent(new Event("valid:config-refreshed"));
    });
    await page.waitForFunction(() => !!window.finishRefresh, null, { timeout: 5000 });
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.evaluate(async () => {
        window.finishRefresh();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await page.mouse.up();
    if (changed) await expect(button).toBeEnabled();
    else await expect(page.locator(card)).toContainText("You and Noah picked each other");
    await expect.poll(() => page.evaluate(() => window.matchReplies)).toEqual(changed ? [] : [{ answer: "yes" }]);
});
