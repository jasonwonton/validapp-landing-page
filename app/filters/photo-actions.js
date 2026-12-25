// What the review offers after a photo taken with a filter somebody made
// (iPhone CameraFilterPhotoActions): Send photo, Post it, Save photo and Back
// to camera, in place of the usual tools (explore.css hides those while this
// is there). The camera puts it in its review and does the work.
import { action, ensureFilterStyles, make } from "./page.js";

const COPY = Object.freeze({ title: "Photo preview", send: "Send photo", post: "Post it", save: "Save photo", saved: "Photo saved.", back: "Back to camera" });

// Asked for with the module, so the first photo's review isn't drawn without them.
const styles = ensureFilterStyles();

/**
 * @param {{ saved?: boolean, retake: () => void, save: () => void, send: () => void, post?: (() => void) | null, receipt?: Element | null }} options
 *   `receipt`: Make a Filter's own bar for a filter just made, under the title
 * @returns {{ element: Element, setSaved(saved: boolean): void, setWorking(working: boolean): void, destroy(): void }}
 */
export function photoActions({ saved = false, retake, save, send, post = null, receipt = null }) {
    let pressed = null, working = false;
    const main = (label, run) => { const button = action(label, () => { pressed = button; run(); }); return button; };
    const primary = [main(COPY.send, send), post && main(COPY.post, post)].filter(Boolean);
    const keep = make("button", { onclick: save }), back = make("button", { text: COPY.back, onclick: retake });
    const element = make("section", { className: "filter-photo-actions", "aria-label": COPY.title }, [
        make("h2", { text: COPY.title }), receipt,
        make("div", { className: "filter-photo-primary" }, primary), make("div", { className: "filter-photo-quiet" }, [keep, back]),
    ]);
    function draw() {
        keep.textContent = saved ? COPY.saved : COPY.save;
        keep.disabled = saved || working;
        back.disabled = working;
        for (const button of primary) {
            button.disabled = working;
            button.setAttribute("aria-busy", String(working && button === pressed));
        }
    }
    draw();
    element.hidden = true;
    void styles.then(() => { element.hidden = false; });
    return {
        element,
        setSaved(value) { saved = Boolean(value); draw(); },
        setWorking(value) { working = Boolean(value); if (!working) pressed = null; draw(); },
        destroy() { element.remove(); },
    };
}
