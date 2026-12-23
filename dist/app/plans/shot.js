import { cameraStreamRequest, releaseStreamRequest } from "../camera/stream-request.js";
import { prepareMementoImages } from "../chat/media.js";

// Take ownership of the stream inside the tap. A person can skip to later
// while either the camera module or the browser permission is still pending.
export function startShot(container, onReady, onFailure) {
    const controller = new AbortController();
    const {signal} = controller;
    let stream;
    const close = () => {
        controller.abort();
        releaseStreamRequest(stream);
        stream = null;
    };
    async function capture(images) {
        try {
            if (signal.aborted) return;
            const {primary,swapped} = await prepareMementoImages(...images);
            if (!signal.aborted) onReady({file:primary,secondary:swapped});
        } catch {
            if (!signal.aborted) onFailure("That photo could not be captured. Please try again.");
        } finally {
            for (const image of images) image.close?.();
        }
    }
    // Cover the lazy load before createLiveCamera installs its own listeners.
    let loading = true;
    function pause() {
        if (!loading) return;
        loading = false;
        releaseStreamRequest(stream);
        stream = null;
        queueMicrotask(() => {
            if (!signal.aborted) onFailure("Camera paused.");
        });
    }
    document.addEventListener("visibilitychange",() => { if (document.hidden) pause(); },{signal});
    window.addEventListener("pagehide",pause,{signal});
    async function start() {
        stream = cameraStreamRequest("environment");
        if (!loading) return releaseStreamRequest(stream);
        const {createLiveCamera,ensureCameraStyles} = await import("../live-camera.js");
        if (signal.aborted) return;
        await ensureCameraStyles();
        if (signal.aborted) return;
        const camera = createLiveCamera({
            container, signal, memento:true, maxDimension:1600, mementoHint:"Show what you're up to",
            haptic:kind => window.ValidPreferences?.haptic?.(kind),
            onCapture:capture,
        });
        loading = false;
        camera.open({stream});
        stream = null;
    }
    start().catch(() => {
        if (signal.aborted) return;
        close();
        onFailure("The camera needs a connection to load. Reconnect and try again.");
    });
    return close;
}

export function clearShot(draft) {
    if (!draft?.shot) return;
    URL.revokeObjectURL(draft.shot.url);
    draft.shot = null;
}

export function chooseShot(draft, files) {
    clearShot(draft);
    if (files) {
        draft.shot = {...files,url:URL.createObjectURL(files.file),request_id:crypto.randomUUID()};
        if (!draft.whenTouched) draft.kind = "now";
    } else if (draft.kind === "now") draft.kind = "later_today";
}

export async function uploadShot(s,shot) {
    if (!shot.asset) {
        const {uploadMemento} = await import("../media-delivery.js");
        if (s.abort.signal.aborted) throw new DOMException("Closed","AbortError");
        try {
            shot.asset = await uploadMemento(s.api,s.user,shot,{signal:s.abort.signal});
        } catch (error) {
            if (["daily_processing","daily_media_not_ready"].includes(error?.detail?.code)) {
                throw new Error("Your photo is still processing. Try again in a moment.",{cause:error});
            }
            if (!["daily_upload_expired","daily_upload_gone"].includes(error?.detail?.code)) throw error;
            // A dead upload ID cannot be retried. Keep both local photos until
            // the organizer explicitly taps Send again.
            Object.assign(shot,{request_id:crypto.randomUUID(),media_asset_id:null,primary_uploaded:false,secondary_uploaded:false});
            throw new Error("That upload expired. Tap Send to try again.",{cause:error});
        }
        if (!shot.asset) throw new Error("Missing cover");
    }
    return shot.asset;
}
