// The For You recorder (six7 ios Views/Feed/ForYou/ForYouRecorderView.swift,
// ForYouRecorderView+Library.swift). Upload picks photos from the library;
// they open in the carousel composer; a video goes to the post step: a
// plain MP4 the direct way, anything else through the server's conversion
// when it announces it, else refused with the iPhone's line before anything
// is sent. The clip editor (trim, several clips joined) comes with slice 4:
// until then one video is posted as it is.
//
// Recording in the browser (the camera, its shutter, timer and flash) waits
// for the server's video ingest (/media-ingests, slice 3). Until then the
// camera is never turned on: the screen is what the iPhone's recorder shows
// with no camera (ForYouRecorderView.swift:79 black, 329-339 ×, 434-452
// Upload while nothing is recorded), so the browser never asks for a camera
// that can do nothing.

import { POST_COPY, splitPick } from "./post-model.js";
import { POST_ICONS } from "./post-icons.js";
import { actionSheet } from "./post-sheets.js";

const MAX_LIBRARY_BYTES = 512 * 1024 * 1024;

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
                <div class="fy-rec-busy" data-fy-rec-busy hidden><span class="fy-spinner" aria-hidden="true"></span><span>Adding your videos…</span></div>
                <div class="fy-rec-bar">
                    <button type="button" class="fy-rec-upload" data-fy-rec-upload aria-label="${POST_COPY.uploadLabel}" aria-describedby="fy-rec-upload-hint">
                        ${POST_ICONS.library}<span>${POST_COPY.upload}</span>
                    </button>
                    <span id="fy-rec-upload-hint" hidden>${POST_COPY.uploadHint}</span>
                </div>
            </div>
            <input type="file" accept="image/*,video/*" multiple hidden data-fy-rec-file>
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
        if (pick.isMixed) {
            const choice = await actionSheet({
                title: POST_COPY.mixedTitle, message: POST_COPY.mixedMessage,
                actions: [{ label: POST_COPY.mixedCarousel, value: "photos" }, { label: POST_COPY.mixedVideo, value: "video" }],
            });
            if (choice === "video") return pickedVideo(pick.videos);
            if (choice !== "photos") return;
        } else if (pick.videos.length) {
            return pickedVideo(pick.videos);
        }
        if (!pick.photos.length) return;
        const { createCarousel } = await import("./post-carousel.js");
        await flow.show(createCarousel(flow, {
            files: pick.photos,
            notice: pick.notice,
            // The composer's ×, Discard: back to the camera.
            onClose: () => flow.show(createRecorder(flow)),
        }));
    }

    let importing = false;
    async function pickedVideo(videos) {
        if (importing || !videos.length) return;
        const file = videos[0];
        // ForYouClipEditorFocus.importMessage's lines.
        if (file.size > MAX_LIBRARY_BYTES) return showMessage("Some videos couldn't be added. Choose files under 512 MB.");
        importing = true;
        showMessage(null);
        root?.querySelector("[data-fy-rec-busy]")?.removeAttribute("hidden");
        const { openVideo, videoPath, ingestAnnounced } = await import("./post-video.js");
        let opened = null;
        try {
            opened = await openVideo(file);
            const way = await videoPath(opened, flow.config(), { ingest: ingestAnnounced(flow.config()) && flow.api.ingestUsable() });
            if (!way.path) {
                opened.release();
                return showMessage(way.refusal);
            }
            const { createPostStep } = await import("./post-step.js");
            await flow.show(createPostStep(flow, {
                model: { video: opened, videoPath: way.path, caption: "", audience: null, commentsByProfile: {} },
                back: () => { opened.release(); return flow.show(createRecorder(flow)); },
            }));
        } catch (_) {
            opened?.release();
            showMessage("Those videos couldn't be added. Try them again.");
        } finally {
            importing = false;
            root?.querySelector("[data-fy-rec-busy]")?.setAttribute("hidden", "");
        }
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
