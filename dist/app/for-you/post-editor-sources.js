// The clip editor's files: opening one (its length, size and whether it has
// sound), and its frames for the strips. Only small parts of a file are ever
// read into memory; the video itself stays in the browser's own storage
// behind an object URL, which `release` lets go.

const FRAME = { width: 54, height: 96 };
const OPEN_TIMEOUT_MS = 15_000;

function once(target, event, timeoutMs = OPEN_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
        const finish = (settle, value) => {
            clearTimeout(timer);
            target.removeEventListener(event, ready);
            target.removeEventListener("error", failed);
            settle(value);
        };
        const ready = () => finish(resolve);
        const failed = () => finish(reject, new Error("unreadable"));
        const timer = setTimeout(() => finish(reject, new Error("timeout")), timeoutMs);
        target.addEventListener(event, ready);
        target.addEventListener("error", failed);
    });
}

// ---- WebM ----------------------------------------------------------------------------
/** An EBML number at `at`: { value, width }, `value` null for "unknown size". */
function vint(bytes, at) {
    const first = bytes[at];
    if (!first) return null;
    const width = Math.clz32(first) - 23;
    if (at + width > bytes.length) return null;
    let value = first & (0xff >> width);
    let ones = value === 0xff >> width;
    for (let index = 1; index < width; index += 1) { value = value * 256 + bytes[at + index]; ones &&= bytes[at + index] === 0xff; }
    return { value: ones ? null : value, width };
}
const isId = (bytes, at, id) => id.every((byte, index) => bytes[at + index] === byte);
const SEGMENT = [0x18, 0x53, 0x80, 0x67];
const INFO = [0x15, 0x49, 0xa9, 0x66];
const CLUSTER = [0x1f, 0x43, 0xb6, 0x75];
const idWidth = (byte) => Math.clz32(byte) - 23;

/**
 * MediaRecorder's WebM says no length, so a player can't seek in it. The
 * header's bytes with `seconds` written in (`{ head, skip }`: `head` replaces
 * the first `skip` bytes), or null when it has one or isn't laid out so.
 */
export function webmWithDuration(bytes, seconds) {
    if (!isId(bytes, 0, [0x1a, 0x45, 0xdf, 0xa3]) || !(seconds > 0)) return null;
    const header = vint(bytes, 4);
    if (header?.value == null) return null;
    let at = 4 + header.width + header.value;
    if (!isId(bytes, at, SEGMENT)) return null;
    const segment = vint(bytes, at + 4);
    // A known size would no longer be true.
    if (!segment || segment.value !== null) return null;
    at += 4 + segment.width;
    while (at + 12 < bytes.length && !isId(bytes, at, CLUSTER)) {
        const width = idWidth(bytes[at]);
        const size = vint(bytes, at + width);
        if (width > 4 || size?.value == null) return null;
        const body = at + width + size.width;
        const end = body + size.value;
        if (!isId(bytes, at, INFO)) { at = end; continue; }
        if (end > bytes.length) return null;
        let scale = 1_000_000;
        for (let item = body; item < end;) {
            const itemId = idWidth(bytes[item]);
            const itemSize = vint(bytes, item + itemId);
            if (itemSize?.value == null) return null;
            const value = item + itemId + itemSize.width;
            if (isId(bytes, item, [0x44, 0x89])) return null;
            if (isId(bytes, item, [0x2a, 0xd7, 0xb1])) scale = bytes.slice(value, value + itemSize.value).reduce((sum, byte) => sum * 256 + byte, 0);
            item = value + itemSize.value;
        }
        const duration = new Uint8Array(11);
        duration.set([0x44, 0x89, 0x88]);
        new DataView(duration.buffer).setFloat64(3, (seconds * 1e9) / scale);
        const length = new Uint8Array(8);
        new DataView(length.buffer).setUint32(4, size.value + duration.length);
        length[0] = 0x01;
        const head = new Uint8Array(at + 4 + 8 + size.value + duration.length);
        head.set(bytes.subarray(0, at + 4));
        head.set(length, at + 4);
        head.set(duration, at + 12);
        head.set(bytes.subarray(body, end), at + 12 + duration.length);
        return { head, skip: end };
    }
    return null;
}

// ---- does it have sound? ---------------------------------------------------------------
const find = (bytes, pattern, from = 0) => {
    for (let at = bytes.indexOf(pattern[0], from); at >= 0 && at + pattern.length <= bytes.length; at = bytes.indexOf(pattern[0], at + 1)) if (isId(bytes, at, pattern)) return at;
    return -1;
};
const ascii = (text) => Array.from(text, (character) => character.charCodeAt(0));

