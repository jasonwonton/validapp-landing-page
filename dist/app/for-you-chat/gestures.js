import { clearRuntimeStyles, setRuntimeStyles } from "../runtime-style.js";
import { HOLD_MS, hideReplyArrow, pressMessage, showReplyArrow } from "../chat/message-lift.js";

// ChatMessageGesturePolicy and ForYouChatMessageRow. The browser owns
// vertical scrolling and pinch zoom; the first 24px belong to Back.
const tapMs = 290;
const rightward = (dx, dy) => dx > Math.abs(dy) * 1.25;

export function bindMessageGestures(list, { allowed, perform }) {
    const controller = new AbortController();
    const { signal } = controller;
    const observe = { signal, passive: true, capture: true };
    let active, tap, suppress;

    function live(press, kind) {
        return !document.hidden && list.contains(press.button)
            && press.row.dataset.id === press.id && allowed(press.id, kind);
    }
    function stopPress() {
        if (!active) return;
        clearTimeout(active.hold);
        active.release();
        active.row.classList.remove("is-swiping");
        clearRuntimeStyles(active.row, "--dm-swipe");
        hideReplyArrow(active.row);
        active = null;
    }
    function cancel() {
        stopPress();
        clearTimeout(tap?.timer);
        tap = suppress = null;
    }
    function down(event) {
        const previous = tap;
        cancel();
        if (event.pointerType !== "touch" || !event.isPrimary || event.clientX <= 24) return;
        const button = event.target.closest("[data-do]");
        if (button?.dataset.do !== "message" || !list.contains(button) || event.target.closest("[data-quote]")) return;
        const row = button.closest(".dm-line[data-id]");
        if (!row || !allowed(row.dataset.id, "menu")) return;
        const { clientX: x, clientY: y, pointerId } = event;
        const double = previous?.button === button && Math.hypot(previous.x - x, previous.y - y) <= 30;
        const press = active = { button, row, id: row.dataset.id, pointerId, x, y, double, release: pressMessage(button.closest(".dm-bubble")) };
        press.hold = setTimeout(() => {
            if (!live(press, "menu")) return;
            press.held = true;
            perform(press.id, "menu", { x, y, finger: true });
            press.release();
        }, HOLD_MS);
    }
    function move(event) {
        if (!active || active.pointerId !== event.pointerId || active.held) return;
        const dx = event.clientX - active.x, dy = event.clientY - active.y;
        const distance = Math.hypot(dx, dy);
        if (distance > 10) {
            clearTimeout(active.hold);
            active.release();
            active.moved = true;
        }
        if (distance < 22 || active.scroll) return;
        if (!rightward(dx, dy) || !live(active, "reply")) {
            active.scroll = true;
            return;
        }
        const offset = Math.min(68, dx * 0.72);
        showReplyArrow(active.row, offset);
        active.row.classList.add("is-swiping");
        setRuntimeStyles(active.row, { "--dm-swipe": offset + "px" });
    }
    function up(event) {
        if (!active || active.pointerId !== event.pointerId) return;
        const press = active;
        const dx = event.clientX - press.x, dy = event.clientY - press.y;
        stopPress();
        // Only swallow this touch's compatibility click. Mouse, keyboard
        // and assistive clicks still go straight to the existing menu.
        suppress = press.button;
        if (press.held || press.scroll) return;
        if (press.moved || Math.hypot(dx, dy) > 10) {
            if (dx >= 58 && rightward(dx, dy) && live(press, "reply")) perform(press.id, "reply");
        } else if (!live(press, "heart")) {
            suppress = null;
        } else if (press.double) {
            perform(press.id, "heart");
        } else {
            tap = press;
            tap.timer = setTimeout(() => {
                tap = null;
                if (live(press, "menu")) perform(press.id, "menu", { x: press.x, y: press.y });
            }, tapMs);
        }
    }

    document.addEventListener("pointerdown", down, observe);
    document.addEventListener("pointermove", move, observe);
    document.addEventListener("pointerup", up, observe);
    document.addEventListener("pointercancel", cancel, observe);
    document.addEventListener("visibilitychange", cancel, observe);
    list.addEventListener("contextmenu", event => {
        if (active?.button.contains(event.target)) event.preventDefault();
    }, { signal });
    list.addEventListener("click", event => {
        if (!event.detail || !suppress?.contains(event.target)) return;
        suppress = null;
        event.preventDefault();
        event.stopPropagation();
    }, { signal, capture: true });

    return () => { cancel(); controller.abort(); };
}
