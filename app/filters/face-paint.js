// Where paint may go on a face: its skin from the jaw to the brow line,
// without the eyes, the brows and the mouth (the iPhone's CameraFacePaint). A
// small see-through picture in the face's own frame, drawn again only when the
// tracker has looked again.

const LOOPS = {
    jaw: [127, 234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454, 356],
    eyes: [[33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382]],
    brows: [[70, 63, 105, 66, 107, 55, 65, 52, 53, 46], [336, 296, 334, 293, 300, 276, 283, 282, 295, 285]],
    lips: [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146],
    innerLips: [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95],
};
/** The picture's box, in eye spans from the middle of the eyes, and its size. */
const BOX = [-1.6, -1.35, 3.2, 3.7], PER_SPAN = 64;
const WIDTH = BOX[2] * PER_SPAN, HEIGHT = Math.round(BOX[3] * PER_SPAN);
const centre = (points) => ({ x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length });

const sheet = () => { const canvas = document.createElement("canvas"); canvas.width = WIDTH; canvas.height = HEIGHT; return { canvas, ctx: canvas.getContext("2d", { willReadFrequently: true }) }; };

/** `forArt`: drawn paint may cover the lips, never an open mouth. */
export function createFacePaint({ forArt = false } = {}) {
    const hard = sheet(), soft = sheet();
    const paint = { canvas: soft.canvas, box: BOX, version: 0, ready: false, cheeks: null };
    /** `local(i)`: the tracker's point `i` in eye spans from the middle of the eyes. */
    paint.update = (local) => {
        const at = (list) => list.map(local), { ctx } = hard;
        const jaw = at(LOOPS.jaw), eyes = LOOPS.eyes.map(at), brows = LOOPS.brows.map(at), lips = at(LOOPS.lips);
        const trace = (points) => { ctx.beginPath(); points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); };
        const cut = (points, padding) => { trace(points); ctx.closePath(); ctx.lineWidth = padding; ctx.fill(); ctx.stroke(); };
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = "source-over"; ctx.clearRect(0, 0, WIDTH, HEIGHT);
        ctx.setTransform(PER_SPAN, 0, 0, PER_SPAN, -BOX[0] * PER_SPAN, -BOX[1] * PER_SPAN);
        ctx.lineJoin = ctx.lineCap = "round"; ctx.fillStyle = ctx.strokeStyle = "#FFF";
        // The outline ends at the temples: follow the brow line over the forehead.
        trace(jaw);
        const [left, right] = brows.map(centre);
        ctx.bezierCurveTo(right.x, right.y - .78, left.x, left.y - .78, jaw[0].x, jaw[0].y);
        ctx.fill();
        ctx.globalCompositeOperation = "destination-out";
        for (const eye of eyes) cut(eye, .09);
        for (const brow of brows) cut(brow, .04);
        let mouth = null;
        if (forArt) {
            // Wider than the lips' corners, and further past a closed mouth, to keep teeth clear.
            const inner = at(LOOPS.innerLips), middle = centre(inner), heights = inner.map((p) => p.y), opening = Math.max(...heights) - Math.min(...heights);
            mouth = inner.map((p) => ({ x: p.x + .08 * (p.x - middle.x), y: p.y }));
            cut(mouth, .08 + .08 * Math.max(0, 1 - opening / .15));
        } else cut(lips, .07);
        soft.ctx.globalCompositeOperation = "copy";
        soft.ctx.filter = "blur(1.7px)";
        soft.ctx.drawImage(hard.canvas, 0, 0);
        soft.ctx.filter = "none";
        if (mouth) {
            // A soft edge alone would put paint back inside a narrow opening.
            const x = mouth.map((p) => (p.x - BOX[0]) * PER_SPAN), y = mouth.map((p) => (p.y - BOX[1]) * PER_SPAN), pad = .15 * PER_SPAN;
            soft.ctx.save(); soft.ctx.globalCompositeOperation = "destination-in"; soft.ctx.beginPath();
            soft.ctx.rect(Math.min(...x) - pad, Math.min(...y) - pad, Math.max(...x) - Math.min(...x) + 2 * pad, Math.max(...y) - Math.min(...y) + 2 * pad);
            soft.ctx.clip(); soft.ctx.drawImage(hard.canvas, 0, 0); soft.ctx.restore();
        }
        // Below a pair of glasses and outward from the corners of the lips.
        const below = centre(lips);
        paint.cheeks = [-.5, .5].map((x) => ({ x: x + (x - below.x) * .17, y: below.y * .72 }));
        paint.version += 1; paint.ready = true;
    };
    /** Keeps only what lies on the skin of the face at `eyes` (an eyeFrame in `ctx`'s own units). */
    paint.keep = (ctx, eyes, mirror = false) => {
        const { span, ax, ay } = eyes;
        ctx.save(); ctx.globalCompositeOperation = "destination-in"; ctx.imageSmoothingQuality = "high";
        ctx.transform(ax * span, ay * span, -ay * span, ax * span, eyes.x, eyes.y);
        if (mirror) ctx.scale(-1, 1);
        ctx.drawImage(soft.canvas, BOX[0], BOX[1], BOX[2], BOX[3]); ctx.restore();
    };
    return paint;
}
