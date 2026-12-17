// A video from the library, read the way docs/web-media-contract.md
// "Posting to For You from a browser" asks before the direct upload: the
// file's own bytes (an `ftyp`, a regular MP4 with `moov` before `mdat` in
// the first MiB and no `mvex`, an `avc1`/`hvc1` video sample entry, `mp4a`
// audio or none, SDR: no PQ/HLG `colr`, no Dolby Vision entry), its length
// and size within the post limit, and a poster the browser drew. Anything
// else, or anything unsure, takes the server's ingest; with the ingest off it
// is refused before anything is sent.

import { mp4PlaysAsStored, mp4SmallPathInfo } from "../chat/media.js";
import { ingestCaps } from "./post-api.js";

const MIB = 1024 * 1024;
const HEAD_BYTES = MIB;
const POSTER_EDGE = 720;
const POSTER_QUALITY = 0.78;

const fourcc = (view, at) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));

/** The direct path's limit: the iPhone's post length (60 s, 3 min with long video) and the server's size cap. */
export function directLimits(config) {
    const long = config?.for_you_long_video_enabled === true;
    return { maxDurationMs: long ? 180_000 : 60_000, maxBytes: long ? 128 * MIB : 40 * MIB };
}

/** Whether the server converts browser videos for posts (`enable_web_media_ingest`). */
export const ingestAnnounced = (config) => config?.enable_web_media_ingest === true;

function boxes(view, start, end) {
    const found = [];
    for (let offset = start; offset + 8 <= end;) {
        let size = view.getUint32(offset);
        let header = 8;
        if (size === 1) {
            if (offset + 16 > end) return null;
            size = Number(view.getBigUint64(offset + 8));
            header = 16;
        } else if (size === 0) {
            size = end - offset;
        }
        // A box that doesn't fit its parent: unreadable (the shared check's rule).
        if (size < header || offset + size > end) return null;
        found.push({ type: fourcc(view, offset + 4), start: offset, body: offset + header, end: offset + size });
        offset += size;
    }
    return found;
}

const child = (view, box, type) => (box ? (boxes(view, box.body, box.end) || []).find((item) => item.type === type) || null : null);

/**
 * HDR or Dolby Vision in any video track (PQ or HLG in an `nclx` `colr`, or
 * a `dvh1`/`dvhe` entry): true, or null when a video track can't be read.
 */
function hdrVideo(view, moov) {
    for (const trak of (boxes(view, moov.body, moov.end) || []).filter((box) => box.type === "trak")) {
        const mdia = child(view, trak, "mdia");
        const hdlr = child(view, mdia, "hdlr");
        if (!hdlr || hdlr.body + 12 > hdlr.end) return null;
        if (fourcc(view, hdlr.body + 8) !== "vide") continue;
        const stsd = child(view, child(view, child(view, mdia, "minf"), "stbl"), "stsd");
        if (!stsd || stsd.body + 16 > stsd.end) return null;
        const entry = stsd.body + 8;
        const format = fourcc(view, entry + 4);
        if (format === "dvh1" || format === "dvhe") return true;
        // VisualSampleEntry: 8 header + 78 fixed bytes, then its boxes (avcC, colr, ...).
        const inner = Math.min(stsd.end, entry + view.getUint32(entry));
        const colr = entry + 86 < inner ? (boxes(view, entry + 86, inner) || []).find((box) => box.type === "colr") : null;
        if (colr && colr.body + 10 <= colr.end && fourcc(view, colr.body) === "nclx" && [16, 18].includes(view.getUint16(colr.body + 6))) return true;
    }
    return false;
}

/**
 * Reads the file's head. `{ direct: true }` only when it starts with an
 * `ftyp`, plays as stored on every phone (chat/media.js mp4PlaysAsStored:
 * fast-start, not fragmented, EVERY video track avc1/hvc1 and every audio
 * track mp4a, no unreadable track) and is SDR; else `{ direct: false, reason }`.
 */
export async function inspectMP4(file) {
    try {
        const view = new DataView(await file.slice(0, HEAD_BYTES).arrayBuffer());
        const top = boxes(view, 0, view.byteLength) ?? boxesPrefix(view);
        if (top[0]?.type !== "ftyp") return { direct: false, reason: "not_mp4" };
        const info = await mp4SmallPathInfo(file);
        if (!info.fastStart) return { direct: false, reason: "not_fast_start" };
        if (!mp4PlaysAsStored(info)) return { direct: false, reason: "codec" };
        const moov = top.find((box) => box.type === "moov");
        const hdr = moov ? hdrVideo(view, moov) : null;
        if (hdr === null) return { direct: false, reason: "unreadable" };
        if (hdr) return { direct: false, reason: "hdr" };
        return { direct: true };
    } catch (_) {
        return { direct: false, reason: "unreadable" };
    }
}

