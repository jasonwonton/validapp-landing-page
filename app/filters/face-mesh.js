// The face a filter is painted on, and where it is in the picture: the iPhone's
// CameraFaceTemplate, CameraFaceMesh and CameraFaceTriangulation. 77 points on a
// flat face (or on a whole head, for a look layer), the same 77 measured on the
// live face from the tracker's 478, and the triangles between them.
//
// y points down everywhere here, in the drawing and in the picture. Left and
// right are the picture's. Pure: node tests load it.

const { hypot, max, min, abs, cos, sin, PI } = Math;
export const clamp = (value, low, high) => min(high, max(low, value));
export const smooth = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
const pairs = (flat) => Array.from({ length: flat.length / 2 }, (_, i) => ({ x: flat[i * 2], y: flat[i * 2 + 1] }));
export const mean = (points) => ({ x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length });

// six7 app/config/camera_filter_face_template.json (face-template-v1), in its order.
const REGIONS = [
    ["face_contour", [.215, .43, .2197, .5188, .2335, .6041, .2564, .6828, .2877, .7517, .3271, .8083, .374, .8504, .429, .8763, .5, .885, .571, .8763, .626, .8504, .6729, .8083, .7123, .7517, .7436, .6828, .7665, .6041, .7803, .5188, .785, .43]],
    ["left_eyebrow", [.29, .382, .3275, .3639, .365, .355, .4025, .3589, .44, .372]],
    ["right_eyebrow", [.56, .372, .5975, .3589, .635, .355, .6725, .3639, .71, .382]],
    ["left_eye", [.428, .43, .411, .4144, .37, .408, .329, .4144, .312, .43, .329, .4413, .37, .446, .411, .4413]],
    ["right_eye", [.688, .43, .671, .4144, .63, .408, .589, .4144, .572, .43, .589, .4413, .63, .446, .671, .4413]],
    ["nose_crest", [.5, .445, .5, .4867, .5, .5283, .5, .57]],
    ["nose", [.566, .585, .5467, .561, .5, .551, .4533, .561, .434, .585, .4533, .6006, .5, .607, .5467, .6006]],
    ["outer_lips", [.6, .688, .5866, .672, .55, .6603, .5, .656, .45, .6603, .4134, .672, .4, .688, .4134, .707, .45, .7209, .5, .726, .55, .7209, .5866, .707]],
    ["inner_lips", [.572, .688, .5509, .6838, .5, .682, .4491, .6838, .428, .688, .4491, .6922, .5, .694, .5509, .6922]],
    ["left_pupil", [.37, .43]],
    ["right_pupil", [.63, .43]],
];
const FOREHEAD = pairs([.2321, .3267, .2949, .2391, .389, .1806, .5, .16, .611, .1806, .7051, .2391, .7679, .3267]);
const ARCS = new Set(["face_contour", "left_eyebrow", "right_eyebrow", "nose_crest"]);
export const COUNT = 77;
/** Where each region's points start and end among the 77. */
export const RANGE = Object.freeze(Object.fromEntries(REGIONS.map(([name, flat], i) => {
    const start = REGIONS.slice(0, i).reduce((sum, [, before]) => sum + before.length / 2, 0);
    return [name, [start, start + flat.length / 2]];
})));
export const region = (points, name) => points.slice(...RANGE[name]);
/** Eyes and mouth show the live face: distances in eye spans from the opening's edge. */
export const HOLES = Object.freeze({
    eyes: { regions: ["left_eye", "right_eye"], dilate: .02, feather: .09 },
    mouth: { regions: ["inner_lips"], dilate: -.065, feather: .04 },
});
// The iPhone holds a missed face .25 s, looking 30 times a second. Here a look
// is answered up to .15 s late and may be a tenth of a second from the next, so
// it holds as long as the camera's own lenses do.
export const FADE = Object.freeze({ yawStart: .45, yawEnd: .72, hold: .4, seconds: .15, folded: .12 });
export const SHADING = Object.freeze({ amount: .85, relief: 1.6, core: .88 });

