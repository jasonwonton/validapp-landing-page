// Full-screen media gestures, after iOS ChatMediaViewer: drag down to dismiss
// (the media shrinks, rounds, tilts and the backdrop fades; past 110 px, or a
// fast flick, it flies off), and zoom as Photos does: the spot under the
// fingers stays under them, it gives and springs back past either end, a pan
// glides on and stops at the photo's own edges, and a double tap zooms into
// the spot tapped. Only the photo moves; what's around it clears out of the way.
// Loaded on demand the first time the viewer opens.
import { setRuntimeStyles } from "../runtime-style.js";
import { bindPhotoPager } from "./photo-pager.js";

const DISMISS_DISTANCE = 110;
const DISMISS_PREDICTED = 220;
const MAX_ZOOM = 5;
const DOUBLE_TAP_ZOOM = 2.5;

// Pinched past an end the zoom follows less and less.
export const pinchZoom = raw => raw < 1 ? raw ** 0.4 : raw > MAX_ZOOM ? MAX_ZOOM * (raw / MAX_ZOOM) ** 0.3 : raw;

// The pans one axis allows at `zoom`, least and most. `start` and `length` are
// the photo's on the screen at its own size and `origin` the point it scales
// about. A photo longer than the screen stops with its edge at the screen's. A
// shorter one has one resting place, which moves from where it sat at its own
// size to the middle of the screen as it grows to fill it.
export function panRange(start, length, screen, origin, zoom) {
    if (length * zoom >= screen) {
        const first = -(origin + (start - origin) * zoom);
        return [first + screen - length * zoom, first];
    }
    const middle = start + length / 2, fill = screen / length;
    const grown = fill > 1 ? Math.min(Math.max((zoom - 1) / (fill - 1), 0), 1) : 0;
    const rest = middle + (screen / 2 - middle) * grown - (origin + (middle - origin) * zoom);
    return [rest, rest];
}

const clamp = (value, [least, most]) => Math.max(least, Math.min(most, value));

// Dragged past an edge the photo gives, less the further it goes.
export function stretched(value, range, screen) {
    const edge = clamp(value, range), over = Math.abs(value - edge);
    return edge + Math.sign(value - edge) * screen * (1 - 1 / (over * 0.55 / screen + 1));
}

// One axis of a pan after the finger lifts: it slows down, and past an edge a
// spring brings it back. Returns the next place and speed (px, px per ms).
export function drift(value, speed, ms, range) {
    const edge = clamp(value, range), over = value - edge;
    if (!over) return [value + speed * ms, speed * 0.998 ** ms];
    const pull = 0.014, fade = Math.exp(-pull * ms), push = speed + pull * over;
    const next = (over + push * ms) * fade, after = (speed - pull * push * ms) * fade;
    return next * over <= 0 || (Math.abs(next) < 0.3 && Math.abs(after) < 0.02) ? [edge, 0] : [edge + next, after];
}

