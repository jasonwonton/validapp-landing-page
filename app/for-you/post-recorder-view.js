// The recorder's viewfinder: its picture window and the gestures on it.
//
// iOS: CameraCaptureWindow.swift (the 9:16 window), CameraFocusRing.swift,
// CameraZoomStopsBar.swift, and ForYouRecorderView's tap, double tap and
// pinch. A phone's camera is asked for its 4:3 picture, which is the whole
// sensor, and the middle 9:16 of it is both shown and recorded, so nothing
// changes size between the preview and the video. (Asking for 1080x1920
// instead makes Chrome on Android cut a wide strip out of the sensor and
// turn it on its side: the picture people called "zoomed in".)
// A wide picture (a webcam, a phone on its side) is shown and recorded whole.

import { labelledOptics, selectedStopIndex, zoomControl, zoomLabel, zoomRangeOf } from "../camera/zoom-stops.js";
import { centerCrop } from "../camera/photo-pipeline.js";

const PORTRAIT = 9 / 16;
const LONG_SIDE = 1280;
const DOUBLE_TAP_MS = 300;
const TAP_TOLERANCE = 12;
const PINCH_DEAD_ZONE = 0.12;

// The same picture live-camera.js asks for (cameraConstraints).
export const recorderConstraints = (facing, deviceId = null) => ({
    audio: false,
    video: { ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: facing }), width: { ideal: 1920 }, height: { ideal: 1440 } },
});

/** The part of the camera's picture that is shown and recorded, in its pixels. */
export function pictureCrop(width, height) {
    return height >= width ? centerCrop(width, height, PORTRAIT) : { x: 0, y: 0, width, height };
}

/** The recording's size for this camera: even sides, never larger than the picture. */
export function recordingSize(width, height) {
    const crop = pictureCrop(width || 720, height || 1280);
    const scale = Math.min(1, LONG_SIDE / Math.max(crop.width, crop.height));
    return { width: Math.round(crop.width * scale / 2) * 2, height: Math.round(crop.height * scale / 2) * 2 };
}

