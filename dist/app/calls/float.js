import { setRuntimeStyles } from "../runtime-style.js";

// The iPhone shrinks a video call to a small floating picture: it keeps
// playing, moves to the corner it is dragged to, and a tap returns to the
// call. It plays through its own element, so the call screen's elements never
// move in the page (which would restart them on Safari).
export function createCallFloat({ onReturn }) {
    const node = document.createElement("button");
    node.type = "button";
    node.className = "call-float";
    node.hidden = true;
    document.body.append(node);
    let track = null, video = null, drag = null, moved = false;
    let corner = { right: true, bottom: true };

    function place() {
        node.classList.toggle("at-left", !corner.right);
        node.classList.toggle("at-top", !corner.bottom);
        setRuntimeStyles(node, { translate: null });
    }

    function hide() {
        if (video) { track?.detach?.(video); video.remove(); }
        track = video = null;
        drag = null;
        node.hidden = true;
        node.classList.remove("is-dragging", "is-away");
        setRuntimeStyles(node, { translate: null });
    }

    function show(next, { mirrored, title }) {
        node.setAttribute("aria-label", `Return to call with ${title}`);
        if (track !== next) {
            // The system's window closes with its element, so there the same one shows the next person.
            const kept = node.classList.contains("is-away") ? video : null, before = track;
            if (!kept) hide();
            track = next;
            video = kept ? next.attach(kept) : next.attach();
            if (kept) before.detach?.(kept);
            video.autoplay = video.playsInline = video.muted = true;
            void video.play?.()?.catch?.(() => {});
            if (video !== kept) node.replaceChildren(video);
        }
        video.className = "call-video-track";
        video.classList.toggle("mirrored", mirrored);
        if (node.hidden) { node.hidden = false; place(); }
    }

    node.addEventListener("pointerdown", event => {
        if (event.button !== 0) return;
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
        moved = false;
        node.setPointerCapture?.(event.pointerId);
    });
    node.addEventListener("pointermove", event => {
        if (drag?.id !== event.pointerId) return;
        const x = event.clientX - drag.x, y = event.clientY - drag.y;
        if (!moved && Math.hypot(x, y) < 8) return;
        moved = true;
        node.classList.add("is-dragging");
        setRuntimeStyles(node, { translate: `${x}px ${y}px` });
    });
    const drop = event => {
        if (drag?.id !== event.pointerId) return;
        drag = null;
        if (!moved) return;
        const box = node.getBoundingClientRect();
        corner = { right: box.left + box.width / 2 > innerWidth / 2, bottom: box.top + box.height / 2 > innerHeight / 2 };
        node.classList.remove("is-dragging");
        place();
    };
    node.addEventListener("pointerup", drop);
    node.addEventListener("pointercancel", drop);
    node.addEventListener("click", () => {
        if (moved) { moved = false; return; }
        onReturn();
    });
    return {
        show, hide, shown: () => !node.hidden,
        video: () => node.hidden ? null : video,
        /** Out of sight while the system's own window shows the same picture. */
        away: value => node.classList.toggle("is-away", value),
    };
}
