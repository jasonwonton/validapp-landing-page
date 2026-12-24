// A player's face and voice in the numbers camera games use, matching the iPhone's
// CameraGameFaceShape, CameraGameFaceSignal and CameraGameSoundMath. It reads points
// and loudness, never pictures or recordings, and keeps nothing after the round.
const TALL = 16 / 9; // The camera picture's height for a width of 1.
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const share = v => (Number.isFinite(v) ? clamp(v) : 0);
const whole = (v, lo, hi) => (Number.isFinite(v) ? Math.round(clamp(v, lo, hi)) : 0);
const mean = list => list.reduce((sum, v) => sum + v, 0) / list.length;
const middle = list => [...list].sort((a, b) => a - b)[list.length >> 1];

/* ---------- One face ---------- */
// Point numbers in MediaPipe's 478-point face.
const EYES = [
    [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
    [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466],
];
const BROWS = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46, 300, 293, 334, 296, 336, 285, 295, 282, 283, 276];
const OUTER_LIPS = [61, 291, 0, 17, 40, 270, 91, 321], INNER_LIPS = [78, 308, 13, 14, 82, 312, 87, 317];
const FOREHEAD = 10, UNDER_NOSE = 2, NOSE_TIP = 1;

/** One face's measurements, mirrored with y up; parts in distances between the eyes, angles in degrees.
 *  Null when the points can't be a face. The constants line MediaPipe's points up with the iPhone's reader. */
export function faceShape({ points, jaw }) {
    const at = i => [1 - points[i * 2], (1 - points[i * 2 + 1]) * TALL];
    const eye = ids => {
        const p = ids.map(at), a = p[0], b = p[8], long = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const heights = p.map(q => ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / long);
        return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, open: (Math.max(...heights) - Math.min(...heights)) / long };
    };
    const [left, right] = EYES.map(eye).sort((a, b) => a.x - b.x);
    const dx = right.x - left.x, dy = right.y - left.y, apart = Math.hypot(dx, dy);
    const midX = (left.x + right.x) / 2, midY = (left.y + right.y) / 2;
    // The face's own axes: along the eyes, and up from them.
    const across = p => ((p[0] - midX) * dx + (p[1] - midY) * dy) / apart / apart;
    const up = p => ((p[1] - midY) * dx - (p[0] - midX) * dy) / apart / apart;
    const turn = clamp(Math.atan(across(at(NOSE_TIP)) / 0.42) * 180 / Math.PI, -60, 60), facing = Math.cos(turn * Math.PI / 180);
    const top = at(FOREHEAD), nose = at(UNDER_NOSE);
    // Forehead to nose, and between the eyes: a dropped jaw doesn't make a face bigger, and a nod hardly does.
    const width = 0.825 * Math.hypot(nose[0] - top[0], nose[1] - top[1]) + 1.295 * apart / facing;
    if (!(apart > width * 0.12 && apart < width * 1.2)) return null;
    const outer = OUTER_LIPS.map(at), inner = INNER_LIPS.map(at), outerX = outer.map(across), innerX = inner.map(across), innerY = inner.map(up);
    return {
        x: top[0] + (nose[0] - top[0]) * 0.9, y: (top[1] + (nose[1] - top[1]) * 0.9) / TALL, width,
        tilt: Math.atan2(-dy, dx) * 180 / Math.PI, turn, jaw,
        lipGap: (Math.max(...innerY) - Math.min(...innerY)) / Math.max(0.05, Math.max(...innerX) - Math.min(...innerX)) * facing,
        mouthWidth: (Math.max(...outerX) - Math.min(...outerX)) * 0.985,
        cornerLift: ((up(outer[0]) + up(outer[1])) / 2 - Math.max(...outer.map(up))) * facing - 0.031,
        brow: mean(BROWS.map(i => up(at(i)))) * facing, eyeLeft: left.open * facing, eyeRight: right.open * facing,
    };
}

/** What differs from person to person: the least, the most and the usual at rest. */
const REST = { mouthWidth: [0.55, 0.92, 0.82], cornerLift: [-0.22, -0.05, -0.13], brow: [0.19, 0.46, 0.34], eye: [0.14, 0.5, 0.28] };
const LEARN_MS = 1500, ENOUGH = 6, GONE_MS = 200, HEAD_SETTLES_MS = 50, FACE_SETTLES_MS = 30, HEAD_NUMBERS = 5;

