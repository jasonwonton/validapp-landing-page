import { SUBJECT_WORKER_URL } from "./sticker-subject-asset.js";
import { lensSupport } from "../lenses/engine.js";

// "We found the subject" (StickerLassoEditor.automaticCutChoice): the person
// in a sticker's photo, cut out on the device with a white edge. One person,
// clearly seen: a group, a pet or an object is still drawn around.

const PHOTO_SIDE = 960;
const WAIT_MS = 15_000;

/** Is the mask one clear shape? A cut that is mostly doubt is worse than none. */
export function clearSubject({ values }) {
    let inside = 0, unsure = 0;
    for (const value of values) {
        if (value > .5) inside++;
        if (value > .1 && value < .9) unsure++;
    }
    // On 52 invented pictures good cuts reached .13, and bad ones began at .16.
    return inside > values.length * .02 && inside < values.length * .97 && unsure < inside * .15;
}

function findSubject(image, signal) {
    const scale = Math.min(1, PHOTO_SIDE / Math.max(image.width, image.height));
    // The model stops at a width that is not a multiple of four.
    const fit = (side) => Math.max(4, Math.round(side * scale / 4) * 4);
    return new Promise((resolve) => {
        const worker = new Worker(SUBJECT_WORKER_URL);
        const done = (mask) => { clearTimeout(timer); worker.terminate(); resolve(mask); };
        const timer = setTimeout(done, WAIT_MS, null);
        signal.addEventListener("abort", () => done(null), { once: true });
        worker.onerror = () => done(null);
        worker.onmessage = ({ data }) => done(data.mask);
        createImageBitmap(image, { resizeWidth: fit(image.width), resizeHeight: fit(image.height), resizeQuality: "high" })
            .then((photo) => worker.postMessage({ image: photo }, [photo]))
            .catch(() => done(null));
    });
}

const canvasOf = (width, height) => Object.assign(document.createElement("canvas"), { width, height });

/** The photo inside the mask, trimmed to it, on a white edge (StickerSubjectDetector.addingStickerOutline). */
export function cutSubject(image, { width, height, values }) {
    const pixels = new ImageData(width, height);
    let left = width, top = height, right = 0, bottom = 0;
    for (let i = 0; i < values.length; i++) {
        const sure = Math.min(1, Math.max(0, (values[i] - .35) / .3));
        if (!sure) continue;
        pixels.data[i * 4 + 3] = 255 * sure * sure * (3 - 2 * sure);
        const x = i % width, y = (i - x) / width;
        left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
    }
    const mask = canvasOf(width, height);
    mask.getContext("2d").putImageData(pixels, 0, 0);
    const cutWidth = right - left, cutHeight = bottom - top;
    const cut = canvasOf(cutWidth, cutHeight), context = cut.getContext("2d");
    context.drawImage(mask, -left, -top);
    context.globalCompositeOperation = "source-in";
    context.drawImage(image, -left, -top, width, height);
    // The shape in white, round and round behind the cut.
    const white = canvasOf(cutWidth, cutHeight), paint = white.getContext("2d");
    paint.drawImage(cut, 0, 0);
    paint.globalCompositeOperation = "source-in";
    paint.fillStyle = "#fff";
    paint.fillRect(0, 0, cutWidth, cutHeight);
    const edge = Math.max(6, Math.min(18, Math.min(cutWidth, cutHeight) * .025));
    const sticker = canvasOf(Math.ceil(cutWidth + edge * 2), Math.ceil(cutHeight + edge * 2)), out = sticker.getContext("2d");
    for (let step = 0; step < 32; step++) {
        const angle = step / 32 * Math.PI * 2;
        out.drawImage(white, edge + Math.cos(angle) * edge, edge + Math.sin(angle) * edge);
    }
    out.drawImage(cut, edge, edge);
    return sticker;
}

/**
 * Offers the cut over the sticker maker.
 * @returns {Promise<HTMLCanvasElement|null>} the sticker once "Use this cut" is tapped; null to draw instead
 */
export async function offerSubjectCut({ host, image, signal }) {
    // The first time needs the model: not on a small phone, nor when saving data.
    if (!lensSupport().supported || navigator.connection?.saveData) return null;
    const card = document.createElement("section");
    card.className = "sticker-subject";
    card.innerHTML = `<div><span class="sticker-subject-spinner" aria-hidden="true"></span><h2 role="status">Finding the subject…</h2><p>This should only take a moment.</p><button type="button" data-draw-loop>Draw my own loop</button></div>`;
    host.append(card);
    try {
        const drawing = new Promise((resolve) => {
            signal.addEventListener("abort", () => resolve(null), { once: true });
            card.querySelector("[data-draw-loop]").addEventListener("click", () => resolve(null), { once: true });
        });
        const search = new AbortController();
        const mask = await Promise.race([drawing, findSubject(image, search.signal)]);
        search.abort();
        if (!mask || !clearSubject(mask)) return null;
        const sticker = cutSubject(image, mask);
        sticker.setAttribute("aria-hidden", "true");
        card.querySelector(".sticker-subject-spinner").replaceWith(sticker);
        card.querySelector("h2").textContent = "We found the subject";
        card.querySelector("p").textContent = "Use this cut, or draw your own loop.";
        const use = document.createElement("button");
        use.type = "button";
        use.className = "primary-button";
        use.textContent = "Use this cut";
        card.querySelector("[data-draw-loop]").before(use);
        use.focus({ preventScroll: true });
        return await Promise.race([drawing, new Promise((resolve) => use.addEventListener("click", () => resolve(sticker), { once: true }))]);
    } finally {
        card.remove();
    }
}
