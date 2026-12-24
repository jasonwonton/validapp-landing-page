// The For You recorder (six7 ios Views/Feed/ForYou/ForYouRecorderView.swift,
// ForYouRecorderView+Library.swift): the camera full screen, × to close,
// the takes along the top, Flip, Timer (and Flash where the browser's camera
// has a torch) on the side, the length chips, the shutter (tap to start and
// stop, or hold), Upload, and the checkmark (Next) once something is
// recorded. Upload picks photos (the carousel composer) or a video.
//
// A browser records with MediaRecorder: WebM on Chrome, Android and
// Firefox, fragmented MP4 on Safari. Every recording goes through the
// server's conversion (the `profile_post` ingest), so the shutter shows only
// while the server announces it (`enable_web_media_ingest`, and the route
// has not answered 404/422). Takes are one recording paused between them.
//
// The recording is drawn from the preview onto a canvas and its sound mixed
// through Web Audio, so one file survives the camera and the microphone
// being let go between takes (the app hidden: both are released, and asked
// for again on the next take). A microphone lost mid-take stops the
// recording unsaved, as the iPhone does.
//
// Browser limits, each said in the PR: no Speed (a recording can't be
// retimed without re-encoding it), no Delete last clip and a lost microphone
// drops every take, not only the last (takes share one file), no clip editor
// yet (slice 4), and the microphone's "Open Settings" (a page can't open the
// browser's settings).

import { POST_COPY, splitPick } from "./post-model.js";
import { POST_ICONS } from "./post-icons.js";
import { actionSheet } from "./post-sheets.js";
import { MICROPHONE_COPY, clearRecordWithoutSound, microphonePermission, microphonePrompt, recordsWithoutSound, rememberRecordWithoutSound } from "../camera/microphone.js";

const MAX_LIBRARY_BYTES = 512 * 1024 * 1024;

// CameraSessionHost's words (ChatMediaCaptureView).
const CAMERA_DENIED = "Allow camera access in Settings to take photos and videos.";
const CAMERA_FAILED = "The camera couldn't start. Tap Try again.";
const NO_CAMERA = "No camera is available on this device.";
// The microphone's words and sheets are the camera's (camera/microphone.js,
// CameraMicrophoneCopy.swift), with its "Record without sound" memory.
const MIC = { badge: MICROPHONE_COPY.badgeLabel };
// ForYouRecorderModel.Length / Timer.
const LENGTHS = [{ seconds: 180, title: "3m", long: true }, { seconds: 60, title: "60s" }, { seconds: 15, title: "15s" }];
const TIMERS = [0, 3, 10];
const MINIMUM_SECONDS = 1;

