// Review screen editing, after iOS ChatMediaCaptureView + CameraReviewEditingTools:
// swipe colour filters with a name flash, pinch/rotate/pan with centre guides,
// drawing (MediaDrawingCanvas) and caption bars (MediaCaptionLabel/Editor).
// Filters, zoom, drawings and stickers are burned into the exported photo.
// Captions travel as `media_text_overlay` like iOS, so the server can moderate
// their text and every client draws them at the same place.
import { activeMentionQuery, captionMentionMarkup, insertMention, mentionMatches, reconcileMentions, spokenCaption, validatedMentions } from "./caption-mentions.js";
import { storyShareCandidates } from "../stories/share-people.js";
import { setRuntimeStyles } from "../runtime-style.js";
import { applyReviewFilter, cycleFilterIndex, loadReviewFilters, REVIEW_FILTERS } from "./review-filters.js";
import { drawScaled } from "./photo-pipeline.js";
import { createReviewClip } from "./review-clip.js";
import { uiIcon } from "../ui-icons.js";

export const MAX_CAPTIONS = 6;
export const CAPTION_LIMIT = 160;
// StoryTags.limit: a caption's mentions become the Story's tags, at most five.
export const MENTION_LIMIT = 5;
// CaptionMentionDirectory.suggestionLimit.
const SUGGESTION_LIMIT = 12;

/** StoryTags.merged: mentioned people first, then those picked, each once, at most five. */
export function mergedStoryTags(mentioned = [], tagged = [], limit = MENTION_LIMIT) {
    const seen = new Set();
    return [...mentioned, ...tagged].map(String).filter((id) => !seen.has(id) && seen.add(id)).slice(0, Math.max(0, limit));
}
const CAPTION_MIN_Y = 0.12;
const CAPTION_MAX_Y = 0.86;
const CAPTION_DEFAULT_Y = 0.44;
const TAP_TOLERANCE = 12;
const SWIPE_MIN = 44;
const DISPLAY_MAX = 1600;
const MIN_SCALE = 0.5;
const MAX_SCALE = 6;
const SCALE_SNAP = 0.06;
const ROTATION_DEAD_ZONE = Math.PI / 180 * 8;
const ROTATION_SNAP = Math.PI / 180 * 4;
const CENTER_SNAP = 0.03;
const GUIDE_SNAP = 8;

export const DRAWING_COLORS = Object.freeze([
    ["White", "#FFFFFF"], ["Black", "#000000"], ["Red", "#FF3B30"], ["Yellow", "#FFCC00"],
    ["Green", "#34C759"], ["Blue", "#007AFF"], ["Purple", "#AF52DE"],
]);
export const BRUSH_WIDTHS = Object.freeze([4, 9, 16]);

const clampY = (value) => Math.min(CAPTION_MAX_Y, Math.max(CAPTION_MIN_Y, Number(value) || CAPTION_DEFAULT_Y));
const rotate = (x, y, angle) => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
const identity = () => ({ scale: 1, rotation: 0, cx: 0.5, cy: 0.5 });
const isIdentity = (t) => Math.abs(t.scale - 1) < 0.001 && Math.abs(t.rotation) < 0.0001 && Math.abs(t.cx - 0.5) < 0.0001 && Math.abs(t.cy - 0.5) < 0.0001;
const sameTransform = (a, b) => a.scale === b.scale && a.rotation === b.rotation && a.cx === b.cx && a.cy === b.cy;

const glyphs = {
    pencil: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 20l1.2-4.8L16 4.4a2 2 0 0 1 2.8 0l.8.8a2 2 0 0 1 0 2.8L8.8 18.8Z M14 6.5l3.5 3.5"/></svg>',
    check: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m5 12.5 4.5 4.5L19 7"/></svg>',
    undo: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 0 12"/></svg>',
    trash: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15"/></svg>',
    // speaker.slash.fill
    speakerOff: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4v-5Z" fill="currentColor" stroke="none"/><path d="m4 4 16 16"/></svg>',
    // BeamedNotesShape (CameraChrome.swift): two open heads under one beam.
    sound: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><ellipse cx="6.6" cy="17.6" rx="2.7" ry="2.1" transform="rotate(-20 6.6 17.6)"/><ellipse cx="16.6" cy="15.6" rx="2.7" ry="2.1" transform="rotate(-20 16.6 15.6)"/><path d="M9.1 16.7V6.4M19.1 14.7V4.4"/><path d="M8.15 5.4 20.05 3v2.5L8.15 7.9Z" fill="currentColor" stroke-width=".6"/></svg>',
};

// Draws the photo the way the review shows it: centre of `transform` in the
// middle of the frame, then turned and scaled about it (PhotoZoomCompositor).
export function drawTransformed(context, image, width, height, transform) {
    context.fillStyle = "#000";
    context.fillRect(0, 0, width, height);
    context.save();
    context.imageSmoothingQuality = "high";
    if (!isIdentity(transform)) {
        context.translate(width / 2, height / 2);
        context.rotate(transform.rotation);
        context.scale(transform.scale, transform.scale);
        context.translate(-transform.cx * width, -transform.cy * height);
    }
    context.drawImage(image, 0, 0, width, height);
    context.restore();
}

export function drawStrokes(context, strokes, width, height) {
    context.save();
    context.lineCap = "round";
    context.lineJoin = "round";
    for (const stroke of strokes) {
        if (!stroke.points.length) continue;
        context.strokeStyle = stroke.color;
        context.lineWidth = stroke.width * width;
        context.beginPath();
        const [firstX, firstY] = stroke.points[0];
        context.moveTo(firstX * width, firstY * height);
        if (stroke.points.length === 1) context.lineTo(firstX * width + 0.01, firstY * height);
        for (const [x, y] of stroke.points.slice(1)) context.lineTo(x * width, y * height);
        context.stroke();
    }
    context.restore();
}

