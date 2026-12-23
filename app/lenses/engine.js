// Face-tracked camera lenses for the web camera. The Face Landmarker runs in
// a worker on downscaled frames at ~20 Hz; the art is drawn at display rate
// from the smoothed, motion-carried tracks (face-geometry.js), so it neither
// jitters nor vanishes on a missed analysis.
import { FACE_TRACKER_URL } from './face-tracker-asset.js';
import { LENSES, ORIGINAL_LENS } from './catalog.js';
import { FaceTracker, coverMapping, faceFromMesh, screenFace } from './face-geometry.js';
import { drawLens } from './draw.js';
import { centerCrop } from '../camera/photo-pipeline.js';

const INIT_TIMEOUT_MS = 45_000;
const FRAME_TIMEOUT_MS = 3_000;
/** Round trips slower than these (median, ms) halve the rate / turn lenses off. */
const SLOW_ROUND_TRIP_MS = 140;
const TOO_SLOW_ROUND_TRIP_MS = 450;
/** Median draw cost (ms), or preview frame interval (ms, under 20 fps), above
 * which drawn-every-frame lenses are dropped. */
const HEAVY_DRAW_MS = 6;
const SLOW_FRAME_MS = 50;
/** Skin smoothing stays only while the preview holds 24 frames a second. */
const SMOOTHING_FRAME_MS = 1000 / 24;
const SMOOTHING_WINDOW = 45;
/** The face moves little between analyses for a soft mask: 10 a second. */
const SMOOTHING_RATE = 10;
/** Longest side the preview's effect is drawn at (the recording's size). */
const EFFECT_SIDE = 1280;
/** A phone that loses the drawing context this often in one camera is not asked again. */
const MAX_EFFECT_LOSSES = 3;
// The lenses that cover or treat the face themselves (CameraBeauty leaves them alone).
const TREATS_FACE = new Set(['puppy', 'cat', 'bear', 'bugEyes', 'tung', 'johnPork', 'gigaChad']);
const COLOURS_ALL = new Set(['tung', 'gigaChad']);

// Kinds gl-effects.js draws; that module loads only when one is used.
const hasPictureEffect = kind => ['bugEyes', 'tung', 'johnPork', 'gigaChad'].includes(kind);

export function lensSupport() {
    if (typeof Worker !== 'function' || typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function' || typeof WebAssembly !== 'object') {
        return { supported: false, reason: 'browser' };
    }
    // Low-end devices: under 2 GB, or a single core, cannot run the model
    // beside the camera without starving the preview.
    if ((navigator.deviceMemory && navigator.deviceMemory < 2) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency < 2)) {
        return { supported: false, reason: 'device' };
    }
    return { supported: true };
}

const median = values => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
};
const percentile = (values, p) => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
};
const pushBounded = (list, value, limit = 90) => { list.push(value); if (list.length > limit) list.shift(); };

// A ready worker outlives its camera briefly, so Retake or reopening the
// camera does not download and compile the model again.
const PARK_MS = 30_000;
let parked = null;
function takeParked(url) {
    if (!parked || parked.url !== url) return null;
    const { worker, delegate } = parked;
    clearTimeout(parked.timer); parked = null;
    return { worker, delegate };
}
function park(worker, url, delegate) {
    if (parked) { clearTimeout(parked.timer); parked.worker.terminate(); }
    worker.onmessage = null; worker.onerror = null;
    parked = { worker, url, delegate, timer: setTimeout(() => { worker.terminate(); if (parked?.worker === worker) parked = null; }, PARK_MS) };
}
// A device measured too slow stays on the plain camera for this session.
let measuredTooSlow = false;
// Smoothing measured under 24 fps stays off for this session.
let smoothingTooSlow = false;
/** Small phones never start it: under 4 GB, or fewer than four cores. */
export function smoothingSupport() {
    return !smoothingTooSlow && !measuredTooSlow && lensSupport().supported
        && !(navigator.deviceMemory && navigator.deviceMemory < 4) && !(navigator.hardwareConcurrency && navigator.hardwareConcurrency < 4);
}
// Decoded lens art, shared by every camera in this session.
const imageCache = new Map();