/** Draws the picture as shown (`effect`: smooth skin on it) onto the recording's canvas, which keeps the first take's shape. */
export function drawPicture(canvas, video, mirrored, effect = null) {
    const context = canvas.getContext("2d", { alpha: false });
    const crop = pictureCrop(video.videoWidth, video.videoHeight);
    // A camera turned on its side between takes: the whole picture, on black.
    const scale = Math.min(canvas.width / crop.width, canvas.height / crop.height);
    const width = crop.width * scale;
    const height = crop.height * scale;
    if (effect && Math.abs(width - canvas.width) < 2 && Math.abs(height - canvas.height) < 2
        && effect.composite(context, canvas.width, canvas.height, { mirrored, live: true })) return;
    context.fillStyle = "#000";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.save();
    if (mirrored) { context.translate(canvas.width, 0); context.scale(-1, 1); }
    context.drawImage(video, crop.x, crop.y, crop.width, crop.height, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    context.restore();
}

/**
 * Tap to focus, double tap to flip, pinch to zoom, and the zoom control.
 * @param {object} host `root` (the recorder), `video`, `track()`, `facing()`,
 *   `canSwitch()` (no take or countdown running), `flip()`, `openLens(deviceId|null)`
 */
export function createViewfinder({ root, video, track, facing, canSwitch, flip, openLens }) {
    const frame = root.querySelector("[data-fy-rec-frame]");
    const ring = root.querySelector("[data-fy-rec-focus]");
    const bar = root.querySelector("[data-fy-rec-zoom]");
    const haptic = (kind) => window.ValidPreferences?.haptic?.(kind);
    const pointers = new Map();
    let capabilities = {};
    let optics = labelledOptics();
    let lens = null;
    let frontWide = false;
    let zoom = 1;
    let pinch = null;
    let lastTap = null;
    let applying = 0;

    const range = () => zoomRangeOf(capabilities);
    const onUltraWide = () => Boolean(lens) && lens === optics.backUltraWide?.deviceId;
    function shown() {
        const reach = range();
        if (onUltraWide()) return 0.5 * (reach ? zoom / Math.max(1, reach.min) : 1);
        if (!reach) return 1;
        return reach.min < 0.95 ? zoom : zoom / reach.min;
    }

    function render() {
        const control = track() ? zoomControl({ facing: facing(), capabilities, optics, onUltraWide: onUltraWide(), frontWide }) : { kind: "none" };
        const live = zoomLabel(shown());
        bar.hidden = control.kind === "none";
        bar.dataset.kind = control.kind;
        let markup = "";
        if (control.kind === "stops") {
            const selected = selectedStopIndex(shown(), control.stops);
            markup = control.stops.map((stop, index) => `<button type="button" data-fy-zoom="${stop.id}" class="${index === selected ? "is-on" : ""}" aria-label="Zoom ${stop.label}" aria-pressed="${index === selected}">${index === selected ? `${live}×` : stop.label}</button>`).join("");
        } else if (control.kind === "toggle") {
            markup = `<button type="button" data-fy-zoom="toggle" aria-label="Camera zoom, ${live}×">${live}×</button>`;
        } else if (control.kind === "wide") {
            markup = `<button type="button" data-fy-zoom="front" class="${frontWide ? "is-on" : ""}" aria-label="Wide selfie" aria-pressed="${frontWide}"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${frontWide ? "M4 20l6-6M4 15v5h5M20 4l-6 6M20 9V4h-5" : "M4 20l6-6M10 19v-5H5M20 4l-6 6M14 5v5h5"}"/></svg></button>`;
        }
        if (bar.innerHTML !== markup) bar.innerHTML = markup;
    }

    function setZoom(value) {
        const reach = range();
        if (!reach) return;
        zoom = Math.min(reach.max, Math.max(reach.min, value));
        render();
        if (applying) return;
        applying = requestAnimationFrame(() => {
            applying = 0;
            void track()?.applyConstraints({ advanced: [{ zoom }] }).catch(() => null);
        });
    }

    function pickStop(id) {
        const reach = range();
        haptic("selection");
        if (id === "toggle" && reach) return setZoom(shown() < 1.5 ? reach.min * 2 : reach.min);
        if (id === "zoom-wide" && reach) return setZoom(reach.min);
        if (id === "ultra-wide" && !onUltraWide()) return canSwitch() ? openLens(optics.backUltraWide.deviceId) : undefined;
        if (id === "ultra-wide") return setZoom(reach?.min);
        if (id === "wide" && onUltraWide()) return canSwitch() ? openLens(null) : undefined;
        if (id === "wide" && reach) return setZoom(reach.min < 0.95 ? 1 : reach.min);
        if (id !== "front") return undefined;
        if (optics.frontUltraWide) {
            if (!canSwitch()) return undefined;
            frontWide = !frontWide;
            return openLens(frontWide ? optics.frontUltraWide.deviceId : null);
        }
        frontWide = !frontWide;
        return reach && setZoom(frontWide ? reach.min : Math.max(reach.min, 1));
    }

    function focus(x, y) {
        const bounds = frame.getBoundingClientRect();
        if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
        ring.style.left = `${x - bounds.left}px`;
        ring.style.top = `${y - bounds.top}px`;
        ring.classList.remove("is-shown");
        void ring.offsetWidth;
        ring.classList.add("is-shown");
        const current = track();
        if (!current || !video.videoWidth) return;
        const crop = pictureCrop(video.videoWidth, video.videoHeight);
        let across = (x - bounds.left) / bounds.width;
        if (facing() === "user") across = 1 - across;
        const point = { x: (crop.x + across * crop.width) / video.videoWidth, y: (crop.y + (y - bounds.top) / bounds.height * crop.height) / video.videoHeight };
        const wanted = {};
        if (capabilities.pointsOfInterest || "pointsOfInterest" in (current.getSettings?.() || {})) wanted.pointsOfInterest = [point];
        const mode = ["single-shot", "continuous"].find((name) => capabilities.focusMode?.includes(name));
        if (mode) wanted.focusMode = mode;
        if (capabilities.exposureMode?.includes("continuous")) wanted.exposureMode = "continuous";
        if (Object.keys(wanted).length) void current.applyConstraints({ advanced: [wanted] }).catch(() => null);
    }

    const spread = () => {
        const [a, b] = [...pointers.values()];
        return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    };
    function down(event) {
        if (event.target.closest("button, input, dialog") || !track()) return;
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, fromX: event.clientX, fromY: event.clientY, at: performance.now() });
        if (pointers.size === 2) pinch = { distance: spread(), zoom, active: false };
    }
    function move(event) {
        const point = pointers.get(event.pointerId);
        if (!point) return;
        point.x = event.clientX;
        point.y = event.clientY;
        if (!pinch || pointers.size < 2) return;
        const ratio = spread() / pinch.distance;
        // A second finger resting on the picture doesn't zoom.
        if (!pinch.active && Math.abs(ratio - 1) < PINCH_DEAD_ZONE) return;
        if (!pinch.active) pinch = { distance: spread(), zoom, active: true };
        else setZoom(pinch.zoom * ratio);
    }
    function up(event) {
        const point = pointers.get(event.pointerId);
        if (!point) return;
        pointers.delete(event.pointerId);
        const pinched = Boolean(pinch);
        if (pointers.size < 2) pinch = null;
        if (pinched || pointers.size || event.type === "pointercancel") return;
        const now = performance.now();
        if (Math.hypot(event.clientX - point.fromX, event.clientY - point.fromY) > TAP_TOLERANCE || now - point.at > 500) return;
        if (lastTap && now - lastTap.at < DOUBLE_TAP_MS && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 40) {
            lastTap = null;
            if (canSwitch()) flip();
            return;
        }
        lastTap = { at: now, x: event.clientX, y: event.clientY };
        focus(event.clientX, event.clientY);
    }
    root.addEventListener("pointerdown", down);
    root.addEventListener("pointermove", move);
    root.addEventListener("pointerup", up);
    root.addEventListener("pointercancel", up);
    bar.addEventListener("click", (event) => {
        const stop = event.target.closest("[data-fy-zoom]");
        if (stop) pickStop(stop.dataset.fyZoom);
    });

    return {
        /** A camera started: its window, its zoom and the cameras beside it. */
        async started(deviceId = null) {
            lens = deviceId;
            if (!deviceId) frontWide = false;
            const current = track();
            capabilities = current?.getCapabilities?.() || {};
            const reach = range();
            zoom = Number(current?.getSettings?.().zoom || reach?.min || 1);
            this.fit();
            // The main camera at 1x, also where the range reaches the ultra-wide.
            if (reach && reach.min < 0.95 && !deviceId && Math.abs(zoom - 1) > 0.01) setZoom(1);
            render();
            const devices = await navigator.mediaDevices?.enumerateDevices?.().catch(() => []) || [];
            if (track() !== current) return;
            optics = labelledOptics(devices);
            render();
        },
        /** The window's shape: the recording's once there is one, else the camera's. */
        fit(size = null) {
            const { width, height } = size || recordingSize(video.videoWidth, video.videoHeight);
            root.style.setProperty("--fy-record-aspect", width / height);
            root.classList.toggle("is-portrait", height > width);
            root.classList.toggle("is-whole", (height > width) !== (video.videoHeight >= video.videoWidth));
        },
        render,
    };
}
