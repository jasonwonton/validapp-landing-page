import { safeMediaURL } from "../chat/models.js";
import { uiIcon } from "../ui-icons-more.js";

export const swapLabel = (swapped) => `${uiIcon("swap")}<span>${swapped ? "Primary view" : "Alternate view"}</span>`;

export function albumViews(pic,api) {
    if (pic.kind === "video") return [];
    return [...new Set([pic.image_url,pic.second_image_url].map(value=>safeMediaURL(value,api)).filter(Boolean))];
}

// Like the chat Memento viewer, change the camera view only after decoding
// the replacement. Keep the visible image on screen during a slow read.
export function mountAlbumSwap({button,image,views,current,notice}) {
    let swapped = false, pending, timer;
    function finish() {
        clearTimeout(timer);
        pending = null;
        button.removeAttribute("aria-busy");
        button.removeAttribute("aria-disabled");
    }
    function cancel() {
        pending?.removeAttribute("src");
        finish();
    }
    button.onclick = async () => {
        if (pending || !current()) return;
        notice("");
        const candidate = pending = new Image();
        candidate.alt = image.alt;
        button.setAttribute("aria-busy","true");
        button.setAttribute("aria-disabled","true");
        const failed = () => {
            if (pending !== candidate) return;
            cancel();
            if (current()) notice("That Memento view could not be opened.");
        };
        timer = setTimeout(failed,10_000);
        candidate.src = views[swapped ? 0 : 1];
        try {
            await candidate.decode();
            if (pending !== candidate) return;
            if (!current()) return cancel();
            image.replaceWith(candidate);
            image = candidate;
            swapped = !swapped;
            button.innerHTML = swapLabel(swapped);
            button.setAttribute("aria-label",swapped ? "Show primary Memento view" : "Show alternate Memento view");
            finish();
        } catch { failed(); }
    };
    return {cancel,dispose(){ cancel(); button.onclick = null; }};
}
