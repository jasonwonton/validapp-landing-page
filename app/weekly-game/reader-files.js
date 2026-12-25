// The camera reader's own files. The hand model travels a quarter smaller where the browser can unpack it.
export const READER = '/assets/weekly-game/mediapipe-0.10.32/';
export const HAND_MODEL = 'DecompressionStream' in globalThis ? 'hand_landmarker.task.gz' : 'hand_landmarker.task';
export const BODY_MODEL = 'pose_landmarker_lite.task', FACE_MODEL = 'face_landmarker.task', PROGRAM = ['wasm/vision_wasm_internal.wasm', 'wasm/vision_wasm_internal.js'];

/** Unpacks a model, unless the server or browser already has. */
export async function unpacked(bytes) {
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
