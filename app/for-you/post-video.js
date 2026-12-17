// A video from the library, read the way docs/web-media-contract.md
// "Posting to For You from a browser" asks before the direct upload: the
// file's own bytes (an `ftyp`, a regular MP4 with `moov` before `mdat` in
// the first MiB and no `mvex`, an `avc1`/`hvc1` video sample entry, `mp4a`
// audio or none, SDR: no PQ/HLG `colr`, no Dolby Vision entry), its length
// and size within the post limit, and a poster the browser drew. Anything
// else, or anything unsure, takes the server's ingest; with the ingest off it
// is refused before anything is sent.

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
        const type = fourcc(view, offset + 4);
        let header = 8;
        if (size === 1) {
            if (offset + 16 > end) break;
            size = Number(view.getBigUint64(offset + 8));
            header = 16;
        } else if (size === 0) {
            size = end - offset;
        }
        if (size < header) break;
        found.push({ type, start: offset, body: offset + header, end: Math.min(end, offset + size), complete: offset + size <= end });
        offset += size;
    }
    return found;
}

const child = (view, box, type) => boxes(view, box.body, box.end).find((item) => item.type === type) || null;

/** The first sample entry of a track: { handler, format, colr }. */
function trackEntry(view, trak) {
    const mdia = child(view, trak, "mdia");
    if (!mdia) return null;
    const hdlr = child(view, mdia, "hdlr");
    const handler = hdlr && hdlr.body + 12 <= hdlr.end ? fourcc(view, hdlr.body + 8) : null;
    const stbl = [["minf"], ["stbl"]].reduce((box, [type]) => (box ? child(view, box, type) : null), mdia);
    const stsd = stbl && child(view, stbl, "stsd");
    if (!stsd || stsd.body + 16 > stsd.end) return { handler, format: null, colr: null };
    const entry = stsd.body + 8;
    const entrySize = view.getUint32(entry);
    const format = fourcc(view, entry + 4);
    let colr = null;
    if (handler === "vide") {
        // VisualSampleEntry: 8 header + 78 fixed bytes, then its boxes (avcC, colr, ...).
        const inner = { body: entry + 86, end: Math.min(stsd.end, entry + entrySize) };
        const found = inner.body < inner.end ? boxes(view, inner.body, inner.end).find((item) => item.type === "colr") : null;
        if (found && found.body + 10 <= found.end && fourcc(view, found.body) === "nclx") {
            colr = { transfer: view.getUint16(found.body + 6) };
        }
    }
    return { handler, format, colr };
}

/**
 * Reads the file's head. `{ direct: true }` when every byte rule holds,
 * else `{ direct: false, reason }`. Never throws.
 */
export async function inspectMP4(file) {
    try {
        const view = new DataView(await file.slice(0, HEAD_BYTES).arrayBuffer());
        const top = boxes(view, 0, view.byteLength);
        if (top[0]?.type !== "ftyp") return { direct: false, reason: "not_mp4" };
        const moovIndex = top.findIndex((box) => box.type === "moov");
        const mdatIndex = top.findIndex((box) => box.type === "mdat" || box.type === "moof");
        if (moovIndex < 0 || (mdatIndex >= 0 && mdatIndex < moovIndex)) return { direct: false, reason: "not_fast_start" };
        const moov = top[moovIndex];
        if (!moov.complete) return { direct: false, reason: "not_fast_start" };
        if (child(view, moov, "mvex")) return { direct: false, reason: "fragmented" };
        const entries = boxes(view, moov.body, moov.end).filter((box) => box.type === "trak").map((trak) => trackEntry(view, trak)).filter(Boolean);
        const video = entries.find((entry) => entry.handler === "vide");
        const audio = entries.find((entry) => entry.handler === "soun");
        if (!video || !["avc1", "hvc1"].includes(video.format)) return { direct: false, reason: "codec" };
        if (audio && audio.format !== "mp4a") return { direct: false, reason: "audio_codec" };
        if (video.colr && [16, 18].includes(video.colr.transfer)) return { direct: false, reason: "hdr" };
        return { direct: true };
    } catch (_) {
        return { direct: false, reason: "unreadable" };
    }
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
export async function videoPath(opened, config, { ingest }) {
    const limits = directLimits(config);
    // A QuickTime file is never sent as an MP4, whatever its boxes say: when unsure, the ingest.
    const quickTime = /quicktime/i.test(opened.file.type || "") || /\.mov$/i.test(opened.file.name || "");
    const head = quickTime ? { direct: false, reason: "quicktime" } : await inspectMP4(opened.file);
    const fits = opened.durationMs && opened.durationMs <= limits.maxDurationMs && opened.file.size <= limits.maxBytes;
    if (head.direct && fits && opened.poster) return { path: "direct" };
    if (ingest) return { path: "ingest" };
    // The iPhone's lines: a plain MP4 that is only too long or large, else unreadable.
    if (head.direct && opened.poster && !fits) return { path: null, refusal: "This video is too long or too large." };
    return { path: null, refusal: "This upload couldn't be processed. Choose the media again." };
}
