import { mkdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';

// Make a Filter over the demo's chat camera, with a pretend filter server
// (app/filters/demo.js) and a pretend `camera.filters`: what is asked, said and sent.
const fakeCamera = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, launchOptions: async ({ browserName }, use) => use(browserName === 'chromium' ? { args: fakeCamera } : {}) });
test.skip(({ browserName }) => browserName !== 'chromium', 'Synthetic camera device is Chromium-only.');

const SHOTS = 'artifacts/filters-make';
mkdirSync(SHOTS, { recursive: true });
const settled = (page) => page.evaluate(() => Promise.all(document.getAnimations().filter((one) => one.effect?.getTiming().iterations !== Infinity).map((one) => one.finished.catch(() => {}))));
/** The state as it looks on a phone: compared by eye with the iPhone's code. */
async function shot(page, name) {
    await settled(page);
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/** The pretend camera is ready, and `fm` in the page holds what the maker was given and did. */
async function maker(page, options = {}) {
    await page.evaluate(async ({ upgrade = true, user = 'demo-maker' }) => {
        const [create, { filtersAPI }] = await Promise.all([import('/app/filters/create.js'), import('/app/filters/api.js')]);
        const heard = new Set(), said = { made: [], upgrades: [], toasts: [], haptics: [] };
        const filters = {
            worn: null, refuses: false, wears: [],
            async wear(filter) { this.wears.push(filter.name); if (this.refuses) return false; this.worn = filter; for (const one of heard) one(); return true; },
            circles: [], setMaking(value) { this.circles.push(value); },
            subscribe(one) { heard.add(one); return () => heard.delete(one); },
        };
        const context = {
            host: document.querySelector('[data-chat-camera]'), api: await filtersAPI({ demoMode: true }), camera: { filters }, userId: user, demoMode: true,
            getConfig: () => ({ camera_filter_directory_enabled: true }), toast: (text) => said.toasts.push(text), haptic: (kind) => said.haptics.push(kind),
            ...(upgrade && { onUpgrade: (offer) => { said.upgrades.push(offer); } }),
        };
        const then = { onMade: (filter) => said.made.push(filter.name) };
        window.fm = { create, context, filters, said, open: (more) => create.openCreate(context, { ...then, ...more }), resume: () => create.resumeMaking(context, then), get server() { return window.__demoFilters; } };
    }, options);
}
async function camera(page, query = '', options) {
    await page.goto(`/app/?demo=1&signin=1&filters=1${query}`);
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.getByRole('button', { name: 'Chats', exact: true }).click();
    await page.getByRole('button', { name: /Noah Williams/ }).click();
    await page.getByRole('button', { name: 'Open camera' }).click();
    await expect(page.locator('[data-chat-camera] video')).toBeVisible();
    await maker(page, options);
}
async function open(page, query, options) {
    await camera(page, query, options);
    await page.evaluate(() => { fm.open(); });
    await expect(sheet(page)).toBeVisible();
    await settled(page);
}
const sheet = (page) => page.getByRole('dialog', { name: 'Make a Filter' });
const bar = (page) => page.locator('.filter-return');
const calls = (page, name) => page.evaluate((wanted) => fm.server.calls.filter((call) => call.name === wanted).map((call) => call.detail), name);
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
/** Made and on: asked for every 3 seconds, then said for 2. */
const onFace = (page) => expect(bar(page).getByText('Take a pic with it')).toBeVisible({ timeout: 12_000 });
/** Holds the demo's job at this age: `pieces` is sketched from 0, glows from 3,000, has a piece from 6,000 and is done at 12,000. */
const aged = (page, age) => page.evaluate((ms) => { fm.server.age = ms; }, age);
/** Said yes to the first question before, so a test can start further on. */
const confirmed = (page) => page.addInitScript(() => localStorage.setItem('valid:filters.confirmed.demo-maker', '1'));
async function create(page, words = 'Neon cat ears') {
    await sheet(page).getByRole('textbox', { name: 'What should your filter do?' }).fill(words);
    await button(sheet(page), 'Create filter').click();
}

test('words: the idea, its detail, Ready now, the first question, the line over the camera, on the face, and Share', async ({ page }) => {
    test.slow(); // two filters made, from start to finish
    await open(page);
    const box = await sheet(page).boundingBox();
    expect(Math.round(box.height)).toBe(480);
    expect(Math.round(box.y + box.height)).toBe(844);
    await expect(sheet(page).getByText('3 tries left today')).toBeVisible();
    await expect(button(sheet(page), 'Create filter')).toBeDisabled();
    await shot(page, 'sheet');
    // The camera above the sheet still takes taps.
    expect(await page.evaluate(() => Boolean(document.elementFromPoint(195, 150)?.closest('.live-camera-stage')))).toBe(true);

    await button(sheet(page), 'Moon moths').click();
    const idea = sheet(page).getByRole('textbox', { name: 'What should your filter do?' });
    await expect(idea).toHaveValue('Moon moths');
    await expect(sheet(page).getByText('10/240')).toBeVisible();
    await button(sheet(page), 'Optional detail').click();
    await expect(sheet(page).getByRole('textbox', { name: 'Optional detail' })).toHaveValue('Open your mouth to spread the wings.');
    await shot(page, 'sheet-idea');
    // The camera sits in the chat's own form: Enter in the field sends nothing there.
    await page.evaluate(() => document.addEventListener('submit', () => { fm.submitted = true; }, true));
    await sheet(page).getByRole('textbox', { name: 'Optional detail' }).press('Enter');
    expect(await page.evaluate(() => fm.submitted)).toBeUndefined();
    await idea.click();
    await expect.poll(async () => Math.round((await sheet(page).boundingBox()).height)).toBe(832);
    await idea.fill('x'.repeat(300));
    await expect(sheet(page).getByText('240/240')).toBeVisible();
    await idea.fill('Moon moths');
    await shot(page, 'sheet-typing');
    // The camera's own X isn't over the tall sheet's Close.
    await expect(page.locator('.chat-media-form > header button').first()).toBeHidden();

    await button(sheet(page), 'Create filter').click();
    const ready = page.getByRole('dialog', { name: 'Ready now' });
    await expect(ready.getByText('Someone already made this')).toBeVisible();
    await expect(ready.getByText('412 wears')).toBeVisible();
    await shot(page, 'ready-now');
    await button(ready, 'Keep making mine').click();
    const question = page.getByRole('dialog', { name: 'Make your filter?' });
    await expect(question.getByText('Valid designs and draws your filter from your idea.')).toBeVisible();
    await expect(question.getByText('Your live camera stays on your phone.')).toBeVisible();
    // As tall as what it says: no gap above the button beyond the rows' own.
    const [note, tries] = await Promise.all([question.getByText('Your live camera stays on your phone.').boundingBox(), question.getByText('Valid designs and draws your filter from your idea.').boundingBox()]);
    expect(note.y - (tries.y + tries.height)).toBeLessThan(24);
    await shot(page, 'first-question');
    await button(question, 'Create filter').click();

    await expect(sheet(page)).toBeHidden();
    await expect(bar(page).getByText('Making your filter…')).toBeVisible();
    await shot(page, 'making-bar');
    await expect(bar(page).getByText('Your filter is ready')).toBeVisible();
    await shot(page, 'ready-bar');
    await onFace(page);
    await shot(page, 'take-a-pic');
    expect(await calls(page, 'create')).toEqual([expect.objectContaining({ prompt: 'Moon moths. Open your mouth to spread the wings.', picture: false, cutout: false })]);
    expect(await calls(page, 'recordTryOn')).toEqual([{ jobId: expect.any(String), durationMs: expect.any(Number) }]);
    expect(await page.evaluate(() => [fm.said.made.length, fm.filters.worn.name === fm.said.made[0], localStorage.getItem('valid:filters.making.demo-maker')])).toEqual([1, true, null]);

    await button(bar(page), 'Share').click();
    const share = page.getByRole('dialog', { name: 'Share filter' }), explore = share.getByRole('switch', { name: 'Show in Explore' });
    // In Explore from the start; its maker can take it out.
    await expect(explore).toHaveAttribute('aria-checked', 'true');
    await expect(share.getByText('0 wears · 0 posts')).toBeVisible();
    await expect(page.locator('.maker-share-name')).toHaveText('Moon Moths Open');
    await shot(page, 'share');
    await explore.click();
    await expect(explore).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => calls(page, 'unshare')).toHaveLength(1);
    await explore.click();
    await expect(explore).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => calls(page, 'shareToExplore')).toHaveLength(1);
    await button(share, 'Close').click();

    // Another: a clean sheet, and no first question any more.
    await button(bar(page), 'Make another').click();
    await expect(idea).toHaveValue('');
    await expect(sheet(page).getByText('2 tries left today')).toBeVisible();
    await expect(bar(page)).toBeHidden();
    await create(page);
    await button(ready, 'Keep making mine').click();
    await expect(bar(page).getByText('Making your filter…')).toBeVisible();
    await expect(question).toBeHidden();
});

