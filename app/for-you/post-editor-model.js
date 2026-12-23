// The clip editor's and the texts' rules, without a page (six7 ios
// ViewModels/Camera/ForYouRecorderModel.swift, ForYouTextOverlay.swift,
// ForYouClipEditorFocus.swift, Services/Feed/PostTextOverlayPayload.swift,
// Views/Feed/ForYou/ForYouEditorScrubber.swift). Names, limits and words are
// the iPhone's. A web take is a part of one recording (post-recorder.js
// pauses it between takes), so a clip also carries the part of its file that
// is its own (`from`, `to`): its trim bar never reaches into another take.

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// ---- times ---------------------------------------------------------------------------
/** SoundTimeFormat.duration: 0:07, 1:23. */
export function clock(seconds) {
    const whole = Math.max(0, Math.floor(Number(seconds) || 0));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
/** ForYouEditorTime.label: 0:07.3. */
export function clockTenths(seconds) {
    const tenths = Number.isFinite(seconds) ? Math.floor(Math.max(0, seconds) * 10 + 1e-6) : 0;
    return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, "0")}.${tenths % 10}`;
}

// ---- texts ---------------------------------------------------------------------------
export const TEXT_MAX = 5;
export const VIDEO_TEXT_LIMIT = 120;
export const PHOTO_TEXT_LIMIT = 200;
/** PostsAPI.maximumTextOverlays: the most one post sends (and so the most a carousel holds). */
export const POST_TEXT_MAX = 50;
/** The server's cap on one text, in code points: nothing drawn is ever cut short of moderation. */
export const TEXT_SCALARS = 2048;
export const TEXT_SCALE = Object.freeze([0.4, 4]);
export const TEXT_SIZE = Object.freeze([0.5, 2.5]);
export const TEXT_MIN_SHOW = 0.3;
export const TEXT_STYLES = Object.freeze([
    { id: "none", title: "No highlight" }, { id: "shadow", title: "Shadow" }, { id: "outline", title: "Outline" },
    { id: "background", title: "Background" }, { id: "translucent", title: "See-through background" },
]);
export const TEXT_FONTS = Object.freeze([
    { id: "classic", title: "Classic" }, { id: "strong", title: "Strong" }, { id: "typewriter", title: "Typewriter" },
    { id: "serif", title: "Serif" }, { id: "handwriting", title: "Handwriting" }, { id: "marker", title: "Marker" },
    { id: "neon", title: "Neon" }, { id: "modern", title: "Modern" }, { id: "elegant", title: "Elegant" },
    { id: "condensed", title: "Condensed" },
]);
export const TEXT_ALIGNMENTS = Object.freeze({ left: "Left", center: "Centre", right: "Right" });
export const TEXT_COLORS = Object.freeze([
    ["#FFFFFF", "White"], ["#000000", "Black"], ["#FFB15E", "Peach"], ["#003F42", "Deep teal"], ["#FF3B5C", "Red"],
    ["#FF9500", "Orange"], ["#FFD60A", "Yellow"], ["#34C759", "Green"], ["#30D5C8", "Teal"], ["#0A84FF", "Blue"],
    ["#BF5AF2", "Purple"], ["#FF6FB5", "Pink"], ["#8B5A2B", "Brown"], ["#8E8E93", "Grey"],
].map(([hex, name]) => Object.freeze({ hex, name })));

/** A tap of "A": plain, the colour as a block, see-through, plain again. */
export const nextStyle = (style) => ({ background: "translucent", translucent: "shadow" })[style] || "background";
export const nextAlignment = (alignment) => ({ left: "center", center: "right" })[alignment] || "left";
export const styleTitle = (id) => (TEXT_STYLES.find((style) => style.id === id) || TEXT_STYLES[1]).title;

export function newText(values = {}) {
    return {
        id: crypto.randomUUID(), text: "", style: "shadow", color: TEXT_COLORS[0].hex, x: 0.5, y: 0.5, scale: 1, rotation: 0,
        font: "classic", alignment: "center", size: 1, start: 0, end: null, ...values,
    };
}

const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
/** The characters a person sees (a family emoji is one). */
export const characters = (text) => (segmenter ? Array.from(segmenter.segment(String(text || "")), (part) => part.segment) : [...String(text || "")]);

/** PostTextOverlayPayload.limited: whole characters, within both the editor's limit and the server's code points. */
export function limitText(text, limit) {
    let kept = "";
    let scalars = 0;
    let count = 0;
    for (const character of characters(text)) {
        scalars += [...character].length;
        count += 1;
        if (count > limit || scalars > TEXT_SCALARS) break;
        kept += character;
    }
    return kept;
}
export const cleanText = (text, limit = VIDEO_TEXT_LIMIT) => limitText(String(text || "").trim(), limit).trimEnd();

/** ForYouTextOverlayLayout: fractions of the post's 9:16 frame. */
export const TEXT_LAYOUT = Object.freeze({ font: 0.075, wrap: 0.84, margin: 0.05, snap: 0.015, rotationSnap: 0.05 });
const inFrame = (value) => clamp(value, TEXT_LAYOUT.margin, 1 - TEXT_LAYOUT.margin);

/** As an editor keeps it: trimmed, its centre in the frame, its pinch and size in range. */
export function keptText(overlay, limit = VIDEO_TEXT_LIMIT) {
    return {
        ...overlay, text: cleanText(overlay.text, limit), x: inFrame(overlay.x), y: inFrame(overlay.y),
        scale: clamp(overlay.scale, ...TEXT_SCALE), size: clamp(overlay.size, ...TEXT_SIZE),
    };
}

export function rgb(color) {
    const value = /^#?([0-9a-f]{6})$/i.exec(color || "")?.[1];
    if (!value) return [1, 1, 1];
    return [0, 2, 4].map((at) => parseInt(value.slice(at, at + 2), 16) / 255);
}
export function isLightColor(color) {
    const [red, green, blue] = rgb(color);
    return 0.299 * red + 0.587 * green + 0.114 * blue > 0.6;
}

export const showsThroughout = (text) => !(text.start > 0) && text.end === null;
export const textShows = (text, seconds) => seconds >= text.start - 0.001 && (text.end === null || seconds < text.end);

/** When a text shows, inside a post `duration` long; an end at the post's end is no end. */
export function textTiming(start, end, duration) {
    const length = Math.max(duration, TEXT_MIN_SHOW);
    const from = clamp(start, 0, length - TEXT_MIN_SHOW);
    if (end === null) return { start: from, end: null };
    const until = Math.max(end, from + TEXT_MIN_SHOW);
    return { start: from, end: until >= length - 0.05 ? null : until };
}

/** The post's 9:16 frame around a picture `width` x `height`, centred: a text keeps its place on the picture. */
export function textFrame(width, height) {
    const portrait = 9 / 16;
    const size = width / height > portrait ? { width, height: width / portrait } : { width: height * portrait, height };
    return { x: (width - size.width) / 2, y: (height - size.height) / 2, ...size };
}

/** Where and how big `overlay` is drawn in `frame`. */
export function textPlacement(overlay, frame) {
    return {
        x: frame.x + overlay.x * frame.width, y: frame.y + overlay.y * frame.height,
        fontSize: frame.width * TEXT_LAYOUT.font * overlay.size * overlay.scale,
        wrapWidth: frame.width * TEXT_LAYOUT.wrap * overlay.scale,
        rotation: overlay.rotation,
    };
}
/** The typing screen's letters: the same wrap as on the video, so lines break at the same words. */
export const typingFontSize = (width, size) => (width / TEXT_LAYOUT.wrap) * TEXT_LAYOUT.font * size;

const snapMiddle = (value) => (Math.abs(value - 0.5) < TEXT_LAYOUT.snap ? 0.5 : value);
function snapRotation(radians) {
    const level = Math.round(radians / (2 * Math.PI)) * 2 * Math.PI;
    return Math.abs(radians - level) < TEXT_LAYOUT.rotationSnap ? level : radians;
}
/** `overlay` moved (`dx`, `dy` are fractions of the frame), pinched and turned, kept in the frame and snapped. */
export function movedText(overlay, { dx = 0, dy = 0, magnification = 1, rotation = 0 }) {
    const x = snapMiddle(inFrame(overlay.x + dx));
    const y = snapMiddle(inFrame(overlay.y + dy));
    return {
        text: { ...overlay, x, y, scale: clamp(overlay.scale * magnification, ...TEXT_SCALE), rotation: snapRotation(overlay.rotation + rotation) },
        snappedX: x === 0.5, snappedY: y === 0.5,
    };
}

/** Puts `overlay` in `list` (or changes it there); an emptied one goes. False when nothing was kept. */
export function saveText(list, overlay, { limit = VIDEO_TEXT_LIMIT, room = TEXT_MAX - list.length } = {}) {
    const kept = keptText(overlay, limit);
    const at = list.findIndex((text) => text.id === kept.id);
    if (!kept.text) {
        if (at >= 0) list.splice(at, 1);
        return false;
    }
    if (at >= 0) { list[at] = kept; return true; }
    if (list.length >= TEXT_MAX || room <= 0) return false;
    list.push(kept);
    return true;
}

/** PostTextOverlayPayload: the words drawn and how, on the media at `position`; null for an empty one. */
export function textPayload(overlay, position = 0, limit = VIDEO_TEXT_LIMIT) {
    const text = cleanText(overlay.text, limit);
    if (!text) return null;
    return {
        position, text, style: overlay.style, font: overlay.font, color: overlay.color, alignment: overlay.alignment,
        x: overlay.x, y: overlay.y, scale: overlay.scale, rotation: overlay.rotation, size: overlay.size,
        start_ms: Math.round(overlay.start * 1000), ...(overlay.end === null ? {} : { end_ms: Math.round(overlay.end * 1000) }),
    };
}
export const videoTextPayloads = (texts) => texts.map((text) => textPayload(text)).filter(Boolean).slice(0, POST_TEXT_MAX);
export const carouselTextPayloads = (photos) => photos.flatMap((photo, position) => (photo.edit.texts || []).map((text) => textPayload(text, position, PHOTO_TEXT_LIMIT)))
    .filter(Boolean).slice(0, POST_TEXT_MAX);

// ---- clips ---------------------------------------------------------------------------
export const SPEEDS = Object.freeze([0.5, 1, 2]);
export const speedTitle = (speed) => ({ 0.5: "0.5×", 1: "1×", 2: "2×" })[speed];
export const MINIMUM_CLIP = 0.3;
export const MINIMUM_POST = 1;
export const TRIMMED_NOTE = "Trimmed to fit — adjust here";

/** ForYouClipEditorFocus.importMessage. */
export function importMessage({ added, unread = 0, tooLarge = 0, noRoom = 0 }) {
    const left = unread + tooLarge + noRoom;
    if (!left) return null;
    if (tooLarge) return "Some videos couldn't be added. Choose files under 512 MB.";
    if (noRoom === left) {
        return added === 0 ? "Your video is full. Delete or trim a clip to add more."
            : `Your video is full: ${noRoom} more video${noRoom === 1 ? "" : "s"} didn't fit.`;
    }
    return added === 0 ? "Those videos couldn't be added. Try them again."
        : `${left} video${left === 1 ? "" : "s"} couldn't be added. Try ${left === 1 ? "it" : "them"} again.`;
}

