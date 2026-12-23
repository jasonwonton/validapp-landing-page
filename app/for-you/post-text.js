// Texts on a For You video or photo (six7 ios
// Views/Feed/ForYou/ForYouTextEntryView.swift, ForYouTextOverlayViews.swift):
// typing one over the dimmed picture (Timing and Done; the fonts, then the
// highlight, the alignment and the colours; a size slider; the text drawn as
// it will be posted), and the placed ones over the picture: dragged, pinched
// and turned, tapped to edit, held to set when they show, dropped on the bin
// to delete. The clip editor and the photo carousel share both.

import {
    PHOTO_TEXT_LIMIT, TEXT_ALIGNMENTS, TEXT_COLORS, TEXT_FONTS, TEXT_SIZE, TEXT_STYLES, VIDEO_TEXT_LIMIT, cleanText, isLightColor, limitText,
    movedText, nextAlignment, nextStyle, showsThroughout, styleTitle, textPlacement, textShows, typingFontSize,
} from "./post-editor-model.js";
import { drawText, fontFamily, fontWeight, readyFonts } from "./post-text-render.js";
import { EDITOR_ICONS } from "./post-editor-style.js";
import { POST_ICONS } from "./post-icons.js";
import { actionSheet } from "./post-sheets.js";

const HOLD_MS = 450;
const DRAG_FROM = 4;
const BIN = { radius: 26, bottom: 18 };
const ALIGN_ICON = { left: EDITOR_ICONS.alignLeft, center: EDITOR_ICONS.alignCenter, right: EDITOR_ICONS.alignRight };
const haptic = (kind) => window.ValidPreferences?.haptic?.(kind);
const pixels = () => Math.min(2, window.devicePixelRatio || 1);

/** Draws `overlay` into `host` at `fontSize` CSS pixels, in place of what was there. */
function paint(host, overlay, fontSize, wrapWidth) {
    const ratio = pixels();
    const picture = drawText(overlay, fontSize * ratio, wrapWidth * ratio);
    host.replaceChildren();
    if (!picture) return;
    picture.style.width = `${picture.width / ratio}px`;
    picture.style.height = `${picture.height / ratio}px`;
    host.append(picture);
}

// ---- typing ----------------------------------------------------------------------------
/**
 * The typing screen over `host`. `onDone(draft)` for Done or a tap off the
 * text; `onTiming(draft)` for Timing (none on a photo, which has no time).
 * Returns `{ close() }`.
 */
