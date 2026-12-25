// Holding a message, as iMessage does it: the bubble gives under the finger at
// once, lifts when the hold lands, and its reactions and actions spring out
// above and below it. The finger can slide straight to one and let go.
import { setRuntimeStyles } from "../runtime-style.js";
import { uiIcon } from "../ui-icons-more.js";

export const HOLD_MS = 300;
// The message menu's button can't be seen on a phone, and Chrome moves a tap near it onto it.
// There a finger presses the message itself; a mouse, a key and a screen reader still get the button.
export const menuButton = event => event.pointerType === "touch" ? null : event.target.closest("[data-message-menu]");
const EDGE = 12, GAP = 8, SLIDE = 14, REACH = 26;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// What a swipe to reply uncovers: it stays at the list's leading edge and
// grows in while the row moves (ChatMessageBubble.row).
export function showReplyArrow(row, offset) {
    let arrow = row.querySelector(":scope > .reply-arrow");
    if (!arrow) {
        arrow = document.createElement("i");
        arrow.className = "reply-arrow";
        arrow.setAttribute("aria-hidden", "true");
        arrow.innerHTML = uiIcon("reply");
        const list = row.parentElement;
        const edge = list.getBoundingClientRect().left + parseFloat(getComputedStyle(list).paddingLeft);
        row.append(arrow);
        setRuntimeStyles(arrow, { left: `${edge - row.getBoundingClientRect().left}px` });
    }
    setRuntimeStyles(arrow, {
        opacity: String(Math.min(1, offset / 36)),
        transform: `translateX(${-offset}px) scale(${0.82 + Math.min(1, offset / 70) * 0.18})`,
    });
}
export const hideReplyArrow = (row) => row.querySelector(":scope > .reply-arrow")?.remove();

let styled = false;
export function ensureLiftStyles() {
    if (styled) return;
    styled = true;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./message-lift.css", import.meta.url).href;
    document.head.append(link);
}

// A picture of the bubble that can leave the list. Nothing in it plays, loads
// again or answers a tap.
function copyOf(bubble) {
    // Copied into a document that loads nothing: a cloned player would fetch its file.
    const copy = document.createElement("template").content.ownerDocument.importNode(bubble, true);
    copy.classList.remove("is-held-down", "is-let-go");
    const frames = copy.querySelectorAll("video, canvas");
    bubble.querySelectorAll("video, canvas").forEach((source, index) => {
        const poster = source.localName === "video" && !source.videoWidth;
        const frame = document.createElement(poster ? "img" : "canvas");
        frame.className = source.className;
        setRuntimeStyles(frame, { display: "block", width: `${source.clientWidth}px`, height: `${source.clientHeight}px`, "object-fit": getComputedStyle(source).objectFit });
        if (poster) { if (source.poster) frame.src = source.poster; }
        else {
            frame.width = source.videoWidth || source.width;
            frame.height = source.videoHeight || source.height;
            try { frame.getContext("2d").drawImage(source, 0, 0, frame.width, frame.height); } catch (_) { /* Its space stays. */ }
        }
        frames[index].replaceWith(frame);
    });
    copy.querySelectorAll("audio, [data-message-menu]").forEach((node) => node.remove());
    for (const image of copy.querySelectorAll("img")) image.decoding = "sync";
    for (const node of [copy, ...copy.querySelectorAll("*")]) {
        for (const { name } of [...node.attributes]) if (name === "id" || (name.startsWith("data-") && name !== "data-valid-runtime-style" && name !== "data-ui-icon")) node.removeAttribute(name);
    }
    return copy;
}

// Its size in the list, to the fraction (a whole number would wrap the last
// word), and whatever the finger has pressed it to.
function sizeOf(bubble) {
    const style = getComputedStyle(bubble);
    return { width: parseFloat(style.width) || bubble.offsetWidth, height: parseFloat(style.height) || bubble.offsetHeight };
}

