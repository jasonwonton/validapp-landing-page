// Plays the clips as one video: each trimmed, at its speed, muted or not, in
// order, with the added sound under them (six7 ios ForYouClipPreview.swift).
// The editor's preview and the made video both play through this, so what is
// previewed is what is posted.
//
// Two <video> elements take turns: while one plays, the other waits on the
// next clip's first frame, so a phone never decodes more than two. A sound
// replaces the clips' own audio (VideoSoundOverlay's balance is 1 for a For
// You post; the camera's review can keep some of the clip's) and plays once,
// from its start, where it was put.

import { clipSeconds, continues } from "./post-editor-model.js";
import { clipVolume, soundVolume } from "./post-sound-model.js";

const END_EARLY = 0.02;
const DRIFT = 0.25;

function once(target, event, timeoutMs = 10_000) {
    return new Promise((resolve, reject) => {
        const finish = (settle, value) => { clearTimeout(timer); target.removeEventListener(event, ready); target.removeEventListener("error", failed); settle(value); };
        const ready = () => finish(resolve);
        const failed = () => finish(reject, new Error("unreadable"));
        const timer = setTimeout(() => finish(reject, new Error("timeout")), timeoutMs);
        target.addEventListener(event, ready);
        target.addEventListener("error", failed);
    });
}

/**
 * @param {object} options `host`: where the videos sit; `sources`: Map of
 *   post-editor-sources.js files; `onTime(seconds)`; `onEnd()`;
 *   `onHeld(held)`: playing was asked for but no picture is moving (starting,
 *   buffering, the app hidden, a call); `onError()`; `connect(element)`:
 *   sends an element's audio into a graph and returns its volume control.
 */
