// The For You recorder (six7 ios Views/Feed/ForYou/ForYouRecorderView.swift,
// ForYouRecorderView+Library.swift): the camera's picture window
// (post-recorder-view.js), × to close, the
// sound to record to, the takes along the top, Flip, Speed, Timer (and Flash
// where the browser's camera has a torch) on the side, the length chips, the
// shutter (tap to start and stop, or hold), Delete last clip, Edit (the clip
// editor) and Add videos, and the checkmark (Next) once something is
// recorded. Upload picks photos (the carousel composer) or videos, which join
// as clips and open in the clip editor.
//
// A browser records with MediaRecorder: WebM on Chrome, Android and
// Firefox, fragmented MP4 on Safari. Every recording goes through the
// server's conversion (the `profile_post` ingest), so the shutter shows only
// while the server announces it (`enable_web_media_ingest`, and the route
// has not answered 404/422). Takes made one after another are one recording
// paused between them, each a part of it (post-editor-model.js), so takes
// nobody edits post as they were recorded; anything else (a trim, a speed, a
// text, a sound, a deleted take) is made into a new video at Next.
//
// The recording is drawn from the preview onto a canvas and its sound mixed
// through Web Audio, so one file survives the camera and the microphone
// being let go between takes (the app hidden: both are released, and asked
// for again on the next take). A microphone lost mid-take stops that take
// unsaved, as the iPhone does; the takes before it stay.
//
// Browser limits, each said in the PR: the microphone's "Open Settings" (a
// page can't open the browser's settings).

import { POST_COPY, splitPick } from "./post-model.js";
import { POST_ICONS } from "./post-icons.js";
import { actionSheet } from "./post-sheets.js";
import { MINIMUM_CLIP, MINIMUM_POST, SPEEDS, speedTitle } from "./post-editor-model.js";
import { createProject, finishProject, importVideos } from "./post-project.js";
import { openSource } from "./post-editor-sources.js";
import { EDITOR_ICONS, editorStyles } from "./post-editor-style.js";
import { SOUND_COPY } from "./post-sound.js";
import { createViewfinder, drawPicture, recorderConstraints } from "./post-recorder-view.js";
import { MICROPHONE_COPY, clearRecordWithoutSound, microphonePermission, microphonePrompt, recordsWithoutSound, rememberRecordWithoutSound } from "../camera/microphone.js";

const MAX_LIBRARY_BYTES = 512 * 1024 * 1024;

// CameraSessionHost's words (ChatMediaCaptureView).
const CAMERA_DENIED = "Allow camera access in Settings to take photos and videos.";
const CAMERA_FAILED = "The camera couldn't start. Tap Try again.";
const NO_CAMERA = "No camera is available on this device.";
/** Seconds from a moment to its picture on the preview, where the browser doesn't say. */
const CAMERA_DELAY = 0.05;
// The microphone's words and sheets are the camera's (camera/microphone.js,
// CameraMicrophoneCopy.swift), with its "Record without sound" memory.
const MIC = { badge: MICROPHONE_COPY.badgeLabel };
// ForYouRecorderModel.Length / Timer.
const LENGTHS = [{ seconds: 180, title: "3m", long: true }, { seconds: 60, title: "60s" }, { seconds: 15, title: "15s" }];
const TIMERS = [0, 3, 10];