export function createLensEngine({ video, lenses = LENSES, sampleRate = 20, analysisSize = 320, trackerUrl = FACE_TRACKER_URL, delegate = 'CPU' } = {}) {
    const listeners = new Set();
    const tracker = new FaceTracker();
    const timings = { inference: [], roundTrip: [], draw: [], frame: [] };
    let lastFrameAt = null;
    let available = [...lenses];
    let selected = ORIGINAL_LENS, pending = null, images = null;
    let worker = null, state = 'loading', destroyed = false;
    let busy = false, sentAt = 0, lastCapture = -Infinity, lastVideoTime = -1, frameTimer = null;
    let rate = sampleRate, samples = 0, readyDelegate = null;
    let selectGeneration = 0, unavailableReason = null, imagesFor = null;
    // Skin smoothing and the lenses' warps (gl-effects.js), once something needs them.
    let effects = null, effectLosses = 0, smoothing = false, selfie = false, covers = false;
    let skinShown = 0, skinAt = null, gaps = [], lastTick = null, tickMs = null;

    const status = () => ({ state, lenses: available, selected: selected.id, pending: pending?.id ?? null });
    const notify = () => { for (const listener of listeners) listener(status()); };

    function disable(reason) {
        if (destroyed) return;
        state = 'unavailable';
        unavailableReason = reason;
        worker?.terminate(); worker = null; busy = false; clearTimeout(frameTimer);
        smoothing = covers = false;
        available = [ORIGINAL_LENS];
        selected = ORIGINAL_LENS; pending = null; images = null; imagesFor = null; tracker.reset();
        notify();
    }

    const support = measuredTooSlow ? { supported: false, reason: 'slow' } : lensSupport();
    const ready = !support.supported ? Promise.resolve(false).then(() => { disable(support.reason); return false; }) : new Promise(resolve => {
        let settled = false;
        const settle = value => { if (settled) return; settled = true; clearTimeout(timer); resolve(value); };
        const timer = setTimeout(() => { disable('timeout'); settle(false); }, INIT_TIMEOUT_MS);
        const becomeReady = workerDelegate => {
            state = 'ready'; readyDelegate = workerDelegate;
            if (pending && imagesFor === pending.id) { selected = pending; pending = null; }
            notify(); settle(true);
        };
        const warm = takeParked(trackerUrl);
        try { worker = warm?.worker ?? new Worker(trackerUrl); } catch (_) { disable('worker'); settle(false); return; }
        worker.onerror = () => { disable('worker'); settle(false); };
        worker.onmessage = ({ data }) => {
            if (destroyed) return;
            if (data.type === 'ready') {
                becomeReady(data.delegate);
            } else if (data.type === 'faces') {
                received(data);
            } else if (data.type === 'error') {
                if (data.stage === 'init' || state !== 'ready') { disable('model'); settle(false); }
                else { busy = false; clearTimeout(frameTimer); }
            }
        };
        if (warm) queueMicrotask(() => { if (!destroyed) becomeReady(warm.delegate); });
        else worker.postMessage({ type: 'init', delegate });
    });

    function received(data) {
        clearTimeout(frameTimer);
        busy = false;
        const roundTrip = performance.now() - sentAt;
        pushBounded(timings.inference, data.inferenceMs);
        pushBounded(timings.roundTrip, roundTrip);
        samples += 1;
        observe(data, data.timestamp);
        // Adapt to the device: after a warm-up, a slow median halves the
        // analysis rate; a hopeless one turns lenses off.
        if (samples >= 12 && samples % 6 === 0) {
            const typical = median(timings.roundTrip.slice(-12));
            if (typical > TOO_SLOW_ROUND_TRIP_MS) { measuredTooSlow = true; disable('slow'); }
            else if (typical > SLOW_ROUND_TRIP_MS) { rate = Math.min(rate, 10); stopSmoothing(); }
        }
    }

    /** Feed one analysis (the worker's `faces` message shape). Also the hook
     * tests use to replay recorded landmark fixtures. */
    function observe({ width, height, faces }, timestamp) {
        if (selected === ORIGINAL_LENS && !pending && !(smoothing && selfie)) return;
        const measured = [];
        for (const face of faces || []) {
            const points = face.points;
            const lookup = Array.isArray(points) || ArrayBuffer.isView(points)
                ? index => index * 2 + 1 < points.length ? [points[index * 2], points[index * 2 + 1]] : null
                : index => points[index] ?? null;
            const anchors = faceFromMesh(lookup, width, height, face.jawOpen);
            if (anchors) measured.push(anchors);
        }
        tracker.observe(measured, timestamp / 1000);
    }

    function pump(now) {
        if (!worker || state !== 'ready' || busy || destroyed) return;
        if (video.readyState < 2 || !video.videoWidth || !video.videoHeight || video.paused) return;
        if (now - lastCapture < 1000 / (selected === ORIGINAL_LENS ? Math.min(rate, SMOOTHING_RATE) : rate) || video.currentTime === lastVideoTime) return;
        busy = true; lastCapture = now; lastVideoTime = video.currentTime;
        const scale = Math.min(1, analysisSize / Math.max(video.videoWidth, video.videoHeight));
        const resizeWidth = Math.max(1, Math.round(video.videoWidth * scale));
        const resizeHeight = Math.max(1, Math.round(video.videoHeight * scale));
        createImageBitmap(video, { resizeWidth, resizeHeight, resizeQuality: 'medium' }).then(image => {
            if (destroyed || !worker) { image.close(); busy = false; return; }
            sentAt = performance.now();
            frameTimer = setTimeout(() => { busy = false; }, FRAME_TIMEOUT_MS);
            worker.postMessage({ type: 'frame', image, timestamp: now }, [image]);
        }, () => { busy = false; });
    }

    async function loadImages(lens) {
        const entries = await Promise.all(Object.entries(lens.art).map(async ([part, url]) => {
            if (!imageCache.has(url)) {
                const image = new Image();
                image.decoding = 'async';
                image.src = url;
                imageCache.set(url, image.decode().then(() => image, error => { imageCache.delete(url); throw error; }));
            }
            return [part, await imageCache.get(url)];
        }));
        return Object.fromEntries(entries);
    }

    async function loadEffects(gpuOnly = false) {
        dropLostEffects();
        if (effects) return effects;
        const { createPictureEffects } = await import('./gl-effects.js');
        if (!effects && !destroyed && effectLosses < MAX_EFFECT_LOSSES) effects = createPictureEffects({ gpuOnly });
        return effects;
    }
    function dropLostEffects() {
        if (!effects?.lost) return false;
        effects = null; effectLosses += 1;
        return true;
    }
    /** Lost while in use: build new ones, or go back to the plain camera. */
    async function recoverEffects(kind) {
        if (await loadEffects(kind === 'skin').catch(() => null) || destroyed || state === 'unavailable') return;
        smoothing = covers = false;
        if (selected.needsPicture) void setLens(ORIGINAL_LENS.id);
        else notify();
    }

    /** Smooth skin on selfies, where the phone can: off again if it can't hold 24 fps. */
    async function startSmoothing() {
        if (smoothing || !smoothingSupport()) return false;
        if (!await loadEffects(true).catch(() => null) || destroyed || state === 'unavailable') return false;
        smoothing = true; gaps = []; lastTick = null;
        notify();
        return true;
    }
    function stopSmoothing() {
        if (!smoothing) return;
        smoothing = false; smoothingTooSlow = true;
        notify();
    }
    /** Every animation frame while the preview is drawn: how fast it really goes. */
    function noteFrame(timestamp) {
        const gap = lastTick == null ? null : timestamp - lastTick;
        lastTick = timestamp;
        // A hidden page or a camera change is not a slow phone.
        if (gap == null || gap > 500 || !covers) return;
        gaps.push(gap);
        if (gaps.length < SMOOTHING_WINDOW) return;
        tickMs = median(gaps); gaps = [];
        if (tickMs > SMOOTHING_FRAME_MS) stopSmoothing();
    }

    async function setLens(id) {
        const lens = available.find(item => item.id === id) || ORIGINAL_LENS;
        const generation = ++selectGeneration;
        lastFrameAt = null;
        if (lens === ORIGINAL_LENS) {
            selected = ORIGINAL_LENS; pending = null; images = null; imagesFor = null;
            if (!smoothing) tracker.reset();
            notify();
            return true;
        }
        pending = lens; notify();
        try {
            const [loaded, drawable] = await Promise.all([loadImages(lens), hasPictureEffect(lens.kind) ? loadEffects().catch(() => null) : null]);
            if (lens.needsPicture && !drawable && !destroyed) {
                available = available.filter(item => !item.needsPicture);
                throw new Error('no WebGL');
            }
            if (generation !== selectGeneration || destroyed) return false;
            images = loaded; imagesFor = lens.id;
            if (state === 'ready') { if (selected.id !== lens.id) tracker.reset(); selected = lens; pending = null; }
            notify();
            return state === 'ready' || state === 'loading';
        } catch (_) {
            if (generation !== selectGeneration) return false;
            pending = null; notify();
            return false;
        }
    }

    function render(ctx, width, height, { mirrored = false, timestamp = performance.now(), analyze = true, check = !analyze } = {}) {
        const live = selected !== ORIGINAL_LENS && imagesFor === selected.id;
        if (analyze) { selfie = mirrored; covers = false; }
        const kind = live && hasPictureEffect(selected.kind) ? selected.kind : smoothing && mirrored && !(live && TREATS_FACE.has(selected.kind)) ? 'skin' : null;
        if (destroyed || (!live && !kind)) return false;
        if (analyze) {
            if (lastFrameAt != null && timestamp > lastFrameAt) pushBounded(timings.frame, timestamp - lastFrameAt);
            lastFrameAt = timestamp;
            pump(timestamp);
        }
        if (!video.videoWidth || !video.videoHeight) return false;
        const faces = tracker.faces(timestamp / 1000);
        if (kind === 'skin') {
            skinShown = faces.length ? Math.min(1, skinShown + Math.max(0, timestamp - (skinAt ?? timestamp)) / 250) : 0;
            skinAt = timestamp;
        }
        const covered = kind && effects && (faces.length || COLOURS_ALL.has(kind)) ? drawPicture(ctx, kind, faces, width, height, mirrored, analyze, check) : false;
        if (dropLostEffects()) void recoverEffects(kind);
        if (analyze) covers = covered;
        if (!live || !faces.length) return covered;
        const started = performance.now();
        const mapping = coverMapping(video.videoWidth, video.videoHeight, width, height, mirrored);
        drawLens(ctx, selected, faces.map(face => screenFace(face, mapping)), images, timestamp / 1000);
        const cost = performance.now() - started;
        pushBounded(timings.draw, cost);
        const tooSlow = timings.draw.length >= 30 && (median(timings.draw.slice(-30)) > HEAVY_DRAW_MS
            || (timings.frame.length >= 30 && median(timings.frame.slice(-30)) > SLOW_FRAME_MS));
        if (selected.heavy && tooSlow) {
            available = available.filter(lens => !lens.heavy);
            timings.draw.length = 0; timings.frame.length = 0;
            void setLens(ORIGINAL_LENS.id);
        }
        return true;
    }

    /** The picture with its effect, over the preview or onto a captured frame that `ctx` already holds
     * (left as it is when the effect fails). `check`: a photo, worth waiting to know it worked. */
    function drawPicture(ctx, kind, faces, width, height, mirrored, preview, check) {
        const crop = centerCrop(video.videoWidth, video.videoHeight, width / height);
        const scale = preview ? Math.min(1, EFFECT_SIDE / Math.max(width, height), crop.height / height) : 1;
        const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
        const mapping = coverMapping(video.videoWidth, video.videoHeight, w, h, mirrored);
        const placed = faces.map(face => screenFace(kind === 'skin' ? { ...face, presence: face.presence * skinShown } : face, mapping));
        const result = effects.draw(kind, preview ? video : ctx.canvas, w, h, preview
            ? { faces: placed, mirrored, crop: { x: crop.x / video.videoWidth, y: crop.y / video.videoHeight, width: crop.width / video.videoWidth, height: crop.height / video.videoHeight } }
            : { faces: placed, check });
        if (result) ctx.drawImage(result, 0, 0, width, height);
        return Boolean(result);
    }

    function destroy() {
        destroyed = true; listeners.clear();
        clearTimeout(frameTimer);
        // A frame still in flight would answer the next engine; only an idle,
        // ready worker is kept.
        if (worker && state === 'ready' && !busy) park(worker, trackerUrl, readyDelegate); else worker?.terminate();
        worker = null;
        tracker.reset(); images = null;
        effects?.destroy(); effects = null; smoothing = covers = false;
    }

    const engine = {
        ready,
        get lenses() { return available; },
        get state() { return state; },
        get unavailableReason() { return unavailableReason; },
        get selectedLens() { return selected.id; },
        get tracking() { return tracker.tracking; },
        /** Smooth skin is on for selfies. */
        get smoothing() { return smoothing; },
        /** The last preview frame drawn is a whole picture, not art over the video. */
        get covers() { return covers; },
        startSmoothing, noteFrame,
        setLens, render, destroy, observe,
        subscribe(listener) { listeners.add(listener); listener(status()); return () => listeners.delete(listener); },
        stats() {
            const round = value => value == null ? null : Math.round(value * 10) / 10;
            return {
                delegate: readyDelegate, samples, sampleRate: rate, analysisSize,
                inferenceMsP50: round(median(timings.inference)), inferenceMsP95: round(percentile(timings.inference, 0.95)),
                roundTripMsP50: round(median(timings.roundTrip)), roundTripMsP95: round(percentile(timings.roundTrip, 0.95)),
                drawMsP50: round(median(timings.draw)), drawMsP95: round(percentile(timings.draw, 0.95)),
                frameMsP50: round(median(timings.frame)), smoothing, smoothingFrameMs: round(tickMs),
            };
        },
    };
    return engine;
}
