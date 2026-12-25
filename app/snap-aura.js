// Snap aura over the tabs (iOS SnapAuraRewardLayer + SnapAuraFloatPolicy):
// every award updates the account's aura total at once; the "+N aura" float
// shows the first time each day a snap earns aura, per account, and never
// with reduced motion. api.js sends "valid:snap-aura-awarded" for any chat
// response that paid ({ userId, amount, total }).

/** SnapAuraFloatPolicy.dayKey: the local calendar day. */
export function dayKey(date = new Date()) {
    const pad = (value) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** SnapAuraFloatPolicy.lastFloatDayKey: per account, so a second account gets its own float. */
export const lastFloatDayKey = (userId) => `valid:snapAura.lastFloatDay.${String(userId).toLowerCase()}`;

/** SnapAuraFloatPolicy.presentation: { float: amount|null, usesTodaysFloat }. */
export function presentation({ amount, lastFloatDay, today, reduceMotion }) {
    if (!(amount > 0) || lastFloatDay === today) return { float: null, usesTodaysFloat: false };
    return { float: reduceMotion ? null : amount, usesTodaysFloat: true };
}

/**
 * @param {object} options
 * @param {() => string|null} options.getUserId the signed-in account
 * @param {(total: number|null, amount: number) => void} options.applyTotal updates the shown aura
 * @param {Storage} [options.storage]
 */
export function handleAward(award, { getUserId, applyTotal, storage = globalThis.localStorage, now = new Date() }) {
    const userId = getUserId();
    if (!award || !userId || String(award.userId).toLowerCase() !== String(userId).toLowerCase() || !(award.amount > 0)) return null;
    applyTotal(award.total, award.amount);
    let lastFloatDay = null;
    try { lastFloatDay = storage?.getItem(lastFloatDayKey(userId)) ?? null; } catch (_) { /* No memory: it may float again. */ }
    const reduceMotion = Boolean(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
    const today = dayKey(now);
    const shown = presentation({ amount: award.amount, lastFloatDay, today, reduceMotion });
    if (shown.usesTodaysFloat) {
        try { storage?.setItem(lastFloatDayKey(userId), today); } catch (_) { /* Kept for this page only. */ }
    }
    if (shown.float) {
        // SnapAuraRewardModel.pendingFloat: under an open media viewer the float waits until it closes.
        const viewer = document.querySelector("dialog[data-chat-media-viewer][open]");
        if (viewer) {
            const amount = shown.float;
            viewer.addEventListener("close", () => showFloat(amount), { once: true });
        } else showFloat(shown.float);
    }
    return shown.float;
}

// ChatRoomMementoAuraRewardOverlay → FloatingAuraView: from 68% to 40% of the screen's height, centred.
function showFloat(amount) {
    const float = document.createElement("div");
    float.className = "snap-aura-float";
    float.setAttribute("role", "status");
    float.setAttribute("aria-label", `Earned ${amount} aura`);
    float.innerHTML = `<img src="../assets/app/aura.webp" alt="" width="688" height="856" decoding="async"><strong aria-hidden="true">+${Number(amount).toLocaleString("en-US")}</strong>`;
    document.body.append(float);
    float.addEventListener("animationend", () => float.remove(), { once: true });
    setTimeout(() => float.remove(), 3000);
}
