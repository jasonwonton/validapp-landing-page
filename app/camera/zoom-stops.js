// The zoom control above the shutter, as far as a browser can reach the
// phone's cameras. iOS: Views/Chats/ChatMediaCapture/CameraZoomStopsBar.swift
// (CameraZoomControl) and Services/CameraFilters/CameraOptics.swift
// (CameraZoomStops).
//
// What the iPhone shows:
//   * the rear camera with two or more cameras: one chip per camera (".5", "1",
//     "4"), the selected one showing the live value ("1.3×");
//   * the selfie camera on a phone with a front ultra-wide: the ⤢ wide toggle;
//   * otherwise one chip that toggles 1× and 2×.
//
// What a browser can reach:
//   * a camera's own zoom range (`MediaStreamTrack.getCapabilities().zoom`),
//     which on some Android phones runs below 1 (the logical camera reaches
//     the ultra-wide, as an iPhone's virtual camera does);
//   * the other cameras by `deviceId`, named only where the browser labels
//     them by kind (iPhone Safari: "Back Ultra Wide Camera", "Back Telephoto
//     Camera"; Android Chrome says only "camera2 2, facing back").
// A telephoto's own factor is never exposed, so it gets no chip; digital zoom
// (pinch, the shutter slide) still reaches it where the camera allows.

/** ".5", "1", "1.3", "10": a chip's text. Live values keep one decimal (CameraZoomStops.label). */
export function zoomLabel(display) {
    if (!Number.isFinite(display) || display <= 0) return "1";
    const tenths = Math.round(display * 10) / 10;
    if (Math.abs(tenths - Math.round(tenths)) < 0.05) return String(Math.round(tenths));
    const text = tenths.toFixed(1);
    return tenths < 1 ? text.slice(1) : text;
}

/** The chip that shows the live value: the highest stop at or below it, or the first. */
export function selectedStopIndex(display, stops) {
    if (!stops.length) return -1;
    let index = -1;
    stops.forEach((stop, at) => { if (stop.display <= display + 0.005) index = at; });
    return index < 0 ? 0 : index;
}

const ULTRA_WIDE = /ultra[\s-]?wide/i;
const BACK = /\bback\b|rear|environment|facing back/i;
const FRONT = /\bfront\b|facing front|user/i;
// iPhone Safari's rear ultra-wide is half the main camera's focal length.
const ULTRA_WIDE_DISPLAY = 0.5;

/**
 * The cameras the browser names by kind, from `enumerateDevices()` (labels are
 * blank until camera access is granted).
 * @returns {{ backUltraWide: MediaDeviceInfo|null, frontUltraWide: MediaDeviceInfo|null }}
 */
export function labelledOptics(devices = []) {
    const cameras = devices.filter((device) => device.kind === "videoinput" && device.label);
    return {
        backUltraWide: cameras.find((device) => ULTRA_WIDE.test(device.label) && BACK.test(device.label)) || null,
        frontUltraWide: cameras.find((device) => ULTRA_WIDE.test(device.label) && FRONT.test(device.label)) || null,
    };
}

/** The usable zoom range of a track's capabilities, or null; at most `maxRatio` × its minimum, as before. */
export function zoomRangeOf(capabilities, maxRatio = 5) {
    const range = capabilities?.zoom;
    const min = Number(range?.min);
    const max = Number(range?.max);
    if (!(min > 0) || !(max > min)) return null;
    // A range that reaches below 1 counts its ratio from 1 (the main camera).
    return { min, max: Math.min(max, Math.max(1, min) * maxRatio) };
}

/**
 * What the control shows for the current camera.
 * @param {{ facing: "environment"|"user", capabilities: object, optics: ReturnType<typeof labelledOptics>, onUltraWide: boolean, frontWide: boolean }} state
 * @returns {{ kind: "stops", stops: { id: string, display: number, label: string }[] }
 *   | { kind: "wide" } | { kind: "toggle" } | { kind: "none" }}
 */
export function zoomControl({ facing, capabilities, optics, onUltraWide = false, frontWide = false }) {
    const range = zoomRangeOf(capabilities);
    if (facing === "user") {
        // The front ultra-wide: its own camera, or the front camera's range below 1.
        if (optics?.frontUltraWide || (range && range.min < 0.95) || frontWide) return { kind: "wide" };
        return range && range.max > range.min * 1.01 ? { kind: "toggle" } : { kind: "none" };
    }
    const stops = [];
    if (range && range.min < 0.95 && !onUltraWide) {
        // One logical camera that reaches the ultra-wide by zoom.
        stops.push({ id: "zoom-wide", display: range.min, label: zoomLabel(range.min) });
    } else if (optics?.backUltraWide) {
        stops.push({ id: "ultra-wide", display: ULTRA_WIDE_DISPLAY, label: zoomLabel(ULTRA_WIDE_DISPLAY) });
    }
    if (stops.length) {
        stops.push({ id: "wide", display: 1, label: "1" });
        return { kind: "stops", stops };
    }
    return range && range.max > range.min * 1.01 ? { kind: "toggle" } : { kind: "none" };
}
