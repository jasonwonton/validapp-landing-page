// Where each piece of a filter's drawing goes on a face: the iPhone's
// lensPartPlacement, CameraWearableLandmarks, CameraHeadwearAnchor and
// CameraArticulatedParts. Everything is in pixels of the picture, y down;
// yaw is the head's turn in radians, up when the face turns to the right.
import { clamp, smooth } from "./face-mesh.js";

const { hypot, sin, cos, abs, max, min, atan2 } = Math;
const midX = (r) => r.x + r.width / 2, midY = (r) => r.y + r.height / 2;
const holds = (r, p) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;
const outset = (r, by) => ({ x: r.x - r.width * by, y: r.y - r.height * by, width: r.width * (1 + 2 * by), height: r.height * (1 + 2 * by) });

/** 0 to 1 for a part's trigger, or null when it isn't drawn. */
export function activation(part, { mouthOpen = 0, jawOpen = 0 } = {}) {
    const amount = part.trigger === "mouth_open" ? mouthOpen : part.trigger === "jaw_open" ? jawOpen : null;
    if (amount === null) return 1;
    const threshold = part.trigger_threshold ?? 0, value = clamp((amount - threshold) / max(.05, 1 - threshold), 0, 1);
    return value > .01 ? value : null;
}

/** Eyes a face could really have, left first; null for a slip of the tracker. */
export function trustedEyes(face, a, b) {
    if (!a || !b) return null;
    const near = outset(face, .1), distance = hypot(a.x - b.x, a.y - b.y);
    if (!holds(near, a) || !holds(near, b) || distance < face.width * .16 || distance > face.width * .72) return null;
    return a.x < b.x ? { left: a, right: b, distance } : { left: b, right: a, distance };
}

/** The points things are worn on, each with a fallback from the face's box. */
export function wearable({ rect: face, leftEye: a, rightEye: b, nose: tip, mouth: lips }) {
    const eyes = trustedEyes(face, a, b), at = (x, y) => ({ x: face.x + face.width * x, y: face.y + face.height * y });
    const left = eyes?.left ?? at(.31, .35), right = eyes?.right ?? at(.69, .35);
    const middle = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 }, mouth = lips ?? at(.5, .79);
    const dx = mouth.x - middle.x, dy = mouth.y - middle.y, length = dx * dx + dy * dy;
    const along = tip && length > 1 ? ((tip.x - middle.x) * dx + (tip.y - middle.y) * dy) / length : 0;
    const nose = tip && holds(face, tip) && along >= .12 && along <= .85 ? tip : { x: middle.x + dx * .52, y: middle.y + dy * .52 };
    // Along and across the line of the eyes, so a cheek doesn't slide when the head tips.
    const far = hypot(right.x - middle.x, right.y - middle.y) || 1, ux = (right.x - middle.x) / far, uy = (right.y - middle.y) / far;
    const across = (dx * ux + dy * uy) * .35, down = (dy * ux - dx * uy) * .48;
    const cheek = (eye) => ({ x: eye.x + .2 * (eye.x - middle.x) + across * ux - down * uy, y: eye.y + .2 * (eye.y - middle.y) + across * uy + down * ux });
    return {
        mouth, nose, leftEye: left, rightEye: right, eyes: middle, leftCheek: cheek(left), rightCheek: cheek(right),
        eyeDistance: max(face.width * .2, hypot(right.x - left.x, right.y - left.y)), measured: eyes?.distance ?? null,
    };
}

/** The middle of something worn on the head: it sits over the skull, which turns less than the face. */
export function headwear(face, a, b, across, up, yaw = 0) {
    if (!a || !b) return null;
    const [left, right] = a.x < b.x ? [a, b] : [b, a], dx = right.x - left.x, dy = right.y - left.y, distance = hypot(dx, dy);
    if (!(face.width > 0) || distance < .2 * face.width || distance > .75 * face.width) return null;
    const x = (left.x + right.x) / 2, y = (left.y + right.y) / 2;
    const shift = clamp(1.72 * (midX(face) - x) * min(1, abs(yaw) * 2) - .5 * sin(yaw) * face.width, -face.width * .24, face.width * .24);
    const side = across * face.width + shift, above = (.34 - up) * face.height;
    return { x: x + (dx * side + dy * above) / distance, y: y + (dy * side - dx * above) / distance };
}

