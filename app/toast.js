// The app-wide toast (#toast in index.html). It is a manual popover, and it is
// re-shown on every message so it becomes the newest top-layer element and
// paints above any open modal <dialog> or sheet. Browsers without the Popover
// API fall back to the fixed-position, class-based toast.
//
//   import { showToast } from "./toast.js";
//   showToast("Link copied");

const VISIBLE_MS = 2800;
const EXIT_MS = 220;
let visibleTimer = null;
let hideTimer = null;

//   showToast("Thanks for reporting", { detail: "We'll review it." }); // title over a detail line
export function showToast(message, { duration = VISIBLE_MS, detail = "", signal } = {}) {
    const toast = document.getElementById("toast");
    if (!toast || signal?.aborted) return;
    const popover = toast.hasAttribute("popover") && typeof toast.showPopover === "function";
    clearTimeout(visibleTimer);
    clearTimeout(hideTimer);
    if (popover) {
        try {
            if (toast.matches(":popover-open")) toast.hidePopover();
            toast.showPopover();
        } catch (_) { /* The class-based toast below still shows. */ }
    }
    if (detail) {
        const title = document.createElement("strong");
        const line = document.createElement("span");
        title.className = "toast-title";
        line.className = "toast-detail";
        title.textContent = message;
        line.textContent = detail;
        toast.replaceChildren(title, line);
    } else toast.textContent = message;
    toast.classList.toggle("has-detail", Boolean(detail));
    toast.classList.add("visible");
    const hide = () => {
        // A delayed confirmation belongs only to the notice it started.
        if (timer !== visibleTimer) return;
        clearTimeout(timer);
        visibleTimer = null;
        toast.classList.remove("visible");
        if (!popover) return;
        hideTimer = setTimeout(() => {
            try { if (!toast.classList.contains("visible") && toast.matches(":popover-open")) toast.hidePopover(); } catch (_) { /* Already hidden. */ }
        }, EXIT_MS);
    };
    const timer = setTimeout(hide, duration);
    visibleTimer = timer;
    signal?.addEventListener("abort", hide, { once: true });
}
