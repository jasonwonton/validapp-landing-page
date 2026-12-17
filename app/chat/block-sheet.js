// "Block {first}?" that blocks in place (PersonActionsSheet's confirm step):
// Block stays in the sheet while it runs, and a failure is said there
// ("The user could not be blocked. Please try again.", UserProfileModel.block)
// rather than after the sheet has gone. Loaded when a Block is chosen; a
// block needs the network.
import { PERSON_SAFETY_COPY } from "../safety/person-safety.js";

export const BLOCK_FAILED = "The user could not be blocked. Please try again.";

/**
 * @param {{ firstName: string, perform: () => Promise<unknown> }} options
 * @returns {Promise<boolean>} true once blocked; false when cancelled.
 */
export function confirmAndBlock({ firstName, perform }) {
    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet chat-block-sheet";
    dialog.dataset.destructive = "true";
    dialog.setAttribute("aria-labelledby", "chatBlockTitle");
    dialog.setAttribute("aria-describedby", "chatBlockMessage");
    dialog.innerHTML = `<form method="dialog" class="ui-sheet-content">
        <span class="ui-sheet-grabber" aria-hidden="true"></span>
        <h2 id="chatBlockTitle"></h2>
        <p id="chatBlockMessage" class="ui-sheet-message"></p>
        <p class="chat-block-error" role="alert" hidden></p>
        <div class="ui-sheet-actions">
            <button type="button" value="cancel" class="secondary-button ui-sheet-cancel">Cancel</button>
            <button type="submit" value="confirm" class="danger-button ui-sheet-confirm"></button>
        </div>
    </form>`;
    dialog.querySelector("h2").textContent = PERSON_SAFETY_COPY.blockTitle(firstName);
    dialog.querySelector("#chatBlockMessage").textContent = PERSON_SAFETY_COPY.blockMessage;
    const confirm = dialog.querySelector(".ui-sheet-confirm");
    const cancel = dialog.querySelector(".ui-sheet-cancel");
    const error = dialog.querySelector(".chat-block-error");
    confirm.textContent = PERSON_SAFETY_COPY.block;
    const previousFocus = document.activeElement;
    let working = false;
    let blocked = false;
    return new Promise((resolve) => {
        const setWorking = (value) => {
            working = value;
            confirm.disabled = value;
            cancel.disabled = value;
            dialog.toggleAttribute("aria-busy", value);
        };
        cancel.addEventListener("click", () => { if (!working) dialog.close("cancel"); });
        dialog.addEventListener("cancel", (event) => { if (working) event.preventDefault(); });
        dialog.addEventListener("click", (event) => {
            if (working || event.target !== dialog) return;
            const box = dialog.getBoundingClientRect();
            const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
            if (!inside) dialog.close("cancel");
        });
        dialog.querySelector("form").addEventListener("submit", async (event) => {
            event.preventDefault();
            if (working) return;
            setWorking(true);
            error.hidden = true;
            try {
                await perform();
                blocked = true;
                dialog.close("confirm");
            } catch (_) {
                error.textContent = BLOCK_FAILED;
                error.hidden = false;
                setWorking(false);
            }
        });
        dialog.addEventListener("close", () => {
            dialog.remove();
            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
            resolve(blocked);
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        confirm.focus({ preventScroll: true });
    });
}