// head-template-v2 is that face at .55 of its size, lower on a bigger square.
const onHead = ({ x, y }) => ({ x: x * .55 + .225, y: y * .55 + .212 });
const FRAME = [0, .25, .5, .75].flatMap((t) => [{ x: t, y: 0 }, { x: 1, y: t }, { x: 1 - t, y: 1 }, { x: 0, y: 1 - t }]);
const made = new Map();

/** A template's mesh, built the first time a filter needs it; null for one this browser doesn't know. */
export function faceTemplate(name) {
    if (!["face-template-v1", "head-template-v2"].includes(name)) return null;
    if (made.has(name)) return made.get(name);
    const head = name === "head-template-v2", place = head ? onHead : (p) => p;
    const points = REGIONS.flatMap(([, flat]) => pairs(flat)).map(place), forehead = FOREHEAD.map(place);
    // The pupils are measured but never part of the mesh.
    const template = { name, points, forehead, frame: head ? FRAME : [], feather: head ? 0 : .1, reach: head ? .06 : .12 };
    const [from, to] = RANGE.face_contour, own = COUNT - 2;
    template.outline = [...Array.from({ length: to - from }, (_, i) => from + i), ...forehead.map((_, i) => own + forehead.length - 1 - i)];
    template.vertices = spread(template, [...points.slice(0, own), ...forehead], template.frame);
    // The edge of a mask melts away: whole inside it, less on the outline, gone at the ring.
    const base = Array(own + forehead.length).fill(1);
    if (!head) for (const i of template.outline) base[i] = .45;
    const ring = template.outline.length;
    template.opacity = [...base, ...Array(head ? 0 : ring).fill(1), ...Array(ring).fill(head ? 1 : 0), ...template.frame.map(() => 1)];
    template.triangles = delaunay(template.vertices);
    made.set(name, template);
    return template;
}

function ring(outline, amount) {
    const centre = mean(outline);
    return outline.map((p) => ({ x: centre.x + (p.x - centre.x) * (1 + amount), y: centre.y + (p.y - centre.y) * (1 + amount) }));
}
function spread(template, base, frame) {
    const edge = template.outline.map((i) => base[i]);
    return [...base, ...(template.feather ? ring(edge, -template.feather) : []), ...ring(edge, template.reach), ...frame];
}

/** The affine map that takes three points to three others, as [a, b, c, d, e, f] (canvas order). */
export function affine([a, b, c], [p, q, r]) {
    const u1 = b.x - a.x, u2 = c.x - a.x, v1 = b.y - a.y, v2 = c.y - a.y, det = u1 * v2 - u2 * v1;
    const scale = max(abs(u1), abs(u2), abs(v1), abs(v2));
    if (!(scale > 0) || !(abs(det) > 1e-6 * scale * scale)) return null;
    const p1 = q.x - p.x, p2 = r.x - p.x, q1 = q.y - p.y, q2 = r.y - p.y;
    const ma = (p1 * v2 - p2 * v1) / det, mc = (p2 * u1 - p1 * u2) / det, mb = (q1 * v2 - q2 * v1) / det, md = (q2 * u1 - q1 * u2) / det;
    if (!(abs(ma * md - mb * mc) > 1e-9)) return null;
    return [ma, mb, mc, md, p.x - (ma * a.x + mc * a.y), p.y - (mb * a.x + md * a.y)];
}
const apply = (m, { x, y }) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
const anchors = (points) => ["left_eye", "right_eye", "nose"].map((name) => mean(region(points, name)));

// The top of the nose's outline is on the bridge, between its last two points.
// Measured on a live face it comes out above both, and the mesh would cross
// itself there: a hairline down the nose. It is kept in its place instead.
const NOSE_TOP = { at: RANGE.nose[0] + 2, after: RANGE.nose_crest[1] - 2, part: (.551 - .5283) / (.57 - .5283) };

/** Every corner of the template's mesh on a live face. `rigid`: a worn object keeps its shape. */
export function liveVertices(template, measured, rigid = false) {
    const map = measured?.length === COUNT && affine(anchors(template.points), anchors(measured));
    if (!map) return null;
    if (rigid) return template.vertices.map((p) => apply(map, p));
    const own = measured.slice(0, COUNT - 2), [above, below] = [own[NOSE_TOP.after], own[NOSE_TOP.after + 1]];
    own[NOSE_TOP.at] = { x: above.x + (below.x - above.x) * NOSE_TOP.part, y: above.y + (below.y - above.y) * NOSE_TOP.part };
    return spread(template, [...own, ...template.forehead.map((p) => apply(map, p))], template.frame.map((p) => apply(map, p)));
}