/** The top-level boxes that fit in the head read (the last one may run past it). */
function boxesPrefix(view) {
    const found = [];
    for (let offset = 0; offset + 8 <= view.byteLength;) {
        let size = view.getUint32(offset);
        let header = 8;
        if (size === 1 && offset + 16 <= view.byteLength) { size = Number(view.getBigUint64(offset + 8)); header = 16; }
        if (size < header) break;
        found.push({ type: fourcc(view, offset + 4), start: offset, body: offset + header, end: Math.min(view.byteLength, offset + size) });
        offset += size;
    }
    return found;
}

function once(target, event, timeoutMs = 15_000) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
        target.addEventListener(event, () => { clearTimeout(timer); resolve(); }, { once: true });
        target.addEventListener("error", () => { clearTimeout(timer); reject(new Error("unreadable")); }, { once: true });
    });
}

/** A frame of `video` at `seconds` as the cover JPEG (VideoCoverPicker.thumbnail: 720 px at most, 0.78). */
export async function frameAt(video, seconds) {
    const target = Math.max(0, Math.min(seconds, (video.duration || 0) - 0.05));
    if (Math.abs(video.currentTime - target) > 0.01) {
        video.currentTime = target;
        await once(video, "seeked");
    }
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) throw new Error("unreadable");
    const scale = Math.min(1, POSTER_EDGE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", POSTER_QUALITY));
    canvas.width = canvas.height = 0;
    if (!blob || blob.size > MIB) throw new Error("poster");
    return blob;
}

/**
 * Opens a picked video: its length, size and shape, a <video> to preview
 * and pick the cover from, and a first poster. Rejects when the browser
 * can't read it.
 */
export async function openVideo(file) {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    video.src = url;
    try {
        await once(video, "loadeddata");
        const durationMs = Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : null;
        const poster = await frameAt(video, Math.min(1, (video.duration || 0) / 2)).catch(() => null);
        return {
            file, url, video, durationMs, poster, coverSeconds: null,
            width: video.videoWidth, height: video.videoHeight,
            release() { video.removeAttribute("src"); video.load(); URL.revokeObjectURL(url); },
        };
    } catch (error) {
        video.removeAttribute("src");
        URL.revokeObjectURL(url);
        throw error;
    }
}

/**
 * Which way a picked video posts: "direct" (the iPhone's upload route),
 * "ingest" (the server converts it), or a refusal line. `ingest` is whether
 * the server announces the conversion for posts.
 */
export async function videoPath(opened, config, { ingest, userId = null }) {
    const limits = directLimits(config);
    // A QuickTime file is never sent as an MP4, whatever its boxes say: when unsure, the ingest.
    const quickTime = /quicktime/i.test(opened.file.type || "") || /\.mov$/i.test(opened.file.name || "");
    const head = quickTime ? { direct: false, reason: "quicktime" } : await inspectMP4(opened.file);
    const fits = opened.durationMs && opened.durationMs <= limits.maxDurationMs && opened.file.size <= limits.maxBytes;
    if (head.direct && fits && opened.poster) return { path: "direct" };
    const tooLarge = "This video is too large to post. Try a smaller export.";
    const tooLong = "This video is too long to post. Trim it and try again.";
    if (ingest) {
        // The server's own caps, as its last create answered them: over them, refused before sending.
        const caps = ingestCaps(userId, config?.for_you_long_video_enabled === true);
        if (caps && opened.file.size > caps.max_size_bytes) return { path: null, refusal: tooLarge };
        if (caps && opened.durationMs && opened.durationMs > caps.max_duration_ms) return { path: null, refusal: tooLong };
        return { path: "ingest" };
    }
    // The iPhone's lines (ForYouPostVideo.swift:55, :85): a plain MP4 over the
    // length or the size; anything else can't be posted without the ingest.
    if (head.direct && opened.poster && !fits) return { path: null, refusal: opened.file.size > limits.maxBytes ? tooLarge : tooLong };
    return { path: null, refusal: "This upload couldn't be processed. Choose the media again." };
}
