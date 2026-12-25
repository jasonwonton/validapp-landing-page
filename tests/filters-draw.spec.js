import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

// Filters people make, drawn on the camera: the demo's own drawings on the
// lenses' fixture photo, through the real face model and the real renderer.
const fakeCamera = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
const SHOTS = 'artifacts/filters-draw';
const DEMO = { blush: 1, cat: 2, horns: 3, golden: 4, stars: 5 };

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, launchOptions: async ({ browserName }, use) => use(browserName === 'chromium' ? { args: fakeCamera } : {}) });
test.beforeEach(({ browserName }) => { test.skip(browserName !== 'chromium', 'Chrome only.'); });

/** In the page: window.bench, with the fixture's real face points and a still that stands in for the camera. */
async function bench(page) {
    await page.goto('/app/?demo=1&signin=1&filters=1');
    await page.evaluate(async () => {
        const { FACE_TRACKER_URL } = await import('/app/lenses/face-tracker-asset.js');
        const { createLensEngine } = await import('/app/lenses/engine.js');
        const { demoFiltersAPI } = await import('/app/filters/demo.js');
        const { lensFor, parseSavedFilter } = await import('/app/filters/model.js');
        const image = new Image(); image.src = '/tests/fixtures/lenses/solo.jpg'; await image.decode();
        const still = document.createElement('canvas');
        still.width = still.videoWidth = 720; still.height = still.videoHeight = 960;
        still.getContext('2d').drawImage(image, 0, 0, 720, 960);
        let clock = 0; Object.defineProperty(still, 'currentTime', { get: () => clock += .05 });
        const worker = new Worker(FACE_TRACKER_URL);
        const next = () => new Promise(resolve => { worker.onmessage = event => resolve(event.data); });
        worker.postMessage({ type: 'init' }); await next();
        let look = null;
        for (let i = 0; i < 4; i++) {
            const picture = await createImageBitmap(still, { resizeWidth: 240, resizeHeight: 320 });
            worker.postMessage({ type: 'frame', image: picture, timestamp: 100 + i * 50 }, [picture]);
            look = await next();
        }
        worker.terminate();
        demoFiltersAPI();
        const filter = n => parseSavedFilter(window.__demoFilters.rows.find(row => row.filter.id.endsWith(String(n).padStart(12, '0'))).filter);
        const points = look.faces[0].points, at = (index, mirrored) => ({ x: (mirrored ? 1 - points[index * 2] : points[index * 2]) * 720, y: points[index * 2 + 1] * 960 });
        const plain = mirrored => {
            const canvas = document.createElement('canvas'); canvas.width = 720; canvas.height = 960;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (mirrored) { ctx.translate(720, 0); ctx.scale(-1, 1); }
            ctx.drawImage(still, 0, 0); ctx.setTransform(1, 0, 0, 1, 0, 0);
            return ctx;
        };
        async function draw(value, { mirrored = false, preview = false, faces = look.faces } = {}) {
            const engine = createLensEngine({ video: still });
            await engine.ready;
            const worn = await engine.wear(lensFor(value));
            for (let i = 0; i < 6; i++) engine.observe({ ...look, faces }, 1000 + i * 50);
            const ctx = plain(mirrored);
            const drew = engine.render(ctx, 720, 960, { mirrored, timestamp: 1250, analyze: preview });
            const covers = engine.covers;
            engine.destroy();
            return { ctx, worn, drew, covers };
        }
        /** How much a square changed, 0 to 255. */
        function change(ctx, mirrored, { x, y }, side = 16) {
            const read = from => from.getImageData(Math.round(x - side / 2), Math.round(y - side / 2), side, side).data;
            const a = read(plain(mirrored)), b = read(ctx);
            let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
            return sum / (a.length * .75);
        }
        window.bench = { look, filter, at, draw, change, plain, still };
    });
}

