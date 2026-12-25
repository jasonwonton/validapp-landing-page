// Add sound on a clip under review (six7 ios Views/Chats/ChatMediaCapture/
// CaptureReviewSound.swift, CaptureSoundModel.swift, CaptureSoundSheet.swift,
// CaptureSoundPresentations.swift): one of Valid's sounds, or one from a video,
// cut to the clip and laid over it. The picker, the strip, the player and the
// recorder are the For You editor's.
//
// On Done the clip under review becomes a copy with the sound in it, so the
// preview, Save, Send, the Story and For You all carry it with no path of
// their own. The clip without it stays on the copy (`withoutSound`): Edit and
// Change always start from it, and Remove goes back to it.
//
// A browser has no file mixer: the copy is recorded while the clip plays once
// (post-editor-export.js), so "Adding sound…" lasts as long as the clip, and ×
// stops it.

import { prepareChatMedia } from "../chat/media.js";
import { createPostAPI } from "../for-you/post-api.js";
import { clock } from "../for-you/post-editor-model.js";
import { exportVideo } from "../for-you/post-editor-export.js";
import { createClipPlayer } from "../for-you/post-editor-player.js";
import { openSource } from "../for-you/post-editor-sources.js";
import { EDITOR_ICONS, soundStyles } from "../for-you/post-editor-style.js";
import { POST_ICONS } from "../for-you/post-icons.js";
import { openPostSheet } from "../for-you/post-sheets.js";
import { createSounds, createStrip, peaksOf, reopenSound } from "../for-you/post-sound.js";
import { SoundWindow, clipVolume, percent, soundVolume, windowTimes } from "../for-you/post-sound-model.js";
import { setRuntimeStyles } from "../runtime-style.js";
import { forYouAllowed } from "./send-to.js";

const CLIP_UNREADABLE = "This clip couldn't be read. Try again.";
const NOT_ADDED = "The sound couldn't be added. Try again.";
const DISMISS_DRAG = 60;
const TILE_BARS = 22;

const icon = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
// slider.horizontal.3
const SLIDERS = icon('<path d="M3 6h9M18 6h3M3 12h3M12 12h9M3 18h9M18 18h3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><g fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="15" cy="6" r="2.4"/><circle cx="9" cy="12" r="2.4"/><circle cx="15" cy="18" r="2.4"/></g>');
// mic.fill
const MIC = icon('<rect x="8.2" y="2" width="7.6" height="12.4" rx="3.8" fill="currentColor"/><path d="M5 11.2a7 7 0 0 0 14 0M12 18.4V22M8.6 22h6.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>');

let styles = null;
function reviewSoundStyles() {
    return styles ||= soundStyles().then(() => new Promise((resolve) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL("./review-sound.css", import.meta.url).href;
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", () => { styles = null; link.remove(); resolve(); }, { once: true });
        document.head.append(link);
    }));
}

/**
 * The made copy's picture: a little over the clip's own rate, as it is
 * recorded a second time, and never more than one upload takes.
 */
export function copyBitRate({ bytes, seconds, maxBytes }) {
    const room = (maxBytes * 8 * 0.85) / seconds - 128_000;
    return Math.round(Math.min(7_000_000, room, Math.max(2_500_000, ((bytes * 8) / seconds) * 1.25)));
}

/** SoundWaveformShape.downsample over the part that plays: the loudest of each of `count` slices. */
export function partPeaks({ peaks, duration, startSeconds, lengthSeconds }, count = TILE_BARS) {
    if (!peaks?.length || !(duration > 0)) return [];
    const from = Math.min(peaks.length - 1, Math.floor((startSeconds / duration) * peaks.length));
    const to = Math.max(from + 1, Math.min(peaks.length, Math.floor(((startSeconds + lengthSeconds) / duration) * peaks.length)));
    const part = peaks.slice(from, to);
    if (part.length <= count) return part;
    return Array.from({ length: count }, (_, index) => {
        const first = Math.floor((index * part.length) / count);
        return Math.max(...part.slice(first, Math.max(first + 1, Math.floor(((index + 1) * part.length) / count))));
    });
}

