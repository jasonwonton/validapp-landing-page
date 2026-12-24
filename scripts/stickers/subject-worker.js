import { FaceDetector, FilesetResolver, PoseLandmarker } from '../../assets/weekly-game/mediapipe-0.10.32/vision_bundle.mjs';

// Finds the person in one still photo, on the device: a mask (0 to 1), or none
// unless there is exactly one face and one body. Faces first, a small model:
// the body model misses a second person that the face model sees, and a photo
// of nobody or of a group never waits for it.
self.onmessage = async ({ data }) => {
    try {
        const root = new URL('/assets/weekly-game/mediapipe-0.10.32/', self.location.origin).href;
        const fileset = await FilesetResolver.forVisionTasks(root + 'wasm');
        const options = (model) => ({ canvas: new OffscreenCanvas(1, 1), baseOptions: { modelAssetPath: root + model, delegate: 'CPU' }, runningMode: 'IMAGE' });
        const faces = await FaceDetector.createFromOptions(fileset, options('face_detector.tflite'));
        const people = faces.detect(data.image).detections.length;
        faces.close();
        if (people !== 1) return self.postMessage({ mask: null });
        const bodies = await PoseLandmarker.createFromOptions(fileset, { ...options('pose_landmarker_lite.task'), numPoses: 2, outputSegmentationMasks: true });
        const [mask, another] = bodies.detect(data.image).segmentationMasks || [];
        if (!mask || another) return self.postMessage({ mask: null });
        const values = new Float32Array(mask.getAsFloat32Array());
        self.postMessage({ mask: { width: mask.width, height: mask.height, values } }, [values.buffer]);
    } catch (_) { self.postMessage({ mask: null }); }
};
