// The Wave toast after Add (iOS People/WaveToast.swift and
// ViewModels/People/WaveNudgeModel.swift): "Requested Liam · (wave) Wave", one
// tap to send a wave emoji into the request's room (they read it when they accept).
// Optional: it never opens a chat or a keyboard, and it goes on its own.
//
// One toast at a time: a new Add replaces it. It shows for 4 s, "Waved (wave)"
// for 1.6 s, and a Wave that failed says so with the button back (the same
// client request id, so a send whose answer was lost is never doubled). It
// floats in the top layer near the bottom, so nothing under it moves; a
// swipe down or a tap anywhere else dismisses it.

export const WAVE = "\u{1F44B}";
export const WAVE_COPY = Object.freeze({
    failed: "Wave didn't send. Try again.",
    hint: "Sends a wave they see when they accept",
});
export const SHOW_MS = 4_000;
export const WAVED_MS = 1_600;

/**
 * What a sent request offers (SentFriendRequest): null unless the Add
 * answered Requested with a room. `canWave`: a message sent now waits in
 * the request (`request_messages: on_accept`).
 */
export function sentRequest({ viewerId, person, outcome }) {
    if (outcome?.relation !== "requested" || !outcome.chat_id) return null;
    const first = String(person?.first_name || "").trim();
    const whole = [person?.first_name, person?.last_name].map((part) => String(part || "").trim()).filter(Boolean).join(" ");
    return {
        viewerId: String(viewerId), personId: String(person.user_id), chatId: String(outcome.chat_id),
        firstName: first || whole || String(person?.username || ""),
        canWave: outcome.request_messages === "on_accept",
    };
}

/** WaveNudgeModel.title(for:withName:). */
export function waveTitle(nudge, withName) {
    if (nudge.phase === "waved") return `Waved ${WAVE}`;
    if (nudge.failed) return WAVE_COPY.failed;
    const name = nudge.request.firstName;
    return withName && name ? `Requested ${name}` : "Requested";
}

/** WaveNudgeModel.announcement(for:): what a screen reader hears. */
export function waveAnnouncement(nudge) {
    const name = nudge.request.firstName;
    if (nudge.phase === "waved") return name ? `Waved at ${name}` : "Waved";
    if (nudge.failed) return WAVE_COPY.failed;
    const requested = name ? `Friend request sent to ${name}` : "Friend request sent";
    return showsWave(nudge) ? `${requested}. Wave available.` : `${requested}.`;
}

export const waveLabel = (nudge) => (nudge.request.firstName ? `Wave at ${nudge.request.firstName}` : "Wave");
export const showsWave = (nudge) => nudge.request.canWave && nudge.phase !== "waved";

const ICON_CHECK = '<svg class="wave-toast-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m7.5 12.3 3 3 6-6.3" fill="none" stroke="var(--white)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_WARNING = '<svg class="wave-toast-icon warning" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 6.8v6.4" stroke="var(--white)" stroke-width="2.6" stroke-linecap="round"/><circle cx="12" cy="17" r="1.5" fill="var(--white)"/></svg>';