for (const mirrored of [false, true]) test(`the demo's five filters land where they belong, ${mirrored ? 'mirrored' : 'as the camera sees it'}`, async ({ page }) => {
    await bench(page);
    const result = await page.evaluate(async ({ demo, mirrored }) => {
        const { at, change, draw, filter } = window.bench, p = index => at(index, mirrored), mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        // The person's own right and left; iris centres, cheeks, lips, the middle of the forehead, a corner.
        const spots = { rightEye: p(468), leftEye: p(473), rightCheek: p(50), leftCheek: p(280), lips: mid(p(17), p(14)), nose: p(4), forehead: p(151), corner: { x: 40, y: 60 } };
        // Any filter that draws the whole picture sharpens it a little, eyes too: what is left over that is its own.
        const bare = (await draw({ ...filter(demo.golden), recipe: { ...filter(demo.golden).recipe, saturation: 1.0001, contrast: 1, brightness: 0, bloom_intensity: 0, vignette_intensity: 0, wash_opacity: 0 } }, { mirrored })).ctx;
        const over = (ctx, { x, y }, side = 8) => {
            const read = from => from.getImageData(Math.round(x - side / 2), Math.round(y - side / 2), side, side).data, a = read(bare), b = read(ctx);
            return a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / (a.length * .75);
        };
        const out = { shots: {}, bareEye: change(bare, mirrored, spots.leftEye, 8) };
        for (const [name, n] of Object.entries(demo)) {
            const { ctx, worn, drew } = await draw(filter(n), { mirrored }), preview = await draw(filter(n), { mirrored, preview: true });
            out[name] = { worn, drew, covers: preview.covers, ...Object.fromEntries(Object.entries(spots).map(([spot, where]) => [spot, /Eye$/.test(spot) ? over(ctx, where) : change(ctx, mirrored, where)])) };
            // The preview, over the camera, and the photo are the same picture.
            const a = ctx.getImageData(0, 0, 720, 960).data, b = preview.ctx.getImageData(0, 0, 720, 960).data;
            let apart = 0; for (let i = 0; i < a.length; i += 4) apart += Math.abs(a[i] - b[i]);
            out[name].apart = apart / (a.length / 4);
            out.shots[name] = ctx.canvas.toDataURL('image/jpeg', .85);
        }
        // The big butterfly is by the brow on the picture's right, in a mirror too: a drawing is never flipped, as on the iPhone.
        const { ctx } = await draw(filter(demo.blush), { mirrored }), temples = [p(71), p(301)].sort((one, other) => one.x - other.x);
        out.butterfly = { left: change(ctx, mirrored, temples[0], 40), right: change(ctx, mirrored, temples[1], 40) };
        return out;
    }, { demo: DEMO, mirrored });
    mkdirSync(SHOTS, { recursive: true });
    for (const [name, url] of Object.entries(result.shots)) writeFileSync(`${SHOTS}/${name}${mirrored ? '-mirrored' : ''}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
    const { blush, cat, horns, golden, stars } = result;
    test.info().annotations.push({ type: 'change', description: JSON.stringify({ blush, cat, horns, golden, stars, butterfly: result.butterfly, bareEye: result.bareEye }) });
    for (const [name, one] of Object.entries({ blush, cat, horns, golden, stars })) {
        expect(one.worn, name).toBe(true); expect(one.drew, name).toBe(true);
        expect(one.apart, `${name}: photo like preview`).toBeLessThan(3);
    }
    // Makeup and a mask: on the skin, never on the eyes or the wall behind.
    for (const one of [blush, cat]) {
        expect(Math.min(one.rightCheek, one.leftCheek)).toBeGreaterThan(12);
        expect(Math.max(one.rightEye, one.leftEye)).toBeLessThan(4);
        expect(one.corner).toBeLessThan(2);
    }
    expect(cat.nose).toBeGreaterThan(25); expect(cat.forehead).toBeGreaterThan(25);
    expect(blush.lips).toBeGreaterThan(8);
    expect(result.butterfly.right).toBeGreaterThan(result.butterfly.left + 5);
    // Horns are only over the head; the picture itself is the camera's.
    expect(horns.covers).toBe(false); expect(horns.nose).toBe(0); expect(horns.corner).toBe(0);
    // Colours are everywhere.
    expect(golden.covers).toBe(true); expect(golden.corner).toBeGreaterThan(5); expect(golden.leftCheek).toBeGreaterThan(5);
    expect(stars.covers).toBe(false);
});

test('a filter that needs a face draws nothing without one, and one this browser cannot draw is not put on', async ({ page }) => {
    await bench(page);
    const result = await page.evaluate(async () => {
        const { createLensEngine } = await import('/app/lenses/engine.js');
        const { lensFor, parseSavedFilter, wearable } = await import('/app/filters/model.js');
        const { change, draw, filter, still } = window.bench;
        const empty = await draw(filter(1), { faces: [] });
        const engine = createLensEngine({ video: still }); await engine.ready;
        await engine.setLens('crown');
        const missing = await engine.wear(lensFor({ ...filter(1), id: 'f1000000-0000-4000-8000-000000000077', artURL: 'demo:nothing-here' }));
        const out = { empty: change(empty.ctx, false, { x: 360, y: 480 }, 300), missing, still: engine.selectedLens, row: engine.lenses.map(lens => lens.id).includes('made-f1000000-0000-4000-8000-000000000077') };
        out.hair = wearable(parseSavedFilter(window.__demoFilters.rows.find(row => row.filter.name === 'Blue hair').filter));
        engine.destroy();
        return out;
    });
    expect(result).toEqual({ empty: expect.any(Number), missing: false, still: 'crown', row: false, hair: false });
    expect(result.empty).toBeLessThan(2);
});

/** In the page: draws `value` live until the person is found (or `wait` ms), then answers with what changed at each spot, before and after. */
const live = (value, { photo = 'solo', wait = 15000, weak = false, reach = false } = {}) => `(async () => {
    const { createLensEngine } = await import('/app/lenses/engine.js');
    const { lensFor } = await import('/app/filters/model.js');
    const { change, filter, plain, still } = window.bench;
    if (${JSON.stringify(photo)} !== 'solo') { const image = new Image(); image.src = '/tests/fixtures/lenses/${photo}.jpg'; await image.decode(); for (const [i, x] of [71, 449].entries()) still.getContext('2d').drawImage(image, x, 210, 202, 540, i * 360, 0, 360, 960); }
    if (${weak}) Object.defineProperty(navigator, 'hardwareConcurrency', { configurable: true, value: 2 });
    const value = { ...filter(4), ...(${value})(filter) }, engine = createLensEngine({ video: still }); await engine.ready;
    const worn = await engine.wear(lensFor(value)), shots = [], start = performance.now();
    const shot = mirrored => { const ctx = plain(mirrored); engine.render(ctx, 720, 960, { mirrored, timestamp: performance.now() }); return ctx; };
    const first = worn ? shot(false) : null;
    let ctx = first, looked = 0;
    while (worn && performance.now() - start < ${wait}) { ctx = shot(false); await new Promise(resolve => setTimeout(resolve, 40)); if (change(ctx, false, { x: 40, y: 60 }) > 12 && ++looked > 30) break; if (${reach} && change(ctx, false, { x: 186, y: 400 }) > 12 && ++looked > 30) break; }
    const photo = plain(false); if (worn) engine.render(photo, 720, 960, { timestamp: performance.now(), analyze: false });
    const mirror = plain(true); if (worn) engine.render(mirror, 720, 960, { mirrored: true, timestamp: performance.now(), analyze: false });
    const spots = { corner: { x: 40, y: 60 }, besideNeck: { x: 130, y: 640 }, face: { x: 360, y: 520 }, chest: { x: 360, y: 900 }, one: { x: 180, y: 580 }, other: { x: 540, y: 560 }, between: { x: 400, y: 100 }, besideHead: { x: 186, y: 400 } };
    const read = (one, mirrored = false) => one && Object.fromEntries(Object.entries(spots).map(([name, { x, y }]) => [name, Math.round(change(one, mirrored, { x: mirrored ? 720 - x : x, y }) * 10) / 10]));
    const out = { worn, first: read(first), then: read(ctx), photo: read(photo), mirror: read(mirror, true), picture: photo.canvas.toDataURL('image/jpeg', .85) };
    engine.destroy();
    return out;
})()`;
const bareColours = `{ ...filter(4).recipe, saturation: 1, contrast: 1, brightness: 0, bloom_intensity: 0, vignette_intensity: 0, wash_opacity: 0 }`;
const backdrop = `filter => ({ id: 'f1000000-0000-4000-8000-000000000081', recipe: { ...${bareColours}, background_style: 'gradient', background_color: '#FF2F9A', background_secondary_color: '#22E0FF', background_opacity: 1 } })`;
const behind = `filter => ({ id: 'f1000000-0000-4000-8000-000000000082', artURL: 'demo:cat-face', recipe: { ...${bareColours}, asset_status: 'generated', asset_parts: [{ ...filter(3).recipe.asset_parts[0], anchor: 'screen', scale: 2, y_offset: 0, atlas_width: 1, rotation_mode: 'upright', occlusion_mode: 'behind_person' }] } })`;
const outline = `filter => ({ id: 'f1000000-0000-4000-8000-000000000083', recipe: { ...${bareColours}, saturation: 1.1, outline_enabled: true, outline_color: '#FFB15E', outline_width: 0.05 } })`;
const keep = (name, url) => { mkdirSync(SHOTS, { recursive: true }); writeFileSync(`${SHOTS}/${name}.jpg`, Buffer.from(url.split(',')[1], 'base64')); };

test('a coloured background and a part behind the person leave the person alone, in the photo and mirrored too', async ({ page }) => {
    test.setTimeout(90000);
    await bench(page);
    for (const [name, value] of Object.entries({ backdrop, behind })) {
        const { worn, first, then, photo, mirror, picture } = await page.evaluate(live(value));
        keep(name, picture);
        expect(worn, name).toBe(true);
        // Before anybody is found, the picture is the camera's.
        expect(first.corner, name).toBeLessThan(3);
        for (const one of [then, photo, mirror]) {
            expect(one.corner, name).toBeGreaterThan(12); expect(one.besideNeck, name).toBeGreaterThan(8);
            expect(one.face, name).toBeLessThan(6); expect(one.chest, name).toBeLessThan(6);
        }
    }
});

test('an outline is a band around the person, not on them and not far from them', async ({ page }) => {
    await bench(page);
    const { then, mirror, picture } = await page.evaluate(live(outline, { reach: true }));
    keep('outline', picture);
    for (const one of [then, mirror]) { expect(one.besideHead).toBeGreaterThan(12); expect(one.corner).toBeLessThan(6); expect(one.face).toBeLessThan(8); }
});

test('a blurred and a posterized background, and everything a filter can have at once', async ({ page }) => {
    test.setTimeout(90000);
    await bench(page);
    const styled = (style, more = '') => `filter => ({ id: 'f1000000-0000-4000-8000-000000000084', recipe: { ...${bareColours}, background_style: '${style}', posterize_levels: 4, background_color: '#FF2F9A', background_secondary_color: '#22E0FF', background_opacity: 1${more} } })`;
    const all = `filter => { const one = (${styled('soft_blur', ", saturation: 1.2, bloom_intensity: .3, vignette_intensity: .4, wash_opacity: .2, outline_enabled: true, outline_color: '#FFB15E', outline_width: .04, particle_kind: 'heart', particle_count: 5, particle_color: '#FF5577', particle_size: .03, particle_speed: 1")})(filter), art = filter(2); return { ...one, artURL: art.artURL, recipe: { ...one.recipe, asset_status: 'generated', asset_parts: art.recipe.asset_parts } }; }`;
    for (const [name, value] of Object.entries({ soft: styled('soft_blur'), posterized: styled('posterized'), all })) {
        const { worn, then, photo, mirror, picture } = await page.evaluate(live(value));
        keep(`backdrop-${name}`, picture);
        expect(worn, name).toBe(true);
        for (const one of [then, photo, mirror]) {
            expect(one.corner, name).toBeGreaterThan(12);
            if (name === 'all') expect(one.face, name).toBeGreaterThan(12); else { expect(one.face, name).toBeLessThan(6); expect(one.chest, name).toBeLessThan(6); }
        }
    }
});

test('two people are both in front of a background', async ({ page }) => {
    test.setTimeout(90000);
    await bench(page);
    const { then, picture } = await page.evaluate(live(backdrop, { photo: 'group' }));
    keep('backdrop-two', picture);
    expect(then.corner).toBeGreaterThan(12); expect(then.between).toBeGreaterThan(12);
    expect(then.one).toBeLessThan(6); expect(then.other).toBeLessThan(6);
});

test('a small phone shows the filter without its background, and not one that is mostly behind the person', async ({ page }) => {
    await bench(page);
    const plainOne = await page.evaluate(live(backdrop.replace('background_opacity: 1', 'background_opacity: 1, saturation: 1.1'), { wait: 1500, weak: true }));
    expect(plainOne.worn).toBe(true); expect(plainOne.then.corner).toBeLessThan(3);
    expect((await page.evaluate(live(behind, { wait: 500, weak: true }))).worn).toBe(false);
});

test('a photo keeps the mask that is on screen, also when the face was last seen a moment ago', async ({ page }) => {
    await bench(page);
    const shares = await page.evaluate(async () => {
        const { createLensEngine } = await import('/app/lenses/engine.js');
        const { lensFor } = await import('/app/filters/model.js');
        const { at, change, filter, look, plain, still } = window.bench;
        const engine = createLensEngine({ video: still }); await engine.ready;
        await engine.wear(lensFor(filter(2)));
        let now = 1000; const nose = at(4), out = [];
        for (let i = 0; i < 8; i++) { engine.observe(look, now); engine.render(plain(false), 720, 960, { timestamp: now }); now += 50; }
        // No answer from the tracker for a while, as on a busy phone.
        for (const wait of [150, 100, 100, 700]) {
            for (let i = 0; i < wait; i += 50) { now += 50; engine.render(plain(false), 720, 960, { timestamp: now }); }
            const screen = plain(false), photo = plain(false);
            engine.render(screen, 720, 960, { timestamp: now }); engine.render(photo, 720, 960, { timestamp: now + 5, analyze: false });
            out.push([change(screen, false, nose), change(photo, false, nose)]);
        }
        engine.destroy();
        return out;
    });
    for (const [screen, photo] of shares) expect(Math.abs(screen - photo)).toBeLessThan(2);
    expect(shares[1][1]).toBeGreaterThan(25);
    expect(shares.at(-1)[1]).toBeLessThan(4);
});

test('a phone that cannot keep up draws it smaller first, then takes it off, and does not try it again', async ({ page }) => {
    await bench(page);
    const result = await page.evaluate(async () => {
        const { createLensEngine } = await import('/app/lenses/engine.js');
        const { lensFor } = await import('/app/filters/model.js');
        const { filter, look, plain, still } = window.bench;
        const engine = createLensEngine({ video: still }); await engine.ready;
        const out = {}, lens = lensFor(filter(2)); let now = 1000;
        const frames = (count, gap) => { for (let i = 0; i < count; i++) engine.noteFrame(now += gap); };
        out.worn = await engine.wear(lens);
        engine.observe(look, now); engine.render(plain(false), 720, 960, { timestamp: now });
        frames(200, 33); out.fine = engine.selectedLens;
        frames(50, 70); out.smaller = engine.selectedLens;
        frames(50, 33); frames(50, 70); frames(50, 33); out.nowAndThen = engine.selectedLens;
        frames(100, 70); await new Promise(resolve => setTimeout(resolve, 50));
        out.after = engine.selectedLens; out.row = engine.madeLens; out.again = await engine.wear(lens);
        engine.destroy();
        return out;
    });
    const id = 'made-f1000000-0000-4000-8000-000000000002';
    expect(result).toEqual({ worn: true, fine: id, smaller: id, nowAndThen: id, after: 'original', row: null, again: false });
});

/** A Y4M of the fixture face, for Chromium's pretend camera. */
async function faceCamera(page, testInfo) {
    await page.goto('/app/?signin=1');
    const frame = Buffer.from(await page.evaluate(async () => {
        const image = new Image(); image.src = '/tests/fixtures/lenses/solo.jpg'; await image.decode();
        const width = 720, height = 960, canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0, width, height);
        const rgba = ctx.getImageData(0, 0, width, height).data, frame = new Uint8Array(width * height * 1.5);
        for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
            const i = (row * width + col) * 4, [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
            frame[row * width + col] = Math.round(.299 * r + .587 * g + .114 * b);
            if (row % 2 || col % 2) continue;
            const c = width * height + (row / 2) * (width / 2) + col / 2;
            frame[c] = Math.round(128 - .168736 * r - .331264 * g + .5 * b);
            frame[c + width * height / 4] = Math.round(128 + .5 * r - .418688 * g - .081312 * b);
        }
        let binary = ''; for (let i = 0; i < frame.length; i += 0x8000) binary += String.fromCharCode(...frame.subarray(i, i + 0x8000));
        return btoa(binary);
    }), 'base64');
    const file = testInfo.outputPath('solo.y4m');
    writeFileSync(file, Buffer.concat([Buffer.from('YUV4MPEG2 W720 H960 F15:1 Ip A1:1 C420jpeg\n'), Buffer.from('FRAME\n'), frame, Buffer.from('FRAME\n'), frame]));
    return file;
}
const stage = 'document.querySelector("[data-chat-camera] .live-camera-stage").cameraLenses';

test('the live camera: worn on the picture and the photo, in the row, held, shared and taken off', async ({ page, playwright }, testInfo) => {
    test.setTimeout(120000);
    const file = await faceCamera(page, testInfo);
    const browser = await playwright.chromium.launch({ channel: testInfo.project.use.channel || 'chromium', args: [...fakeCamera, `--use-file-for-fake-video-capture=${file}`] });
    try {
        const context = await browser.newContext({ baseURL: testInfo.project.use.baseURL, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
        const live = await context.newPage();
        const errors = []; live.on('pageerror', error => errors.push(error.message));
        // The camera as chat/index.js makes it, with its own callbacks counted here.
        await live.route('**/app/live-camera.js*', async route => {
            const response = await route.fetch(), body = await response.text();
            await route.fulfill({ response, body: body.replace('export function createLiveCamera({', 'export function createLiveCamera(options) { const camera = createCamera({ ...options, onMakeFilter: () => window.calls.push("make"), onExplore: () => window.calls.push("explore"), onMadeFilter: { held: filter => window.calls.push(`held ${filter.name}`), share: filter => window.calls.push(`share ${filter.name}`) } }); window.camera = camera; return camera; }\nfunction createCamera({') });
        });
        await live.addInitScript(() => { window.calls = []; });
        await live.goto('/app/?demo=1&signin=1&filters=1');
        await live.getByRole('button', { name: /^sign in$/i }).click();
        await live.getByRole('button', { name: 'Chats', exact: true }).click();
        await live.getByRole('button', { name: /Noah Williams/ }).click();
        await live.getByRole('button', { name: 'Open camera' }).click();
        const camera = live.locator('[data-chat-camera]'), row = camera.getByRole('group', { name: 'Lenses' });
        const shot = name => live.screenshot({ path: `${SHOTS}/${name}.png` });
        await live.waitForFunction(() => window.camera);
        // Asked for while the face model is still loading: on once it is there.
        const worn = await live.evaluate(async () => {
            const { demoFiltersAPI } = await import('/app/filters/demo.js'); demoFiltersAPI();
            const { parseSavedFilter } = await import('/app/filters/model.js');
            window.made = n => parseSavedFilter(window.__demoFilters.rows[n - 1].filter);
            window.changes = []; window.camera.filters.subscribe(filter => window.changes.push(filter?.name ?? null));
            return window.camera.filters.wear(window.made(1));
        });
        expect(worn).toBe(true);
        await expect(row.getByRole('button')).toHaveText([/Make a Filter/, /Explore/, 'Original', 'Butterfly blush', 'Dog', 'Cat', 'Bear', 'Crown', 'Heart Shades', 'Halo', 'Crying', 'Bug Eyes', 'Tung Tung Tung Sahur', 'John Pork', 'GigaChad']);
        const tile = row.getByRole('button', { name: 'Butterfly blush' });
        await expect(tile).toHaveAttribute('aria-pressed', 'true');
        await expect(tile.locator('img')).toBeVisible();
        // Software graphics are slower than any phone: the rule that takes a slow filter off has its own test.
        const steady = () => live.evaluate(`void (${stage}.engine.noteFrame = () => {})`);
        await steady();
        await expect.poll(() => live.evaluate(`${stage}.engine.tracking`), { timeout: 20000 }).toBe(true);
        await expect.poll(() => live.evaluate(`${stage}.engine.covers`)).toBe(true);
        // Its first tile rests at the edge, with the worn one still whole.
        await expect.poll(async () => Math.round((await row.getByRole('button', { name: 'Make a Filter' }).boundingBox()).x)).toBe(8);
        await live.waitForTimeout(500);
        mkdirSync(SHOTS, { recursive: true });
        await shot('live-blush');

        // Share, across from the library; hidden with nothing worn.
        const share = camera.getByRole('button', { name: 'Share filter' });
        const box = await share.boundingBox(), shutter = await camera.locator('[data-camera-shutter]').boundingBox(), library = await camera.locator('[data-camera-library]').boundingBox();
        expect([Math.round(box.width), Math.round(box.height)]).toEqual([44, 44]);
        expect(Math.abs((box.x + 22) + (library.x + library.width / 2) - 390)).toBeLessThan(2);
        expect(Math.abs(box.y + 22 - shutter.y - shutter.height / 2)).toBeLessThan(2);
        await share.click();
        // A tap selects; half a second opens its menu, once, and the lift is no tap.
        await row.getByRole('button', { name: 'Original' }).click();
        await expect(share).toBeHidden();
        await expect(tile).toHaveAttribute('aria-pressed', 'false');
        expect(await live.evaluate(() => window.camera.filters.worn)).toBeNull();
        await expect.poll(async () => Math.round((await row.getByRole('button', { name: 'Make a Filter' }).boundingBox()).x)).toBe(8);
        const at = await tile.boundingBox();
        await live.mouse.move(at.x + 38, at.y + 30); await live.mouse.down(); await live.waitForTimeout(900); await live.mouse.up();
        await expect(tile).toHaveAttribute('aria-pressed', 'false');
        await tile.click({ button: 'right' });
        await row.getByRole('button', { name: 'Make a Filter' }).click();
        await row.getByRole('button', { name: 'Explore' }).click();
        expect(await live.evaluate(() => window.calls)).toEqual(['share Butterfly blush', 'held Butterfly blush', 'held Butterfly blush', 'make', 'explore']);
        await tile.click();
        await expect(tile).toHaveAttribute('aria-pressed', 'true');
        await expect(share).toBeVisible();

        // The circle of one being made, then the finished one in the worn one's place.
        await live.evaluate(() => window.camera.filters.setMaking({ progress: .4, thumbnail: null, name: 'space cat', colors: ['#B9A7FF', '#3F2B8C'] }));
        const making = row.getByRole('button', { name: 'space cat', exact: true });
        await expect(making).toBeVisible();
        expect(await row.getByRole('button').evaluateAll(all => all.slice(2, 5).map(one => one.getAttribute('aria-label')))).toEqual(['Original', 'space cat', 'Butterfly blush']);
        await live.evaluate(() => window.camera.filters.setMaking({ progress: .7, thumbnail: null, name: 'space cat', colors: ['#B9A7FF', '#3F2B8C'] }));
        await expect(making.locator('circle').last()).toHaveAttribute('stroke-dasharray', '0.7 2');
        await live.waitForTimeout(350);
        await shot('live-making');
        await live.evaluate(() => { window.camera.filters.setMaking(null); return window.camera.filters.wear(window.made(2)); });
        await expect(making).toHaveCount(0);
        await expect(tile).toHaveCount(0);
        await expect(row.getByRole('button', { name: 'Space cat' })).toHaveClass(/is-just-made/);
        await live.waitForTimeout(700);
        await shot('live-cat');

        // A clip's frame has it, mirrored like the preview.
        const painted = `(() => { const c = document.createElement('canvas'); c.width = 360; c.height = 640; const drew = ${stage}.composite(c.getContext('2d'), 360, 640, { mirrored: window.camera.mirrored, live: true }); const d = c.getContext('2d').getImageData(0, 0, 360, 640).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return { drew, share: n / (360 * 640) }; })()`;
        expect(await live.evaluate(painted)).toEqual({ drew: true, share: 1 });

        // An unsaved version, and back.
        await live.evaluate(() => window.camera.filters.preview({ ...window.made(4), id: window.made(2).id }));
        expect(await live.evaluate(() => window.camera.filters.worn.name)).toBe('Space cat');
        await live.waitForTimeout(300);
        await shot('live-preview-golden');
        await live.evaluate(() => window.camera.filters.preview(null));
        expect(await live.evaluate(() => [window.camera.filters.worn.name, document.querySelector('.lens-carousel-item.is-selected').getAttribute('aria-label')])).toEqual(['Space cat', 'Space cat']);

        // The photo has it too: purple where the face was skin.
        await live.evaluate(() => {
            // The share of purple in the middle of a canvas: the cat's fur, never skin or wall.
            window.purple = canvas => {
                const c = document.createElement('canvas'); c.width = 72; c.height = 128;
                const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(canvas, 0, 0, 72, 128);
                const d = ctx.getImageData(12, 30, 48, 50).data; let n = 0;
                for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i + 2] > d[i + 1] + 25 && d[i + 2] > d[i]) n++;
                return n / (d.length / 4);
            };
        });
        const overlay = () => live.evaluate(() => window.purple(document.querySelector('[data-chat-camera] .lens-overlay')));
        await expect.poll(overlay).toBeGreaterThan(.3);
        await camera.getByRole('button', { name: 'Take photo', exact: true }).click();
        const photo = live.locator('[data-chat-media-dialog]').getByRole('img', { name: 'Photo preview' });
        await expect(photo).toBeVisible();
        await live.waitForTimeout(300);
        await shot('photo-cat');
        expect(await photo.evaluate(canvas => window.purple(canvas))).toBeGreaterThan(.3);

        // Another picture: the filter is still on, and wear(null) takes it out of the row.
        await live.getByRole('button', { name: 'Retake', exact: true }).click();
        await expect(row.getByRole('button', { name: 'Space cat' })).toHaveAttribute('aria-pressed', 'true', { timeout: 20000 });
        await steady();
        await expect.poll(overlay).toBeGreaterThan(.3);
        expect(await live.evaluate(() => window.camera.filters.wear(null))).toBe(true);
        await expect(row.getByRole('button', { name: 'Space cat' })).toHaveCount(0);
        await expect(row.getByRole('button', { name: 'Original' })).toHaveAttribute('aria-pressed', 'true');
        await expect(share).toBeHidden();
        // Nothing of it is left on the picture: at most the camera's own smooth skin.
        await expect.poll(overlay).toBeLessThan(.02);
        await shot('live-plain');
        expect(await live.evaluate(() => window.changes)).toEqual(['Butterfly blush', null, 'Butterfly blush', 'Space cat', null]);
        expect(errors).toEqual([]);
    } finally { await browser.close(); }
});
