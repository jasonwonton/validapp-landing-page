// Face lenses for the live camera, loaded on demand when a camera opens.
// attachCameraLenses() is the whole integration: an overlay canvas redrawn
// every animation frame, the carousel, preview swipes, and composite() for
// the captured photo. attachSkinSmoothing() is the same overlay alone, for the
// For You recorder. Nothing here touches the camera stream itself.
import { createLensEngine, lensSupport, smoothingSupport } from './engine.js';
import { createLensCarousel } from './carousel.js';
import { LENSES, ORIGINAL_LENS } from './catalog.js';

export { createLensEngine, createLensCarousel, lensSupport, LENSES };

const cssURL = new URL('./styles.css', import.meta.url).href;
function ensureStyles() {
    if (document.querySelector('link[data-lens-css]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = cssURL; link.dataset.lensCss = '';
    document.head.append(link);
}

// The last lens stays selected when the camera reopens in this session. (A
// filter someone made is its own camera's: made-filters.js keeps it.)
let lastLensId = ORIGINAL_LENS.id;

/** The canvas over the video, redrawn while a lens or smooth skin is on. */
function attachOverlay({ video, isMirrored, engineOptions = {} }) {
    ensureStyles();
    const canvas = document.createElement('canvas');
    canvas.className = 'lens-overlay';
    canvas.setAttribute('aria-hidden', 'true');
    video.after(canvas);
    const ctx = canvas.getContext('2d');
    const engine = createLensEngine({ video, ...engineOptions });
    let frame = null, drawn = false, destroyed = false, drawnTime = -1;
    function size() {
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        // The controls span the sheet. Composite only over the visible video.
        const width = Math.round(video.clientWidth * ratio), height = Math.round(video.clientHeight * ratio);
        if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; drawn = false; }
    }
    function tick(timestamp) {
        frame = requestAnimationFrame(tick);
        size();
        engine.noteFrame(timestamp);
        // A whole picture changes only when the camera's does.
        if (drawn && engine.covers && video.currentTime === drawnTime) return;
        drawnTime = video.currentTime;
        if (drawn) ctx.clearRect(0, 0, canvas.width, canvas.height);
        drawn = engine.render(ctx, canvas.width, canvas.height, { mirrored: isMirrored(), timestamp });
    }
    function loop(run) {
        if (run && frame === null && !destroyed) frame = requestAnimationFrame(tick);
        if (!run && frame !== null) {
            cancelAnimationFrame(frame); frame = null;
            if (drawn) ctx.clearRect(0, 0, canvas.width, canvas.height);
            drawn = false;
        }
    }
    engine.subscribe(({ selected }) => { if (!destroyed) loop(selected !== ORIGINAL_LENS.id || engine.smoothing); });
    void engine.ready.then(ready => { if (ready && !destroyed) void engine.startSmoothing(); });
    return {
        engine,
        /** Something is on the picture: a photo is then the frame on screen, not a later still. */
        get active() { return drawn; },
        /**
         * Draw the lens onto a captured frame. `ctx` must hold the video
         * drawn with object-fit: cover into width x height; pass `mirrored`
         * exactly as that frame was drawn. `live`: a clip's frame, for which
         * the picture already on screen is used when it is a whole one.
         */
        composite(context, width, height, { mirrored = false, live = false } = {}) {
            if (live && drawn && engine.covers) { context.drawImage(canvas, 0, 0, width, height); return true; }
            return engine.render(context, width, height, { mirrored, timestamp: performance.now(), analyze: false, check: !live });
        },
        destroy() { destroyed = true; loop(false); engine.destroy(); canvas.remove(); },
    };
}

/** Smooth skin on selfies with no lenses. Null where the phone can't. */
export function attachSkinSmoothing({ video, isMirrored }) {
    return smoothingSupport() ? attachOverlay({ video, isMirrored }) : null;
}

export function attachCameraLenses({ stage, video, isMirrored = () => video.classList.contains('mirrored'), engineOptions = {}, onExplore = null, onMakeFilter = null, onHold = null, made = null }) {
    const overlay = attachOverlay({ video, isMirrored, engineOptions });
    const { engine } = overlay;
    const slot = document.createElement('div');
    slot.className = 'lens-carousel-slot';
    stage.append(slot);
    let destroyed = false, shownLenses = null;
    const kept = made?.kept ?? null;
    let restoring = true;

    const carousel = createLensCarousel({
        container: slot, lenses: engine.lenses, selected: kept?.on ? kept.lens.id : lastLensId, swipeTarget: stage, onExplore, onMakeFilter, onHold: onHold && (lens => onHold(lens.filter)),
        onSelect: id => { restoring = false; if (id !== engine.madeLens?.id) lastLensId = id; void engine.setLens(id); },
    });

    engine.subscribe(({ state, lenses, selected, pending }) => {
        if (destroyed) return;
        if (lenses !== shownLenses) { shownLenses = lenses; carousel.setLenses(lenses); }
        // No lenses at all (unsupported, too slow, or the model failed):
        // the camera is simply the plain camera again.
        slot.hidden = state === 'unavailable';
        if (state === 'unavailable') lastLensId = ORIGINAL_LENS.id;
        carousel.setSelected(pending ?? selected);
        carousel.setLoading(state === 'loading', state === 'loading' || pending ? (pending ?? null) : null);
        // Until the last one is back on, what is on now says nothing about it.
        if (!restoring && !pending) made?.note(engine.madeLens, selected === engine.madeLens?.id);
    });
    if (kept?.on) void engine.wear(kept.lens).then(() => { restoring = false; if (!destroyed) made.note(engine.madeLens, engine.selectedLens === engine.madeLens?.id); });
    else {
        if (kept) engine.keep(kept.lens);
        restoring = false;
        if (lastLensId !== ORIGINAL_LENS.id) void engine.setLens(lastLensId);
    }

    const controller = {
        engine, carousel,
        get active() { return overlay.active; },
        composite: overlay.composite,
        /** Puts on a filter someone made (null: takes it off and out of the row). */
        async wear(lens) {
            restoring = false;
            const on = await engine.wear(lens);
            if (on) lastLensId = ORIGINAL_LENS.id;
            return on;
        },
        setMaking: carousel.setMaking,
        destroy() {
            destroyed = true;
            overlay.destroy(); carousel.destroy();
            slot.remove();
            if (stage.cameraLenses === controller) delete stage.cameraLenses;
        },
    };
    // Diagnostics and tests reach the live controller from the stage.
    stage.cameraLenses = controller;
    return controller;
}
