// A For You text drawn as a picture (six7 ios
// Services/Feed/ForYouTextOverlayRenderer.swift): the typing screen, the
// placed texts, the photo that is posted and the made video all draw with
// this, so what was placed is what is posted. Words only ever reach a
// canvas as letters.
//
// The iPhone's faces ship with iOS. Each is asked for by name first (an
// Apple device has it), then the nearest one an Android phone has.

import { TEXT_FONTS, isLightColor, rgb, textFrame, textPlacement } from "./post-editor-model.js";

const FACES = {
    classic: ["400", '"Jua", sans-serif'],
    strong: ["900", '"AvenirNextCondensed-Heavy", "Avenir Next Condensed", "sans-serif-condensed", "Roboto Condensed", "Arial Narrow", sans-serif'],
    typewriter: ["700", '"AmericanTypewriter-Bold", "American Typewriter", "serif-monospace", "Courier New", monospace'],
    serif: ["700", 'ui-serif, "New York", "Noto Serif", Georgia, serif'],
    handwriting: ["700", '"Noteworthy-Bold", "Noteworthy", "casual", "Coming Soon", "Comic Sans MS", cursive'],
    marker: ["400", '"MarkerFelt-Wide", "Marker Felt", "Dancing Script", "cursive", cursive'],
    neon: ["600", 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Google Sans", "sans-serif-medium", sans-serif'],
    modern: ["600", '"AvenirNext-DemiBold", "Avenir Next", "sans-serif-medium", Roboto, sans-serif'],
    elegant: ["400", 'Georgia, "Noto Serif", serif'],
    condensed: ["500", '"AvenirNextCondensed-Medium", "Avenir Next Condensed", "sans-serif-condensed", "Roboto Condensed", "Arial Narrow", sans-serif'],
};
const face = (font) => FACES[font] || FACES.classic;
export const fontFamily = (font) => face(font)[1];
export const fontWeight = (font) => face(font)[0];
const fontAt = (font, size) => `${face(font)[0]} ${size}px ${face(font)[1]}`;

/** The app's own face, ready before anything is drawn with it. */
export async function readyFonts() {
    try { await document.fonts.load(fontAt("classic", 40), "Aa"); } catch (_) { /* the fallback draws */ }
}
export { TEXT_FONTS };

/** The clear margin around the letters, for the shadow, glow, outline or block. */
const padding = (fontSize) => Math.ceil(fontSize * 0.4);

let measurer = null;
const measure = () => (measurer ||= document.createElement("canvas").getContext("2d"));

const WIDE = "\\u3040-\\u30ff\\u3400-\\u9fff\\uac00-\\ud7af\\uf900-\\ufaff";
const PIECES = new RegExp(`\\s+|[${WIDE}]|[^\\s${WIDE}]+`, "gu");
const graphemes = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
const letters = (text) => (graphemes ? Array.from(graphemes.segment(text), (part) => part.segment) : [...text]);

/** `text` in lines at most `wrapWidth` wide: at spaces, else inside a word too long for a line. */
export function wrapLines(text, wrapWidth, width) {
    const lines = [];
    for (const paragraph of String(text).split("\n")) {
        let line = "";
        for (const piece of paragraph.match(PIECES) || []) {
            if (width((line + piece).trimEnd()) <= wrapWidth) { line += piece; continue; }
            if (line.trim()) { lines.push(line.trimEnd()); line = ""; }
            if (!piece.trim()) continue;
            for (const letter of letters(piece)) {
                if (line && width(line + letter) > wrapWidth) { lines.push(line); line = ""; }
                line += letter;
            }
        }
        lines.push(line.trimEnd());
    }
    return lines;
}

function layout(overlay, fontSize, wrapWidth) {
    const context = measure();
    context.font = fontAt(overlay.font, fontSize);
    const box = context.measureText("Mg");
    const ascent = box.fontBoundingBoxAscent ?? fontSize * 0.9;
    const descent = box.fontBoundingBoxDescent ?? fontSize * 0.25;
    const lines = wrapLines(overlay.text, wrapWidth, (line) => context.measureText(line).width)
        .map((text) => ({ text, width: context.measureText(text).width }));
    const width = Math.max(...lines.map((line) => line.width));
    if (!(width > 0)) return null;
    const pad = padding(fontSize);
    const share = { left: 0, right: 1 }[overlay.alignment] ?? 0.5;
    const height = ascent + descent;
    lines.forEach((line, index) => Object.assign(line, { x: pad + (width - line.width) * share, top: pad + index * height }));
    return { lines, ascent, height, width: Math.ceil(width + pad * 2), total: Math.ceil(lines.length * height + pad * 2) };
}

/** The text as a canvas, `fontSize` in its own pixels; null for an empty one. The caller frees it. */
export function drawText(overlay, fontSize, wrapWidth) {
    if (!overlay.text.trim() || !(fontSize > 0) || !(wrapWidth > 0)) return null;
    const placed = layout(overlay, fontSize, wrapWidth);
    if (!placed) return null;
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(4096, placed.width);
    canvas.height = Math.min(4096, placed.total);
    const context = canvas.getContext("2d");
    context.font = fontAt(overlay.font, fontSize);
    context.textBaseline = "alphabetic";
    context.lineJoin = "round";
    const write = (method) => { for (const line of placed.lines) if (line.text) context[method](line.text, line.x, line.top + placed.ascent); };
    const channels = rgb(overlay.color);
    const color = `rgb(${channels.map((value) => Math.round(value * 255)).join(",")})`;
    const glow = (blur, shade) => { context.shadowBlur = fontSize * blur; context.shadowColor = shade; };
    const blocks = overlay.style === "background" || overlay.style === "translucent";
    if (blocks) {
        // One shape, filled once: where neighbouring lines' blocks meet, a see-through colour isn't doubled.
        const path = new Path2D();
        for (const line of placed.lines) {
            if (line.text) path.roundRect(line.x - fontSize * 0.3, line.top - fontSize * 0.06, line.width + fontSize * 0.6, placed.height + fontSize * 0.12, fontSize * 0.28);
        }
        context.globalAlpha = overlay.style === "translucent" ? 0.6 : 1;
        context.fillStyle = color;
        context.fill(path);
        context.globalAlpha = 1;
        context.fillStyle = isLightColor(overlay.color) ? "#000" : "#fff";
        write("fillText");
        return canvas;
    }
    context.fillStyle = color;
    if (overlay.style === "outline") {
        context.strokeStyle = channels[0] + channels[1] + channels[2] < 0.3 ? "#fff" : "#000";
        context.lineWidth = fontSize * 0.24;
        write("strokeText");
    } else if (overlay.font === "neon") {
        // A glow of the colour, twice for its strength, under a paler core.
        glow(0.35, color);
        write("fillText");
        write("fillText");
        context.fillStyle = `rgb(${channels.map((value) => Math.round((0.65 + value * 0.35) * 255)).join(",")})`;
        glow(0.08, color);
    } else if (overlay.style === "shadow") {
        glow(0.18, "rgba(0,0,0,.6)");
    }
    write("fillText");
    return canvas;
}

/** Every text burned into `context` (a picture `width` x `height`) where the editor placed it. */
export function burnTexts(context, texts, width, height) {
    const frame = textFrame(width, height);
    for (const overlay of texts) {
        const place = textPlacement(overlay, frame);
        const picture = drawText(overlay, place.fontSize, place.wrapWidth);
        if (!picture) continue;
        context.save();
        context.translate(place.x, place.y);
        context.rotate(place.rotation);
        context.drawImage(picture, -picture.width / 2, -picture.height / 2);
        context.restore();
        picture.width = picture.height = 0;
    }
}
