// Call sound must be started from the person's own tap. Chrome allows sound
// for the rest of the page's life after one tap (sticky activation); Safari,
// on iPhone above all, allows it per media element, and only for an element
// that first played inside a tap. The remote voice arrives seconds after the
// tap (permission check, accept, join, connect), so the elements that will
// carry it are made and played here, inside the Accept or Call tap, and
// handed to LiveKit's track.attach(element) later.
//
// Production 2026-12-09..15: the other person's audio was reported blocked in
// 21% of desktop installed-app calls and half of iPhone web calls.

// A call has at most 8 people (the server's participant_limit): 7 voices.
const POOL_SIZE = 7;

// A 0.1 s silent mono WAV (blob: URLs are already allowed for the ringtone).
function silentURL(win) {
    const rate = 8000, samples = 800;
    const view = new DataView(new ArrayBuffer(44 + samples * 2));
    const text = (offset, value) => [...value].forEach((character, index) => view.setUint8(offset + index, character.charCodeAt(0)));
    text(0, 'RIFF'); view.setUint32(4, 36 + samples * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    text(36, 'data'); view.setUint32(40, samples * 2, true);
    return win.URL.createObjectURL(new win.Blob([view], { type: 'audio/wav' }));
}

export function createAudioUnlock({ doc = globalThis.document, win = globalThis } = {}) {
    const pool = [];
    let url = null;

    // Call synchronously inside a tap (before any await).
    function prime() {
        try {
            url ||= silentURL(win);
            while (pool.length < POOL_SIZE) {
                const element = doc.createElement('audio');
                element.playsInline = true;
                element.dataset.callAudioUnlock = '';
                pool.push(element);
            }
            for (const element of pool) {
                if (element.dataset.callAudioUnlock === 'ready') continue;
                element.src = url;
                // Asked to play inside the tap: that is what Safari records, so
                // the element counts from now, not from when the clip starts.
                element.dataset.callAudioUnlock = 'pending';
                const playing = element.play?.();
                void playing?.then?.(() => { element.dataset.callAudioUnlock = 'ready'; }, () => {
                    if (element.dataset.callAudioUnlock === 'pending') element.dataset.callAudioUnlock = '';
                });
            }
        } catch (_) { /* Sound stays best effort; the call still connects. */ }
    }

    // An element for a remote audio track: one already played inside a tap
    // when there is one, else null (LiveKit then makes its own).
    function take() {
        let index = pool.findIndex(element => element.dataset.callAudioUnlock === 'ready');
        if (index < 0) index = pool.findIndex(element => element.dataset.callAudioUnlock === 'pending');
        if (index < 0) return null;
        const [element] = pool.splice(index, 1);
        // Played inside a tap either way; stopping the silent clip early must
        // not undo that.
        element.dataset.callAudioUnlock = 'ready';
        element.pause();
        element.removeAttribute('src');
        element.autoplay = true;
        return element;
    }

    // An element whose voice left goes back for the next one.
    function release(element) {
        if (!['ready', 'pending'].includes(element?.dataset?.callAudioUnlock) || pool.includes(element)) return;
        element.pause?.();
        element.srcObject = null;
        element.removeAttribute('src');
        if (pool.length < POOL_SIZE) pool.push(element);
    }

    return { prime, take, release };
}
