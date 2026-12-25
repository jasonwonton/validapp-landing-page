import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location ??= { origin: 'https://validapp.lol' };
const { DRAWS, RECIPE_SCHEMA, RENDERER_VERSION, kindsIn, lensFor, needsArt, parseSavedFilter, unsupported, wearable } = await import('../../app/filters/model.js');

const part = (more = {}) => ({ kind: 'accent', anchor: 'head', scale: 1, status: 'generated', trigger: 'always', occlusion_mode: 'front', ...more });
const row = (recipe = {}, more = {}) => ({
    id: 'F1000000-0000-4000-8000-000000000001', name: ' Horns ', asset_url: 'https://media.example/drawing.png', share_url: 'https://validapp.lol/f/abc123',
    recipe: { schema_version: RECIPE_SCHEMA, render_mode: 'live_recipe', compiler: 'ai', saturation: 1, contrast: 1, asset_status: 'generated', asset_parts: [part()], ...recipe }, ...more,
});
const why = (recipe, more) => unsupported(parseSavedFilter(row(recipe, more)));

test('a filter is read as the server sends it, and a broken one is left out', () => {
    const filter = parseSavedFilter(row({ highlight_color: '#a1b2c3' }));
    assert.deepEqual([filter.id, filter.name, filter.shareToken, filter.colors], ['f1000000-0000-4000-8000-000000000001', 'Horns', 'abc123', ['#A1B2C3', '#9C5A2A']]);
    for (const broken of [null, {}, row({}, { id: 'nope' }), { ...row(), recipe: null }]) assert.equal(parseSavedFilter(broken), null);
    // A drawing is only ever read from an https address (or the demo's own).
    assert.equal(parseSavedFilter(row({}, { asset_url: 'javascript:alert(1)' })).artURL, null);
    assert.equal(parseSavedFilter(row({}, { asset_url: 'demo:horns' })).artURL, 'demo:horns');
});

test('every kind this browser says it draws is one it puts on', () => {
    const glow = (key) => ({ asset_status: 'none', asset_parts: [], face_treatment: 'glow_up', face_treatment_options: { [key]: .1 } });
    const recipes = {
        parts: {}, face_mask: { asset_parts: [part({ fit_surface: 'face_mask', template: 'face-template-v1' })] }, look_layer: { asset_parts: [part({ fit_surface: 'look_layer', template: 'head-template-v2' })] },
        mouth_open: { asset_parts: [part({ trigger: 'mouth_open' })] }, jaw_open: { asset_parts: [part({ trigger: 'jaw_open' })] }, several_faces: { tracks_every_face: true },
        stickers: { sticker_kind: 'heart', sticker_count: 4 }, particles: { particle_kind: 'snow', particle_count: 9 }, grade: { saturation: 1.3 },
        skin_tint: { semantic_effects: [{ target: 'face_skin', operation: 'tint', color: '#22CC66', amount: .6 }] },
        smooth_skin: glow('smoothing'), big_eyes: glow('eye_enlargement'), cheeks: glow('cheek_fullness'),
        behind_person: { asset_parts: [part({ occlusion_mode: 'behind_person' })] },
        background_gradient: { background_style: 'gradient' }, background_soft_blur: { background_style: 'soft_blur' }, background_posterized: { background_style: 'posterized' }, outline: { outline_enabled: true, outline_color: '#FFB15E', outline_width: .03 },
    };
    assert.deepEqual(Object.keys(recipes).sort(), [...DRAWS].sort());
    for (const [kind, recipe] of Object.entries(recipes)) {
        const filter = parseSavedFilter(row(recipe));
        assert.ok(kindsIn(filter.recipe).has(kind), kind);
        assert.equal(unsupported(filter), null, kind);
    }
});

test('a filter with anything this browser cannot draw is never offered half drawn', () => {
    const refused = {
        drawn_effect: { asset_parts: [part(), part({ drawn_effect: 'rainbow_mouth' })] }, illustrated_iris: { asset_parts: [part({ fit_surface: 'illustrated_iris' })] },
        behind_hair: { asset_parts: [part({ occlusion_mode: 'behind_hair' })] }, hair_or_body: { semantic_effects: [{ target: 'hair', operation: 'tint' }] },
        background_photo: { background_style: 'photo' }, built_into_iphone: { renderer_kind: 'dog' },
        jaw: { face_treatment: 'glow_up', face_treatment_options: { smoothing: .2, jaw_slim: .1 } },
    };
    for (const [kind, recipe] of Object.entries(refused)) { assert.ok(!DRAWS.includes(kind), kind); assert.equal(why(recipe), kind); }
    assert.equal(why({ schema_version: RECIPE_SCHEMA + 1 }), 'version');
    assert.equal(why({}, { presentation: { minimum_renderer_version: RENDERER_VERSION + 1 } }), 'version');
    assert.equal(why({ render_mode: 'photo' }), 'mode');
    assert.equal(why({}, { asset_url: null }), 'art');
    assert.equal(why({ asset_parts: [part({ fit_surface: 'look_layer', template: 'head-template-v9' })] }), 'template');
    const tint = { target: 'face_skin', operation: 'tint', color: '#22CC66', amount: .6 };
    assert.equal(why({ semantic_effects: [tint, tint] }), 'semantic-effect');
    assert.equal(why({ semantic_effects: [{ ...tint, operation: 'erase' }] }), 'semantic-effect');
});

test('only a filter with a drawing waits for one', () => {
    assert.equal(needsArt(row().recipe), true);
    assert.equal(needsArt(row({ asset_parts: [], asset_status: 'none' }).recipe), false);
    assert.equal(needsArt(row({ asset_parts: [part({ drawn_effect: 'rainbow_mouth' })] }).recipe), false);
    // From before parts: the whole drawing is one piece.
    assert.equal(needsArt(row({ asset_parts: [] }).recipe), true);
});

test('a filter becomes a lens of the camera\'s row', () => {
    const filter = parseSavedFilter(row()), lens = lensFor(filter);
    assert.ok(wearable(filter));
    assert.deepEqual([lens.id, lens.name, lens.kind, lens.filter], [`made-${filter.id}`, 'Horns', 'recipe', filter]);
});
