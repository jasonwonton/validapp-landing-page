// Hold gestures never send: release produces a preview; left cancels; up locks.
// A normal click/keyboard activation remains the accessible toggle fallback.
// iOS ChatVoiceGesturePolicy: 86 pt left arms "Release to cancel", 76 pt up
// arms "Release to lock", and the lock happens on release (ChatVoiceRecordingHint).
export const VOICE_CANCEL_DISTANCE = 86;
export const VOICE_LOCK_DISTANCE = 76;
const HOLD_HINT = 'Slide left to cancel · up to lock';
export const VOICE_LOCKED_HINT = "Locked · tap stop when you're done";

export function bindVoiceGesture(button, { canStart, begin, recording, stop, discard, hint, haptic = () => {} }) {
    let press = null, timer = null, suppressUntil = 0;
    const clear = () => { clearTimeout(timer); timer = null; press = null; hint(''); };
    button.addEventListener('pointerdown', event => {
        if (event.button !== 0 || !canStart()) return;
        press = { id: event.pointerId, x: event.clientX, y: event.clientY, held: false, locked: false, lockArmed: false, pending: false, cancelling: false };
        const active = press;
        timer = setTimeout(async () => {
            timer = null;
            if (press !== active) return;
            active.held = true; active.pending = true; suppressUntil = Date.now() + 1500;
            try { button.setPointerCapture(active.id); } catch { /* Pointer may have left while permission UI opened. */ }
            hint(HOLD_HINT);
            haptic('light');
            await begin(); active.pending = false;
            if (press === active && !recording()) clear();
            else if (press === active) hint(active.locked ? VOICE_LOCKED_HINT : active.cancelling ? 'Release to cancel' : active.lockArmed ? 'Release to lock' : HOLD_HINT, active.cancelling);
        }, 250);
    });
    button.addEventListener('pointermove', event => {
        if (!press?.held || event.pointerId !== press.id || press.locked) return;
        const cancelling = event.clientX - press.x <= -VOICE_CANCEL_DISTANCE;
        const lockArmed = !cancelling && event.clientY - press.y <= -VOICE_LOCK_DISTANCE;
        if (cancelling !== press.cancelling || lockArmed !== press.lockArmed) {
            press.cancelling = cancelling;
            press.lockArmed = lockArmed;
            hint(cancelling ? 'Release to cancel' : lockArmed ? 'Release to lock' : HOLD_HINT, cancelling);
            if (cancelling || lockArmed) haptic('selection');
        }
    });
    button.addEventListener('pointerup', event => {
        if (!press || event.pointerId !== press.id) return;
        const active = press; clearTimeout(timer); timer = null;
        if (active.held) {
            suppressUntil = Date.now() + 1500;
            if (active.cancelling) { press = null; clear(); haptic('light'); discard(); return; }
            if (active.lockArmed && !active.pending) { active.locked = true; haptic('medium'); }
            if (!active.locked) { haptic('light'); if (active.pending) discard(); else stop(); }
            hint(active.locked ? VOICE_LOCKED_HINT : '');
        }
        press = null;
    });
    // The system took the touch (a swipe home, a call): what was said is kept as the preview.
    button.addEventListener('pointercancel', () => {
        const active = press; clear();
        if (active?.held) { if (active.pending || active.cancelling) discard(); else stop(); }
    });
    button.addEventListener('click', event => {
        if (Date.now() < suppressUntil && event.detail !== 0) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
    return { reset: clear };
}

// The message field's voice button is the "waveform" symbol, not a microphone.
export const VOICE_GLYPH = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M2.5 10.5v3M6.3 7v10M10.1 3.5v17M13.9 8v8M17.7 5.5v13M21.5 10.5v3"/></svg>';

// iOS ChatVoiceWaveform: a note is drawn as 42 bars. Until it has been heard
// here the shape comes from its id, so it never changes between visits.
const BARS = 42;

export function voicePlaceholder(id) {
    const hex = String(id).replace(/-/g, '');
    const bytes = /^[0-9a-f]{32}$/i.test(hex) ? hex.match(/../g).map(pair => parseInt(pair, 16)) : [...hex, ' '].map(letter => letter.charCodeAt(0));
    return Array.from({ length: BARS }, (_, index) => .18 + Math.abs(Math.sin(index * .58)) * .42 + bytes[index % bytes.length] % 31 / 100);
}

export function voiceBars(values) {
    if (!values.length) return Array(BARS).fill(.12);
    const totals = Array(BARS).fill(0), counts = Array(BARS).fill(0);
    values.forEach((value, index) => {
        const bar = Math.min(BARS - 1, Math.floor(index * BARS / values.length));
        totals[bar] += Math.min(1, Math.abs(value)); counts[bar]++;
    });
    const averages = totals.map((total, index) => counts[index] ? total / counts[index] : 0);
    const peak = Math.max(...averages, .001);
    return averages.map(value => Math.min(1, Math.max(.1, Math.sqrt(value / peak))));
}

export const voicePath = bars => bars.map((bar, index) => {
    const half = Math.max(.6, Math.min(1, bar) * 12.5);
    return `M${index * 4 + 2} ${(14 - half).toFixed(1)}v${(half * 2).toFixed(1)}`;
}).join('');

/** The bars twice, the played part over the rest, under a clear slider. */
export function voiceWaveMarkup(bars, slider) {
    const path = `<path d="${voicePath(bars)}"/>`;
    return `<span class="chat-voice-wave"><svg viewBox="0 0 168 28" preserveAspectRatio="none" aria-hidden="true">${path}</svg><svg class="is-played" viewBox="0 0 168 28" preserveAspectRatio="none" aria-hidden="true">${path}</svg>${slider}</span>`;
}

export function createVoiceWaveform(canvas) {
    let context, source, analyser, frame, heard = [];
    const samples = new Float32Array(34);
    function draw() {
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = getComputedStyle(canvas).color;
        ctx.lineWidth = 5; ctx.lineCap = 'round';
        ctx.beginPath();
        samples.forEach((sample, index) => {
            const x = (index + .5) * canvas.width / samples.length, half = Math.max(1, sample * (canvas.height - 6) / 2);
            ctx.moveTo(x, canvas.height / 2 - half); ctx.lineTo(x, canvas.height / 2 + half);
        });
        ctx.stroke();
    }
    function stop() {
        cancelAnimationFrame(frame); frame = null;
        source?.disconnect(); analyser?.disconnect();
        void context?.close().catch(() => {}); context = source = analyser = null;
    }
    function start(stream) {
        stop(); samples.fill(.1); heard = []; draw();
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        try {
            context = new AudioContext(); source = context.createMediaStreamSource(stream);
            analyser = context.createAnalyser(); analyser.fftSize = 256; source.connect(analyser);
            void context.resume().catch(() => {});
            const values = new Uint8Array(256); let last = 0;
            function tick(now) {
                if (!analyser) return;
                if (now - last >= 70) {
                    analyser.getByteTimeDomainData(values);
                    let energy = 0; for (const value of values) energy += ((value - 128) / 128) ** 2;
                    samples.copyWithin(0, 1); samples[samples.length - 1] = Math.min(1, Math.sqrt(energy / values.length) * 4);
                    heard.push(samples[samples.length - 1]);
                    draw(); last = now;
                }
                frame = requestAnimationFrame(tick);
            }
            frame = requestAnimationFrame(tick);
        } catch { stop(); } // Recording still works if visualization is unavailable.
    }
    return { start, stop, bars: () => voiceBars(heard), reset() { stop(); samples.fill(.1); draw(); } };
}
