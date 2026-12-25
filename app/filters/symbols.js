// A filter's own stickers and particles (the iPhone's CameraSymbolDecorations
// and CameraDecorationGlyph): where each one is, and the shapes. The iPhone
// draws SF Symbols, which are Apple's; these are the web's shapes at their sizes.
const { sin, cos, abs, max, PI } = Math;

// Each shape: its box on the 24 grid it is drawn on, how wide it is in point
// sizes, its outline, and the width of a line drawn over it (0: filled only).
const SHAPES = {
    heart: [2.4, 3.35, 19.2, 17.3, 1.01, "M12 20.65C6.1 16.65 2.4 13.05 2.4 8.65 2.4 5.65 4.6 3.35 7.45 3.35 9.35 3.35 11 4.35 12 6.05 13 4.35 14.65 3.35 16.55 3.35 19.4 3.35 21.6 5.65 21.6 8.65 21.6 13.05 17.9 16.65 12 20.65Z"],
    star: [2.49, 2.95, 19.02, 18.09, 1.125, "M12 2.95L14.59 9.39L21.51 9.86L16.18 14.31L17.88 21.04L12 17.35L6.12 21.04L7.82 14.31L2.49 9.86L9.41 9.39Z"],
    sparkle: [2.85, 1.68, 18.2, 20.5, .93, "M13.95 7.98C14.86 12.38 16.65 14.17 21.05 15.08C16.65 15.98 14.86 17.77 13.95 22.18C13.04 17.77 11.25 15.98 6.85 15.08C11.25 14.17 13.04 12.38 13.95 7.98ZM6.15 5.08C6.57 7.12 7.4 7.95 9.45 8.38C7.4 8.8 6.57 9.63 6.15 11.68C5.73 9.63 4.9 8.8 2.85 8.38C4.9 7.95 5.73 7.12 6.15 5.08ZM11.85 1.68C12.09 2.85 12.57 3.33 13.75 3.58C12.57 3.82 12.09 4.3 11.85 5.48C11.61 4.3 11.13 3.82 9.95 3.58C11.13 3.33 11.61 2.85 11.85 1.68Z"],
    flame: [4, 1.7, 16, 20.73, .835, "M6.6 1.83C9.5 1.13 13.6 2.13 16.2 4.33C18.9 6.63 20 10.23 20 13.53C20 18.63 16.6 22.43 12 22.43C7.5 22.43 4 19.13 4 14.63C4 12.13 4.9 10.13 5.6 8.23C5.8 7.53 6.1 7.03 6.6 7.03C7.6 7.03 8.3 8.03 8.7 9.03C8.9 6.73 7.8 4.43 6.2 2.83C5.8 2.42 6 1.83 6.6 1.83ZM11.9 11.23C13.2 12.53 14 14.33 14 16.13C14 18.23 12.9 19.73 11.4 19.73C9.9 19.73 8.9 18.43 8.9 16.93C8.9 15.53 9.4 14.33 10.3 13.53C10.5 14.13 10.8 14.63 11.2 14.93C11.1 13.53 11.3 12.23 11.9 11.23Z"],
    cloud: [1, 4.5, 22, 14.6, 1.195, "M6.2 19.1A5.2 5.2 0 0 1 5.1 8.8A7.2 7.2 0 0 1 18.6 9.6A4.8 4.8 0 0 1 18.2 19.1Z"],
    flower: [2, 2, 20, 18.4, 1.18, "M12 12.2C8.4 12.2 6.6 9.6 6.6 6.4L6.6 3.6L9.2 5.3L12 2L14.8 5.3L17.4 3.6L17.4 6.4C17.4 9.6 15.6 12.2 12 12.2ZM11.1 11.6L12.9 11.6L12.9 20.4L11.1 20.4ZM11.6 20.4C6.2 20.4 2.6 17.6 2 13.4C7.2 13 11 15.4 11.6 20.4ZM12.4 20.4C17.8 20.4 21.4 17.6 22 13.4C16.8 13 13 15.4 12.4 20.4Z"],
    snow: [2.6, 1.6, 18.8, 20.8, .895, "M12 1.6V22.4M3 6.8L21 17.2M21 6.8L3 17.2M8.9 3.4L12 6.2L15.1 3.4M8.9 20.6L12 17.8L15.1 20.6M3.2 10.6L7.1 9.2L6.4 5.1M20.8 13.4L16.9 14.8L17.6 18.9M20.8 10.6L16.9 9.2L17.6 5.1M3.2 13.4L7.1 14.8L6.4 18.9", 1.9],
    bubble: [2, 2, 20, 20, 1.01, "M12 2A10 10 0 1 0 12 22A10 10 0 1 0 12 2Z"],
    confetti: [2, 2, 20, 20, 1.14, "M10.6 2.6Q12 1.4 13.4 2.6L21.4 10.6Q22.6 12 21.4 13.4L13.4 21.4Q12 22.6 10.6 21.4L2.6 13.4Q1.4 12 2.6 10.6Z"],
};
const outlines = new Map();
const outline = (kind) => { if (!outlines.has(kind)) outlines.set(kind, new Path2D(SHAPES[kind][5])); return outlines.get(kind); };
const fraction = (value) => abs(value) % 1;