const onScalp = (part) => part.fit_surface === "scalp" || part.fit_surface === "perking_ears";
/** How far a hat's brim wraps round the head: wider ones reach the temples. */
export function scalpDepth(anchor, scale) {
    if (anchor === "face") return .88;
    return anchor === "head" ? .74 * smooth((scale - .66) / .38) : 0;
}
export const projectedSpan = (yaw, depth) => hypot(cos(yaw), depth * sin(yaw));
/** Details on a curved crown travel toward the far temple as the head turns. */
export const projectedPosition = (fraction, yaw) => fraction + .27 * smooth((abs(yaw) - .1) / .16) * sin(yaw) * 4 * fraction * (1 - fraction);

/**
 * One part on one face: `rect` is where its picture goes, `transform` (canvas
 * order) turns and squeezes it about its own middle, as renderer 11 does.
 * `face`: { rect, leftEye, rightEye, nose, mouth, yaw, mouthOpen }.
 */
export function placePart(part, image, face, { width, height }, active = 1, time = 0, body = null) {
    const { rect } = face, at = wearable(face), fallbackBody = body ?? { x: width * .22, y: rect.y + rect.height, width: width * .56, height: height * .62 };
    const w = rect.width, h = rect.height, centre = midX(rect), ear = at.eyes.y + (at.nose.y - at.eyes.y) * .55, short = min(width, height);
    const [x, y, across, down = h] = {
        around_head: [centre, midY(rect) - h * .08, w * 1.18],
        head: [centre, rect.y - h * .04, w],
        forehead: [centre + (part.fit_surface === "forehead_sticker" ? (at.eyes.x - centre) * .72 : 0), rect.y + h * .2, w],
        eyes: [at.eyes.x, at.eyes.y, (part.fit_surface === "illustrated_iris" ? at.measured ?? at.eyeDistance : at.eyeDistance) * 2.3],
        left_eye: [at.leftEye.x, at.leftEye.y, at.eyeDistance * .82],
        right_eye: [at.rightEye.x, at.rightEye.y, at.eyeDistance * .82],
        ears: [centre, rect.y + h * .02, w * 1.1],
        left_ear: [rect.x - w * .02, ear, w * .38],
        right_ear: [rect.x + w * 1.02, ear, w * .38],
        nose: [at.nose.x, at.nose.y, w],
        cheeks: [(at.leftCheek.x + at.rightCheek.x) / 2, (at.leftCheek.y + at.rightCheek.y) / 2, w],
        left_cheek: [at.leftCheek.x, at.leftCheek.y, w * .34],
        right_cheek: [at.rightCheek.x, at.rightCheek.y, w * .34],
        mouth: [at.mouth.x, at.mouth.y, w],
        chin: [centre, rect.y + h * .98, w],
        body: [midX(fallbackBody), midY(fallbackBody), fallbackBody.width, fallbackBody.height],
        screen: [width / 2, height / 2, short, short],
    }[part.anchor] ?? [centre, midY(rect), w];

    const phase = sin(time * 2.6), yaw = clamp(face.yaw || 0, -.9, .9), mouth = face.mouthOpen || 0;
    let drawnWidth = across * part.scale * (part.trigger === "always" ? 1 : .72 + .28 * active) * (part.animation === "pulse" ? 1 + phase * .07 : 1);
    let drawnHeight = drawnWidth * image.height / max(1, image.width);
    const bob = part.animation === "bob" ? phase * down * .035 : 0;
    const turn = (part.rotation_mode === "upright" ? 0 : atan2(at.rightEye.y - at.leftEye.y, at.rightEye.x - at.leftEye.x)) + (part.animation === "wobble" ? phase * .08 : 0);
    let squeeze = 1, slant = 0;
    if (part.deformation_mode === "face_perspective") {
        squeeze = max(.58, projectedSpan(yaw, onScalp(part) ? scalpDepth(part.anchor, part.scale) : 0));
        slant = yaw * .12;
    } else if (part.deformation_mode === "mouth_stretch") {
        drawnHeight *= .76 + max(.24, mouth * .55);
        drawnWidth *= 1 - min(.12, mouth * .12);
    }
    const head = part.anchor === "head" ? headwear(rect, face.leftEye, face.rightEye, part.x_offset, part.y_offset, onScalp(part) ? yaw : 0) : null;
    const middle = head ? { x: head.x, y: head.y + bob } : { x: x + part.x_offset * across, y: y + part.y_offset * down + bob };
    const c = cos(turn), s = sin(turn), a = c * squeeze + s * slant, b = s, m = -s * squeeze + c * slant, d = c;
    return {
        rect: { x: middle.x - drawnWidth / 2, y: middle.y - drawnHeight / 2, width: drawnWidth, height: drawnHeight },
        transform: [a, b, m, d, middle.x - a * middle.x - m * middle.y, middle.y - b * middle.x - d * middle.y],
        yaw, points: at,
    };
}

