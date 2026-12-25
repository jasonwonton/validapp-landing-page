// A filter's drawing worn as a mask (face-template-v1) or painted on the whole
// head (head-template-v2): which corner of the drawing goes where on the live
// face, and how much of it shows. gl-picture.js puts it on the picture. The
// iPhone's CameraFaceMaskStage.
import { FADE, clamp, faceTemplate, liveVertices, region, smooth, unfolded } from "./face-mesh.js";
import { crop } from "./parts.js";

export const isWorn = (part) => part.status === "generated" && ["face_mask", "look_layer"].includes(part.fit_surface);

/** The one layer a recipe wears, and the head it was painted on; null when it has none this browser knows. */
export function wornLayer(recipe) {
    const part = (recipe.asset_parts || []).find(isWorn);
    if (!part) return null;
    const template = faceTemplate(part.template), layer = part.fit_surface === "look_layer";
    if (!template || layer !== (template.name === "head-template-v2")) return null;
    // A look keeps only the openings it names; a whole mask shows the person's eyes and mouth.
    return { part, template, holes: layer ? part.look_holes || [] : ["eyes", "mouth"], rigid: layer && Boolean(part.look_style) && part.look_style !== "makeup" };
}

/** The layer's own picture, square, and the colour of its skin: see-through parts keep the real face's. */
export function layerArt(layer, art) {
    const tile = crop(layer.part, art);
    if (!tile) return null;
    const side = Math.max(tile.width, tile.height) > 700 ? 1024 : 512, canvas = document.createElement("canvas");
    canvas.width = canvas.height = side;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    // A mask painted flat is softened a little, or every pore of the drawing shows.
    if (layer.part.fit_surface === "face_mask") ctx.filter = `blur(${.8 * side / 768}px)`;
    ctx.drawImage(art, tile.x, tile.y, tile.width, tile.height, 0, 0, side, side);
    ctx.filter = "none";
    return { canvas, version: 1, skin: cheekColor(ctx, layer.template, side) };
}

/** Linear red, green and blue of the drawing's two cheeks; null when it paints none (a hat, glasses). */
function cheekColor(ctx, template, side) {
    const at = (name) => { const points = region(template.points, name); return { x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length }; };
    const left = at("left_eye"), right = at("right_eye"), mouth = at("outer_lips"), size = Math.max(1, Math.round(Math.abs(right.x - left.x) * .3 * side));
    const sum = [0, 0, 0, 0];
    for (const eye of [left, right]) {
        const x = eye.x + (mouth.x - eye.x) * .1, y = eye.y * .4 + mouth.y * .6, { data } = ctx.getImageData(Math.round(x * side - size / 2), Math.round(y * side - size / 2), size, size);
        for (let i = 0; i < data.length; i += 4) { const a = data[i + 3] / 255; sum[3] += a; for (let c = 0; c < 3; c++) sum[c] += toLinear(data[i + c] / 255) * a; }
    }
    return sum[3] / (2 * size * size) > .05 ? sum.slice(0, 3).map((value) => value / sum[3]) : null;
}
export const toLinear = (value) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;

/** How much of the layer a face this turned should show. */
export const shownAt = (yaw, folded) => folded > FADE.folded ? 0 : 1 - smooth((Math.abs(yaw) - FADE.yawStart) / (FADE.yawEnd - FADE.yawStart));

/** The layer on a live face, for gl-picture.js; it fades as the head turns or is lost. */
export class HeadWarp {
    constructor(layer) { this.layer = layer; this.strength = 0; this.at = null; this.held = null; }
    /**
     * `face`: the MadeFace; `eyes`: its eyeFrame in the picture (null: nobody);
     * `time` in seconds, or null for a picture that is kept: it has the layer
     * as the live picture has it now, or, with none running, in full.
     */
    place(face, eyes, { mirror = false, time = null, now = time } = {}) {
        const { template, rigid, holes } = this.layer, seen = eyes && now - face.seenAt <= FADE.hold;
        const measured = eyes && face.points(eyes, { mirror, rigid }), live = measured && liveVertices(template, measured, rigid);
        const mesh = live && unfolded(template, live), target = mesh && seen ? shownAt(face.yaw, mesh.folded) : 0;
        const kept = this.at !== null && now - this.at < .5 ? this.strength : target;
        if (time === null) { if (!mesh || kept <= .01) return null; } else {
            const step = this.at === null ? 1 : clamp(time - this.at, 0, .2) / FADE.seconds;
            this.at = time; this.strength += clamp(target - this.strength, -step, step);
            if (!mesh || this.strength <= .01) return null;
        }
        const size = live.length, vertices = new Float32Array(size * 5);
        live.forEach((p, i) => vertices.set([p.x, p.y, template.vertices[i].x, template.vertices[i].y, template.opacity[i]], i * 5));
        const ring = (name) => { const points = region(measured, name); return new Float32Array([...points, points[0]].flatMap((p) => [p.x, p.y])); };
        const xs = measured.map((p) => p.x), ys = measured.map((p) => p.y), x = Math.min(...xs), y = Math.min(...ys);
        return {
            vertices, order: new Uint16Array(mesh.triangles.flat()), folded: mesh.folded, strength: time === null ? kept : this.strength, holes, rigid, eyes,
            rings: { left: ring("left_eye"), right: ring("right_eye"), lips: ring("inner_lips") },
            rect: { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y },
        };
    }
}