/** Where every particle is: they drift up the picture and start again at the bottom. */
export function particles(recipe, { width, height }, time) {
    const size = Math.min(width, height) * recipe.particle_size;
    return Array.from({ length: recipe.particle_count }, (_, i) => ({
        x: fraction(sin((i + 1) * 12.9898) * 43_758.5453) * width,
        y: (1 - (fraction(sin((i + 3) * 7.231) * 13_579.246) + time * recipe.particle_speed * .09) % 1) * height,
        size: size * (.72 + (i % 4) * .12),
    }));
}

/** Stickers circling above the face, or above the middle when nobody is there. */
export function stickers(recipe, face, { width, height }, time) {
    const short = Math.min(width, height), at = face ? { x: face.x + face.width / 2, y: face.y } : { x: width * .5, y: height * .31 };
    const radius = short * recipe.sticker_orbit_radius, size = short * recipe.sticker_size;
    return Array.from({ length: recipe.sticker_count }, (_, i) => {
        const angle = i / max(1, recipe.sticker_count) * PI * 2 + time * recipe.sticker_speed;
        return { x: at.x + cos(angle) * radius, y: at.y + sin(angle) * radius * .55, size };
    });
}

export function drawSymbols(ctx, kind, color, places, alpha = 1) {
    if (!places.length) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    for (const place of places) (kind === "butterfly" ? butterfly : kind === "fireball" ? fireball : glyph)(ctx, SHAPES[kind] ? kind : "sparkle", color, place);
    ctx.restore();
}

function glyph(ctx, kind, color, { x, y, size }) {
    const [left, top, width, height, wide, , line = 0] = SHAPES[kind], scale = max(8, size) * wide / width;
    ctx.save();
    ctx.translate(x, y); ctx.scale(scale, scale); ctx.translate(-left - width / 2, -top - height / 2);
    ctx.fillStyle = ctx.strokeStyle = color;
    if (line) { ctx.lineWidth = line; ctx.lineCap = ctx.lineJoin = "round"; ctx.stroke(outline(kind)); } else ctx.fill(outline(kind), "evenodd");
    ctx.restore();
}

function butterfly(ctx, _kind, color, { x, y, size: point }) {
    const size = max(8, point) * 1.5, whole = ctx.globalAlpha;
    const wing = (dx, dy, width, height, angle, fill, alpha = 1) => {
        ctx.beginPath(); ctx.fillStyle = fill; ctx.globalAlpha = whole * alpha;
        ctx.ellipse(x + dx * size, y + dy * size, width * size / 2, height * size / 2, angle, 0, PI * 2); ctx.fill();
    };
    for (const side of [-1, 1]) {
        wing(.25 * side, -.13, .48, .38, -.5 * side, color);
        wing(.19 * side, .17, .32, .26, .6 * side, color);
        wing(.27 * side, -.15, .16, .12, -.5 * side, "#FFF", .45);
    }
    ctx.globalAlpha = whole;
    ctx.fillStyle = ctx.strokeStyle = darker(color);
    ctx.beginPath(); ctx.roundRect(x - size * .04, y - size * .24, size * .08, size * .5, size * .04); ctx.fill();
    ctx.lineWidth = max(1, size * .03); ctx.lineCap = "round"; ctx.beginPath();
    for (const side of [-1, 1]) { ctx.moveTo(x, y - size * .22); ctx.lineTo(x + side * size * .12, y - size * .4); }
    ctx.stroke();
}
const darker = (hex) => `rgb(${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * .4)).join()})`;

function fireball(ctx, _kind, color, { x, y, size }) {
    const wide = max(12, size), r = wide / 2, whole = ctx.globalAlpha;
    const dot = (cx, cy, radius, fill, alpha) => { ctx.globalAlpha = whole * alpha; ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(cx, cy, radius, 0, PI * 2); ctx.fill(); };
    ctx.save();
    ctx.shadowColor = `${color}B8`; ctx.shadowBlur = wide * .28;
    ctx.globalAlpha = whole * .82; ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(x - r * .58, y + r * .28);
    ctx.bezierCurveTo(x - r * .48, y + r * .9, x - r * .18, y + r * 1.35, x, y + r * 1.7);
    ctx.bezierCurveTo(x + r * .22, y + r * 1.2, x + r * .48, y + r * .76, x + r * .58, y + r * .28);
    ctx.fill();
    dot(x, y, r, color, 1);
    ctx.shadowColor = "transparent";
    dot(x, y, wide * .26, "#FC0", .96);
    dot(x - r * .5 + wide * .09, y - r * .48 + wide * .09, wide * .09, "#FFF", .88);
    ctx.restore();
}
