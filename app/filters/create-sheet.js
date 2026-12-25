// The sheets of Make a Filter: one over the live camera, which stays visible
// and touchable above it, and the small ones that open on top of that. Escape,
// Back, a drag down and a tap beside a small one close the top one only.
import { dragToClose } from "../ui-dialogs.js";
import { uiIcon } from "../ui-icons-more.js";

let serial = 0;

/** An element: `icon` draws one, `text` is never markup, `on` holds its listeners. */
export function el(tag, { icon, text, on = {}, data = {}, ...attributes } = {}, ...children) {
    const node = document.createElement(tag);
    if (tag === "button") node.type = "button";
    for (const [name, value] of Object.entries(attributes)) {
        if (value === true) node.setAttribute(name, "");
        else if (value !== null && value !== undefined && value !== false) node.setAttribute(name, value);
    }
    if (icon) node.innerHTML = uiIcon(icon);
    if (text !== undefined) node.append(text);
    for (const [name, listener] of Object.entries(on)) node.addEventListener(name, listener);
    Object.assign(node.dataset, data);
    node.append(...children.flat().filter(Boolean));
    return node;
}

/** Six7ActionButtonStyle at 52: `flat` is the white one with no shadow, `fits` is as wide as its words. */
export const action = (text, click, { flat = false, fits = false, ...attributes } = {}) =>
    el("button", { class: `filter-action${flat ? " is-flat" : ""}${fits ? " is-fitted" : ""}`, text, on: { click }, ...attributes });
/** A quiet choice: words alone in a row of 44. */
export const quiet = (text, click, attributes = {}) => el("button", { class: "filter-quiet", text, on: { click }, ...attributes });
export const spinner = () => el("span", { class: "filter-spinner", "aria-hidden": "true" });
/** A title with the way back beside it. */
export const backTitle = (id, text, back, { after = false } = {}) => {
    const parts = [el("button", { class: "filter-back", icon: "back", "aria-label": "Go back", on: { click: back } }), el("h2", { id, class: "filter-title", tabindex: "-1", text })];
    return el("div", { class: `filter-back-title${after ? " is-after" : ""}` }, after ? parts.reverse() : parts);
};

export function ensureStyles() {
    const present = document.querySelector("link[data-filter-create-styles]");
    if (present) return present.loading || Promise.resolve();
    const link = el("link", { rel: "stylesheet", href: new URL("./create.css", import.meta.url).href, data: { filterCreateStyles: "" } });
    link.loading = new Promise((resolve) => { link.onload = link.onerror = resolve; });
    document.head.append(link);
    return link.loading;
}

/** Waits for one step of the browser's history, never long. */
const stepped = (act = () => {}) => new Promise((resolve) => {
    const done = () => { clearTimeout(timer); removeEventListener("popstate", done); resolve(); };
    const timer = setTimeout(done, 400);
    addEventListener("popstate", done);
    act();
});

/**
 * The sheet over the camera. Not modal, so it does three things a modal one
 * gets for free: a step of its own in the history for Back, a CloseWatcher
 * for Escape and Android's back gesture (without one they close the camera),
 * and the focus.
 */
export function cameraSheet(host, { title, onClose = () => {} }) {
    const id = `filter-create-${++serial}`, before = document.activeElement;
    const heading = el("h2", { id: `${id}-title`, class: "filter-create-title", tabindex: "-1", autofocus: true, text: title });
    const body = el("div", { class: "filter-create-body" }), footer = el("div", { class: "filter-create-footer", hidden: true });
    const dialog = el("dialog", { id, class: "ui-sheet filter-create", "aria-labelledby": heading.id },
        el("div", { class: "filter-create-header" }, el("button", { class: "filter-create-close", text: "Close", on: { click: () => close() } }), heading), body, footer);
    let watcher = null, gone;
    const closed = new Promise((resolve) => { gone = resolve; });
    function close() {
        if (dialog.open) dialog.close();
        return closed;
    }
    const escape = (event) => {
        if (event.key !== "Escape" || document.querySelector("dialog.filter-sheet[open]")) return;
        event.preventDefault();
        event.stopPropagation();
        void close();
    };
    dialog.addEventListener("close", async () => {
        watcher?.destroy();
        removeEventListener("keydown", escape, true);
        if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
        onClose();
        if (history.state?.sheet === id) await stepped(() => history.back());
        dialog.remove();
        gone();
    }, { once: true });
    host.append(dialog);
    dialog.show();
    if (document.body.classList.contains("authenticated")) history.pushState({ ...history.state, validApp: true, sheet: id }, "", location.href);
    if (typeof CloseWatcher === "function") {
        watcher = new CloseWatcher();
        watcher.onclose = () => void close();
    } else addEventListener("keydown", escape, true);
    dragToClose(dialog, () => void close());
    return { dialog, heading, body, footer, close, closed };
}

/**
 * A small sheet on top, as tall as what it says. `build(done, id, content)`
 * gives its parts; the promise holds what `done` was given, or null when it was closed,
 * once the sheet and its step in the history have gone.
 */
export function smallSheet(name, build) {
    const id = `filter-sheet-${++serial}`, before = document.activeElement;
    const content = el("div", { class: "ui-sheet-content filter-sheet-content" });
    const dialog = el("dialog", { id, class: `ui-sheet ui-sheet-fitted filter-sheet ${name}`, "aria-labelledby": `${id}-title` }, content);
    let answer = null;
    const done = (value = null) => {
        answer = value;
        if (dialog.open) dialog.close();
    };
    content.append(...build(done, `${id}-title`, content).filter(Boolean));
    dialog.addEventListener("click", (event) => { if (event.target === dialog) done(); });
    dragToClose(dialog, () => done());
    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector(`#${id}-title`)?.focus({ preventScroll: true });
    return new Promise((resolve) => dialog.addEventListener("close", async () => {
        const waits = history.state?.sheet === id ? stepped() : null;
        dialog.remove();
        if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
        await waits;
        resolve(answer);
    }, { once: true }));
}
