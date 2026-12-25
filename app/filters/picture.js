// The picture a filter is made from (CameraFilterReferenceCrop): the one the
// person picked, never the camera's. It is drawn again here at most 1280
// points long and cut to a square, so what is sent holds no place, camera or
// other data of the file. The crop's numbers need no page: node tests load them.

export const MAX_SIDE = 1280, MAX_BYTES = 2_000_000, MAX_ZOOM = 4;
const QUALITIES = [0.85, 0.7, 0.5];
export const NOT_OPENED = "That picture couldn’t open. Choose another.";

/** The whole square in the middle. x and y are how far the picture is moved, in crop-box widths. */
export const WHOLE = Object.freeze({ x: 0, y: 0, zoom: 1 });

const clamp = (value, most) => Math.min(most, Math.max(-most, value)) || 0;

/** The picture's size in the crop box, in box widths. */
export function shownSize({ width, height }, zoom) {
    const short = Math.min(width, height);
    return { width: width / short * zoom, height: height / short * zoom };
}

/** A crop moved or zoomed, never past the picture's edge. */
export function adjusted(crop, size, { dx = 0, dy = 0, zoom = 1 } = {}) {
    const scale = Math.min(MAX_ZOOM, Math.max(1, crop.zoom * zoom)), shown = shownSize(size, scale);
    return { x: clamp(crop.x + dx, (shown.width - 1) / 2), y: clamp(crop.y + dy, (shown.height - 1) / 2), zoom: scale };
}

/** The square of the picture inside the crop box, in the picture's own points. */
export function cropRect(crop, { width, height }) {
    const exact = Math.min(width, height) / crop.zoom, side = Math.max(1, Math.floor(exact));
    const from = (length, moved) => Math.min(length - side, Math.max(0, Math.round(length / 2 - moved * exact - exact / 2)));
    return { x: from(width, crop.x), y: from(height, crop.y), side };
}

export const fitted = (width, height, most = MAX_SIDE) => {
    const scale = Math.min(1, most / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
};

/** On white: a JPEG has no see-through parts. */
function drawn(width, height, draw) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = "high";
    draw(context);
    return canvas;
}

/**
 * The picked file as a picture to crop, turned the right way up and shrunk.
 * Fails with words for the person: a HEIC this browser can't read says so,
 * as the app's other pickers do.
 */
export async function openPicture(file) {
    const { decodePhoto, imageSize, isHEIC, HEIC_MESSAGE } = await import("../camera/photo-pipeline.js");
    let photo;
    try { photo = await decodePhoto(file); } catch (_) { throw new Error(isHEIC(file) ? HEIC_MESSAGE : NOT_OPENED); }
    try {
        const { width, height } = imageSize(photo.image), size = fitted(width, height);
        return drawn(size.width, size.height, (context) => context.drawImage(photo.image, 0, 0, size.width, size.height));
    } finally { photo.release(); }
}

/** The square, as the JPEG that is sent: under 2 MB, or null. */
export async function cropPicture(picture, crop) {
    const { x, y, side } = cropRect(crop, picture);
    const square = drawn(side, side, (context) => context.drawImage(picture, x, y, side, side, 0, 0, side, side));
    for (const quality of QUALITIES) {
        const blob = await new Promise((resolve) => square.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size <= MAX_BYTES) return blob;
    }
    return null;
}