test('Ready now: Wear it puts that one on, counts the wear and spends no try', async ({ page }) => {
    await open(page);
    await create(page);
    const ready = page.getByRole('dialog', { name: 'Ready now' });
    await button(ready, 'Wear it, Space cat').click();
    await expect(sheet(page)).toBeHidden();
    expect(await page.evaluate(() => fm.filters.worn.name)).toBe('Space cat');
    await expect.poll(() => calls(page, 'countWear')).toHaveLength(1);
    expect(await calls(page, 'create')).toEqual([]);
    // Closed instead: back to the idea. The same words then go straight on.
    await page.evaluate(() => { fm.open(); });
    await create(page, 'Paper planes');
    await expect(ready).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(ready).toBeHidden();
    await expect(sheet(page).getByRole('textbox', { name: 'What should your filter do?' })).toHaveValue('Paper planes');
    await button(sheet(page), 'Create filter').click();
    await expect(page.getByRole('dialog', { name: 'Make your filter?' })).toBeVisible();
    expect(await calls(page, 'matches')).toHaveLength(2);
});

test('a picture: chosen, cropped, checked, and made from exactly what was cropped', async ({ page }) => {
    await open(page, '&filterlook=slow');
    const chooser = page.waitForEvent('filechooser');
    await button(sheet(page), 'Use a photo').click();
    await (await chooser).setFiles({ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a picture') });
    await expect(sheet(page).getByText('That picture couldn’t open. Choose another.')).toBeVisible();
    await shot(page, 'picture-not-opened');
    await button(sheet(page), 'Use example picture').click();
    await expect(sheet(page).getByRole('heading', { name: 'Use your picture?' })).toBeVisible();
    await expect(sheet(page).getByText('That picture couldn’t open. Choose another.')).toBeHidden();
    await expect(sheet(page).getByRole('textbox', { name: 'Add words, like cat ears or glitter' })).toBeVisible();
    await shot(page, 'picture-card');

    await button(sheet(page), 'Edit crop').click();
    const crop = page.getByRole('dialog', { name: 'Crop your picture' }), canvas = crop.getByRole('img', { name: 'Reference crop' });
    const pixels = () => canvas.evaluate((node) => { const { data } = node.getContext('2d').getImageData(0, 0, node.width, node.height); let sum = 0; for (let i = 0; i < data.length; i += 4001) sum = (sum * 31 + data[i]) % 1e9; return sum; });
    const first = await pixels();
    await shot(page, 'crop');
    await button(crop, 'Zoom in').click();
    await button(crop, 'Move picture left').click();
    const second = await pixels();
    expect(second).not.toBe(first);
    const area = await canvas.boundingBox();
    await page.mouse.move(area.x + 100, area.y + 100);
    await page.mouse.down();
    await page.mouse.move(area.x + 160, area.y + 110, { steps: 4 });
    await page.mouse.up();
    expect(await pixels()).not.toBe(second);
    await button(crop, 'Use this crop').click();
    await expect(crop).toBeHidden();

    await button(sheet(page), 'Turn into a filter').click();
    await expect(sheet(page).getByText('Checking your picture…')).toBeVisible();
    await shot(page, 'picture-checking');
    await button(sheet(page), 'Cancel').click();
    await expect(button(sheet(page), 'Turn into a filter')).toBeVisible();
    await page.evaluate(() => { fm.server.look = 'wear'; });
    await button(sheet(page), 'Turn into a filter').click();
    await onFace(page);
    expect(await calls(page, 'create')).toEqual([expect.objectContaining({ prompt: '', picture: true, cutout: true, kind: 'wear' })]);
    expect(await calls(page, 'matches')).toEqual([]);
});

test('a picture that can only give its colors, and one with nothing known about it', async ({ page }) => {
    await open(page, '&filterlook=person');
    await button(sheet(page), 'Use example picture').click();
    await button(sheet(page), 'Turn into a filter').click();
    await expect(sheet(page).getByRole('heading', { name: 'We can only use its colors' })).toBeVisible();
    await shot(page, 'picture-person');
    await button(sheet(page), 'Make a filter from its colors').click();
    await onFace(page);
    await page.evaluate(() => { fm.server.look = 'refused'; });
    await button(bar(page), 'Make another').click();
    await button(sheet(page), 'Use example picture').click();
    await button(sheet(page), 'Turn into a filter').click();
    await expect(sheet(page).getByRole('heading', { name: 'We can\'t use that picture' })).toBeVisible();
    await shot(page, 'picture-refused');
    await button(sheet(page), 'Make a filter from its colors').click();
    await onFace(page);
    await page.evaluate(() => { fm.server.look = 'none'; });
    await button(bar(page), 'Make another').click();
    await button(sheet(page), 'Use example picture').click();
    await button(sheet(page), 'Turn into a filter').click();
    await expect(bar(page).getByText('Making your filter…')).toBeVisible();
    await expect.poll(async () => (await calls(page, 'create')).map(({ picture, cutout, kind }) => [picture, cutout, kind])).toEqual([[true, false, null], [true, false, null], [true, true, null]]);
});

test('its colors alone ask the first question about the crop; × takes the picture away', async ({ page }) => {
    await open(page);
    await button(sheet(page), 'Use example picture').click();
    await button(sheet(page), 'Use its colors').click();
    const question = page.getByRole('dialog', { name: 'Make your filter?' });
    await expect(question.getByText('Valid receives the square crop you choose. Valid designs and draws your filter from the colors in your crop. Your photo stays with Valid.')).toBeVisible();
    await button(question, 'Go back').click();
    await button(sheet(page), 'Remove picture').click();
    await expect(button(sheet(page), 'Use a photo')).toBeVisible();
    expect(await calls(page, 'create')).toEqual([]);
});

test('no tries left: said before a tap, then God Mode, and nothing is sent', async ({ page }) => {
    await confirmed(page);
    await open(page, '&filtertries=0&filtermatch=0');
    await expect(sheet(page).getByText('You\'ve used today\'s 3 tries.')).toBeVisible();
    await create(page);
    await expect.poll(() => page.evaluate(() => fm.said.upgrades)).toEqual([{ message: 'You\'ve used today\'s 3 tries.', detail: 'Tries reset at midnight Pacific.', freeTries: 3 }]);
    await shot(page, 'no-tries');
    await button(sheet(page), 'Use example picture').click();
    await button(sheet(page), 'Turn into a filter').click();
    await expect.poll(() => page.evaluate(() => fm.said.upgrades.length)).toBe(2);
    await shot(page, 'no-tries-picture');
    expect(await calls(page, 'pictureLook')).toEqual([]);
    expect(await calls(page, 'create')).toEqual([]);
});

test('no tries left with God Mode: come back tomorrow', async ({ page }) => {
    await confirmed(page);
    await open(page, '&filtertries=0&filtergod=1&filtermatch=0');
    await expect(sheet(page).getByText('You\'ve used today\'s 25 tries. Come back tomorrow.')).toBeVisible();
    await create(page);
    const limit = page.getByRole('dialog', { name: 'You\'ve used today\'s 25 tries.' });
    await expect(limit.getByText('Tries reset at midnight Pacific.')).toBeVisible();
    await shot(page, 'limit');
    await button(limit, 'Done').click();
    await expect(limit).toBeHidden();
    await expect(sheet(page)).toBeVisible();
});

const refusals = [
    { job: 'refused', title: 'Give it a new twist', line: 'That filter isn\'t available. Try different words.', buttons: ['Edit my idea', 'Try Tiny crown', 'Back to camera'] },
    { job: 'failed', title: 'Your filter didn’t finish', line: 'Your idea is still here, and you have your try back.', buttons: ['Try again', 'Edit idea', 'Back to camera'] },
    { job: 'undrawable', title: 'Your filter didn’t finish', line: 'That filter couldn\'t be created.', buttons: ['Try again', 'Edit idea', 'Back to camera'] },
    { job: 'cannotdraw', title: 'We couldn\'t make that filter', buttons: ['Edit my idea', 'Try Tiny crown', 'Back to camera'] },
    { job: 'picture', picture: true, title: 'We can\'t use that picture', line: 'We couldn\'t put what\'s in your picture in a filter. You can still make one from its colors.', buttons: ['Make a filter from its colors', 'Back to camera'] },
    { job: 'person', picture: true, title: 'We can only use its colors', line: /We can't put real people in filters\./, buttons: ['Make a filter from its colors', 'Back to camera'] },
];
for (const { job, picture, title, line, buttons } of refusals) {
    test(`a job that ends "${job}" says so by itself, with its own ways on`, async ({ page }) => {
        await confirmed(page);
        await open(page, `&filterjob=${job}&filtermatch=0`);
        if (picture) {
            await button(sheet(page), 'Use example picture').click();
            await button(sheet(page), 'Turn into a filter').click();
        } else await create(page);
        await expect(bar(page).getByText('Making your filter…')).toBeVisible();
        await expect(sheet(page).getByRole('heading', { name: title })).toBeVisible();
        if (line) await expect(sheet(page).getByText(line)).toBeVisible();
        expect(await sheet(page).locator('.maker-choices button').allTextContents()).toEqual(buttons);
        await shot(page, `job-${job}`);
        expect(await page.evaluate(() => fm.filters.wears)).toEqual([]);
        await button(sheet(page), 'Back to camera').click();
        await expect(sheet(page)).toBeHidden();
        // Its way back stays over the camera.
        await button(bar(page), 'Try again').click();
        await expect(sheet(page).getByRole('heading', { name: title })).toBeVisible();
        await page.evaluate(() => { fm.server.outcome = 'ready'; });
        await button(sheet(page), buttons[0]).click();
        if (['refused', 'cannotdraw'].includes(job)) {
            await expect(sheet(page).getByRole('textbox', { name: 'What should your filter do?' })).toHaveValue('Neon cat ears');
            await expect(bar(page)).toBeHidden();
            return;
        }
        await onFace(page);
        const [before, after] = await calls(page, 'create');
        expect(after.requestId).not.toBe(before.requestId);
        expect(after.cutout).toBe(false);
    });
}

test('words the server refuses at once', async ({ page }) => {
    await confirmed(page);
    await open(page, '&filtermatch=0');
    await create(page, 'blood');
    await expect(sheet(page).getByRole('heading', { name: 'Give it a new twist' })).toBeVisible();
    await button(sheet(page), 'Edit my idea').click();
    await expect(sheet(page).getByRole('textbox', { name: 'What should your filter do?' })).toHaveValue('blood');
    await expect(sheet(page).getByText('3 tries left today')).toBeVisible();
});

test('its stages, and stopping it: the question first, from the line and from the sheet', async ({ page }) => {
    await confirmed(page);
    await open(page, '&filterjob=pieces&filtermatch=0');
    await aged(page, 0);
    await create(page);
    await expect(bar(page).getByText('Making your filter…')).toBeVisible();
    await button(bar(page), 'Stop making filter').click();
    const question = page.getByRole('dialog', { name: 'Stop making this filter?' });
    await expect(question.getByText('It won\'t be saved.')).toBeVisible();
    await expect(question.getByRole('button')).toHaveText(['Keep making', 'Stop']);
    await shot(page, 'stop');
    await button(question, 'Keep making').click();
    await expect(bar(page).getByText('Making your filter…')).toBeVisible();
    expect(await calls(page, 'cancelJob')).toEqual([]);

    // Make a Filter again while it is on its way: its screen, never a second one.
    await page.evaluate(() => { fm.open(); });
    await expect(sheet(page).getByRole('heading', { name: 'Sketching your filter' })).toBeVisible();
    await expect(sheet(page).getByText('Keep using your camera while we sketch your idea.')).toBeVisible();
    // Its circle in the lens row: the idea's name, the colors it will have, and the line's progress.
    expect(await page.evaluate(() => fm.filters.circles.at(-1))).toEqual({ progress: 0.12, name: 'Neon cat ears', thumbnail: null, colors: ['#F3B38B', '#9C5A2A'] });
    await shot(page, 'job-sketching');
    await aged(page, 3_000);
    await expect(sheet(page).getByRole('heading', { name: 'The glow is on' })).toBeVisible({ timeout: 10_000 });
    await expect(sheet(page).getByText('0/2')).toBeVisible();
    expect(await page.evaluate(() => fm.filters.circles.at(-1).progress)).toBe(0.5);
    await shot(page, 'job-glow');
    await aged(page, 6_000);
    await expect(sheet(page).getByRole('heading', { name: 'The first piece is on' })).toBeVisible({ timeout: 10_000 });
    await shot(page, 'job-pieces');
    await button(sheet(page), 'Stop making').click();
    await button(question, 'Stop').click();
    await expect(sheet(page).getByRole('textbox', { name: 'What should your filter do?' })).toHaveValue('Neon cat ears');
    expect(await page.evaluate(() => fm.filters.circles.at(-1))).toBe(null);
    await expect(sheet(page).getByText('3 tries left today')).toBeVisible();
    expect(await calls(page, 'cancelJob')).toHaveLength(1);
    await button(sheet(page), 'Close').click();
    await expect(sheet(page)).toBeHidden();
    await expect(bar(page).locator('*')).toHaveCount(0);
});

test('reloaded while it is made: picked up again under the same request, one try spent', async ({ page }) => {
    await confirmed(page);
    await open(page, '&filterjob=slow&filtermatch=0');
    await create(page);
    await expect(bar(page).getByText('Making your filter…')).toBeVisible();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('valid:filters.making.demo-maker'))?.jobId)).toBeTruthy();
    const before = await page.evaluate(() => JSON.parse(localStorage.getItem('valid:filters.making.demo-maker')));
    await camera(page, '&filterjob=slow&filtermatch=0');
    await page.evaluate(() => fm.resume());
    await expect(bar(page).getByText('Making your filter…')).toBeVisible();
    await page.evaluate(() => { fm.open(); });
    await expect(sheet(page).getByRole('heading', { name: 'Sketching your filter' })).toBeVisible();
    await expect(sheet(page)).toBeHidden({ timeout: 15_000 });
    await onFace(page);
    expect(await calls(page, 'create')).toEqual([]);
    expect(await calls(page, 'recordTryOn')).toEqual([{ jobId: before.jobId, durationMs: expect.any(Number) }]);
    expect(await page.evaluate(() => fm.server.remaining)).toBe(2);
    // The first photo ends the prompt.
    await page.evaluate(() => fm.create.tookPicture());
    await expect(bar(page).locator('*')).toHaveCount(0);
});