/** One player's face over a round. It learns the resting face first; times are in ms. */
export class FaceSignal {
    constructor() { this.rest = Object.fromEntries(Object.entries(REST).map(([k, v]) => [k, v[2]])); this.learned = []; this.known = false; this.last = null; this.seenAt = -Infinity; }
    /** Before the round. The middle of the last moments counts, so a blink or a word doesn't. */
    learn(time, shape) {
        if (!shape) return;
        this.seenAt = time; this.known = false;
        this.learned = [...this.learned, [time, shape]].filter(([t]) => time - t <= LEARN_MS);
    }
    /** `[x, y, size, tilt, turn, mouth, smile, brow, eyes]`, [] with no face, null when there's nothing new to say. */
    row(time, shape) {
        if (!shape) { if (time - this.seenAt < GONE_MS) return null; this.last = null; return []; }
        if (!this.known) this.settle(time, shape);
        const next = this.measure(shape), gap = Math.max(0, time - this.seenAt), was = this.last;
        this.seenAt = time;
        this.last = was && gap < GONE_MS * 2 ? next.map((v, i) => was[i] + (v - was[i]) * (1 - Math.exp(-gap / (i < HEAD_NUMBERS ? HEAD_SETTLES_MS : FACE_SETTLES_MS)))) : next;
        const [x, y, size, tilt, turn, ...moves] = this.last;
        return [whole(x * 10000, 0, 10000), whole(y * 10000, 0, 10000), whole(size * 10000, 0, 10000), whole(tilt, -90, 90), whole(turn, -90, 90), ...moves.map(v => whole(v * 1000, 0, 1000))];
    }
    settle(time, shape) {
        if (this.learned.length < ENOUGH) this.learned.push([time, shape]);
        if (this.learned.length < ENOUGH) return;
        const usual = (key, get) => clamp(middle(this.learned.map(([, s]) => get(s))), REST[key][0], REST[key][1]);
        this.rest = { mouthWidth: usual('mouthWidth', s => s.mouthWidth), cornerLift: usual('cornerLift', s => s.cornerLift), brow: usual('brow', s => s.brow), eye: usual('eye', s => (s.eyeLeft + s.eyeRight) / 2) };
        this.learned = []; this.known = true;
    }
    measure(s) {
        const r = this.rest, smile = share(0.65 * clamp((s.mouthWidth / r.mouthWidth - 1.03) / 0.18, -1, 1.2) + 0.35 * clamp((s.cornerLift - r.cornerLift) / 0.1, -1, 1.2));
        const shut = 0.16 + 0.36 * Math.min(1, smile * 1.5); // A smile parts the lips without opening the mouth.
        const mouth = Math.max(share((s.lipGap - shut) / (0.86 - shut)), share((s.jaw - 0.18) / 0.37));
        const eyes = share(((s.eyeLeft + s.eyeRight) / 2 / r.eye - 0.5) / 0.35);
        return [s.x, s.y, s.width, s.tilt, s.turn, mouth, smile, share((s.brow - r.brow - 0.015) / 0.1), eyes];
    }
}

/* ---------- Sound ---------- */
/** Loudness of some samples in dB, -120 for silence. */
export function decibels(samples) {
    let sum = 0, square = 0;
    for (const v of samples) { sum += v; square += v * v; }
    const power = square / samples.length - (sum / samples.length) ** 2;
    return power > 1e-12 ? Math.max(-120, 10 * Math.log10(power)) : -120;
}