/** Whether a video file has an audio track: true, false, or null when it can't be told. */
export async function hasAudioTrack(file) {
    try {
        const head = new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer());
        if (isId(head, 0, [0x1a, 0x45, 0xdf, 0xa3])) {
            // Chrome's index at the front (SeekHead) names the cluster too: 53 ab 84 stands before it there.
            let cluster = find(head, CLUSTER);
            while (cluster >= 3 && isId(head, cluster - 3, [0x53, 0xab, 0x84])) cluster = find(head, CLUSTER, cluster + 1);
            const tracks = cluster > 0 ? head.subarray(0, cluster) : head;
            // TrackType: 2 is audio, 1 is video. Neither found, its tracks weren't read.
            if (find(tracks, [0x83, 0x81, 0x02]) >= 0) return true;
            return find(tracks, [0x83, 0x81, 0x01]) >= 0 ? false : null;
        }
        for (let at = 0, boxes = 0; at + 8 <= file.size && boxes < 64; boxes += 1) {
            const view = new DataView(await file.slice(at, at + 16).arrayBuffer());
            let size = view.getUint32(0);
            const type = String.fromCharCode(...new Uint8Array(view.buffer, 4, 4));
            if (boxes === 0 && type !== "ftyp") return null;
            if (size === 1) size = Number(view.getBigUint64(8));
            if (size === 0) size = file.size - at;
            if (size < 8) return null;
            if (type === "moov") {
                if (size > 32 * 1024 * 1024) return null;
                const moov = new Uint8Array(await file.slice(at, at + size).arrayBuffer());
                let picture = false;
                for (let box = find(moov, ascii("hdlr")); box >= 0; box = find(moov, ascii("hdlr"), box + 4)) {
                    if (isId(moov, box + 12, ascii("soun"))) return true;
                    picture ||= isId(moov, box + 12, ascii("vide"));
                }
                return picture ? false : null;
            }
            at += size;
        }
    } catch (_) { /* can't be told */ }
    return null;
}

// ---- opening ---------------------------------------------------------------------------
/** The length of what `video` plays, found by seeking past the end when the file doesn't say. */
async function lengthOf(video) {
    if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;
    const known = new Promise((resolve) => {
        const check = () => { if (Number.isFinite(video.duration) && video.duration > 0) { video.removeEventListener("durationchange", check); resolve(video.duration); } };
        video.addEventListener("durationchange", check);
        setTimeout(() => { video.removeEventListener("durationchange", check); resolve(video.currentTime || 0); }, 4000);
    });
    video.currentTime = 1e7;
    const seconds = await known;
    video.currentTime = 0;
    return seconds;
}

/**
 * Opens a file for the editor. `seconds`: a recording's own length (its file
 * may not say). `file` is what is posted, never changed; `url` is what plays.
 */
export async function openSource(file, { seconds = null, library = false, id = crypto.randomUUID(), silent = false } = {}) {
    let playable = file;
    if (seconds && /webm/i.test(file.type)) {
        const made = webmWithDuration(new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer()), seconds);
        if (made) playable = new Blob([made.head, file.slice(made.skip)], { type: file.type });
    }
    const url = URL.createObjectURL(playable);
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    video.src = url;
    const close = () => { video.removeAttribute("src"); video.load(); };
    try {
        await once(video, "loadeddata");
        const length = seconds || await lengthOf(video);
        if (!video.videoWidth || !(length > 0)) throw new Error("unreadable");
        return {
            id, file, url, library, seconds: length, width: video.videoWidth, height: video.videoHeight,
            hasAudio: silent ? false : await hasAudioTrack(file),
            release() { URL.revokeObjectURL(url); },
        };
    } catch (error) {
        URL.revokeObjectURL(url);
        throw error;
    } finally {
        close();
    }
}

/** Small frames along `from`...`to` of a source, as object URLs, made one at a time. */
export function createFrames() {
    const kept = new Map();
    let queue = Promise.resolve();
    let closed = false;
    const key = (clip) => `${clip.source}:${clip.from}:${clip.to}`;

    async function make(source, clip, entry, onFrame) {
        const count = Math.max(4, Math.min(10, Math.ceil(clip.to - clip.from)));
        const video = document.createElement("video");
        video.preload = "auto";
        video.muted = true;
        video.playsInline = true;
        video.src = source.url;
        const canvas = document.createElement("canvas");
        canvas.width = FRAME.width;
        canvas.height = FRAME.height;
        const context = canvas.getContext("2d");
        try {
            await once(video, "loadeddata");
            for (let index = 0; index < count && !closed; index += 1) {
                const seek = once(video, "seeked");
                video.currentTime = clip.from + ((index + 0.5) / count) * (clip.to - clip.from);
                await seek;
                const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
                context.drawImage(video, (canvas.width - video.videoWidth * scale) / 2, (canvas.height - video.videoHeight * scale) / 2, video.videoWidth * scale, video.videoHeight * scale);
                const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.6));
                if (!blob || closed) break;
                entry.push(URL.createObjectURL(blob));
                onFrame();
            }
        } catch (_) { /* the strip stays plain; the clip still plays */ } finally {
            video.removeAttribute("src");
            video.load();
            canvas.width = canvas.height = 0;
        }
    }

    return {
        /** The frames made so far for `clip` (a split's halves share theirs). */
        of: (clip) => kept.get(key(clip)) || [],
        request(clips, sources, onFrame) {
            for (const clip of clips) {
                const source = sources.get(clip.source);
                if (!source || kept.has(key(clip))) continue;
                const entry = [];
                const wanted = { source: clip.source, from: clip.from, to: clip.to };
                kept.set(key(clip), entry);
                queue = queue.then(() => (closed ? null : make(source, wanted, entry, () => { if (!closed) onFrame(); })));
            }
        },
        close() {
            closed = true;
            for (const entry of kept.values()) entry.forEach((url) => URL.revokeObjectURL(url));
            kept.clear();
        },
    };
}

/** One frame of `source` at `seconds`, as a JPEG at most 720 px (a draft's cover). */
export async function coverFrame(source, seconds) {
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    video.src = source.url;
    try {
        await once(video, "loadeddata");
        const { frameAt } = await import("./post-video.js");
        return await frameAt(video, seconds);
    } finally {
        video.removeAttribute("src");
        video.load();
    }
}