test('a start whose answer was lost: Can\'t connect, then Retry asks for the same one', async ({ page }) => {
    await confirmed(page);
    await open(page, '&filterlost=1&filtermatch=0');
    await create(page);
    await expect(bar(page).getByText('Can\'t connect')).toBeVisible();
    await shot(page, 'cant-connect-bar');
    await page.evaluate(() => { fm.open(); });
    await expect(sheet(page).getByText('Check your connection, then retry.')).toBeVisible();
    await shot(page, 'job-cant-connect');
    await button(sheet(page), 'Retry').click();
    await onFace(page);
    const [first, second] = await calls(page, 'create');
    expect(second.requestId).toBe(first.requestId);
    expect(await page.evaluate(() => fm.server.remaining)).toBe(2);
});

test('signed out: the line, the sheet and what was kept are gone', async ({ page }) => {
    await confirmed(page);
    await open(page, '&filterjob=stuck&filtermatch=0');
    await create(page);
    await expect(bar(page).getByText('Making your filter…')).toBeVisible();
    await page.evaluate(() => { fm.open(); });
    await expect(sheet(page)).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('valid:signed-out')));
    await expect(sheet(page)).toBeHidden();
    await expect(bar(page)).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('valid:filters.making.demo-maker'))).toBeNull();
    // Another account in the same browser finds nothing of it.
    await maker(page, { user: 'someone-else' });
    await page.evaluate(() => { fm.open(); });
    await expect(sheet(page).getByRole('textbox', { name: 'What should your filter do?' })).toHaveValue('');
});

