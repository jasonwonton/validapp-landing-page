// Room interactions that are not needed to paint a chat, loaded when a room
// opens: the swipe-to-reveal time lane, voice players and the report flow.
import { uiIcon } from "../ui-icons.js";
import { setRuntimeStyles, clearRuntimeStyles } from "../runtime-style.js";
import { confirmSheet } from "../ui-dialogs.js";
import { SAFETY_FLOWS_UNAVAILABLE } from "../safety/person-safety.js";
import { userMessage } from "../user-message.js";
import { voiceBars, voicePath } from "./voice-interaction.js";

const VOICE_SPEEDS = [1, 1.5, 2];

// Matches iOS RelativeDateTimeFormatter (.numeric, .abbreviated) for the swipe-to-reveal lane.
export function relativeSentTime(value, now = Date.now()) {
    const at = Date.parse(value);
    if (!Number.isFinite(at)) return "";
    const seconds = Math.round((at - now) / 1000);
    const format = new Intl.RelativeTimeFormat(undefined, { numeric: "always", style: "short" });
    const abs = Math.abs(seconds);
    if (abs < 60) return format.format(seconds, "second");
    if (abs < 3600) return format.format(Math.round(seconds / 60), "minute");
    if (abs < 86_400) return format.format(Math.round(seconds / 3600), "hour");
    if (abs < 7 * 86_400) return format.format(Math.round(seconds / 86_400), "day");
    return format.format(Math.round(seconds / (7 * 86_400)), "week");
}