function recorderType() {
    if (typeof MediaRecorder === "undefined") return null;
    for (const type of ["video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]) {
        if (MediaRecorder.isTypeSupported?.(type)) return type;
    }
    return "";
}

/**
 * @param {object} flow the posting flow (post.js)
 * @param {object} [options] `entry`: a reply ({ kind: "reply", ... }): video
 *   only. `project`: what was recorded before (Back, a draft); `edit`: opens
 *   the clip editor on it. `message`: said as it opens.
 */
export function createRecorder(flow, { entry = null, project = null, edit = false, message: opening = null } = {}) {
    const isReply = entry?.kind === "reply";
    if (!project) {
        project = createProject(flow.config(), { reply: isReply ? entry : null, sound: flow.sound, caption: flow.caption, challengeId: flow.challengeId });
        flow.sound = null;
        flow.onClose(project.close);
    }
    const { model } = project;
    let root = null;
    let stream = null;
    let facing = "user";
    let lens = null;
    let viewfinder = null;
    // Smooth skin on selfies (app/lenses), where the phone can.
    let skin = null;
    let skinLoad = null;
    let starting = 0;
    let message = opening;
    let canRetry = false;
    // Recording.
    const longVideo = model.supportsLong;
    let timer = 0;
    let countdown = null;
    let countdownTimer = 0;
    let recorder = null;
    let chunks = [];
    // The recording's own file (one of the project's), and how much of it is recorded: takes, and any dropped.
    let session = null;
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
    // The chosen sound, heard while a take runs (never recorded from: the made video has the clean one).
    const guide = document.createElement("audio");
    guide.preload = "auto";

    const canRecordHere = () => Boolean(flow.recordingAvailable?.()) && recorderType() !== null;
    const takeSeconds = () => (isRecording() ? (performance.now() - takeStartedAt) / 1000 : 0);
    const recordedSeconds = () => model.recordedSeconds + takeSeconds() / model.speed;
    const isRecording = () => recorder?.state === "recording";
    const hasTakes = () => model.clips.length > 0 || isRecording();

    function markup() {
        const record = canRecordHere();
        return `<div class="fy-rec" data-fy-rec>
            ${record ? `<div class="fy-rec-frame" data-fy-rec-frame><video class="fy-rec-preview" data-fy-rec-preview playsinline muted autoplay aria-hidden="true"></video><span class="fy-rec-focus" data-fy-rec-focus aria-hidden="true"></span></div>` : ""}
            ${record ? `<div class="fy-rec-progress" data-fy-rec-progress role="img"><i data-fy-rec-fill></i></div>` : ""}
            <div class="fy-rec-top">
                <button type="button" class="fy-round" data-fy-rec-close aria-label="${POST_COPY.close}">${POST_ICONS.close}</button>
                ${isReply || !record ? "" : `<button type="button" class="fy-rec-sound" data-fy-rec-sound>${POST_ICONS.music}<span data-fy-rec-sound-title></span></button><span class="fy-rec-top-end" aria-hidden="true"></span>`}
            </div>
            ${record ? `<div class="fy-rec-rail" data-fy-rec-rail>
                <button type="button" class="fy-rec-rail-button" data-fy-rec-flip aria-label="${POST_COPY.flip}">${POST_ICONS.flip}<span>${POST_COPY.flip}</span></button>
                <button type="button" class="fy-rec-rail-button" data-haptic="selection" data-fy-rec-speed>${EDITOR_ICONS.speed}<span data-fy-rec-speed-title></span></button>
                <button type="button" class="fy-rec-rail-button" data-haptic="selection" data-fy-rec-timer>${POST_ICONS.timer}<span data-fy-rec-timer-title>Timer</span></button>
                <button type="button" class="fy-rec-rail-button" data-haptic="selection" data-fy-rec-flash hidden aria-label="Flash">${POST_ICONS.flashOff}<span>Flash</span></button>
            </div>` : ""}
            <div class="fy-rec-countdown" data-fy-rec-countdown aria-live="assertive" hidden></div>
            <div class="fy-rec-bottom">
                <p class="fy-rec-message" data-fy-rec-message role="status" hidden></p>
                <button type="button" class="fy-rec-retry" data-fy-rec-retry hidden>${POST_COPY.tryAgain}</button>
                <div class="fy-rec-busy" data-fy-rec-busy hidden><span class="fy-spinner" aria-hidden="true"></span><span data-fy-rec-busy-text>Adding your videos…</span></div>
                ${record ? `<div class="fy-rec-zoom" data-fy-rec-zoom role="group" aria-description="Pinch the preview to zoom" hidden></div>` : ""}
                ${record ? `<div class="fy-rec-clips" data-fy-rec-clips hidden>
                    <button type="button" data-fy-rec-edit>${EDITOR_ICONS.scissors}<span>Edit</span></button>
                    <button type="button" data-fy-rec-add>${EDITOR_ICONS.addVideos}<span>Add videos</span></button>
                </div>` : ""}
                ${record ? `<div class="fy-rec-lengths" data-fy-rec-lengths role="radiogroup">${LENGTHS.filter((item) => !item.long || longVideo).map((item) => `<button type="button" role="radio" class="fy-chip" data-haptic="selection" data-fy-rec-length="${item.seconds}">${item.title}</button>`).join("")}</div>` : ""}
                <div class="fy-rec-bar">
                    <button type="button" class="fy-rec-upload" data-fy-rec-upload aria-label="${isReply ? "Upload video" : POST_COPY.uploadLabel}"${isReply ? "" : ` aria-describedby="fy-rec-upload-hint"`}>
                        ${isReply ? POST_ICONS.videoIcon : POST_ICONS.library}<span>${isReply ? "Upload video" : POST_COPY.upload}</span>
                    </button>
                    <span id="fy-rec-upload-hint" hidden>${POST_COPY.uploadHint}</span>
                    ${record ? `<button type="button" class="fy-rec-delete" data-fy-rec-delete aria-label="Delete last clip" hidden>${EDITOR_ICONS.deleteLast}</button>
                    <button type="button" class="fy-rec-shutter" data-fy-rec-shutter aria-label="Record"><span></span><b class="fy-rec-mic-off" data-fy-rec-mic-badge hidden aria-label="${MIC.badge}">${POST_ICONS.micOff}</b></button>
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
            const next = await navigator.mediaDevices.getUserMedia(recorderConstraints(facing, lens));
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
            viewfinder.fit(canvas);
            void viewfinder.started(lens).then(() => { if (mark === starting && canvas) viewfinder.fit(canvas); });
            attachSkin(video);
            render();
            // What it said about the camera goes; a note about the sound's length stays.
            if (message !== model.lengthNote()) showMessage(null);
            const capabilities = stream.getVideoTracks()[0]?.getCapabilities?.() || {};
            const flash = root.querySelector("[data-fy-rec-flash]");
            torch = false;
            flash.hidden = !capabilities.torch;
            flash.innerHTML = POST_ICONS.flashOff + "<span>Flash</span>";
        } catch (error) {
            if (mark !== starting) return;
            // A named camera that is gone: the facing's own.
            if (lens) { lens = null; return void startCamera(); }
            if (error?.name === "NotAllowedError" || error?.name === "SecurityError") showMessage(CAMERA_DENIED, true);
            else if (error?.name === "NotFoundError" || error?.name === "OverconstrainedError") showMessage(NO_CAMERA);
            else showMessage(CAMERA_FAILED, true);
        }
    }

    function attachSkin(video) {
        if (skinLoad || facing !== "user") return;
        const load = skinLoad = import("../lenses/index.js").then(({ attachSkinSmoothing }) => {
            if (skinLoad === load && root && stream) skin = attachSkinSmoothing({ video, isMirrored: () => facing === "user" });
        }).catch(() => null);
    }

    function detachSkin() {
        skinLoad = null;
        skin?.destroy();
        skin = null;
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
        const saved = await openDraft(flow.userId, picked.id, flow.config());
        if (!saved) return showMessage(DRAFT_COPY.cantOpen);
        stopCamera();
        releaseMic();
        return editDraft(flow, saved, () => flow.show(createRecorder(flow, { entry })));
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
        const limit = Math.max(model.limitSeconds, MINIMUM_POST);
        const fill = root.querySelector("[data-fy-rec-fill]");
        if (fill) fill.style.width = `${Math.min(100, (seconds / limit) * 100)}%`;
        const progress = root.querySelector("[data-fy-rec-progress]");
        progress.setAttribute("aria-label", `Recorded ${Math.floor(seconds)} of ${Math.floor(model.limitSeconds)} seconds`);
        progress.querySelectorAll("[data-fy-rec-tick]").forEach((tickMark) => tickMark.remove());
        for (const end of model.marks) {
            const mark = document.createElement("b");
            mark.dataset.fyRecTick = "";
            mark.style.left = `${end * 100}%`;
            progress.append(mark);
        }
        const shutter = root.querySelector("[data-fy-rec-shutter]");
        shutter.classList.toggle("is-recording", recording);
        shutter.setAttribute("aria-label", recording ? "Stop recording" : "Record");
        shutter.disabled = !recording && (!previewReady() || model.remainingSeconds < 0.5);
        root.querySelector("[data-fy-rec-mic-badge]").hidden = !(silent || (recordsWithoutSound() && !micStream));
        const next = root.querySelector("[data-fy-rec-next]");
        next.hidden = recording || countdown !== null || seconds < MINIMUM_POST;
        next.disabled = !!pendingTake || importing;
        const between = model.clips.length > 0 && !recording && countdown === null;
        root.querySelector("[data-fy-rec-delete]").hidden = !between;
        root.querySelector("[data-fy-rec-clips]").hidden = !between;
        for (const button of root.querySelectorAll("[data-fy-rec-delete], [data-fy-rec-edit]")) button.disabled = !!pendingTake || importing;
        root.querySelector("[data-fy-rec-add]").disabled = !!pendingTake || importing || model.remainingSeconds < MINIMUM_CLIP;
        const speed = root.querySelector("[data-fy-rec-speed]");
        speed.classList.toggle("is-dimmed", !model.canChangeSpeed);
        speed.setAttribute("aria-label", `Speed, ${speedTitle(model.speed)}`);
        root.querySelector("[data-fy-rec-speed-title]").textContent = speedTitle(model.speed);
        const sound = root.querySelector("[data-fy-rec-sound]");
        if (sound) {
            sound.disabled = hasTakes() || countdown !== null || !!pendingTake;
            sound.querySelector("[data-fy-rec-sound-title]").textContent = project.sound?.title || SOUND_COPY.add;
        }
        const upload = root.querySelector("[data-fy-rec-upload]");
        upload.hidden = hasTakes() || countdown !== null;
        const lengths = root.querySelector("[data-fy-rec-lengths]");
        lengths.hidden = hasTakes() || recording;
        for (const chip of lengths.querySelectorAll("[data-fy-rec-length]")) {
            const on = Number(chip.dataset.fyRecLength) === model.length;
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
            dropTake();
            releaseMic();
            const camera = stream;
            void microphonePermission().then(state => askMicrophone(state === "denied" ? "lostOff" : "lost",
                () => camera && stream === camera && !document.hidden && !pendingTake && !isRecording()));
        }, { once: true });
    }

    /** The preview, drawn onto the recording's canvas while a take runs (mirrored as shown). */
    function drawFrame() {
        const video = root?.querySelector("[data-fy-rec-preview]");
        if (!canvas || !video?.videoWidth) return;
        drawPicture(canvas, video, facing === "user", skin?.active ? skin : null);
    }

    function startDrawing() {
        cancelAnimationFrame(drawing);
        const loop = () => { drawFrame(); drawing = requestAnimationFrame(loop); };
        loop();
    }

    async function pressRecord() {
        if (!previewReady() || pendingTake || importing || isRecording() || countdown !== null || model.remainingSeconds < 0.5) return;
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
        guide.pause();
        if (session && model.uses(session.id)) releaseMic();
        else endSession();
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
        } catch (error) {
            if (!current()) return;
            cancelPendingTake();
            showMessage(error?.userMessage || CAMERA_FAILED, !error?.userMessage);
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
            session = { id: crypto.randomUUID(), seconds: 0 };
            const video = root.querySelector("[data-fy-rec-preview]");
            canvas = document.createElement("canvas");
            Object.assign(canvas, viewfinder.size());
            viewfinder.fit(canvas);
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
            // The browser's recorder gave up: what it has so far is kept.
            recorder.addEventListener("error", (event) => {
                if (event.target !== recorder) return;
                stopTake();
                void finishSession();
                showMessage(CAMERA_FAILED, true);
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
        await cueSound(current);
        if (!current()) { guide.pause(); return; }
        recorder.resume();
        startDrawing();
        takeStartedAt = performance.now();
        clearInterval(tick);
        tick = setInterval(() => {
            render();
            // The time left: the take stops itself at the length (or the sound's end).
            if (recordedSeconds() >= model.limitSeconds) { stopTake(); window.ValidPreferences?.haptic?.("medium"); }
        }, 100);
        render();
    }

    /**
     * The sound plays from where the last take left off, before the take
     * starts: as the camera's picture of that moment arrives, so the made
     * video has each move on the sound it was made to (the iPhone's
     * CameraRecordingSoundCue goes by the first frame's own time).
     */
    async function cueSound(current) {
        const { sound } = project;
        if (!sound) return;
        const at = sound.startSeconds + model.recordedSeconds - (sound.timelineStart || 0);
        if (at < sound.startSeconds || at > sound.duration - 0.1) return;
        if (guide.dataset.url !== sound.playURL) { guide.dataset.url = sound.playURL; guide.src = sound.playURL; }
        const delay = await cameraDelay();
        if (!current()) return;
        guide.currentTime = at;
        await guide.play().catch(() => { throw Object.assign(new Error("sound"), { userMessage: SOUND_COPY.play }); });
        const latest = performance.now() + 500;
        while (current() && !guide.paused && guide.currentTime < at + delay - 0.004 && performance.now() < latest) await new Promise((resolve) => setTimeout(resolve, 4));
    }

    /** How long after a moment its picture is on the preview, in seconds: the browser's own answer, or a usual phone's. */
    function cameraDelay() {
        const video = root?.querySelector("[data-fy-rec-preview]");
        return new Promise((resolve) => {
            const usual = setTimeout(() => resolve(CAMERA_DELAY), video?.requestVideoFrameCallback ? 150 : 0);
            video?.requestVideoFrameCallback?.((_now, { captureTime }) => {
                clearTimeout(usual);
                const delay = (performance.now() - captureTime) / 1000;
                resolve(delay > 0 && delay < 0.4 ? delay : CAMERA_DELAY);
            });
        });
    }

    /** The recording pauses; how long this take was, in its file. */
    function pauseTake() {
        const from = session.seconds;
        const seconds = takeSeconds();
        recorder.pause();
        guide.pause();
        cancelAnimationFrame(drawing);
        clearInterval(tick);
        session.seconds += seconds;
        return { from, seconds };
    }

    function stopTake() {
        if (!isRecording()) return;
        const room = model.takeLimitSeconds;
        const { from, seconds } = pauseTake();
        model.add({ source: session.id, from, to: from + Math.min(room, seconds) });
        if (!model.uses(session.id)) endSession();
        flow.sounds?.prepareIfSilent(silentCheck());
        render();
    }

    /** This take isn't kept; the ones before it are. */
    function dropTake() {
        if (isRecording()) pauseTake();
        cancelCountdown();
        if (session && !model.uses(session.id)) endSession();
        render();
    }

    /** The project as it will be once this recording's file is ready (whether it has sound is known now). */
    const silentCheck = () => ({ ...project, model, sources: new Map([...project.sources, ...(session ? [[session.id, { hasAudio: !silent }]] : [])]) });

    function deleteLast() {
        if (isRecording() || countdown !== null || pendingTake || !model.removeLast()) return;
        window.ValidPreferences?.haptic?.("light");
        if (session && !model.uses(session.id)) endSession();
        project.freeUnused();
        // Nothing left: the next takes are a new recording, with a new post step.
        if (!model.clips.length) project.clear();
        showMessage(null);
        render();
    }

    function cancelCountdown() {
        clearInterval(countdownTimer);
        countdown = null;
        render();
    }

    /** The takes' file, ready for the editor and the post (the recorder stops). The next take starts another. */
    async function finishSession() {
        if (!recorder) return;
        const ended = session;
        const { width, height } = canvas;
        const wasSilent = silent;
        const parts = chunks;
        const done = new Promise((resolve) => (recorder.state === "inactive" ? resolve() : recorder.addEventListener("stop", resolve, { once: true })));
        if (recorder.state !== "inactive") recorder.stop();
        await done;
        const type = (recorder.mimeType || parts[0]?.type || "video/webm").split(";")[0];
        const file = new File([new Blob(parts, { type })], type.includes("mp4") ? "recording.mp4" : "recording.webm", { type, lastModified: Date.now() });
        endRecording();
        const clips = model.clips.filter((clip) => clip.source === ended.id);
        if (!clips.length) return;
        const seconds = Math.max(...clips.map((clip) => clip.to));
        const url = URL.createObjectURL(file);
        project.sources.set(ended.id, await openSource(file, { id: ended.id, seconds, silent: wasSilent })
            // Kept even if this browser can't reopen it: the server converts it.
            .catch(() => ({ id: ended.id, file, url, seconds, width, height, hasAudio: !wasSilent, library: false, release: () => URL.revokeObjectURL(url) })));
    }

    /** The recording dropped with its file. */
    function endSession() {
        if (recorder && recorder.state !== "inactive") { try { recorder.stop(); } catch (_) { /* already stopped */ } }
        endRecording();
    }

    const again = (text = null) => flow.show(createRecorder(flow, { entry, project, message: text }));

    async function finishRecording() {
        if (pendingTake || importing || isRecording() || recordedSeconds() < MINIMUM_POST) return;
        importing = true;
        setBusy("Getting your video ready…");
        render();
        await finishSession();
        stopCamera();
        await finishProject(flow, project, { again, back: () => again() });
    }

    /** The clip editor over the recording; Next there goes on as the camera's does. */
    async function openEditor({ focus = null, text = null } = {}) {
        if (!model.clips.length || isRecording() || pendingTake) return;
        await finishSession();
        stopCamera();
        releaseMic();
        const { createClipEditor } = await import("./post-editor.js");
        const show = (line = null, clip = null) => flow.show(createClipEditor(flow, {
            project, focus: clip, message: line,
            importVideos: (files) => importVideos(project, files),
            onBack: () => {
                if (!model.clips.length) project.clear();
                return again();
            },
            onNext: () => finishProject(flow, project, { again: (problem) => show(problem), back: () => again() }),
            onSaveDraft: saveProject,
        }));
        await show(text, focus);
    }

    /** Save draft: the project kept, the recorder closed. The line to show when it couldn't be. */
    async function saveProject() {
        const { saveDraft } = await import("./post-drafts.js");
        try { await saveDraft(flow.userId, { ...project.post, video: null, project }); } catch (error) { return error.userMessage; }
        flow.close();
        return null;
    }

    function setBusy(text) {
        const busy = root?.querySelector("[data-fy-rec-busy]");
        if (!busy) return;
        busy.hidden = !text;
        if (text) busy.querySelector("[data-fy-rec-busy-text]").textContent = text;
    }

    async function openSound() {
        if (hasTakes() || pendingTake || countdown !== null) return;
        await flow.sounds.edit(project, { recordingSeconds: model.length });
        if (!root) return;
        updateSoundLimit();
        if (project.sound) model.speed = 1;
        render();
    }
    function updateSoundLimit() {
        model.soundRemaining = project.sound ? Math.max(0, project.sound.duration - project.sound.startSeconds) : null;
    }

    /** The recording's canvas, sound mix and microphone let go. */
    function endRecording() {
        pendingTake = null;
        guide.pause();
        clearInterval(tick);
        cancelAnimationFrame(drawing);
        session = null;
        recorder = null;
        chunks = [];
        // The canvas capture's own tracks (and the mix's) end with the recording.
        capture?.getTracks().forEach((track) => track.stop());
        capture = null;
        if (canvas) canvas.width = canvas.height = 0;
        canvas = null;
        if (root && stream) viewfinder?.fit();
        releaseMic();
        void audioContext?.close().catch(() => null);
        audioContext = null;
        audioDestination = null;
        silent = false;
    }

    async function close() {
        cancelPendingTake();
        if (importing) return;
        if (!hasTakes()) return flow.close();
        const { DRAFT_COPY } = await import("./post-drafts.js");
        const choice = await actionSheet({
            title: "Save this video?", message: DRAFT_COPY.savedWhere,
            // A draft opened from Drafts stays as it was saved.
            actions: [{ label: DRAFT_COPY.saveDraft, value: "save" }, { label: project.post.draftId ? "Discard changes" : "Discard", value: "discard", role: "destructive" }],
            cancelLabel: "Keep recording",
        });
        if (choice === "save") {
            if (isRecording()) stopTake();
            if (!model.clips.length) return;
            await finishSession();
            const problem = await saveProject();
            if (problem) { showMessage(problem); render(); }
            return;
        }
        if (choice !== "discard") return;
        endSession();
        project.clear();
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
        } else if (pick.videos.length || hasTakes()) {
            // Add videos (after a take) takes videos only: they always join.
            return pickedVideo(pick.videos);
        }
        if (!pick.photos.length) return;
        stopCamera();
        const { createCarousel } = await import("./post-carousel.js");
        await flow.show(createCarousel(flow, {
            files: pick.photos,
            notice: pick.notice,
            sound: project.sound,
            // The composer's ×, Discard: back to the camera.
            onClose: () => flow.show(createRecorder(flow, { entry })),
        }));
    }

    let importing = false;
    async function pickedVideo(videos) {
        if (importing || !videos.length) return;
        if (canRecordHere()) return addVideos(videos);
        // No conversion here, so no video can be made: a plain MP4 goes as it is.
        const file = videos[0];
        // ForYouClipEditorFocus.importMessage's lines.
        if (file.size > MAX_LIBRARY_BYTES) return showMessage("Some videos couldn't be added. Choose files under 512 MB.");
        await openPostStep(file);
    }

    /** Videos from the library join as clips, then the clip editor opens (after Upload). */
    async function addVideos(videos) {
        const upload = !hasTakes();
        importing = true;
        showMessage(null);
        setBusy("Adding your videos…");
        render();
        await finishSession();
        const { added, trimmed, message: line } = await importVideos(project, videos);
        importing = false;
        if (!root) return;
        setBusy(null);
        showMessage(line);
        flow.sounds?.prepareIfSilent(project);
        if (added && (upload || trimmed)) return openEditor({ focus: trimmed, text: line });
        render();
    }

    /** A picked video to the post step, on the path it can take. */
    async function openPostStep(file) {
        importing = true;
        showMessage(null);
        setBusy("Adding your videos…");
        const { openVideo, videoPath, ingestAnnounced } = await import("./post-video.js");
        let opened = null;
        try {
            opened = await openVideo(file);
            const way = await videoPath(opened, flow.config(), { ingest: ingestAnnounced(flow.config()) && flow.api.ingestUsable(), userId: flow.userId });
            if (!way.path) {
                opened.release();
                return showMessage(way.refusal);
            }
            stopCamera();
            releaseMic();
            const { createPostStep } = await import("./post-step.js");
            await flow.show(createPostStep(flow, {
                model: { video: opened, recorded: false, videoPath: way.path, caption: flow.caption, challengeId: flow.challengeId, audience: null, commentsByProfile: {}, reply: isReply ? entry : null },
                back: () => { opened.release(); return flow.show(createRecorder(flow, { entry })); },
            }));
        } catch (_) {
            opened?.release();
            showMessage("Those videos couldn't be added. Try them again.");
        } finally {
            importing = false;
            setBusy(null);
        }
    }

    const canSwitch = () => !isRecording() && countdown === null && !pendingTake;
    function flip() {
        if (!canSwitch()) return;
        facing = facing === "user" ? "environment" : "user";
        lens = null;
        void startCamera();
    }

    // ---- events ----------------------------------------------------------------------------
    function onClick(event) {
        const target = event.target;
        if (target.closest("[data-fy-rec-close]")) return void close();
        if (target.closest("[data-fy-rec-flip]")) return flip();
        if (target.closest("[data-fy-rec-retry]")) { showMessage(null); return void startCamera(); }
        if (target.closest("[data-fy-rec-upload], [data-fy-rec-add]")) {
            const file = root.querySelector("[data-fy-rec-file]");
            const videosOnly = isReply || hasTakes();
            file.accept = videosOnly ? "video/*" : "image/*,video/*";
            file.multiple = !isReply || canRecordHere();
            return file.click();
        }
        if (target.closest("[data-fy-rec-sound]")) return void openSound();
        if (target.closest("[data-fy-rec-edit]")) return void openEditor();
        if (target.closest("[data-fy-rec-delete]")) return deleteLast();
        if (target.closest("[data-fy-rec-speed]")) {
            if (isRecording() || pendingTake) return;
            if (!model.canChangeSpeed) return showMessage(SOUND_COPY.speed);
            model.speed = SPEEDS[(SPEEDS.indexOf(model.speed) + 1) % SPEEDS.length];
            return render();
        }
        if (target.closest("[data-fy-rec-next]")) return void finishRecording();
        if (target.closest("[data-fy-rec-drafts]")) return void openDrafts();
        if (target.closest("[data-fy-rec-timer]")) { timer = TIMERS[(TIMERS.indexOf(timer) + 1) % TIMERS.length]; return render(); }
        const lengthChip = target.closest("[data-fy-rec-length]");
        if (lengthChip && !hasTakes()) {
            const earlier = model.lengthNote();
            model.length = Number(lengthChip.dataset.fyRecLength);
            // A sound shorter than the length ends the video: say so.
            const note = model.lengthNote();
            if (note || message === earlier) showMessage(note);
            return render();
        }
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
            await editorStyles();
            // A draft opens in the clip editor.
            if (edit) { edit = false; if (model.clips.length) { root = null; return openEditor({ text: message }); } }
            screen.innerHTML = markup();
            root = screen.querySelector("[data-fy-rec]");
            const preview = root.querySelector("[data-fy-rec-preview]");
            if (preview) {
                preview.addEventListener("loadeddata", render);
                // The phone turned: the picture turns with it, the recording keeps its shape.
                preview.addEventListener("resize", () => { if (stream && preview.videoWidth) viewfinder.fit(canvas); });
                viewfinder = createViewfinder({
                    root, video: preview, facing: () => facing, canSwitch, flip,
                    track: () => stream?.getVideoTracks()[0] || null,
                    openLens: (deviceId) => { lens = deviceId; void startCamera(); },
                });
            }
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
            if (!model.clips.length) updateSoundLimit();
            if (message) showMessage(message, canRetry);
            render();
            void loadDrafts();
            root.querySelector("[data-fy-rec-close]").focus({ preventScroll: true });
            // The camera only with a shutter: Upload alone otherwise, never a preview that can do nothing.
            if (canRecordHere()) void startCamera();
        },
        async leave() {
            document.removeEventListener("visibilitychange", onVisibility);
            clearInterval(countdownTimer);
            endSession();
            guide.removeAttribute("src");
            guide.load();
            stopCamera();
            detachSkin();
            if (draftCover) URL.revokeObjectURL(draftCover);
            root = null;
        },
    };
}
