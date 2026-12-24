// The clip editor (six7 ios Views/Feed/ForYou/ForYouClipEditorView.swift,
// ForYouTrimBar.swift, ForYouTimelineTrack.swift, ForYouEditorScrubber.swift):
// the post plays at the top, every clip trimmed, retimed and muted as set;
// under it the scrubber, the added sound's and the texts' rows, the clips in
// order with "+", then the selected clip's trim bar and tools (Split at the
// playhead, Sound, Text, Speed, Mute, Left, Right, Delete). Text is typed and
// then placed with the video alone at full size. Edits change the recorder's
// project at once; Next makes and posts what plays here.

import { uiIcon } from "../ui-icons-more.js";
import {
    MINIMUM_CLIP, SPEEDS, TEXT_MIN_SHOW, TRIMMED_NOTE, clipSeconds, clock, clockTenths, newText, speedTitle,
} from "./post-editor-model.js";
import { createFrames } from "./post-editor-sources.js";
import { createClipPlayer } from "./post-editor-player.js";
import { EDITOR_ICONS, editorStyles } from "./post-editor-style.js";
import { createTextLayer, openTextEntry } from "./post-text.js";
import { POST_ICONS } from "./post-icons.js";
import { actionSheet } from "./post-sheets.js";
import { confirmSheet } from "../ui-dialogs.js";
import { esc } from "./view.js";

const haptic = (kind) => window.ValidPreferences?.haptic?.(kind);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * @param {object} flow the posting flow (post.js)
 * @param {object} options `project` (post-project.js); `onBack()` to the
 *   camera; `onNext()`; `onSaveDraft()` resolves the line to show when it
 *   couldn't be saved; `importVideos(files)` adds clips and resolves
 *   `{ message, trimmed }`; `focus`: an upload trimmed to fit; `message`.
 */
