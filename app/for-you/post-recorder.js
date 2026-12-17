// The For You recorder (six7 ios Views/Feed/ForYou/ForYouRecorderView.swift,
// ForYouRecorderView+Library.swift): the camera full screen, × to close,
// Flip on the side, Upload at the bottom left. Upload picks photos from the
// library; they open in the carousel composer.
//
// Recording takes in the browser (the shutter, its timer, speed and flash)
// waits for the server's video ingest (/media-ingests): until it is live the
// shutter is not shown, rather than a button that can't post. Videos from
// the library come with the plain-MP4 upload path.

import { POST_COPY, splitPick } from "./post-model.js";
import { POST_ICONS } from "./post-icons.js";

// CameraSessionHost's words (ChatMediaCaptureView).
const CAMERA_DENIED = "Allow camera access in Settings to take photos and videos.";
const CAMERA_FAILED = "The camera couldn't start. Tap Try again.";
const NO_CAMERA = "No camera is available on this device.";

export function createRecorder(flow) {
    let root = null;
    let stream = null;
    let facing = "user";
    let starting = 0;
    let message = null;
    let canRetry = false;

    function markup() {
        return `<div class="fy-rec" data-fy-rec>
            <video class="fy-rec-preview" data-fy-rec-preview playsinline muted autoplay aria-hidden="true"></video>
            <div class="fy-rec-top">
                <button type="button" class="fy-round" data-fy-rec-close aria-label="${POST_COPY.close}">${POST_ICONS.close}</button>
            </div>
            <div class="fy-rec-rail">
                <button type="button" class="fy-rec-rail-button" data-fy-rec-flip aria-label="${POST_COPY.flip}">${POST_ICONS.flip}<span>${POST_COPY.flip}</span></button>
            </div>
            <div class="fy-rec-bottom">
                <p class="fy-rec-message" data-fy-rec-message role="status" hidden></p>
                <button type="button" class="fy-rec-retry" data-fy-rec-retry hidden>${POST_COPY.tryAgain}</button>
                <div class="fy-rec-bar">
                    <button type="button" class="fy-rec-upload" data-fy-rec-upload aria-label="${POST_COPY.uploadLabel}" aria-describedby="fy-rec-upload-hint">
                        ${POST_ICONS.library}<span>${POST_COPY.upload}</span>
                    </button>
                    <span id="fy-rec-upload-hint" hidden>${POST_COPY.uploadHint}</span>
                </div>
            </div>
            <input type="file" accept="image/*" multiple hidden data-fy-rec-file>
        </div>`;
    }

    function showMessage(text, retry = false) {
        message = text;
        canRetry = retry;
        const line = root?.querySelector("[data-fy-rec-message]");
        if (!line) return;
        line.hidden = !text;
        line.textContent = text || "";
        root.querySelector("[data-fy-rec-retry]").hidden = !retry;
    }

    function stopCamera() {
        starting += 1;
        for (const track of stream?.getTracks() || []) track.stop();
        stream = null;
        const video = root?.querySelector("[data-fy-rec-preview]");
        if (video) video.srcObject = null;
    }

    async function startCamera() {
        stopCamera();
        const mark = ++starting;
        if (!navigator.mediaDevices?.getUserMedia) return showMessage(NO_CAMERA);
        try {
            const next = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1080 }, height: { ideal: 1920 } }, audio: false });
            if (mark !== starting || !root) { for (const track of next.getTracks()) track.stop(); return; }
            stream = next;
            const video = root.querySelector("[data-fy-rec-preview]");
            video.classList.toggle("is-mirrored", facing === "user");
            video.srcObject = stream;
            await video.play().catch(() => null);
            showMessage(null);
        } catch (error) {
            if (mark !== starting) return;
            if (error?.name === "NotAllowedError" || error?.name === "SecurityError") showMessage(CAMERA_DENIED, true);
            else if (error?.name === "NotFoundError" || error?.name === "OverconstrainedError") showMessage(NO_CAMERA);
            else showMessage(CAMERA_FAILED, true);
        }
    }

    async function picked(files) {
        const pick = splitPick(files);
        if (!pick.photos.length) return;
        stopCamera();
        const { createCarousel } = await import("./post-carousel.js");
        await flow.show(createCarousel(flow, {
            files: pick.photos,
            notice: pick.notice,
            // The composer's ×, Discard: back to the camera.
            onClose: () => flow.show(createRecorder(flow)),
        }));
    }

    function onClick(event) {
        if (event.target.closest("[data-fy-rec-close]")) return flow.close();
        if (event.target.closest("[data-fy-rec-flip]")) {
            facing = facing === "user" ? "environment" : "user";
            return void startCamera();
        }
        if (event.target.closest("[data-fy-rec-retry]")) { showMessage(null); return void startCamera(); }
        if (event.target.closest("[data-fy-rec-upload]")) root.querySelector("[data-fy-rec-file]").click();
    }

    function onVisibility() {
        if (document.hidden) stopCamera();
        else if (root && !stream) void startCamera();
    }

    return {
        async enter(screen) {
            screen.innerHTML = markup();
            root = screen.querySelector("[data-fy-rec]");
            root.addEventListener("click", onClick);
            root.querySelector("[data-fy-rec-file]").addEventListener("change", (event) => {
                const files = [...event.target.files];
                event.target.value = "";
                void picked(files);
            });
            document.addEventListener("visibilitychange", onVisibility);
            if (message) showMessage(message, canRetry);
            root.querySelector("[data-fy-rec-close]").focus({ preventScroll: true });
            void startCamera();
        },
        leave() {
            document.removeEventListener("visibilitychange", onVisibility);
            stopCamera();
            root = null;
        },
    };
}
