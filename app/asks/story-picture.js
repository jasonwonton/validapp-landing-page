// The picture an Ask Me Story posts: small in the card, and full screen on a
// tap, as it will look posted, with Switch and the two Story buttons under
// it. A drag down, a tap on it, the ✕ or Back closes it. iOS:
// Views/Ask/AskMePictureCard.swift (AskStoryPicture) and
// Views/Ask/AskStoryPicturePreview.swift.

import { clearRuntimeStyles, setRuntimeStyles } from "../runtime-style.js";
import { uiIcon } from "../ui-icons-more.js";
import { COPY } from "./inbox-card-model.js";
import { pictureActionsMarkup } from "./picture-card.js";
import { COPY as PROMPT_COPY } from "./prompt-model.js";

const SCREEN_ID = "askStoryPictureScreen";
const STORY_WIDTH = 1080;

/** ProfilePhotoDismissDrag: far enough down, or flicked hard enough (`speed` in px/ms), to close. */
export function dragCloses(distance, speed) {
    return distance > 110 || (distance > 0 && distance + speed * 200 > 220);
}

/**
 * A card tells `show` what it is showing: { text, canShare, busy, onSwitch, onStory(platform) }.
 *
 * @param {object} options
 * @param {(prompt: string, scale: number) => Promise<HTMLCanvasElement>} options.draw share-cards.js askStoryCanvas
 * @param {() => string} options.getUsername the handle on the picture
 */