export function openTextEntry(host, overlay, { photo = false, onDone, onTiming = null }) {
    const limit = photo ? PHOTO_TEXT_LIMIT : VIDEO_TEXT_LIMIT;
    const draft = { ...overlay };
    const root = document.createElement("div");
    root.className = "fy-txt";
    root.dataset.fyTxt = "";
    root.innerHTML = `<div class="fy-txt-top">
            ${onTiming ? `<button type="button" class="fy-txt-timing" data-fy-txt-timing aria-label="Set when text appears">${showsThroughout(draft) ? EDITOR_ICONS.clock : EDITOR_ICONS.clockFill}<span>Timing</span></button>` : ""}
            <button type="button" class="fy-ed-done" data-fy-txt-done>Done</button>
        </div>
        <div class="fy-txt-bar">
            <div class="fy-txt-fonts" data-fy-txt-fonts>${TEXT_FONTS.map((font) => `<button type="button" class="fy-txt-font" data-haptic="selection" data-fy-txt-font="${font.id}" aria-label="Font ${font.title}">${font.title}</button>`).join("")}</div>
            <div class="fy-txt-row">
                <button type="button" class="fy-txt-round" data-fy-txt-style aria-haspopup="dialog" title="Changes the background behind the text. Hold for every style."><b>A</b></button>
                <button type="button" class="fy-txt-round" data-haptic="selection" data-fy-txt-align></button>
                <i aria-hidden="true"></i>
                <div class="fy-txt-colors" data-fy-txt-colors>${TEXT_COLORS.map((color, index) => `<button type="button" class="fy-txt-color" data-haptic="selection" data-fy-txt-color="${index}" aria-label="${color.name}"><span>${POST_ICONS.check}</span></button>`).join("")}</div>
            </div>
        </div>
        <div class="fy-txt-body">
            <div class="fy-txt-size" data-fy-txt-size role="slider" tabindex="0" aria-orientation="vertical" aria-label="Text size" aria-valuemin="${TEXT_SIZE[0] * 100}" aria-valuemax="${TEXT_SIZE[1] * 100}"><span></span></div>
            <div class="fy-txt-field" data-fy-txt-field>
                <div class="fy-txt-drawn" data-fy-txt-drawn aria-hidden="true"></div>
                <textarea data-fy-txt-text rows="1" placeholder="Type something" aria-label="${photo ? "Text on photo" : "Text on video"}" autocomplete="off" spellcheck="true"></textarea>
            </div>
        </div>`;
    host.append(root);
    const $ = (name) => root.querySelector(`[data-fy-txt-${name}]`);
    const field = $("text");
    field.value = draft.text;
    for (const [index, button] of root.querySelectorAll("[data-fy-txt-color]").entries()) {
        button.style.setProperty("--fy-color", TEXT_COLORS[index].hex);
        button.classList.toggle("is-light", isLightColor(TEXT_COLORS[index].hex));
    }
    for (const button of root.querySelectorAll("[data-fy-txt-font]")) {
        button.style.fontFamily = fontFamily(button.dataset.fyTxtFont);
        button.style.fontWeight = fontWeight(button.dataset.fyTxtFont);
    }

    function draw() {
        const width = Math.max(1, $("field").clientWidth - 30);
        const size = typingFontSize(width, draft.size);
        Object.assign(field.style, { width: `${width}px`, fontFamily: fontFamily(draft.font), fontWeight: fontWeight(draft.font), fontSize: `${size}px`, textAlign: draft.alignment });
        const drawn = $("drawn");
        paint(drawn, draft, size, width);
        const picture = drawn.firstElementChild;
        // As tall as its lines, so its caret sits by the drawn letters (both are centred in the same place).
        field.style.height = "0";
        field.style.height = `${field.scrollHeight}px`;
        const pad = Math.ceil(size * 0.4);
        drawn.style.width = `${width}px`;
        drawn.dataset.align = draft.alignment;
        if (picture) picture.style.marginInline = draft.alignment === "left" ? `${-pad}px auto` : draft.alignment === "right" ? `auto ${-pad}px` : "auto";
    }
    function render() {
        for (const button of root.querySelectorAll("[data-fy-txt-font]")) button.setAttribute("aria-pressed", String(button.dataset.fyTxtFont === draft.font));
        for (const button of root.querySelectorAll("[data-fy-txt-color]")) button.setAttribute("aria-pressed", String(TEXT_COLORS[button.dataset.fyTxtColor].hex === draft.color));
        const style = $("style");
        style.dataset.style = draft.style;
        style.setAttribute("aria-label", `Highlight: ${styleTitle(draft.style)}`);
        const align = $("align");
        align.innerHTML = ALIGN_ICON[draft.alignment];
        align.setAttribute("aria-label", `Align ${TEXT_ALIGNMENTS[draft.alignment]}`);
        const slider = $("size");
        const share = (draft.size - TEXT_SIZE[0]) / (TEXT_SIZE[1] - TEXT_SIZE[0]);
        slider.style.setProperty("--fy-share", share);
        slider.setAttribute("aria-valuenow", String(Math.round(draft.size * 100)));
        slider.setAttribute("aria-valuetext", `${Math.round(draft.size * 100)} percent`);
        draw();
    }
    function center(row, item) { if (item) row.scrollLeft = item.offsetLeft - (row.clientWidth - item.offsetWidth) / 2; }

    field.addEventListener("input", () => {
        const kept = limitText(field.value, limit);
        if (kept !== field.value) {
            const at = Math.min(field.selectionEnd, kept.length);
            field.value = kept;
            field.setSelectionRange(at, at);
        }
        draft.text = kept;
        draw();
    });
    // The buttons never take the keyboard away.
    root.addEventListener("mousedown", (event) => { if (!event.target.closest("textarea, [data-fy-txt-size]")) event.preventDefault(); });

    let hold = 0;
    let held = false;
    async function everyStyle() {
        haptic("light");
        const picked = await actionSheet({ title: "Highlight", actions: TEXT_STYLES.map((style) => ({ label: style.title, value: style.id, role: style.id === draft.style ? "primary" : undefined })) });
        if (picked) draft.style = picked;
        if (root.isConnected) { render(); field.focus({ preventScroll: true }); }
    }
    const styleButton = $("style");
    styleButton.addEventListener("pointerdown", () => { held = false; hold = setTimeout(() => { held = true; void everyStyle(); }, HOLD_MS); });
    for (const name of ["pointerup", "pointercancel", "pointerleave"]) styleButton.addEventListener(name, () => clearTimeout(hold));
    styleButton.addEventListener("contextmenu", (event) => { event.preventDefault(); if (!held) { clearTimeout(hold); held = true; void everyStyle(); } });

    const slider = $("size");
    const setSize = (value) => { draft.size = Math.min(TEXT_SIZE[1], Math.max(TEXT_SIZE[0], value)); render(); };
    const sizeAt = (event) => {
        const box = slider.getBoundingClientRect();
        const share = 1 - (event.clientY - box.top - 13) / Math.max(1, box.height - 26);
        setSize(TEXT_SIZE[0] + Math.min(1, Math.max(0, share)) * (TEXT_SIZE[1] - TEXT_SIZE[0]));
    };
    slider.addEventListener("pointerdown", (event) => { event.preventDefault(); slider.setPointerCapture(event.pointerId); sizeAt(event); });
    slider.addEventListener("pointermove", (event) => { if (slider.hasPointerCapture(event.pointerId)) sizeAt(event); });
    slider.addEventListener("keydown", (event) => {
        const step = { ArrowUp: 0.2, ArrowRight: 0.2, ArrowDown: -0.2, ArrowLeft: -0.2 }[event.key];
        if (step) { event.preventDefault(); setSize(draft.size + step); }
    });

    let open = true;
    function finish(run) {
        if (!open) return;
        close();
        run(draft);
    }
    root.addEventListener("click", (event) => {
        const target = event.target;
        if (target.closest("[data-fy-txt-timing]")) { if (cleanText(draft.text, limit)) finish(onTiming); return; }
        const font = target.closest("[data-fy-txt-font]");
        if (font) { draft.font = font.dataset.fyTxtFont; render(); return center($("fonts"), font); }
        const color = target.closest("[data-fy-txt-color]");
        if (color) { draft.color = TEXT_COLORS[color.dataset.fyTxtColor].hex; render(); return center($("colors"), color); }
        if (target.closest("[data-fy-txt-align]")) { draft.alignment = nextAlignment(draft.alignment); return render(); }
        if (target.closest("[data-fy-txt-style]")) { if (!held) { haptic("selection"); draft.style = nextStyle(draft.style); render(); } held = false; return; }
        if (target.closest("textarea, .fy-txt-bar, [data-fy-txt-size]")) return;
        // Done, or a tap off the text, places it.
        finish(onDone);
    });
    root.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish(onDone); } });
    const resize = new ResizeObserver(() => draw());
    resize.observe($("field"));

    function close() {
        open = false;
        clearTimeout(hold);
        resize.disconnect();
        root.remove();
    }
    render();
    center($("fonts"), root.querySelector(`[data-fy-txt-font="${draft.font}"]`));
    center($("colors"), root.querySelector('[data-fy-txt-color][aria-pressed="true"]'));
    void readyFonts().then(() => { if (open) draw(); });
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
    return { close };
}