const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
/** The triangles that still face us, and the share of the visible ones that don't. */
export function unfolded(template, live) {
    let folded = 0, counted = 0;
    const kept = [];
    for (const triangle of template.triangles) {
        const [i, j, k] = triangle, before = cross(template.vertices[i], template.vertices[j], template.vertices[k]), now = cross(live[i], live[j], live[k]);
        const seen = template.opacity[i] > 0 || template.opacity[j] > 0 || template.opacity[k] > 0;
        if (seen && abs(before) > 1e-7) counted += 1;
        if (!(abs(now) > 1e-9)) continue;
        if (now > 0 !== before > 0) { if (seen) folded += 1; continue; }
        kept.push(triangle);
    }
    return { triangles: kept, folded: counted ? folded / counted : 1 };
}

/** Bowyer-Watson. A few hundred points, once per template. */
export function delaunay(points) {
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y), n = points.length;
    const span = max(max(...xs) - min(...xs), max(...ys) - min(...ys)) * 20, x = (min(...xs) + max(...xs)) / 2, y = (min(...ys) + max(...ys)) / 2;
    const all = [...points, { x: x - span, y: y - span }, { x: x + span, y: y - span }, { x, y: y + span }];
    const around = ([i, j, k], p) => {
        const a = all[i], b = all[j], c = all[k], ax = a.x - p.x, ay = a.y - p.y, bx = b.x - p.x, by = b.y - p.y, cx = c.x - p.x, cy = c.y - p.y;
        const det = (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay);
        return cross(a, b, c) > 0 ? det > 1e-12 : det < -1e-12;
    };
    let triangles = [[n, n + 1, n + 2]];
    for (let index = 0; index < n; index++) {
        const edges = [], kept = [];
        for (const triangle of triangles) {
            if (!around(triangle, all[index])) { kept.push(triangle); continue; }
            for (const edge of [[triangle[0], triangle[1]], [triangle[1], triangle[2]], [triangle[2], triangle[0]]]) {
                const shared = edges.findIndex(([p, q]) => (p === edge[1] && q === edge[0]) || (p === edge[0] && q === edge[1]));
                if (shared >= 0) edges.splice(shared, 1); else edges.push(edge);
            }
        }
        triangles = [...kept, ...edges.map(([p, q]) => [p, q, index])];
    }
    return triangles.filter((triangle) => triangle.every((i) => i < n));
}

// ---- Measuring a live face -------------------------------------------------

// The tracker's points (MediaPipe's 478) for each region, on an unmirrored
// picture: its "right eye" is on the left.
const LANDMARKS = {
    face_contour: [[127, 162], 234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454, [356, 389]],
    left_eyebrow: [[70, 46], [63, 53], [105, 52], [66, 65], [107, 55]], right_eyebrow: [[336, 285], [296, 295], [334, 282], [293, 283], [300, 276]],
    left_eye: [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
    right_eye: [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382],
    nose_crest: [168], nose: [197, 48, 98, 2, 327, 278],
    outer_lips: [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146],
    inner_lips: [[80, 88], 81, 82, 13, 312, 311, [310, 318], 402, 317, 14, 87, 178],
    left_pupil: [468], right_pupil: [473],
};

/** The 77 points of one tracked face, in pixels of the picture the tracker saw; null when it isn't one. */
export function measure(points, width, height) {
    const at = (i) => Array.isArray(i) ? mean(i.map(at)) : { x: points[i * 2] * width, y: points[i * 2 + 1] * height };
    if (!(points?.length >= 956)) return null;
    const found = Object.fromEntries(Object.entries(LANDMARKS).map(([name, list]) => [name, list.map(at)]));
    const left = mean(found.left_eye), right = mean(found.right_eye), span = hypot(right.x - left.x, right.y - left.y);
    if (!(span > 1)) return null;
    const axis = { x: (right.x - left.x) / span, y: (right.y - left.y) / span };
    const output = REGIONS.flatMap(([name, flat]) => {
        const count = flat.length / 2, line = found[name];
        // The bridge of the nose: a straight line from its top toward the nose's middle.
        if (name === "nose_crest") {
            const nose = mean(found.nose), reach = (.57 - .445) / (mean(pairs(REGIONS[6][1])).y - .445);
            return Array.from({ length: count }, (_, k) => ({ x: line[0].x + (nose.x - line[0].x) * reach * k / (count - 1), y: line[0].y + (nose.y - line[0].y) * reach * k / (count - 1) }));
        }
        if (count === 1) return line;
        return ARCS.has(name) ? alongLine(line, count) : aroundCentre(line, count, axis);
    });
    return output.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) ? output : null;
}

