import test from 'node:test';
import assert from 'node:assert/strict';
import { COUNT, FADE, RANGE, affine, alongLine, aroundCentre, faceTemplate, liveVertices, mean, measure, mirrored, region, unfolded } from '../../app/filters/face-mesh.js';
import { activation, crop, headwear, placePart, projectedPosition, projectedSpan, scalpDepth, trustedEyes, wearable } from '../../app/filters/parts.js';
import { shownAt, wornLayer } from '../../app/filters/head-warp.js';
import { cheekTravel, plan } from '../../app/filters/render.js';
import { particles, stickers } from '../../app/filters/symbols.js';
import { columns, hasEveryone } from '../../app/filters/person-finder.js';
import { leadingRestOffset } from '../../app/lenses/carousel.js';

// The numbers are the iPhone's own: CameraFaceMaskTests, CameraFilterAnchorGoldenTests,
// CameraTrackingMotionTests and CameraLensCarouselTests.
const close = (actual, expected, within, message = '') => assert.ok(Math.abs(actual - expected) <= within, `${message} ${actual} is not ${expected} (±${within})`);
const at = (x, y) => ({ x, y }), box = (x, y, width, height) => ({ x, y, width, height });
const part = (more = {}) => ({ kind: 'accent', anchor: 'face', scale: 1, x_offset: 0, y_offset: 0, animation: 'none', trigger: 'always', trigger_threshold: 0, z_index: 0, rotation_mode: 'face', deformation_mode: 'rigid', occlusion_mode: 'front', status: 'generated', ...more });

test('the face template has the iPhone\'s points, edges and triangles', () => {
    const face = faceTemplate('face-template-v1');
    assert.equal(COUNT, 77);
    assert.equal(face.points.length, 77);
    assert.equal(face.vertices.length, 75 + 7 + 24 + 24);
    assert.equal(face.opacity.filter((value) => value === 0).length, 24);
    assert.equal(face.triangles.length, 234);
    assert.deepEqual([...new Set(face.triangles.flat())].sort((a, b) => a - b), face.vertices.map((_, i) => i));
    const head = faceTemplate('head-template-v2');
    assert.equal(head.vertices.length, 122);
    assert.equal(head.triangles.length, 226);
    assert.equal(head.frame.length, 16);
    assert.ok(head.opacity.every((value) => value === 1));
    assert.equal(faceTemplate('face-template-v9'), null);
});

test('a template worn by its own face lands on itself, turned and scaled too, and a folded one is not shown', () => {
    const pose = ({ x, y }) => at(400 + 520 * (x * Math.cos(.35) - y * Math.sin(.35)), 380 + 520 * (x * Math.sin(.35) + y * Math.cos(.35)));
    for (const name of ['face-template-v1', 'head-template-v2']) {
        const template = faceTemplate(name), live = liveVertices(template, template.points.map(pose)), mesh = unfolded(template, live);
        assert.equal(mesh.folded, 0, name);
        assert.equal(mesh.triangles.length, template.triangles.length, name);
        live.forEach((p, i) => { const want = pose(template.vertices[i]); close(p.x, want.x, .05, `${name} ${i}`); close(p.y, want.y, .05, `${name} ${i}`); });
        const flipped = unfolded(template, liveVertices(template, template.points.map(({ x, y }) => at(-x * 400, y * 400)))).folded;
        assert.ok(flipped > .9, `${name} ${flipped}`);
        assert.equal(shownAt(0, flipped), 0);
    }
    assert.equal(affine([at(0, 0), at(1, 1), at(2, 2)], [at(0, 0), at(1, 0), at(0, 1)]), null);
});

test('a mask fades as the head turns', () => {
    assert.equal(shownAt(0, 0), 1);
    assert.equal(shownAt(-.3, 0), 1);
    close(shownAt((FADE.yawStart + FADE.yawEnd) / 2, 0), .5, .01);
    assert.equal(shownAt(.9, 0), 0);
});

test('lines and openings are measured the same whichever way round they come', () => {
    const line = alongLine([at(0, 0), at(10, 0), at(10, 30)], 5);
    assert.deepEqual([line[1].x, line[2].y, line.at(-1)], [10, 10, at(10, 30)]);
    const eye = Array.from({ length: 8 }, (_, i) => at(200 + 25 * Math.cos(Math.PI * i / 4), 300 + 8 * Math.sin(Math.PI * i / 4)));
    for (const shape of [eye, [...eye].reverse(), [...eye.slice(3), ...eye.slice(0, 3)]]) {
        const rays = aroundCentre(shape, 8, at(1, 0));
        close(rays[0].x, 225, .5); close(rays[2].y, 292, .5); close(rays[4].x, 175, .5);
    }
});

