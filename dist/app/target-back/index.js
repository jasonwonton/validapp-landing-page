// TargetBackSheet's NeedsMoreAuraCard ("A secret admirer targeted you" short
// of aura): how much is missing and Play to earn it. Loaded on demand.
// The sheet with enough aura is the targeted boost picker in app.js.

function ensureStylesheet() {
    if (document.querySelector("link[data-target-back-styles]")) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.targetBackStyles = "";
    document.head.append(link);
}

/** TargetBackOffer: canSend when the balance covers the targeted boost. */
export function targetBackOffer(auraPoints, cost) {
    const balance = Math.max(0, Number(auraPoints) || 0);
    const price = Math.max(0, Number(cost) || 0);
    return balance >= price ? { kind: "canSend" } : { kind: "needsMoreAura", missing: price - balance, cost: price, balance };
}

/**
 * @param {{ missing: number, cost: number, balance: number }} offer
 * @returns {Promise<"play" | null>} "play" for Play to earn it; null for Not now, Escape or the backdrop.
 */
export function needsMoreAuraSheet({ missing, cost, balance }) {
    ensureStylesheet();
    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet target-back-sheet";
    dialog.setAttribute("aria-labelledby", "targetBackTitle");
    dialog.innerHTML = `<div class="target-back-content">
        <span class="ui-sheet-grabber" aria-hidden="true"></span>
        <span class="target-back-emoji" aria-hidden="true">💘</span>
        <h2 id="targetBackTitle">Target someone back</h2>
        <strong class="target-back-missing"></strong>
        <p class="target-back-detail"></p>
        <button class="primary-button" type="button" data-target-back-play>Play to earn it</button>
        <button class="text-button target-back-close" type="button" data-target-back-close>Not now</button>
    </div>`;
    dialog.querySelector(".target-back-missing").textContent = `You need ${missing} more aura`;
    dialog.querySelector(".target-back-detail").textContent = `A targeted boost costs ${cost} aura. You have ${balance}. Answer polls in Play to earn the rest.`;
    return new Promise((resolve) => {
        let choice = null;
        dialog.addEventListener("click", (event) => {
            if (event.target.closest("[data-target-back-play]")) { choice = "play"; dialog.close(); return; }
            if (event.target.closest("[data-target-back-close]") || event.target === dialog) dialog.close();
        });
        dialog.addEventListener("close", () => { dialog.remove(); resolve(choice); }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector("[data-target-back-play]").focus({ preventScroll: true });
    });
}