export const usedSeconds = (clip) => Math.max(0, clip.trimEnd - clip.trimStart);
export const clipSeconds = (clip) => usedSeconds(clip) / clip.speed;

export class ClipModel {
    constructor({ length = 60, supportsLong = false } = {}) {
        Object.assign(this, { length, supportsLong, speed: 1, clips: [], texts: [], soundRemaining: null, keepsSilent: false });
    }

    get recordedSeconds() { return this.clips.reduce((sum, clip) => sum + clipSeconds(clip), 0); }
    /** The longest the post can be: the length chosen, or the rest of the sound. */
    get limitSeconds() { return Math.min(this.length, this.soundRemaining === null ? this.length : Math.max(MINIMUM_POST, this.soundRemaining)); }
    get remainingSeconds() { return Math.max(0, this.limitSeconds - this.recordedSeconds); }
    /** How long the next take may run on the camera, at its speed. */
    get takeLimitSeconds() { return Math.min(180, this.remainingSeconds * this.speed); }
    /** A speed would drift from a sound: 1x with one. */
    get canChangeSpeed() { return this.soundRemaining === null; }
    get canAddText() { return this.texts.length < TEXT_MAX; }
    /** Where each clip starts in the post. */
    get starts() { let total = 0; return this.clips.map((clip) => { const start = total; total += clipSeconds(clip); return start; }); }
    /** Each clip's end along the progress bar, 0...1. */
    get marks() { let total = 0; return this.clips.map((clip) => { total += clipSeconds(clip); return Math.min(1, total / Math.max(this.limitSeconds, MINIMUM_POST)); }); }