/** `count` points at equal distances along a line, both ends kept. */
export function alongLine(line, count) {
    const lengths = [0];
    for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1] + hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y));
    const total = lengths.at(-1);
    if (!(total > 0)) return Array.from({ length: count }, () => line[0]);
    let segment = 1;
    return Array.from({ length: count }, (_, k) => {
        const target = total * k / (count - 1);
        while (segment < line.length - 1 && lengths[segment] < target) segment += 1;
        const span = lengths[segment] - lengths[segment - 1], t = span > 0 ? clamp((target - lengths[segment - 1]) / span, 0, 1) : 0, a = line[segment - 1], b = line[segment];
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    });
}

/** Where `count` rays from the middle of a closed shape leave it: the first along `axis`, turning up. */
export function aroundCentre(shape, count, axis) {
    const centre = mean(shape), up = { x: axis.y, y: -axis.x };
    return Array.from({ length: count }, (_, k) => {
        const c = cos(2 * PI * k / count), s = sin(2 * PI * k / count), dx = axis.x * c + up.x * s, dy = axis.y * c + up.y * s;
        let farthest = 0;
        shape.forEach((p, i) => {
            const q = shape[(i + 1) % shape.length], ex = q.x - p.x, ey = q.y - p.y, below = dx * ey - dy * ex;
            if (abs(below) <= 1e-9) return;
            const wx = p.x - centre.x, wy = p.y - centre.y, t = (wx * ey - wy * ex) / below, u = (wx * dy - wy * dx) / below;
            if (u >= -1e-6 && u <= 1 + 1e-6 && t > farthest) farthest = t;
        });
        return { x: centre.x + dx * farthest, y: centre.y + dy * farthest };
    });
}

/** Two eyes as a frame: the middle between them, the way from one to the other, and how far. */
export function eyeFrame(a, b) {
    if (!a || !b) return null;
    const [left, right] = a.x <= b.x ? [a, b] : [b, a], span = hypot(right.x - left.x, right.y - left.y);
    if (!(span > 1) || !Number.isFinite(span)) return null;
    const x = (left.x + right.x) / 2, y = (left.y + right.y) / 2, ax = (right.x - left.x) / span, ay = (right.y - left.y) / span;
    return {
        span, x, y, ax, ay,
        local: (p) => ({ x: ((p.x - x) * ax + (p.y - y) * ay) / span, y: ((p.y - y) * ax - (p.x - x) * ay) / span }),
        point: (p) => ({ x: x + (ax * p.x - ay * p.y) * span, y: y + (ay * p.x + ax * p.y) * span }),
    };
}
export const eyesOf = (points) => [mean(region(points, "left_eye")), mean(region(points, "right_eye"))];

// The same 77 seen in a mirror: left and right change places, and each ray
// and each line runs the other way.
const MIRROR = REGIONS.flatMap(([name, flat]) => {
    const count = flat.length / 2, start = RANGE[name.startsWith("left") ? name.replace("left", "right") : name.replace("right", "left")][0];
    return Array.from({ length: count }, (_, k) => start + (name === "nose_crest" || count === 1 ? k : ARCS.has(name) ? count - 1 - k : (count / 2 - k + count) % count));
});
export const mirrored = (local) => MIRROR.map((from) => ({ x: -local[from].x, y: local[from].y }));