// ---- placed texts ------------------------------------------------------------------------
/**
 * The texts over a picture that fills `host` (the post's 9:16 frame).
 * `render({ texts, playhead, hiddenId, timingId, placingId })` draws them;
 * a text being moved is drawn from its fingers and saved when they lift.
 */
export function createTextLayer(host, { onSave, onRemove, onEdit, onTiming = null, onMoving = () => {} }) {
    const root = document.createElement("div");
    root.className = "fy-placed";
    root.innerHTML = `<i class="fy-placed-guide is-x" hidden></i><i class="fy-placed-guide is-y" hidden></i><span class="fy-placed-bin" hidden aria-hidden="true">${POST_ICONS.trash}</span>`;
    host.append(root);
    const guideX = root.querySelector(".is-x");
    const guideY = root.querySelector(".is-y");
    const bin = root.querySelector(".fy-placed-bin");
    const nodes = new Map();
    let shown = { texts: [], playhead: 0 };
    let active = null;

    const size = () => ({ width: root.clientWidth, height: root.clientHeight });
    const find = (id) => shown.texts.find((text) => text.id === id);

    function place(node, text, { stretch = 1, faded = false } = {}) {
        const { width, height } = size();
        node.style.transform = `translate(${text.x * width}px, ${text.y * height}px) translate(-50%, -50%) rotate(${text.rotation}rad) scale(${stretch})`;
        node.classList.toggle("is-over-bin", faded);
    }

    function render(next = shown) {
        shown = { playhead: 0, ...next };
        const { width, height } = size();
        if (!width) return;
        for (const [id, node] of nodes) if (!find(id)) { node.remove(); nodes.delete(id); }
        shown.texts.forEach((text) => {
            let node = nodes.get(text.id);
            if (!node) {
                node = document.createElement("button");
                node.type = "button";
                node.className = "fy-placed-text";
                node.dataset.fyPlaced = text.id;
                node.title = onTiming ? "Tap to edit, hold to set when it shows, drag to move" : "Tap to edit, drag to move";
                nodes.set(text.id, node);
            }
            // Back to front, as they were added.
            root.insertBefore(node, guideX);
            const visible = text.id !== shown.hiddenId && (textShows(text, shown.playhead) || [shown.timingId, shown.placingId, active?.id].includes(text.id));
            node.hidden = !visible;
            node.classList.toggle("is-timing", text.id === shown.timingId);
            const spot = textPlacement(text, { x: 0, y: 0, width, height });
            const key = JSON.stringify([text.text, text.style, text.color, text.font, text.alignment, spot.fontSize, spot.wrapWidth]);
            if (visible && node.dataset.key !== key) {
                node.dataset.key = key;
                node.setAttribute("aria-label", `Text: ${text.text}`);
                paint(node, text, spot.fontSize, spot.wrapWidth);
            }
            if (active?.id !== text.id) place(node, text);
        });
    }

    // ---- fingers ----
    const spread = (points, start) => {
        const [a, b] = points;
        const dx = (start ? b.x0 : b.x) - (start ? a.x0 : a.x);
        const dy = (start ? b.y0 : b.y) - (start ? a.y0 : a.y);
        return { length: Math.hypot(dx, dy), angle: Math.atan2(dy, dx) };
    };
    /** Where the fingers have taken the text from where it was. */
    function gesture() {
        const points = [...active.pointers.values()];
        const dx = points.reduce((sum, point) => sum + point.x - point.x0, 0) / points.length;
        const dy = points.reduce((sum, point) => sum + point.y - point.y0, 0) / points.length;
        let magnification = 1;
        let rotation = 0;
        if (points.length > 1) {
            const from = spread(points, true);
            const to = spread(points, false);
            if (from.length > 0) magnification = to.length / from.length;
            rotation = Math.atan2(Math.sin(to.angle - from.angle), Math.cos(to.angle - from.angle));
        }
        const { width, height } = size();
        return movedText(active.from, { dx: dx / Math.max(1, width), dy: dy / Math.max(1, height), magnification, rotation });
    }
    function overBin() {
        const box = root.getBoundingClientRect();
        const [point] = active.pointers.values();
        return active.pointers.size === 1 && Math.hypot(point.x - (box.left + box.width / 2), point.y - (box.bottom - BIN.radius - BIN.bottom)) < BIN.radius * 1.8;
    }
    function follow() {
        const moved = gesture();
        const over = overBin();
        if (over !== active.over || (moved.snappedX && !active.moved?.snappedX) || (moved.snappedY && !active.moved?.snappedY)) haptic("selection");
        active.moved = moved;
        active.over = over;
        guideX.hidden = !moved.snappedX;
        guideY.hidden = !moved.snappedY;
        bin.classList.toggle("is-on", over);
        place(nodes.get(active.id), moved.text, { stretch: (moved.text.scale / active.drawn) * (over ? 0.5 : 1), faded: over });
    }
    function begin() {
        active.moving = true;
        clearTimeout(active.hold);
        bin.hidden = false;
        onMoving(true);
    }
    function end() {
        clearTimeout(active?.hold);
        guideX.hidden = guideY.hidden = bin.hidden = true;
        const was = active?.moving;
        root.classList.remove("is-held");
        active = null;
        if (was) onMoving(false);
    }

    let swallow = false;
    root.addEventListener("pointerdown", (event) => {
        const node = event.target.closest("[data-fy-placed]");
        // A second finger may land beside a small text: it still pinches it.
        if (!node && !active) return;
        const text = active ? null : find(node.dataset.fyPlaced);
        if (!active && !text) return;
        event.stopPropagation();
        swallow = false;
        if (!active) {
            active = { id: text.id, from: text, drawn: text.scale, pointers: new Map(), moving: false, over: false, moved: null, hold: 0 };
            if (onTiming) {
                active.hold = setTimeout(() => {
                    if (!active || active.moving) return;
                    const held = find(active.id);
                    swallow = true;
                    end();
                    haptic("medium");
                    if (held) onTiming(held);
                }, HOLD_MS);
            }
        } else if (active.moved) {
            active.from = active.moved.text;
        }
        root.classList.add("is-held");
        root.setPointerCapture(event.pointerId);
        active.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, x0: event.clientX, y0: event.clientY });
        for (const point of active.pointers.values()) { point.x0 = point.x; point.y0 = point.y; }
        if (active.pointers.size > 1 && !active.moving) begin();
    });
    root.addEventListener("pointermove", (event) => {
        const point = active?.pointers.get(event.pointerId);
        if (!point) return;
        point.x = event.clientX;
        point.y = event.clientY;
        if (!active.moving) {
            if (Math.hypot(point.x - point.x0, point.y - point.y0) < DRAG_FROM) return;
            begin();
        }
        follow();
    });
    function lift(event) {
        if (!active?.pointers.has(event.pointerId)) return;
        const { id, moving, over, moved } = active;
        active.pointers.delete(event.pointerId);
        if (active.pointers.size) {
            if (active.moved) active.from = active.moved.text;
            for (const point of active.pointers.values()) { point.x0 = point.x; point.y0 = point.y; }
            return;
        }
        end();
        if (!moving) {
            if (event.type === "pointerup") { swallow = true; const text = find(id); if (text) onEdit(text); }
            return;
        }
        swallow = true;
        if (over && event.type === "pointerup") { haptic("medium"); onRemove(id); } else if (moved) onSave(moved.text);
    }
    root.addEventListener("pointerup", lift);
    root.addEventListener("pointercancel", lift);
    // A tap is taken at the finger's lift; the click after it is only a keyboard's.
    root.addEventListener("click", (event) => {
        const node = event.target.closest("[data-fy-placed]");
        if (node || swallow) event.stopPropagation();
        if (node && event.detail === 0) { const text = find(node.dataset.fyPlaced); if (text) onEdit(text); }
        swallow = false;
    });
    root.addEventListener("contextmenu", (event) => event.preventDefault());
    root.addEventListener("keydown", (event) => {
        const text = find(event.target.closest("[data-fy-placed]")?.dataset.fyPlaced);
        const step = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[event.key];
        if (!text) return;
        if (step) { event.preventDefault(); onSave({ ...text, x: text.x + step[0], y: text.y + step[1] }); }
        if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); onRemove(text.id); }
    });
    const resize = new ResizeObserver(() => render());
    resize.observe(root);
    void readyFonts().then(() => { for (const node of nodes.values()) node.dataset.key = ""; render(); });

    return {
        render,
        close() { clearTimeout(active?.hold); resize.disconnect(); root.remove(); },
    };
}
