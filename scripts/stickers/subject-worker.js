import { FaceDetector, FilesetResolver, PoseLandmarker } from '../../assets/weekly-game/mediapipe-0.10.32/vision_bundle.mjs';

const MODELS = '/assets/weekly-game/mediapipe-0.10.32/';
const TILE = 256;

// The face model sees a photo at 128 pixels, where somebody small behind the
// person is lost: then it looks at nine overlapping quarters of it, closer.
function onePerson(faces, image) {
    const [face, another] = faces.detect(image).detections;
    if (!face || another) return false;
    const { originX, originY, width, height } = face.boundingBox;
    const side = Math.max(image.width, image.height) / 2, canvas = new OffscreenCanvas(TILE, TILE), context = canvas.getContext('2d');
    for (let row = 0; row < 3; row++) for (let column = 0; column < 3; column++) {
        const left = (image.width - side) * column / 2, top = (image.height - side) * row / 2;
        context.clearRect(0, 0, TILE, TILE);
        context.drawImage(image, left, top, side, side, 0, 0, TILE, TILE);
        for (const { boundingBox: box } of faces.detect(canvas).detections) {
            const x = left + (box.originX + box.width / 2) * side / TILE, y = top + (box.originY + box.height / 2) * side / TILE;
            // The same face again, or a part of it, is not somebody else.
            if (Math.abs(x - originX - width / 2) > width * .75 || Math.abs(y - originY - height / 2) > height * .75) return false;
        }
    }
    return true;
}

// Finds the person in one still photo, on the device: a mask (0 to 1), or none
// unless there is exactly one face and one body. Faces first, a small model:
// the body model misses a second person that the face model sees, and a photo
// of nobody or of a group never waits for it. An image's width must be a
// multiple of four, or the runtime stops.
self.onmessage = async ({ data }) => {
    try {
        const root = new URL(MODELS, self.location.origin).href;
        const fileset = await FilesetResolver.forVisionTasks(root + 'wasm');
        const options = (model) => ({ canvas: new OffscreenCanvas(1, 1), baseOptions: { modelAssetPath: root + model, delegate: 'CPU' }, runningMode: 'IMAGE' });
        const faces = await FaceDetector.createFromOptions(fileset, options('face_detector.tflite'));
        const one = onePerson(faces, data.image);
        faces.close();
        if (!one) return self.postMessage({ mask: null });
        const bodies = await PoseLandmarker.createFromOptions(fileset, { ...options('pose_landmarker_lite.task'), numPoses: 2, outputSegmentationMasks: true });
        const [mask, another] = bodies.detect(data.image).segmentationMasks || [];
        if (!mask || another) return self.postMessage({ mask: null });
        const values = new Float32Array(mask.getAsFloat32Array());
        self.postMessage({ mask: { width: mask.width, height: mask.height, values } }, [values.buffer]);
    } catch (_) { self.postMessage({ mask: null }); }
};