test('the tracker\'s points become a face the template fits, whichever side it is seen from', () => {
    assert.equal(measure(new Float32Array(10), 10, 10), null);
    // A face built backwards from the template: each of the tracker's points sits where its region's outline is.
    const { points } = faceTemplate('face-template-v1'), flat = new Float32Array(956).fill(.5), W = 600, H = 600;
    const put = (indices, [first, ...rest]) => indices.forEach((index, i) => {
        const line = [first, ...rest], along = i / (indices.length - 1) * (line.length - 1), k = Math.min(Math.floor(along), line.length - 2), t = along - k;
        const x = line[k].x + (line[k + 1].x - line[k].x) * t, y = line[k].y + (line[k + 1].y - line[k].y) * t;
        for (const one of [index].flat()) flat.set([x, y], one * 2);
    });
    const loop = (name, from) => { const own = region(points, name), turned = [...own.slice(from), ...own.slice(0, from)]; return [...turned, turned[0]]; };
    put([[127, 162], 234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454, [356, 389]], region(points, 'face_contour'));
    put([[70, 46], [63, 53], [105, 52], [66, 65], [107, 55]], region(points, 'left_eyebrow')); put([[336, 285], [296, 295], [334, 282], [293, 283], [300, 276]], region(points, 'right_eyebrow'));
    const ring = (list) => [...list, list[0]];
    // From each eye's left corner (ray 4), over the top (3, 2, 1) and back underneath.
    const over = (name) => { const own = region(points, name); return ring([4, 3, 2, 1, 0, 7, 6, 5].map((i) => own[i])); };
    const closed = (indices, line) => { put([...indices, 477], line); };
    closed([33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], over('left_eye'));
    closed([362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382], over('right_eye'));
    const lips = (name) => { const own = region(points, name), half = own.length / 2; return ring(own.map((_, i) => own[(half - i + own.length) % own.length])); };
    closed([61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146], lips('outer_lips'));
    closed([[80, 88], 81, 82, 13, 312, 311, [310, 318], 402, 317, 14, 87, 178], lips('inner_lips'));
    flat.set([.5, .445], 168 * 2); flat.set([.37, .43], 468 * 2); flat.set([.63, .43], 473 * 2);
    for (const [i, x, y] of [[197, .5, .551], [48, .4533, .561], [98, .434, .585], [2, .5, .607], [327, .566, .585], [278, .5467, .561]]) flat.set([x, y], i * 2);
    const found = measure(flat, W, H), template = faceTemplate('face-template-v1');
    assert.equal(found.length, COUNT);
    // Lines are measured at equal steps: each point is on the template's line, its ends on the line's ends.
    const off = (p, line) => Math.min(...line.slice(1).map((b, i) => { const a = line[i], ux = b.x - a.x, uy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * ux + (p.y - a.y) * uy) / (ux * ux + uy * uy))); return Math.hypot(p.x - a.x - ux * t, p.y - a.y - uy * t); }));
    for (const name of ['face_contour', 'left_eyebrow', 'right_eyebrow']) {
        const line = region(points, name), own = region(found, name).map((p) => at(p.x / W, p.y / H));
        own.forEach((p, i) => assert.ok(off(p, line) < .004, `${name} ${i} ${off(p, line)}`));
        for (const end of [0, line.length - 1]) { close(own[end].x, line[end].x, 1e-6, name); close(own[end].y, line[end].y, 1e-6, name); }
    }
    // Openings are measured along fixed rays, as on the iPhone: on the outline, with the corners, top and bottom in place.
    for (const name of ['left_eye', 'right_eye', 'outer_lips', 'inner_lips']) {
        const line = region(points, name), own = region(found, name).map((p) => at(p.x / W, p.y / H)), quarter = line.length / 4;
        own.forEach((p, i) => assert.ok(off(p, [...line, line[0]]) < .004, `${name} ${i} ${off(p, [...line, line[0]])}`));
        for (const i of [0, quarter, 2 * quarter, 3 * quarter]) { close(own[i].x, line[i].x, .006, `${name} ${i}`); close(own[i].y, line[i].y, .006, `${name} ${i}`); }
    }
    for (const name of ['left_pupil', 'right_pupil']) { close(region(found, name)[0].x / W, region(points, name)[0].x, 1e-6, name); close(region(found, name)[0].y / H, region(points, name)[0].y, 1e-6, name); }
    assert.ok(found[RANGE.face_contour[0]].x < found[RANGE.face_contour[1] - 1].x, 'the jaw runs left to right');
    assert.ok(unfolded(template, liveVertices(template, found)).folded < .03);
});