// Lifts `bubble` into the open `menu`, between `above` (the reactions, if any)
// and `below` (the actions). `place()` fits them again when the screen changes.
function liftMessage(menu, bubble, { mine, above, below, frame }) {
    const lift = document.createElement("div");
    lift.className = `chat-lift ${frame}`;
    lift.inert = true;
    lift.setAttribute("aria-hidden", "true");
    lift.append(copyOf(bubble));
    menu.prepend(lift);
    const parts = lift.firstElementChild.querySelectorAll("*");
    bubble.querySelectorAll("*").forEach((node) => {
        if (node.scrollLeft) for (const part of parts) if (part.className === node.className) part.scrollLeft = node.scrollLeft;
    });
    const pressed = bubble.getBoundingClientRect().width / (sizeOf(bubble).width || 1);
    let from = null;

    function place() {
        if (!bubble.isConnected) return;
        const view = window.visualViewport, style = getComputedStyle(menu);
        const left = (view?.offsetLeft || 0) + EDGE, right = left + (view?.width || innerWidth) - EDGE * 2;
        const top = (view?.offsetTop || 0) + Math.max(EDGE, parseFloat(style.paddingTop) || 0);
        const bottom = (view?.offsetTop || 0) + (view?.height || innerHeight) - Math.max(EDGE, parseFloat(style.paddingBottom) || 0);
        const box = bubble.getBoundingClientRect(), { width, height } = sizeOf(bubble);
        const x = box.x + (box.width - width) / 2, y = box.y + (box.height - height) / 2;
        setRuntimeStyles(menu, { "--lift-width": `${right - left}px` });
        const row = above ? above.offsetHeight + GAP : 0;
        setRuntimeStyles(below, { "max-height": `${bottom - top - row - GAP - Math.min(height, 44)}px` });
        const free = bottom - top - row - GAP - below.offsetHeight;
        // A message taller than the room left for it shrinks, then shows its start.
        const scale = Math.max(.6, Math.min(1, free / height));
        const shown = Math.min(height, free / scale);
        const at = Math.max(top + row, Math.min(y, bottom - below.offsetHeight - GAP - shown * scale));
        const beside = (card) => `${Math.max(left, Math.min(mine ? x + width - card.offsetWidth : x, right - card.offsetWidth))}px`;
        setRuntimeStyles(lift, {
            width: `${width}px`, transform: `translate(${x}px, ${at}px) scale(${scale})`,
            "clip-path": shown < height ? `inset(0 0 ${height - shown}px 0 round 18px)` : null,
        });
        if (above) setRuntimeStyles(above, { left: beside(above), top: `${at - row}px` });
        setRuntimeStyles(below, { left: beside(below), top: `${at + shown * scale + GAP}px` });
        from ||= { x, y, width, height };
    }

    menu.classList.toggle("mine", mine);
    place();
    if (!still()) {
        const inset = (1 - pressed) / 2, side = mine ? -1 : 1;
        lift.animate([
            { transform: `translate(${from.x + from.width * inset * side}px, ${from.y + from.height * inset}px) scale(${pressed})` },
            { transform: lift.style.transform },
        ], { duration: 300, easing: "cubic-bezier(.3,1.45,.5,1)" });
    }
    bubble.classList.remove("is-held-down", "is-let-go");
    bubble.classList.add("is-lifted");
    return {
        place,
        /** The bubble settles back into the list from where it was held up. */
        drop() {
            const now = lift.getBoundingClientRect(), box = bubble.isConnected && bubble.getBoundingClientRect();
            lift.remove();
            bubble.classList.remove("is-lifted");
            if (!box?.width || !now.width || still()) return;
            const dx = now.x - box.x, dy = now.y - box.y, scale = now.width / box.width;
            if (Math.hypot(dx, dy) < 1 && Math.abs(scale - 1) < .01) return;
            bubble.animate([{ transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${scale})` }, { transformOrigin: "0 0", transform: "none" }],
                { duration: 180, easing: "cubic-bezier(.2,.8,.2,1)" });
        },
    };
}

/** The bubble under a finger starts to give. Returns what lets it go. */
export function pressMessage(bubble) {
    bubble.classList.remove("is-let-go");
    bubble.classList.add("is-held-down");
    return () => { bubble.classList.replace("is-held-down", "is-let-go"); };
}

/**
 * Opens `dialog` (a .chat-reaction-picker, if the viewer can react, and a
 * .chat-action-card) around `bubble`. `touch` is where a finger or pointer is,
 * null from a keyboard; `touch.finger` says it is still down. `close()` ends it,
 * as Escape, Back and a tap anywhere else do.
 */
export function openLifted(dialog, bubble, { mine, touch = null, scroller, frame = "", tick, prepare, pick, onClose }) {
    const above = dialog.querySelector(".chat-reaction-picker"), below = dialog.querySelector(".chat-action-card");
    // A finger needs no ring on the first reaction; a keyboard starts there.
    dialog.autofocus = Boolean(touch);
    dialog.showModal();
    if (touch) dialog.focus({ preventScroll: true });
    prepare?.(dialog);
    const lift = liftMessage(dialog, bubble, { mine, above, below, frame });
    const watch = new AbortController(), { signal } = watch;
    let slide = null, done = false;
    function settle() {
        if (done) return;
        done = true;
        watch.abort(); slide?.(); lift.drop();
        scroller?.classList.remove("is-menu-held");
        onClose?.();
    }
    function close() {
        if (dialog.open) dialog.close();
        settle();
    }
    // Opening puts the keyboard away, which resizes the screen: fit again.
    window.addEventListener("resize", lift.place, { signal });
    for (const name of ["resize", "scroll"]) window.visualViewport?.addEventListener(name, lift.place, { signal });
    dialog.addEventListener("close", settle, { signal });
    // Anywhere but the reactions and the actions, the message included.
    dialog.addEventListener("click", (event) => { if (event.target === dialog) close(); }, { signal });
    dialog.addEventListener("keydown", (event) => {
        if (event.key !== "Tab") return;
        const buttons = [...dialog.querySelectorAll("button:not(:disabled)")].filter((button) => !button.closest(".chat-lift"));
        const first = buttons[0], last = buttons.at(-1);
        if (event.shiftKey ? [first, dialog].includes(document.activeElement) : document.activeElement === last) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus({ preventScroll: true });
        }
    }, { signal });
    // The list behind must not take the finger's slide as a scroll.
    scroller?.classList.add("is-menu-held");
    if (touch?.finger) slide = slideToPick(dialog, touch, { row: above, tick, pick });
    return { dialog, close };
}

// A finger that slid away and lifted leaves the browser a flick, and the tap that
// stops a flick makes no click (Chrome). For a moment, the menu answers it itself.
function answerTaps(menu, pick) {
    const watch = new AbortController();
    setTimeout(() => watch.abort(), 1500);
    menu.addEventListener("pointerup", (event) => {
        const on = document.elementFromPoint(event.clientX, event.clientY)?.closest("button, dialog");
        if (event.pointerType !== "touch" || !on || on.disabled || on !== event.target.closest("button, dialog")) return;
        const click = new AbortController();
        window.addEventListener("click", () => click.abort(), { signal: click.signal, capture: true });
        setTimeout(() => {
            if (click.signal.aborted) return;
            click.abort();
            if (menu.open) pick(on);
        }, 80);
    }, { signal: watch.signal });
}

// The finger that opened `menu` slides to a button and lets go on it. A finger
// that stays where it was picks nothing. Returns what stops the watching.
function slideToPick(menu, from, { row, tick, pick }) {
    const watch = new AbortController(), options = { signal: watch.signal, capture: true, passive: true };
    let under = null, sliding = false;
    function over(button) {
        if (button === under) return;
        under?.classList.remove("is-under");
        under = button;
        if (button) { button.classList.add("is-under"); tick?.(); }
    }
    function buttonAt(x, y) {
        // The reactions are small and under a thumb: near the row is on it.
        const box = row?.getBoundingClientRect();
        if (box && y > box.top - REACH && y < box.bottom && x > box.left && x < box.right) y = box.top + box.height / 2;
        const button = document.elementFromPoint(x, y)?.closest("button");
        return button && !button.disabled && menu.contains(button) ? button : null;
    }
    function stop() { over(null); watch.abort(); }
    window.addEventListener("touchmove", (event) => {
        const touch = event.touches[0];
        // This finger belongs to the menu: nothing behind it pulls or swipes.
        event.stopPropagation();
        sliding ||= Math.hypot(touch.clientX - from.x, touch.clientY - from.y) > SLIDE;
        if (sliding) over(buttonAt(touch.clientX, touch.clientY));
    }, options);
    window.addEventListener("touchend", () => {
        const chosen = under;
        stop();
        if (chosen) pick(chosen);
        else if (sliding) answerTaps(menu, pick);
    }, options);
    window.addEventListener("touchcancel", stop, options);
    return stop;
}
