import { ICONS } from "./view.js";

// Public lists deliberately send versions without URLs. Keep at most a page
// of thumbnails for this visit, including misses so Follow can't retry a 404.
const PAGE = 30;
const PARALLEL = 3;
export function publicListPhotos({ screen, setupAPI, active, blocked, sameSession }) {
    const ready = new Map(), reading = new Map(), slots = new Map(), visible = new Set();
    let paused = false;
    const keyOf = slot => slot.dataset.followPhoto + "|" + slot.dataset.version;
    const current = () => active() && sameSession();
    const release = url => { if (url?.startsWith("blob:")) URL.revokeObjectURL(url); };
    function forget(key) {
        release(ready.get(key));
        ready.delete(key);
        const slot = slots.get(key);
        if (slot) slot.innerHTML = ICONS.person;
    }
    function paint(slot, url) {
        if (!url) return;
        const image = new Image();
        image.alt = "";
        image.decoding = "async";
        image.onerror = () => { if (image.isConnected) slot.innerHTML = ICONS.person; };
        image.src = url;
        slot.replaceChildren(image);
    }
    async function load(key, id) {
        const read = new AbortController();
        reading.set(key, read);
        const timeout = setTimeout(() => read.abort(), 8000);
        let url;
        try {
            url = await setupAPI.avatar(id, { publicProfile: true, signal: read.signal });
        } catch (error) {
            if ([401, 403, 429].includes(error.status)) paused = true;
        } finally {
            clearTimeout(timeout);
        }
        // A tab can disappear and return with the same key before an aborted
        // fetch settles. Its old answer must not replace the new slot.
        if (reading.get(key) !== read) return release(url);
        reading.delete(key);
        const slot = slots.get(key);
        if (current() && slot && !blocked(id)) {
            ready.set(key, url);
            paint(slot, url);
            if (ready.size > PAGE) {
                for (const old of ready.keys()) if (!visible.has(old)) { forget(old); break; }
            }
        } else release(url);
        pump();
    }
    function pump() {
        if (paused || document.hidden || !current()) return;
        for (const key of visible) {
            if (reading.size >= PARALLEL) return;
            const id = slots.get(key).dataset.followPhoto;
            if (!ready.has(key) && !reading.has(key) && !blocked(id)) void load(key, id);
        }
    }
    const observer = new IntersectionObserver(entries => {
        for (const { target, isIntersecting } of entries) {
            const key = keyOf(target);
            if (slots.get(key) !== target) continue;
            if (isIntersecting) visible.add(key);
            else visible.delete(key);
        }
        pump();
    }, { root: screen });
    document.addEventListener("visibilitychange", pump);
    return {
        bind() {
            observer.disconnect();
            visible.clear();
            slots.clear();
            if (current()) for (const slot of screen.querySelectorAll("[data-follow-photo]")) {
                const key = keyOf(slot);
                slots.set(key, slot);
                paint(slot, ready.get(key));
                observer.observe(slot);
            }
            for (const key of ready.keys()) if (!slots.has(key)) forget(key);
            for (const [key, controller] of reading) {
                if (slots.has(key)) continue;
                reading.delete(key);
                controller.abort();
            }
        },
        dispose() {
            document.removeEventListener("visibilitychange", pump);
            observer.disconnect();
            slots.clear();
            visible.clear();
            for (const controller of reading.values()) controller.abort();
            reading.clear();
            for (const url of ready.values()) release(url);
            ready.clear();
        },
    };
}