test('seen in a mirror, left and right change places and nothing else moves', () => {
    const template = faceTemplate('face-template-v1'), local = template.points.map(({ x, y }) => at(x - .5, y));
    // The template is the same on both sides, so its mirror is itself.
    mirrored(local).forEach((p, i) => { close(p.x, local[i].x, .0011, i); close(p.y, local[i].y, .0011, i); });
    assert.deepEqual(RANGE.left_pupil, [75, 76]);
});

test('each part lands where the iPhone puts it on the same portrait', () => {
    const front = { rect: box(246, 323, 230, 272), leftEye: at(305, 415), rightEye: at(414, 415), nose: at(360, 466), mouth: at(359, 528), yaw: 0, mouthOpen: 0 };
    const marks = {
        face: [0, 340, 438, 43, 43], eyes: [0, 342, 397, 36, 36], mouth: [0, 340, 510, 39, 37], chin: [0, 342, 570, 38, 39], nose: [0, 344, 450, 33, 33],
        left_eye: [0, 285, 401, 40, 28], right_eye: [0, 394, 401, 41, 28], left_cheek: [0, 274, 450, 43, 40], right_cheek: [0, 404, 450, 44, 40], cheeks: [0, 339, 450, 42, 40],
        forehead: [0, 336, 351, 49, 40], head: [-.47, 333, 177, 55, 36], left_ear: [0, 226, 427, 31, 44], right_ear: [0, 461, 427, 35, 44], around_head: [0, 337, 417, 50, 42], ears: [-.37, 340, 208, 43, 38],
    };
    for (const [anchor, [y_offset, x, y, width, height]] of Object.entries(marks)) {
        // The mark fills the middle three quarters of its picture.
        const { rect } = placePart(part({ anchor, scale: .15, y_offset }), box(0, 0, 32, 32), front, { width: 720, height: 720 });
        const mark = box(rect.x + rect.width / 8, rect.y + rect.height / 8, rect.width * .75, rect.height * .75);
        assert.ok(mark.x >= x - .5 && mark.y >= y - .5 && mark.x + mark.width <= x + width + .5 && mark.y + mark.height <= y + height + .5, `${anchor}: ${JSON.stringify(mark)}`);
    }
});

test('a part turns and squeezes about its own middle, so a red nose stays on the nose', () => {
    const face = box(400, 380, 480, 480);
    for (const deformation_mode of ['face_perspective', 'rigid', 'mouth_stretch']) for (const roll of [-60, 0, 60]) for (const yaw of [-.9, -.48, 0, .48, .9]) {
        const angle = roll * Math.PI / 180, eye = (side) => at(640 + side * 100 * Math.cos(angle), 540 + side * 100 * Math.sin(angle));
        const { rect, transform: [a, b, c, d, e, f] } = placePart(part({ anchor: 'nose', scale: .25, deformation_mode }), box(0, 0, 30, 50), { rect: face, leftEye: eye(-1), rightEye: eye(1), nose: at(640, 610), mouth: at(640, 700), yaw }, { width: 1280, height: 1280 });
        const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
        close(a * x + c * y + e, 640, .01, `${deformation_mode} ${roll} ${yaw}`); close(b * x + d * y + f, 610, .01, `${deformation_mode} ${roll} ${yaw}`);
    }
});

test('a hat follows the skull, which turns less than the face', () => {
    const turned = box(269, 294, 221, 257), a = at(366, 377), b = at(452, 377);
    const flat = headwear(turned, a, b, 0, -.2), fitted = headwear(turned, a, b, 0, -.2, .48);
    close(flat.x, 409, .01); close(fitted.x, 356, 6); assert.equal(fitted.y, flat.y);
    const face = box(300, 294, 220, 220), shift = (yaw) => headwear(face, at(374, 350), at(446, 350), 0, 0, yaw).x - 410;
    close(shift(0), 0, .001); close(shift(.48), -51, 2); close(shift(-.48), 51, 2); close(shift(.9), -.24 * 220, .001);
    const glasses = box(20, 55, 220, 240), left = at(90, 142), right = at(176, 146), centre = (face, p, q) => headwear(face, p, q, 0, -.11);
    close(centre(glasses, left, at(right.x, left.y)).y, 34, .001);
    const original = centre(glasses, left, right), boxMoved = centre({ ...glasses, x: 8, y: 71 }, right, left);
    close(boxMoved.x, original.x, .001); close(boxMoved.y, original.y, .001);
    assert.equal(headwear(glasses, null, right, 0, 0), null);
});

