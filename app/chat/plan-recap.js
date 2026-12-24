import { uiIcon } from "../ui-icons-more.js";
import { albumViews, mountAlbumSwap, swapLabel } from "../plans/album-swap.js";
import { messageTime } from "./models.js";

const empty = "No pics here anymore.";
const failed = "Couldn't load the Hangout. Try again.";

// Never use the Hangout or School feed as a fallback. Only this endpoint
// checks the viewer's membership at the time of each photo.
export function openRecap({ api, viewer, planId, title, current, canShow, haptic, onClose }) {
    const dialog = document.createElement("dialog");
    dialog.className = "plan-recap";
    dialog.setAttribute("aria-label", title);
    dialog.innerHTML = `<header><button type="button" aria-label="Close">${uiIcon("close")}</button><strong></strong></header>
        <section><div role="status"></div></section>
        <footer><button type="button" aria-label="Previous">${uiIcon("back")}</button>
        <div aria-live="polite"></div><button type="button" aria-label="Next">${uiIcon("next")}</button></footer>`;
    const $ = selector => dialog.querySelector(selector);
    const stage = $("section"), status = $("[role=status]"), caption = $("footer div");
    const prev = $("footer button"), next = $("footer button:last-child");
    const scope = new AbortController(), { signal } = scope;
    let items = [], index = 0, swap, gesture;
    const valid = () => !signal.aborted && dialog.open && current();

    function release() {
        swap?.dispose();
        swap = null;
        stage.querySelector("img")?.removeAttribute("src");
        stage.replaceChildren(status);
        status.replaceChildren();
        caption.replaceChildren();
    }
    function close() {
        if (signal.aborted) return;
        scope.abort();
        release();
        items = [];
        dialog.close();
        dialog.remove();
        onClose();
    }
    function sync() {
        if (!valid() || (items[index] && !canShow(items[index]))) close();
    }
    function notice(text, retry = false) {
        release();
        prev.hidden = next.hidden = true;
        status.textContent = text;
        if (retry) {
            const button = document.createElement("button");
            button.textContent = "Try again";
            button.onclick = () => void load();
            status.append(document.createElement("br"), button);
        }
    }

    function show(at) {
        if (!valid()) return close();
        const item = items[at];
        if (!item) return;
        if (!canShow(item)) return close();
        release();
        index = at;
        prev.hidden = next.hidden = items.length < 2;
        prev.disabled = at === 0;
        next.disabled = at === items.length - 1;
        const name = item.user_id === viewer ? "You" : item.first_name;
        const where = items.length > 1 ? (at + 1) + " of " + items.length : "";
        const counter = document.createElement("small");
        counter.textContent = [messageTime(item.published_at), where].filter(Boolean).join(" · ");
        caption.append(name || "", counter);
        const image = new Image();
        image.alt = name || "";
        image.draggable = false;
        image.referrerPolicy = "no-referrer";
        image.onerror = () => {
            if (image.isConnected && valid()) notice(failed, true);
        };
        stage.prepend(image);
        image.src = item.views[0];
        if (item.views.length > 1) {
            const button = document.createElement("button");
            button.dataset.swap = "";
            button.innerHTML = swapLabel(false);
            button.setAttribute("aria-label", "Show alternate Memento view");
            stage.append(button);
            swap = mountAlbumSwap({ button, image, views: item.views,
                current: () => valid() && index === at && canShow(item),
                notice: text => { status.textContent = text; } });
        }
    }

    async function load() {
        if (!valid()) return close();
        notice("Loading…");
        items = [];
        try {
            const path = "/users/" + encodeURIComponent(viewer) + "/plans/" + encodeURIComponent(planId) + "/memento-photos";
            const { mementos } = await api.request(path, { signal });
            if (!valid()) return close();
            const seen = new Set();
            for (const pic of mementos) {
                if (pic?.plan_id !== planId || !pic.message_id || !pic.user_id || seen.has(pic.message_id) || !canShow(pic)) continue;
                const views = albumViews({ image_url: pic.image_url, second_image_url: pic.swapped_image_url }, api);
                if (!views.length) continue;
                seen.add(pic.message_id);
                items.push({ views, message_id: pic.message_id, user_id: pic.user_id, first_name: pic.first_name, published_at: pic.published_at });
            }
            if (items.length) show(0);
            else notice(empty);
        } catch (error) {
            if (!valid()) return close();
            if ([401, 403, 404, 410].includes(error?.status)) notice(empty);
            else notice(failed, true);
        }
    }

    function move(step) {
        if (!items[index + step] || !stage.querySelector("img")) return;
        haptic?.();
        show(index + step);
    }
    stage.onpointerdown = e => {
        if (!e.isPrimary || e.button !== 0 || e.target.closest("button")) return;
        gesture = { x: e.clientX, y: e.clientY, id: e.pointerId };
        stage.setPointerCapture(e.pointerId);
    };
    stage.onpointercancel = () => { gesture = null; };
    stage.onpointerup = e => {
        if (gesture?.id !== e.pointerId) return;
        const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y;
        gesture = null;
        if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy)) move(dx < 0 ? 1 : -1);
        else if (Math.hypot(dx, dy) <= 10 && valid()) $("[data-swap]")?.click();
    };
    dialog.onkeydown = event => {
        if (event.key === "ArrowLeft") move(-1);
        if (event.key === "ArrowRight") move(1);
    };
    prev.onclick = () => move(-1);
    next.onclick = () => move(1);
    $("header strong").textContent = title;
    $("header button").onclick = dialog.onclose = close;
    for (const name of ["valid:signed-out", "valid:session-expired", "valid:blocked-people-updated", "pagehide", "popstate"]) {
        window.addEventListener(name, close, { signal });
    }
    window.addEventListener("valid:config-refreshed", sync, { signal });
    document.addEventListener("visibilitychange", sync, { signal });
    document.body.append(dialog);
    dialog.showModal();
    void load();
    return { close, sync };
}
