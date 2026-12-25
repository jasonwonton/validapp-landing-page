import { mediaZoom } from "./media-zoom.js";
import { setRuntimeStyles, clearRuntimeStyles } from "../runtime-style.js";

// ForYouPageTaps, ForYouHoldTaps and ForYouVideoScrubber on iOS. Only a
// committed gesture owns the pointer. One-finger vertical swipes still page.
const HOLD_MS = 350, DRIFT = 20, RELEASE_MS = 150;
const FINE_HINT = "valid:fy:scrub-fine-hint";
// A server that ignores Range can leave even a buffered file with a
// zero-length seekable range. Seeking there would jump back to the start.
const seekable = video => video.seekable.length > 0 && video.seekable.end(video.seekable.length - 1) > 0;
const clamp = value => Math.max(0, Math.min(1, value));
const playable = (video, seconds) => Math.max(0, Math.min(seconds, video.duration - 1 / 30));
function time(value, short) {
    const tenths = Math.floor(value * 10);
    return Math.floor(tenths / 600) + ":" + String(Math.floor(tenths / 10) % 60).padStart(2, "0")
        + (short ? "." + tenths % 10 : "");
}

export function playbackControls({ root, pager, signal, active, interrupt, sample, zoomed, scrubbed, discontinuity }) {
    let press, fast, suppressUntil = 0;

    function current() {
        const video = pager.activeVideo();
        if (!video || !active(video.dataset.postId) || video.error || document.hidden ||
            !Number.isFinite(video.duration) || video.duration <= 0) return;
        return video;
    }

    function controls(page, hidden) {
        // Fading doesn't prevent descendants with pointer-events:auto or
        // keyboard focus from acting invisibly beneath the viewer's finger.
        for (const group of page.querySelectorAll(".fy-info,.fy-rail,.fy-reply-hit")) group.inert = hidden;
        const header = root.parentElement?.querySelector(":scope > :is(.fy-header,.fy-list-bar)");
        if (header) header.inert = hidden;
    }

    function speed(video, page, on) {
        if (on && (video.paused || fast)) return;
        sample();
        video.playbackRate = on ? 2 : 1;
        fast = on ? { video, page } : null;
        page.classList.toggle("is-fast", on);
        controls(page, on);
        page.querySelector(".fy-progress").inert = on;
        page.querySelector("[data-fy-speed]").textContent = on ? "Play at normal speed" : "Play at double speed";
        if (on) window.ValidPreferences?.haptic?.("medium");
    }

    function stopSpeed() {
        if (fast) speed(fast.video, fast.page, false);
    }

    function describe(line, seconds, duration) {
        const now = String(duration < 5 ? Math.floor(seconds * 10) / 10 : Math.floor(seconds));
        if (line.getAttribute("aria-valuenow") === now && line.getAttribute("aria-valuemax") === String(duration)) return;
        line.setAttribute("aria-valuemax", String(duration));
        line.setAttribute("aria-valuenow", now);
        line.setAttribute("aria-valuetext", time(seconds, duration < 5) + " / " + time(duration, duration < 5));
    }

    function startScrub(p) {
        stopSpeed();
        interrupt();
        sample();
        scrubbed();
        p.wasPlaying = !p.video.paused;
        p.start = p.video.currentTime;
        p.video.pause();
        p.dragging = true;
        p.page.classList.add("is-scrubbing");
        controls(p.page, true);
        p.fraction = clamp(p.start / p.video.duration);
        const near = Math.abs(p.x - p.left - p.width * p.fraction) <= 22;
        p.anchor = near ? p.x : p.left;
        p.base = near ? p.fraction : 0;
        p.fine = false;
        if (p.video.duration > 60) {
            try { p.hint = !localStorage.getItem(FINE_HINT); } catch { /* Private browsing. */ }
        }
        window.ValidPreferences?.haptic?.("light");
    }

    function preview(p) {
        if (!p.video.seeking && p.pending != null) {
            p.video.currentTime = p.pending;
            p.pending = null;
        }
    }

    function drag(p, x, y) {
        const fine = p.video.duration > 60 && p.y - y >= 48;
        if (fine !== p.fine) {
            p.anchor = x;
            p.base = p.fraction;
            p.fine = fine;
            if (fine) p.hint = false;
        }
        p.fraction = clamp(p.base + (x - p.anchor) / p.width * (fine ? .25 : 1));
        const duration = p.video.duration;
        const at = p.fraction * duration;
        setRuntimeStyles(p.line, { "--fy-seek": (p.fraction * 100) + "%" });
        describe(p.line, at, duration);
        p.line.querySelector("b").textContent = p.line.getAttribute("aria-valuetext");
        p.line.querySelector("small").textContent = fine ? "Fine control" : p.hint ? "Slide up for fine control" : "";
        // A decoder can take much longer than a pointer move. Keep only
        // the newest preview, and finish with one exact seek on release.
        p.pending = playable(p.video, at);
        preview(p);
    }

    function finish(commit, resume) {
        const p = press;
        if (!p) return;
        press = null;
        clearTimeout(p.timer);
        p.listeners.abort();
        if (p.claimed) suppressUntil = performance.now() + RELEASE_MS;
        if (p.holding) stopSpeed();
        if (!p.dragging) return;
        p.page.classList.remove("is-scrubbing");
        controls(p.page, false);
        clearRuntimeStyles(p.line, "--fy-seek");
        if (p.video.duration > 60) {
            try { localStorage.setItem(FINE_HINT, "1"); } catch { /* Optional hint. */ }
        }
        if (p.video.dataset.postId !== p.page.dataset.fyPage || !Number.isFinite(p.video.duration)) return;
        discontinuity(p.page.dataset.fyPage);
        const target = playable(p.video, commit ? p.fraction * p.video.duration : p.start);
        p.video.currentTime = target;
        describe(p.line, target, p.video.duration);
        if (resume && p.wasPlaying && p.video === current() && p.video.paused) pager.togglePlay();
    }

    const zoom = mediaZoom({
        root, signal, enabled: page => !press?.dragging && active(page.dataset.fyPage),
        begin() { finish(false, true); stopSpeed(); interrupt(); zoomed(); },
        controls(page, hidden) {
            controls(page, hidden);
            for (const el of page.querySelectorAll(".fy-progress,[data-fy-speed],.fy-tap")) el.inert = hidden;
        },
    });

    function cancel({ resume = false } = {}) {
        zoom.reset();
        finish(false, resume);
        stopSpeed();
    }

    function claim(p) {
        p.claimed = true;
        clearTimeout(p.timer);
        if (p.page.isConnected) {
            try { p.page.setPointerCapture(p.id); } catch { /* Window still owns the release. */ }
        }
    }

    function move(e) {
        const p = press;
        if (!p || e.pointerId !== p.id || p.holding) return;
        if (p.video !== current()) return cancel();
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        const distance = Math.hypot(dx, dy);
        if (!p.dragging && distance >= 8 && p.band) {
            p.band = false;
            if (Math.abs(dx) >= 1.5 * Math.abs(dy)) {
                claim(p);
                startScrub(p);
            }
        }
        if (p.dragging) drag(p, e.clientX, e.clientY);
        else if (distance > DRIFT) {
            clearTimeout(p.timer);
            p.claimed = true; // A mouse drag can still produce a click.
        }
    }

    function up(e) {
        if (e.pointerId !== press?.id) return;
        if (press.dragging) drag(press, e.clientX, e.clientY);
        finish(true, true);
    }

    root.addEventListener("pointerdown", e => {
        if (!e.isPrimary || e.button !== 0 || press || e.target.closest("[data-fy-speed]")) return;
        const video = current();
        const page = e.target.closest("[data-fy-page]");
        if (!video || !page || page.dataset.fyPage !== video.dataset.postId) return;
        suppressUntil = 0;
        const line = page.querySelector(".fy-progress");
        const { left, top, width } = line.getBoundingClientRect();
        const x = e.clientX, y = e.clientY;
        const band = x >= left && x <= left + width && y >= top - 52 && y <= top + 19 &&
            // A drag on the caption's words is not a scrub; the strip under them still is.
            seekable(video) && !e.target.closest(".fy-rail, .fy-caption-text, button:not(.fy-tap, .fy-caption-toggle), a") && !page.querySelector(".fy-caption.is-open");
        const p = press = { video, page, line, x, y, left, width, band, id: e.pointerId, listeners: new AbortController() };
        const options = { capture: true, signal: p.listeners.signal };
        window.addEventListener("pointermove", move, options);
        window.addEventListener("pointerup", up, options);
        window.addEventListener("pointercancel", event => {
            if (event.pointerId === p.id) finish(false, true);
        }, options);
        window.addEventListener("pointerdown", () => {
            // A claimed drag tracks its original finger. Native pinch can
            // still take over via pointercancel.
            if (p.dragging) return;
            p.claimed = true;
            finish(false, true);
        }, options);
        if (video.paused) return;
        p.timer = setTimeout(() => {
            if (p !== press || p.video !== current() || video.paused) return;
            claim(p);
            p.holding = true;
            interrupt();
            speed(video, page, true);
        }, HOLD_MS);
    }, { signal });

    root.addEventListener("scroll", () => {
        if (press && !press.dragging) cancel();
    }, { passive: true, signal });
    root.addEventListener("contextmenu", e => {
        if (press && e.target.closest("[data-fy-page]") === press.page) e.preventDefault();
    }, { signal });
    root.addEventListener("click", e => {
        if (e.detail && (press?.claimed || performance.now() < suppressUntil)) {
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
        }
        const button = e.target.closest("[data-fy-speed]");
        if (!button) return;
        const video = current();
        const page = button.closest("[data-fy-page]");
        if (video && page?.dataset.fyPage === video.dataset.postId) speed(video, page, !fast);
    }, { capture: true, signal });
    root.addEventListener("keydown", e => {
        if (e.key === "Escape") {
            finish(false, true);
            stopSpeed();
            return;
        }
        const line = e.target.closest(".fy-progress");
        const video = line && current();
        if (!video || line.closest("[data-fy-page]")?.dataset.fyPage !== video.dataset.postId) return;
        const step = video.duration < 5 ? 1 : 5;
        const target = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step,
            Home: -video.duration, End: video.duration }[e.key];
        if (!Number.isFinite(target)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (press || !seekable(video)) return;
        stopSpeed();
        sample();
        scrubbed();
        discontinuity(video.dataset.postId);
        video.currentTime = playable(video, video.currentTime + target);
        describe(line, video.currentTime, video.duration);
    }, { capture: true, signal });
    window.addEventListener("blur", () => { finish(false, true); stopSpeed(); }, { signal });
    signal.addEventListener("abort", cancel, { once: true });

    return {
        cancel,
        retire(page) { zoom.retire(page); if (press?.page === page || fast?.page === page) cancel(); },
        beforeScrub(id) {
            if (press?.dragging && press.page.dataset.fyPage === id) return { time: press.start, playing: press.wasPlaying };
        },
        event(type, video) {
            if (type === "pause" && fast?.video === video && video.paused) stopSpeed();
            if ((type === "error" || type === "release") && (press?.video === video || fast?.video === video)) cancel();
            if (press?.dragging && press.video === video) {
                if (type === "seeked") preview(press);
            } else if ((type === "timeupdate" || type === "loadedmetadata" || type === "seeked") && current() === video) {
                const line = pager.page(video.dataset.postId)?.querySelector(".fy-progress");
                if (!line) return;
                const disabled = String(!seekable(video));
                if (line.getAttribute("aria-disabled") !== disabled) line.setAttribute("aria-disabled", disabled);
                describe(line, video.currentTime, video.duration);
            }
        },
    };
}
