// Who reads the camera: the phone's processor (CPU) or its graphics chip (GPU). The chip is
// often several times quicker, but on some phones it is slower, wrong or falls over. So the
// processor starts, and is left to it if it keeps up. If not, the chip looks at the same few
// pictures beside it before the round, and takes over only if it is clearly quicker and finds
// the same points. The answer is kept on this device until the reader changes, or a round
// shows the chip to be the slower one after all.
import { TRACKER_URL } from './tracker-asset.js';

const KEY = 'valid.camera-reader', WARM_UP = 1, LOOKS = 4, MOST_LOOKS = 20, STUCK_MS = 8000;
/** The chip has to take this share of the processor's time or less. */
export const QUICKER = .85, PLAINLY_QUICKER = .5;
// A share of the picture. A fast hand blurs the comparison, but a chip that reads wrong never
// lands in the same place: it has to do so twice, and be nearby in most looks.
export const SAME_PLACE = .025, NEARBY = .1;

function kept() {
    try { const all = JSON.parse(localStorage.getItem(KEY)); return all?.reader === TRACKER_URL ? all : { reader: TRACKER_URL }; } catch (_) { return { reader: TRACKER_URL }; }
}
export const readerKind = ({ hands, oneHand, face }) => `${hands || 'no hands'}${oneHand ? ' one' : ''}${face ? ' face' : ''}`;
/** 'GPU', 'CPU', 0 for not tried, or 1 while trying: a page that fell over then can't say so itself, so 1 means no. */
export const chipFor = kind => kept()[kind] ?? 0;
export function keepChip(kind, answer) {
    try { localStorage.setItem(KEY, JSON.stringify({ ...kept(), [kind]: answer })); } catch (_) { /* Private browsing: asked again next time. */ }
}

/** What the two did side by side, last time they were tried. */
export const lastTry = kind => kept()[`${kind}, tried`] ?? null;

export const middle = values => values.length ? [...values].sort((a, b) => a - b)[values.length >> 1] : 0;

/** How far apart two looks at one picture are, as a share of it; 1 when they don't see the same things, null when there was nothing to see. */
export function apart(one, other) {
    const a = [...one.hands ?? [], ...one.face?.points ?? []], b = [...other.hands ?? [], ...other.face?.points ?? []];
    if (!a.length) return null;
    if (a.length !== b.length || (one.hands ?? []).length !== (other.hands ?? []).length) return 1;
    let far = 0;
    for (let i = 0; i < a.length; i += 2) far = Math.max(far, Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1]));
    return far;
}

/** Looks are `{ cpu, gpu, apart }`, in milliseconds and a share of the picture. Null until there are enough. */
export function chooseChip(looks) {
    const fair = looks.slice(WARM_UP);
    // One of them losing a fast hand for a moment proves nothing, so those looks don't count. Losing it most of the time does.
    const both = fair.filter(l => l.apart < 1);
    // Two looks in the same place in half the time are plain enough. A slow phone may not get many more before the round.
    const plain = both.length >= 2 && both.length === fair.length && both.every(l => l.apart <= SAME_PLACE && l.gpu <= l.cpu * PLAINLY_QUICKER);
    const enough = plain || both.length >= LOOKS;
    if (!enough && fair.length < MOST_LOOKS) return null;
    const found = { cpu: middle(fair.map(l => l.cpu)), gpu: middle(fair.map(l => l.gpu)), apart: middle(both.map(l => l.apart)) };
    const close = enough && both.filter(l => l.apart <= SAME_PLACE).length >= 2 && found.apart <= NEARBY;
    return { ...found, chip: close && found.gpu <= found.cpu * QUICKER ? 'GPU' : 'CPU' };
}

/** After a round read by the chip. Everything is slower in a round, so the chip has to be well behind to lose its place. */
export function reviewRound(kind, looks) {
    const tried = lastTry(kind);
    if (tried && looks.length > 20 && middle(looks) > tried.cpu * 1.3) keepChip(kind, 'CPU');
}

/** False where the browser only pretends to have a graphics chip, or says its chip is a poor one. */
function hasChip() {
    try {
        const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true }); if (!gl) return false;
        const name = String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
        gl.getExtension('WEBGL_lose_context')?.loseContext(); return !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
    } catch (_) { return false; }
}

export class ChipTrial {
    /** `done(result)` gets `{ chip, … }`, with a loaded `worker` to take over when the chip won. */
    constructor(asks, done) {
        this.kind = readerKind(asks); this.done = done; this.looks = []; this.seen = new Map(); this.ready = this.over = false; this.busySince = 0;
        keepChip(this.kind, 1);
        this.worker = new Worker(TRACKER_URL);
        this.worker.onerror = () => this.finish({ chip: 'CPU' });
        this.worker.onmessage = ({ data }) => {
            if (this.over) return;
            if (data.type === 'ready') this.ready = true;
            else if (data.type === 'sample') { this.busySince = 0; this.pair(data.timestamp, 'gpu', data); }
            else this.finish({ chip: 'CPU' });
        };
        this.worker.postMessage({ type: 'init', hands: asks.hands, oneHand: asks.oneHand, face: asks.face, chip: 'GPU' });
    }
    static wanted(asks) { return chipFor(readerKind(asks)) === 0 && !(navigator.deviceMemory <= 2) && hasChip(); }
    /** The chip is building its programs and holding up the reader that works. */
    inTheWay() { this.finish({ chip: 'CPU' }); }
    /** Shows the chip a copy of the picture the processor is about to see. */
    async show(image, timestamp, mirrored) {
        if (!this.ready || this.busySince || this.over) return;
        this.busySince = performance.now();
        try { const copy = await createImageBitmap(image); if (this.over) copy.close(); else this.worker.postMessage({ type: 'frame', image: copy, timestamp, mirrored }, [copy]); }
        catch (_) { this.busySince = 0; }
    }
    /** Either one's answer for a picture. Both together make one look. */
    pair(timestamp, who, { ms, hands, face }) {
        if (this.over) return;
        const both = { ...this.seen.get(timestamp), [who]: { ms, hands, face: face && { points: Float32Array.from(face.points) } } };
        if (!both.cpu || !both.gpu) { this.seen.set(timestamp, both); if (this.seen.size > 90) this.seen.delete(this.seen.keys().next().value); return; }
        this.seen.delete(timestamp);
        const far = apart(both.cpu, both.gpu);
        if (far === null) return;
        this.looks.push({ cpu: both.cpu.ms, gpu: both.gpu.ms, apart: far });
        const result = chooseChip(this.looks);
        if (result) this.finish(result);
    }
    finish(result) {
        if (this.over) return;
        this.over = true; keepChip(this.kind, result.chip); if (result.gpu) keepChip(`${this.kind}, tried`, { cpu: result.cpu, gpu: result.gpu, apart: result.apart });
        if (result.chip === 'GPU') this.done({ ...result, worker: this.worker }); else { this.worker.terminate(); this.done(result); }
    }
    /** The round starts, or the player leaves: nothing learned, and nothing held against the chip unless it was stuck. */
    stop() { if (this.over) return; this.over = true; this.worker.terminate(); keepChip(this.kind, this.busySince && performance.now() - this.busySince > STUCK_MS ? 'CPU' : 0); }
}