export function createStoryPicture({ draw, getUsername, openScreen, closeScreen, shareIconMarkup }) {
    const cards = new WeakMap();
    /** What each canvas shows, and what each slot is waiting for. */
    const drawn = new WeakMap();
    const wanted = new WeakMap();
    let screen = null;
    let host = null;

    /** The picture for `text` in `slot`; the one before it stays until this one is ready. */
    async function fill(slot, text, scale) {
        const key = `${getUsername()}\n${text}`;
        const shown = slot.querySelector("canvas");
        if (shown && drawn.get(shown) === key) return void wanted.delete(slot);
        if (wanted.get(slot) === key) return;
        wanted.set(slot, key);
        if (!shown) slot.textContent = text;
        const canvas = await draw(text, scale).catch(() => null);
        if (wanted.get(slot) !== key) return;
        wanted.delete(slot);
        if (!slot.isConnected) return;
        if (!canvas) return void (slot.textContent = text);
        drawn.set(canvas, key);
        slot.replaceChildren(canvas);
    }

    /** Redraws a card around the picture it already shows. */
    function replace(cardHost, html) {
        const canvas = cardHost.querySelector("[data-ask-preview] canvas");
        cardHost.innerHTML = html;
        if (canvas) cardHost.querySelector("[data-ask-preview]")?.append(canvas);
    }

    function show(cardHost, card) {
        cards.set(cardHost, card);
        const slot = cardHost.querySelector("[data-ask-preview]");
        if (slot) void fill(slot, card.text, 0.25);
        if (host === cardHost && isOpen()) drawScreen();
    }

    // MARK: - Full screen

    const isOpen = () => Boolean(screen && !screen.classList.contains("hidden"));
    const part = (name) => screen.querySelector(`.ask-picture-${name}`);

    function ensureScreen() {
        if (screen) return;
        screen = document.createElement("section");
        screen.id = SCREEN_ID;
        screen.className = "detail-screen ask-picture-screen hidden";
        screen.setAttribute("role", "dialog");
        screen.setAttribute("aria-modal", "true");
        screen.innerHTML = `<div class="ask-picture-body">
            <div class="ask-picture-frame"><div class="ask-picture-art" role="img"></div><button class="ask-picture-close" type="button" aria-label="${PROMPT_COPY.close}">${uiIcon("close")}</button></div>
            <div class="ask-picture-actions"></div>
        </div>`;
        screen.addEventListener("click", onClick);
        followDrag(part("body"));
        // Closed by the ✕, a drag or Back: let go of the large canvas.
        new MutationObserver(() => {
            if (isOpen() || !host) return;
            const card = host;
            host = null;
            part("art").replaceChildren();
            if (document.activeElement === document.body) card.querySelector("[data-ask-preview]")?.focus({ preventScroll: true });
        }).observe(screen, { attributes: true, attributeFilter: ["class"] });
        document.body.append(screen);
    }

    function drawScreen() {
        const { text, canShare, busy } = cards.get(host);
        screen.setAttribute("aria-label", text);
        part("art").setAttribute("aria-label", text);
        void fill(part("art"), text, Math.min(1, part("art").clientWidth * devicePixelRatio / STORY_WIDTH));
        const actions = part("actions");
        const html = pictureActionsMarkup({ title: COPY.switchLabel, canShare, busy, shareIconMarkup });
        if (actions.dataset.busy === String(busy) && actions.dataset.canShare === String(canShare)) return;
        Object.assign(actions.dataset, { busy, canShare });
        const focused = actions.contains(document.activeElement) ? document.activeElement.dataset.shareLink : null;
        actions.innerHTML = html;
        if (focused) actions.querySelector(`[data-share-link="${focused}"]`)?.focus({ preventScroll: true });
    }

    /** Opens out of the card's picture. */
    function open(cardHost) {
        if (!cards.has(cardHost) || isOpen()) return;
        window.ValidPreferences?.haptic?.("light");
        ensureScreen();
        host = cardHost;
        const slot = host.querySelector("[data-ask-preview]");
        const small = slot.querySelector("canvas");
        if (small) {
            // The card's own picture at once; the sharp one replaces it.
            const copy = small.cloneNode();
            copy.getContext("2d").drawImage(small, 0, 0);
            part("art").replaceChildren(copy);
        }
        const from = slot.getBoundingClientRect();
        openScreen(screen);
        drawScreen();
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const to = part("frame").getBoundingClientRect();
        const timing = { duration: 280, easing: "cubic-bezier(.2,.8,.2,1)" };
        part("frame").animate([
            { transformOrigin: "0 0", transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})` },
            { transformOrigin: "0 0", transform: "none" },
        ], timing);
        part("actions").animate([{ opacity: 0 }, { opacity: 1 }], timing);
        screen.animate([{ backgroundColor: "transparent" }, { backgroundColor: "#000" }], timing);
    }

    function onClick(event) {
        const card = cards.get(host);
        if (!card) return;
        if (event.target.closest("[data-profile-prompt]")) return void card.onSwitch();
        const story = event.target.closest("[data-share-link]");
        if (story) return void card.onStory(story.dataset.shareLink);
        if (event.target.closest(".ask-picture-frame")) closeScreen(screen);
    }

    /** Down only: the picture follows the finger, and closes or springs back. */
    function followDrag(body) {
        let drag = null;
        const settle = () => {
            body.classList.add("settling");
            clearRuntimeStyles(body, "--ask-drag", "--ask-drag-scale");
        };
        body.addEventListener("pointerdown", (event) => {
            if (!event.isPrimary || event.button !== 0) return;
            drag = { y: event.clientY, distance: 0, speed: 0, last: event, moving: false };
        });
        body.addEventListener("pointermove", (event) => {
            if (!drag || !event.isPrimary) return;
            const distance = event.clientY - drag.y;
            if (!drag.moving) {
                if (Math.abs(distance) < 12) return;
                drag.moving = true;
                body.classList.remove("settling");
                body.setPointerCapture(event.pointerId);
            }
            drag.speed = (event.clientY - drag.last.clientY) / Math.max(1, event.timeStamp - drag.last.timeStamp);
            drag.last = event;
            drag.distance = Math.max(0, distance);
            setRuntimeStyles(body, { "--ask-drag": `${drag.distance}px`, "--ask-drag-scale": 1 - Math.min(drag.distance / 220, 1) * .12 });
        });
        const end = (event) => {
            const ended = drag;
            drag = null;
            if (!ended?.moving) return;
            // The drag's own click must not count as a tap on the picture or a button.
            const swallow = (click) => { click.stopPropagation(); click.preventDefault(); };
            screen.addEventListener("click", swallow, { capture: true, once: true });
            setTimeout(() => screen.removeEventListener("click", swallow, { capture: true }), 0);
            settle();
            if (event.type === "pointerup" && dragCloses(ended.distance, ended.speed)) closeScreen(screen);
        };
        body.addEventListener("pointerup", end);
        body.addEventListener("pointercancel", end);
    }

    /** Sign-out: nothing of the last account stays on screen. */
    function reset() {
        if (!isOpen()) return;
        screen.classList.add("hidden");
        if (!document.querySelector(".detail-screen:not(.hidden)")) document.body.classList.remove("detail-screen-open");
    }

    return { replace, show, open, reset };
}
