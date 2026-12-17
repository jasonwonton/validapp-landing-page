// The approval photo's camera: a live front-camera preview in the page and
// one still (iOS ApprovalCamera: the system camera, never the photo
// library). Deliberately not app/live-camera.js: that camera offers the
// photo library and face lenses, neither of which belongs on a parent's
// approval photo. The still is drawn as the preview shows it (mirrored for
// the front camera), at most 1200 px on its longest side, as one JPEG at
// quality 0.8 (ApprovalPhoto.encoded).

import { COPY, JPEG_QUALITY, MAX_PHOTO_BYTES, uploadSize } from "./model.js";

/** A refusal from getUserMedia in iOS's words. */
export function cameraErrorMessage(error) {
    const name = error?.name || "";
    if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") return COPY.cameraOff;
    return COPY.cameraUnavailable;
}

export function createApprovalCamera() {
    let stream = null;
    let video = null;

    function stop() {
        stream?.getTracks().forEach((track) => track.stop());
        stream = null;
        if (video) video.srcObject = null;
    }

    /** Starts the preview in `target` (a <video>); rejects with the iOS words. */
    async function start(target) {
        stop();
        video = target;
        if (!navigator.mediaDevices?.getUserMedia) throw new Error(COPY.cameraUnavailable);
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "user" }, width: { ideal: 1280 }, height: { ideal: 1280 } } });
        } catch (error) {
            throw new Error(cameraErrorMessage(error));
        }
        video.srcObject = stream;
        video.muted = true;
        video.playsInline = true;
        await video.play().catch(() => null);
        if (!video.videoWidth) {
            await new Promise((resolve) => {
                video.addEventListener("loadedmetadata", resolve, { once: true });
                setTimeout(resolve, 1500);
            });
        }
    }

    /** One still from the preview: { blob, url }. */
    async function capture() {
        if (!video?.videoWidth) throw new Error(COPY.cameraUnavailable);
        const { width, height } = uploadSize(video.videoWidth, video.videoHeight);
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        // The front camera previews mirrored; keep the photo as the parent saw it.
        context.translate(width, 0);
        context.scale(-1, 1);
        context.drawImage(video, 0, 0, width, height);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
        stop();
        if (!blob || blob.size > MAX_PHOTO_BYTES) throw new Error(COPY.retakeSmaller);
        return { blob, url: URL.createObjectURL(blob) };
    }

    return { start, capture, stop, get live() { return Boolean(stream); } };
}