/** The note in Hz, 70 to 1200, or 0: the shortest delay after which the sound repeats itself (YIN). */
export function pitch(samples, rate, db = decibels(samples)) {
    if (db < -60 || rate < 8000) return 0;
    const step = Math.max(1, Math.floor(rate / 16000)), count = Math.floor(samples.length / step), hz = rate / step, v = new Float32Array(count);
    for (let i = 0; i < count; i++) { let sum = 0; for (let j = 0; j < step; j++) sum += samples[i * step + j]; v[i] = sum / step; }
    const longest = Math.ceil(hz / 70) + 2, compared = count - longest, d = new Float32Array(longest).fill(1);
    if (compared < longest) return 0;
    for (let lag = 1, total = 0; lag < longest; lag++) {
        let sum = 0; for (let i = 0; i < compared; i++) { const gap = v[i] - v[i + lag]; sum += gap * gap; }
        total += sum; d[lag] = total > 0 ? sum * lag / total : 1;
    }
    let first = 2; while (first < longest - 1 && d[first] >= 0.2) first++;
    if (first >= longest - 1) return 0;
    const lowest = (from, to) => { let at = from; for (let i = from; i <= Math.max(from, to); i++) if (d[i] < d[at]) at = i; return at; };
    let at = lowest(first, Math.min(longest - 2, Math.floor(first * 5 / 4)));
    // A third or half of the delay that fits nearly as well is the real note.
    for (const part of [3, 2]) {
        const m = Math.floor(at / part); if (m <= 3) continue;
        const e = lowest(Math.floor(m * 9 / 10), Math.floor(m * 11 / 10) + 1);
        if (d[e] < d[at] + 0.08) { at = e; break; }
    }
    const bend = d[at - 1] - 2 * d[at] + d[at + 1], note = hz / (at + (bend > 0 ? clamp((d[at - 1] - d[at + 1]) / (2 * bend), -0.5, 0.5) : 0));
    return note >= 70 && note <= 1200 ? note : 0;
}

/** Loudness above this room's own quiet, learned before the round. */
export class SoundSignal {
    constructor() { this.quiet = -55; this.learned = []; this.notes = []; }
    learn(time, db) { this.learned = [...this.learned, [time, db]].filter(([t]) => time - t <= 3000); }
    /** `[level 0–1000, note in Hz or 0]` */
    row(db, hz) {
        if (this.learned.length) { const all = this.learned.map(x => x[1]).sort((a, b) => a - b); this.quiet = clamp(all[Math.floor(all.length / 5)], -70, -38); this.learned = []; }
        const floor = this.quiet + 4, level = whole(share((db - floor) / (-10 - floor)) * 1000, 0, 1000);
        this.notes = [...this.notes, level >= 50 ? hz : 0].slice(-3);
        return [level, level >= 50 ? Math.round(middle(this.notes)) : 0];
    }
}

/* ---------- A round ---------- */
const IN_VIEW_MS = 500, LISTEN_MS = 33;
/** One round's face and sound: what comes before the round teaches it, and what comes during it becomes the game's rows. */
export class RoundSenses {
    /** `start`: when the round began on the page's clock, or null before it. `seconds`: how long it lasts. */
    constructor({ face, sound }, seconds) { this.asks = { face, sound }; this.length = seconds * 1000; this.start = null; this.face = new FaceSignal(); this.sound = new SoundSignal(); }
    begin(start) { this.start = start; }
    inView(now, fresh = IN_VIEW_MS) { return !this.asks.face || now - this.face.seenAt < Math.max(IN_VIEW_MS, fresh); }
    /** `[ms, …]` for the game, or null. */
    seeFace(time, found) {
        const shape = found ? faceShape(found) : null, ms = this.at(time);
        if (ms === null) { this.face.learn(time, shape); return null; }
        const row = ms < this.length ? this.face.row(time, shape) : null;
        return row && [ms, ...row];
    }
    hear(time, db, hz) {
        const ms = this.at(time);
        if (ms === null) { this.sound.learn(time, db); return null; }
        return ms < this.length ? [ms, ...this.sound.row(db, hz)] : null;
    }
    at(time) { return this.start === null || time < this.start ? null : Math.round(time - this.start); }
}

/** Reads the microphone's loudness and note about 30 times a second. Only those two numbers leave it. */
export class Ear {
    constructor(audio, source, onSound) { this.audio = audio; this.source = source; this.onSound = onSound; }
    start() {
        const ear = this.ear = this.audio.createAnalyser(), rate = this.audio.sampleRate;
        ear.fftSize = rate > 50000 ? 8192 : 4096;
        const all = new Float32Array(ear.fftSize), recent = all.subarray(all.length - Math.floor(rate * 0.05));
        this.source.connect(ear);
        this.timer = setInterval(() => {
            if (this.audio.state !== 'running') return;
            ear.getFloatTimeDomainData(all);
            const db = decibels(recent);
            this.onSound(performance.now(), db, pitch(recent, rate, db));
        }, LISTEN_MS);
    }
    close() { clearInterval(this.timer); try { this.source.disconnect(this.ear); } catch (_) { /* The recording closed it first. */ } }
}