export function createClipEditor(flow, { project, onBack, onNext, onSaveDraft, importVideos, focus = null, message: opening = null }) {
    const { model } = project;
    let root = null;
    let player = null;
    let texts = null;
    let entry = null;
    const frames = createFrames();
    let selected = focus || model.clips[0]?.id || null;
    let trimNote = focus;
    let message = opening;
    let playing = true;
    let playhead = 0;
    let busy = false;
    let preparing = true;
    let failed = false;
    // The text whose time is being set; the added sound's row selected.
    let timingId = null;
    let soundSelected = false;
    // The full-screen text stage (ForYouTextStage): { placing, isNew }.
    let stage = null;
    let editing = null;
    let rebuild = 0;
    let loads = 0;

    const $ = (name) => root?.querySelector(`[data-fy-ed-${name}]`);
    const clip = () => model.clips[model.index(selected)] || null;
    const canSound = () => Boolean(flow.sounds);

    function markup() {
        return `<div class="fy-ed" data-fy-ed>
            <div class="fy-ed-top" data-fy-ed-top>
                <div><button type="button" class="fy-ed-back" data-fy-ed-back aria-label="Back to camera">${POST_ICONS.back}</button><span data-fy-ed-length></span></div>
                <button type="button" class="fy-ed-save" data-haptic="manual" data-fy-ed-save>${POST_ICONS.save}<span>Save draft</span></button>
                <button type="button" class="fy-ed-done" data-fy-ed-next>Next</button>
            </div>
            <div class="fy-ed-preview"><div class="fy-ed-stage" data-fy-ed-stage>
                <button type="button" class="fy-ed-play" data-fy-ed-play></button>
                <div class="fy-ed-videos" data-fy-ed-videos></div>
                <span class="fy-ed-paused" data-fy-ed-paused hidden>${POST_ICONS.play}</span>
                <span class="fy-ed-time" data-fy-ed-time aria-hidden="true"></span>
                <div class="fy-ed-texts" data-fy-ed-texts></div>
                <button type="button" class="fy-ed-message" data-fy-ed-message hidden></button>
                <div class="fy-ed-state" data-fy-ed-preparing hidden><span class="fy-spinner is-small" aria-hidden="true"></span><span>Preparing preview…</span></div>
                <div class="fy-ed-state is-failed" data-fy-ed-failed role="alert" hidden><p>Couldn't prepare this preview. Your clips are still here.</p><button type="button" data-fy-ed-again>Try again</button></div>
            </div></div>
            <div class="fy-ed-stagebar" data-fy-ed-stagebar hidden>
                <button type="button" data-fy-ed-stage-add aria-label="Add text">${POST_ICONS.text}</button>
                <span>Drag, pinch or turn the text</span>
                <button type="button" class="fy-ed-done" data-fy-ed-stage-done>Done</button>
            </div>
            <div class="fy-ed-controls" data-fy-ed-controls>
                <div class="fy-ed-scrub">
                    <div class="fy-ed-times" aria-hidden="true"><span>0:00</span><span data-fy-ed-now></span><span data-fy-ed-total></span></div>
                    <div class="fy-ed-scrubber" data-fy-ed-scrubber role="slider" tabindex="0" aria-label="Timeline" aria-valuemin="0"><div data-fy-ed-scrub-clips></div><i data-fy-ed-line></i></div>
                </div>
                <div class="fy-ed-tracks" data-fy-ed-tracks></div>
                <div class="fy-ed-clips" data-fy-ed-clips></div>
                <div class="fy-ed-panel" data-fy-ed-panel></div>
            </div>
            <div class="fy-ed-busy" data-fy-ed-busy role="status" hidden><span class="fy-spinner" aria-hidden="true"></span><span>Adding videos…</span></div>
            <input type="file" accept="video/*" multiple hidden data-fy-ed-file>
        </div>`;
    }

    // ---- drawing ------------------------------------------------------------------------
    const strip = (item, count) => {
        const made = frames.of(item);
        return made.length ? Array.from({ length: count }, (_, slot) => `<img src="${made[Math.floor((made.length * slot) / count)]}" alt="" draggable="false">`).join("") : "";
    };

    function renderTop() {
        $("length").textContent = `${clock(model.recordedSeconds)} of ${Math.floor(model.limitSeconds)}s`;
        $("next").disabled = busy || preparing || model.recordedSeconds < 1;
        $("save").disabled = busy;
    }

    function renderScrubber() {
        const total = model.recordedSeconds;
        const host = $("scrub-clips");
        host.innerHTML = model.clips.map((item) => `<span data-seconds="${clipSeconds(item)}">${strip(item, Math.max(1, Math.min(10, Math.ceil(clipSeconds(item) / Math.max(total, 0.001) * 9))))}</span>`).join("");
        for (const part of host.children) part.style.flexGrow = part.dataset.seconds;
        $("total").textContent = clockTenths(total);
        $("scrubber").setAttribute("aria-valuemax", String(Math.round(total * 10) / 10));
        renderPlayhead();
    }

    function renderPlayhead() {
        if (!root) return;
        const total = model.recordedSeconds;
        const label = clockTenths(playhead);
        $("line").style.left = `${total > 0 ? clamp(playhead / total, 0, 1) * 100 : 0}%`;
        $("now").textContent = label;
        $("time").textContent = label;
        const slider = $("scrubber");
        slider.setAttribute("aria-valuenow", String(Math.round(playhead * 10) / 10));
        slider.setAttribute("aria-valuetext", `${label} of ${clockTenths(total)}`);
        const starts = model.starts;
        for (const [index, tile] of root.querySelectorAll("[data-fy-ed-clip]").entries()) {
            tile.classList.toggle("is-playing", playhead >= starts[index] && playhead < (starts[index + 1] ?? total + 1));
        }
        renderTexts();
    }

    function renderTexts() {
        texts?.render({ texts: model.texts, playhead, hiddenId: editing, timingId: stage ? null : timingId, placingId: stage?.placing });
    }

    function renderClips() {
        const host = $("clips");
        const at = host.scrollLeft;
        host.innerHTML = model.clips.map((item) => `<button type="button" class="fy-ed-clip${item.id === selected ? " is-on" : ""}" data-fy-ed-clip="${item.id}" data-width="${clamp(clipSeconds(item) * 14, 56, 140)}" aria-pressed="${item.id === selected}" aria-label="Clip, ${clock(clipSeconds(item))}">
                ${strip(item, 1)}<span>${item.muted ? EDITOR_ICONS.speakerOff : ""}${item.speed === 1 ? "" : `<b>${speedTitle(item.speed)}</b>`}${clock(clipSeconds(item))}</span></button>`).join("")
            + `<button type="button" class="fy-ed-add" data-fy-ed-add aria-label="Add videos" ${model.remainingSeconds < MINIMUM_CLIP ? "disabled" : ""}>${POST_ICONS.plus}</button>`;
        for (const tile of host.querySelectorAll("[data-width]")) tile.style.width = `${tile.dataset.width}px`;
        host.scrollLeft = at;
    }
    /** New strip pictures only: the buttons and handles stay, so a tap on one or its focus isn't lost. */
    function renderFrames() {
        if (!root) return;
        renderScrubber();
        for (const [index, tile] of root.querySelectorAll("[data-fy-ed-clip]").entries()) {
            if (model.clips[index] && !tile.querySelector("img")) tile.insertAdjacentHTML("afterbegin", strip(model.clips[index], 1));
        }
        const item = clip();
        const bar = $("trim")?.querySelector(".fy-ed-trim-frames");
        if (item && bar) bar.innerHTML = strip(item, Math.max(4, frames.of(item).length));
    }
    function centerClip() {
        const host = $("clips");
        const tile = host?.querySelector(".is-on");
        if (tile) host.scrollTo({ left: tile.offsetLeft - (host.clientWidth - tile.offsetWidth) / 2, behavior: "smooth" });
    }

    // The added sound's part of the timeline (its row's limits too).
    function soundSpan() {
        const { sound } = project;
        const total = Math.max(0.001, model.recordedSeconds);
        const start = Math.min(total, sound.timelineStart || 0);
        const available = Math.max(0, sound.duration - sound.startSeconds);
        const end = Math.min(total, start + Math.min(available, sound.lengthSeconds ?? available));
        return { total, start, end, minimumStart: Math.max(0, start - sound.startSeconds), maximumEnd: Math.min(total, start + available), minimumLength: Math.min(0.3, Math.max(0, end - start)) };
    }
    function textSpan(text) {
        const total = Math.max(0.001, model.recordedSeconds);
        const start = clamp(text.start, 0, total);
        return { total, start, end: Math.min(total, Math.max(start, text.end ?? total)), minimumStart: 0, maximumEnd: total, minimumLength: Math.min(TEXT_MIN_SHOW, total) };
    }
    const track = (id, title, icon, kind, on) => `<div class="fy-ed-track is-${kind}${on ? " is-on" : ""}" data-fy-ed-track="${id}">
        <button type="button" data-fy-ed-track-open aria-label="${esc(title)}" aria-pressed="${on}" title="${on ? "Drag the ends to change duration" : "Select to change duration"}">${icon}<span>${esc(title)}</span></button>
        ${on ? ["Start", "End"].map((end) => `<i class="fy-ed-track-end" data-fy-ed-track-end="${end}" role="slider" tabindex="0" aria-label="${end} of ${esc(title)}"></i>`).join("") : ""}</div>`;

    function spanOf(id) { return id === "sound" ? soundSpan() : textSpan(model.texts.find((text) => text.id === id)); }
    function placeTrack(row, span) {
        const from = (span.start / span.total) * 100;
        const to = (span.end / span.total) * 100;
        const bar = row.querySelector("button");
        bar.style.left = `${from}%`;
        bar.style.width = `${Math.max(0.5, to - from)}%`;
        for (const end of row.querySelectorAll("[data-fy-ed-track-end]")) {
            const start = end.dataset.fyEdTrackEnd === "Start";
            end.style.left = `clamp(15px, ${start ? from : to}%, calc(100% - 15px))`;
            end.setAttribute("aria-valuemin", "0");
            end.setAttribute("aria-valuemax", String(Math.round(span.total * 10) / 10));
            end.setAttribute("aria-valuenow", String(Math.round((start ? span.start : span.end) * 10) / 10));
            end.setAttribute("aria-valuetext", clockTenths(start ? span.start : span.end));
        }
    }

    function renderTracks() {
        const host = $("tracks");
        const { sound } = project;
        host.innerHTML = (sound ? track("sound", sound.title, POST_ICONS.music, "sound", soundSelected)
            : canSound() ? `<button type="button" class="fy-ed-add-sound" data-fy-ed-sound>${POST_ICONS.music}<span>Add sound</span></button>` : "")
            + (model.texts.length ? `<div class="fy-ed-text-tracks">${model.texts.map((text) => track(text.id, text.text, POST_ICONS.text, "text", timingId === text.id)).join("")}</div>` : "");
        for (const row of host.querySelectorAll("[data-fy-ed-track]")) placeTrack(row, spanOf(row.dataset.fyEdTrack));
    }

    const tool = (id, title, icon, enabled = true, extra = "") => `<button type="button" class="fy-ed-tool" data-fy-ed-tool="${id}" ${enabled ? "" : "disabled"} ${extra}>${icon}<span>${title}</span></button>`;

    function renderPanel() {
        const host = $("panel");
        const timing = model.texts.find((text) => text.id === timingId);
        const item = clip();
        if (timing || (soundSelected && project.sound)) {
            host.innerHTML = `<div class="fy-ed-selected"><p>${timing ? "Text" : "Sound"} selected · Drag its ends to adjust</p>
                <div><button type="button" data-fy-ed-track-edit>Edit</button>${timing ? `<button type="button" data-fy-ed-track-all>All video</button>` : ""}<span></span><button type="button" data-fy-ed-track-done>Done</button></div></div>`;
        } else if (item) {
            const at = model.index(item.id);
            const scroll = host.querySelector(".fy-ed-tools")?.scrollLeft || 0;
            const focused = host.contains(document.activeElement) ? document.activeElement.dataset.fyEdTool : null;
            host.innerHTML = `${trimNote === item.id ? `<p class="fy-ed-note">${EDITOR_ICONS.scissors}<span>${TRIMMED_NOTE}</span></p>` : ""}
                <div class="fy-ed-trim" data-fy-ed-trim><div class="fy-ed-trim-frames">${strip(item, Math.max(4, frames.of(item).length))}</div><i class="fy-ed-trim-off is-start"></i><i class="fy-ed-trim-off is-end"></i><i class="fy-ed-trim-kept"></i>
                    <b data-fy-ed-grip="start" role="slider" tabindex="0" aria-label="Trim start"></b><b data-fy-ed-grip="end" role="slider" tabindex="0" aria-label="Trim end"></b></div>
                <p class="fy-ed-trim-length" data-fy-ed-trim-length></p>
                <div class="fy-ed-tools" role="toolbar" aria-label="Clip tools">
                    ${tool("split", "Split", EDITOR_ICONS.scissors)}
                    ${canSound() ? tool("sound", "Sound", POST_ICONS.music) : ""}
                    ${tool("text", "Text", POST_ICONS.text, model.texts.length > 0 || model.canAddText, model.texts.length ? 'aria-label="Text and timing" aria-haspopup="dialog"' : "")}
                    ${tool("speed", speedTitle(item.speed), EDITOR_ICONS.speed, true, `aria-label="Speed, ${speedTitle(item.speed)}" aria-haspopup="dialog"`)}
                    ${tool("mute", item.muted ? "Unmute" : "Mute", item.muted ? EDITOR_ICONS.speakerOff : EDITOR_ICONS.speaker)}
                    ${tool("left", "Left", EDITOR_ICONS.left, at > 0)}
                    ${tool("right", "Right", EDITOR_ICONS.right, at < model.clips.length - 1)}
                    ${tool("delete", "Delete", POST_ICONS.trash)}
                </div>`;
            host.querySelector(".fy-ed-tools").scrollLeft = scroll;
            if (focused) host.querySelector(`[data-fy-ed-tool="${focused}"]`)?.focus({ preventScroll: true });
            placeTrim(item, item.trimStart, item.trimEnd);
        } else {
            host.innerHTML = `<p class="fy-ed-empty">Tap a clip to trim, split or move it</p>`;
        }
    }
    function placeTrim(item, start, end) {
        const bar = $("trim");
        if (!bar) return;
        const total = Math.max(item.to - item.from, 0.1);
        bar.style.setProperty("--fy-from", (start - item.from) / total);
        bar.style.setProperty("--fy-to", (end - item.from) / total);
        $("trim-length").textContent = `${clock(end - start)} of this clip`;
        for (const grip of bar.querySelectorAll("[data-fy-ed-grip]")) {
            const value = (grip.dataset.fyEdGrip === "start" ? start : end) - item.from;
            grip.setAttribute("aria-valuemin", "0");
            grip.setAttribute("aria-valuemax", String(Math.round(total * 10) / 10));
            grip.setAttribute("aria-valuenow", String(Math.round(value * 10) / 10));
            grip.setAttribute("aria-valuetext", clockTenths(value));
        }
    }

    function renderState() {
        if (!root) return;
        const play = $("play");
        play.setAttribute("aria-label", playing ? "Pause" : "Play");
        play.disabled = preparing || failed;
        $("paused").hidden = playing || Boolean(timingId) || Boolean(stage) || preparing || failed;
        $("time").hidden = Boolean(stage);
        $("preparing").hidden = !preparing;
        $("failed").hidden = !failed;
        const line = $("message");
        line.hidden = !message || Boolean(stage);
        line.textContent = message || "";
        root.classList.toggle("is-stage", Boolean(stage));
        root.classList.toggle("is-typing", Boolean(editing));
        $("stagebar").hidden = !stage || Boolean(editing);
        $("stage-add").disabled = !model.canAddText;
        $("busy").hidden = !busy;
        $("controls").inert = busy;
        renderTop();
    }
    function render() {
        if (!root) return;
        renderScrubber();
        renderTracks();
        renderClips();
        renderPanel();
        renderState();
    }
    function say(text) { message = text; renderState(); }

    // ---- playing ------------------------------------------------------------------------
    /** The preview made again with the clips and the sound as they are now, from where it was. */
    function reload(delay = 0) {
        clearTimeout(rebuild);
        const mark = (loads += 1);
        rebuild = setTimeout(async () => {
            if (!root || !model.clips.length) return;
            failed = false;
            try {
                await player.load({ clips: model.clips, sound: project.sound, at: playhead });
                if (mark !== loads || !root) return;
                preparing = false;
                playhead = player.time;
                renderState();
                renderPlayhead();
                if (playing) await player.play();
            } catch (error) {
                if (mark !== loads || !root) return;
                preparing = false;
                // A browser that wants a tap first isn't a broken clip.
                if (error?.name === "NotAllowedError") { playing = false; return renderState(); }
                failed = true;
                renderState();
            }
        }, delay);
    }
    function pause() { playing = false; player?.pause(); renderState(); }
    async function play() {
        playing = true;
        renderState();
        try { await player.play(); } catch (_) { playing = false; renderState(); }
    }
    function seek(seconds) {
        playhead = clamp(seconds, 0, model.recordedSeconds);
        renderPlayhead();
        void player.seek(playhead).catch(() => null);
    }
    /** After a change to the clips: everything drawn and played again. */
    function changed() {
        if (!clip()) selected = model.clips[0]?.id || null;
        playhead = Math.min(playhead, model.recordedSeconds);
        frames.request(model.clips, project.sources, renderFrames);
        player.pause();
        render();
        reload(250);
    }

    // ---- texts --------------------------------------------------------------------------
    function editText(text) {
        pause();
        stage ||= { placing: null, isNew: false };
        editing = text.id;
        renderState();
        renderTexts();
        const isNew = !model.texts.some((item) => item.id === text.id);
        entry = openTextEntry(root, text, {
            onDone: (draft) => {
                entry = null;
                editing = null;
                const saved = model.saveText(draft);
                // Kept: it stays on the full-screen video to be moved; nothing left to place, back to the editor.
                if (saved) stage = { placing: draft.id, isNew: isNew || (stage?.placing === draft.id && stage.isNew) };
                else if (!stage?.placing || stage.placing === draft.id) stage = null;
                render();
                renderTexts();
            },
            onTiming: (draft) => {
                entry = null;
                editing = null;
                stage = null;
                if (model.saveText(draft)) openTiming(draft); else render();
            },
        });
    }
    function openTiming(text) {
        stage = null;
        timingId = text.id;
        soundSelected = false;
        pause();
        render();
        renderTexts();
    }
    function closeStage() {
        const added = stage?.isNew ? model.texts.find((text) => text.id === stage.placing) : null;
        stage = null;
        if (added) return openTiming(added);
        render();
        renderTexts();
    }
    async function textTool() {
        if (!model.texts.length) return editText(newText());
        const picked = await actionSheet({
            title: "Text", actions: [
                ...(model.canAddText ? [{ label: "Add text", value: { add: true }, icon: POST_ICONS.plus }] : []),
                ...model.texts.map((text) => ({ label: [...text.text].slice(0, 35).join(""), value: { id: text.id } })),
            ],
        });
        if (!picked || !root) return;
        if (picked.add) return editText(newText());
        const text = model.texts.find((item) => item.id === picked.id);
        const what = await actionSheet({ title: [...text.text].slice(0, 35).join(""), actions: [{ label: "Edit text", value: "edit", icon: POST_ICONS.pencil }, { label: "Set timing", value: "timing", icon: uiIcon("clock") }] });
        if (!root) return;
        if (what === "edit") editText(text);
        if (what === "timing") openTiming(text);
    }

    // ---- the sound ----------------------------------------------------------------------
    async function openSound() {
        pause();
        const before = project.sound;
        await flow.sounds.edit(project, { editingVideo: true, recordingSeconds: model.recordedSeconds });
        if (!root) return;
        // A short sound may end before the video does: it never shortens the timeline.
        model.soundRemaining = null;
        if (before && !project.sound) { model.keepsSilent = true; soundSelected = false; }
        if (project.sound) model.keepsSilent = false;
        // Heard at once, from where it starts.
        if (project.sound) playhead = Math.min(project.sound.timelineStart || 0, Math.max(0, model.recordedSeconds - 0.05));
        playing = true;
        render();
        reload();
    }

    // ---- tools --------------------------------------------------------------------------
    async function onTool(id) {
        const item = clip();
        if (!item) return;
        haptic("light");
        if (id === "split") {
            pause();
            const at = model.index(item.id);
            const second = model.split(item.id, item.trimStart + (playhead - model.starts[at]) * item.speed);
            if (!second) return say("Move the playhead inside this clip to split it.");
            message = null;
            selected = second.id;
            changed();
            return centerClip();
        }
        if (id === "sound") return void openSound();
        if (id === "text") return void textTool();
        if (id === "speed") {
            const speed = await actionSheet({ title: "Speed", actions: SPEEDS.map((value) => ({ label: speedTitle(value), value, role: value === item.speed ? "primary" : undefined })) });
            if (!speed || !root) return;
            if (!model.setSpeed(item.id, speed)) return say(`Trim this clip first to fit the video limit at ${speedTitle(speed)}.`);
            message = null;
            return changed();
        }
        if (id === "mute") {
            model.setMuted(item.id, !item.muted);
            if (project.sound) message = "Your selected sound replaces the clip audio in the post.";
            return changed();
        }
        if (id === "left" || id === "right") { model.move(item.id, id === "left" ? -1 : 1); changed(); return centerClip(); }
        if (id === "delete") {
            const ok = await confirmSheet({ title: "Delete this clip?", message: "This removes the clip from your video.", confirmLabel: "Delete clip", cancelLabel: "Keep clip", destructive: true });
            if (!ok || !root) return;
            model.remove(item.id);
            project.freeUnused();
            if (!model.clips.length) return onBack();
            changed();
        }
    }

    async function addVideos(files) {
        if (busy || !files.length) return;
        busy = true;
        pause();
        renderState();
        const added = await importVideos(files);
        busy = false;
        if (!root) return;
        message = added.message;
        if (added.trimmed) { selected = added.trimmed; trimNote = added.trimmed; }
        playing = true;
        changed();
    }

    // ---- drags: the scrubber, the trim bar, a row's ends ----------------------------------
    let drag = null;
    function clipUnder(seconds) {
        const at = model.locate(seconds);
        if (at) selected = at.clip.id;
    }
    function dragStart(event) {
        const scrubber = event.target.closest("[data-fy-ed-scrubber]");
        const grip = event.target.closest("[data-fy-ed-grip]");
        const end = event.target.closest("[data-fy-ed-track-end]");
        if (!scrubber && !grip && !end) return;
        event.preventDefault();
        pause();
        if (scrubber) {
            drag = { kind: "scrub", element: scrubber, last: model.locate(playhead)?.index };
        } else if (grip) {
            const item = clip();
            const bar = $("trim");
            drag = { kind: "trim", element: grip, item, side: grip.dataset.fyEdGrip, x: event.clientX, width: bar.clientWidth - 32, start: item.trimStart, end: item.trimEnd };
        } else {
            const row = end.closest("[data-fy-ed-track]");
            drag = { kind: "track", element: end, row, id: row.dataset.fyEdTrack, side: end.dataset.fyEdTrackEnd, x: event.clientX, width: row.clientWidth, span: spanOf(row.dataset.fyEdTrack) };
            drag.now = { ...drag.span };
        }
        drag.pointerId = event.pointerId;
        drag.element.setPointerCapture(event.pointerId);
        dragMove(event);
    }
    function dragMove(event) {
        if (!drag || event.pointerId !== drag.pointerId) return;
        if (drag.kind === "scrub") {
            const box = drag.element.getBoundingClientRect();
            const seconds = clamp((event.clientX - box.left) / Math.max(1, box.width), 0, 1) * model.recordedSeconds;
            const index = model.locate(seconds)?.index;
            if (index !== drag.last) haptic("selection");
            drag.last = index;
            seek(seconds);
        } else if (drag.kind === "trim") {
            const { item } = drag;
            const seconds = ((event.clientX - drag.x) / Math.max(1, drag.width)) * (item.to - item.from);
            if (drag.side === "start") drag.start = clamp(item.trimStart + seconds, item.from, drag.end - MINIMUM_CLIP);
            else drag.end = clamp(item.trimEnd + seconds, drag.start + MINIMUM_CLIP, item.to);
            placeTrim(item, drag.start, drag.end);
        } else {
            moveEnd(drag, ((event.clientX - drag.x) / Math.max(1, drag.width)) * drag.span.total);
            placeTrack(drag.row, drag.now);
            seek(drag.side === "Start" ? drag.now.start : Math.max(0, drag.now.end - 0.05));
        }
    }
    function moveEnd(state, change) {
        const { span, now } = state;
        if (state.side === "Start") now.start = Math.max(0, Math.min(Math.max(span.minimumStart, span.start + change), now.end - span.minimumLength));
        else now.end = Math.min(span.total, Math.max(Math.min(span.maximumEnd, span.end + change), now.start + span.minimumLength));
    }
    function dragEnd(event) {
        if (!drag || event.pointerId !== drag.pointerId) return;
        const state = drag;
        drag = null;
        if (state.kind === "scrub") { clipUnder(playhead); renderClips(); renderPanel(); renderPlayhead(); centerClip(); return; }
        if (state.kind === "trim") return commitTrim(state.item, state.start, state.end);
        commitTrack(state.id, state.span, state.now);
    }
    function commitTrim(item, start, end) {
        if (Math.abs(start - item.trimStart) < 1e-6 && Math.abs(end - item.trimEnd) < 1e-6) return;
        trimNote = null;
        model.setTrim(item.id, start, end);
        changed();
    }
    function commitTrack(id, span, now) {
        if (id === "sound") {
            const { sound } = project;
            Object.assign(sound, { startSeconds: Math.max(0, sound.startSeconds + now.start - span.start), timelineStart: now.start, lengthSeconds: Math.max(0, now.end - now.start) });
            renderTracks();
            return reload();
        }
        model.setTextTiming(id, now.start, now.end >= span.total - 0.05 ? null : now.end);
        renderTracks();
        renderTexts();
    }

    function onKey(event) {
        const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
        if (event.key === "Escape" && stage && !editing) { event.preventDefault(); return closeStage(); }
        if (!step) return;
        if (event.target.closest("[data-fy-ed-scrubber]")) {
            event.preventDefault();
            pause();
            seek(playhead + step * Math.max(0.5, model.recordedSeconds / 20));
            clipUnder(playhead);
            renderClips();
            return renderPanel();
        }
        const grip = event.target.closest("[data-fy-ed-grip]")?.dataset.fyEdGrip;
        const item = clip();
        if (grip && item) {
            event.preventDefault();
            pause();
            commitTrim(item, grip === "start" ? clamp(item.trimStart + step * 0.5, item.from, item.trimEnd - MINIMUM_CLIP) : item.trimStart,
                grip === "end" ? clamp(item.trimEnd + step * 0.5, item.trimStart + MINIMUM_CLIP, item.to) : item.trimEnd);
            return root.querySelector(`[data-fy-ed-grip="${grip}"]`)?.focus();
        }
        const end = event.target.closest("[data-fy-ed-track-end]");
        if (end) {
            event.preventDefault();
            const id = end.closest("[data-fy-ed-track]").dataset.fyEdTrack;
            const side = end.dataset.fyEdTrackEnd;
            const span = spanOf(id);
            const state = { side, span, now: { ...span } };
            moveEnd(state, step * 0.5);
            commitTrack(id, span, state.now);
            root.querySelector(`[data-fy-ed-track="${id}"] [data-fy-ed-track-end="${side}"]`)?.focus();
        }
    }

    function onClick(event) {
        const target = event.target;
        if (busy) return;
        if (target.closest("[data-fy-ed-back]")) return onBack();
        if (target.closest("[data-fy-ed-next]")) { pause(); return void onNext(); }
        if (target.closest("[data-fy-ed-save]")) {
            pause();
            busy = true;
            renderState();
            return void onSaveDraft().then((line) => { busy = false; if (root) say(line); });
        }
        if (target.closest("[data-fy-ed-message]")) return say(null);
        if (target.closest("[data-fy-ed-again]")) { preparing = true; failed = false; renderState(); return reload(); }
        if (target.closest("[data-fy-ed-play]")) return playing ? pause() : void play();
        if (target.closest("[data-fy-ed-stage-add]")) return editText(newText());
        if (target.closest("[data-fy-ed-stage-done]")) return closeStage();
        if (target.closest("[data-fy-ed-sound]")) return void openSound();
        if (target.closest("[data-fy-ed-add]")) return $("file").click();
        const row = target.closest("[data-fy-ed-track-open]")?.closest("[data-fy-ed-track]").dataset.fyEdTrack;
        if (row === "sound") { pause(); timingId = null; soundSelected = true; render(); return renderTexts(); }
        if (row) return openTiming(model.texts.find((text) => text.id === row));
        const timing = model.texts.find((text) => text.id === timingId);
        if (target.closest("[data-fy-ed-track-edit]")) return timing ? editText(timing) : void openSound();
        if (target.closest("[data-fy-ed-track-all]")) { model.setTextTiming(timingId, 0, null); renderTracks(); return renderTexts(); }
        if (target.closest("[data-fy-ed-track-done]")) { timingId = null; soundSelected = false; render(); return renderTexts(); }
        const tile = target.closest("[data-fy-ed-clip]")?.dataset.fyEdClip;
        if (tile) {
            haptic("selection");
            selected = tile;
            seek(model.starts[model.index(tile)]);
            renderClips();
            renderPanel();
            renderPlayhead();
            return centerClip();
        }
        const id = target.closest("[data-fy-ed-tool]")?.dataset.fyEdTool;
        if (id) void onTool(id);
    }

    return {
        async enter(screen) {
            await editorStyles();
            screen.innerHTML = markup();
            root = screen.querySelector("[data-fy-ed]");
            player = createClipPlayer({
                host: $("videos"), sources: project.sources,
                onTime: (seconds) => { playhead = seconds; renderPlayhead(); },
                // It loops, as the post will.
                onEnd: () => { if (playing && root) void player.seek(0).then(() => (playing && root ? player.play() : null)).catch(() => null); },
                onError: () => { failed = true; playing = false; renderState(); },
            });
            texts = createTextLayer($("texts"), {
                onSave: (text) => { model.saveText(text); renderTexts(); },
                onRemove: (id) => {
                    model.removeText(id);
                    if (timingId === id) timingId = null;
                    if (stage?.placing === id) stage = { placing: null, isNew: false };
                    render();
                    renderTexts();
                },
                onEdit: editText,
                onTiming: openTiming,
                // Only the video and the text are in view while fingers move it.
                onMoving: (moving) => root?.classList.toggle("is-moving-text", moving),
            });
            root.addEventListener("click", onClick);
            root.addEventListener("keydown", onKey);
            root.addEventListener("pointerdown", dragStart);
            root.addEventListener("pointermove", dragMove);
            root.addEventListener("pointerup", dragEnd);
            root.addEventListener("pointercancel", dragEnd);
            $("file").addEventListener("change", (event) => {
                const files = [...event.target.files];
                event.target.value = "";
                void addVideos(files);
            });
            frames.request(model.clips, project.sources, renderFrames);
            render();
            renderTexts();
            $("back").focus({ preventScroll: true });
            reload();
            // A silent video's random sound arrives here and plays.
            void flow.sounds?.addIfSilent(project).then((added) => { if (added && root) { render(); reload(); } });
        },
        leave() {
            clearTimeout(rebuild);
            loads += 1;
            entry?.close();
            texts?.close();
            player?.close();
            frames.close();
            root = null;
        },
    };
}
