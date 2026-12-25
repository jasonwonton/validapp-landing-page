import { releaseStreamRequest, startCameraPreview } from './camera/stream-request.js';
import { createMadeFilters } from './lenses/made-filters.js';
import { uiIcon } from './ui-icons-more.js';
import { setRuntimeStyles } from './runtime-style.js';
import { centerCrop, drawScaled } from './camera/photo-pipeline.js';
import { MICROPHONE_COPY, clearRecordWithoutSound, microphonePermission, microphonePrompt, recordsWithoutSound, rememberRecordWithoutSound } from './camera/microphone.js';
import { labelledOptics, selectedStopIndex, zoomControl, zoomLabel, zoomRangeOf } from './camera/zoom-stops.js';

// Live camera for chat photos/videos and Mementos (iOS ChatMediaCaptureView +
// ChatCameraController). Loaded on demand; its styles live in camera/camera.css.
//
// Captures are handed over as ImageBitmaps that already look like the preview:
// cropped to what the picture window shows (or to a fixed `aspect`, e.g.
// 3:4 Mementos, as iOS does) and mirrored for the front camera (iOS mirrors the
// preview, photos and videos alike). Nothing is JPEG-encoded here; the photo
// pipeline encodes exactly once when the photo is sent.
//
// Lens hook (for face-tracked lenses): `camera.setFrameHook(hook)` registers
//   hook(ctx, width, height, info)
// which is called
//   * for every preview frame, on a transparent canvas laid over the video
//     (info.target === "preview"),
//   * once on each captured photo, before it is handed over ("photo"),
//   * for every recorded video frame ("recording").
// `ctx` is already in output space: it shows the frame exactly as the user
// sees it (the capture crop, mirrored when info.mirrored). info = { target, mirrored,
// video, crop, toOutput(x, y) } where `video` is the raw <video> to track
// faces on, `crop` is the visible region in raw video pixels and
// `toOutput(x, y)` maps a raw video pixel to (x, y) in ctx, handling crop,
// scale and mirroring. Return nothing; draw synchronously. Pass null to remove.

const HOLD_TO_RECORD_MS = 260;
const RECORD_LOCK_TRAVEL = 76;
const SHUTTER_ZOOM_TRAVEL = 520;
const DOUBLE_TAP_MS = 300;
const TAP_TOLERANCE = 12;
const PINCH_DEAD_ZONE = 0.12;
const MAX_ZOOM_RATIO = 5;
const SCREEN_FLASH_MS = 1000;
// The contract's order; plain MP4 last for Safari builds that reject the codec string.
const VIDEO_TYPES = ['video/mp4;codecs=avc1,mp4a', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];

const icons = {
    flash: uiIcon("bolt"),
    flashAuto: uiIcon("bolt-auto"),
    // SF Symbols arrow.down.right.and.arrow.up.left (framed) and arrow.up.left.and.arrow.down.right (wide).
    wideOff: uiIcon("contract"),
    wideOn: uiIcon("expand"),
    micOff: uiIcon("mic-off"),
    flashOff: uiIcon("bolt-line-slash"),
};

let stylesPromise = null;
// Keep in step with cameraStreamRequest in chat/index.js. `deviceId` opens one
// named camera (the ultra-wide behind a zoom stop) instead of the facing's default.
export function cameraConstraints(facing, deviceId = null) {
    const camera = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: facing } };
    return { audio: false, video: { ...camera, width: { ideal: 1920 }, height: { ideal: 1440 } } };
}

export function ensureCameraStyles() {
    if (stylesPromise) return stylesPromise;
    const href = new URL('./camera/camera.css', import.meta.url).href;
    if ([...document.styleSheets].some((sheet) => sheet.href === href)) return (stylesPromise = Promise.resolve());
    stylesPromise = new Promise((resolve) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = href;
        const done = () => resolve();
        link.addEventListener('load', done, { once: true });
        link.addEventListener('error', done, { once: true });
        setTimeout(done, 3000);
        document.head.append(link);
    });
    return stylesPromise;
}

export function supportedVideoRecordingType() {
    if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return '';
    return VIDEO_TYPES.find((type) => MediaRecorder.isTypeSupported?.(type)) || '';
}

function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function withTimeout(promise, ms) {
    return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))]);
}

// The still from ImageCapture covers more of the sensor than the video
// stream; keep only what the preview showed (the stream is a centred crop).
function stillRegion(width, height, videoWidth, videoHeight, aspect) {
    const videoAspect = videoWidth / videoHeight;
    let regionWidth = width, regionHeight = height;
    if (width / height > videoAspect) regionWidth = height * videoAspect;
    else regionHeight = width / videoAspect;
    const inner = centerCrop(regionWidth, regionHeight, aspect);
    return { x: (width - regionWidth) / 2 + inner.x, y: (height - regionHeight) / 2 + inner.y, width: inner.width, height: inner.height };
}