/**
 * The sound tool, tapped. `media` is the clip under review (chat/media.js
 * prepareChatMedia, or a copy this made). Resolves the clip to review from
 * now on, or null when nothing changed.
 */
export async function editReviewSound(media, { api, userId, config, haptic = () => {} }) {
    const original = media.withoutSound || media;
    await reviewSoundStyles();
    let draft = null;
    if (media.sound) {
        const choice = await openOptions(media.sound);
        if (choice === "remove") { haptic("light"); return original; }
        if (!choice) return null;
        if (choice === "edit") draft = reopenSound(media.sound);
    }
    const reopened = draft?.playURL;
    const sounds = createSounds({ api: createPostAPI({ getAPI: () => api, getUserId: () => userId, getConfig: () => config }), userId });
    let source = null;
    const clip = () => source ||= openSource(original.file, { seconds: original.durationMs ? original.durationMs / 1000 : null })
        .catch(() => { source = null; return null; });
    void clip();
    try {
        let message = "";
        for (;;) {
            if (!draft) {
                const sound = await sounds.choose({ lists: forYouAllowed(config), message });
                if (!sound) return null;
                draft = { ...sound, pick: { source: "picker" }, balance: 1 };
            }
            const opened = await clip();
            if (!opened) { draft = null; message = CLIP_UNREADABLE; continue; }
            const done = await openEditor({ clip: opened, draft, original, config });
            if (done !== "change") {
                if (done) haptic("success");
                return done;
            }
            draft = null;
            message = "";
        }
    } finally {
        sounds.close();
        if (reopened) URL.revokeObjectURL(reopened);
        void source?.then((opened) => opened?.release());
    }
}

// ---- the options for a sound already on (CaptureSoundOptionsCard) ---------------------------
function openOptions(sound) {
    const bars = partPeaks(sound);
    const step = 72 / (bars.length || 1);
    const wave = bars.length ? bars.map((peak, index) => {
        const height = Math.max(2, peak * 32);
        return `<rect x="${(index * step + step * 0.2).toFixed(2)}" y="${(16 - height / 2).toFixed(2)}" width="${(step * 0.6).toFixed(2)}" height="${height.toFixed(2)}" rx="${(step * 0.3).toFixed(2)}"/>`;
    }).join("") : '<rect y="15" width="72" height="2" rx="1"/>';
    const row = (choice, glyph, title, detail) => `<button type="button" data-sound-option="${choice}"${choice === "remove" ? ' class="is-destructive"' : ""}><i>${glyph}</i><span><strong>${title}</strong><small>${detail}</small></span></button>`;
    return openPostSheet({
        className: "review-sound-options", label: "Sound options",
        html: `<div class="review-sound-card"><span class="review-sound-grabber" aria-hidden="true"></span>
            <div class="review-sound-summary"><svg viewBox="0 0 72 32" aria-hidden="true">${wave}</svg><div><strong>${windowTimes({ start: sound.startSeconds, end: sound.startSeconds + sound.lengthSeconds })}</strong>
                <small>Sound ${percent(soundVolume(sound.balance))} · My audio ${percent(clipVolume(sound.balance))}</small></div></div>
            ${row("edit", SLIDERS, "Edit sound", "Pick another part, or change the volume")}
            ${row("change", EDITOR_ICONS.musicList, "Change sound", "Choose another sound")}
            ${row("remove", POST_ICONS.trash, "Remove sound", "Go back to your own audio")}</div>`,
        onReady: ({ dialog, done }) => {
            dialog.addEventListener("click", (event) => {
                const choice = event.target.closest("[data-sound-option]")?.dataset.soundOption;
                if (choice) done(choice);
            });
            // Dragged down, it goes away.
            let from = null;
            dialog.addEventListener("pointerdown", (event) => { from = event.clientY; });
            dialog.addEventListener("pointerup", (event) => { if (from !== null && event.clientY - from > DISMISS_DRAG) done(null); from = null; });
        },
    });
}

