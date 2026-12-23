import { clearRuntimeStyles, setRuntimeStyles } from "../runtime-style.js";

// ForYouPhotoZoom. Keep the page still and transform only its existing media,
// so the playing video and the carousel's current scroll position survive.
function pair(touches) {
    const [a, b] = touches;
    return {
        x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2,
        span: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
    };
}

export function mediaZoom({ root, signal, enabled, begin, controls }) {
    let pinch;
    function reset() {
        if (!pinch) return;
        const { page, media, spring, started } = pinch;
        pinch = null;
        spring?.cancel();
        clearRuntimeStyles(media, "transform");
        if (started) {
            page.classList.remove("is-zooming");
            controls(page, false);
        }
    }

    function release() {
        if (!pinch || pinch.spring) return;
        if (!pinch.started || matchMedia("(prefers-reduced-motion: reduce)").matches) return reset();
        const { media } = pinch;
        const spring = pinch.spring = media.animate(
            [{ transform: media.style.transform }, { transform: "none" }],
            { duration: 280, easing: "cubic-bezier(.2,.9,.3,1.05)", fill: "forwards" },
        );
        spring.onfinish = () => { if (pinch?.spring === spring) reset(); };
    }

    function fingers(event) {
        const { touches } = event;
        const starting = event.type === "touchstart";
        if (!starting && (!pinch || pinch.spring)) return;
        if (touches.length === 0) return release();
        if (touches.length !== 2) {
            if (pinch) pinch.anchor = null;
            return;
        }
        const page = touches[0].target?.closest?.("[data-fy-page]");
        if (!page || !root.contains(page) || !page.contains(touches[1].target) || !enabled(page) ||
            window.visualViewport?.scale > 1.01 || (starting && !event.cancelable)) return;
        const media = page.querySelector("[data-fy-media]");
        if (!media) return;
        // Leave one-finger scroll and browser zoom outside the active post alone.
        if (starting) event.preventDefault();
        const rect = page.getBoundingClientRect();
        const transform = getComputedStyle(media).transform;
        const matrix = new DOMMatrixReadOnly(transform === "none" ? undefined : transform);
        if (pinch?.spring) reset();
        // If a finger briefly lifts, rebase on the current drawn frame.
        pinch = {
            page, media, started: pinch?.started ?? false,
            anchor: pair(touches), cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2,
            base: matrix.a, dx: matrix.e, dy: matrix.f,
        };
    }
    root.addEventListener("touchstart", fingers, { signal, passive: false });
    // The last finger can belong to a different target after a regrip.
    document.addEventListener("touchend", fingers, { signal, passive: true, capture: true });
    document.addEventListener("touchcancel", reset, { signal, passive: true, capture: true });
    root.addEventListener("touchmove", event => {
        const p = pinch;
        if (!p?.anchor || p.spring || event.touches.length !== 2) return;
        if (!enabled(p.page)) return reset();
        const a = p.anchor, point = pair(event.touches);
        if (!p.started) {
            if (Math.abs(point.span - a.span) < 4) return;
            p.started = true;
            begin();
            p.page.classList.add("is-zooming");
            controls(p.page, true);
        }
        const scale = Math.min(3, Math.max(.6, p.base * point.span / a.span));
        const x = point.x - p.cx - (a.x - p.cx - p.dx) * scale / p.base;
        const y = point.y - p.cy - (a.y - p.cy - p.dy) * scale / p.base;
        setRuntimeStyles(p.media, { transform: `translate(${x}px, ${y}px) scale(${scale})` });
    }, { signal, passive: true });
    window.addEventListener("blur", reset, { signal });
    window.addEventListener("resize", reset, { signal });
    document.addEventListener("visibilitychange", reset, { signal });
    return { reset, retire(page) { if (pinch?.page === page) reset(); } };
}
