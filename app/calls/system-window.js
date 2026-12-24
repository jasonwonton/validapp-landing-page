// Leaving Valid during a video call keeps the other person's picture in the
// system's own small window (iOS CallPictureInPictureController). A browser
// opens that window in one of three ways, each with its own condition:
//  - Chrome on a computer asks for it as the tab is left, if the page answers
//    "enterpictureinpicture" and is using the microphone or camera;
//  - Chrome on Android shrinks the whole app when Home is pressed, if the
//    video fills a full-screen page. That page still counts as visible;
//  - on Android a tap opens it, and it then stays over other apps: Minimize.
// Any other browser gets nothing from this file.

// How long a page that was just hidden waits for the browser to ask.
const OPENING_MS = 600;

/**
 * @param {object} options
 * @param {() => HTMLVideoElement|null} options.getVideo the picture the call shows now
 * @param {() => void} options.onOpen
 * @param {(how: { tapped: boolean }) => void} options.onClose closed by the
 *   person or the browser, not by close(); `tapped`: a tap had opened it
 */
export function createSystemWindow({ getVideo, onOpen, onClose }) {
    const android = /Android/i.test(navigator.userAgent);
    const supported = document.pictureInPictureEnabled === true && typeof HTMLVideoElement.prototype.requestPictureInPicture === "function";
    let answers = supported, armed = false;
    // The element in the window, or on its way there.
    let shown = null, tapped = false;
    const waiting = new Set();
    const isOpen = () => Boolean(shown) && document.pictureInPictureElement === shown;

    function arm(on) {
        if (!answers || on === armed) return;
        try {
            navigator.mediaSession.setActionHandler("enterpictureinpicture", on ? () => { void show(getVideo()); } : null);
            armed = on;
        } catch (_) { answers = false; /* This browser never asks. */ }
    }

    async function show(video) {
        if (!supported || !video || video === shown) return isOpen();
        const before = shown;
        shown = video;
        try {
            if (!video.readyState) await new Promise(resolve => video.addEventListener("loadedmetadata", resolve, { once: true }));
            if (shown !== video) return false;
            await video.requestPictureInPicture();
        } catch (_) {
            // Refused: a window that was already there still shows the last picture.
            if (shown === video) shown = before && document.pictureInPictureElement === before ? before : null;
            return false;
        }
        if (shown !== video) { leave(video); return false; }
        video.addEventListener("leavepictureinpicture", left);
        for (const done of [...waiting]) done();
        onOpen();
        return true;
    }

    function left({ target }) {
        target.removeEventListener("leavepictureinpicture", left);
        // Another picture took its place, or close() did it.
        if (target !== shown) return;
        const how = { tapped };
        shown = null;
        tapped = false;
        onClose(how);
    }

    function leave(video) {
        if (document.pictureInPictureElement === video) void document.exitPictureInPicture().catch(() => {});
    }

    function close() {
        const video = shown;
        shown = null;
        tapped = false;
        if (video) leave(video);
    }

    return {
        isOpen,
        close,
        /** After each redraw: the window follows the call's picture and goes with the last camera. */
        follow() {
            const video = getVideo();
            arm(Boolean(video));
            if (!shown) return;
            if (!video) close();
            else void show(video);
        },
        /** Minimize, on Android: inside the tap. */
        openOnTap() {
            if (!android || !supported) return;
            tapped = true;
            void show(getVideo()).then(open => { if (!open && !shown) tapped = false; });
        },
        /** Whether a page hidden just now may still be in sight through the window. */
        mayCover: () => Boolean(shown) || (armed && !android && Boolean(getVideo()?.readyState)),
        /** Waits for the browser to open the window; false when it does not. */
        async covers() {
            if (!isOpen()) await new Promise(resolve => {
                const done = () => { clearTimeout(timer); waiting.delete(done); resolve(); };
                const timer = setTimeout(done, OPENING_MS);
                waiting.add(done);
            });
            return isOpen();
        },
        /** The call screen over the whole display, as on the iPhone. Needs a tap. */
        fillScreen(card) {
            if (!android || !supported || !document.fullscreenEnabled || document.fullscreenElement || !navigator.userActivation?.isActive) return;
            void card.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
        },
        leaveScreen(card) {
            if (document.fullscreenElement === card) void document.exitFullscreen().catch(() => {});
        },
    };
}
