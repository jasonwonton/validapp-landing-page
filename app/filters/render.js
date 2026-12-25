// Draws one made filter over the camera: its colours, skin, background and
// worn layer through gl-picture.js, then its particles, parts and stickers on
// a plain canvas on top, in the iPhone's order (AuraCamRenderer and
// CameraLensDecorations). lenses/engine.js finds the faces and calls it.
import { centerCrop } from "../camera/photo-pipeline.js";
import { coverMapping, screenFace } from "../lenses/face-geometry.js";
import { clamp, eyeFrame, smooth } from "./face-mesh.js";
import { loadArt } from "./art.js";
import { createFacePaint } from "./face-paint.js";
import { createPicture } from "./gl-picture.js";
import { HeadWarp, isWorn, layerArt, toLinear, wornLayer } from "./head-warp.js";
import { MadeFace, look } from "./made-face.js";
import { needsArt } from "./model.js";
import { drawPart, drawWhole, trustedEyes } from "./parts.js";
import { drawSymbols, particles, stickers } from "./symbols.js";

const { hypot, max, min } = Math;
/** Longest side the live picture is drawn at (the recording's size), and on a slow phone. */
const SIDE = 1280, SMALL_SIDE = 800;
const ON_SKIN = new Set(["face", "forehead", "eyes", "left_eye", "right_eye", "nose", "cheeks", "left_cheek", "right_cheek", "mouth", "chin"]);
const linearColor = (hex) => [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
const tintOf = (recipe) => (recipe.semantic_effects || []).find((effect) => effect.target === "face_skin" && effect.operation === "tint" && (effect.amount ?? 1) > 0) || null;
const isBehind = (part) => part.occlusion_mode === "behind_person";
/** A picture that fills the screen and never moves (a beach). */
const isStill = (part) => part.anchor === "screen" && part.rotation_mode === "upright" && (part.deformation_mode || "rigid") === "rigid" && (part.animation || "none") === "none" && (part.trigger || "always") === "always";

/** What a recipe asks for, worked out once. */
export function plan(recipe) {
    const parts = (recipe.asset_parts || []).filter((part) => part.status === "generated"), flat = parts.filter((part) => !isWorn(part)).sort((a, b) => a.z_index - b.z_index);
    const onSkin = (part) => recipe.compiler === "ai" && part.fit_surface === "skin" && !isBehind(part) && ON_SKIN.has(part.anchor);
    const style = recipe.background_style || "original", options = recipe.face_treatment === "glow_up" ? recipe.face_treatment_options || {} : null;
    const grade = {
        saturation: recipe.saturation ?? 1, contrast: recipe.contrast ?? 1, brightness: recipe.brightness ?? 0, bloom: recipe.bloom_intensity ?? 0,
        vignette: recipe.vignette_intensity ?? 0, wash: recipe.wash_opacity ?? 0, light: linearColor(recipe.highlight_color || "#FFFFFF"), dark: linearColor(recipe.shadow_color || "#000000"),
    };
    const graded = grade.saturation !== 1 || grade.contrast !== 1 || grade.brightness !== 0 || grade.bloom > .01 || grade.vignette > 0 || grade.wash > .001;
    const wall = style === "original" ? null : {
        style, opacity: recipe.background_opacity > .001 ? recipe.background_opacity : 0, levels: recipe.posterize_levels || 0,
        light: linearColor(recipe.background_secondary_color), dark: linearColor(recipe.background_color),
    };
    const tint = tintOf(recipe), layer = wornLayer(recipe), behind = flat.filter(isBehind), whole = !parts.length && recipe.asset_status === "generated";
    const symbols = [["sticker_kind", "sticker_count"], ["particle_kind", "particle_count"]].some(([kind, count]) => recipe[count] > 0 && recipe[kind] !== "none");
    const rim = recipe.outline_enabled ? { color: linearColor(recipe.outline_color), width: recipe.outline_width ?? 0 } : null;
    const inFront = parts.length > behind.length || whole || symbols || graded || tint || options;
    return {
        grade, wall, rim, layer, behind, painted: flat.filter(onSkin), front: flat.filter((part) => !isBehind(part) && !onSkin(part)),
        tint: tint && { color: linearColor(tint.color), amount: tint.amount ?? 1, foundation: tint.opaque_foundation ? 1 : 0 },
        glow: options && { smoothing: toLinear(options.smoothing ?? .18), eyes: options.eye_enlargement ?? 0, cheeks: options.cheek_fullness ?? 0, fitted: options.expression_fitted_cheeks === true },
        whole, everyFace: recipe.tracks_every_face === true,
        /** Needs the whole picture drawn, not only art over it. */
        picture: Boolean(graded || tint || options || layer || wall || rim || behind.length),
        /** Needs to know where the person is; without that, a filter that is mostly behind them is not shown at all. */
        person: Boolean(wall || rim || behind.length), mostlyBehind: behind.some((part) => part.kind === "base") || Boolean(behind.length && behind.length === parts.length || (wall || rim) && !inFront),
        /** Needs to know where the face is: colours and drifting particles don't. (A background: how many people are in front.) */
        face: Boolean(wall || rim || behind.length || tint || options || layer || recipe.sticker_count > 0 && recipe.sticker_kind !== "none" || flat.some((part) => !["screen", "body"].includes(part.anchor)) || whole),
        /** Evens the skin itself, so the camera's own smoothing stays off (CameraSkinPassPolicy); not when it was asked to smooth. */
        treatsFace: Boolean(options && !(options.smoothing > 0)),
    };
}

/** How far the cheeks go out: less on a turned face's far side, and less in a smile (CameraCheekSculpt). */
export function cheekTravel(fullness, face, eyes, axis, mouthOpen, fitted) {
    const travel = .12 * (1 - (1 - clamp(fullness / .1, 0, 1)) ** 2);
    if (!fitted) return travel;
    const offset = Math.abs((eyes.x - face.x - face.width / 2) * axis.x + (eyes.y - face.y - face.height / 2) * axis.y);
    return travel * clamp(1 - 2 * offset / max(1, face.width), .58, 1) * (1 - .42 * clamp(mouthOpen, 0, 1));
}

/** A saved filter ready to draw, its drawing read; null when it can't be drawn here. */
export async function createMadeFilter(filter, { signal } = {}) {
    const art = needsArt(filter.recipe) ? await loadArt(filter.artURL, { signal }) : null;
    if (needsArt(filter.recipe) && !art) return null;
    const wants = plan(filter.recipe);
    let person = null;
    if (wants.person) {
        const { canFindPeople, createPersonFinder } = await import("./person-finder.js");
        if (canFindPeople()) { if (!signal?.aborted) person = createPersonFinder(); } else if (wants.mostlyBehind) return null;
    }
    const renderer = signal?.aborted ? null : createRecipeRenderer({ recipe: filter.recipe, art, person });
    if (!renderer) person?.destroy();
    return renderer;
}

/** Null where this browser can't draw the filter (no WebGL). `art`: its drawing, an ImageBitmap or a canvas; `person`: person-finder.js's. */
export function createRecipeRenderer({ recipe, art = null, person = null } = {}) {
    const wants = plan(recipe);
    let picture = null, losses = 0, side = SIDE;
    if (wants.picture && !(picture = createPicture())) return null;
    const made = new MadeFace(), warp = wants.layer && new HeadWarp(wants.layer), worn = wants.layer && art ? layerArt(wants.layer, art) : null;
    if (wants.layer && !worn) { picture?.destroy(); return null; }
    const tintPaint = wants.tint && createFacePaint(), artPaint = wants.painted.length ? createFacePaint({ forArt: true }) : null;
    let mouths = [], behindSheet = null, skinSheet = null;

    /** One look by the tracker: every face's points, and which of them the lenses follow. */
    function observe({ faces, width, height, anchors, main }, time) {
        const found = faces.map((face, i) => anchors[i] && look(face.points, width, height, anchors[i]));
        const seen = found[main] ?? null;
        made.observe(seen, time);
        person?.people?.(anchors.filter(Boolean));
        if (seen) for (const paint of [tintPaint, artPaint]) paint?.update(seen.local);
        mouths = found.map((one, i) => one && { x: anchors[i].bounds.x + anchors[i].bounds.width / 2, y: anchors[i].bounds.y + anchors[i].bounds.height / 2, mouthOpen: one.mouthOpen, jawOpen: one.jawOpen }).filter(Boolean);
    }

    /** The faces in a picture this size: the main one first (without a `rect` when nobody is there). */
    function place(main, others, video, width, height, mirrored) {
        const mapping = coverMapping(video.videoWidth, video.videoHeight, width, height, mirrored);
        const first = main ? { ...screenFace(main, mapping), yaw: mirrored ? -made.yaw : made.yaw, mouthOpen: made.mouthOpen, jawOpen: made.jawOpen } : { rect: null, mouthOpen: 0, jawOpen: 0 };
        first.eyes = main ? eyeFrame(first.leftEye, first.rightEye) : null;
        const rest = wants.everyFace ? others.map((face) => {
            const x = face.bounds.x + face.bounds.width / 2, y = face.bounds.y + face.bounds.height / 2;
            const mouth = mouths.reduce((best, one) => !best || hypot(one.x - x, one.y - y) < hypot(best.x - x, best.y - y) ? one : best, null);
            return { ...screenFace(face, mapping), yaw: 0, mouthOpen: mouth?.mouthOpen ?? 0, jawOpen: mouth?.jawOpen ?? 0 };
        }) : [];
        return [first, ...rest];
    }

    function tintAt(face, size, mirrored) {
        if (!wants.tint || !face.eyes || !tintPaint.ready || face.rect.width < size.width * .08) return null;
        const { eyes, rect } = face, [x, y, w, h] = tintPaint.box, side = mirrored ? -1 : 1;
        return {
            ...wants.tint, stencil: { canvas: tintPaint.canvas, version: tintPaint.version, box: [x * side, y, w * side, h] }, at: [eyes.x, eyes.y, eyes.ax, eyes.ay],
            patches: tintPaint.cheeks.flatMap((cheek) => { const p = eyes.point({ x: cheek.x * side, y: cheek.y }); return [p.x, p.y, rect.width * .064, rect.height * .05]; }),
        };
    }

    function glowAt(faces) {
        const treated = wants.glow ? faces.filter((face) => face.rect) : [];
        if (!treated.length) return null;
        const boxes = [], ends = [], shapes = [], growth = 1.05 * wants.glow.eyes;
        for (const face of treated) {
            const { rect } = face, eyes = trustedEyes(rect, face.leftEye, face.rightEye);
            boxes.push(rect.x, rect.y, rect.width, rect.height);
            if (!eyes) { ends.push(0, 0, 0, 0); shapes.push(0, 0, 0, 0); continue; }
            const { left, right, distance } = eyes, axis = { x: (right.x - left.x) / distance, y: (right.y - left.y) / distance }, middle = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
            const drop = face.mouth ? (face.mouth.y - middle.y) * axis.x - (face.mouth.x - middle.x) * axis.y : rect.height * .43;
            ends.push(left.x, left.y, right.x, right.y);
            shapes.push(cheekTravel(wants.glow.cheeks, rect, middle, axis, face.mouthOpen, wants.glow.fitted), growth / ((1 + growth) * .72), clamp(drop, rect.height * .31, rect.height * .56), 0);
        }
        return { boxes, eyes: ends, shapes, smoothing: wants.glow.smoothing, reach: [.45, .24] };
    }

    /** Parts behind the person, on a sheet the shape of the picture. */
    function drawBehind(faces, size, time) {
        behindSheet ??= document.createElement("canvas").getContext("2d");
        // Handing a sheet to the graphics chip costs more than drawing it: one
        // that never moves is made once, and a moving one is kept smaller.
        const { canvas } = behindSheet, still = wants.behind.every(isStill), scale = still ? 1 : min(1, SMALL_SIDE / max(size.width, size.height));
        const w = Math.round(size.width * scale), h = Math.round(size.height * scale);
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } else if (still) return { canvas, version: behindSheet.version };
        else { behindSheet.setTransform(1, 0, 0, 1, 0, 0); behindSheet.clearRect(0, 0, w, h); }
        behindSheet.setTransform(w / size.width, 0, 0, h / size.height, 0, 0);
        for (const face of faces) for (const part of wants.behind) drawPart(behindSheet, part, art, face, size, time);
        behindSheet.version = (behindSheet.version || 0) + 1;
        return { canvas, version: behindSheet.version };
    }

    /** Paint on the skin: only what lies on it, never over the eyes or teeth. */
    function drawPainted(ctx, face, size, time, mirrored) {
        if (!face.eyes || !artPaint.ready) return;
        const { rect } = face, box = { x: rect.x - rect.width * .3, y: rect.y - rect.height * .4, width: rect.width * 1.6, height: rect.height * 1.9 }, scale = min(1, 640 / box.width);
        skinSheet ??= document.createElement("canvas").getContext("2d");
        const { canvas } = skinSheet, w = max(1, Math.ceil(box.width * scale)), h = max(1, Math.ceil(box.height * scale));
        if (canvas.width < w || canvas.height < h) { canvas.width = max(w, canvas.width); canvas.height = max(h, canvas.height); }
        skinSheet.setTransform(1, 0, 0, 1, 0, 0); skinSheet.clearRect(0, 0, canvas.width, canvas.height);
        skinSheet.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale);
        for (const part of wants.painted) drawPart(skinSheet, part, art, face, size, time);
        artPaint.keep(skinSheet, face.eyes, mirrored);
        ctx.drawImage(canvas, 0, 0, w, h, box.x, box.y, box.width, box.height);
    }

    function drawPicture(ctx, main, others, { video, base, width, height, mirrored, time, preview, check }) {
        if (picture.lost) {
            // Taken by the phone: once more, then the filter is dropped.
            picture = (losses += 1) < 3 ? createPicture() : null;
            if (!picture) return false;
        }
        const crop = centerCrop(video.videoWidth, video.videoHeight, width / height), scale = preview ? min(1, side / max(width, height), crop.height / height) : 1;
        const size = { width: max(1, Math.round(width * scale)), height: max(1, Math.round(height * scale)) }, faces = place(main, others, video, size.width, size.height, mirrored);
        const mask = person?.mask(time, { crop, video, mirrored, still: !preview, main }) ?? null;
        if (preview) person?.look?.(video, time);
        const shown = {
            grade: wants.grade, wall: wants.wall, rim: wants.rim, person: mask, tint: tintAt(faces[0], size, mirrored), glow: glowAt(faces),
            behind: mask && wants.behind.length ? drawBehind(faces, size, time) : null, worn: null,
        };
        const layer = warp?.place(made, faces[0].eyes, { mirror: mirrored, time: preview ? time : null, now: time });
        if (layer) shown.worn = { ...layer, art: worn };
        const drawn = picture.draw(preview ? base || video : ctx.canvas, size.width, size.height, shown, preview && !base
            ? { crop: { x: crop.x / video.videoWidth, y: crop.y / video.videoHeight, width: crop.width / video.videoWidth, height: crop.height / video.videoHeight }, mirrored } : { check });
        if (drawn) ctx.drawImage(drawn, 0, 0, width, height);
        return Boolean(drawn);
    }

    return {
        wants, observe,
        /** For tests and the slow-phone check: waits for the picture to be drawn. */
        finish() { picture?.finish(); },
        get failed() { return wants.picture && !picture || wants.mostlyBehind && Boolean(person?.failed); },
        /** A slow phone: the live picture is drawn smaller, then without its background. False when there is nothing left to save. */
        lighten() {
            if (wants.picture && side !== SMALL_SIDE) side = SMALL_SIDE;
            else if (person && !person.failed && !wants.mostlyBehind) person.giveUp();
            else return false;
            return true;
        },
        /**
         * Draws the filter on `ctx`, which is over the video (`preview`) or
         * holds a frame of it. `main` and `others` are the tracker's faces;
         * `base` is the picture already treated by smooth skin. Answers
         * whether the whole picture was drawn, and whether anything was.
         */
        render(ctx, width, height, { video, base = null, main, others = [], mirrored = false, time, preview = true, check = false }) {
            const covers = wants.picture && drawPicture(ctx, main, others, { video, base, width, height, mirrored, time, preview, check });
            const size = { width, height }, [first, ...rest] = place(main, others, video, width, height, mirrored);
            let drawn = covers;
            if (recipe.particle_count > 0 && recipe.particle_kind !== "none") { drawSymbols(ctx, recipe.particle_kind, recipe.particle_color, particles(recipe, size, time), .62); drawn = true; }
            if (art) {
                if (wants.painted.length && first.rect) { drawPainted(ctx, first, size, time, mirrored); drawn = true; }
                for (const face of [first, ...rest]) for (const part of wants.front) drawn = drawPart(ctx, part, art, face, size, time) || drawn;
                if (wants.whole) { drawWhole(ctx, recipe, art, first.rect ? { rect: first.rect } : null, size, time); drawn = true; }
            }
            if (recipe.sticker_count > 0 && recipe.sticker_kind !== "none") { drawSymbols(ctx, recipe.sticker_kind, recipe.sticker_color, stickers(recipe, first.rect, size, time)); drawn = true; }
            return { covers, drawn };
        },
        destroy() { picture?.destroy(); picture = null; person?.destroy?.(); },
    };
}
