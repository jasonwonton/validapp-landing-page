// The Wave toast after Add (iOS People/WaveToast.swift and
// ViewModels/People/WaveNudgeModel.swift): "Requested Liam · (wave) Wave", one
// tap to send a wave emoji into the request's room (they read it when they accept).
// Optional: it never opens a chat or a keyboard, and it goes on its own.
//
// One toast at a time: a new Add replaces it. It shows for 4 s, "Waved (wave)"
// for 1.6 s, and a Wave that failed says so with the button back (the same
// client request id, so a send whose answer was lost is never doubled). It
// floats in the top layer near the bottom, so nothing under it moves; a
// swipe down, a tap anywhere else or Escape dismisses it. It never goes while
// the pointer or focus is on it (the iPhone keeps it 30 s under VoiceOver;
// a browser can't tell a screen reader is on), and an Add made from the
// keyboard puts focus on Wave so it can be reached at all.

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
    // The pointer, or keyboard focus, is on the toast: its timer waits.
    let pointerOn = false;
    let focusOn = false;
    let holding = false;
    let pending = 0;
    // How the last Add was made: "keyboard" puts focus on Wave.
    let modality = "pointer";
    let returnFocus = null;
    const noteKeyboard = (event) => { if (!event.metaKey && !event.ctrlKey && !event.altKey) modality = "keyboard"; };
    const notePointer = () => { modality = "pointer"; };
    document.addEventListener("keydown", noteKeyboard, true);
    document.addEventListener("pointerdown", notePointer, true);

    function ensureElement() {
        if (element?.isConnected) return element;
        element = document.createElement("div");
        element.className = "wave-toast";
        element.dataset.waveToast = "";
        element.setAttribute("popover", "manual");
        element.addEventListener("click", (event) => {
            if (event.target.closest("[data-wave-send]")) void wave();
        });
        // While it is pointed at or focused, it stays; it gets its full time again once left.
        const update = () => {
            const was = holding;
            holding = pointerOn || focusOn;
            if (holding) { timers.clearTimeout(dismissal); dismissal = null; }
            else if (was && nudge && nudge.phase !== "sending") schedule(pending || SHOW_MS);
        };
        // A mouse pointer over it (a touch lifts at once, so it never holds).
        // Its content is redrawn under the pointer, which can swallow pointerleave: a move anywhere else also ends it.
        const pointerAway = (event) => {
            if (element.contains(event.target)) return;
            document.removeEventListener("pointermove", pointerAway, true);
            pointerOn = false;
            update();
        };
        element.addEventListener("pointerenter", (event) => {
            if (event.pointerType !== "mouse") return;
            pointerOn = true;
            document.addEventListener("pointermove", pointerAway, true);
            update();
        });
        element.addEventListener("pointerleave", () => {
            document.removeEventListener("pointermove", pointerAway, true);
            pointerOn = false;
            update();
        });
        // Keyboard focus only: a click's focus on Wave doesn't keep it up.
        element.addEventListener("focusin", () => { focusOn = modality === "keyboard"; update(); });
        element.addEventListener("focusout", (event) => { if (!element.contains(event.relatedTarget)) { focusOn = false; update(); } });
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

    function onKeydown(event) {
        if (event.key === "Escape" && nudge) {
            // Escape is the toast's while it shows; the screen under it keeps its own Escape after.
            if (nudge.host) event.preventDefault();
            event.stopPropagation();
            dismiss();
        }
    }

    /** A tap anywhere else dismisses (alongside whatever it tapped). */
    function onOutsidePointer(event) {
        if (!nudge || element?.contains(event.target)) return;
        dismiss();
    }

    function render({ announce = false, raise = false } = {}) {
        if (!nudge) {
            if (element) {
                element.classList.remove("visible");
                try { if (element.matches(":popover-open")) element.hidePopover(); } catch (_) { /* Not shown. */ }
                element.innerHTML = "";
            }
            return;
        }
        const node = ensureElement();
        // Outside the active dialog a toast would be visible but inert.
        const parent = nudge.host || document.body;
        if (nudge.host) node.removeAttribute("popover");
        else node.setAttribute("popover", "manual");
        if (node.parentNode !== parent) parent.append(node, live);
        const icon = nudge.failed && nudge.phase === "offered" ? ICON_WARNING : nudge.phase !== "waved" ? ICON_CHECK : "";
        const button = showsWave(nudge)
            ? `<button class="wave-toast-button ${nudge.phase === "sending" ? "is-working" : ""}" type="button" data-wave-send aria-label="${escapeText(waveLabel(nudge))}" aria-description="${WAVE_COPY.hint}" ${nudge.phase === "sending" ? "disabled aria-busy=\"true\"" : ""}><span class="wave-toast-button-label">${WAVE} Wave</span><span class="wave-toast-spinner" aria-hidden="true"></span></button>`
            : "";
        node.classList.toggle("has-wave", Boolean(button));
        const hadFocus = node.contains(document.activeElement);
        node.innerHTML = `<span class="wave-toast-title" data-wave-title>${icon}<span class="wave-toast-text">${escapeText(waveTitle(nudge, true))}</span></span>${button}`;
        // A new toast comes to the top (over a sheet opened since); a redraw of the same one stays put under the pointer.
        try {
            if (nudge.host) parent.scrollIntoView({ block: "nearest" });
            else if (!node.matches(":popover-open")) node.showPopover();
            else if (raise) { node.hidePopover(); node.showPopover(); }
        } catch (_) { /* Without popovers it is a fixed layer. */ }
        node.classList.add("visible");
        // The name goes when the line doesn't fit (ViewThatFits).
        const text = node.querySelector(".wave-toast-text");
        if (text && text.scrollWidth > text.clientWidth + 1) text.textContent = waveTitle(nudge, false);
        if (announce && nudge.phase !== "sending") live.textContent = waveAnnouncement(nudge);
        // Redrawn under focus (Wave → sending → Waved): focus stays on the toast.
        if (hadFocus) {
            const target = node.querySelector("[data-wave-send]:not([disabled])") || node;
            if (target === node) node.tabIndex = -1;
            target.focus({ preventScroll: true });
        }
    }

    function schedule(ms) {
        timers.clearTimeout(dismissal);
        dismissal = null;
        pending = ms;
        const id = nudge?.id;
        if (!id || holding) return;
        dismissal = timers.setTimeout(() => {
            if (nudge?.id !== id || nudge.phase === "sending" || holding) return;
            dismiss();
        }, ms);
    }

    /** An Add sent a request: its toast replaces whatever was showing. */
    function show(request, { host, current } = {}) {
        if (!request || String(getUserId?.() || "") !== request.viewerId) return;
        nudge = { id: ++sequence, request, host, isCurrent: current, messageRequestId: crypto.randomUUID(), phase: "offered", failed: false };
        returnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
        render({ announce: true, raise: true });
        // The tap that made this Add is over; later taps elsewhere dismiss.
        document.removeEventListener("pointerdown", onOutsidePointer, true);
        timers.setTimeout(() => { if (nudge) document.addEventListener("pointerdown", onOutsidePointer, true); }, 0);
        document.addEventListener("keydown", onKeydown, true);
        pointerOn = false;
        focusOn = false;
        holding = false;
        schedule(SHOW_MS);
        // Made from the keyboard: focus goes to Wave (or the toast), so Tab never has to find it at the end of the page.
        if (modality === "keyboard") {
            const target = element.querySelector("[data-wave-send]") || element;
            if (target === element) element.tabIndex = -1;
            target.focus({ preventScroll: true });
        }
    }

    function dismiss() {
        timers.clearTimeout(dismissal);
        dismissal = null;
        pointerOn = false;
        focusOn = false;
        holding = false;
        document.removeEventListener("pointerdown", onOutsidePointer, true);
        document.removeEventListener("keydown", onKeydown, true);
        // Focus was on the toast: back to the page, not lost with it.
        const hadFocus = element?.contains(document.activeElement);
        // A Wave in flight finishes on its own; only its toast goes.
        if (nudge) { nudge = null; render(); }
        if (element && element.parentNode !== document.body) document.body.append(element, live);
        if (hadFocus) returnFocus?.focus?.({ preventScroll: true });
        returnFocus = null;
    }

    /** They were blocked, reported, removed or un-requested: their toast goes. */
    function dismissFor(personId) {
        if (nudge && String(nudge.request.personId).toLowerCase() === String(personId).toLowerCase()) dismiss();
    }

    /** Wave: one wave into the request's room. Nothing while one sends or after it went. */
    async function wave() {
        const current = nudge;
        if (!current || !showsWave(current) || current.phase !== "offered") return;
        if (String(getUserId?.() || "") !== current.request.viewerId || (current.isCurrent && !current.isCurrent())) return dismiss();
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

    return { show, dismiss, dismissFor, wave, reset, get nudge() { return nudge; } };
}
