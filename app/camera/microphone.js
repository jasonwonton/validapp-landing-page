// The microphone for camera videos, after iOS CameraMicrophoneModel and
// CameraMicrophoneCopy: asked at the first hold to record (never when the
// camera opens), a primer before the browser's question, and when it is off
// or busy a sheet with the one tap that may fix it and "Record without sound",
// remembered on this device until the microphone is on again.
//
// A browser cannot open its own settings, so where the iPhone offers "Open
// Settings" (permission off) the web sheet has only "Record without sound".
import { alertSheet, choiceSheet, confirmSheet } from "../ui-dialogs.js";

export const MICROPHONE_COPY = Object.freeze({
    primerTitle: "Sound for your videos",
    primerBody: "Valid uses your microphone so friends can hear your videos.",
    primerContinue: "Continue",
    offTitle: "Your microphone is off",
    offBody: "Videos won't have sound.",
    busyTitle: "Your microphone is busy",
    busyBody: "Another app might be using it. Videos won't have sound.",
    lostTitle: "Your microphone turned off",
    lostBody: "Recording stopped so the video wouldn't be missing sound. It wasn't saved.",
    retryMicrophone: "Retry microphone",
    recordWithoutSound: "Record without sound",
    badgeLabel: "Microphone off",
    shutterHintMicrophoneOff: "Tap for a photo, or hold to record a video without sound.",
});

const SILENT_KEY = "valid.camera.recordWithoutSound";

export function recordsWithoutSound() {
    try { return localStorage.getItem(SILENT_KEY) === "1"; } catch (_) { return false; }
}
export function rememberRecordWithoutSound() {
    try { localStorage.setItem(SILENT_KEY, "1"); } catch (_) { /* this visit only */ }
}
export function clearRecordWithoutSound() {
    try { localStorage.removeItem(SILENT_KEY); } catch (_) { /* nothing kept */ }
}

/** "granted" | "denied" | "prompt" | "unknown" (no Permissions API: Safari before 16). */
export async function microphonePermission() {
    try {
        const status = await navigator.permissions?.query?.({ name: "microphone" });
        return status?.state || "unknown";
    } catch (_) {
        return "unknown";
    }
}

/**
 * The primer, or the sheet for a microphone that is off, busy or was lost.
 * @param {"primer"|"off"|"busy"|"lost"|"lostOff"} kind
 * @returns {Promise<"primary"|"recordWithoutSound"|null>}
 */
export async function microphonePrompt(kind) {
    const copy = MICROPHONE_COPY;
    if (kind === "primer") {
        // Only Continue: the primer always goes on to the browser's question.
        await alertSheet({ title: copy.primerTitle, message: copy.primerBody, confirmLabel: copy.primerContinue });
        return "primary";
    }
    const lost = kind === "lost" || kind === "lostOff";
    const title = kind === "busy" ? copy.busyTitle : lost ? copy.lostTitle : copy.offTitle;
    const message = kind === "busy" ? copy.busyBody : lost ? copy.lostBody : copy.offBody;
    // "lostOff": the microphone went mid-clip because access was turned off.
    if (kind === "off" || kind === "lostOff") {
        // The iPhone's fix here is "Open Settings", which a browser cannot do: the sheet keeps
        // only "Record without sound" (dismissing it, or a later hold, asks again).
        const chosen = await confirmSheet({ title, message, confirmLabel: copy.recordWithoutSound, className: "camera-mic-sheet camera-mic-sheet-single" });
        return chosen ? "recordWithoutSound" : null;
    }
    // Busy or lost: "Retry microphone" (CameraCaptureErrorPresentation.swift:16, CameraMicrophoneCopy.swift:47).
    const choice = await choiceSheet({ title, message, confirmLabel: copy.retryMicrophone, secondaryLabel: copy.recordWithoutSound, confirmIcon: "mic", className: "camera-mic-sheet" });
    return choice === "confirm" ? "primary" : choice === "secondary" ? "recordWithoutSound" : null;
}