function escapeText(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

/**
 * @param {object} options
 * @param {(message: object) => Promise<unknown>} options.send posts the wave ({ userId, chatId, clientRequestId, body })
 * @param {() => string|null} options.getUserId
 */
export function createWave({ send, getUserId, timers = globalThis }) {
    let nudge = null;
    let element = null;
    let live = null;
    let dismissal = null;
    let sequence = 0;

    function ensureElement() {
        if (element?.isConnected) return element;
        element = document.createElement("div");
        element.className = "wave-toast";
        element.dataset.waveToast = "";
        element.setAttribute("popover", "manual");
        element.addEventListener("click", (event) => {
            if (event.target.closest("[data-wave-send]")) void wave();
        });
        // A swipe down (or far sideways) sends it away.
        let start = null;
        element.addEventListener("pointerdown", (event) => { start = { x: event.clientX, y: event.clientY }; });
        element.addEventListener("pointerup", (event) => {
            if (!start) return;
            const dy = event.clientY - start.y;
            const dx = Math.abs(event.clientX - start.x);
            start = null;
            if (dy > 16 || dx > 60) dismiss();
        });
        live = document.createElement("div");
        live.className = "visually-hidden";
        live.setAttribute("aria-live", "polite");
        live.dataset.waveAnnouncer = "";
        document.body.append(element, live);
        return element;
    }

    /** A tap anywhere else dismisses (alongside whatever it tapped). */
    function onOutsidePointer(event) {
        if (!nudge || element?.contains(event.target)) return;
        dismiss();
    }

    function render({ announce = false } = {}) {
        if (!nudge) {
            if (element) {
                element.classList.remove("visible");
                try { if (element.matches(":popover-open")) element.hidePopover(); } catch (_) { /* Not shown. */ }
                element.innerHTML = "";
            }
            return;
        }
        const node = ensureElement();
        const icon = nudge.failed && nudge.phase === "offered" ? ICON_WARNING : nudge.phase !== "waved" ? ICON_CHECK : "";
        const button = showsWave(nudge)
            ? `<button class="wave-toast-button ${nudge.phase === "sending" ? "is-working" : ""}" type="button" data-wave-send aria-label="${escapeText(waveLabel(nudge))}" aria-description="${WAVE_COPY.hint}" ${nudge.phase === "sending" ? "disabled aria-busy=\"true\"" : ""}><span class="wave-toast-button-label">${WAVE} Wave</span><span class="wave-toast-spinner" aria-hidden="true"></span></button>`
            : "";
        node.classList.toggle("has-wave", Boolean(button));
        node.innerHTML = `<span class="wave-toast-title" data-wave-title>${icon}<span class="wave-toast-text">${escapeText(waveTitle(nudge, true))}</span></span>${button}`;
        try { if (!node.matches(":popover-open")) node.showPopover(); else { node.hidePopover(); node.showPopover(); } } catch (_) { /* Without popovers it is a fixed layer. */ }
        node.classList.add("visible");
        // The name goes when the line doesn't fit (ViewThatFits).
        const text = node.querySelector(".wave-toast-text");
        if (text && text.scrollWidth > text.clientWidth + 1) text.textContent = waveTitle(nudge, false);
        if (announce && nudge.phase !== "sending") live.textContent = waveAnnouncement(nudge);
    }

    function schedule(ms) {
        timers.clearTimeout(dismissal);
        const id = nudge?.id;
        if (!id) return;
        dismissal = timers.setTimeout(() => {
            if (nudge?.id !== id || nudge.phase === "sending") return;
            nudge = null;
            dismissal = null;
            render();
            document.removeEventListener("pointerdown", onOutsidePointer, true);
        }, ms);
    }

    /** An Add sent a request: its toast replaces whatever was showing. */
    function show(request) {
        if (!request || String(getUserId?.() || "") !== request.viewerId) return;
        nudge = { id: ++sequence, request, messageRequestId: crypto.randomUUID(), phase: "offered", failed: false };
        render({ announce: true });
        // The tap that made this Add is over; later taps elsewhere dismiss.
        document.removeEventListener("pointerdown", onOutsidePointer, true);
        timers.setTimeout(() => { if (nudge) document.addEventListener("pointerdown", onOutsidePointer, true); }, 0);
        schedule(SHOW_MS);
    }

    function dismiss() {
        timers.clearTimeout(dismissal);
        dismissal = null;
        document.removeEventListener("pointerdown", onOutsidePointer, true);
        // A Wave in flight finishes on its own; only its toast goes.
        if (nudge) { nudge = null; render(); }
    }

    /** Wave: one wave into the request's room. Nothing while one sends or after it went. */
    async function wave() {
        const current = nudge;
        if (!current || !showsWave(current) || current.phase !== "offered") return;
        timers.clearTimeout(dismissal);
        dismissal = null;
        current.phase = "sending";
        current.failed = false;
        render();
        let ok = false;
        try {
            await send({ userId: current.request.viewerId, chatId: current.request.chatId, clientRequestId: current.messageRequestId, body: WAVE });
            ok = true;
        } catch (_) { ok = false; }
        // Replaced or dismissed meanwhile: that toast is gone, nothing to say.
        if (nudge !== current) return;
        current.phase = ok ? "waved" : "offered";
        current.failed = !ok;
        render({ announce: true });
        schedule(ok ? WAVED_MS : SHOW_MS);
    }

    /** Sign-out: no toast of one account over the next. */
    function reset() {
        sequence++;
        dismiss();
        if (live) live.textContent = "";
    }

    return { show, dismiss, wave, reset, get nudge() { return nudge; } };
}
