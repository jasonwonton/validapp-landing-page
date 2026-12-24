// SchoolMementoPhoto and SwappableChatMementoImage. Each URL is a complete
// composite with its own camera inset. Drawing another inset duplicates it.
import { safeMediaURL } from "../chat/models.js";
import { uiIcon } from "../ui-icons-more.js";

export function createSchoolPhoto({ api, escapeHTML: esc, softHaptic, showToast }) {
    let viewer;

    function shots(post) {
        const [front, back] = post.media || [];
        const primary = safeMediaURL(front?.url, api);
        const other = primary && safeMediaURL(back?.url, api);
        return [primary || safeMediaURL(front?.thumbnail_url, api), other !== primary ? other : ""];
    }

    function photoButton([primary, other], loading) {
        const image = src => src ? `<img src="${esc(src)}" alt="" decoding="async" loading="${loading}">` : "";
        if (!other) return `<button type="button" data-sm="open" aria-label="Open post">${image(primary)}</button>`;
        return `<button type="button" data-sm="swap" aria-label="Swap front and back photos" aria-pressed="false">${image(primary)}${image(other)}</button>`;
    }

    function markup(post, name) {
        const pair = shots(post);
        const open = pair[1] ? `<button type="button" data-sm="expand" data-author="${esc(name)}" aria-label="Open full screen">${uiIcon("expand")}</button>` : "";
        return `<div class="sm-photo">${photoButton(pair, "lazy")}${open}</div>`;
    }

    // Keep the visible side while the alternate is downloading. A second
    // tap after a network error retries the same side without losing either.
    async function swap(button, current) {
        const pressed = button.getAttribute("aria-pressed") === "true";
        const next = button.querySelectorAll("img")[pressed ? 0 : 1];
        if (!next || button.hasAttribute("aria-busy")) return;
        button.setAttribute("aria-busy", "true");
        try {
            if (next.complete && !next.naturalWidth) next.src = next.src;
            await next.decode();
            if (button.isConnected && current()) button.setAttribute("aria-pressed", String(!pressed));
        } catch {
            if (button.isConnected && current()) showToast("Couldn't load this photo");
        } finally {
            button.removeAttribute("aria-busy");
        }
    }

    function close() {
        if (!viewer) return;
        const { dialog, events } = viewer;
        viewer = null;
        events.abort();
        dialog.close();
        dialog.remove();
    }

    function sync() {
        if (viewer && !viewer.current()) close();
    }

    function act(action, button, post, current) {
        if (!current()) return;
        if (action === "swap") return swap(button, current);
        const pair = shots(post);
        if (!pair[1]) return;
        close();
        const dialog = document.createElement("dialog");
        const author = button.dataset.author;
        dialog.className = "sm-full";
        dialog.setAttribute("aria-label", author + "'s Memento");
        dialog.innerHTML = `<button type="button" aria-label="Close" autofocus>${uiIcon("close")}</button>
            <div class="sm-photo">${photoButton(pair, "eager")}</div>
            <div class="sm-full-caption"><strong>${esc(author)}</strong>${post.caption ? `<span>${esc(post.caption)}</span>` : ""}</div>`;
        const events = new AbortController();
        viewer = { dialog, events, current };
        const options = { signal: events.signal };
        dialog.addEventListener("close", close, options);
        dialog.querySelector("button").addEventListener("click", close, options);
        const flip = dialog.querySelector("[data-sm=swap]");
        flip.addEventListener("click", () => {
            if (!current()) return close();
            softHaptic();
            void swap(flip, current);
        }, options);
        window.addEventListener("valid:blocked-people-updated", sync, options);
        window.addEventListener("valid:config-refreshed", sync, options);
        window.addEventListener("pageshow", sync, options);
        document.body.append(dialog);
        dialog.showModal();
    }
    return { markup, act, sync, close };
}