const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function formatClock(seconds) {
    const value = Math.max(0, Math.floor(Number(seconds) || 0));
    return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

// One recognizer owns horizontal drags so Back, timestamps, Reply, a tap
// and a hold cannot all win for the same pointer.
export function bindTimelineGestures(timeline, { width = 86, actionsFor }) {
    const press = 360, tapWindow = 350, replyThreshold = 58;
    let gesture, tap, suppressClickUntil = 0;
    function reveal(offset, settle) {
        timeline.classList.toggle("is-revealing-times", offset > 0 || settle);
        timeline.classList.toggle("is-settling", settle);
        setRuntimeStyles(timeline, {
            "--chat-time-reveal": `${offset}px`,
            "--chat-time-reveal-opacity": String(Math.min(1, offset / (width * 0.55))),
        });
    }
    timeline.addEventListener("transitionend", event => {
        if (event.target.parentElement === timeline && timeline.classList.contains("is-settling")) timeline.classList.remove("is-settling", "is-revealing-times");
    });
    function cancelTap() {
        clearTimeout(tap?.timer);
        tap = null;
    }
    function finish() {
        const g = gesture;
        gesture = null;
        if (!g) return;
        clearTimeout(g.timer);
        g.row?.classList.remove("is-save-hold", "is-replying");
        if (g.mode === "reply") clearRuntimeStyles(g.row, "--chat-reply-offset");
        if (g.mode === "time") reveal(0, !reduceMotion());
        if (g.mode) suppressClickUntil = performance.now() + 200;
    }
    function cancel() { finish(); cancelTap(); }
    document.addEventListener("visibilitychange", cancel);
    window.addEventListener("pagehide", cancel);
    // A tap aimed at the moving composer must not save the row underneath.
    function disarmSave() {
        if (!tap?.reacted) cancelTap();
        if (gesture && (!gesture.mode || gesture.mode === "hold")) finish();
    }
    window.visualViewport?.addEventListener("resize", disarmSave);
    const composer = timeline.parentElement.querySelector(".chat-composer");
    composer?.addEventListener("focusin", disarmSave);
    composer?.addEventListener("focusout", disarmSave);
    timeline.addEventListener("scroll", disarmSave, { passive: true });
    timeline.addEventListener("pointerdown", event => {
        if (gesture) { cancel(); return; }
        suppressClickUntil = 0;
        const target = event.target;
        if (!event.isPrimary || event.button !== 0 || target.closest("input, textarea, audio, .chat-message-actions, [data-message-menu], [data-replay], .chat-reply-preview")) return;
        const bubble = target.closest("[data-message-bubble]");
        const row = bubble?.closest("[data-message-id]");
        const actions = row && actionsFor(row);
        const allowed = actions?.tap && (!target.closest("button, a") || target.closest(".chat-message-media.sticker"));
        const previous = allowed && tap?.id === row.dataset.messageId ? tap : null;
        cancelTap();
        const g = gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, row, actions, allowed, previous, start: performance.now() };
        if (target !== timeline || g.x <= 24) return;
        // Bind the blank side to the original row before incoming messages
        // shift the timeline. A hold never retargets a different person.
        const beside = [...timeline.querySelectorAll(":scope > [data-message-id]")].find(el => {
            const rect = el.getBoundingClientRect();
            return rect.top <= g.y && rect.bottom >= g.y;
        });
        const hold = beside && actionsFor(beside);
        if (!hold?.save) return;
        g.timer = setTimeout(() => {
            if (!beside.isConnected) return;
            const rect = beside.getBoundingClientRect();
            if (g.y < rect.top || g.y > rect.bottom) return;
            g.mode = "hold";
            g.row = beside;
            g.actions = hold;
            g.timer = setTimeout(finish, 800);
            beside.classList.add("is-save-hold");
        }, press);
    });
    timeline.addEventListener("pointermove", event => {
        const g = gesture;
        if (!g || event.pointerId !== g.id) return;
        const dx = event.clientX - g.x, dy = event.clientY - g.y;
        const distance = Math.hypot(dx, dy);
        if (distance > 10) {
            g.allowed = false;
            if (g.mode === "hold") return finish();
            clearTimeout(g.timer);
        }
        if (!g.mode) {
            if (distance < 22) return;
            if (Math.abs(dx) <= Math.abs(dy) * 1.25 || g.row?.classList.contains("actions-open")) return finish();
            if (dx > 0) {
                if (g.x <= 24 || !g.actions?.reply) return finish();
                g.mode = "reply";
                g.row.classList.add("is-replying");
            } else {
                g.mode = "time";
                for (const time of timeline.querySelectorAll(".chat-reveal-time[datetime]")) time.textContent = relativeSentTime(time.dateTime);
            }
            try { timeline.setPointerCapture(event.pointerId); } catch (_) { /* Already released. */ }
        }
        if (g.mode === "reply") setRuntimeStyles(g.row, { "--chat-reply-offset": Math.min(Math.max(0, dx * .72), 68) + "px" });
        if (g.mode === "time") reveal(Math.min(width, Math.max(0, -dx)), false);
    });
    timeline.addEventListener("pointerup", event => {
        const g = gesture;
        if (!g || event.pointerId !== g.id) return;
        const dx = event.clientX - g.x, dy = event.clientY - g.y;
        const elapsed = performance.now() - g.start;
        finish();
        if (g.mode === "reply" && dx >= replyThreshold && dx > Math.abs(dy) * 1.25) return g.actions.reply();
        if (Math.hypot(dx, dy) > 10) return;
        if (g.mode === "hold" && elapsed <= press + 800) return g.actions.save();
        if (g.mode || !g.allowed || elapsed >= press || !g.row.contains(event.target)) return;
        if (g.row.querySelector(".chat-message-media.sticker")) suppressClickUntil = performance.now() + 200;
        // Keep the second lift through a reaction repaint so a third tap
        // cannot start a new Save while the double tap is still settling.
        tap = { id: g.row.dataset.messageId, reacted: !!g.previous, timer: setTimeout(() => {
            tap = null;
            if (!g.previous) g.actions.save();
        }, tapWindow) };
        if (g.previous && !g.previous.reacted) g.actions.love();
    });
    // Taking capture from a button bubbles its lostpointercapture to the
    // timeline. Only losing the timeline's own capture ends a drag.
    timeline.addEventListener("lostpointercapture", e => {
        if (e.target === timeline && gesture?.id === e.pointerId) finish();
    });
    for (const event of ["pointercancel", "pointerleave"]) {
        timeline.addEventListener(event, e => { if (gesture?.id === e.pointerId) finish(); });
    }
    timeline.addEventListener("dragstart", event => { if (event.target instanceof HTMLImageElement) event.preventDefault(); });
    timeline.addEventListener("click", event => {
        if (performance.now() < suppressClickUntil) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
    return cancel;
}

// One small player for the composer preview and every voice bubble (iOS
// ChatVoiceMessageViews): play/pause, scrub, "0:12 · −0:30", 1×/1.5×/2×.
export function bindVoicePlayers(root, { composerAudio, onChange, renew = null } = {}) {
    // The speed is one setting for every note, as on iPhone.
    let rate = 1;
    // Notes heard here: the bars of their real sound.
    const waves = new Map();
    async function readWave(container, audio) {
        const id = container.dataset.voiceMessage;
        if (!id || waves.has(id)) return;
        waves.set(id, null);
        try {
            const sound = await fetch(audio.currentSrc || audio.src);
            if (!sound.ok) return;
            const context = new OfflineAudioContext(1, 1, 8000);
            const data = (await context.decodeAudioData(await sound.arrayBuffer())).getChannelData(0);
            waves.set(id, voicePath(voiceBars(data)));
            if (container.isConnected) render(container);
        } catch { /* The shape drawn from its id stays. */ }
    }
    const containerOf = (node) => node?.closest?.(".chat-voice-player, [data-voice-message]");
    function parts(container) {
        const composer = container.classList.contains("chat-voice-player");
        return {
            audio: composer ? composerAudio : container.querySelector("audio"),
            toggle: container.querySelector(composer ? "[data-voice-play]" : "[data-voice-toggle]"),
            seek: container.querySelector("input[type=range]"),
            clock: container.querySelector(".chat-voice-clock"),
            speed: container.querySelector("[data-voice-speed]"),
            label: composer ? "voice preview" : "voice message",
        };
    }
    function render(container) {
        const { audio, toggle, seek, clock, speed, label } = parts(container);
        if (!audio) return;
        const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Number(clock?.dataset.duration) || 0;
        if (toggle) {
            const icon = container.hasAttribute("data-failed") ? "retake" : audio.paused ? "play" : "pause";
            if (toggle.dataset.icon !== icon) { toggle.dataset.icon = icon; toggle.innerHTML = uiIcon(icon); }
            toggle.setAttribute("aria-label", `${audio.paused ? "Play" : "Pause"} ${label}`);
        }
        if (seek && !seek.matches(":active")) seek.value = duration ? String(audio.currentTime / duration * 100) : "0";
        seek?.setAttribute("aria-valuetext", `${formatClock(audio.currentTime)} of ${formatClock(duration)}`);
        setRuntimeStyles(container, { "--played": `${duration ? Math.min(100, audio.currentTime / duration * 100) : 0}%` });
        const wave = waves.get(container.dataset.voiceMessage);
        if (wave) for (const path of container.querySelectorAll(".chat-voice-wave path")) if (path.getAttribute("d") !== wave) path.setAttribute("d", wave);
        if (clock) clock.textContent = container.hasAttribute("data-failed") ? "Playback failed. Tap to retry." : `${formatClock(audio.currentTime)} · −${formatClock(Math.max(0, duration - audio.currentTime))}`;
        if (speed) speed.textContent = `${rate}×`;
    }
    for (const type of ["play", "pause", "ended", "timeupdate", "loadedmetadata", "durationchange", "ratechange"]) {
        root.addEventListener(type, (event) => {
            if (!(event.target instanceof HTMLAudioElement)) return;
            const container = containerOf(event.target.parentElement) || (event.target === composerAudio ? root.querySelector(".chat-voice-player") : null);
            if (container) render(container);
        }, true);
    }
    root.addEventListener("input", (event) => {
        if (!event.target.matches(".chat-voice-player input[type=range], [data-voice-seek]")) return;
        const { audio } = parts(containerOf(event.target));
        if (audio && Number.isFinite(audio.duration)) audio.currentTime = Number(event.target.value) / 100 * audio.duration;
    });
    let attempt = 0, renewing = null;
    const row = (id) => [...root.querySelectorAll("[data-voice-message]")].find((node) => node.dataset.voiceMessage === id);
    const setFailed = (container, failed) => { container.toggleAttribute("data-failed", failed); render(container); };
    // A sound that stops loading halfway leaves the same retry as one that never started.
    root.addEventListener("error", (event) => {
        const audio = event.target;
        const container = audio instanceof HTMLAudioElement && !audio.paused ? audio.closest("[data-voice-message]") : null;
        if (container && !container.dataset.starting) setFailed(container, true);
    }, true);
    // A note that will not play gets one fresh link per tap, then says so.
    async function play(container, run) {
        const { audio } = parts(container);
        const id = container.dataset.voiceMessage;
        const current = () => run.attempt === attempt;
        const at = audio.currentTime;
        if (audio.error || container.hasAttribute("data-failed")) {
            setFailed(container, false);
            audio.load();
        }
        audio.playbackRate = audio.defaultPlaybackRate = rate;
        container.dataset.starting = "true";
        try {
            await audio.play();
            void readWave(container, audio);
            return;
        } catch (error) {
            // Not a failure: paused or replaced meanwhile, or the browser wants one more tap.
            if (!current() || error?.name === "AbortError" || error?.name === "NotAllowedError") return void render(container);
        } finally { container.removeAttribute("data-starting"); }
        if (id && renew && !run.fresh) {
            renewing = id;
            const renewed = await renew(id, current).catch(() => false);
            if (!current()) return;
            renewing = null;
            const next = renewed ? row(id) : null;
            if (next) {
                if (at) parts(next).audio.currentTime = at;
                return play(next, { ...run, fresh: true });
            }
        }
        setFailed((id && row(id)) || container, true);
    }
    return {
        toggle(node) {
            const container = containerOf(node);
            const { audio } = container ? parts(container) : {};
            if (!audio) return;
            const id = container.dataset.voiceMessage;
            if (id && renewing === id) return;
            attempt += 1; renewing = null;
            if (!audio.paused && !audio.error) return audio.pause();
            for (const other of root.querySelectorAll("audio")) if (other !== audio) other.pause();
            void play(container, { fresh: false, attempt });
        },
        /** Everything stops, and nothing still loading starts later. */
        pauseAll() {
            attempt += 1; renewing = null;
            for (const audio of root.querySelectorAll("audio")) audio.pause();
        },
        cycleSpeed(node) {
            const container = containerOf(node);
            const { audio, speed } = container ? parts(container) : {};
            if (!audio || !speed) return;
            rate = VOICE_SPEEDS[(VOICE_SPEEDS.indexOf(rate) + 1) % VOICE_SPEEDS.length];
            for (const other of root.querySelectorAll("audio")) other.playbackRate = other.defaultPlaybackRate = rate;
            for (const button of root.querySelectorAll("[data-voice-speed]")) {
                button.textContent = `${rate}×`;
                button.setAttribute("aria-label", `Playback speed ${rate}×`);
            }
            onChange?.();
        },
    };
}

// iOS ChatReportReasonView (the two-step report sheet, safety/index.js),
// then its "Report submitted" leave prompt.
export async function reportChatFlow({ api, viewerId, photosEnabled = false, chatName, isGroup, submit, leave, showToast, haptic }) {
    let flows;
    try {
        flows = await import("../safety/index.js");
    } catch {
        showToast?.(SAFETY_FLOWS_UNAVAILABLE);
        return false;
    }
    if (!await flows.reportChat({ api, viewerId, chatName, photosEnabled, submit, userMessage })) return false;
    haptic?.("success");
    const leaving = await confirmSheet({
        title: "Report submitted",
        message: `Your report about ${chatName} was sent for review. Would you also like to leave ${isGroup ? "this group" : "this chat"}?`,
        confirmLabel: isGroup ? "Leave Group" : "Leave & Delete",
        cancelLabel: "Stay",
        destructive: true,
    });
    if (leaving) await leave();
    return true;
}
