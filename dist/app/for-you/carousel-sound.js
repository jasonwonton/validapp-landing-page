import { isWebOff, setVideoSource } from "./contract.js";

// One visit to a photo post owns one lookup and one track. The upright
// disc, photo and swipe gestures remain available if audio is refused.
export function carouselSound({ post, page, api, mediaKeys, sound, turnOff, pauses, covered }) {
    const { id, start_ms } = post.sound;
    const sameSession = api.shareSession(api.account());
    let attempt, timer, track, failed = false, blocked = !sound.on, playing = false;
    let paused = pauses.has(post), retries = 0, stopped = false;
    const current = () => !stopped && sameSession() && !document.hidden;
    const wantsPlay = () => current() && !paused && !blocked && !covered();

    function paint() {
        const node = page();
        if (!node) return;
        node.classList.toggle("is-playing", playing);
        node.classList.toggle("is-sound-failed", !stopped && (failed || blocked));
        const icon = node.querySelector("[data-fy-paused]");
        if (icon) {
            icon.setAttribute("aria-label", "Sound paused");
            icon.hidden = stopped || !paused || failed || blocked;
        }
    }

    function release() {
        clearTimeout(timer);
        attempt?.abort();
        if (track) {
            track.pause();
            track.removeAttribute("src");
            track.load();
            track = null;
        }
        playing = false;
    }

    function fail(retry) {
        release();
        if (current() && retry && retries++ === 0) return void load();
        failed = true;
        paint();
    }

    function waiting() {
        clearTimeout(timer);
        if (wantsPlay()) timer = setTimeout(() => fail(true), 20000);
    }

    function sync() {
        if (!track) return;
        if (!track.readyState) return waiting();
        if (!wantsPlay()) {
            clearTimeout(timer);
            track.pause();
            playing = false;
            return paint();
        }
        const audio = track;
        waiting();
        audio.play().catch(error => {
            if (track !== audio || !wantsPlay() || error.name === "AbortError") return;
            if (error.name !== "NotAllowedError") return fail(true);
            // Keep the decoded track ready for the next trusted tap.
            clearTimeout(timer);
            blocked = true;
            playing = false;
            paint();
        });
    }

    async function load() {
        failed = false;
        const { signal } = attempt = new AbortController();
        paint();
        try {
            const detail = await api.sound(id, { audioOnly: true, signal });
            if (!current() || signal.aborted) return;
            const url = detail?.audio_url;
            if (detail?.id !== id || detail.status !== "live" || !url) return fail(false);
            if (!mediaKeys.handHeaders(url, detail.audio_request_headers, retries > 0)) return fail(false);
            await mediaKeys.ready();
            if (!current() || signal.aborted) return;
            const audio = track = new Audio();
            const events = { signal };
            let start = 0;
            audio.addEventListener("error", () => fail(true), events);
            audio.addEventListener("waiting", waiting, events);
            audio.addEventListener("playing", () => {
                if (!wantsPlay()) return sync();
                clearTimeout(timer);
                playing = true;
                paint();
            }, events);
            audio.addEventListener("ended", () => {
                audio.currentTime = start;
                sync();
            }, events);
            audio.addEventListener("loadedmetadata", () => {
                // As in LoopingCarouselSound, never loop a sub-half-second tail.
                const cut = Number(start_ms) / 1000;
                if (cut > 0 && audio.duration - cut >= .5) start = cut;
                audio.currentTime = start;
                sync();
            }, { once: true, signal });
            audio.preload = "auto";
            setVideoSource(audio, url, { request_headers: detail.audio_request_headers });
            waiting();
        } catch (error) {
            if (!current() || signal.aborted) return;
            if (isWebOff(error)) return turnOff();
            fail(!error.status || error.status >= 500 || [408, 429].includes(error.status));
        }
    }

    void load();
    return {
        paint, sync,
        get paused() { return paused; },
        toggle() {
            if (!current()) return;
            const retry = failed || blocked;
            if (blocked) sound.set(true);
            blocked = false;
            paused = !retry && !paused;
            if (paused) pauses.add(post);
            else pauses.delete(post);
            if (failed) {
                retries = 0;
                void load();
            } else {
                paint();
                sync();
            }
            return retry ? "unmuted" : paused ? "paused" : "playing";
        },
        stop() { stopped = true; release(); paint(); },
    };
}
