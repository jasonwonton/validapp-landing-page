import { FilesetResolver, PoseLandmarker } from '../../assets/weekly-game/mediapipe-0.10.32/vision_bundle.mjs';

// Where a person is in a piece of the camera's picture, for a made filter's
// background (app/filters/person-finder.js). Pictures arrive small, one at a
// time, their width a multiple of four; only a mask leaves the worker, 0 to
// 255 a pixel. The model finds one person well and a second one badly, so with
// several each is looked at alone, as a still: there is no one to follow.
let detector, runningMode = 'VIDEO', lastTimestamp = -1;
self.onmessage = async ({ data }) => {
    if (data.type === 'init') {
        try {
            const root = new URL('/assets/weekly-game/mediapipe-0.10.32/', self.location.origin).href;
            const fileset = await FilesetResolver.forVisionTasks(root + 'wasm');
            detector = await PoseLandmarker.createFromOptions(fileset, {
                canvas: new OffscreenCanvas(1, 1), baseOptions: { modelAssetPath: root + 'pose_landmarker_lite.task', delegate: 'CPU' },
                runningMode, numPoses: 1, outputSegmentationMasks: true,
            });
            self.postMessage({ type: 'ready' });
        } catch (_) { self.postMessage({ type: 'error', stage: 'init' }); }
        return;
    }
    if (data.type !== 'frame') return;
    const { image, timestamp } = data;
    try {
        const wanted = data.alone ? 'VIDEO' : 'IMAGE';
        if (wanted !== runningMode) { await detector.setOptions({ runningMode: wanted }); runningMode = wanted; }
        lastTimestamp = Math.max(lastTimestamp + 1, Math.round(timestamp));
        const { segmentationMasks: masks = [] } = data.alone ? detector.detectForVideo(image, lastTimestamp) : detector.detect(image);
        const pixels = masks.length ? Uint8Array.from(masks[0].getAsFloat32Array(), (value) => value * 255) : null;
        const { width = 0, height = 0 } = masks[0] || {};
        for (const mask of masks) mask.close();
        self.postMessage({ type: 'mask', timestamp, pixels, width, height }, pixels ? [pixels.buffer] : []);
    } catch (_) {
        self.postMessage({ type: 'error', stage: 'frame' });
    } finally { image.close?.(); }
};