/** The piece of the drawing a part uses, in pixels. */
export function crop(part, { width, height }) {
    const x = Math.floor((part.atlas_x ?? 0) * width), y = Math.floor((part.atlas_y ?? 0) * height);
    const right = min(width, Math.ceil(((part.atlas_x ?? 0) + (part.atlas_width ?? 1)) * width)), bottom = min(height, Math.ceil(((part.atlas_y ?? 0) + (part.atlas_height ?? 1)) * height));
    return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}

/** Draws one part. `part.fit_surface` "scalp" wraps over the head on a turn; "perking_ears" perk up with the mouth. */
export function drawPart(ctx, part, art, face, size, time, body) {
    const active = activation(part, face), tile = active && crop(part, art);
    if (!tile || (!face.rect && !["screen", "body"].includes(part.anchor))) return false;
    // With nobody in the picture, only things that aren't worn are drawn.
    const wearer = face.rect ? face : { rect: { x: size.width * .34, y: size.height * .2, width: size.width * .32, height: size.height * .22 } };
    const { rect, transform, yaw } = placePart(part, tile, wearer, size, active, time, body);
    const draw = (x, width, from = 0, share = 1) => ctx.drawImage(art, tile.x + tile.width * from, tile.y, tile.width * share, tile.height, x, rect.y, width, rect.height);
    ctx.save();
    ctx.transform(...transform);
    ctx.imageSmoothingQuality = "high";
    if (part.fit_surface === "perking_ears" && part.anchor === "head" && part.trigger === "always") {
        for (const side of [-1, 1]) {
            const root = { x: midX(rect) + side * rect.width * .32, y: rect.y + rect.height * .88 }, fraction = .5 + side * .32;
            ctx.save();
            ctx.translate(root.x + (projectedPosition(fraction, yaw) - fraction) * rect.width * .5, root.y);
            ctx.scale(1 - side * .23 * sin(yaw), 1 - side * .09 * sin(yaw));
            ctx.rotate(side * (.12 - .3 * clamp(face.mouthOpen || 0, 0, 1)));
            ctx.translate(-root.x, -root.y);
            draw(side < 0 ? rect.x : midX(rect), rect.width / 2, side < 0 ? 0 : .5, .5);
            ctx.restore();
        }
    } else if (part.fit_surface === "scalp" && part.deformation_mode === "face_perspective" && abs(yaw) > .1) {
        ctx.globalAlpha *= active;
        for (let strip = 0; strip < 4; strip++) {
            const from = projectedPosition(strip / 4, yaw) * rect.width, to = projectedPosition((strip + 1) / 4, yaw) * rect.width;
            draw(rect.x + from, to - from, strip / 4, 1 / 4);
        }
    } else {
        ctx.globalAlpha *= active;
        draw(rect.x, rect.width);
    }
    ctx.restore();
    return true;
}

/** Filters from before parts: one picture above the head, or over the body. */
export function drawWhole(ctx, recipe, art, face, size, time, body = null) {
    const short = min(size.width, size.height), phase = sin(time * 2.2), onBody = recipe.asset_placement === "body";
    const rect = (onBody && body) || face?.rect || (onBody ? { x: size.width * .22, y: size.height * .12, width: size.width * .56, height: size.height * .76 }
        : { x: size.width * .34, y: size.height * .2, width: size.width * .32, height: size.height * .22 });
    const height = (onBody ? max(rect.height * 1.18, short * .58) : max(rect.height * 2.15, short * .3)) * recipe.asset_scale * (recipe.asset_animation === "pulse" ? 1 + phase * .08 : 1);
    const width = height * art.width / art.height;
    ctx.save();
    ctx.translate(midX(rect), midY(rect) + recipe.asset_vertical_offset * short + (recipe.asset_animation === "bob" ? phase * short * .025 : 0));
    if (recipe.asset_animation === "wobble") ctx.rotate(phase * .09);
    ctx.drawImage(art, -width / 2, -height / 2, width, height);
    ctx.restore();
}