test('made, but it can\'t be put on: Retry', async ({ page }) => {
    await confirmed(page);
    await open(page, '&filtermatch=0');
    await page.evaluate(() => { fm.filters.refuses = true; });
    await create(page);
    await expect(sheet(page).getByText('Couldn\'t load your filter.')).toBeVisible();
    await shot(page, 'not-worn');
    await page.evaluate(() => { fm.filters.refuses = false; });
    await button(sheet(page), 'Retry').click();
    await expect(sheet(page)).toBeHidden();
    await expect(bar(page).getByText('Your filter is ready')).toBeVisible();
    expect(await calls(page, 'create')).toHaveLength(1);
});

test('Escape and Back close the top sheet only: never the camera or the chat', async ({ page }) => {
    await open(page, '&filtermatch=0');
    await create(page);
    const question = page.getByRole('dialog', { name: 'Make your filter?' });
    await expect(question).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(question).toBeHidden();
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator('[data-chat-camera] video')).toBeVisible();
    await page.evaluate(() => { fm.open(); });
    await expect(sheet(page)).toBeVisible();
    await button(sheet(page), 'Create filter').click();
    await expect(question).toBeVisible();
    await page.goBack();
    await expect(question).toBeHidden();
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator('[data-chat-camera] video')).toBeVisible();
    expect(await page.evaluate(() => history.state?.sheet ?? null)).toBeNull();
    // By the button too, and the keyboard reaches everything in order.
    await page.evaluate(() => { fm.open(); });
    await expect(sheet(page).getByRole('heading', { name: 'Make a Filter' })).toBeFocused();
    const order = [];
    for (let i = 0; i < 7; i++) {
        await page.keyboard.press('Tab');
        order.push(await page.evaluate(() => document.activeElement.getAttribute('aria-label') || document.activeElement.textContent));
    }
    expect(order).toEqual(['Use a photo', 'Use example picture', 'Moon moths', 'Tiny crown', 'Heart shades', 'What should your filter do?', 'Optional detail']);
    await button(sheet(page), 'Close').click();
    await expect(sheet(page)).toBeHidden();
    await expect.poll(() => page.evaluate(() => history.state?.sheet ?? null)).toBeNull();
});

