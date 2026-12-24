// A Memento's side in the viewer before its full photo is here
// (SwappableChatMementoImage, MementoSwapPreview, MementoSwapNotice). Each
// composite is one camera's full frame with the other camera small inside it,
// so the side that hasn't loaded is already on screen, small: cut out and
// scaled up, it stands in until the photo arrives, with a line that says why.
// Only pictures already decoded here are drawn.

import { uiIcon } from "../ui-icons.js";

/** A quick load never flashes a line (MementoSwapNotice.slowLoadDelay). */
const SLOW_LOAD_MS = 2_000;
/** Past this the connection is the problem (ImageLoadingSession.imageDeadline). */
export const SIDE_LOAD_LIMIT_MS = 40_000;

// MementoFrameGeometry: the 1080×1440 composite and its inset.
const FRAME = { width: 1080, height: 1440 };
const INSET = { x: 684, y: 40, width: 356, height: 475, radius: 34, border: 11 };
// Half of the inset's border and the curve of its corner, left out of the cut.
const CUT_MARGIN = 16;
const OTHER = { primary: "swapped", swapped: "primary" };

const symbol = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const SYMBOLS = {
    loading: '<span class="feed-load-more-spinner" aria-hidden="true"></span>',
    // SF Symbols wifi.slash and exclamationmark.triangle.
    offline: symbol('<path d="M2.5 9.5A14 14 0 0 1 9 5.8m4.5-.2a14 14 0 0 1 8 3.9M6 13.4a9 9 0 0 1 5-2.5m4.6 1a9 9 0 0 1 2.4 1.5M9.5 17a4 4 0 0 1 5 0M4 3l16 18"/><path d="M12 20v.01"/>'),
    failed: symbol('<path d="M12 3.5 2.5 20h19Z M12 10v4.5 M12 17.4v.01"/>'),
};

/**
 * What the line over a side says (MementoSwapNotice.make), or null.
 * @param {{ load: "loading" | "loaded" | "offline" | "failed", preview: boolean, waited: boolean }} side
 */
export function sideNotice({ load, preview, waited }) {
    if (load === "loading") return waited ? { text: "Loading full photo…", retry: false } : null;
    if (load === "offline") return { text: preview ? "Offline — showing preview" : "Offline — this photo loads when you're back online", retry: true };
    if (load === "failed") return { text: preview ? "Couldn't load the full photo — showing preview" : "Couldn't load this photo", retry: true };
    return null;
}

/** The other camera inside a composite of this size, without its border; null for a picture that isn't one. */
export function insetCut(width, height) {
    if (!(width > 0 && height > 0) || Math.abs(width / height - FRAME.width / FRAME.height) >= 0.02) return null;
    const scale = width / FRAME.width;
    return {
        x: (INSET.x + CUT_MARGIN) * scale, y: (INSET.y + CUT_MARGIN) * scale,
        width: (INSET.width - CUT_MARGIN * 2) * scale, height: (INSET.height - CUT_MARGIN * 2) * scale,
    };
}

/** The connection is what's missing, not the photo (MementoSwapNotice.isOfflineError). */
export const isOfflineFailure = (error) => navigator.onLine === false || error?.timedOut === true || error?.status === 0;

// Not the one-pixel picture a chat draws in place of one that didn't load.
function copy(image) {
    if (!image?.complete || image.naturalWidth < 2) return null;
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(FRAME.width, image.naturalWidth);
    canvas.height = Math.round(canvas.width * image.naturalHeight / image.naturalWidth);
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
}

function drawFilling(context, picture, from, to) {
    const scale = Math.max(to.width / from.width, to.height / from.height);
    const width = to.width / scale, height = to.height / scale;
    context.drawImage(picture, from.x + (from.width - width) / 2, from.y + (from.height - height) / 2, width, height, to.x, to.y, to.width, to.height);
}

/** Draws a side from its own picture, or from the other side's. False when neither can. */
function drawPreview(canvas, own, other) {
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, FRAME.width, FRAME.height);
    if (own) {
        const scale = Math.min(FRAME.width / own.width, FRAME.height / own.height);
        const width = own.width * scale, height = own.height * scale;
        context.drawImage(own, (FRAME.width - width) / 2, (FRAME.height - height) / 2, width, height);
        return true;
    }
    const cut = other && insetCut(other.width, other.height);
    if (!cut) return false;
    drawFilling(context, other, cut, { x: 0, y: 0, ...FRAME });
    // As the composite draws it: the small photo, then its border on the same path.
    context.beginPath();
    context.roundRect(INSET.x, INSET.y, INSET.width, INSET.height, INSET.radius);
    context.save();
    context.clip();
    drawFilling(context, other, { x: 0, y: 0, width: other.width, height: other.height }, INSET);
    context.restore();
    context.strokeStyle = "#fff";
    context.lineWidth = INSET.border;
    context.stroke();
    return true;
}

export const mementoSideMarkup = '<div class="memento-side" data-memento-side aria-hidden="true" hidden><div><canvas width="1080" height="1440"></canvas><span></span></div></div>';
export const mementoLineMarkup = '<div class="memento-side-line" data-memento-line role="status" hidden><div><span></span></div></div>';

/** The viewer's stand-in for a side (`layer`) and the line over it (`line`). */
export function createMementoSide({ layer, line }) {
    const canvas = layer.querySelector("canvas"), mark = layer.querySelector("span"), says = line.querySelector("span");
    let pictures = {}, side = null, load = "loaded", waited = false, timer = null, tile = null;

    function paint() {
        layer.hidden = line.hidden = load === "loaded";
        if (load === "loaded") return;
        const preview = drawPreview(canvas, pictures[side], pictures[OTHER[side]]);
        layer.classList.toggle("has-preview", preview);
        mark.innerHTML = preview ? "" : load === "loading" ? SYMBOLS.loading : uiIcon("photo");
        const notice = sideNotice({ load, preview, waited });
        line.hidden = !notice;
        says.innerHTML = notice ? `${SYMBOLS[load]}<span>${notice.text}</span>${notice.retry ? '<button type="button" data-retry-viewed-memento>Retry</button>' : ""}` : "";
    }
    function set(next) { load = next; paint(); }
    function forget() {
        pictures = {};
        if (tile) tile.onload = null;
        tile = null;
    }

    return {
        /** A Memento opens: `bubble` is its picture in the chat, when it's drawn there. */
        open(bubble) {
            forget();
            side = null; load = "loaded";
            pictures.primary = copy(bubble);
        },
        /** A side starts loading; `image` still holds the one being left. */
        begin(next, image) {
            if (next !== side) {
                if (side && load === "loaded") pictures[side] = copy(image) || pictures[side];
                side = next; waited = false;
                clearTimeout(timer);
                timer = setTimeout(() => { waited = true; paint(); }, SLOW_LOAD_MS);
            }
            set("loading");
        },
        /** The posted side's small rendition, asked for only while there is nothing else to show. */
        tile(url) {
            if (!url || pictures.primary || tile) return;
            const small = tile = new Image();
            small.onload = () => { pictures.primary ||= copy(small); paint(); };
            small.src = url;
        },
        loaded() { set("loaded"); },
        fail(error) { set(isOfflineFailure(error) ? "offline" : "failed"); },
        failed: () => load === "offline" || load === "failed",
        /** Nothing of either side may stay on screen while access is checked again. */
        forget() { forget(); paint(); },
        close() {
            forget();
            clearTimeout(timer);
            side = null;
            set("loaded");
            canvas.getContext("2d").clearRect(0, 0, FRAME.width, FRAME.height);
        },
    };
}