// ---- the editor (CaptureSoundSheet's cut page) ----------------------------------------------
/** Resolves the clip with the sound in it, "change" for the picker, or null when it was closed. */
async function openEditor({ clip, draft, original, config }) {
    const part = new SoundWindow({ sound: draft.duration, clip: clip.seconds, start: draft.startSeconds, length: draft.lengthSeconds });
    Object.assign(draft, { startSeconds: part.start, lengthSeconds: part.length });
    const clips = [{ id: clip.id, source: clip.id, from: 0, to: clip.seconds, trimStart: 0, trimEnd: clip.seconds, speed: 1, muted: false, library: false }];
    const sources = new Map([[clip.id, clip]]);
    // Through a graph: an iPhone's browser can't turn one element down. Heard with its mute switch on, as in the app.
    const audio = new AudioContext();
    if (navigator.audioSession) navigator.audioSession.type = "playback";
    let player = null;
    let paused = false;
    let making = null;
    let strip = null;
    let closed = false;

    const result = await openPostSheet({
        className: "review-sound", label: "Sound",
        html: `<header><button type="button" class="review-sound-close" data-sound-close aria-label="Cancel">${POST_ICONS.close}</button><strong>Sound</strong><button type="button" class="review-sound-done" data-sound-done aria-label="Done">${POST_ICONS.check}</button></header>
            <div class="review-sound-stage"><button type="button" class="review-sound-clip" data-sound-clip aria-label="Your clip with the sound"><span data-sound-videos></span><i hidden>${POST_ICONS.play}</i></button></div>
            <section>
                <div class="review-sound-head"><p><strong data-sound-times></strong><small data-sound-length></small></p><button type="button" data-sound-change>${EDITOR_ICONS.musicList}<span>Change</span></button></div>
                <div class="fy-snd-strip" data-sound-strip></div>
                <p class="review-sound-hint">${part.sound > part.clip ? "Drag the sound to pick the part you want" : "The whole sound plays once"}</p>
                <p class="review-sound-error" data-sound-error role="alert" hidden></p>
                <div class="review-sound-levels"><span data-sound-mine aria-hidden="true">${MIC}<small>My audio</small><b></b></span><input type="range" min="0" max="100" step="1" aria-label="Volume" data-sound-balance><span data-sound-level aria-hidden="true">${POST_ICONS.music}<small>Sound</small><b></b></span></div>
            </section>
            <div class="review-sound-working" role="status" data-sound-working hidden></div>`,
        onReady: ({ dialog, done }) => {
            const $ = (name) => dialog.querySelector(`[data-sound-${name}]`);

            // ---- the preview: the clip and the sound from the clip's start, again and again ----
            function setPaused(next) {
                paused = next;
                $("clip").querySelector("i").hidden = !next;
                $("clip").setAttribute("aria-description", next ? "Plays it" : "Pauses it");
            }
            function openPlayer() {
                player = createClipPlayer({
                    host: $("videos"), sources,
                    connect: (element) => {
                        const volume = audio.createGain();
                        audio.createMediaElementSource(element).connect(volume).connect(audio.destination);
                        return volume;
                    },
                    onEnd: () => void play(),
                    onError: () => setPaused(true),
                });
            }
            async function play() {
                const playing = player;
                setPaused(false);
                try {
                    await playing.load({ clips, sound: draft });
                    if (paused || playing !== player) return;
                    // Some browsers hold sound back until the next tap: the clip waits for it, paused.
                    await Promise.race([audio.resume(), new Promise((resolve) => setTimeout(resolve, 600))]);
                    if (paused || playing !== player) return;
                    if (audio.state !== "running") return setPaused(true);
                    await playing.play();
                } catch (_) {
                    if (playing === player && !closed) { playing.pause(); setPaused(true); }
                }
            }

            function drawTimes(shown) {
                $("times").textContent = windowTimes(shown);
                $("length").textContent = `${clock(shown.length)} of ${clock(shown.sound)}`;
            }
            function drawLevels() {
                const mine = clipVolume(draft.balance);
                const sound = soundVolume(draft.balance);
                $("mine").querySelector("b").textContent = percent(mine);
                $("level").querySelector("b").textContent = percent(sound);
                $("mine").classList.toggle("is-off", mine === 0);
                $("level").classList.toggle("is-off", sound === 0);
                $("balance").setAttribute("aria-valuetext", `My audio ${percent(mine)}, sound ${percent(sound)}`);
            }

            /** Done: the clip played once more and recorded with the sound. */
            async function add() {
                if (making) return;
                const controller = making = new AbortController();
                player.close();
                player = null;
                $("done").disabled = true;
                $("error").hidden = true;
                $("working").hidden = false;
                $("working").innerHTML = `<div><span class="fy-spinner" aria-hidden="true"></span><strong>Adding sound…</strong><span class="fy-making-bar" aria-hidden="true"><i></i></span></div>`;
                const bar = $("working").querySelector("i");
                try {
                    const made = await exportVideo({
                        model: { clips, texts: [], recordedSeconds: clip.seconds }, sources, sound: draft,
                        canvas: document.createElement("canvas"), host: $("videos"), signal: controller.signal,
                        videoBitsPerSecond: copyBitRate({ bytes: original.file.size, seconds: clip.seconds, maxBytes: Number(config?.web_media_ingest_video_max_bytes) || 50 * 1024 * 1024 }),
                        onProgress: (share) => setRuntimeStyles(bar, { width: `${Math.round(share * 100)}%` }),
                    });
                    // Never a clip that lost its audio and got no sound for it.
                    if (!made.soundPlayed) throw new Error("silent");
                    const media = await prepareChatMedia(made.file, { durationMsHint: made.durationMs, poster: original.thumbnail, config });
                    if (controller.signal.aborted) return;
                    done({
                        ...media, thumbnail: original.thumbnail || media.thumbnail, durationMs: original.durationMs || media.durationMs,
                        sound: { ...draft, playURL: null }, withoutSound: original,
                    });
                } catch (_) {
                    if (controller.signal.aborted) return;
                    making = null;
                    $("working").hidden = true;
                    $("done").disabled = false;
                    $("error").hidden = false;
                    $("error").textContent = NOT_ADDED;
                    openPlayer();
                    if (!paused) void play();
                }
            }

            strip = createStrip($("strip"), {
                part, resizable: true,
                playhead: () => (player?.playing && player.time < part.length ? part.start + player.time : null),
                onBegin: () => player?.pause(),
                onChange: drawTimes,
                onSettle: () => {
                    Object.assign(draft, { startSeconds: part.start, lengthSeconds: part.length });
                    drawTimes(part);
                    if (!paused && !making) void play();
                },
            });
            if (draft.peaks) strip.setPeaks(draft.peaks);
            else void peaksOf(draft).then((peaks) => { draft.peaks = peaks; if (peaks && !closed) strip.setPeaks(peaks); });
            $("balance").value = String(Math.round(draft.balance * 100));
            $("balance").addEventListener("input", (event) => {
                draft.balance = Number(event.target.value) / 100;
                player?.setBalance(draft.balance);
                drawLevels();
            });
            dialog.addEventListener("click", (event) => {
                if (event.target.closest("[data-sound-close]")) return done(null);
                if (making) return;
                if (event.target.closest("[data-sound-done]")) return void add();
                if (event.target.closest("[data-sound-change]")) return done("change");
                if (!event.target.closest("[data-sound-clip]")) return;
                if (paused) void play(); else { setPaused(true); player.pause(); }
            });
            dialog.addEventListener("close", () => { closed = true; making?.abort(); }, { once: true });
            drawTimes(part);
            drawLevels();
            openPlayer();
            void play();
        },
    });
    strip.close();
    player?.close();
    void audio.close().catch(() => null);
    if (navigator.audioSession) navigator.audioSession.type = "auto";
    return result;
}
