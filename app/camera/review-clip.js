// The clip under review, playing (six7 ios ChatCaptureVideoPreview): it loops
// with its sound from the moment it shows, with no player over it, and stops
// while the page is away or a sheet plays its own copy.
//
// Browsers add two things. They may want a tap before any sound, or before a
// clip plays at all: it then goes on muted and offers that tap, as a Story
// does. And their controls, now gone, were how the keyboard and screen readers
// paused it: `toggle` is for that.

/**
 * @param {HTMLVideoElement} video
 * @param {{ onChange?: () => void }} [options] called when `offer` or `paused` may have changed.
 */
export function createReviewClip(video, { onChange = () => {} } = {}) {
    const holds = new Set();
    let offer = null; // what a tap brings back: "sound", "play", or null
    let paused = false;
    let closed = false;
    let attempt = 0;

    async function play() {
        const mark = ++attempt;
        if (closed || paused || holds.size) return void video.pause();
        try {
            await video.play();
            if (mark !== attempt) return;
            offer = video.muted ? "sound" : null;
        } catch (error) {
            // Stopped before it began, or a clip that can't play: a tap would change nothing.
            if (mark !== attempt || error?.name !== "NotAllowedError") return;
            if (!video.muted) {
                video.muted = true;
                return play();
            }
            offer = "play";
        }
        onChange();
    }

    /** Any tap on the review: the browser takes sound from here on. */
    function tapped() {
        if (!offer || paused) return;
        video.muted = false;
        void play();
    }

    return {
        get offer() { return paused ? null : offer; },
        get paused() { return paused || offer === "play"; },
        /** Plays this file from its start, with its sound. */
        show(url) {
            video.src = url;
            video.muted = false;
            offer = null;
            paused = false;
            onChange();
            return play();
        },
        /** Stopped for `reason` until it is let go; a pause of the person's own stays. */
        hold(reason, on) {
            if (holds.has(reason) === on) return;
            if (on) holds.add(reason); else holds.delete(reason);
            void play();
        },
        tapped,
        toggle() {
            if (offer === "play" && !paused) return tapped();
            paused = !paused;
            if (!paused) video.muted = false;
            onChange();
            void play();
        },
        close() {
            closed = true;
            void play();
        },
    };
}
