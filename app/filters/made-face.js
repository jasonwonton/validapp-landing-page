// What a made filter needs to know about a face beyond the lenses' own
// anchors: its whole mesh, how far the head is turned, and how open the mouth
// is. Measured from the tracker's points, kept in the frame of the two eyes,
// and put back on wherever the eyes are when a picture is drawn. Pure.
import { COUNT, clamp, eyeFrame, eyesOf, measure, mirrored } from "./face-mesh.js";

const { hypot, atan } = Math;
/** MediaPipe's cheeks, nose tip and lips. */
const SIDES = [234, 454], TIP = 1, CORNERS = [78, 308], LIPS = [[13, 14], [82, 87], [312, 317]];
/** The nose's travel between the cheeks, against the turn the iPhone's Vision measures. */
const TURN = .88;

/** One look at a face: `points` are the tracker's 478, `anchors` the eyes the lenses follow. */
export function look(points, width, height, anchors) {
    const at = (i) => ({ x: points[i * 2] * width, y: points[i * 2 + 1] * height }), eye = (p) => p && { x: p.x * width, y: p.y * height };
    const mesh = measure(points, width, height), eyes = mesh && eyeFrame(eye(anchors?.leftEye) ?? eyesOf(mesh)[0], eye(anchors?.rightEye) ?? eyesOf(mesh)[1]);
    if (!eyes) return null;
    const [a, b, tip] = [...SIDES, TIP].map((i) => eyes.local(at(i))), across = b.x - a.x;
    const wide = hypot(at(CORNERS[0]).x - at(CORNERS[1]).x, at(CORNERS[0]).y - at(CORNERS[1]).y);
    const gap = Math.max(...LIPS.map(([up, low]) => hypot(at(up).x - at(low).x, at(up).y - at(low).y))) / Math.max(1e-6, wide);
    return {
        mesh: mesh.map(eyes.local), local: (i) => eyes.local(at(i)),
        yaw: across > .2 ? atan(((tip.x - a.x) - (b.x - tip.x)) / across * TURN) : 0,
        mouthOpen: clamp((gap - .12) / .32, 0, 1), jawOpen: clamp((gap - .56) / .3, 0, 1),
        size: eyes.span,
    };
}

const toward = (from, to, amount) => from + (to - from) * amount;
const open = (from, to) => toward(from, to, to > from ? .82 : .58);

/** The main face between looks, smoothed as the iPhone does: makeup follows quickly, a worn object steadily. */
export class MadeFace {
    constructor() { this.reset(); }
    reset() { this.mesh = this.steady = this.last = null; this.yaw = this.mouthOpen = this.jawOpen = 0; this.seenAt = -Infinity; }
    /** `seen`: look()'s answer, or null when the face was missed. `time` in seconds. */
    observe(seen, time) {
        if (!seen) { this.mouthOpen *= .72; this.jawOpen *= .72; return; }
        const fresh = !this.mesh || time - this.seenAt > .6, ease = (from, amount) => fresh || !from ? seen.mesh : from.map((p, i) => ({ x: toward(p.x, seen.mesh[i].x, amount), y: toward(p.y, seen.mesh[i].y, amount) }));
        this.mesh = ease(this.mesh, .5); this.steady = ease(this.steady, .15);
        this.yaw = fresh ? seen.yaw : toward(this.yaw, seen.yaw, .5);
        this.mouthOpen = fresh ? seen.mouthOpen : open(this.mouthOpen, seen.mouthOpen); this.jawOpen = fresh ? seen.jawOpen : open(this.jawOpen, seen.jawOpen);
        this.last = seen; this.seenAt = time;
    }
    /** The 77 points in a picture where the eyes are at `eyes`; null before a face was seen. */
    points(eyes, { mirror = false, rigid = false } = {}) {
        const mesh = rigid ? this.steady : this.mesh;
        return mesh?.length === COUNT && eyes ? (mirror ? mirrored(mesh) : mesh).map(eyes.point) : null;
    }
}