// `memento: true` is the Memento camera (MementoSequentialCameraView): the
// back camera first, then the front one on a second shutter tap (or the other
// way round: its flip picks which goes first), with no lenses or library. It
// shows the Memento as it will be: a 3:4 frame with the small photo's place in
// its corner (MementoFrameGeometry), the second camera live in that corner.
export function createLiveCamera({ container, onCapture, onFallback, singlePhoto = false, initialFacing = 'environment', maxDimension = 2560, aspect = 3 / 4, haptic = null, recording = null, onExplore = null, onMakeFilter = null, onMadeFilter = null, memento = false, mementoHint = "Back camera first, then you", signal }) {
    container.innerHTML = `<div class="live-camera-stage"><video autoplay muted playsinline aria-label="Live camera preview"></video><canvas class="live-camera-overlay" aria-hidden="true" hidden></canvas><img class="live-camera-inset" alt="Memento preview" hidden><span class="live-camera-focus" aria-hidden="true" hidden></span><button type="button" class="live-camera-flash" data-camera-flash hidden></button><button type="button" class="live-camera-flip" data-camera-flip aria-label="Switch front and rear camera" disabled>${uiIcon('flip')}</button><button type="button" class="live-camera-zoom" data-camera-zoom hidden>1×</button><div class="live-camera-zoom-stops" role="group" aria-description="Pinch the preview to zoom between them" hidden></div><button type="button" class="live-camera-wide" data-camera-wide aria-label="Wide selfie" aria-description="Shows more of the scene around you" hidden></button><span class="live-camera-timer" role="timer" aria-live="off" hidden></span><div class="live-camera-message" role="status"></div></div><div class="live-camera-controls"><button type="button" data-camera-library aria-label="Choose a photo instead">${uiIcon('memento')}</button><div class="live-camera-shutter-wrap"><span class="live-camera-lock" aria-hidden="true" hidden>${uiIcon('lock-open-filled')}${uiIcon('lock-filled')}<i>${uiIcon('back')}</i></span><span class="live-camera-mic-off" aria-hidden="true" hidden>${icons.micOff}</span><button type="button" class="camera-shutter" data-haptic="manual" data-camera-shutter aria-label="Take photo" disabled><span></span></button></div><span aria-hidden="true"></span></div><p class="live-camera-hint">Tap to capture</p><div class="live-camera-alternatives"><button type="button" data-camera-retry hidden>Try camera again</button><button type="button" data-camera-single hidden>Use one photo</button></div><div class="live-camera-screen-flash" hidden></div>${memento ? `<strong class="live-camera-title">Memento</strong><span class="live-camera-next" role="img">${uiIcon('person-circle')}${uiIcon('camera')}<small></small></span><span class="live-camera-step" aria-live="polite"></span><button type="button" class="live-camera-retake-back" data-camera-retake-back aria-label="Retake the back photo" hidden>${uiIcon('retake')}<span>Retake back</span></button>` : ''}`;
    const $ = selector => container.querySelector(selector);
    const video = $('video'), message = $('.live-camera-message'), stage = $('.live-camera-stage');
    // Only the picture is in the frame: 9:16, or a Memento's 3:4. The controls
    // and the lens carousel are on the full-screen stage.
    const frame = document.createElement('div');
    frame.className = 'live-camera-frame';
    stage.prepend(frame);
    frame.append(video, $('.live-camera-overlay'), $('.live-camera-focus'));
    if (memento) {
        container.classList.add('is-memento');
        frame.append($('.live-camera-inset'), $('.live-camera-next'), $('.live-camera-step'), $('.live-camera-zoom-stops'), $('[data-camera-retake-back]'));
        $('[data-camera-flip]').setAttribute('aria-label', 'Switch which camera goes first');
        $('.live-camera-controls').lastElementChild.replaceWith($('[data-camera-flip]'));
    }
    // Beside the shutter, across from the library: the worn filter's Share (CameraWornLensActions).
    const wornActions = onMadeFilter && !memento ? document.createElement('div') : null;
    if (wornActions) {
        wornActions.className = 'live-camera-worn'; wornActions.hidden = true;
        wornActions.innerHTML = `<button type="button" data-camera-share-filter aria-label="Share filter">${uiIcon('upload')}</button>`;
        $('.live-camera-controls').lastElementChild.replaceWith(wornActions);
    }
    const shutter = $('[data-camera-shutter]'), flashButton = $('[data-camera-flash]'), zoomButton = $('[data-camera-zoom]');
    if (singlePhoto) $('[data-camera-library]').setAttribute('aria-label', 'Photo library');
    let stream = null, previewStart = null, generation = 0, pending = null, busy = false, opened = false, picking = false, covered = false;
    let facing = initialFacing, firstFacing = initialFacing, photos = [], insetURL = null, permissionTimer = null;
    // The camera each photo came from, as the browser reports it (null: it doesn't say).
    let side = null, sides = [];
    let mirrored = false, capabilities = {}, zoom = 1, frameHook = null, overlayFrame = 0;
    let flashMode = memento ? 'off' : 'auto', lowLight = false, lightTimer = null, screenFlashTimer = null;
    let lastTap = null, pinch = null;
    // Zoom stops: the cameras the browser names (labelledOptics), the one open
    // when it isn't the facing's default, and the selfie's wide framing.
    let optics = { backUltraWide: null, frontUltraWide: null }, lensDeviceId = null, frontWide = false, control = { kind: 'none' };
    let press = null, rec = null;
    const pointers = new Map();
    const feedback = (kind) => { try { haptic?.(kind); } catch (_) { /* optional */ } };

    function track() { return stream?.getVideoTracks()[0] || null; }
    // The preview fills the picture window (object-fit: cover), and a capture is
    // exactly that: the window's shape, or the fixed one it has (a Memento's 3:4).
    function pictureAspect() { return frame.clientWidth && frame.clientHeight ? frame.clientWidth / frame.clientHeight : 3 / 4; }
    function captureAspect() { return aspect === 'fill' ? pictureAspect() : aspect; }
    function previewCrop() { return centerCrop(video.videoWidth, video.videoHeight, pictureAspect()); }
    function captureCrop() { return centerCrop(video.videoWidth, video.videoHeight, captureAspect()); }
    function mapper(crop, width, height) {
        return (x, y) => {
            const outX = (x - crop.x) / crop.width * width;
            return [mirrored ? width - outX : outX, (y - crop.y) / crop.height * height];
        };
    }
    function runHook(context, width, height, target) {
        if (!frameHook || !video.videoWidth) return;
        const crop = target === 'preview' ? previewCrop() : captureCrop();
        try {
            context.save();
            frameHook(context, width, height, { target, mirrored, video, crop, toOutput: mapper(crop, width, height) });
        } catch (error) {
            console.warn('Camera frame hook failed', error);
        } finally {
            context.restore();
        }
    }
    function paintOverlay() {
        overlayFrame = 0;
        const canvas = $('.live-camera-overlay');
        if (!frameHook || !stream) { canvas.hidden = true; return; }
        canvas.hidden = false;
        const ratio = Math.min(2, devicePixelRatio || 1);
        const width = Math.round(frame.clientWidth * ratio), height = Math.round(frame.clientHeight * ratio);
        if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
        const context = canvas.getContext('2d');
        context.clearRect(0, 0, width, height);
        runHook(context, width, height, 'preview');
        overlayFrame = requestAnimationFrame(paintOverlay);
    }
    function startOverlay() { if (frameHook && stream && !overlayFrame) overlayFrame = requestAnimationFrame(paintOverlay); }
    function stopOverlay() { cancelAnimationFrame(overlayFrame); overlayFrame = 0; $('.live-camera-overlay').hidden = true; }

    function release() {
        if (previewStart) {
            previewStart.abort();
            previewStart = pending = null;
        }
        stopOverlay();
        clearInterval(lightTimer); lightTimer = null;
        stream?.getTracks().forEach(item => item.stop());
        stream = null; video.srcObject = null;
        clearTimeout(permissionTimer);
        shutter.disabled = true;
        $('[data-camera-flip]').disabled = true;
        flashButton.hidden = true;
        zoomButton.hidden = true;
        $('.live-camera-zoom-stops').hidden = true;
        $('[data-camera-wide]').hidden = true;
    }
    function stop() { generation++; busy = false; cancelPress(); void stopRecording({ discard: true }); hideScreenFlash(); release(); }
    // ---- Face lenses (app/lenses, loaded on demand) -------------------------
    // Hooks: open() attaches, close() detaches, grabPhoto() and the recorder
    // composite onto the output. The overlay canvas and carousel live inside .live-camera-stage.
    let lenses = null, lensesLoad = null;
    const made = createMadeFilters({ onWorn: () => feedback('success') });
    if (wornActions) {
        made.filters.subscribe(worn => { wornActions.hidden = !worn; });
        wornActions.addEventListener('click', event => { if (event.target.closest('button') && made.filters.worn && !rec) onMadeFilter.share(made.filters.worn); });
    }
    function attachLenses() {
        if (lensesLoad) return;
        const load = lensesLoad = import('./lenses/index.js').then(({ attachCameraLenses }) => {
            if (lensesLoad !== load || !opened) return;
            lenses = attachCameraLenses({ stage, video, onExplore, onMakeFilter, onHold: onMadeFilter?.held, made });
            made.attach(lenses);
        }).catch(() => { if (lensesLoad === load) made.attach(null); });
        made.expect();
    }
    function detachLenses() { lensesLoad = null; made.detach(); lenses?.destroy(); lenses = null; }
    // Photos and recordings are drawn mirrored like the preview for the front
    // camera (see grabPhoto/startRecording), so the lens follows the same flag.
    const compositeLenses = (context, width, height, live = false) => lenses?.composite(context, width, height, { mirrored, live });
    // ---- end face lenses ----------------------------------------------------
    function clearPhotos() {
        photos.forEach(photo => photo.close?.());
        photos = [];
        if (insetURL) URL.revokeObjectURL(insetURL);
        insetURL = null; $('img').removeAttribute('src'); $('img').hidden = true;
        $('[data-camera-single]').hidden = true;
    }
    function failure(text) {
        message.textContent = text;
        $('[data-camera-retry]').hidden = false;
        $('[data-camera-library]').hidden = memento;
        // Without a second camera, the back photo alone can still be posted.
        if (memento && photos.length === 1) $('[data-camera-single]').hidden = false;
    }
    function renderMementoStep() {
        if (!memento) return;
        const second = photos.length === 1, backFirst = firstFacing === 'environment';
        container.classList.toggle('is-second', second);
        $('.live-camera-step').textContent = second ? (backFirst ? '2 of 2 · Now you' : '2 of 2 · Now the back') : backFirst ? '1 of 2 · Back camera' : '1 of 2 · You';
        // MementoInsetSlot: the corner the second photo goes in.
        const slot = $('.live-camera-next');
        slot.classList.toggle('is-back', !backFirst);
        slot.setAttribute('aria-label', backFirst ? 'Your selfie goes here next' : 'The back photo goes here next');
        slot.querySelector('small').textContent = backFirst ? 'Selfie next' : 'Back camera next';
        const retake = $('[data-camera-retake-back]');
        retake.hidden = !second;
        retake.setAttribute('aria-label', backFirst ? 'Retake the back photo' : 'Retake the selfie');
        retake.querySelector('span').textContent = backFirst ? 'Retake back' : 'Retake selfie';
        $('[data-camera-flip]').hidden = second;
        shutter.setAttribute('aria-label', facing === 'user' ? 'Take the front photo' : 'Take the back photo');
        refreshHint();
    }
    function recordingAllowed() { return Boolean(recording && supportedVideoRecordingType() && recording.limitFor?.(supportedVideoRecordingType()) > 0); }
    function refreshHint() {
        if (memento) {
            $('.live-camera-hint').textContent = photos.length === 1
                ? (firstFacing === 'environment' ? 'Now you, in the top corner' : 'Now the back, in the top corner')
                : firstFacing === 'environment' ? mementoHint : 'You first, then the back camera';
            shutter.removeAttribute('aria-description');
            return;
        }
        $('.live-camera-hint').textContent = recordingAllowed() ? 'Tap for a photo, hold for video' : 'Tap to capture';
        shutter.setAttribute('aria-description', recordingAllowed() ? 'Tap for a photo or hold to record a video. Slide left while holding to lock recording.' : '');
        if (!recordingAllowed()) shutter.removeAttribute('aria-description');
    }

    function readCapabilities() {
        capabilities = {};
        try { capabilities = track()?.getCapabilities?.() || {}; } catch (_) { capabilities = {}; }
        const settings = track()?.getSettings?.() || {};
        const range = zoomRangeOf(capabilities, MAX_ZOOM_RATIO);
        // The rear camera opens on the main camera at 1× (CameraZoomStops.rearOpeningDisplay),
        // also when its range reaches the ultra-wide below 1.
        zoom = Number(settings.zoom || range?.min || 1);
        if (range && range.min < 0.95 && !lensDeviceId && !(facing === 'user' && frontWide) && Math.abs(zoom - 1) > 0.01) setZoom(1);
        renderZoom();
        renderFlash();
        void readOptics();
    }
    // Camera labels come after access is granted.
    async function readOptics() {
        const expected = generation;
        try {
            const devices = await navigator.mediaDevices?.enumerateDevices?.() || [];
            if (expected !== generation) return;
            optics = labelledOptics(devices);
        } catch (_) { optics = { backUltraWide: null, frontUltraWide: null }; }
        renderZoom();
    }
    function zoomRange() { return zoomRangeOf(capabilities, MAX_ZOOM_RATIO); }
    const onUltraWide = () => Boolean(lensDeviceId) && lensDeviceId === optics.backUltraWide?.deviceId;
    // The zoom as shown: 1 is the main camera; the ultra-wide's own 1 is .5.
    function displayZoom() {
        const range = zoomRange();
        if (onUltraWide()) return 0.5 * (range ? zoom / Math.max(1, range.min) : 1);
        if (!range) return 1;
        return range.min < 0.95 ? zoom : zoom / range.min;
    }
    function renderZoom() {
        control = stream ? zoomControl({ facing: mirrored ? 'user' : facing, capabilities, optics, onUltraWide: onUltraWide(), frontWide }) : { kind: 'none' };
        // A Memento's zoom is the back camera's .5 and 1x, while it is the big picture (MementoLensChip).
        if (memento && (control.kind !== 'stops' || photos.length)) control = { kind: 'none' };
        const live = zoomLabel(displayZoom());
        // One chip that toggles 1× and 2× (CameraZoomControl's last case).
        zoomButton.hidden = control.kind !== 'toggle';
        zoomButton.textContent = `${live}×`;
        zoomButton.setAttribute('aria-label', `Camera zoom, ${live}×`);
        zoomButton.setAttribute('aria-description', 'Tap to change zoom, or pinch the preview');
        // One chip per camera, the selected one showing the live value (CameraZoomStopsBar).
        const bar = $('.live-camera-zoom-stops');
        bar.hidden = control.kind !== 'stops';
        if (control.kind === 'stops') {
            const selected = selectedStopIndex(displayZoom(), control.stops);
            const markup = control.stops.map((stop, index) => {
                const isSelected = index === selected;
                const switchesCamera = stop.id === 'ultra-wide' || (stop.id === 'wide' && onUltraWide());
                return `<button type="button" class="${isSelected ? 'selected' : ''}" data-zoom-stop="${stop.id}" aria-label="Zoom ${stop.label}" aria-pressed="${isSelected}" ${switchesCamera && rec ? 'disabled' : ''}>${isSelected ? `${live}×` : stop.label}</button>`;
            }).join('');
            if (bar.innerHTML !== markup) bar.innerHTML = markup;
        } else bar.innerHTML = '';
        // The selfie's ⤢ wide toggle (CameraWideFramingToggle): arrows in while framed tight, out while wide.
        const wide = $('[data-camera-wide]');
        wide.hidden = control.kind !== 'wide';
        wide.disabled = Boolean(rec) || busy || pending;
        wide.classList.toggle('on', frontWide);
        wide.setAttribute('aria-pressed', String(frontWide));
        wide.innerHTML = frontWide ? icons.wideOn : icons.wideOff;
    }
    // A stop on another camera reopens the stream on it; one on this camera zooms.
    function selectZoomStop(id) {
        const range = zoomRange();
        feedback('selection');
        if (id === 'ultra-wide' && optics.backUltraWide) {
            if (onUltraWide()) return range && setZoom(range.min);
            return switchLens(optics.backUltraWide.deviceId);
        }
        if (id === 'zoom-wide' && range) return setZoom(range.min);
        if (id === 'wide') {
            if (onUltraWide()) return switchLens(null);
            if (range) setZoom(range.min < 0.95 ? 1 : range.min);
        }
    }
    function switchLens(deviceId) {
        if (busy || pending || rec) return;
        lensDeviceId = deviceId;
        void start();
    }
    function toggleFrontWide() {
        if (busy || pending || rec) return;
        feedback('selection');
        frontWide = !frontWide;
        if (optics.frontUltraWide) return switchLens(frontWide ? optics.frontUltraWide.deviceId : null);
        const range = zoomRange();
        if (range) setZoom(frontWide ? range.min : Math.max(range.min, 1));
        renderZoom();
    }
    let zoomFrame = 0, zoomTarget = null;
    function setZoom(value) {
        const range = zoomRange();
        if (!range) return;
        zoomTarget = Math.min(range.max, Math.max(range.min, value));
        zoom = zoomTarget;
        renderZoom();
        if (zoomFrame) return;
        zoomFrame = requestAnimationFrame(() => {
            zoomFrame = 0;
            track()?.applyConstraints({ advanced: [{ zoom: zoomTarget }] }).catch(() => {});
        });
    }

    function torchSupported() { return capabilities.torch === true; }
    function flashAvailable() { return mirrored || torchSupported(); }
    function flashWanted() { return flashMode === 'on' || (flashMode === 'auto' && lowLight); }
    function renderFlash() {
        flashButton.hidden = !stream || !flashAvailable() || Boolean(rec);
        const lit = flashWanted();
        flashButton.innerHTML = flashMode === 'on' ? icons.flash : flashMode === 'auto' ? icons.flashAuto : icons.flashOff;
        flashButton.classList.toggle('lit', flashMode === 'on' || (flashMode === 'auto' && lowLight));
        flashButton.setAttribute('aria-label', `Flash: ${flashMode === 'auto' ? 'Auto' : flashMode === 'on' ? 'On' : 'Off'}`);
    }
    // Low light is judged from the preview itself, like ChatLowLightClassifier.
    function sampleLight() {
        if (!video.videoWidth || document.hidden) return;
        try {
            const canvas = document.createElement('canvas');
            canvas.width = 24; canvas.height = 32;
            const context = canvas.getContext('2d', { willReadFrequently: true });
            context.drawImage(video, 0, 0, 24, 32);
            const data = context.getImageData(0, 0, 24, 32).data;
            let total = 0;
            for (let i = 0; i < data.length; i += 4) total += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
            const luma = total / (data.length / 4) / 255;
            const next = lowLight ? luma < 0.24 : luma < 0.18;
            if (next !== lowLight) { lowLight = next; renderFlash(); }
        } catch (_) { /* a tainted or stopped frame keeps the last reading */ }
    }
    function hideScreenFlash() {
        clearTimeout(screenFlashTimer);
        $('.live-camera-screen-flash').hidden = true;
    }
    async function showScreenFlash() {
        $('.live-camera-screen-flash').hidden = false;
        // Always restore, even if a capture hangs.
        clearTimeout(screenFlashTimer);
        screenFlashTimer = setTimeout(hideScreenFlash, 6000);
        await wait(SCREEN_FLASH_MS);
    }
    async function setTorch(on) {
        if (!torchSupported()) return;
        await track()?.applyConstraints({ advanced: [{ torch: on }] }).catch(() => {});
    }

    async function start(prefetched) {
        // Permission may resolve after the page has hidden or another request has begun.
        if (!opened || document.hidden || pending || !navigator.mediaDevices?.getUserMedia) releaseStreamRequest(prefetched);
        if (!opened) return;
        if (document.hidden) return failure('Camera paused. Tap Try camera again when you return.');
        picking = false;
        if (pending) return failure('Respond to the camera permission prompt first, then try again.');
        stop();
        const requestGeneration = generation;
        message.textContent = 'Starting camera…';
        $('[data-camera-retry]').hidden = true;
        $('[data-camera-library]').hidden = !singlePhoto || memento;
        refreshHint();
        if (!navigator.mediaDevices?.getUserMedia) return failure(memento ? 'Live capture is unavailable here. Open in a supported browser.' : 'Live capture is unavailable here. Open in a supported browser or choose a photo.');
        pending = requestGeneration;
        permissionTimer = setTimeout(() => {
            if (generation === requestGeneration && opened) failure('Allow camera access in your browser to take a photo.');
        }, 10_000);
        try {
            // 4:3 at the highest common resolution: phones return their full
            // sensor field of view, which the full-screen preview then fills
            // the screen with (as iOS does).
            // A stream requested inside the opening tap (see cameraStreamRequest)
            // is used first: iOS may refuse a request made after awaiting the
            // lazily loaded camera module.
            const acquired = await (prefetched || navigator.mediaDevices.getUserMedia(cameraConstraints(facing, lensDeviceId)));
            if (requestGeneration !== generation || !opened || document.hidden) { acquired.getTracks().forEach(item => item.stop()); return; }
            clearTimeout(permissionTimer);
            $('[data-camera-retry]').hidden = true;
            message.textContent = 'Starting camera…';
            stream = acquired;
            const actualFacing = lensDeviceId ? facing : stream.getVideoTracks()[0]?.getSettings?.().facingMode;
            if (photos.length && actualFacing && actualFacing !== facing) {
                throw new DOMException('The other camera is unavailable.', 'NotReadableError');
            }
            // A webcam that does not report its facing is treated as the one asked for.
            mirrored = actualFacing ? actualFacing === 'user' : facing === 'user';
            side = actualFacing || null;
            video.classList.toggle('mirrored', mirrored);
            previewStart = new AbortController();
            await startCameraPreview(video, stream, previewStart.signal);
            if (requestGeneration !== generation || !opened) return;
            previewStart = null;
            message.textContent = '';
            shutter.disabled = false;
            $('[data-camera-flip]').disabled = false;
            readCapabilities();
            lowLight = false;
            sampleLight();
            lightTimer = setInterval(sampleLight, 1200);
            startOverlay();
            stream.getVideoTracks()[0]?.addEventListener('ended', () => {
                if (requestGeneration !== generation) return;
                stop(); failure('Camera disconnected. Try again or choose a photo.');
            }, { once: true });
        } catch (error) {
            if (requestGeneration !== generation || !opened) return;
            // A named camera that is gone opens the facing's default instead.
            if (lensDeviceId && ['OverconstrainedError', 'NotFoundError', 'NotReadableError'].includes(error?.name)) {
                lensDeviceId = null;
                frontWide = false;
                pending = null;
                return void start();
            }
            release();
            failure(error.name === 'NotAllowedError' ? 'Camera access is off. Allow it in your browser settings, then try again.' : 'The camera could not start. Close other camera apps and try again.');
        } finally {
            if (pending === requestGeneration) pending = null;
            if (requestGeneration === generation) clearTimeout(permissionTimer);
        }
    }

    // A higher-resolution still where the browser offers one (Android
    // Chrome's ImageCapture), otherwise the current video frame.
    async function stillSource() {
        const current = track();
        if (typeof ImageCapture !== 'function' || !current) return null;
        try {
            const imageCapture = new ImageCapture(current);
            const photoCapabilities = await withTimeout(imageCapture.getPhotoCapabilities(), 1500);
            const maxPixels = Number(photoCapabilities?.imageWidth?.max || 0) * Number(photoCapabilities?.imageHeight?.max || 0);
            if (maxPixels < video.videoWidth * video.videoHeight * 1.5) return null;
            const blob = await withTimeout(imageCapture.takePhoto(), 5000);
            const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
            if ((bitmap.width > bitmap.height) !== (video.videoWidth > video.videoHeight)) { bitmap.close(); return null; }
            return bitmap;
        } catch (_) {
            return null;
        }
    }

    async function grabPhoto() {
        // With a lens or smooth skin on it, the photo is the frame on screen, as on the
        // iPhone: a still taken a moment later would have the face somewhere else.
        const still = lenses?.active ? null : await stillSource();
        try {
            const source = still || video;
            const region = still ? stillRegion(still.width, still.height, video.videoWidth, video.videoHeight, captureAspect()) : captureCrop();
            const scale = Math.min(1, maxDimension / Math.max(region.width, region.height));
            const canvas = drawScaled(source, region, region.width * scale, region.height * scale, { mirrored });
            runHook(canvas.getContext('2d'), canvas.width, canvas.height, 'photo');
            compositeLenses(canvas.getContext('2d'), canvas.width, canvas.height);
            const bitmap = await createImageBitmap(canvas);
            canvas.width = canvas.height = 0;
            return bitmap;
        } finally {
            still?.close();
        }
    }

    // The first photo, still in the frame while the second camera is live.
    async function insetPreview(bitmap) {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 1080 / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
        return blob ? URL.createObjectURL(blob) : null;
    }

    async function capture() {
        if (busy || rec || !stream || !video.videoWidth || !video.videoHeight) return;
        // Here, not on the button's click: a disabled button gets none.
        feedback(memento ? 'medium' : 'light');
        busy = true;
        shutter.disabled = true;
        const captureGeneration = generation;
        let bitmap = null;
        const flash = flashWanted() && flashAvailable();
        try {
            if (flash && mirrored) await showScreenFlash();
            else if (flash) { await setTorch(true); await wait(350); }
            if (captureGeneration !== generation || !opened) return;
            bitmap = await grabPhoto();
        } catch {
            if (captureGeneration === generation && opened) failure('That photo could not be captured. Please try again.');
        } finally {
            hideScreenFlash();
            if (flash && !mirrored) void setTorch(false);
        }
        try {
            if (!bitmap) return;
            if (captureGeneration !== generation || !opened) { bitmap.close(); return; }
            sides[photos.push(bitmap) - 1] = side;
            if (singlePhoto || photos.length === 2) return finish();
            const preview = await insetPreview(photos[0]);
            if (captureGeneration !== generation || !opened) {
                if (preview) URL.revokeObjectURL(preview);
                return;
            }
            insetURL = preview;
            if (insetURL) { $('img').src = insetURL; $('img').hidden = false; }
            facing = facing === 'environment' ? 'user' : 'environment';
            // Back first, then "Now you": the second photo is its own shutter
            // tap, as on iPhones without MultiCam. The back photo alone stays
            // available if the front camera fails.
            busy = false;
            lensDeviceId = null;
            const starting = start();
            renderMementoStep();
            await starting;
        } catch {
            if (captureGeneration === generation && opened) failure('That photo could not be captured. Please try again.');
        } finally { busy = false; if (stream && opened && !rec) shutter.disabled = false; }
    }

    // Hold-to-record (iOS: 260 ms hold, slide left 76 pt onto the lock).
    function cancelPress() {
        if (!press) return;
        clearTimeout(press.timer);
        press = null;
    }
    function renderRecording() {
        container.classList.toggle('is-recording', Boolean(rec));
        container.classList.toggle('is-record-locked', Boolean(rec?.locked));
        shutter.setAttribute('aria-label', rec ? 'Stop recording' : 'Take photo');
        $('.live-camera-lock').hidden = !rec;
        $('.live-camera-timer').hidden = !rec;
        $('[data-camera-library]').classList.toggle('recording-hidden', Boolean(rec));
        $('[data-camera-flip]').classList.toggle('recording-hidden', Boolean(rec));
        wornActions?.classList.toggle('recording-hidden', Boolean(rec));
        renderZoom();
        renderFlash();
    }
    function updateLock(progress) {
        setRuntimeStyles($('.live-camera-lock'), { '--lock-fill': String(0.55 + progress * 0.3), transform: `scale(${1 + progress * 0.2})` });
    }
    // ---- Microphone (CameraMicrophoneModel): asked at the first hold, never when the camera opens.
    let micGranted = null;
    async function renderMicrophone(granted = null) {
        if (granted !== null) micGranted = granted;
        else micGranted = (await microphonePermission()) === 'granted';
        // The mark on the shutter while the microphone is off; it stays after "Record without sound".
        const off = !micGranted && (recordsWithoutSound() || (await microphonePermission()) === 'denied');
        container.classList.toggle('is-mic-off', off);
        $('.live-camera-mic-off').hidden = !off || memento;
        if (off && recordingAllowed()) shutter.setAttribute('aria-description', MICROPHONE_COPY.shutterHintMicrophoneOff);
        else refreshHint();
    }
    // The hold became a video: with sound when the microphone is on, without once chosen;
    // otherwise the primer (not asked yet) or the sheet (off or busy), and the hold ends.
    async function holdToRecord(pointerId) {
        if (!press || press.id !== pointerId) return;
        if (recordsWithoutSound() && (await microphonePermission()) !== 'granted') {
            if (!press || press.id !== pointerId) return;
            press.recording = true;
            feedback('light');
            return void startRecording({ silent: true });
        }
        const permission = await microphonePermission();
        if (!press || press.id !== pointerId) return;
        if (permission === 'granted' || permission === 'unknown') {
            press.recording = true;
            feedback('light');
            return void startRecording();
        }
        cancelPress();
        feedback('warning');
        container.classList.remove('is-pressing');
        if (permission === 'prompt') return void askMicrophone('primer');
        void askMicrophone('off');
    }
    let asking = false;
    async function askMicrophone(first) {
        if (asking || !opened) return;
        asking = true;
        try {
            let kind = first;
            // At most one more sheet: a primer whose question was refused, or a retry that failed differently.
            for (let round = 0; round < 2 && opened; round += 1) {
                const choice = await microphonePrompt(kind);
                // The camera closed while the sheet was up: nothing more, and no microphone for a camera that is gone.
                if (!opened) return;
                if (choice === 'recordWithoutSound') { rememberRecordWithoutSound(); return; }
                if (choice !== 'primary') return;
                // The primer always goes on to the browser's question; Retry asks again.
                const answer = await navigator.mediaDevices.getUserMedia({ audio: true }).catch((error) => error);
                if (answer instanceof MediaStream) {
                    answer.getTracks().forEach((item) => item.stop());
                    clearRecordWithoutSound();
                    micGranted = true;
                    return;
                }
                const next = answer?.name === 'NotAllowedError' || answer?.name === 'SecurityError' ? 'off' : 'busy';
                if (kind !== 'primer' && next === kind) return;
                kind = next;
            }
        } finally {
            asking = false;
            void renderMicrophone();
        }
    }
    async function startRecording({ silent = false } = {}) {
        let microphoneFailure = 'busy';
        const mimeType = supportedVideoRecordingType();
        const limit = recording?.limitFor?.(mimeType) || 0;
        if (!mimeType || !limit || rec || busy || !stream || !video.videoWidth) return;
        busy = true;
        const recordingGeneration = generation;
        let audio = null;
        try {
            audio = silent ? null : await navigator.mediaDevices.getUserMedia({ audio: true }).catch((error) => {
                microphoneFailure = error?.name === 'NotAllowedError' || error?.name === 'SecurityError' ? 'off' : 'busy';
                return null;
            });
            if (audio) { clearRecordWithoutSound(); renderMicrophone(true); }
            if (recordingGeneration !== generation || !opened || !press) { audio?.getTracks().forEach(item => item.stop()); return; }
            // The microphone was expected and didn't come (busy, or turned off since):
            // no clip that is silently missing its sound (CameraMicrophoneCopy.busy).
            if (!audio && !silent) {
                cancelPress();
                container.classList.remove('is-pressing');
                return void askMicrophone(microphoneFailure);
            }
            const crop = captureCrop();
            const scale = Math.min(1, 1280 / Math.max(crop.width, crop.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(crop.width * scale / 2) * 2; canvas.height = Math.round(crop.height * scale / 2) * 2;
            const context = canvas.getContext('2d', { alpha: false });
            const draw = () => {
                if (!rec || rec.canvas !== canvas) return;
                context.save();
                if (mirrored) { context.translate(canvas.width, 0); context.scale(-1, 1); }
                const current = captureCrop();
                context.drawImage(video, current.x, current.y, current.width, current.height, 0, 0, canvas.width, canvas.height);
                context.restore();
                runHook(context, canvas.width, canvas.height, 'recording');
                compositeLenses(context, canvas.width, canvas.height, true);
                if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(draw);
                else requestAnimationFrame(draw);
            };
            const output = canvas.captureStream(30);
            audio?.getAudioTracks().forEach(item => output.addTrack(item));
            const recorder = new MediaRecorder(output, { mimeType, videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 128_000 });
            // The last chunk arrives after stop(), when `rec` is already cleared.
            const chunks = [];
            rec = { recorder, canvas, output, audio, mimeType, limit, chunks, startedAt: performance.now(), locked: false, poster: null, timer: null, stopped: null, hasAudio: Boolean(audio) };
            recorder.addEventListener('dataavailable', event => { if (event.data?.size) chunks.push(event.data); });
            rec.stopped = new Promise(resolve => recorder.addEventListener('stop', resolve, { once: true }));
            draw();
            recorder.start(1000);
            if (flashWanted() && !mirrored) void setTorch(true);
            rec.timer = setInterval(tickRecording, 100);
            setTimeout(() => {
                if (!rec || rec.canvas !== canvas) return;
                const poster = drawScaled(canvas, { x: 0, y: 0, width: canvas.width, height: canvas.height }, canvas.width * Math.min(1, 960 / Math.max(canvas.width, canvas.height)), canvas.height * Math.min(1, 960 / Math.max(canvas.width, canvas.height)));
                poster.toBlob(blob => { if (rec?.canvas === canvas && blob) rec.poster = blob; poster.width = poster.height = 0; }, 'image/jpeg', 0.8);
            }, 250);
            tickRecording();
            renderRecording();
            updateLock(0);
            // A microphone lost mid-clip stops it unsaved, unless this is a clip without sound.
            audio?.getAudioTracks()[0]?.addEventListener('ended', () => {
                if (!rec || rec.canvas !== canvas) return;
                void stopRecording({ discard: true });
                // CameraMicrophoneGate.lostMidRecording: access gone is the off sheet, not a Retry.
                void microphonePermission().then((state) => askMicrophone(state === 'denied' ? 'lostOff' : 'lost'));
            }, { once: true });
        } catch (error) {
            audio?.getTracks().forEach(item => item.stop());
            rec = null;
            renderRecording();
            message.textContent = 'Video recording could not start. Take a photo instead.';
        } finally {
            busy = false;
        }
    }
    function tickRecording() {
        if (!rec) return;
        const elapsed = performance.now() - rec.startedAt;
        $('.live-camera-timer').textContent = `${(Math.min(elapsed, rec.limit) / 1000).toFixed(1)} / ${Math.round(rec.limit / 1000)}`;
        if (elapsed >= rec.limit) void stopRecording();
    }
    async function stopRecording({ discard = false } = {}) {
        const current = rec;
        if (!current) return;
        rec = null;
        clearInterval(current.timer);
        const durationMs = Math.round(Math.min(current.limit, performance.now() - current.startedAt));
        if (current.recorder.state !== 'inactive') current.recorder.stop();
        await current.stopped;
        current.output.getTracks().forEach(item => item.stop());
        current.audio?.getTracks().forEach(item => item.stop());
        if (!mirrored) void setTorch(false);
        current.canvas.width = current.canvas.height = 0;
        renderRecording();
        if (discard || !opened) return;
        if (durationMs < 500 || !current.chunks.length) { message.textContent = 'Hold longer to record a video.'; setTimeout(() => { if (message.textContent.startsWith('Hold')) message.textContent = ''; }, 2000); return; }
        const type = current.mimeType.split(';')[0];
        const file = new File(current.chunks, type === 'video/mp4' ? 'recording.mp4' : 'recording.webm', { type, lastModified: Date.now() });
        const poster = current.poster ? new File([current.poster], 'chat-video-thumbnail.jpg', { type: 'image/jpeg', lastModified: Date.now() }) : null;
        close();
        recording?.onRecorded?.({ file, durationMs, poster, mimeType: current.mimeType, mirrored, hasAudio: current.hasAudio });
    }

    shutter.addEventListener('pointerdown', event => {
        if (event.button !== 0 || shutter.disabled) return;
        event.preventDefault();
        try { shutter.setPointerCapture(event.pointerId); } catch (_) { /* synthetic pointers */ }
        if (rec) { press = { id: event.pointerId, stopOnRelease: true, x: event.clientX, y: event.clientY }; return; }
        if (busy || !stream) return;
        press = { id: event.pointerId, x: event.clientX, y: event.clientY, recording: false, zoomStart: zoom };
        container.classList.add('is-pressing');
        if (recordingAllowed()) {
            press.timer = setTimeout(() => {
                if (!press || press.id !== event.pointerId) return;
                void holdToRecord(event.pointerId);
            }, HOLD_TO_RECORD_MS);
        }
    });
    shutter.addEventListener('pointermove', event => {
        if (!press || press.id !== event.pointerId || !rec || rec.locked || press.stopOnRelease) return;
        const progress = Math.min(1, Math.max(0, -(event.clientX - press.x) / RECORD_LOCK_TRAVEL));
        if (progress >= 1) {
            rec.locked = true;
            updateLock(0);
            feedback('medium');
            renderRecording();
        } else updateLock(progress);
        // Slide up to zoom in, down to zoom out, on a geometric curve.
        const range = zoomRange();
        if (range) setZoom(press.zoomStart * (range.max / range.min) ** (-(event.clientY - press.y) / SHUTTER_ZOOM_TRAVEL));
    });
    function releaseShutter(event, cancelled) {
        if (!press || press.id !== event.pointerId) return;
        const current = press;
        cancelPress();
        container.classList.remove('is-pressing');
        if (current.stopOnRelease) { void stopRecording(); return; }
        if (current.recording) {
            if (rec?.locked) return;
            void stopRecording({ discard: false });
            return;
        }
        if (!cancelled) void capture();
    }
    shutter.addEventListener('pointerup', event => releaseShutter(event, false));
    shutter.addEventListener('pointercancel', event => releaseShutter(event, !rec?.locked));
    // Keyboard and assistive activation: a click with no pointer sequence.
    shutter.addEventListener('click', event => {
        if (event.detail !== 0) return;
        if (rec) void stopRecording(); else void capture();
    });
    shutter.addEventListener('contextmenu', event => event.preventDefault());

    // Preview gestures: tap to focus, double-tap to flip, pinch to zoom.
    function showFocus(x, y) {
        const indicator = $('.live-camera-focus');
        // A Memento's second camera is live in the frame's corner.
        const bounds = video.getBoundingClientRect(), box = frame.getBoundingClientRect();
        if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
        setRuntimeStyles(indicator, { left: `${x - box.left}px`, top: `${y - box.top}px` });
        indicator.hidden = false;
        indicator.classList.remove('active');
        void indicator.offsetWidth;
        indicator.classList.add('active');
        clearTimeout(indicator.timer);
        indicator.timer = setTimeout(() => { indicator.hidden = true; indicator.classList.remove('active'); }, 500);
        feedback('light');
        const current = track();
        if (!current || !video.videoWidth) return;
        const crop = previewCrop();
        let nx = (x - bounds.left) / bounds.width;
        const ny = (y - bounds.top) / bounds.height;
        if (mirrored) nx = 1 - nx;
        const point = { x: (crop.x + nx * crop.width) / video.videoWidth, y: (crop.y + ny * crop.height) / video.videoHeight };
        const constraint = {};
        if ('pointsOfInterest' in (current.getSettings?.() || {}) || capabilities.pointsOfInterest) constraint.pointsOfInterest = [point];
        const modes = capabilities.focusMode || [];
        if (modes.includes('single-shot')) constraint.focusMode = 'single-shot';
        else if (modes.includes('continuous')) constraint.focusMode = 'continuous';
        const exposure = capabilities.exposureMode || [];
        if (exposure.includes('continuous')) constraint.exposureMode = 'continuous';
        if (Object.keys(constraint).length) current.applyConstraints({ advanced: [constraint] }).catch(() => {});
    }
    function flip() {
        if (busy || pending || rec || photos.length) return;
        feedback('light');
        facing = facing === 'environment' ? 'user' : 'environment';
        lensDeviceId = null;
        frontWide = false;
        firstFacing = facing;
        const starting = start();
        renderMementoStep();
        void starting;
    }
    stage.addEventListener('pointerdown', event => {
        if (event.target.closest('button') || !stream) return;
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, at: performance.now() });
        try { stage.setPointerCapture(event.pointerId); } catch (_) { /* synthetic pointers */ }
        if (pointers.size === 2) {
            const [a, b] = [...pointers.values()];
            pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom, active: false };
        }
    });
    stage.addEventListener('pointermove', event => {
        const point = pointers.get(event.pointerId);
        if (!point) return;
        point.x = event.clientX; point.y = event.clientY;
        if (!pinch || pointers.size < 2 || !zoomRange()) return;
        const [a, b] = [...pointers.values()];
        const ratio = Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.distance);
        if (!pinch.active) {
            // A 12% dead zone so an incidental second finger does not zoom.
            if (Math.abs(ratio - 1) < PINCH_DEAD_ZONE) return;
            pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom, active: true };
            return;
        }
        const before = displayZoom();
        setZoom(pinch.zoom * ratio);
        // CameraZoomStops.crossedStop: one tick as the pinch reaches or passes a stop.
        const after = displayZoom(), up = after > before, near = 0.005;
        if (control.stops?.some(({ display }) => up ? display > before + near && display <= after + near : display < before - near && display >= after - near)) feedback('selection');
    });
    function endStagePointer(event) {
        const point = pointers.get(event.pointerId);
        if (!point) return;
        pointers.delete(event.pointerId);
        const wasPinch = Boolean(pinch);
        if (pointers.size < 2) pinch = null;
        if (wasPinch || event.type === 'pointercancel' || pointers.size) return;
        if (Math.hypot(event.clientX - point.startX, event.clientY - point.startY) > TAP_TOLERANCE || performance.now() - point.at > 500) return;
        const now = performance.now();
        if (lastTap && now - lastTap.at < DOUBLE_TAP_MS && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 40) {
            lastTap = null;
            flip();
            return;
        }
        lastTap = { at: now, x: event.clientX, y: event.clientY };
        showFocus(event.clientX, event.clientY);
    }
    stage.addEventListener('pointerup', endStagePointer);
    stage.addEventListener('pointercancel', endStagePointer);

    // 1× and 2× as shown (ChatCameraController.toggleZoomFactor), within the camera's range.
    zoomButton.addEventListener('click', () => {
        const range = zoomRange();
        if (!range) return;
        feedback('light');
        const unit = range.min < 0.95 ? 1 : range.min;
        setZoom(displayZoom() < 1.5 ? Math.min(unit * 2, range.max) : unit);
    });
    $('.live-camera-zoom-stops').addEventListener('click', (event) => {
        const stop = event.target.closest('[data-zoom-stop]');
        if (stop && !stop.disabled) selectZoomStop(stop.dataset.zoomStop);
    });
    $('[data-camera-wide]').addEventListener('click', toggleFrontWide);
    flashButton.addEventListener('click', () => {
        // A Memento's flash is only on or off (MementoFlashButton).
        flashMode = flashMode === 'auto' ? 'on' : flashMode === 'on' ? 'off' : memento ? 'on' : 'auto';
        feedback('light');
        renderFlash();
    });

    function close() { opened = false; stop(); clearPhotos(); detachLenses(); container.hidden = true; container.classList.remove('is-pressing'); }
    function finish() {
        if (!photos.length) return;
        const result = photos.slice(0, 2), from = sides.slice(0, result.length);
        photos = [];
        if (memento) feedback('success');
        close();
        onCapture(result, from);
    }
    function fallback() {
        if ($('[data-camera-library]').hidden) return;
        // "Try camera again" showing means the camera isn't there to use.
        const failed = !$('[data-camera-retry]').hidden;
        // The camera stays under the picker, for whoever picks nothing.
        picking = !failed;
        onFallback({ failed });
    }
    $('[data-camera-flip]').addEventListener('click', flip);
    $('[data-camera-retry]').addEventListener('click', () => void start());
    $('[data-camera-single]').addEventListener('click', finish);
    $('[data-camera-retake-back]')?.addEventListener('click', () => {
        if (busy || pending) return;
        feedback('light');
        clearPhotos();
        facing = firstFacing;
        renderMementoStep();
        void start();
    });
    $('[data-camera-library]').addEventListener('click', fallback);
    document.addEventListener('visibilitychange', () => {
        if (!opened || covered) return;
        // Android's picker hides the page: the camera comes back with it.
        if (!document.hidden) { if (picking) void start(); return; }
        stop();
        if (!picking) failure('Camera paused while you were away. Tap Try camera again to resume.');
    }, { signal });
    window.addEventListener('pagehide', () => { if (opened) { stop(); failure('Camera paused. Tap Try camera again to resume.'); } }, { signal });
    signal?.addEventListener('abort', close, { once: true });
    return {
        open({ stream = null } = {}) { close(); covered = false; facing = firstFacing = initialFacing; lensDeviceId = null; frontWide = false; opened = true; container.hidden = false; refreshHint(); renderMementoStep(); void renderMicrophone(); void start(stream); if (!memento) attachLenses(); },
        close,
        // Memories opened over the camera: it rests until they close.
        cover(on) {
            covered = on;
            if (on) stop();
            else if (opened) void start();
        },
        setFrameHook(hook) { frameHook = typeof hook === 'function' ? hook : null; if (frameHook) startOverlay(); else stopOverlay(); },
        get mirrored() { return mirrored; },
        get video() { return video; },
        get recording() { return Boolean(rec); },
        /** Filters people make: wear, worn, preview, subscribe, setMaking (docs/filters-people-make.md). */
        filters: made.filters,
    };
}
