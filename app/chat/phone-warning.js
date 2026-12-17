// The phone-number warning's sheet (ChatPhoneNumberWarningSheet), loaded only
// when the server asks (409 `phone_number_warning`). Its rules, words and the
// recipients' notice line live in models.js, which the shell precaches.
import { closePhoneNumberWarning, PHONE_WARNING_MESSAGE, PHONE_WARNING_TITLE } from "./models.js";

// SF Symbol phone.badge.waveform, drawn small.
const WARNING_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m5.5 3 3 5-2.5 2.5c1.6 2.8 3.7 4.9 6.5 6.5L15 14.5l5 3-1 3.5C10.5 21.5 2.5 13.5 2 5Z"/><path d="M15 4.5v5M18 2.5v9M21 5v4"/></svg>';

/**
 * ChatPhoneNumberWarningSheet: Edit (prominent) above Send anyway (plain).
 * Escape or a backdrop tap is Edit, as a swipe-down is on iOS: the text is
 * already back in the composer.
 * @returns {Promise<"edit" | "send" | null>} null when closed without an answer.
 */
export function askAboutPhoneNumber() {
    closePhoneNumberWarning("edit");
    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet chat-phone-warning";
    dialog.setAttribute("aria-labelledby", "chatPhoneWarningTitle");
    dialog.setAttribute("aria-describedby", "chatPhoneWarningMessage");
    dialog.dataset.phoneWarning = "";
    dialog.innerHTML = `<form method="dialog" class="ui-sheet-content chat-phone-warning-content">
        <span class="ui-sheet-grabber" aria-hidden="true"></span>
        <span class="chat-phone-warning-icon">${WARNING_ICON}</span>
        <h2 id="chatPhoneWarningTitle"></h2>
        <p id="chatPhoneWarningMessage" class="ui-sheet-message"></p>
        <div class="chat-phone-warning-actions">
            <button type="submit" value="edit" class="primary-button" data-phone-warning-edit>Edit</button>
            <button type="submit" value="send" class="chat-phone-warning-send" data-phone-warning-send>Send anyway</button>
        </div>
    </form>`;
    dialog.querySelector("h2").textContent = PHONE_WARNING_TITLE;
    dialog.querySelector("p").textContent = PHONE_WARNING_MESSAGE;
    return new Promise((resolve) => {
        dialog.addEventListener("click", (event) => {
            if (event.target !== dialog) return;
            const box = dialog.getBoundingClientRect();
            const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
            if (!inside) dialog.close("edit");
        });
        dialog.addEventListener("cancel", () => { dialog.returnValue = "edit"; });
        // A session that ends under the sheet takes it away; nothing is sent.
        const expired = () => closePhoneNumberWarning();
        window.addEventListener("valid:session-expired", expired);
        dialog.addEventListener("close", () => {
            window.removeEventListener("valid:session-expired", expired);
            resolve(dialog.returnValue === "send" ? "send" : dialog.returnValue === "edit" ? "edit" : null);
            dialog.remove();
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector("[data-phone-warning-edit]").focus({ preventScroll: true });
    });
}
