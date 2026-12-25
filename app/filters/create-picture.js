// Make a Filter's picture on the sheet: "Use a photo", then the "Use your
// picture?" card, then what it becomes (CameraFilterCreateView+Picture,
// CameraFilterPictureLookCard), and the crop (CameraFilterCropView).
import { setRuntimeStyles } from "../runtime-style.js";
import { action, backTitle, el, quiet, smallSheet, spinner } from "./create-sheet.js";
import { COLORS_ONLY, pictureRefusal } from "./create-job.js";
import { adjusted, cropPicture, cropRect, NOT_OPENED, openPicture, WHOLE } from "./picture.js";

const EXAMPLE = new URL("../../assets/app/filter-example.webp", import.meta.url).href;
const ACCEPT = "image/*,.heic,.heif";

/** CameraFilterPictureCardCopy: each kind's name, line and mark. */
const KINDS = {
    mask: { title: "Become it", line: (noun) => noun ? `You'll become the ${noun}` : "You'll become this character", icon: "smile" },
    wear: { title: "Wear it", line: (noun) => noun ? `You'll wear the ${noun}` : "You'll wear it", icon: "eye" },
    sticker: { title: "Sticker", line: () => "It'll float by your face", icon: "star" },
    background: { title: "Background", line: () => "It'll go behind you", icon: "photo" },
    filter: { title: "Filter", line: () => "We'll make a filter from its colors", icon: "filters" },
};
export const knownKind = (kind) => kind in KINDS ? kind : "filter";

/** The browser's own picker. Resolves the picked file, or null. */
export function pickPicture() {
    return new Promise((resolve) => {
        const input = el("input", { type: "file", accept: ACCEPT, on: {
            change: () => resolve(input.files[0] || null), cancel: () => resolve(null),
        } });
        // Tests and older browsers need it in the page while it is open.
        input.hidden = true;
        document.body.append(input);
        input.addEventListener("change", () => input.remove());
        input.addEventListener("cancel", () => input.remove());
        input.click();
    });
}
export async function examplePicture() {
    const response = await fetch(EXAMPLE);
    if (!response.ok) throw new Error(NOT_OPENED);
    return openPicture(await response.blob());
}
/** A picture ready to use: what is cropped, how, and the square that is sent. */
export async function preparePicture(source, crop = WHOLE) {
    const blob = await cropPicture(source, crop);
    if (!blob) throw new Error(NOT_OPENED);
    return { source, crop, blob, url: URL.createObjectURL(blob) };
}

/** "Use a photo", large, at the top of the sheet. */
export const pictureTarget = ({ preparing, pick, example }) => el("div", { class: "filter-picture-target" },
    el("button", { class: "filter-pick", disabled: preparing, "aria-label": "Use a photo", "aria-description": "Pick a photo or meme from your library.", on: { click: pick } },
        el("span", { class: "filter-pick-mark", "aria-hidden": "true", ...(preparing ? {} : { icon: "photo-plus" }) }, preparing && spinner()),
        el("span", { class: "filter-pick-words" }, el("span", { class: "filter-title", text: "Use a photo" }), el("span", { class: "filter-line", text: "Pick a photo or meme from your library." }))),
    quiet("Use example picture", example, { disabled: preparing }));

const thumbnail = (url) => el("img", { src: url, alt: "", decoding: "async" });
/** Its square (a tap edits the crop) with the × that takes it away. */
const croppable = (picture, { crop, remove }) => el("div", { class: "filter-thumb-holder" },
    el("button", { class: "filter-thumb", "aria-label": "Edit crop", disabled: !picture.source, on: { click: crop } }, thumbnail(picture.url)),
    el("button", { class: "filter-thumb-remove", "aria-label": "Remove picture", on: { click: remove } }, el("span", { icon: "close" })));

/** "Use your picture?": the consent in full, so a tap on a button is the yes. */
export function pictureCard({ picture, count, out, use, colors, crop, remove }) {
    const softened = out ? " is-softened" : "";
    return el("section", { class: "filter-card" },
        el("div", { class: "filter-card-top" }, croppable(picture, { crop, remove }), el("div", { class: "filter-card-words" },
            el("h3", { class: "filter-title", text: "Use your picture?" }),
            el("p", { class: "filter-line", text: "Photos of people only give their colors. Add words to say what to make." }),
            el("p", { class: "filter-line", text: "Valid sends your picture to the services we use to make and check filters." }))),
        el("div", { class: `filter-card-buttons${softened}` }, action("Turn into a filter", use), action("Use its colors", colors, { flat: true })),
        count && el("p", { class: "filter-count", text: count }));
}

/**
 * What it becomes. `look`: { phase: "checking" | "ready" | "refused", kind, noun, choices, reason, making }.
 */
