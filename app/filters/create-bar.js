// Over the live camera, just above the lenses, once the sheet has stepped
// aside (CameraFilterReturnControls): "Making your filter…" with its line and
// its ×, "Your filter is ready" for a moment, then "Take a pic with it".
import { actionSheet } from "../safety/action-sheet.js";
import { setRuntimeStyles } from "../runtime-style.js";
import { el } from "./create-sheet.js";
import { makingProgress } from "./job.js";

export const READY_MS = 2_000;

/** Two rows for a two-way question: Keep making is the "no", so no Cancel. */
export const askToStop = async () => await actionSheet({
    title: "Stop making this filter?", message: "It won't be saved.", className: "filter-keep-first has-no-cancel",
    actions: [{ value: "keep", label: "Keep making" }, { value: "stop", label: "Stop", destructive: true }],
}) === "stop";

export function createBar({ onRetry, onStop, onOpen, onShare, onMakeAnother }) {
    const root = el("div", { class: "filter-return" });
    let shown = null, timer = null, parts = null;

    function making() {
        const title = el("span", { class: "filter-bar-title", role: "status" }), fill = el("i"), line = el("span", { class: "filter-bar-line", "aria-hidden": "true" }, fill);
        const retry = el("span", { class: "filter-pill", text: "Retry", hidden: true, "aria-hidden": "true" });
        const main = el("button", { class: "filter-bar-main", on: { click: onRetry } }, el("span", { class: "filter-bar-words" }, title, line), retry);
        const stop = el("button", { class: "filter-bar-stop", icon: "close", "aria-label": "Stop making filter", on: { click: onStop } });
        parts = { title, fill, line, retry, main, stop };
        root.replaceChildren(el("div", { class: "filter-bar" }, main, stop));
    }
    function say(text) { if (parts.title.textContent !== text) parts.title.textContent = text; }
    function clear() {
        clearTimeout(timer);
        root.replaceChildren();
        shown = parts = null;
    }
    return {
        get shown() { return shown; },
        /** The camera it is over: a new one when the camera is opened again. */
        over(host) { if (root.parentElement !== host) host.append(root); },
        job(job) {
            if (shown !== "making") { clear(); making(); shown = "making"; }
            const offline = job.phase === "offline", stalled = job.phase === "stalled";
            say(offline ? "Can't connect" : stalled ? "Still drawing" : "Making your filter…");
            setRuntimeStyles(parts.fill, { width: `${makingProgress(job) * 100}%` });
            parts.line.classList.toggle("is-hidden", offline);
            parts.retry.hidden = !offline;
            parts.main.disabled = !offline && !stalled;
            if (offline || stalled) parts.main.setAttribute("aria-description", offline ? "Retry" : "Check again"); else parts.main.removeAttribute("aria-description");
        },
        /** Refused or didn't finish, and the sheet was closed: the way back to it. */
        failed() {
            if (shown === "failed") return;
            clear();
            shown = "failed";
            root.append(el("button", { class: "filter-return-badge", icon: "clock", on: { click: onOpen } }, el("span", { text: "Try again" })));
        },
        /** Out of the way while the sheet is up. */
        cover(covered) { root.hidden = covered; },
        /** It is on: said for a moment, then what to do with it. */
        ready() {
            if (shown !== "making") { clear(); making(); }
            shown = "ready";
            say("Your filter is ready");
            setRuntimeStyles(parts.fill, { width: "100%" });
            parts.line.classList.remove("is-hidden");
            parts.line.classList.add("is-ready");
            parts.retry.hidden = parts.main.disabled = true;
            parts.stop.remove();
            clearTimeout(timer);
            timer = setTimeout(() => {
                clear();
                shown = "prompt";
                root.append(el("div", { class: "filter-prompt" }, el("span", { class: "filter-prompt-words", icon: "camera" }, el("span", { text: "Take a pic with it" })),
                    el("button", { class: "filter-prompt-pill", on: { click: onShare } }, el("span", { class: "filter-pill", text: "Share" })),
                    el("button", { class: "filter-prompt-pill", on: { click: onMakeAnother } }, el("span", { class: "filter-pill", text: "Make another" }))));
            }, READY_MS);
        },
        clear,
        remove() { clear(); root.remove(); },
    };
}