test('a brim and a crown keep their outline when the head turns', () => {
    close(projectedPosition(.5, .101), .5, 1e-5);
    for (const yaw of [-.9, -.48, 0, .48, .9]) {
        const edges = [0, .25, .5, .75, 1].map((value) => projectedPosition(value, yaw));
        assert.equal(edges[0], 0); assert.equal(edges[4], 1);
        edges.slice(1).forEach((value, i) => assert.ok(value > edges[i]));
        assert.equal(edges[2] > .5, yaw > 0); assert.equal(edges[2] < .5, yaw < 0);
    }
    assert.ok(projectedSpan(.48, .74) > projectedSpan(.48, 0) + .05);
    assert.equal(projectedSpan(.48, .74), projectedSpan(-.48, .74));
    assert.equal(projectedSpan(0, .88), 1);
    assert.equal(scalpDepth('head', .6), 0); close(scalpDepth('head', 1.4), .74, 1e-12);
    const width = (scale) => 230 * scale * projectedSpan(.9, scalpDepth('head', scale));
    assert.ok(Math.abs(width(.848) - width(.852)) < 3);
});

test('eyes a face could not have are not trusted', () => {
    const face = box(0, 0, 200, 240), turned = wearable({ rect: face, leftEye: at(90, 90), rightEye: at(122, 90) });
    assert.equal(turned.eyeDistance, 40); assert.equal(turned.measured, 32);
    for (const slip of [null, at(94, 90)]) assert.equal(wearable({ rect: face, leftEye: at(90, 90), rightEye: slip }).measured, null);
    assert.equal(trustedEyes(face, at(500, 90), at(60, 90)), null);
});

test('a mouth part waits for its mouth, and a drawing\'s pieces stay inside it', () => {
    const open = part({ trigger: 'mouth_open', trigger_threshold: .3 });
    assert.equal(activation(open, { mouthOpen: .3 }), null);
    close(activation(open, { mouthOpen: .65 }), .5, 1e-9);
    assert.equal(activation(part({ trigger: 'jaw_open' }), { mouthOpen: 1, jawOpen: 0 }), null);
    assert.equal(activation(part()), 1);
    assert.deepEqual(crop(part({ atlas_x: .5, atlas_y: 0, atlas_width: .5, atlas_height: 1 }), { width: 65, height: 32 }), box(32, 0, 33, 32));
    assert.equal(crop(part({ atlas_x: 1, atlas_width: .5 }), { width: 64, height: 64 }), null);
});

test('cheeks give way on a turned face\'s far side and in a smile', () => {
    const face = box(0, 0, 230, 270), travel = (shift, open, fitted = true) => cheekTravel(.08, face, at(115 + shift, 95), at(1, 0), open, fitted) * 230;
    const front = travel(0, 0);
    assert.ok(front > 24);
    close(travel(30, 1, false), front, .001); close(travel(0, 1, false), front, .001);
    assert.ok(travel(30, 0) < front * .8); close(travel(30, 0), travel(-30, 0), .001);
    assert.ok(travel(0, 1) < front * .65); assert.ok(travel(30, 1) > 10);
});