    /** Why `length` records less than it says: the sound is shorter. */
    lengthNote(length = this.length) {
        if (this.soundRemaining === null) return null;
        const sound = Math.max(MINIMUM_POST, this.soundRemaining);
        if (sound >= length - 0.5) return null;
        return `This sound is ${Math.round(sound)} s, so your video can be up to ${Math.round(sound)} s.`;
    }

    index(id) { return this.clips.findIndex((clip) => clip.id === id); }
    uses(source) { return this.clips.some((clip) => clip.source === source); }

    /** A take: `from`...`to` of `source`. One under a tenth of a second is dropped. */
    add({ source, from = 0, to, speed = this.speed, library = false }) {
        if (to - from < 0.1) return null;
        const clip = { id: crypto.randomUUID(), source, from, to, trimStart: from, trimEnd: to, speed, muted: false, library };
        this.clips.push(clip);
        return clip;
    }

    /** A library video at 1x; longer than the time left, it joins trimmed to it. */
    addLibrary({ source, seconds }) {
        if (!(seconds >= 0.1)) return null;
        this.length = this.supportsLong ? 180 : 60;
        const room = this.remainingSeconds;
        if (room < MINIMUM_CLIP) return null;
        const clip = this.add({ source, to: seconds, speed: 1, library: true });
        if (clip && seconds > room + 0.001) clip.trimEnd = room;
        return clip;
    }