function recorderType() {
    if (typeof MediaRecorder === "undefined") return null;
    for (const type of ["video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]) {
        if (MediaRecorder.isTypeSupported?.(type)) return type;
    }
    return "";
}

/**
 * @param {object} flow the posting flow (post.js)
 * @param {object} [options] `entry`: a reply ({ kind: "reply", ... }): video only.
 */
export function createRecorder(flow, { entry = null } = {}) {
    const isReply = entry?.kind === "reply";
    let root = null;
    let stream = null;
    let facing = "user";
    let starting = 0;
    let message = null;
    let canRetry = false;
    // Recording.
    const config = flow.config();
    const longVideo = config?.for_you_long_video_enabled === true;
    let length = longVideo ? 180 : 60;
    let timer = 0;
    let countdown = null;
    let countdownTimer = 0;
    let recorder = null;
    let chunks = [];
    let takes = [];
    let takeStartedAt = 0;
    let holdStartedAt = 0;
    let holding = false;
    let tick = 0;
    let micStream = null;
    let pendingTake = null;
    // One recording across takes: a canvas fed from the preview, and (unless
    // it records without sound) a Web Audio mix the microphone joins per take.
    let canvas = null;
    let capture = null;
    let drawing = 0;
    let audioContext = null;
    let audioDestination = null;
    let micSource = null;
    let silent = false;
    let torch = false;
    let draftList = [];
    let draftCover = null;

    const canRecordHere = () => Boolean(flow.recordingAvailable?.()) && recorderType() !== null;
    const recordedSeconds = () => takes.reduce((sum, take) => sum + take, 0) + (recorder?.state === "recording" ? (performance.now() - takeStartedAt) / 1000 : 0);
    const isRecording = () => recorder?.state === "recording";
    const hasTakes = () => takes.length > 0 || isRecording();

    function markup() {
        const record = canRecordHere();
        return `<div class="fy-rec" data-fy-rec>
            ${record ? `<video class="fy-rec-preview" data-fy-rec-preview playsinline muted autoplay aria-hidden="true"></video>` : ""}
            ${record ? `<div class="fy-rec-progress" data-fy-rec-progress role="img"><i data-fy-rec-fill></i></div>` : ""}
            <div class="fy-rec-top">
                <button type="button" class="fy-round" data-fy-rec-close aria-label="${POST_COPY.close}">${POST_ICONS.close}</button>
            </div>
            ${record ? `<div class="fy-rec-rail" data-fy-rec-rail>
                <button type="button" class="fy-rec-rail-button" data-fy-rec-flip aria-label="${POST_COPY.flip}">${POST_ICONS.flip}<span>${POST_COPY.flip}</span></button>
                <button type="button" class="fy-rec-rail-button" data-haptic="selection" data-fy-rec-timer>${POST_ICONS.timer}<span data-fy-rec-timer-title>Timer</span></button>
                <button type="button" class="fy-rec-rail-button" data-haptic="selection" data-fy-rec-flash hidden aria-label="Flash">${POST_ICONS.flashOff}<span>Flash</span></button>
            </div>` : ""}
            <div class="fy-rec-countdown" data-fy-rec-countdown aria-live="assertive" hidden></div>
            <div class="fy-rec-bottom">
                <p class="fy-rec-message" data-fy-rec-message role="status" hidden></p>
                <button type="button" class="fy-rec-retry" data-fy-rec-retry hidden>${POST_COPY.tryAgain}</button>
                <div class="fy-rec-busy" data-fy-rec-busy hidden><span class="fy-spinner" aria-hidden="true"></span><span data-fy-rec-busy-text>Adding your videos…</span></div>
                ${record ? `<div class="fy-rec-lengths" data-fy-rec-lengths role="radiogroup">${LENGTHS.filter((item) => !item.long || longVideo).map((item) => `<button type="button" role="radio" class="fy-chip" data-haptic="selection" data-fy-rec-length="${item.seconds}">${item.title}</button>`).join("")}</div>` : ""}
                <div class="fy-rec-bar">
                    <button type="button" class="fy-rec-upload" data-fy-rec-upload aria-label="${isReply ? "Upload video" : POST_COPY.uploadLabel}"${isReply ? "" : ` aria-describedby="fy-rec-upload-hint"`}>
                        ${isReply ? POST_ICONS.videoIcon : POST_ICONS.library}<span>${isReply ? "Upload video" : POST_COPY.upload}</span>
                    </button>
                    <span id="fy-rec-upload-hint" hidden>${POST_COPY.uploadHint}</span>
                    ${record ? `<button type="button" class="fy-rec-shutter" data-fy-rec-shutter aria-label="Record"><span></span><b class="fy-rec-mic-off" data-fy-rec-mic-badge hidden aria-label="${MIC.badge}">${POST_ICONS.micOff}</b></button>
                    <button type="button" class="fy-rec-next" data-fy-rec-next aria-label="Next" hidden>${POST_ICONS.check}</button>` : ""}
                    <span class="fy-rec-drafts-host" data-fy-rec-drafts-host></span>
                </div>
            </div>
            <input type="file" accept="${isReply ? "video/*" : "image/*,video/*"}" ${isReply ? "" : "multiple"} hidden data-fy-rec-file>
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
        cancelPendingTake();
        if (countdown !== null) cancelCountdown();
        for (const track of stream?.getTracks() || []) track.stop();
        stream = null;
        const video = root?.querySelector("[data-fy-rec-preview]");
        if (video) {
            video.srcObject = null;
            render();
        }
    }

    function releaseMic() {
        try { micSource?.disconnect(); } catch (_) { /* gone */ }
        micSource = null;
        for (const track of micStream?.getTracks() || []) track.stop();
        micStream = null;
    }

    async function startCamera() {
        stopCamera();
        if (document.hidden) return;
        const mark = ++starting;
        if (!navigator.mediaDevices?.getUserMedia) return showMessage(NO_CAMERA);
        try {
            const next = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1080 }, height: { ideal: 1920 } }, audio: false });
            if (mark !== starting || !root) { for (const track of next.getTracks()) track.stop(); return; }
            stream = next;
            // A facing preference can fall back to the only available lens.
            // Keep the preview, encoded pixels and next Flip on the same lens.
            facing = stream.getVideoTracks()[0]?.getSettings?.()?.facingMode || facing;
            const video = root.querySelector("[data-fy-rec-preview]");
            video.classList.toggle("is-mirrored", facing === "user");
            video.srcObject = stream;
            await video.play().catch(() => null);
            if (mark !== starting || !root) return;
            render();
            showMessage(null);
            const capabilities = stream.getVideoTracks()[0]?.getCapabilities?.() || {};
            const flash = root.querySelector("[data-fy-rec-flash]");
            torch = false;
            flash.hidden = !capabilities.torch;
            flash.innerHTML = POST_ICONS.flashOff + "<span>Flash</span>";
        } catch (error) {
            if (mark !== starting) return;
            if (error?.name === "NotAllowedError" || error?.name === "SecurityError") showMessage(CAMERA_DENIED, true);
            else if (error?.name === "NotFoundError" || error?.name === "OverconstrainedError") showMessage(NO_CAMERA);
            else showMessage(CAMERA_FAILED, true);
        }
    }

    // ---- the takes ---------------------------------------------------------------------
    /** Drafts, where Next goes before a take (ForYouRecorderView.swift:467-469); never on the reply camera. */
    function renderDrafts() {
        const host = root?.querySelector("[data-fy-rec-drafts-host]");
        if (!host) return;
        const show = !isReply && draftList.length > 0 && !hasTakes() && countdown === null;
        if (!show) { host.innerHTML = ""; return; }
        if (host.dataset.count === String(draftList.length) && host.firstElementChild) return;
        host.dataset.count = String(draftList.length);
        void import("./post-drafts.js").then(({ draftsButtonMarkup }) => { if (root) host.innerHTML = draftsButtonMarkup(draftList, draftCover); });
    }

    async function loadDrafts() {
        if (isReply) return;
        const { listDrafts } = await import("./post-drafts.js");
        draftList = await listDrafts(flow.userId).catch(() => []);
        if (!root) return;
        if (draftCover) URL.revokeObjectURL(draftCover);
        draftCover = draftList[0]?.cover ? URL.createObjectURL(draftList[0].cover) : null;
        renderDrafts();
    }

    async function openDrafts() {
        const { draftsSheet, openDraft, editDraft, DRAFT_COPY } = await import("./post-drafts.js");
        const picked = await draftsSheet(flow.userId);
        if (!root) return;
        if (!picked) return void loadDrafts();
        const model = await openDraft(flow.userId, picked.id);
        if (!model) return showMessage(DRAFT_COPY.cantOpen);
        stopCamera();
        releaseMic();
        return editDraft(flow, model, () => flow.show(createRecorder(flow, { entry })));
    }

    function previewReady() {
        const video = root?.querySelector("[data-fy-rec-preview]");
        return stream && video?.srcObject === stream && video.readyState >= 2 && video.videoWidth > 0;
    }

    function render() {
        renderDrafts();
        if (!root || !canRecordHere()) return;
        const recording = isRecording();
        root.classList.toggle("is-recording", recording);
        const seconds = recordedSeconds();
        const fill = root.querySelector("[data-fy-rec-fill]");
        if (fill) fill.style.width = `${Math.min(100, (seconds / length) * 100)}%`;
        const progress = root.querySelector("[data-fy-rec-progress]");
        progress.setAttribute("aria-label", `Recorded ${Math.floor(seconds)} of ${length} seconds`);
        let at = 0;
        progress.querySelectorAll("[data-fy-rec-tick]").forEach((tickMark) => tickMark.remove());
        for (const take of takes) {
            at += take;
            const mark = document.createElement("b");
            mark.dataset.fyRecTick = "";
            mark.style.left = `${Math.min(100, (at / length) * 100)}%`;
            progress.append(mark);
        }
        const shutter = root.querySelector("[data-fy-rec-shutter]");
        shutter.classList.toggle("is-recording", recording);
        shutter.setAttribute("aria-label", recording ? "Stop recording" : "Record");
        shutter.disabled = !recording && (!previewReady() || length - seconds < 0.5);
        root.querySelector("[data-fy-rec-mic-badge]").hidden = !(silent || (recordsWithoutSound() && !micStream));
        const next = root.querySelector("[data-fy-rec-next]");
        next.hidden = recording || countdown !== null || seconds < MINIMUM_SECONDS;
        next.disabled = !!pendingTake;
        const upload = root.querySelector("[data-fy-rec-upload]");
        upload.hidden = hasTakes() || countdown !== null;
        const lengths = root.querySelector("[data-fy-rec-lengths]");
        lengths.hidden = hasTakes() || recording;
        for (const chip of lengths.querySelectorAll("[data-fy-rec-length]")) {
            const on = Number(chip.dataset.fyRecLength) === length;
            chip.classList.toggle("is-on", on);
            chip.setAttribute("aria-checked", String(on));
        }
        root.querySelector("[data-fy-rec-timer-title]").textContent = timer ? `${timer}s` : "Timer";
        root.querySelector("[data-fy-rec-rail]").classList.toggle("is-hidden", recording);
        root.querySelector("[data-fy-rec-flip]").disabled = recording || countdown !== null || !!pendingTake;
        const count = root.querySelector("[data-fy-rec-countdown]");
        count.hidden = countdown === null;
        count.textContent = countdown ?? "";
    }

    /**
     * The camera's microphone flow (live-camera.js holdToRecord/askMicrophone):
     * "Record without sound" chosen before (and the microphone still not on)
     * records silent; on, it is taken; not asked yet, the primer; off or busy,
     * the sheet. Resolves a stream, null (record without sound), or undefined
     * (nothing records this time).
     */
    async function microphone(current) {
        if (micStream?.getAudioTracks().some((track) => track.readyState === "live")) return micStream;
        const permission = await microphonePermission();
        if (!current()) return undefined;
        if (recordsWithoutSound() && permission !== "granted") return null;
        if (permission === "granted" || permission === "unknown") {
            const answer = await requestMicrophone(current);
            if (!answer || answer instanceof MediaStream) return answer;
            return askMicrophone(answer.name === "NotAllowedError" || answer.name === "SecurityError" ? "off" : "busy", current);
        }
        return askMicrophone(permission === "prompt" ? "primer" : "off", current);
    }

    // Permission prompts can outlive the camera, including a hide and return to the same screen.
    async function requestMicrophone(current) {
        const answer = await navigator.mediaDevices.getUserMedia({ audio: true, video: false }).catch(error => error);
        if (!current()) {
            if (answer instanceof MediaStream) answer.getTracks().forEach(track => track.stop());
            return undefined;
        }
        if (answer instanceof MediaStream) {
            clearRecordWithoutSound();
            micStream = answer;
            watchMicrophone(answer.getAudioTracks()[0]);
            render();
        }
        return answer;
    }

    async function askMicrophone(first, current) {
        let kind = first;
        // At most one more sheet: a primer whose question was refused, or a retry that failed differently.
        for (let round = 0; round < 2 && current(); round += 1) {
            const choice = await microphonePrompt(kind);
            if (!current()) return undefined;
            if (choice === "recordWithoutSound") { rememberRecordWithoutSound(); render(); return null; }
            if (choice !== "primary") return undefined;
            const answer = await requestMicrophone(current);
            if (!answer || answer instanceof MediaStream) return answer;
            const next = answer?.name === "NotAllowedError" || answer?.name === "SecurityError" ? "off" : "busy";
            if (kind !== "primer" && next === kind) return undefined;
            kind = next;
        }
        return undefined;
    }

    /** A microphone lost mid-take: the recording stops unsaved (CameraMicrophoneGate.lostMidRecording). */
    function watchMicrophone(track) {
        track.addEventListener("ended", () => {
            if (!recorder || micStream?.getAudioTracks()[0] !== track) return;
            void discardTakes();
            releaseMic();
            const camera = stream;
            void microphonePermission().then(state => askMicrophone(state === "denied" ? "lostOff" : "lost",
                () => camera && stream === camera && !document.hidden && !pendingTake && !recorder));
        }, { once: true });
    }

    /** The preview, drawn onto the recording's canvas while a take runs (mirrored as shown). */
    function drawFrame() {
        const video = root?.querySelector("[data-fy-rec-preview]");
        if (!canvas || !video?.videoWidth) return;
        const context = canvas.getContext("2d", { alpha: false });
        // The canvas keeps the first take's dimensions. If the camera returns
        // in a different orientation, fit the whole picture and clear old edges.
        const scale = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
        context.fillStyle = "#000";
        context.fillRect(0, 0, canvas.width, canvas.height);
        const width = video.videoWidth * scale;
        const height = video.videoHeight * scale;
        context.save();
        if (facing === "user") { context.translate(canvas.width, 0); context.scale(-1, 1); }
        context.drawImage(video, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
        context.restore();
    }

    function startDrawing() {
        cancelAnimationFrame(drawing);
        const loop = () => { drawFrame(); drawing = requestAnimationFrame(loop); };
        loop();
    }

    async function pressRecord() {
        if (!previewReady() || pendingTake || isRecording() || countdown !== null || length - recordedSeconds() < 0.5) return;
        showMessage(null);
        if (!timer) return startTake();
        countdown = timer;
        render();
        countdownTimer = setInterval(() => {
            countdown -= 1;
            if (countdown <= 0) {
                clearInterval(countdownTimer);
                countdown = null;
                void startTake();
            }
            render();
        }, 1000);
    }

    // Only tear down the encoder if it has no completed takes to preserve.
    function cancelPendingTake() {
        if (!pendingTake) return;
        pendingTake = null;
        if (takes.length) releaseMic();
        else {
            if (recorder && recorder.state !== "inactive") recorder.stop();
            endRecording();
        }
        render();
    }

    async function startTake() {
        if (!previewReady() || document.hidden || pendingTake || isRecording()) return;
        const attempt = Symbol();
        pendingTake = attempt;
        const current = () => pendingTake === attempt && !document.hidden;
        render();
        try {
            await prepareTake(current);
        } catch (_) {
            if (!current()) return;
            cancelPendingTake();
            showMessage(CAMERA_FAILED, true);
        } finally {
            if (pendingTake === attempt) {
                pendingTake = null;
                render();
            }
        }
    }

    async function prepareTake(current) {
        let audio = null;
        if (!recorder || !silent) {
            audio = await microphone(current);
            if (audio === undefined || !current()) return;
        }
        if (!recorder) {
            const video = root.querySelector("[data-fy-rec-preview]");
            const scale = Math.min(1, 1280 / Math.max(video.videoWidth || 720, video.videoHeight || 1280));
            canvas = document.createElement("canvas");
            canvas.width = Math.round(((video.videoWidth || 720) * scale) / 2) * 2;
            canvas.height = Math.round(((video.videoHeight || 1280) * scale) / 2) * 2;
            root.style.setProperty("--fy-record-aspect", canvas.width / canvas.height);
            drawFrame();
            const output = canvas.captureStream(30);
            capture = output;
            silent = !audio;
            if (!silent) {
                audioContext = new AudioContext();
                audioDestination = audioContext.createMediaStreamDestination();
                output.addTrack(audioDestination.stream.getAudioTracks()[0]);
            }
            const type = recorderType();
            recorder = new MediaRecorder(output, type ? { mimeType: type, videoBitsPerSecond: 4_000_000 } : undefined);
            chunks = [];
            recorder.addEventListener("dataavailable", event => {
                if (event.target === recorder && event.data?.size) chunks.push(event.data);
            });
            recorder.start(1000);
            recorder.pause();
        }
        if (!silent && audio) {
            // This take's microphone joins the recording's sound.
            try { micSource?.disconnect(); } catch (_) { /* gone */ }
            await audioContext.resume();
            if (!current()) return;
            micSource = audioContext.createMediaStreamSource(audio);
            micSource.connect(audioDestination);
        }
        recorder.resume();
        startDrawing();
        takeStartedAt = performance.now();
        clearInterval(tick);
        tick = setInterval(() => {
            render();
            // The time left: the take stops itself at the length.
            if (recordedSeconds() >= length) { stopTake(); window.ValidPreferences?.haptic?.("medium"); }
        }, 100);
        render();
    }

    function stopTake() {
        if (!isRecording()) return;
        recorder.pause();
        cancelAnimationFrame(drawing);
        clearInterval(tick);
        takes.push(Math.min(length - takes.reduce((sum, take) => sum + take, 0), (performance.now() - takeStartedAt) / 1000));
        render();
    }

    function cancelCountdown() {
        clearInterval(countdownTimer);
        countdown = null;
        render();
    }

    /** The takes as one file (the recorder stops). */
    async function stopRecording() {
        if (!recorder) return null;
        const done = new Promise((resolve) => recorder.addEventListener("stop", resolve, { once: true }));
        recorder.stop();
        await done;
        const type = (recorder.mimeType || chunks[0]?.type || "video/webm").split(";")[0];
        const blob = new Blob(chunks, { type });
        const durationMs = Math.round(takes.reduce((sum, take) => sum + take, 0) * 1000);
        endRecording();
        takes = [];
        return { file: new File([blob], type.includes("mp4") ? "recording.mp4" : "recording.webm", { type, lastModified: Date.now() }), durationMs };
    }

    async function finishRecording() {
        if (!recorder || pendingTake || isRecording() || recordedSeconds() < MINIMUM_SECONDS) return;
        const busy = root.querySelector("[data-fy-rec-busy]");
        busy.querySelector("[data-fy-rec-busy-text]").textContent = "Getting your video ready…";
        busy.hidden = false;
        const { file, durationMs } = await stopRecording();
        busy.hidden = true;
        // Every browser recording is converted by the server (MediaRecorder never makes a plain MP4).
        await openPostStep(file, { path: "ingest", durationMs });
    }

    /** The recording's canvas, sound mix and microphone let go. */
    function endRecording() {
        pendingTake = null;
        cancelAnimationFrame(drawing);
        recorder = null;
        chunks = [];
        // The canvas capture's own tracks (and the mix's) end with the recording.
        capture?.getTracks().forEach((track) => track.stop());
        capture = null;
        if (canvas) canvas.width = canvas.height = 0;
        canvas = null;
        root?.style.removeProperty("--fy-record-aspect");
        releaseMic();
        void audioContext?.close().catch(() => null);
        audioContext = null;
        audioDestination = null;
        silent = false;
    }

    async function discardTakes() {
        if (isRecording()) recorder.pause();
        clearInterval(tick);
        cancelCountdown();
        if (recorder) { try { recorder.stop(); } catch (_) { /* already stopped */ } }
        endRecording();
        takes = [];
        render();
    }

    async function close() {
        cancelPendingTake();
        if (!hasTakes()) return flow.close();
        const { DRAFT_COPY } = await import("./post-drafts.js");
        const choice = await actionSheet({
            title: "Save this video?", message: DRAFT_COPY.savedWhere,
            actions: [{ label: DRAFT_COPY.saveDraft, value: "save" }, { label: "Discard", value: "discard", role: "destructive" }],
            cancelLabel: "Keep recording",
        });
        if (choice === "save") {
            if (isRecording()) stopTake();
            const recording = await stopRecording();
            if (!recording) return;
            return openPostStep(recording.file, { path: "ingest", durationMs: recording.durationMs, save: true });
        }
        if (choice !== "discard") return;
        await discardTakes();
        flow.close();
    }

    // ---- the library ---------------------------------------------------------------------
    async function picked(files) {
        const pick = splitPick(files);
        if (isReply) return pick.videos.length ? pickedVideo(pick.videos) : undefined;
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
        stopCamera();
        const { createCarousel } = await import("./post-carousel.js");
        await flow.show(createCarousel(flow, {
            files: pick.photos,
            notice: pick.notice,
            // The composer's ×, Discard: back to the camera.
            onClose: () => flow.show(createRecorder(flow, { entry })),
        }));
    }

    let importing = false;
    async function pickedVideo(videos) {
        if (importing || !videos.length) return;
        const file = videos[0];
        // ForYouClipEditorFocus.importMessage's lines.
        if (file.size > MAX_LIBRARY_BYTES) return showMessage("Some videos couldn't be added. Choose files under 512 MB.");
        await openPostStep(file, { path: null });
    }

    /** A video (picked or recorded) to the post step, on the path it can take. */
    async function openPostStep(file, { path, durationMs = null, save = false }) {
        importing = true;
        showMessage(null);
        const busy = root?.querySelector("[data-fy-rec-busy]");
        busy?.removeAttribute("hidden");
        const { openVideo, videoPath, ingestAnnounced } = await import("./post-video.js");
        let opened = null;
        try {
            opened = await openVideo(file);
            if (durationMs && !(opened.durationMs > 0)) opened.durationMs = durationMs;
            const way = path ? { path } : await videoPath(opened, flow.config(), { ingest: ingestAnnounced(flow.config()) && flow.api.ingestUsable(), userId: flow.userId });
            if (!way.path) {
                opened.release();
                return showMessage(way.refusal);
            }
            stopCamera();
            releaseMic();
            const model = { video: opened, recorded: durationMs !== null, videoPath: way.path, caption: "", audience: null, commentsByProfile: {}, reply: isReply ? entry : null };
            if (save) {
                const { saveDraft } = await import("./post-drafts.js");
                try {
                    await saveDraft(flow.userId, model);
                    opened.release();
                    return flow.close();
                } catch (error) {
                    // The recorder has stopped. Keep the file in the editor for retry.
                    model.draftError = error.userMessage;
                }
            }
            const { createPostStep } = await import("./post-step.js");
            await flow.show(createPostStep(flow, {
                model,
                back: () => { opened.release(); return flow.show(createRecorder(flow, { entry })); },
            }));
        } catch (_) {
            opened?.release();
            showMessage("Those videos couldn't be added. Try them again.");
        } finally {
            importing = false;
            busy?.setAttribute("hidden", "");
        }
    }

    // ---- events ----------------------------------------------------------------------------
    function onClick(event) {
        const target = event.target;
        if (target.closest("[data-fy-rec-close]")) return void close();
        if (target.closest("[data-fy-rec-flip]")) {
            if (isRecording() || countdown !== null || pendingTake) return;
            facing = facing === "user" ? "environment" : "user";
            return void startCamera();
        }
        if (target.closest("[data-fy-rec-retry]")) { showMessage(null); return void startCamera(); }
        if (target.closest("[data-fy-rec-upload]")) return root.querySelector("[data-fy-rec-file]").click();
        if (target.closest("[data-fy-rec-next]")) return void finishRecording();
        if (target.closest("[data-fy-rec-drafts]")) return void openDrafts();
        if (target.closest("[data-fy-rec-timer]")) { timer = TIMERS[(TIMERS.indexOf(timer) + 1) % TIMERS.length]; return render(); }
        const lengthChip = target.closest("[data-fy-rec-length]");
        if (lengthChip && !hasTakes()) { length = Number(lengthChip.dataset.fyRecLength); return render(); }
        if (target.closest("[data-fy-rec-flash]")) {
            torch = !torch;
            void stream?.getVideoTracks()[0]?.applyConstraints({ advanced: [{ torch }] }).catch(() => { torch = false; });
            const button = root.querySelector("[data-fy-rec-flash]");
            button.innerHTML = `${torch ? POST_ICONS.flashOn : POST_ICONS.flashOff}<span>Flash</span>`;
        }
    }

    // The shutter: a tap starts and a second tap stops; a hold records while held.
    function shutterDown(event) {
        if (!event.target.closest("[data-fy-rec-shutter]")) return;
        event.preventDefault();
        holdStartedAt = performance.now();
        if (countdown !== null) { cancelCountdown(); holdStartedAt = 0; return; }
        if (isRecording()) { holdStartedAt = 0; return stopTake(); }
        holding = true;
        void pressRecord();
    }

    function shutterUp(event) {
        if (!holdStartedAt) return;
        const held = (performance.now() - holdStartedAt) / 1000;
        holdStartedAt = 0;
        if (holding) {
            holding = false;
            if (held > 0.35 && isRecording()) stopTake();
        }
        event.preventDefault();
    }

    function onKey(event) {
        // Keyboard: Space or Enter on the shutter taps it.
        if (!event.target.closest?.("[data-fy-rec-shutter]") || !["Enter", " "].includes(event.key)) return;
        event.preventDefault();
        if (countdown !== null) return cancelCountdown();
        if (isRecording()) stopTake(); else void pressRecord();
    }

    function onVisibility() {
        // Hidden: the take stops and the camera and the microphone are let go; the next take asks again.
        if (document.hidden) { stopTake(); stopCamera(); releaseMic(); } else if (root && !stream && canRecordHere()) void startCamera();
    }

    return {
        async enter(screen) {
            screen.innerHTML = markup();
            root = screen.querySelector("[data-fy-rec]");
            root.querySelector("[data-fy-rec-preview]")?.addEventListener("loadeddata", render);
            root.addEventListener("click", onClick);
            root.addEventListener("pointerdown", shutterDown);
            root.addEventListener("pointerup", shutterUp);
            root.addEventListener("pointercancel", shutterUp);
            root.addEventListener("keydown", onKey);
            root.querySelector("[data-fy-rec-file]").addEventListener("change", (event) => {
                const files = [...event.target.files];
                event.target.value = "";
                void picked(files);
            });
            document.addEventListener("visibilitychange", onVisibility);
            if (message) showMessage(message, canRetry);
            render();
            void loadDrafts();
            root.querySelector("[data-fy-rec-close]").focus({ preventScroll: true });
            // The camera only with a shutter: Upload alone otherwise, never a preview that can do nothing.
            if (canRecordHere()) void startCamera();
        },
        async leave() {
            document.removeEventListener("visibilitychange", onVisibility);
            clearInterval(tick);
            clearInterval(countdownTimer);
            if (recorder) { try { recorder.stop(); } catch (_) { /* stopped */ } }
            endRecording();
            stopCamera();
            if (draftCover) URL.revokeObjectURL(draftCover);
            root = null;
        },
    };
}
