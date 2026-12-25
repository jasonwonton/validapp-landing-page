// The demo's drawings, painted here: butterflies and blush laid out on the
// head template, a cat's face on the face template, and a two-cell sheet with
// a pair of candy horns and a pair of candy lips.
import { faceTemplate, mean, region } from "./face-mesh.js";

const PAINTERS = { butterflies, "cat-face": catFace, horns };
/** A canvas with the drawing `name`, or null. */
export function demoArt(name) {
    const paint = PAINTERS[name];
    if (!paint) return null;
    const canvas = document.createElement("canvas");
    canvas.width = 1024; canvas.height = name === "horns" ? 512 : 1024;
    paint(canvas.getContext("2d"), canvas.width);
    return canvas;
}
const addresses = new Map();
/** A picture address for a "demo:<name>" one, `size` wide, for an <img>; null for a name that isn't here. */
export function demoArtURL(address, size = 256) {
    const key = `${address}@${size}`;
    if (!addresses.has(key)) {
        const art = demoArt(String(address).replace(/^demo:/, ""));
        if (!art) return Promise.resolve(null);
        const small = document.createElement("canvas");
        small.width = size; small.height = Math.max(1, Math.round(size * art.height / art.width));
        const ctx = small.getContext("2d");
        ctx.imageSmoothingQuality = "high"; ctx.drawImage(art, 0, 0, small.width, small.height);
        addresses.set(key, new Promise((resolve) => { small.toBlob((blob) => resolve(blob && URL.createObjectURL(blob)), "image/png"); }));
    }
    return addresses.get(key);
}
const scaled = (points, side) => points.map((p) => ({ x: p.x * side, y: p.y * side }));
function shape(ctx, points, closed = true) { ctx.beginPath(); points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); if (closed) ctx.closePath(); }
function glow(ctx, x, y, radius, color, alpha) {
    const fill = ctx.createRadialGradient(x, y, 0, x, y, radius);
    fill.addColorStop(0, `rgba(${color},${alpha})`); fill.addColorStop(.55, `rgba(${color},${alpha * .55})`); fill.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = fill; ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function butterflies(ctx, side) {
    const head = faceTemplate("head-template-v2"), at = (name) => mean(scaled(region(head.points, name), side));
    const left = at("left_eye"), right = at("right_eye"), mouth = at("outer_lips"), span = right.x - left.x;
    for (const [eye, out] of [[left, -1], [right, 1]]) {
        glow(ctx, eye.x + out * span * .16, eye.y + span * .72, span * .5, "255,92,150", .6);
        // Eyeshadow, from the lid to the brow.
        ctx.save(); ctx.translate(eye.x + out * span * .03, eye.y - span * .1); ctx.scale(1, .62); glow(ctx, 0, 0, span * .42, "214,70,160", .75); ctx.restore();
    }
    shape(ctx, scaled(region(head.points, "outer_lips"), side)); ctx.fillStyle = "rgba(226,54,112,.75)"; ctx.fill();
    const wings = (x, y, size, turn, hue) => {
        ctx.save(); ctx.translate(x, y); ctx.rotate(turn);
        for (const flip of [-1, 1]) {
            ctx.save(); ctx.scale(flip, 1);
            const fill = ctx.createLinearGradient(0, -size * .5, size * .6, size * .4); fill.addColorStop(0, hue[0]); fill.addColorStop(1, hue[1]);
            ctx.fillStyle = fill; ctx.strokeStyle = "#4B1140"; ctx.lineWidth = size * .045; ctx.lineJoin = "round";
            ctx.beginPath(); ctx.moveTo(0, -size * .02); ctx.bezierCurveTo(size * .12, -size * .52, size * .66, -size * .56, size * .56, -size * .16); ctx.bezierCurveTo(size * .5, size * .02, size * .2, size * .06, 0, size * .04);
            ctx.bezierCurveTo(size * .24, size * .06, size * .46, size * .2, size * .32, size * .4); ctx.bezierCurveTo(size * .18, size * .54, size * .04, size * .3, 0, size * .08); ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.fillStyle = "rgba(255,255,255,.8)"; for (const [dx, dy, r] of [[.42, -.3, .05], [.26, -.2, .035], [.24, .28, .04]]) { ctx.beginPath(); ctx.arc(size * dx, size * dy, size * r, 0, 7); ctx.fill(); }
            ctx.restore();
        }
        ctx.fillStyle = "#4B1140"; ctx.beginPath(); ctx.ellipse(0, size * .04, size * .045, size * .24, 0, 0, 7); ctx.fill(); ctx.restore();
    };
    const pink = ["#FF7AC8", "#B14BF0"], blue = ["#7AD7FF", "#6A6BF2"];
    wings(left.x - span * .38, left.y + span * .42, span * .62, -.5, pink);
    wings(right.x + span * .34, right.y - span * .52, span * .7, .45, blue);
    wings(right.x + span * .42, right.y + span * .62, span * .4, .8, pink);
    wings(left.x - span * .2, left.y - span * .62, span * .42, -.2, blue);
    wings(mouth.x, left.y - span * 1.02, span * .46, .1, pink);
}

function catFace(ctx, side) {
    const face = faceTemplate("face-template-v1"), at = (name) => mean(scaled(region(face.points, name), side));
    const left = at("left_eye"), right = at("right_eye"), nose = at("nose"), mouth = at("outer_lips"), span = right.x - left.x, middle = (left.x + right.x) / 2;
    ctx.fillStyle = "#A58BE8"; ctx.fillRect(0, 0, side, side);
    glow(ctx, middle, left.y + span * .9, span * 1.5, "232,222,255", .9);
    for (const eye of [left, right]) { ctx.save(); ctx.translate(eye.x, eye.y); ctx.scale(1.25, .95); glow(ctx, 0, 0, span * .42, "46,24,120", .95); ctx.restore(); }
    ctx.fillStyle = "#4B2F9E";
    for (const [x, y, w, h, turn] of [[0, -.95, .09, .32, 0], [-.3, -.86, .08, .28, .2], [.3, -.86, .08, .28, -.2], [-1.02, .5, .26, .07, .25], [1.02, .5, .26, .07, -.25], [-.98, .84, .24, .06, 0], [.98, .84, .24, .06, 0]]) {
        ctx.beginPath(); ctx.ellipse(middle + x * span, left.y + y * span, w * span, h * span, turn, 0, 7); ctx.fill();
    }
    ctx.fillStyle = "#FFF"; for (const x of [-1, 1]) { ctx.beginPath(); ctx.ellipse(middle + x * span * .22, nose.y + span * .3, span * .3, span * .2, x * -.2, 0, 7); ctx.fill(); }
    ctx.fillStyle = "#FF7BB0"; ctx.beginPath(); ctx.moveTo(nose.x - span * .19, nose.y - span * .1); ctx.quadraticCurveTo(nose.x, nose.y - span * .19, nose.x + span * .19, nose.y - span * .1); ctx.quadraticCurveTo(nose.x + span * .1, nose.y + span * .1, nose.x, nose.y + span * .13); ctx.quadraticCurveTo(nose.x - span * .1, nose.y + span * .1, nose.x - span * .19, nose.y - span * .1); ctx.fill();
    ctx.strokeStyle = "#2A1666"; ctx.lineWidth = span * .03; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(nose.x, nose.y + span * .13); ctx.lineTo(mouth.x, mouth.y - span * .1); ctx.stroke();
    for (const x of [-1, 1]) for (const y of [-.06, .06, .18]) { ctx.beginPath(); ctx.moveTo(middle + x * span * .36, nose.y + span * (.26 + y * .5)); ctx.lineTo(middle + x * span * 1.05, nose.y + span * (.2 + y * 1.6)); ctx.stroke(); }
    ctx.fillStyle = "#FFE066"; for (const [x, y, r] of [[-.72, -.62, .05], [.7, -.7, .06], [-.12, -1.28, .04], [.95, .1, .04], [-1, .08, .045]]) { ctx.beginPath(); ctx.arc(middle + x * span, left.y + y * span, r * span, 0, 7); ctx.fill(); }
}

function horns(ctx) {
    const horn = new Path2D("M70 420C90 300 130 200 226 84C238 230 224 340 176 436Q120 460 70 420Z");
    for (const flip of [1, -1]) {
        ctx.save(); ctx.translate(256, -30); ctx.scale(flip * .86, .74);
        ctx.save(); ctx.clip(horn); ctx.fillStyle = "#E8274B"; ctx.fillRect(0, 0, 256, 512);
        ctx.fillStyle = "#FFF"; for (let y = 60; y < 480; y += 92) { ctx.save(); ctx.translate(0, y); ctx.rotate(-.42); ctx.fillRect(-60, 0, 380, 40); ctx.restore(); }
        ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.beginPath(); ctx.ellipse(130, 300, 14, 120, .35, 0, 7); ctx.fill(); ctx.restore();
        ctx.lineWidth = 9; ctx.strokeStyle = "#7E0E26"; ctx.stroke(horn); ctx.restore();
    }
    // Lips blown wide: a ring, so the open mouth shows.
    ctx.lineWidth = 58; ctx.strokeStyle = "#FF3D6E"; ctx.beginPath(); ctx.ellipse(768, 256, 138, 118, 0, 0, 7); ctx.stroke();
    ctx.lineWidth = 12; ctx.strokeStyle = "rgba(255,255,255,.75)"; ctx.beginPath(); ctx.ellipse(768, 256, 146, 126, 0, 3.6, 5.2); ctx.stroke();
}
