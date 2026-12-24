// Watches the player: camera pictures come in, numbers go out, and nothing here is
// kept or sent anywhere. Runs in a worker (tracker-worker.js), or on a small page of
// its own (tracker-page.js) in browsers whose workers have no graphics.
import { FaceLandmarker, FilesetResolver, HandLandmarker, PoseLandmarker } from '../../assets/weekly-game/mediapipe-0.10.32/vision_bundle.mjs';
import { BODY_MODEL, FACE_MODEL, HAND_MODEL, READER, unpacked } from '../../app/weekly-game/reader-files.js';
import { slowPhone } from './slow-phone.js';

const root = new URL(READER, location.origin).href;
let chip = 'CPU', make, pose, hands, oneHand, face, canvas, isSlow, bodyTries = 0, ready = false, compared = false, sawTwo = false, lookedForTwoAt = -Infinity;
const inPicture = p => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;

async function load({ hands: follow = 'wrists', oneHand: oneIsEnough = false, face: wantsFace = false, chip: wanted = 'CPU' }) {
    chip = wanted;
    const files = await FilesetResolver.forVisionTasks(root + 'wasm');
    make = (Task, file, options) => Task.createFromOptions(files, {
        canvas: canvas(), baseOptions: { delegate: chip, ...(typeof file === 'string' ? { modelAssetPath: root + file } : { modelAssetBuffer: file }) }, runningMode: 'VIDEO', ...options,
    });
    if (follow === 'wrists') pose = await bodyReader();
    if (follow === 'centers') {
        const response = await fetch(root + HAND_MODEL);
        if (!response.ok) throw new Error(HAND_MODEL);
        const file = await unpacked(new Uint8Array(await response.arrayBuffer()));
        hands = await make(HandLandmarker, file.slice(), { numHands: 2 });
        if (oneIsEnough) oneHand = await make(HandLandmarker, file, { numHands: 1 });
        else if (chip === 'CPU') isSlow = slowPhone();
    }
    if (wantsFace) face = await make(FaceLandmarker, FACE_MODEL, { numFaces: 1, outputFaceBlendshapes: true });
    // The graphics chip builds its programs on the first look; better now than on the player's first picture.
    if (chip === 'GPU') for (const reader of [pose, hands, oneHand, face]) reader?.detectForVideo(new ImageData(64, 64), 1);
}

const bodyReader = () => make(PoseLandmarker, BODY_MODEL, { numPoses: 1, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5, outputSegmentationMasks: false });

/** The iPhone's "hands" profile: out past the wrist, 65% of the way to the middle knuckle (CameraWristPoseDetector). */
const handCenter = points => ({ x: points[0].x * 0.35 + points[9].x * 0.65, y: points[0].y * 0.35 + points[9].y * 0.65 });

// The same place from the body reader, whose two knuckles (first and last) sit either side of the middle one.
const bodyHandCenter = (body, i) => ({ x: body[i].x * 0.35 + (body[i + 2].x + body[i + 4].x) * 0.325, y: body[i].y * 0.35 + (body[i + 2].y + body[i + 4].y) * 0.325 });

// Until it finds a second hand, the two-hand reader searches the whole picture on every look,
// which costs twice as much. A one-hand game searches this often instead, and follows both while both are up.
const LOOK_FOR_TWO_MS = 700, BODY_TRIES = 6;

/** Loads the body reader for a two-hand game on a slow phone. If it can't, the game goes on as it was. */
const tryTheBody = () => bodyReader().then(reader => { pose = reader; }, () => {});

/** Wrists, or hand centres where the body reader stands in for the hand reader. */
function findBody(image, timestamp) {
    const body = pose.detectForVideo(image, timestamp).landmarks[0];
    return (body ? [15, 16] : []).filter(i => body[i].visibility >= 0.5 && (body[i].presence ?? 1) >= 0.5)
        .map(i => isSlow ? bodyHandCenter(body, i) : body[i]).filter(inPicture);
}

function findHands(image, timestamp) {
    const seen = pose ? findBody(image, timestamp) : [];
    if (!hands) return seen;
    // It takes over once it has found both hands itself, and is let go if it can't.
    if (seen.length === 2) { hands.close(); hands = null; return seen; }
    if (pose && ++bodyTries === BODY_TRIES) { pose.close(); pose = null; }
    const both = !oneHand || sawTwo || timestamp - lookedForTwoAt >= LOOK_FOR_TWO_MS, started = performance.now();
    if (both) lookedForTwoAt = timestamp;
    const found = (both ? hands : oneHand).detectForVideo(image, timestamp).landmarks;
    sawTwo = found.length === 2;
    // Beside a graphics chip on trial it keeps reading hands, so the two can be compared.
    if (sawTwo && !compared && isSlow?.(performance.now() - started)) void tryTheBody();
    return found.map(handCenter);
}

function findFace(image, timestamp, mirrored) {
    const { faceLandmarks: [found], faceBlendshapes: [shapes] = [] } = face.detectForVideo(image, timestamp);
    if (!found) return null;
    const points = new Float32Array(found.length * 2);
    found.forEach((p, i) => { points[i * 2] = mirrored ? p.x : 1 - p.x; points[i * 2 + 1] = p.y; });
    return { points, jaw: shapes?.categories.find(c => c.categoryName === 'jawOpen')?.score ?? 0 };
}

function hasGraphics() {
    try { const c = canvas(); return Boolean(c.getContext('webgl2') || c.getContext('webgl')); } catch (_) { return false; }
}

/** Answers `init` and `frame` messages on `port`. `makeCanvas` gives the reader somewhere to draw. */
export function watch(port, makeCanvas) {
    canvas = () => {
        const made = makeCanvas();
        // A phone can take its graphics back at any moment, and the reader never recovers from that.
        if (chip === 'GPU') made.addEventListener('webglcontextlost', () => port.postMessage({ type: 'error', loaded: ready }));
        return made;
    };
    port.onmessage = async ({ data }) => {
        try {
            if (data.type === 'init') {
                // The reader uploads each picture as a texture, so it can't look without graphics.
                if (!hasGraphics()) { port.postMessage({ type: 'no-graphics' }); return; }
                await load(data); ready = true;
                port.postMessage({ type: 'ready' });
            } else if (data.type === 'frame') {
                const { image, timestamp, mirrored = true } = data, started = performance.now();
                compared = data.compared === true;
                try {
                    // As the player sees it: the front camera's picture is mirrored. Coordinates
                    // start at the bottom left, and hands are in screen order.
                    const seen = findHands(image, timestamp).filter(inPicture).map(p => ({ x: mirrored ? 1 - p.x : p.x, y: 1 - p.y }))
                        .sort((a, b) => a.x - b.x).flatMap(p => [p.x, p.y]);
                    const found = face ? findFace(image, timestamp, mirrored) : undefined;
                    // Every hand found, including a lone one, for games played with one hand.
                    port.postMessage({ type: 'sample', timestamp, pair: seen.length === 4 ? seen : null, hands: seen, face: found, ms: performance.now() - started }, found ? [found.points.buffer] : []);
                } finally { image.close(); }
            }
        } catch (_) { port.postMessage({ type: 'error', loaded: ready }); }
    };
}
