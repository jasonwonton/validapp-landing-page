// Where the person is in the live picture, for backgrounds and parts behind
// them: the pose model the site already has, in a worker of its own, ten small
// looks a second. Started only by a filter that needs it. Frames never leave
// the device. Until a first mask arrives, and where the phone is too slow,
// there is none: the filter is then shown without its background.
import { clamp } from "./face-mesh.js";
import { PERSON_FINDER_URL } from "./person-asset.js";

const WIDTH = 256, EVERY_MS = 100, START_MS = 45_000, LOST_MS = 4_000, TOO_SLOW_MS = 400, IDLE_MS = 30_000;
/** Seconds: how fast a background comes, and how old a mask may be before it goes. */
const APPEAR = .25, FRESH = .5, GONE = 1;
/** How far a piece reaches past its own part, in pixels of the mask. */
const OVERLAP = 16;
/** How much of a new mask is taken: the rest is the last one's, so edges don't shimmer. */
const TAKE = .7;

// One worker for the page, kept for half a minute after its last filter: a
// retake or another filter doesn't load the model again.
let finder = null, tooSlow = false;
function borrow() {
    if (!finder) {
        const worker = new Worker(PERSON_FINDER_URL), mine = finder = { worker, users: 0, idle: 0, onmessage: null, ready: null };
        mine.ready = new Promise((resolve) => {
            const timer = setTimeout(() => settle(false), START_MS);
            const settle = (value) => { clearTimeout(timer); resolve(value); if (!value) drop(mine); };
            worker.onerror = () => { settle(false); mine.onmessage?.({ type: "error" }); };
            worker.onmessage = ({ data }) => {
                if (data.type === "ready") settle(true);
                else if (data.stage === "init") settle(false);
                else mine.onmessage?.(data);
            };
        });
        worker.postMessage({ type: "init" });
    }
    clearTimeout(finder.idle); finder.users += 1;
    return finder;
}
function drop(one) { one.worker.terminate(); if (finder === one) finder = null; }
function giveBack(one) { one.users -= 1; if (!one.users) one.idle = setTimeout(() => drop(one), IDLE_MS); }

/** Small phones don't start it: under 4 GB, or fewer than four cores. */
export const canFindPeople = () => !tooSlow && !(navigator.deviceMemory < 4) && !(navigator.hardwareConcurrency < 4);

const middle = (face) => face && { x: face.bounds.x + face.bounds.width / 2, y: face.bounds.y + face.bounds.height / 2 };

/** Whether a mask has the middle of every face in it: someone it missed would be painted over by the background. */
export function hasEveryone({ pixels, width, height }, faces) {
    return faces.every(({ x, y }) => {
        const across = Math.round(x * width), down = Math.round(y * height);
        return across < 0 || down < 0 || across >= width || down >= height || pixels[down * width + across] > 140;
    });
}

/**
 * One upright piece of the mask for each face, left to right: `own`, the part
 * it answers for (up to halfway to the next face), and `from` and `width`, the
 * wider piece that is looked at. One piece, the whole picture, for one person.
 */
export function columns(faces) {
    // Faces above each other share a piece.
    const across = faces.map(({ x }) => x * WIDTH).sort((a, b) => a - b).filter((x, i, all) => !i || x - all[i - 1] > WIDTH * .1);
    return (across.length ? across : [WIDTH / 2]).map((x, i, all) => {
        const own = [i ? Math.round((all[i - 1] + x) / 2) : 0, i < all.length - 1 ? Math.round((x + all[i + 1]) / 2) : WIDTH];
        const width = Math.min(WIDTH, 4 * Math.ceil((own[1] - own[0] + (all.length > 1 ? 2 * OVERLAP : 0)) / 4));
        return { own, width, from: clamp(own[0] - OVERLAP, 0, WIDTH - width) };
    });
}