export function createClipPlayer({ host, sources, onTime = () => {}, onEnd = () => {}, onHeld = () => {}, onError = () => {}, connect = null }) {
    const videos = [0, 1].map(() => {
        const video = document.createElement("video");
        video.playsInline = true;
        video.preload = "auto";
        video.disablePictureInPicture = true;
        video.setAttribute("aria-hidden", "true");
        video.tabIndex = -1;
        host.append(video);
        return video;
    });
    const volumes = connect ? videos.map(connect) : null;
    const music = document.createElement("audio");
    music.preload = "auto";
    const musicVolume = connect ? connect(music) : null;
    let soundPlayed = false;
    music.addEventListener("playing", () => { soundPlayed = true; });

    let clips = [];
    let starts = [];
    let total = 0;
    let sound = null;
    let index = 0;
    let front = 0;
    let time = 0;
    let wanted = false;
    let held = false;
    let frame = 0;
    let serial = 0;
    let closed = false;
    let retry = 0;
    const active = () => videos[front];

    function setHeld(value) { if (held !== value) { held = value; onHeld(value); } }
    function show() { videos.forEach((video, at) => video.classList.toggle("is-front", at === front)); }

    function setUp(at, clip) {
        const video = videos[at];
        const volume = clip.muted ? 0 : sound ? clipVolume(sound.balance) : 1;
        video.muted = volumes ? false : volume === 0;
        if (volumes) volumes[at].gain.value = volume; else video.volume = volume;
        video.playbackRate = clip.speed;
    }
    function setUpSound() {
        const volume = soundVolume(sound?.balance);
        if (musicVolume) musicVolume.gain.value = volume; else music.volume = volume;
    }

    /** Puts `clip`'s file in an element, on the frame at `seconds`. */
    async function cue(at, clip, seconds) {
        const video = videos[at];
        const source = sources.get(clip.source);
        if (!source) throw new Error("missing");
        if (video.dataset.source !== clip.source) {
            video.dataset.source = clip.source;
            video.src = source.url;
            await once(video, "loadedmetadata");
        }
        setUp(at, clip);
        // Inside the last frame, never past it.
        const target = Math.min(seconds, Math.max(clip.trimStart, clip.trimEnd - 0.03));
        if (Math.abs(video.currentTime - target) > 0.005 || video.seeking) {
            const landed = once(video, "seeked");
            video.currentTime = target;
            await landed;
        }
        if (video.readyState < 2) await once(video, "canplay");
    }

    let ahead = null;
    /** The next clip's first frame, ready behind the one playing. */
    function prepareNext() {
        const next = clips[index + 1];
        const mark = serial;
        if (!next || continues(clips[index], next)) { ahead = null; return; }
        ahead = { index: index + 1, ready: cue(1 - front, next, next.trimStart).then(() => mark === serial) };
        ahead.ready.catch(() => null);
    }

    // ---- the added sound ------------------------------------------------------------------
    function soundAt(seconds) {
        if (!sound) return null;
        const into = seconds - sound.timelineStart;
        const plays = Math.min(sound.lengthSeconds ?? Infinity, Math.max(0, sound.duration - sound.startSeconds));
        return into >= -0.001 && into < plays - 0.01 ? sound.startSeconds + Math.max(0, into) : null;
    }
    function followSound() {
        const at = soundAt(time);
        if (at === null) { if (!music.paused) music.pause(); return; }
        if (music.paused) { music.currentTime = at; void music.play().catch(() => null); }
        else if (!connect && Math.abs(music.currentTime - at) > DRIFT) music.currentTime = at;
    }

    // ---- playing --------------------------------------------------------------------------
    function tick() {
        frame = 0;
        if (!wanted || closed) return;
        if (!held) {
            const clip = clips[index];
            const video = active();
            time = Math.min(total, starts[index] + Math.max(0, video.currentTime - clip.trimStart) / clip.speed);
            if (video.currentTime >= clip.trimEnd - END_EARLY || video.ended) {
                if (index + 1 >= clips.length) return finish();
                void advance();
            } else {
                followSound();
                onTime(time);
            }
        }
        frame = requestAnimationFrame(tick);
    }

    function finish() {
        wanted = false;
        time = total;
        for (const element of [...videos, music]) element.pause();
        onTime(total);
        onEnd();
    }

    async function advance() {
        const mark = serial;
        const clip = clips[index];
        const next = clips[index + 1];
        if (continues(clip, next)) { index += 1; prepareNext(); return; }
        setHeld(true);
        try {
            if (ahead?.index !== index + 1) prepareNext();
            await ahead.ready;
            if (mark !== serial || closed) return;
            const old = active();
            front = 1 - front;
            index += 1;
            time = starts[index];
            show();
            old.pause();
            await begin(mark);
            if (mark === serial && !closed) prepareNext();
        } catch (error) {
            if (mark === serial && !closed) fail(error);
        }
    }

    /** Starts the element in front (and the sound); no longer held once its picture moves. */
    async function begin(mark) {
        if (document.hidden) return;
        const video = active();
        const at = soundAt(time);
        if (at === null) music.pause();
        else if (music.paused) music.currentTime = at;
        await Promise.all([video.play(), at === null || !music.paused ? null : music.play().catch(() => null)]);
        if (mark !== serial || !wanted) { if (!wanted) { video.pause(); music.pause(); } return; }
        clearTimeout(retry);
        setHeld(false);
    }

    function fail(error) {
        wanted = false;
        for (const element of [...videos, music]) element.pause();
        onError(error);
    }

    /** Paused by something else (a call, another app's audio): tries again until it plays. */
    function resumeSoon() {
        clearTimeout(retry);
        const mark = serial;
        retry = setTimeout(() => {
            if (closed || !wanted || mark !== serial || !held) return;
            if (document.hidden) return;
            begin(mark).catch(() => resumeSoon());
        }, 700);
    }

    videos.forEach((video, at) => {
        video.addEventListener("pause", () => {
            const clip = clips[index];
            if (at !== front || !wanted || held || video.ended || (clip && video.currentTime >= clip.trimEnd - END_EARLY)) return;
            music.pause();
            setHeld(true);
            resumeSoon();
        });
        video.addEventListener("waiting", () => { if (at === front && wanted && !held) { music.pause(); setHeld(true); } });
        video.addEventListener("playing", () => {
            if (at !== front || !wanted || !held || document.hidden || video.seeking) return;
            const back = soundAt(time);
            if (back !== null && music.paused) { music.currentTime = back; void music.play().catch(() => null); }
            setHeld(false);
        });
        video.addEventListener("error", () => { if (at === front && wanted) fail(new Error("unreadable")); });
    });

    function onVisibility() {
        if (!wanted) return;
        if (document.hidden) {
            setHeld(true);
            for (const element of [...videos, music]) element.pause();
        } else {
            begin(serial).catch(() => resumeSoon());
        }
    }
    document.addEventListener("visibilitychange", onVisibility);

    // Seeks one at a time, only the latest asked for next.
    let seeking = null;
    let nextSeek = null;
    async function land(seconds) {
        const mark = (serial += 1);
        ahead = null;
        time = Math.min(total, Math.max(0, seconds));
        let at = starts.findLastIndex((start) => time >= start - 1e-6);
        at = Math.max(0, at);
        index = at;
        const clip = clips[at];
        if (!clip) return;
        const same = videos[front].dataset.source === clip.source;
        const other = videos[1 - front].dataset.source === clip.source;
        if (!same && other) { videos[front].pause(); front = 1 - front; }
        await cue(front, clip, clip.trimStart + (time - starts[at]) * clip.speed);
        if (mark !== serial || closed) return;
        videos[1 - front].pause();
        show();
        prepareNext();
    }
    function seek(seconds) {
        nextSeek = seconds;
        seeking ||= (async () => {
            try {
                while (nextSeek !== null && !closed) { const next = nextSeek; nextSeek = null; await land(next); }
            } finally { seeking = null; }
        })();
        return seeking;
    }

    return {
        /** The clips and sound to play, on the frame at `at`. */
        async load({ clips: list, sound: added = null, at = 0 }) {
            clips = list.map((clip) => ({ ...clip }));
            total = 0;
            starts = clips.map((clip) => { const start = total; total += clipSeconds(clip); return start; });
            sound = added ? { timelineStart: 0, lengthSeconds: null, ...added } : null;
            setUpSound();
            const url = added?.playURL || "";
            if (music.dataset.url !== url) {
                music.pause();
                music.dataset.url = url;
                if (url) music.src = url; else { music.removeAttribute("src"); music.load(); }
            }
            // Every element takes its clip's settings again.
            await seek(Math.min(at, Math.max(0, total - 0.05)));
        },
        async play() {
            if (!clips.length) return;
            wanted = true;
            if (seeking) await seeking;
            if (!wanted || closed) return;
            if (time >= total - 0.05) await seek(0);
            if (!wanted || closed) return;
            setHeld(true);
            await begin(serial);
            if (wanted && !frame) frame = requestAnimationFrame(tick);
        },
        pause() {
            wanted = false;
            clearTimeout(retry);
            for (const element of [...videos, music]) element.pause();
            held = false;
        },
        seek,
        /** Between the clip's own audio and the sound, heard at once. */
        setBalance(balance) {
            if (!sound) return;
            sound.balance = balance;
            setUpSound();
            if (clips[index]) setUp(front, clips[index]);
            if (ahead) setUp(1 - front, clips[ahead.index]);
        },
        /** Whether the added sound has been heard at all. */
        get soundPlayed() { return soundPlayed; },
        /** The element showing now, to draw from. */
        picture: () => active(),
        get time() { return time; },
        get total() { return total; },
        get playing() { return wanted; },
        close() {
            closed = true;
            wanted = false;
            serial += 1;
            clearTimeout(retry);
            cancelAnimationFrame(frame);
            document.removeEventListener("visibilitychange", onVisibility);
            for (const element of [...videos, music]) { element.pause(); element.removeAttribute("src"); element.load(); }
            for (const video of videos) video.remove();
        },
    };
}