    /** Takes the last clip off; the caller frees its file when nothing else `uses` it. */
    removeLast() { return this.clips.pop() || null; }
    remove(id) { const at = this.index(id); return at < 0 ? null : this.clips.splice(at, 1)[0]; }

    /** The kept part, at least `MINIMUM_CLIP` long and within what the post has room for. */
    setTrim(id, start, end) {
        const clip = this.clips[this.index(id)];
        if (!clip) return;
        const others = this.recordedSeconds - clipSeconds(clip);
        const longest = Math.max(MINIMUM_CLIP, (this.limitSeconds - others) * clip.speed);
        let lower = clamp(start, clip.from, clip.to - MINIMUM_CLIP);
        let upper = clamp(Math.max(end, lower + MINIMUM_CLIP), clip.from, clip.to);
        if (upper - lower > longest) { if (start !== clip.trimStart) lower = upper - longest; else upper = lower + longest; }
        clip.trimStart = Math.max(clip.from, lower);
        clip.trimEnd = upper;
    }

    /** Two clips at `seconds` (a time in the file); nothing within `MINIMUM_CLIP` of an end. */
    split(id, seconds) {
        const at = this.index(id);
        const first = this.clips[at];
        if (!first || seconds - first.trimStart < MINIMUM_CLIP || first.trimEnd - seconds < MINIMUM_CLIP) return null;
        const second = { ...first, id: crypto.randomUUID(), trimStart: seconds };
        first.trimEnd = seconds;
        this.clips.splice(at + 1, 0, second);
        return second;
    }

