// Makes the one video a post uploads from its clips (six7 ios
// Services/Feed/ForYouRecorderExport.swift): each clip trimmed, at its speed,
// muted or not, in order, the texts burned in while they show, and the added
// sound in place of the clips' own.
//
// A browser has no file exporter: the clips are played once onto a canvas and
// recorded, so it takes as long as the video lasts. Nothing is held in memory
// but the frame being drawn; the recording's parts stay in the browser's own
// storage. While the app is hidden, buffering or interrupted, the recording
// pauses with the picture and goes on after. The clips' files are never
// changed, so a failure or Close leaves everything as it was.

import { fitted, renderSize, textShows } from "./post-editor-model.js";
import { createClipPlayer } from "./post-editor-player.js";
import { burnTexts, readyFonts } from "./post-text-render.js";

const FRAME_MS = 1000 / 30;
const STUCK_MS = 25_000;
const TYPES = ["video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm"];

/** The type a made video is recorded as; null when this browser can't make one. */
export function exportType() {
    if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function") return null;
    return TYPES.find((type) => MediaRecorder.isTypeSupported?.(type)) ?? null;
}

const cancelled = () => Object.assign(new Error("cancelled"), { cancelled: true });

/**
 * @param {object} options `videoBitsPerSecond`: how closely the picture is
 *   kept, a For You post's when not given.
 * @returns {Promise<{ file: File, durationMs: number, soundPlayed: boolean }>}
 *   rejects with `cancelled` when `signal` aborts, else with what failed.
 */
export async function exportVideo({ model, sources, sound = null, canvas, host, onProgress = () => {}, signal, videoBitsPerSecond = null }) {
    const type = exportType();
    if (!type) throw new Error("unsupported");
    const { clips, texts } = model;
    const total = model.recordedSeconds;
    const size = renderSize(clips, (id) => sources.get(id));
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#000";
    context.fillRect(0, 0, size.width, size.height);
    if (texts.length) await readyFonts();
    signal?.throwIfAborted?.();

    // The texts showing now, drawn once and laid over each frame until they change.
    const words = document.createElement("canvas");
    let wordsKey = "";
    function drawTexts(seconds) {
        const showing = texts.filter((text) => textShows(text, seconds));
        if (!showing.length) return;
        const key = showing.map((text) => text.id).join();
        if (key !== wordsKey) {
            words.width = size.width;
            words.height = size.height;
            burnTexts(words.getContext("2d"), showing, size.width, size.height);
            wordsKey = key;
        }
        context.drawImage(words, 0, 0);
    }

    const heard = Boolean(sound) || clips.some((clip) => !clip.muted && sources.get(clip.source)?.hasAudio !== false);
    // Each picture as it is drawn. Asked for 30 a second, a browser drops those a hair early and shows the one before.
    const stream = canvas.captureStream();
    let audio = null;
    let output = null;
    let wake = null;
    let player = null;
    let recorder = null;
    let stuck = 0;
    let onAbort = null;
    try {
        if (heard) {
            audio = new AudioContext();
            output = audio.createMediaStreamDestination();
            stream.addTrack(output.stream.getAudioTracks()[0]);
        }
        const chunks = [];
        recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: videoBitsPerSecond || (total > 60 ? 5_000_000 : 7_000_000), audioBitsPerSecond: 128_000 });
        recorder.addEventListener("dataavailable", (event) => { if (event.data?.size) chunks.push(event.data); });
        // Kept awake: a phone left alone would switch its screen off part way.
        wake = await navigator.wakeLock?.request?.("screen").catch(() => null);

        await new Promise((resolve, reject) => {
            onAbort = () => reject(cancelled());
            if (signal?.aborted) return onAbort();
            signal?.addEventListener("abort", onAbort, { once: true });
            recorder.addEventListener("error", (event) => reject(event.error || new Error("recorder")));
            // No picture for a while with the app open: said as a failure, never waited on for good.
            const alive = () => {
                clearTimeout(stuck);
                stuck = setTimeout(() => (document.hidden ? alive() : reject(new Error("stuck"))), STUCK_MS);
            };
            let drawn = 0;
            const draw = (seconds) => {
                const picture = player.picture();
                if (picture.readyState < 2) return;
                drawn = performance.now();
                const box = fitted(picture.videoWidth, picture.videoHeight, size);
                if (box.x > 0.5 || box.y > 0.5) { context.fillStyle = "#000"; context.fillRect(0, 0, size.width, size.height); }
                context.drawImage(picture, box.x, box.y, box.width, box.height);
                drawTexts(seconds);
            };
            // A clip's frame goes on the canvas as it shows: waiting for the next tick put the picture behind the sound.
            // About 30 a second (a 60 fps clip gives every other one), with room for frames that come unevenly.
            const eachFrame = (video) => {
                let room = 2;
                let last = 0;
                const shown = (_now, { mediaTime }) => {
                    if (video === player.picture() && recorder.state === "recording" && player.time < total) {
                        room = Math.min(2, room + Math.abs(mediaTime - last) * 33);
                        last = mediaTime;
                        if (room >= 1) { room -= 1; draw(player.time); }
                    }
                    video.requestVideoFrameCallback(shown);
                };
                video.requestVideoFrameCallback(shown);
            };
            player = createClipPlayer({
                host, sources,
                connect: (element) => {
                    if (element.requestVideoFrameCallback) eachFrame(element);
                    if (!audio) { element.muted = true; return { gain: { value: 0 } }; }
                    const volume = audio.createGain();
                    audio.createMediaElementSource(element).connect(volume).connect(output);
                    return volume;
                },
                onHeld: (held) => {
                    if (held) { if (recorder.state === "recording") recorder.pause(); return; }
                    if (audio && audio.state !== "running") void audio.resume();
                    draw(player.time);
                    if (recorder.state === "paused") recorder.resume();
                },
                onTime: (seconds) => {
                    alive();
                    // At the very end the last frame is already there; a finished element may have none.
                    if (seconds < total && performance.now() - drawn >= (player.picture().requestVideoFrameCallback ? 2 * FRAME_MS : FRAME_MS - 4)) draw(seconds);
                    onProgress(Math.min(1, seconds / total));
                },
                onEnd: resolve,
                onError: reject,
            });
            alive();
            // Sound that never starts (no speaker, a busy one) ends here, by Close or as stuck.
            Promise.resolve(audio?.resume()).then(() => player.load({ clips, sound })).then(() => {
                draw(0);
                recorder.start(1000);
                recorder.pause();
                return player.play();
            }).catch(reject);
        });

        const stopped = new Promise((resolve) => recorder.addEventListener("stop", resolve, { once: true }));
        recorder.stop();
        await stopped;
        const base = (recorder.mimeType || type).split(";")[0];
        const blob = new Blob(chunks, { type: base });
        if (!blob.size) throw new Error("empty");
        return { file: new File([blob], base.includes("mp4") ? "video.mp4" : "video.webm", { type: base }), durationMs: Math.round(total * 1000), soundPlayed: player.soundPlayed };
    } catch (error) {
        throw signal?.aborted ? cancelled() : error;
    } finally {
        clearTimeout(stuck);
        signal?.removeEventListener("abort", onAbort);
        if (recorder && recorder.state !== "inactive") { try { recorder.stop(); } catch (_) { /* stopped */ } }
        player?.close();
        for (const track of stream.getTracks()) track.stop();
        void audio?.close().catch(() => null);
        void wake?.release?.().catch(() => null);
        words.width = words.height = 0;
    }
}