export function lookCard({ picture, look, choose, make, colors, cancel }) {
    const checking = look.phase === "checking", refusal = look.phase === "refused" ? pictureRefusal(look.reason) : null, kind = KINDS[look.kind];
    const title = checking ? "Checking your picture…" : refusal?.title || kind.title, line = checking ? null : refusal?.message || kind.line(look.noun);
    const others = look.phase === "ready" && !look.making ? look.choices.filter((one) => one !== look.kind) : [];
    return el("section", { class: "filter-card" },
        el("div", { class: "filter-card-top" },
            el("div", { class: "filter-thumb-holder", "aria-hidden": "true" }, el("span", { class: "filter-thumb is-whole" }, thumbnail(picture.url)), look.phase === "ready" && el("span", { class: "filter-thumb-kind", icon: kind.icon })),
            el("div", { class: "filter-card-words" },
                el("div", { role: "status", class: "filter-card-words" }, el("h3", { class: `filter-title${checking ? " is-small" : ""}`, text: title }), line && el("p", { class: "filter-line", text: line })),
                checking && el("div", { class: "filter-checking" }, spinner(), quiet("Cancel", cancel)))),
        refusal && action(COLORS_ONLY, colors),
        look.phase === "ready" && look.making && el("p", { class: "filter-making-now" }, spinner(), "Making your filter…"),
        others.length > 0 && el("div", { class: "filter-chips" }, others.map((one) => el("button", { class: "filter-chip", on: { click: () => choose(one) } }, el("span", { icon: KINDS[one].icon, "aria-hidden": "true" }), KINDS[one].title))),
        look.phase === "ready" && !look.making && action("Make it", make));
}

const STEP = 0.05, ZOOM = 1.1;
const ADJUSTMENTS = [
    ["Move picture left", "arrow-left", { dx: -STEP }], ["Move picture right", "arrow-right", { dx: STEP }], ["Move picture up", "send", { dy: -STEP }],
    ["Move picture down", "down", { dy: STEP }], ["Zoom out", null, { zoom: 1 / ZOOM }], ["Zoom in", "plus", { zoom: ZOOM }],
];

/** The crop, full height. Resolves the picture with its new square, or null. */
export const cropSheet = (picture) => smallSheet("filter-crop", (done, id, content) => {
    let { source, crop } = picture, busy = false;
    const pointers = new Map(), canvas = el("canvas", { class: "filter-crop-picture", role: "img", "aria-label": "Reference crop" }), problem = el("p", { role: "status", hidden: true });
    const box = el("div", { class: "filter-crop-box" }, canvas), use = action("Use this crop", () => void accept()), change = el("button", { class: "filter-quiet filter-crop-change", icon: "photo", on: { click: () => void replace() } }, el("span", { text: "Change picture" }));
    const say = (text) => { problem.textContent = text; problem.hidden = !text; };
    const lock = (value) => { busy = value; use.disabled = change.disabled = value; };
    function draw() {
        const side = Math.round(canvas.clientWidth * Math.min(3, devicePixelRatio || 1));
        if (!side) return;
        if (canvas.width !== side) canvas.width = canvas.height = side;
        const cut = cropRect(crop, source);
        canvas.getContext("2d").drawImage(source, cut.x, cut.y, cut.side, cut.side, 0, 0, side, side);
    }
    function move(by) { crop = adjusted(crop, source, by); draw(); }

    const middle = () => {
        const [a, b = a] = [...pointers.values()];
        return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.hypot(a.x - b.x, a.y - b.y) };
    };
    canvas.addEventListener("pointerdown", (event) => {
        canvas.setPointerCapture(event.pointerId);
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    });
    canvas.addEventListener("pointermove", (event) => {
        if (!pointers.has(event.pointerId)) return;
        const before = middle();
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const after = middle(), side = canvas.clientWidth || 1;
        move({ dx: (after.x - before.x) / side, dy: (after.y - before.y) / side, zoom: before.apart && after.apart ? after.apart / before.apart : 1 });
    });
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) canvas.addEventListener(name, (event) => pointers.delete(event.pointerId));
    canvas.addEventListener("wheel", (event) => { event.preventDefault(); move({ zoom: Math.exp(-event.deltaY / 300) }); }, { passive: false });

    async function replace() {
        const file = await pickPicture();
        if (!file || busy) return;
        lock(true);
        say("");
        try { source = await openPicture(file); crop = WHOLE; draw(); } catch (error) { say(error.message); }
        lock(false);
    }
    async function accept() {
        if (busy) return;
        lock(true);
        try { return done(await preparePicture(source, crop)); } catch (_) { say(NOT_OPENED); }
        lock(false);
    }
    const parts = [
        backTitle(id, "Crop your picture", () => done(), { after: true }), el("p", { text: "Drag to move. Pinch to zoom." }), box, problem,
        el("div", { class: "filter-crop-steps", role: "group", "aria-label": "Fine adjustments" }, ADJUSTMENTS.map(([label, icon, by]) => el("button", { "aria-label": label, icon, on: { click: () => move(by) } }, !icon && el("i", { class: "filter-minus" })))),
        change, use];
    new ResizeObserver(() => {
        // As wide as there is room, never more than a little over half the height.
        setRuntimeStyles(box, { "--side": `${Math.min(box.clientWidth, Math.max(96, content.clientHeight * 0.55))}px` });
        draw();
    }).observe(content);
    return parts;
});