export function bindViewerGestures({ dialog, stage, target, readRoom, openPhoto, showOverlay, onDismiss, canZoom = () => true, canDismiss = () => true, onDismissStart }) {
    const pointers = new Map();
    let zoom = 1, panX = 0, panY = 0, dismissTimer = null;
    // Where the zoom is heading, the running motion and whether it's a glide.
    let aim = 1, motion = 0, gliding = false, frame = null;
    let drag = null, pinch = null, lastTap = null, dismissing = false;
    const reduceMotion = () => matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const pager = bindPhotoPager({
        dialog, stage, readRoom, openPhoto, showOverlay, reduceMotion,
        canTurn: () => !dismissing && !pointers.size && aim === 1,
    });

    function media() { return target(); }
    function apply({ dismissX = 0, dismissY = 0, transition = false } = {}) {
        const element = media();
        if (!element) return;
        const progress = Math.min(Math.max(dismissY / 220, 0), 1);
        const scale = zoom * (1 - progress * 0.28);
        const radius = progress > 0 ? 44 * progress ** 0.45 : 0;
        const rotate = dismissX / 90;
        setRuntimeStyles(element, {
            transition: transition && !reduceMotion() ? "transform .34s cubic-bezier(.2,.9,.3,1.12)" : "none",
            transform: `translate(${panX + dismissX}px, ${panY + dismissY}px) rotate(${rotate}deg) scale(${scale})`,
            // Only while it moves: held, the browser keeps the picture it
            // drew at its own size and a zoomed photo stays soft.
            "will-change": motion || pointers.size ? "transform" : null,
            "--chat-viewer-radius": `${radius}px`,
        });
        setRuntimeStyles(dialog, { "--chat-viewer-backdrop": String(1 - progress) });
        dialog.classList.toggle("is-zoomed", aim > 1.01);
        dialog.classList.toggle("is-dragging", progress > 0);
    }

    // The photo at its own size and the screen it zooms into.
    function measure() {
        const box = stage.getBoundingClientRect(), screen = dialog.getBoundingClientRect();
        const photo = [...(media()?.querySelectorAll("img:not(.chat-viewer-placeholder)") || [])].find(image => image.offsetWidth);
        const left = box.left - screen.left, top = box.top - screen.top;
        frame = {
            width: screen.width, height: screen.height,
            // Where the photo scales from, on the page and on the screen.
            pageX: box.left + box.width / 2, pageY: box.top + box.height / 2,
            x: left + box.width / 2, y: top + box.height / 2,
            photo: photo
                ? { x: left + photo.offsetLeft, y: top + photo.offsetTop, width: photo.offsetWidth, height: photo.offsetHeight }
                : { x: left, y: top, width: box.width, height: box.height },
        };
    }
    const rangeX = at => panRange(frame.photo.x, frame.photo.width, frame.width, frame.x, at);
    const rangeY = at => panRange(frame.photo.y, frame.photo.height, frame.height, frame.y, at);

    function stop() {
        cancelAnimationFrame(motion);
        motion = 0;
        gliding = false;
    }

    function run(step) {
        let last = performance.now();
        const tick = now => {
            const more = step(Math.min(32, Math.max(0, now - last)), now);
            last = now;
            motion = more ? requestAnimationFrame(tick) : 0;
            if (!more) gliding = false;
            apply();
        };
        motion = requestAnimationFrame(tick);
    }

    // The zoom and pan with (x, y) on the page held still, inside the limits.
    function placeAround(next, x, y) {
        const to = Math.max(1, Math.min(MAX_ZOOM, next)), settled = to <= 1.01 ? 1 : to, ratio = settled / zoom;
        return [settled,
            clamp((panX - (x - frame.pageX)) * ratio + (x - frame.pageX), rangeX(settled)),
            clamp((panY - (y - frame.pageY)) * ratio + (y - frame.pageY), rangeY(settled))];
    }

    // Zoom and pan travel together, so the spot zoomed into holds still.
    function moveTo(place) {
        stop();
        aim = place[0];
        const from = [zoom, panX, panY], began = performance.now();
        if (reduceMotion() || from.every((value, index) => Math.abs(value - place[index]) < 0.001)) {
            [zoom, panX, panY] = place;
            return apply();
        }
        run((_, now) => {
            const time = Math.min(1, Math.max(0, now - began) / 320), eased = 1 - (1 - time) ** 3;
            [zoom, panX, panY] = time < 1 ? from.map((value, index) => value + (place[index] - value) * eased) : place;
            return time < 1;
        });
    }

    function glide(speedX, speedY) {
        const horizontal = rangeX(zoom), vertical = rangeY(zoom);
        stop();
        if (reduceMotion()) {
            panX = clamp(panX, horizontal); panY = clamp(panY, vertical);
            return apply();
        }
        gliding = true;
        run(ms => {
            [panX, speedX] = drift(panX, speedX, ms, horizontal);
            [panY, speedY] = drift(panY, speedY, ms, vertical);
            return Math.hypot(speedX, speedY) > 0.02 || panX !== clamp(panX, horizontal) || panY !== clamp(panY, vertical);
        });
    }

    function startDrag(x, y, extra) {
        const at = performance.now();
        drag = { x, y, panX, panY, at, lastX: x, lastY: y, lastAt: at, speedX: 0, velocity: 0, active: false, ...extra };
    }

    function reset() {
        clearTimeout(dismissTimer);
        pointers.clear();
        pager.sync(true);
        stop();
        dialog.classList.remove("is-pinching");
        zoom = 1; aim = 1; panX = 0; panY = 0; drag = null; pinch = null; lastTap = null; dismissing = false;
        apply();
    }

    function finishDismiss(dx) {
        dismissing = true;
        onDismissStart?.();
        const height = Math.max(innerHeight, 900) + 120;
        apply({ dismissX: dx * 0.35, dismissY: height, transition: true });
        dismissTimer = setTimeout(() => { onDismiss(); reset(); }, reduceMotion() ? 0 : 200);
    }

    stage.addEventListener("pointerdown", (event) => {
        if (dismissing || event.button > 0 || event.target.closest("button")) return;
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        try { stage.setPointerCapture(event.pointerId); } catch (_) { /* Pointer may already be gone. */ }
        if (pointers.size === 2 && canZoom()) {
            const [a, b] = [...pointers.values()];
            if (drag?.paging) pager.finish(0, 0);
            drag = null; lastTap = null;
            stop();
            measure();
            const x = (a.x + b.x) / 2 - frame.pageX, y = (a.y + b.y) / 2 - frame.pageY;
            pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom, spotX: (x - panX) / zoom, spotY: (y - panY) / zoom };
            // At once, not when the pinch has moved: its first finger may
            // have begun to turn the page or drag the viewer away.
            dialog.classList.add("is-pinching");
            apply();
        } else if (pointers.size === 1) {
            // A finger on a gliding photo holds it.
            const caught = gliding;
            if (caught) stop();
            startDrag(event.clientX, event.clientY, { caught });
        }
    });

    stage.addEventListener("pointermove", (event) => {
        if (!pointers.has(event.pointerId) || dismissing) return;
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pinch && pointers.size >= 2) {
            const [a, b] = [...pointers.values()];
            zoom = pinchZoom(pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y) / pinch.distance);
            aim = zoom;
            panX = (a.x + b.x) / 2 - frame.pageX - pinch.spotX * zoom;
            panY = (a.y + b.y) / 2 - frame.pageY - pinch.spotY * zoom;
            pinch.x = (a.x + b.x) / 2; pinch.y = (a.y + b.y) / 2;
            apply();
            return;
        }
        if (!drag) return;
        const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
        const now = performance.now();
        if (aim > 1) {
            if (!drag.panning) {
                if (Math.hypot(dx, dy) < 4) return;
                stop();
                measure();
                // From here, so the photo doesn't jump the distance waited.
                Object.assign(drag, { panning: true, x: event.clientX, y: event.clientY, panX, panY, lastX: event.clientX, lastY: event.clientY, lastAt: now });
                lastTap = null;
                return;
            }
            const ms = Math.max(1, now - drag.lastAt);
            drag.speedX = drag.speedX * 0.4 + (event.clientX - drag.lastX) / ms * 0.6;
            drag.velocity = drag.velocity * 0.4 + (event.clientY - drag.lastY) / ms * 0.6;
            drag.lastX = event.clientX; drag.lastY = event.clientY; drag.lastAt = now;
            panX = stretched(drag.panX + event.clientX - drag.x, rangeX(zoom), frame.width);
            panY = stretched(drag.panY + event.clientY - drag.y, rangeY(zoom), frame.height);
            apply();
            return;
        }
        if (drag.spent) return;
        drag.speedX = (event.clientX - drag.lastX) / Math.max(1, now - drag.lastAt);
        drag.lastX = event.clientX;
        drag.velocity = (event.clientY - drag.lastY) / Math.max(1, now - drag.lastAt);
        drag.lastY = event.clientY; drag.lastAt = now;
        if (!drag.active) {
            if (Math.hypot(dx, dy) < 12) return;
            lastTap = null;
            if (motion) { stop(); zoom = 1; panX = 0; panY = 0; apply(); }
            drag.paging = Math.abs(dx) > Math.abs(dy) && pager.begin();
            if (!drag.paging && (dy <= Math.abs(dx) || !canDismiss())) { drag = null; return; }
            drag.active = true;
        }
        if (drag.paging) return pager.move(dx);
        apply({ dismissX: dx, dismissY: Math.max(0, dy) });
    });

    function release(event) {
        if (!pointers.has(event.pointerId)) return;
        pointers.delete(event.pointerId);
        if (pinch) {
            const { x, y } = pinch;
            if (pointers.size < 2) {
                pinch = null;
                measure();
                const place = placeAround(zoom, x ?? frame.pageX, y ?? frame.pageY);
                const [last] = pointers.values();
                // The finger still down carries on as a pan, but never turns
                // the page or closes the viewer.
                if (last && place[0] === zoom) startDrag(last.x, last.y, { spent: true });
                else moveTo(place);
            }
            if (!pointers.size) dialog.classList.remove("is-pinching");
            return;
        }
        if (!pointers.size) dialog.classList.remove("is-pinching");
        const current = drag;
        drag = null;
        if (!current || dismissing) return;
        if (current.panning || ((current.spent || current.caught) && aim > 1)) {
            if (!frame) measure();
            const moving = event.type !== "pointercancel" && performance.now() - current.lastAt < 80;
            return glide(moving ? current.speedX : 0, moving ? current.velocity : 0);
        }
        if (current.spent) return apply();
        const dx = event.clientX - current.x, dy = event.clientY - current.y;
        if (current.active) {
            // A flick counts only if the finger was still moving when it lifted.
            if (current.paging) {
                const vx = performance.now() - current.lastAt < 100 ? current.speedX : 0;
                if (event.type === "pointercancel") pager.finish(0, 0);
                else pager.finish(dx, dx + vx * 250);
                return;
            }
            const velocity = performance.now() - current.lastAt < 100 ? current.velocity : 0;
            const predicted = dy + velocity * 250;
            if (event.type !== "pointercancel" && (dy > DISMISS_DISTANCE || predicted > DISMISS_PREDICTED)) finishDismiss(dx);
            else apply({ transition: true });
            return;
        }
        if (event.type === "pointercancel" || Math.hypot(dx, dy) > 12 || performance.now() - current.at > 300) return;
        // Mouse double-clicks arrive as `dblclick`; touch and pen taps are paired here.
        if (event.pointerType === "mouse") return;
        const now = performance.now();
        if (lastTap && now - lastTap.at < 300 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 30) {
            lastTap = null;
            toggleZoom(event.clientX, event.clientY);
        } else lastTap = { at: now, x: event.clientX, y: event.clientY };
    }
    function toggleZoom(x, y) {
        if (!canZoom() || dismissing) return;
        measure();
        moveTo(aim > 1 ? [1, 0, 0] : placeAround(DOUBLE_TAP_ZOOM, x, y));
    }
    // A mouse drag on an <img> would otherwise start a native drag and cancel the pointer.
    stage.addEventListener("dragstart", (event) => event.preventDefault());
    stage.addEventListener("dblclick", (event) => { event.preventDefault(); toggleZoom(event.clientX, event.clientY); });
    stage.addEventListener("pointerup", release);
    stage.addEventListener("pointercancel", release);

    // Trackpad pinch arrives as ctrl+wheel on desktop browsers; zoomed in, two
    // fingers (or a wheel) pan.
    stage.addEventListener("wheel", (event) => {
        if ((!event.ctrlKey && aim <= 1) || !canZoom() || pointers.size || dismissing) return;
        event.preventDefault();
        stop();
        measure();
        if (event.ctrlKey) [zoom, panX, panY] = placeAround(zoom * Math.exp(-event.deltaY / 100), event.clientX, event.clientY);
        else {
            panX = clamp(panX - event.deltaX, rangeX(zoom));
            panY = clamp(panY - event.deltaY, rangeY(zoom));
        }
        aim = zoom;
        apply();
    }, { passive: false });

    return { reset, syncPages: () => pager.sync(), get zoomed() { return aim > 1.01; }, get busy() { return dismissing || pointers.size > 0; } };
}