test('Tiny crown goes on at once, no try', async ({ page }) => {
    await open(page);
    await button(sheet(page), 'Tiny crown').click();
    await expect(sheet(page)).toBeHidden();
    await expect(page.locator('[data-chat-camera]').getByRole('button', { name: 'Crown', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(await calls(page, 'create')).toEqual([]);
});

test('your own filter: its name, Explore, and deleting it, each with its words', async ({ page }) => {
    await camera(page, '&filterfail=remove');
    await page.evaluate(async () => {
        const [first] = await fm.context.api.mine();
        fm.own = first;
        fm.menu = () => fm.open({ worn: fm.own, onChanged: (filter) => { fm.own = filter; }, onDeleted: () => { fm.deleted = true; } });
        fm.menu();
    });
    const menu = page.getByRole('dialog', { name: 'Candy horns' });
    await expect(menu.getByRole('button')).toHaveText(['Wear it', 'Share filter', 'Rename', 'Show in Explore', 'Delete filter', 'Cancel']);
    await shot(page, 'own-menu');
    await button(menu, 'Rename').click();
    const rename = page.getByRole('dialog', { name: 'Rename filter' });
    await shot(page, 'rename');
    await rename.getByRole('textbox', { name: 'Filter name' }).fill('Sour horns');
    await button(rename, 'Save name').click();
    await expect(rename).toBeHidden();
    await page.evaluate(() => fm.menu());
    await button(page.getByRole('dialog', { name: 'Sour horns' }), 'Delete filter').click();
    const question = page.getByRole('dialog', { name: 'Delete this filter?' });
    await expect(question.getByText('It will be removed from your camera.')).toBeVisible();
    await shot(page, 'delete');
    await button(question, 'Delete filter').click();
    const problem = page.getByRole('dialog', { name: 'Something went wrong' });
    await expect(problem.getByText('Couldn\'t delete the filter. Try again.')).toBeVisible();
    await button(problem, 'Cancel').click();
    await page.evaluate(() => { delete fm.server.fail.remove; fm.menu(); });
    await button(page.getByRole('dialog', { name: 'Sour horns' }), 'Delete filter').click();
    await button(question, 'Delete filter').click();
    await expect.poll(() => page.evaluate(() => fm.deleted)).toBe(true);
});

test('through the chat camera\'s own way in: made, picked up, shared with its Explore switch, and held', async ({ page }) => {
    await confirmed(page);
    await camera(page, '&filterjob=pieces&filtermatch=0');
    await page.evaluate(async () => {
        const { createCameraFilters } = await import('/app/filters/index.js');
        const chatAPI = { user: { id: fm.context.userId }, chats: async () => [], conversations: async () => ({ items: [] }) };
        window.mine = createCameraFilters({
            host: fm.context.host, camera: () => fm.context.camera, api: chatAPI, userId: () => fm.context.userId, demoMode: true,
            getConfig: () => ({ enable_web_make_a_filter: true, camera_filter_create_enabled: true, camera_filter_directory_enabled: true }),
            toast: fm.context.toast, haptic: fm.context.haptic, isOpen: () => true,
        });
        mine.explore();
    });
    // Explore's own styles are on the page too, and change nothing here.
    const explore = page.getByRole('dialog', { name: 'Explore' });
    await expect(explore).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(explore).toBeHidden();
    await aged(page, 0);
    await page.evaluate(() => { mine.make(); });
    await expect(sheet(page)).toBeVisible();
    await settled(page);
    expect(Math.round((await sheet(page).boundingBox()).height)).toBe(480);
    await create(page);
    await expect(bar(page).getByText('Making your filter…')).toBeVisible();
    await button(bar(page), 'Stop making filter').click();
    const stop = page.getByRole('dialog', { name: 'Stop making this filter?' });
    await expect(stop).toBeVisible();
    await button(stop, 'Keep making').click();
    await aged(page, 12_000);
    await onFace(page);
    await button(bar(page), 'Share').click();
    const share = page.getByRole('dialog', { name: 'Send to friends' });
    await expect(share).toBeVisible();
    await expect(share.getByRole('switch', { name: 'Show in Explore' })).toHaveAttribute('aria-checked', 'true');
    await shot(page, 'share-with-friends');
    await page.keyboard.press('Escape');
    await expect(share).toBeHidden();
    await page.evaluate(() => { mine.captured(); });
    await expect(bar(page).getByText('Take a pic with it')).toBeHidden();
    await page.evaluate(() => { mine.held(fm.filters.worn); });
    const menu = page.getByRole('dialog', { name: 'Neon Cat Ears' });
    // Held: Explore is a line of the menu, so its share has no switch.
    await expect(menu.getByRole('button', { name: 'Hide from Explore' })).toBeVisible();
    await button(menu, 'Share filter').click();
    await expect(share).toBeVisible();
    await expect(share.getByRole('switch')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(share).toBeHidden();
    await page.evaluate(() => { mine.held(fm.filters.worn); });
    await expect(menu.getByRole('button', { name: 'Rename' })).toBeVisible();
    await button(menu, 'Rename').click();
    await expect(page.getByRole('dialog', { name: 'Rename filter' })).toBeVisible();
    await shot(page, 'rename-after-explore');
});

test('the camera\'s own tile and lens row: a circle while it is made, gone once it is on', async ({ page }) => {
    await camera(page, '&filterjob=pieces&filterlook=sticker&filtermatch=0');
    const row = page.locator('.lens-carousel'), circle = row.locator('[data-lens-making]');
    await aged(page, 3_000);
    await button(row, 'Make a Filter').click();
    await button(sheet(page), 'Use example picture').click();
    await button(sheet(page), 'Turn into a filter').click();
    await expect(bar(page).getByText('Making your filter…')).toBeVisible();
    await expect(circle).toHaveAccessibleName('Photo idea');
    await expect(circle.locator('img')).toBeVisible();
    await expect(circle.locator('.lens-making-ring circle').last()).toHaveAttribute('stroke-dasharray', '0.5 2');
    await shot(page, 'making-circle');
    await aged(page, 12_000);
    await onFace(page);
    await expect(circle).toHaveCount(0);
    await shot(page, 'made-in-row');
});

test('dark', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('valid:appearance', 'dark'));
    await open(page, '&filterjob=pieces');
    await shot(page, 'dark-sheet');
    await button(sheet(page), 'Use example picture').click();
    await expect(sheet(page).getByRole('heading', { name: 'Use your picture?' })).toBeVisible();
    await shot(page, 'dark-picture-card');
    await button(sheet(page), 'Edit crop').click();
    await expect(page.getByRole('dialog', { name: 'Crop your picture' })).toBeVisible();
    await shot(page, 'dark-crop');
    await page.keyboard.press('Escape');
    await button(sheet(page), 'Remove picture').click();
    await aged(page, 3_000);
    await create(page);
    const ready = page.getByRole('dialog', { name: 'Ready now' });
    await expect(ready).toBeVisible();
    await shot(page, 'dark-ready-now');
    await button(ready, 'Keep making mine').click();
    await expect(page.getByRole('dialog', { name: 'Make your filter?' })).toBeVisible();
    await shot(page, 'dark-first-question');
    await button(page.getByRole('dialog', { name: 'Make your filter?' }), 'Create filter').click();
    await expect(bar(page).getByText('Making your filter…')).toBeVisible();
    await button(bar(page), 'Stop making filter').click();
    await expect(page.getByRole('dialog', { name: 'Stop making this filter?' })).toBeVisible();
    await shot(page, 'dark-stop');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { fm.open(); });
    await expect(sheet(page).getByRole('heading', { name: 'The glow is on' })).toBeVisible({ timeout: 10_000 });
    await shot(page, 'dark-job');
});