export function createPersonFinder() {
    const one = borrow(), trips = [];
    let ready = false, failed = false, closed = false, busy = false, sent = null, turn = 0, lastSent = -Infinity, lastTime = -1, lost = 0;
    let faces = [], pixels = null, height = 0, version = 0, face = null, seenAt = -Infinity, everyone = false, shown = 0, shownAt = null;
    void one.ready.then((value) => { ready = value; if (!value) failed = true; });
    function giveUp() { failed = true; pixels = null; }
    const heard = one.onmessage = (data) => {
        // Not one the last filter asked for.
        if (data.type === "mask" && data.timestamp !== sent?.now) return;
        clearTimeout(lost); busy = false;
        if (data.type !== "mask") return;
        trips.push(performance.now() - sent.at);
        if (trips.length > 9) trips.shift();
        if (trips.length === 9 && [...trips].sort((a, b) => a - b)[4] > TOO_SLOW_MS) { tooSlow = true; giveUp(); return; }
        if (!data.pixels) return;
        // Joined to the last one, unless that is old or another shape.
        const { column: { own, from }, faces: there, now } = sent, old = pixels?.length === WIDTH * data.height && now / 1000 - seenAt < FRESH;
        if (!old) pixels = new Uint8Array(WIDTH * data.height);
        for (let y = 0; y < data.height; y++) for (let x = own[0]; x < own[1]; x++) {
            const i = y * WIDTH + x, value = data.pixels[y * data.width + x - from];
            pixels[i] = old ? pixels[i] + (value - pixels[i]) * TAKE : value;
        }
        height = data.height; version += 1; seenAt = now / 1000;
        // With several people the picture isn't moved along with one of them.
        face = there.length > 1 ? null : there[0] ?? null;
        // Someone who isn't in it yet: the background goes until they are.
        everyone = hasEveryone({ pixels, width: WIDTH, height }, there);
    };
    return {
        get failed() { return failed; },
        giveUp,
        /** The faces in the picture: a friend isn't part of the background. */
        people(seen) { faces = seen.map(middle); },
        /** Every live frame: looks again when it is time. */
        look(video, time) {
            const now = time * 1000, { videoWidth, videoHeight } = video;
            if (!ready || failed || busy || now - lastSent < EVERY_MS || video.currentTime === lastTime || !videoWidth) return;
            busy = true; lastSent = now; lastTime = video.currentTime;
            const pieces = columns(faces), column = pieces[turn++ % pieces.length], there = faces, scale = videoWidth / WIDTH;
            createImageBitmap(video, column.from * scale, 0, column.width * scale, videoHeight, { resizeWidth: column.width, resizeHeight: Math.max(4, Math.round(videoHeight / scale)), resizeQuality: "medium" }).then((image) => {
                if (closed || failed) { image.close(); busy = false; return; }
                sent = { now, column, faces: there, at: performance.now() };
                lost = setTimeout(() => { busy = false; }, LOST_MS);
                one.worker.postMessage({ type: "frame", image, timestamp: now, alone: pieces.length === 1 }, [image]);
            }, () => { busy = false; });
        },
        /** The mask for the part `crop` of the video, moved along with the face since it was made; null without one. */
        mask(time, { crop, video, mirrored = false, still = false, main = null }) {
            const age = time - seenAt, there = pixels && age < GONE;
            if (!still) {
                const step = shownAt === null ? 0 : clamp(time - shownAt, 0, .2) / APPEAR;
                shownAt = time; shown = there ? clamp(shown + (age < FRESH && everyone ? step : -step), 0, 1) : 0;
            }
            if (!there || shown <= .004) return null;
            const now = middle(main), dx = now && face ? clamp(now.x - face.x, -.12, .12) : 0, dy = now && face ? clamp(now.y - face.y, -.12, .12) : 0;
            return {
                data: pixels, width: WIDTH, height, version, flip: mirrored ? 1 : 0, amount: shown,
                crop: [crop.x / video.videoWidth - dx, crop.y / video.videoHeight - dy, crop.width / video.videoWidth, crop.height / video.videoHeight],
            };
        },
        /** For the tests' numbers. */
        stats: () => ({ looks: version, tripMs: trips.length ? Math.round([...trips].sort((a, b) => a - b)[trips.length >> 1]) : null, everyone }),
        destroy() { closed = true; clearTimeout(lost); if (one.onmessage === heard) one.onmessage = null; giveBack(one); },
    };
}