test('what a filter needs is worked out from what it is made of', () => {
    const plain = { asset_parts: [], saturation: 1, contrast: 1 }, needs = (more) => { const { picture, person, face, mostlyBehind } = plan({ ...plain, ...more }); return { picture, person, face, mostlyBehind }; };
    assert.deepEqual(needs({}), { picture: false, person: false, face: false, mostlyBehind: false });
    assert.deepEqual(needs({ saturation: 1.2 }), { picture: true, person: false, face: false, mostlyBehind: false });
    const wall = { background_style: 'gradient', background_color: '#112233', background_secondary_color: '#445566', background_opacity: .4 };
    assert.deepEqual(needs({ ...wall, brightness: .1 }), { picture: true, person: true, face: true, mostlyBehind: false });
    assert.equal(needs(wall).mostlyBehind, true);
    assert.deepEqual(needs({ outline_enabled: true, outline_color: '#FFB15E', outline_width: .03, contrast: 1.1 }), { picture: true, person: true, face: true, mostlyBehind: false });
    // Its base, or all it has, behind the person: without a mask there is nothing left of it.
    const behind = part({ occlusion_mode: 'behind_person' }), front = part();
    assert.equal(needs({ asset_parts: [behind] }).mostlyBehind, true);
    assert.equal(needs({ asset_parts: [behind, front] }).mostlyBehind, false);
    assert.equal(needs({ asset_parts: [{ ...behind, kind: 'base' }, front] }).mostlyBehind, true);
    // Paint on the skin goes under the eyes' and mouth's openings; anything else goes over.
    const { painted, front: over } = plan({ ...plain, compiler: 'ai', asset_parts: [part({ fit_surface: 'skin' }), part({ fit_surface: 'skin', anchor: 'screen' }), part()] });
    assert.deepEqual([painted.length, over.length], [1, 2]);
    assert.equal(wornLayer({ asset_parts: [part({ fit_surface: 'face_mask', template: 'head-template-v2' })] }), null);
    assert.deepEqual(wornLayer({ asset_parts: [part({ fit_surface: 'face_mask', template: 'face-template-v1' })] }).holes, ['eyes', 'mouth']);
});

test('a background waits for a mask that has everyone in it', () => {
    const width = 40, height = 40, pixels = new Uint8Array(width * height).map((_, i) => i % width < 20 ? 255 : 0);
    assert.equal(hasEveryone({ pixels, width, height }, [at(.25, .5)]), true);
    assert.equal(hasEveryone({ pixels, width, height }, [at(.25, .5), at(.75, .5)]), false);
    assert.equal(hasEveryone({ pixels, width, height }, []), true);
});

test('each person is looked for in a piece of the picture of their own', () => {
    assert.deepEqual(columns([]), [{ own: [0, 256], width: 256, from: 0 }]);
    assert.deepEqual(columns([at(.3, .5)]), columns([]));
    // One above the other: no line between them to cut along.
    assert.equal(columns([at(.5, .3), at(.55, .7)]).length, 1);
    for (const faces of [[at(.8, .5), at(.2, .4)], [at(.2, .5), at(.45, .5), at(.9, .5)], [at(.1, .5), at(.35, .5), at(.6, .5), at(.9, .5)]]) {
        const pieces = columns(faces);
        assert.equal(pieces.length, faces.length);
        // Together they cover the picture once, and each lies inside what is looked at.
        assert.equal(pieces[0].own[0], 0); assert.equal(pieces.at(-1).own[1], 256);
        pieces.forEach(({ own, from, width }, i) => {
            if (i) assert.equal(own[0], pieces[i - 1].own[1]);
            assert.equal(width % 4, 0); assert.ok(from >= 0 && from + width <= 256 && from <= own[0] && from + width >= own[1], JSON.stringify(pieces[i]));
        });
    }
});

test('stickers circle above the face and particles stay in the picture', () => {
    const size = { width: 720, height: 1280 }, face = box(200, 400, 240, 280);
    const ring = stickers({ sticker_count: 4, sticker_orbit_radius: .25, sticker_size: .1, sticker_speed: 1 }, face, size, 0);
    assert.deepEqual([ring.length, ring[0].x, ring[0].y, ring[0].size], [4, 320 + 180, 400, 72]);
    const drift = particles({ particle_count: 12, particle_size: .03, particle_speed: 1 }, size, 7.3);
    assert.ok(drift.every(({ x, y }) => x >= 0 && x <= 720 && y >= 0 && y <= 1280));
});

test('the row rests on its first tiles, whole, until a tile far along is chosen', () => {
    const tile = 76, pitch = 89;
    for (const width of [375, 393, 402, 430, 440]) {
        const inset = (width - tile) / 2;
        for (const index of [2, 3]) {
            const offset = leadingRestOffset({ index, entries: 2, width });
            assert.ok(offset >= 0 && offset < index * pitch, `${width} ${index}`);
            assert.equal(inset - offset, 8);
            assert.ok(inset - offset + index * pitch + tile <= width);
        }
        assert.equal(leadingRestOffset({ index: 9, entries: 2, width }), null);
        assert.equal(leadingRestOffset({ index: 2, entries: 0, width }), null);
    }
});
