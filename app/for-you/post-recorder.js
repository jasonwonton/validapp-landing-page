// The For You recorder (six7 ios Views/Feed/ForYou/ForYouRecorderView.swift,
// ForYouRecorderView+Library.swift). Upload picks photos from the library;
// they open in the carousel composer.
//
// Recording in the browser (the camera, its shutter, timer and flash) waits
// for the server's video ingest (/media-ingests, slice 3). Until then the
// camera is never turned on: the screen is what the iPhone's recorder shows
// with no camera (ForYouRecorderView.swift:79 black, 329-339 ×, 434-452
// Upload while nothing is recorded), so the browser never asks for a camera
// that can do nothing.

import { POST_COPY, splitPick } from "./post-model.js";
import { POST_ICONS } from "./post-icons.js";

export function createRecorder(flow) {
    let root = null;
    let message = null;

    function markup() {
        return `<div class="fy-rec" data-fy-rec>
            <div class="fy-rec-top">
                <button type="button" class="fy-round" data-fy-rec-close aria-label="${POST_COPY.close}">${POST_ICONS.close}</button>
            </div>
            <div class="fy-rec-bottom">
                <p class="fy-rec-message" data-fy-rec-message role="status" hidden></p>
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

    function showMessage(text) {
        message = text;
        const line = root?.querySelector("[data-fy-rec-message]");
        if (!line) return;
        line.hidden = !text;
        line.textContent = text || "";
    }

    async function picked(files) {
        const pick = splitPick(files);
        if (!pick.photos.length) return;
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
        if (event.target.closest("[data-fy-rec-upload]")) root.querySelector("[data-fy-rec-file]").click();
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
            if (message) showMessage(message);
            root.querySelector("[data-fy-rec-close]").focus({ preventScroll: true });
        },
        leave() {
            root = null;
        },
    };
}
