// FeedModeCubePager. Only the two existing pages move. In particular a
// glimpse of For You must not start a video or count as a feed visit.
export function installModePager({ layer, panel, current, active, commit }) {
    let drag, turn;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const accessible = () => active() && !document.hidden
        && !document.querySelector("dialog[open], .detail-screen:not(.hidden)");

    function reset() {
        drag = null;
        if (!turn) return;
        for (const animation of turn.animations) animation.cancel();
        turn = null;
        layer.classList.remove("is-turning");
        document.body.classList.remove("fy-turning");
        layer.hidden = current() !== "for-you";
    }

    function begin() {
        if (turn || reduced.matches || !layer.animate || innerWidth > 600) return;
        const pager = layer.querySelector("[data-fy-pager]");
        const player = layer.querySelector(".fy-state") || pager;
        if (!player.childElementCount) return;
        const from = current();
        layer.hidden = false;
        layer.classList.add("is-turning");
        document.body.classList.add("fy-turning");
        const width = layer.clientWidth;
        const rect = panel.getBoundingClientRect();
        const mid = layer.clientHeight / 2 - rect.top;
        const face = (element, origin, offset) => {
            const frames = [offset, offset - 1].map(x => ({
                transformOrigin: origin,
                transform: `translate3d(${x * width}px,0,0) perspective(${width * 2}px) rotateY(${75 * x}deg)`,
                filter: `brightness(${1 - .35 * Math.abs(x)})`,
            }));
            const animation = element.animate(frames, { duration: 350, fill: "both" });
            animation.pause();
            return animation;
        };
        turn = { from, animations: [face(player, "right center", 0), face(panel, -rect.left + "px " + mid + "px", 1)] };
        position(0);
    }

    function position(fraction) {
        if (!turn) return;
        const progress = turn.from === "feed" ? 1 - fraction : fraction;
        for (const animation of turn.animations) animation.currentTime = 350 * progress;
    }

    function settle(next) {
        drag = null;
        if (!turn) return commit(next);
        const moving = turn;
        const target = next === "feed" ? 350 : 0;
        const start = moving.animations[0].currentTime;
        const duration = Math.max(90, Math.abs(target - start));
        const at = performance.now();
        function tick(time) {
            if (turn !== moving) return;
            if (!accessible() || current() !== moving.from) return reset();
            const t = Math.min(1, Math.max(0, time - at) / duration);
            const value = start + (target - start) * t * t * (3 - 2 * t);
            for (const animation of moving.animations) animation.currentTime = value;
            if (t < 1) return requestAnimationFrame(tick);
            reset();
            commit(next);
        }
        requestAnimationFrame(tick);
    }

    function tap(next) {
        if (current() === next || !accessible()) return;
        reset();
        begin();
        settle(next);
    }

    function start(event) {
        if (event.touches.length !== 1) return reset();
        if (turn || !active()) return;
        const onVideo = current() === "for-you";
        const root = onVideo ? layer : panel;
        const node = event.target;
        if (!root.contains(node) || !accessible() || node.closest("input, textarea, select, [contenteditable], .fy-header, .fy-switch-host, #storiesRoot")) return;
        if (onVideo) {
            const post = node.closest("[data-fy-page]");
            if (!post || post.querySelector("[data-fy-carousel]") || node.closest(".fy-rail, .fy-info, .fy-progress, [data-fy-action]")) return;
            const line = post.querySelector(".fy-progress");
            if (line && event.touches[0].clientY >= line.getBoundingClientRect().top - 52) return;
        } else {
            // Story trays, the For You shelf and other horizontal scrollers
            // own the gesture all the way to their edges.
            for (let el = node; el && el !== panel; el = el.parentElement) {
                if (el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX)) return;
            }
        }
        const { clientX: x, clientY: y, identifier } = event.touches[0];
        if (x < 20 || x > innerWidth - 20) return;
        drag = { x, y, identifier, from: current(), direction: onVideo ? -1 : 1, node, time: performance.now() };
    }

    function move(event) {
        if (!drag) return;
        const point = event.touches[0];
        if (event.touches.length !== 1 || point.identifier !== drag.identifier || current() !== drag.from
            || !drag.node.isConnected || drag.node.closest(".is-zooming, .is-fast, .is-scrubbing")) return reset();
        const distance = drag.direction * (point.clientX - drag.x);
        const vertical = Math.abs(point.clientY - drag.y);
        if (!drag.claimed) {
            if (Math.max(Math.abs(distance), vertical) < 10) return;
            if (distance <= vertical * 1.5 || !accessible()) return reset();
            drag.claimed = true;
            begin();
        }
        position(Math.min(1, Math.max(0, distance / innerWidth)));
    }

    function end(event) {
        if (!drag) return;
        const point = event.changedTouches[0];
        if (!drag.claimed || point?.identifier !== drag.identifier || !accessible()
            || !drag.node.isConnected || current() !== drag.from) return reset();
        const distance = drag.direction * (point.clientX - drag.x);
        const threshold = performance.now() - drag.time < 250 ? 62 : innerWidth * .33;
        const change = distance >= threshold && distance > Math.abs(point.clientY - drag.y) * 1.25;
        settle(change ? (drag.from === "feed" ? "for-you" : "feed") : drag.from);
    }

    const passive = { passive: true, capture: true };
    document.addEventListener("touchstart", start, passive);
    document.addEventListener("touchmove", move, passive);
    document.addEventListener("touchend", end, passive);
    document.addEventListener("touchcancel", reset, passive);
    document.addEventListener("visibilitychange", reset);
    window.addEventListener("resize", reset);
    return { tap, reset };
}
