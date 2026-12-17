// Chat phone numbers: warn instead of hide, as iOS draws it
// (ios ViewModels/ChatRoom/ChatPhoneNumberWarningRules.swift and
// Views/Chats/ChatPhoneNumberWarning.swift; server
// app/services/chat_phone_warning.py).
//
// A text typed in the room goes out with `confirm_phone_number: false`. When
// it gives a phone number to someone the sender may not know, the server
// writes nothing and answers 409 `phone_number_warning`: the bubble goes, the
// text is back in the composer and this sheet asks Edit or Send anyway (a new
// send with `true`). 403 `phone_number_held`: the bubble says it is held and
// is never retried. Recipients of a number sent anyway see the notice line.

export const PHONE_WARNING_CODE = "phone_number_warning";
export const PHONE_HELD_CODE = "phone_number_held";

export const PHONE_WARNING_TITLE = "Only share your number with people you know";
export const PHONE_WARNING_MESSAGE = "Our automated system noticed a phone number in your message. "
    + "Only share your number with people you know in real life.";
// Under a held bubble, after "Can't send · ".
export const PHONE_HELD_REASON = "Held for review: it has a phone number";
export const PHONE_NOTICE_LINE = "Phone number shared. Only reply if you know this person.";

// SF Symbols phone.badge.waveform and exclamationmark.shield, drawn small.
const WARNING_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m5.5 3 3 5-2.5 2.5c1.6 2.8 3.7 4.9 6.5 6.5L15 14.5l5 3-1 3.5C10.5 21.5 2.5 13.5 2 5Z"/><path d="M15 4.5v5M18 2.5v9M21 5v4"/></svg>';
const NOTICE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2 3.5 5.5v6c0 5 3.8 9 8.5 10.5 4.7-1.5 8.5-5.5 8.5-10.5v-6Z"/><path d="M12 7.5v6M12 16.5v.5"/></svg>';

function errorCode(error) {
    return error?.detail && typeof error.detail === "object" ? error.detail.code : error?.code;
}

export function isPhoneNumberWarning(error) {
    return error?.status === 409 && errorCode(error) === PHONE_WARNING_CODE;
}

export function isPhoneNumberHeld(error) {
    return errorCode(error) === PHONE_HELD_CODE;
}

// ChatMessage.showsPhoneNumberNotice: only the recipients see it, and only on
// a text still showing.
export function showsPhoneNumberNotice(message, mine) {
    return message?.notice === "phone_number" && !mine && message.status === "active"
        && (message.kind || "text") === "text";
}

// ChatPhoneNumberNoticeLine: part of the row's first layout, never animated in
// (docs/chat-scroll-learnings.md).
export function phoneNumberNoticeMarkup(message, mine) {
    if (!showsPhoneNumberNotice(message, mine)) return "";
    return `<small class="chat-phone-notice" data-phone-number-notice>${NOTICE_ICON}<span>${PHONE_NOTICE_LINE}</span></small>`;
}

/**
 * Closes an open warning sheet without an answer (the room closed, the
 * account changed or the session ended), or as `returnValue` ("edit" when a
 * newer warning replaces it).
 */
export function closePhoneNumberWarning(returnValue = "dismissed") {
    for (const dialog of document.querySelectorAll("dialog.chat-phone-warning")) {
        if (dialog.open) dialog.close(returnValue);
        else dialog.remove();
    }
}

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