    move(id, step) {
        const at = this.index(id);
        const to = at + step;
        if (at < 0 || to < 0 || to >= this.clips.length) return;
        [this.clips[at], this.clips[to]] = [this.clips[to], this.clips[at]];
    }

    /** False when the clip would no longer fit: the editor says to trim it first, never cuts it. */
    setSpeed(id, speed) {
        const clip = this.clips[this.index(id)];
        if (!clip) return false;
        if (this.recordedSeconds - clipSeconds(clip) + usedSeconds(clip) / speed > this.limitSeconds + 0.001) return false;
        clip.speed = speed;
        return true;
    }

    setMuted(id, muted) { const clip = this.clips[this.index(id)]; if (clip) clip.muted = muted; }

    saveText(overlay) { return saveText(this.texts, overlay); }
    removeText(id) { this.texts = this.texts.filter((text) => text.id !== id); }
    setTextTiming(id, start, end) {
        const text = this.texts.find((item) => item.id === id);
        if (text) Object.assign(text, textTiming(start, end, this.recordedSeconds));
    }

    /** The clip `seconds` of the post falls in, and where in its file that is. */
    locate(seconds) {
        if (!this.clips.length) return null;
        const starts = this.starts;
        let index = starts.findLastIndex((start) => seconds >= start - 1e-6);
        index = clamp(index, 0, this.clips.length - 1);
        const clip = this.clips[index];
        return { index, clip, seconds: clamp(clip.trimStart + (seconds - starts[index]) * clip.speed, clip.trimStart, clip.trimEnd) };
    }

    /** Everything a draft keeps besides the files. */
    snapshot() {
        return structuredClone({ length: this.length, clips: this.clips, texts: this.texts, keepsSilent: this.keepsSilent });
    }
    restore(saved) { Object.assign(this, structuredClone(saved)); return this; }
}

/** The clip after `clip` goes straight on in the same file: played, and posted, as one. */
export const continues = (clip, next) => Boolean(next) && next.source === clip.source && next.speed === clip.speed && next.muted === clip.muted
    && Math.abs(next.trimStart - clip.trimEnd) < 0.01;

/**
 * The one file that is already the post: every clip in order, whole, at 1x,
 * with its sound, no text and no added sound. Null when a new video has to be
 * made. `lengths`: each file's own length.
 */
export function untouchedSource(model, { sound = null, lengths }) {
    const { clips } = model;
    if (!clips.length || sound || model.texts.length) return null;
    const [first] = clips;
    const last = clips[clips.length - 1];
    if (clips.some((clip) => clip.speed !== 1 || clip.muted)) return null;
    if (first.trimStart > 0.01 || clips.some((clip, index) => index < clips.length - 1 && !continues(clip, clips[index + 1]))) return null;
    return last.trimEnd >= lengths(first.source) - 0.01 ? first.source : null;
}

/** The made video's size: a library clip is fitted into the portrait frame; takes keep their own. */
export function renderSize(clips, size) {
    const even = (value) => Math.max(2, Math.round(value / 2) * 2);
    const first = clips[0] && size(clips[0].source);
    if (!first?.width || !first.height || clips.some((clip) => clip.library)) return { width: 720, height: 1280 };
    const scale = Math.min(1, 1280 / Math.max(first.width, first.height));
    return { width: even(first.width * scale), height: even(first.height * scale) };
}

/** `width` x `height` fitted whole into `frame`, centred. */
export function fitted(width, height, frame) {
    const scale = Math.min(frame.width / width, frame.height / height);
    return { x: (frame.width - width * scale) / 2, y: (frame.height - height * scale) / 2, width: width * scale, height: height * scale };
}