const escapeMentionHTML = (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

export function createReviewEditor({ preview, toolColumn, drawTools, api, haptic, showToast, isBusy = () => false, onChange = () => {} }) {
    const stage = document.createElement("div");
    stage.className = "review-stage";
    stage.dataset.reviewStage = "";
    stage.innerHTML = `<canvas class="review-photo" role="img" aria-label="Photo preview" tabindex="0"></canvas><canvas class="review-drawing" aria-hidden="true"></canvas><div class="review-guides" aria-hidden="true"><i class="review-guide-v" hidden></i><i class="review-guide-h" hidden></i></div><div class="review-captions"></div><div class="review-mention-strip" role="listbox" aria-label="Mention someone" hidden></div><p class="review-filter-name" aria-hidden="true"></p><p class="visually-hidden review-filter-status" aria-live="polite"></p>`;
    // A clip's chips and its pause (CaptureReviewSurface's overlay): on the preview, as a wide clip's own frame is lower.
    const clipLayer = document.createElement("div");
    clipLayer.className = "review-clip";
    clipLayer.innerHTML = `<div class="review-clip-labels"><span class="review-duration" role="img"></span><span class="review-sound-added" role="img" aria-label="Sound added" hidden>${glyphs.sound}Sound</span><span class="review-no-sound" role="img" aria-label="This video has no sound" hidden>${glyphs.speakerOff}No sound</span><button type="button" class="review-clip-offer" hidden></button></div><button type="button" class="review-clip-pause"></button>`;
    const offerButton = clipLayer.querySelector(".review-clip-offer");
    const pauseButton = clipLayer.querySelector(".review-clip-pause");
    const photoCanvas = stage.querySelector(".review-photo");
    const drawingCanvas = stage.querySelector(".review-drawing");
    const captionLayer = stage.querySelector(".review-captions");
    const mentionStrip = stage.querySelector(".review-mention-strip");
    const drawButton = toolColumn.querySelector("[data-photo-draw]");
    const soundButton = toolColumn.querySelector("[data-photo-sound]");
    const undoZoomButton = toolColumn.querySelector("[data-undo-zoom]");
    const feedback = (kind) => { try { haptic?.(kind); } catch (_) { /* optional */ } };

    let mode = null; // "photo" | "video" | null
    let photo = null; // full-resolution working canvas
    let display = null; // screen-sized copy
    let graded = null; // screen-sized copy with the current filter
    let aspect = 3 / 4;
    let filters = [...REVIEW_FILTERS];
    let filterIndex = 0;
    let filtersLoaded = false;
    let transform = identity();
    let history = [];
    let guides = { v: false, h: false };
    let showingGuides = false;
    let strokes = [];
    let activeStroke = null;
    let drawing = false;
    let drawColor = DRAWING_COLORS[0][1];
    let drawWidth = 5;
    let captions = [];
    let editing = null;
    let nextCaptionId = 1;
    let keyboardCaption = false;
    let lastPinchAt = 0;
    const pointers = new Map();
    let gesture = null;
    let frame = 0;
    let clip = null; // the clip under review, playing (review-clip.js)
    let clipSounded = false; // a sound was added to it
    let clipSilent = false; // its own file has no audio track

    function stageSize() { return { width: stage.clientWidth, height: stage.clientHeight }; }
    function layout() {
        if (!mode || !preview.isConnected) return;
        const width = preview.clientWidth, height = preview.clientHeight;
        if (!width || !height) return;
        let w = width, h = width / aspect;
        if (h > height) { h = height; w = height * aspect; }
        const cameraWindow = Math.abs(aspect - 9 / 16) < 0.01 && w === width;
        stage.classList.toggle("is-camera-window", cameraWindow);
        setRuntimeStyles(stage, { left: `${(width - w) / 2}px`, top: `${cameraWindow ? 0 : (height - h) / 2}px`, width: `${w}px`, height: `${h}px` });
        const ratio = Math.min(2, devicePixelRatio || 1);
        for (const canvas of [photoCanvas, drawingCanvas]) {
            const cw = Math.max(1, Math.round(w * ratio)), ch = Math.max(1, Math.round(h * ratio));
            if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
        }
        render();
        renderStrokes();
        renderCaptions();
    }
    new ResizeObserver(() => layout()).observe(preview);

    function render() {
        frame = 0;
        if (mode !== "photo" || !graded) return;
        drawTransformed(photoCanvas.getContext("2d", { alpha: false }), graded, photoCanvas.width, photoCanvas.height, transform);
        stage.querySelector(".review-guide-v").hidden = !guides.v;
        stage.querySelector(".review-guide-h").hidden = !guides.h;
        undoZoomButton.hidden = !history.length || drawing;
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(render); }

    function regrade() {
        if (!display) return;
        if (graded && graded !== display) graded.width = graded.height = 0;
        const filter = filters[filterIndex];
        if (!filter || filter.id === "none") graded = display;
        else {
            graded = drawScaled(display, { x: 0, y: 0, width: display.width, height: display.height }, display.width, display.height);
            applyReviewFilter(graded, filter);
        }
        render();
    }

    function flashFilterName(name) {
        const label = stage.querySelector(".review-filter-name");
        label.textContent = name;
        label.classList.remove("show");
        void label.offsetWidth;
        label.classList.add("show");
        stage.querySelector(".review-filter-status").textContent = `${name} filter`;
    }
    function cycleFilter(step) {
        if (mode !== "photo" || drawing || isBusy()) return;
        filterIndex = cycleFilterIndex(filterIndex, step, filters.length);
        feedback("selection");
        flashFilterName(filters[filterIndex].name);
        regrade();
        onChange();
    }

    // Pinch, rotate and pan (ReviewPhotoZoom).
    function photoPoint(x, y, t, size) {
        const [ox, oy] = rotate(x - size.width / 2, y - size.height / 2, -t.rotation);
        return [t.cx + ox / (size.width * t.scale), t.cy + oy / (size.height * t.scale)];
    }
    function clampCenter(t) { return { ...t, cx: Math.min(1, Math.max(0, t.cx)), cy: Math.min(1, Math.max(0, t.cy)) }; }
    function snappedToCenter(proposed, size) {
        let [sx, sy] = rotate((0.5 - proposed.cx) * size.width * proposed.scale, (0.5 - proposed.cy) * size.height * proposed.scale, proposed.rotation);
        const next = { v: Math.abs(sx) < GUIDE_SNAP, h: Math.abs(sy) < GUIDE_SNAP };
        if (!next.v && !next.h) return [proposed, next];
        if (next.v) sx = 0;
        if (next.h) sy = 0;
        const [px, py] = rotate(sx, sy, -proposed.rotation);
        const snapped = clampCenter({ ...proposed, cx: 0.5 - px / (size.width * proposed.scale), cy: 0.5 - py / (size.height * proposed.scale) });
        const [lx, ly] = rotate((0.5 - snapped.cx) * size.width * snapped.scale, (0.5 - snapped.cy) * size.height * snapped.scale, snapped.rotation);
        return [snapped, { v: next.v && Math.abs(lx) < 0.5, h: next.h && Math.abs(ly) < 0.5 }];
    }
    function showGuides(next) {
        const changed = next.v !== guides.v || next.h !== guides.h;
        if (changed && showingGuides && ((next.v && !guides.v) || (next.h && !guides.h))) feedback("selection");
        guides = next;
        showingGuides = true;
    }
    function pinchState() {
        const [a, b] = [...pointers.values()];
        const bounds = stage.getBoundingClientRect();
        return {
            distance: Math.hypot(a.x - b.x, a.y - b.y),
            angle: Math.atan2(b.y - a.y, b.x - a.x),
            x: (a.x + b.x) / 2 - bounds.left,
            y: (a.y + b.y) / 2 - bounds.top,
        };
    }
    function beginPinch() {
        const state = pinchState();
        const size = stageSize();
        if (!gesture || gesture.type !== "pinch") gesture = { type: "pinch", before: { ...transform }, slack: null };
        gesture.start = { scale: transform.scale, rotation: transform.rotation, anchor: photoPoint(state.x, state.y, transform, size), distance: state.distance, angle: state.angle };
        if (gesture.slack !== null) gesture.slack = 0;
        showingGuides = false;
        lastPinchAt = performance.now();
    }
    function updatePinch(magnification, turned, x, y) {
        const size = stageSize();
        const start = gesture.start;
        if (!size.width || !size.height || !(magnification > 0)) return;
        lastPinchAt = performance.now();
        if (gesture.slack === null && Math.abs(turned) >= ROTATION_DEAD_ZONE) gesture.slack = turned;
        const rotation = start.rotation + (gesture.slack === null ? 0 : turned - gesture.slack);
        const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, start.scale * magnification));
        const [ox, oy] = rotate(x - size.width / 2, y - size.height / 2, -rotation);
        const proposed = clampCenter({ scale, rotation, cx: start.anchor[0] - ox / (size.width * scale), cy: start.anchor[1] - oy / (size.height * scale) });
        const [snapped, next] = snappedToCenter(proposed, size);
        transform = snapped;
        showGuides(next);
        schedule();
    }
    function endPinch() {
        if (!gesture || gesture.type !== "pinch") return;
        const before = gesture.before;
        gesture = null;
        showingGuides = false;
        guides = { v: false, h: false };
        let settled = { ...transform };
        if (Math.abs(settled.scale - 1) < SCALE_SNAP) settled.scale = 1;
        if (Math.abs(settled.rotation) < ROTATION_SNAP) settled.rotation = 0;
        if (settled.scale === 1 && settled.rotation === 0 && Math.abs(settled.cx - 0.5) < CENTER_SNAP && Math.abs(settled.cy - 0.5) < CENTER_SNAP) settled = identity();
        if (!sameTransform(before, settled)) history.push(before);
        transform = settled;
        lastPinchAt = performance.now();
        schedule();
        onChange();
    }
    function undoZoom() {
        const previous = history.pop();
        if (!previous) return;
        transform = previous;
        feedback("light");
        schedule();
        onChange();
    }

    // Drawing (MediaDrawingCanvas): points and widths are relative to the photo.
    function renderStrokes() {
        const context = drawingCanvas.getContext("2d");
        context.clearRect(0, 0, drawingCanvas.width, drawingCanvas.height);
        drawStrokes(context, activeStroke ? [...strokes, activeStroke] : strokes, drawingCanvas.width, drawingCanvas.height);
    }
    function strokePoint(event) {
        const bounds = stage.getBoundingClientRect();
        return [Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)), Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height))];
    }
    function renderDrawTools() {
        drawTools.hidden = !drawing;
        toolColumn.classList.toggle("is-drawing", drawing);
        drawButton.setAttribute("aria-label", drawing ? "Done drawing" : "Draw on this");
        drawButton.setAttribute("aria-pressed", String(drawing));
        drawButton.innerHTML = drawing ? glyphs.check : glyphs.pencil;
        drawTools.querySelectorAll("[data-draw-color]").forEach((button) => {
            const chosen = button.dataset.drawColor === drawColor;
            button.classList.toggle("selected", chosen);
            button.setAttribute("aria-pressed", String(chosen));
        });
        drawTools.querySelectorAll("[data-draw-width]").forEach((button) => {
            const chosen = Math.abs(Number(button.dataset.drawWidth) - drawWidth) < 0.5;
            button.classList.toggle("selected", chosen);
            button.setAttribute("aria-pressed", String(chosen));
        });
        drawTools.querySelectorAll("[data-draw-undo], [data-draw-clear]").forEach((button) => { button.disabled = !strokes.length; });
        stage.classList.toggle("is-drawing", drawing);
        render();
    }
    drawTools.innerHTML = `${DRAWING_COLORS.map(([name, color]) => `<button type="button" class="review-swatch" data-draw-color="${color}" aria-label="${name}"><span></span></button>`).join("")}${BRUSH_WIDTHS.map((width, index) => `<button type="button" class="review-brush" data-draw-width="${width}" aria-label="${["Thin", "Medium", "Thick"][index]} brush"><span></span></button>`).join("")}<button type="button" class="review-draw-action" data-draw-undo aria-label="Undo drawing stroke">${glyphs.undo}</button><button type="button" class="review-draw-action" data-draw-clear aria-label="Clear drawing">${glyphs.trash}</button>`;
    drawTools.querySelectorAll("[data-draw-color]").forEach((button) => {
        setRuntimeStyles(button.querySelector("span"), { background: button.dataset.drawColor });
        button.addEventListener("click", () => { drawColor = button.dataset.drawColor; feedback("light"); renderDrawTools(); });
    });
    drawTools.querySelectorAll("[data-draw-width]").forEach((button, index) => {
        setRuntimeStyles(button.querySelector("span"), { width: `${6 + index * 5}px`, height: `${6 + index * 5}px` });
        button.addEventListener("click", () => { drawWidth = Number(button.dataset.drawWidth); feedback("light"); renderDrawTools(); });
    });
    drawTools.querySelector("[data-draw-undo]").addEventListener("click", () => { strokes.pop(); renderStrokes(); renderDrawTools(); onChange(); });
    drawTools.querySelector("[data-draw-clear]").addEventListener("click", () => { strokes = []; renderStrokes(); renderDrawTools(); onChange(); });
    function setDrawing(value) {
        if (mode !== "photo" || isBusy()) value = false;
        if (value) commitCaption();
        drawing = Boolean(value);
        activeStroke = null;
        feedback("light");
        renderDrawTools();
    }
    drawButton.addEventListener("click", () => setDrawing(!drawing));
    undoZoomButton.addEventListener("click", undoZoom);

    // Captions: full-width translucent bars that move only up and down.
    function renderCaptions() {
        const focused = document.activeElement;
        const keep = new Set();
        for (const caption of captions) {
            if (editing?.id === caption.id) continue;
            let node = captionLayer.querySelector(`[data-caption-id="${caption.id}"]`);
            if (!node) {
                node = document.createElement("div");
                node.className = "review-caption";
                node.tabIndex = 0;
                node.setAttribute("role", "button");
                node.dataset.captionId = String(caption.id);
                bindCaption(node, caption.id);
                captionLayer.append(node);
            }
            node.innerHTML = captionMentionMarkup(caption.text, caption.mentions || [], escapeMentionHTML);
            node.setAttribute("aria-label", `Media text: ${spokenCaption(caption.text, caption.mentions || [])}. Tap to edit or drag to move`);
            placeCaption(node, caption.y);
            keep.add(node);
        }
        let editor = captionLayer.querySelector(".review-caption-editor");
        if (editing) {
            if (!editor) {
                editor = document.createElement("textarea");
                editor.className = "review-caption review-caption-editor";
                editor.rows = 1;
                editor.maxLength = CAPTION_LIMIT;
                editor.enterKeyHint = "done";
                editor.setAttribute("aria-label", "Caption");
                editor.addEventListener("keydown", (event) => {
                    if (event.key === "Enter") { event.preventDefault(); finishCaption(); }
                    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finishCaption(); }
                });
                editor.addEventListener("input", () => {
                    if (!editing) return;
                    // Return commits and pasted line breaks never split a caption.
                    if (editor.value.includes("\n")) {
                        const collapsed = editor.value.replace(/\s*\n+\s*/g, " ").trim().slice(0, CAPTION_LIMIT);
                        const edit = reconcileMentions(editing.text, collapsed, editing.mentions);
                        editor.value = edit.text;
                        editing.text = edit.text;
                        editing.mentions = edit.mentions;
                        finishCaption();
                        return;
                    }
                    // A backspace into a mention takes the whole token, so the text can change.
                    const typed = editor.value;
                    const edit = reconcileMentions(editing.text, typed, editing.mentions);
                    if (edit.text !== typed) {
                        const cursor = Math.min(editor.selectionEnd ?? edit.text.length, edit.text.length) - (typed.length - edit.text.length);
                        editor.value = edit.text;
                        const at = Math.max(0, Math.min(edit.text.length, cursor));
                        editor.setSelectionRange(at, at);
                    }
                    editing.text = edit.text;
                    editing.mentions = edit.mentions;
                    fitEditor(editor);
                    renderMentionStrip(editor);
                });
                editor.addEventListener("keyup", () => renderMentionStrip(editor));
                editor.addEventListener("click", () => renderMentionStrip(editor));
                editor.addEventListener("blur", (event) => { if (event.relatedTarget?.closest?.(".review-mention-strip")) return; if (editing) setTimeout(() => { if (editing && document.activeElement !== editor) finishCaption(); }, 0); });
                captionLayer.append(editor);
            }
            if (editor.value !== editing.text) editor.value = editing.text;
            keep.add(editor);
            fitEditor(editor);
        }
        for (const node of [...captionLayer.children]) if (!keep.has(node)) node.remove();
        if (editing && editor && focused !== editor) editor.focus({ preventScroll: true });
        if (!editing) hideMentionStrip();
    }
    function fitEditor(editor) {
        setRuntimeStyles(editor, { height: "auto" });
        setRuntimeStyles(editor, { height: `${Math.min(editor.scrollHeight, 4 * 30 + 8)}px` });
        placeCaption(editor, editing?.y ?? CAPTION_DEFAULT_Y);
    }
    // "@" mentions (MediaCaptionMentionStrip, CaptionMentionDirectory): classmates,
    // minus you and anyone blocked, loaded once per camera at the first "@".
    // Kept per account: another account in this tab never sees this one's classmates.
    let mentionPeople = null, mentionLoad = null, mentionQuery = null, mentionUserId = null;
    let mentionRead = null, mentionRevision;
    function forgetMentionPeople() {
        mentionRead?.abort();
        mentionRead = null;
        mentionPeople = null;
        mentionLoad = null;
        mentionUserId = null;
    }
    function currentMentionPeople() {
        return mentionRevision === api?.sessionRevision && mentionUserId !== null && String(api?.user?.id ?? "") === mentionUserId ? mentionPeople : null;
    }
    function loadMentionPeople() {
        const userId = api?.user?.id;
        if (!userId) return;
        if (mentionRevision !== api.sessionRevision || mentionUserId !== String(userId)) forgetMentionPeople();
        if (mentionPeople || mentionLoad) return;
        mentionUserId = String(userId);
        mentionRevision = api.sessionRevision;
        mentionRead = new AbortController();
        const load = mentionLoad = storyShareCandidates({
            api, signal: mentionRead.signal, contacts: [], savedYou: [],
            userId, storyOwnerUserId: userId, includesContacts: false,
        }).then((people) => {
            // A load that finishes for another account (or after a reset) is dropped.
            if (load === mentionLoad && mentionRevision === api.sessionRevision && mentionUserId === String(api?.user?.id ?? "")) mentionPeople = people;
        }, () => null).finally(() => {
            // A failed load is tried again at the next "@" (CaptionMentionDirectory.loadIfNeeded).
            if (load !== mentionLoad) return;
            mentionLoad = null;
            const editor = captionLayer.querySelector(".review-caption-editor");
            if (editor) renderMentionStrip(editor);
        });
    }
    function mentionedElsewhere() {
        const ids = new Set();
        for (const caption of captions) if (caption.id !== editing?.id) for (const mention of caption.mentions || []) ids.add(String(mention.user_id));
        return ids;
    }
    function hideMentionStrip() {
        mentionQuery = null;
        mentionStrip.hidden = true;
        mentionStrip.innerHTML = "";
    }
    function renderMentionStrip(editor) {
        if (!editing || !editor) return hideMentionStrip();
        const query = activeMentionQuery(editing.text, editor.selectionEnd, editing.mentions || []);
        if (!query) return hideMentionStrip();
        // Loads when the strip appears (CaptionMentionDirectory.loadIfNeeded on appear), so a
        // failed load is tried again at the next "@", not at every keystroke.
        if (mentionStrip.hidden) loadMentionPeople();
        mentionQuery = query;
        const mentioned = mentionedElsewhere();
        for (const mention of editing.mentions || []) mentioned.add(String(mention.user_id));
        let markup;
        if (mentioned.size >= MENTION_LIMIT) {
            markup = `<p>${escapeMentionHTML(`You can mention up to ${MENTION_LIMIT} people`)}</p>`;
        } else {
            const people = currentMentionPeople();
            const suggestions = (people || []).filter((person) => !mentioned.has(person.id) && mentionMatches(query.text, person.displayName, person.username)).slice(0, SUGGESTION_LIMIT);
            markup = suggestions.length
                ? suggestions.map((person) => {
                    const initial = escapeMentionHTML(person.displayName.slice(0, 1).toUpperCase());
                    const avatar = person.avatarURL ? `<img src="${escapeMentionHTML(api?.assetURL ? api.assetURL(person.avatarURL) : person.avatarURL)}" alt="" width="30" height="30" decoding="async">` : `<span>${initial}</span>`;
                    return `<button type="button" role="option" aria-selected="false" data-mention-person="${escapeMentionHTML(person.id)}" aria-label="${escapeMentionHTML(`Mention ${person.displayName}`)}"><i aria-hidden="true">${avatar}</i>${escapeMentionHTML(person.displayName)}</button>`;
                }).join("")
                : `<p>${escapeMentionHTML(people ? `No classmates match “${query.text}”` : "Finding classmates…")}</p>`;
        }
        if (mentionStrip.innerHTML !== markup) mentionStrip.innerHTML = markup;
        mentionStrip.hidden = false;
        // Just above the caption being typed, so it is never under the keyboard.
        const top = editor.offsetTop - 62;
        setRuntimeStyles(mentionStrip, { top: `${Math.max(0, top)}px` });
    }
    // A pick keeps the field focused and is not a tap on the picture.
    mentionStrip.addEventListener("pointerdown", (event) => { event.preventDefault(); event.stopPropagation(); });
    mentionStrip.addEventListener("mousedown", (event) => event.preventDefault());
    mentionStrip.addEventListener("click", (event) => {
        const button = event.target.closest("[data-mention-person]");
        const editor = captionLayer.querySelector(".review-caption-editor");
        if (!button || !editing || !editor || !mentionQuery) return;
        const person = (currentMentionPeople() || []).find((candidate) => candidate.id === button.dataset.mentionPerson);
        if (!person) return;
        const inserted = insertMention({ userId: person.id, name: person.displayName, query: mentionQuery, text: editing.text, mentions: editing.mentions || [], characterLimit: CAPTION_LIMIT });
        if (!inserted) return;
        feedback("selection");
        editing.text = inserted.text;
        editing.mentions = inserted.mentions;
        editor.value = inserted.text;
        editor.focus({ preventScroll: true });
        editor.setSelectionRange(inserted.cursor, inserted.cursor);
        fitEditor(editor);
        renderMentionStrip(editor);
    });

    // Centred on its y without a transform, so hit testing matches what is drawn.
    function placeCaption(node, y) {
        setRuntimeStyles(node, { top: `calc(${y * 100}% - ${node.offsetHeight / 2}px)` });
    }
    function bindCaption(node, id) {
        let drag = null;
        node.addEventListener("pointerdown", (event) => {
            if (drawing || isBusy()) return;
            event.stopPropagation();
            const caption = captions.find((item) => item.id === id);
            if (!caption) return;
            drag = { pointer: event.pointerId, startY: event.clientY, originY: caption.y, moved: false };
            try { node.setPointerCapture(event.pointerId); } catch (_) { /* synthetic pointers */ }
        });
        node.addEventListener("pointermove", (event) => {
            if (!drag || drag.pointer !== event.pointerId) return;
            const caption = captions.find((item) => item.id === id);
            const height = stage.clientHeight;
            if (!caption || !height) return;
            if (Math.abs(event.clientY - drag.startY) > 6) drag.moved = true;
            if (!drag.moved) return;
            caption.y = clampY(drag.originY + (event.clientY - drag.startY) / height);
            placeCaption(node, caption.y);
        });
        const end = (event) => {
            if (!drag || drag.pointer !== event.pointerId) return;
            const moved = drag.moved;
            drag = null;
            event.stopPropagation();
            if (moved) { onChange(); return; }
            if (event.type === "pointerup") editCaption(id);
        };
        node.addEventListener("pointerup", end);
        node.addEventListener("pointercancel", end);
        node.addEventListener("keydown", (event) => {
            const caption = captions.find((item) => item.id === id);
            if (!caption) return;
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); editCaption(id); }
            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                event.preventDefault();
                caption.y = clampY(caption.y + (event.key === "ArrowUp" ? -0.02 : 0.02));
                renderCaptions();
                onChange();
            }
        });
    }
    function beginCaption(y = CAPTION_DEFAULT_Y, { viaKeyboard = false } = {}) {
        if (!mode || isBusy()) return;
        if (drawing) setDrawing(false);
        if (editing) return;
        if (captions.length >= MAX_CAPTIONS) {
            showToast?.(`You can add up to ${MAX_CAPTIONS} captions.`);
            return;
        }
        keyboardCaption = viaKeyboard;
        editing = { id: null, text: "", mentions: [], y: clampY(y) };
        feedback("light");
        renderCaptions();
    }
    function editCaption(id) {
        const caption = captions.find((item) => item.id === id);
        if (!caption || isBusy()) return;
        commitCaption();
        editing = { id, text: caption.text, mentions: [...(caption.mentions || [])], y: caption.y };
        feedback("light");
        renderCaptions();
    }
    // Fold the editor back into the list; an emptied caption is deleted.
    function commitCaption() {
        if (!editing) return;
        // Trimmed as it is stored, the mentions moved with it (CaptionMentionEditing.normalized).
        const collapsed = reconcileMentions(editing.text, editing.text.replace(/\s+/g, " "), editing.mentions || []);
        const leading = collapsed.text.length - collapsed.text.trimStart().length;
        const text = collapsed.text.trim().slice(0, CAPTION_LIMIT);
        const mentions = validatedMentions(collapsed.mentions.map((mention) => ({ ...mention, location: mention.location - leading })), text);
        const current = editing;
        editing = null;
        hideMentionStrip();
        if (current.id !== null) {
            const index = captions.findIndex((item) => item.id === current.id);
            if (index >= 0) {
                if (text) captions[index] = { ...captions[index], text, mentions, y: current.y };
                else captions.splice(index, 1);
            }
        } else if (text && captions.length < MAX_CAPTIONS) {
            captions.push({ id: nextCaptionId++, text, mentions, y: current.y });
        }
        onChange();
    }
    function finishCaption() {
        const editor = captionLayer.querySelector(".review-caption-editor");
        const hadFocus = editor && document.activeElement === editor;
        commitCaption();
        renderCaptions();
        // Keyboard users continue from the caption tool rather than the page top.
        if (hadFocus && !keyboardCaption) document.activeElement?.blur?.();
        else if (hadFocus) toolColumn.querySelector("[data-photo-text]")?.focus({ preventScroll: true });
        keyboardCaption = false;
    }

    // Stage gestures: tap for a caption, swipe for a filter, two fingers to zoom.
    stage.addEventListener("pointerdown", (event) => {
        if (!mode || event.target.closest(".review-caption, .review-mention-strip") || isBusy()) return;
        if (event.pointerType === "mouse" && event.button !== 0) return;
        try { stage.setPointerCapture(event.pointerId); } catch (_) { /* synthetic pointers */ }
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, wasEditing: Boolean(editing) });
        if (drawing && mode === "photo") {
            if (pointers.size === 1) {
                activeStroke = { points: [strokePoint(event)], color: drawColor, width: drawWidth / Math.max(1, stage.clientWidth) };
                renderStrokes();
            }
            return;
        }
        if (pointers.size === 2 && mode === "photo") beginPinch();
        else if (pointers.size > 2) gesture = gesture?.type === "pinch" ? gesture : null;
    });
    stage.addEventListener("pointermove", (event) => {
        const point = pointers.get(event.pointerId);
        if (!point) return;
        point.x = event.clientX; point.y = event.clientY;
        if (drawing && activeStroke && pointers.size === 1) {
            activeStroke.points.push(strokePoint(event));
            renderStrokes();
            return;
        }
        if (gesture?.type === "pinch" && pointers.size === 2) {
            const state = pinchState();
            const turned = Math.atan2(Math.sin(state.angle - gesture.start.angle), Math.cos(state.angle - gesture.start.angle));
            updatePinch(state.distance / Math.max(1, gesture.start.distance), turned, state.x, state.y);
        }
    });
    function endStagePointer(event) {
        const point = pointers.get(event.pointerId);
        if (!point) return;
        pointers.delete(event.pointerId);
        if (drawing) {
            if (activeStroke && !pointers.size) {
                if (event.type !== "pointercancel" || activeStroke.points.length > 1) strokes.push(activeStroke);
                activeStroke = null;
                renderStrokes();
                renderDrawTools();
                onChange();
            }
            return;
        }
        if (gesture?.type === "pinch") {
            if (pointers.size === 2) beginPinch();
            else if (pointers.size < 2) endPinch();
            return;
        }
        if (pointers.size || event.type === "pointercancel") return;
        const dx = event.clientX - point.startX, dy = event.clientY - point.startY;
        if (performance.now() - lastPinchAt < 350) return;
        if (mode === "photo" && Math.abs(dx) > SWIPE_MIN && Math.abs(dx) > Math.abs(dy) * 1.35) {
            if (editing) finishCaption();
            cycleFilter(dx < 0 ? 1 : -1);
            return;
        }
        if (Math.hypot(dx, dy) > TAP_TOLERANCE) return;
        // Tapping outside an open caption only commits it (its blur may already have).
        if (editing || point.wasEditing) { if (editing) finishCaption(); return; }
        const bounds = stage.getBoundingClientRect();
        beginCaption((event.clientY - bounds.top) / Math.max(1, bounds.height));
    }
    stage.addEventListener("pointerup", endStagePointer);
    stage.addEventListener("pointercancel", endStagePointer);
    // Trackpad pinch arrives as ctrl+wheel in Chromium and Safari.
    stage.addEventListener("wheel", (event) => {
        if (mode !== "photo" || drawing || !event.ctrlKey) return;
        event.preventDefault();
        const bounds = stage.getBoundingClientRect();
        if (!gesture) {
            gesture = { type: "pinch", before: { ...transform }, slack: null, wheel: true, start: { scale: transform.scale, rotation: transform.rotation, anchor: photoPoint(event.clientX - bounds.left, event.clientY - bounds.top, transform, stageSize()) }, magnification: 1 };
        }
        gesture.magnification *= Math.exp(-event.deltaY / 200);
        updatePinch(gesture.magnification, 0, event.clientX - bounds.left, event.clientY - bounds.top);
        clearTimeout(gesture.timer);
        gesture.timer = setTimeout(endPinch, 250);
    }, { passive: false });
    photoCanvas.addEventListener("keydown", (event) => {
        if (event.key === "ArrowRight") { event.preventDefault(); cycleFilter(1); }
        if (event.key === "ArrowLeft") { event.preventDefault(); cycleFilter(-1); }
    });

    // Add sound (CameraReviewEditingTools), lit while a sound is on the clip.
    function renderSound(on) {
        clipSounded = on;
        renderClip();
        soundButton.classList.toggle("selected", on);
        soundButton.setAttribute("aria-label", on ? "Sound options" : "Add sound");
        soundButton.setAttribute("aria-description", on ? "Edit, change or remove the sound" : "Choose a sound on Valid or from a video");
    }
    soundButton.innerHTML = glyphs.sound;
    renderSound(false);

    function renderClip() {
        clipLayer.querySelector(".review-sound-added").hidden = !clipSounded;
        clipLayer.querySelector(".review-no-sound").hidden = clipSounded || !clipSilent;
        // With nothing to hear there is no sound to offer. The words are the Story viewer's.
        const offer = clip?.offer === "sound" && clipSilent && !clipSounded ? null : clip?.offer || null;
        offerButton.hidden = !offer;
        offerButton.innerHTML = offer === "play" ? `${uiIcon("play")}Tap to play` : `${glyphs.speakerOff}Tap to unmute`;
        const paused = Boolean(clip?.paused);
        pauseButton.classList.toggle("is-paused", paused && !offer);
        pauseButton.setAttribute("aria-label", paused ? "Play" : "Pause");
        pauseButton.innerHTML = uiIcon(paused ? "play" : "pause-fill");
    }
    // ReviewVideoDuration.
    function renderDuration(durationMs) {
        const seconds = durationMs > 0 ? (durationMs / 1000).toFixed(1) : null;
        const label = clipLayer.querySelector(".review-duration");
        label.textContent = seconds ? `${seconds}s` : "…";
        label.setAttribute("aria-label", seconds ? `Video is ${seconds} seconds` : "Measuring video length");
    }
    offerButton.addEventListener("click", (event) => {
        clip?.tapped();
        // It goes away: the keyboard goes on from the pause beside it.
        if (event.detail === 0) pauseButton.focus({ preventScroll: true });
    });
    pauseButton.addEventListener("click", () => clip?.toggle());
    stage.addEventListener("click", () => clip?.tapped());
    document.addEventListener("visibilitychange", () => clip?.hold("page", document.hidden));

    function clearStage() {
        clip?.close();
        clip = null;
        clipSilent = false;
        stage.remove();
        clipLayer.remove();
        for (const node of [...captionLayer.children]) node.remove();
        stage.querySelector("video")?.remove();
        renderSound(false);
    }
    function resetState() {
        mode = null;
        forgetMentionPeople();
        if (graded && graded !== display) graded.width = graded.height = 0;
        if (display && display !== photo) display.width = display.height = 0;
        photo = display = graded = null;
        filterIndex = 0;
        transform = identity();
        history = [];
        guides = { v: false, h: false };
        strokes = [];
        activeStroke = null;
        drawing = false;
        drawWidth = 5;
        drawColor = DRAWING_COLORS[0][1];
        captions = [];
        editing = null;
        gesture = null;
        pointers.clear();
        stage.classList.remove("is-video", "is-drawing");
        renderDrawTools();
        undoZoomButton.hidden = true;
    }

    return {
        stage,
        get mode() { return mode; },
        async loadPhoto(canvas) {
            resetState();
            clearStage();
            mode = "photo";
            photo = canvas;
            aspect = canvas.width / canvas.height;
            const scale = Math.min(1, DISPLAY_MAX / Math.max(canvas.width, canvas.height));
            display = scale < 1 ? drawScaled(canvas, { x: 0, y: 0, width: canvas.width, height: canvas.height }, canvas.width * scale, canvas.height * scale) : canvas;
            graded = display;
            photoCanvas.hidden = false;
            drawingCanvas.hidden = false;
            preview.replaceChildren(stage);
            drawButton.hidden = false;
            layout();
            if (!filtersLoaded) {
                filtersLoaded = true;
                filters = await loadReviewFilters(api);
            }
        },
        /** `file`: the same clip, looked into for "No sound". */
        loadVideo(url, { durationMs = null, file = null } = {}) {
            resetState();
            clearStage();
            mode = "video";
            stage.classList.add("is-video");
            photoCanvas.hidden = true;
            drawingCanvas.hidden = true;
            const video = document.createElement("video");
            video.loop = true;
            video.playsInline = true;
            video.setAttribute("aria-label", "Video preview");
            stage.prepend(video);
            const shown = clip = createReviewClip(video, { onChange: () => { if (clip === shown) renderClip(); } });
            clip.hold("page", document.hidden);
            aspect = 3 / 4;
            video.addEventListener("loadedmetadata", () => {
                if (video.videoWidth && video.videoHeight) { aspect = video.videoWidth / video.videoHeight; layout(); }
            }, { once: true });
            // A recording that doesn't say its length: known once it has played through.
            if (!(durationMs > 0)) video.addEventListener("durationchange", () => { if (Number.isFinite(video.duration)) renderDuration(video.duration * 1000); });
            renderDuration(durationMs);
            preview.replaceChildren(stage, clipLayer);
            drawButton.hidden = true;
            layout();
            void clip.show(url);
            // ReviewVideoSoundLabel.hasNoSound: read from the file, and a file that can't be read says nothing.
            if (file) void import("../for-you/post-editor-sources.js").then(({ hasAudioTrack }) => hasAudioTrack(file)).then((heard) => {
                if (clip !== shown) return;
                clipSilent = heard === false;
                renderClip();
            }).catch(() => {});
        },
        /** The same clip with a sound laid under it, or without it again: what is written on it stays. */
        replaceVideo(url, { sounded = false } = {}) {
            if (mode !== "video") return;
            renderSound(sounded);
            void clip.show(url);
        },
        /** Stops the clip while a sheet plays its own copy of it (iOS isPlaybackEnabled). */
        holdVideo(on) { clip?.hold("sheet", on); },
        reset() { resetState(); clearStage(); },
        beginCaption,
        finishCaption,
        cycleFilter,
        setDrawing,
        get filter() { return filters[filterIndex]; },
        get filters() { return filters; },
        get captions() { return captions.map(({ text, y, mentions }) => ({ text, y, mentions: [...(mentions || [])] })); },
        /** The Story's tags: everyone @mentioned first, then those picked, each once, at most five (StoryTags.merged). */
        storyTags(picked = []) { return mergedStoryTags(this.mentionedUserIds(), picked || []); },
        /** Everyone @mentioned, in caption order, each once: they become the Story's tags first (StoryTags.merged). */
        mentionedUserIds() {
            if (editing) commitCaption();
            return mergedStoryTags(captions.flatMap((caption) => (caption.mentions || []).map((mention) => mention.user_id)), []);
        },
        get strokes() { return strokes.slice(); },
        get transform() { return { ...transform }; },
        hasPhotoEdits() { return mode === "photo" && (filterIndex !== 0 || strokes.length > 0 || !isIdentity(transform)); },
        // The captions as media_text_overlay: the first at the top level,
        // every caption in `overlays` when there is more than one (iOS shape).
        textOverlay() {
            if (editing) commitCaption();
            renderCaptions();
            // Mentions travel in the iPhone's shape (CaptionMention: UTF-16 spans); the server keeps only the text.
            const items = captions.map(({ text, y, mentions }) => ({
                text, x: 0.5, y: Math.round(y * 1000) / 1000,
                ...(mentions?.length ? { mentions: mentions.map((mention) => ({ user_id: mention.user_id, utf16_location: mention.location, utf16_length: mention.length })) } : {}),
            }));
            if (!items.length) return null;
            return items.length > 1 ? { ...items[0], overlays: items } : items[0];
        },
        // Everything that is burned in, at the photo's full resolution.
        compose({ drawExtras = null } = {}) {
            if (mode !== "photo" || !photo) throw new Error("Choose a photo to send.");
            const width = photo.width, height = photo.height;
            const filter = filters[filterIndex];
            const output = document.createElement("canvas");
            output.width = width;
            output.height = height;
            const context = output.getContext("2d", { alpha: false });
            if (isIdentity(transform)) {
                context.drawImage(photo, 0, 0);
                applyReviewFilter(output, filter);
            } else {
                let source = photo;
                if (filter && filter.id !== "none") {
                    source = drawScaled(photo, { x: 0, y: 0, width, height }, width, height);
                    applyReviewFilter(source, filter);
                }
                drawTransformed(context, source, width, height, transform);
                if (source !== photo) source.width = source.height = 0;
            }
            drawStrokes(context, strokes, width, height);
            drawExtras?.(context, width, height);
            return output;
        },
    };
}
