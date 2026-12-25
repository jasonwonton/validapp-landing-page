// A Chats row's long-press menu, as iOS draws it (Views/Chats/ChatList/
// ChatInboxRowMenu.swift): a Valid action sheet titled with the chat's name,
// then Mark as unread / read, Mute / Unmute, Report, Block (a 1:1 only) and
// Delete chat (a group: Leave group). Delete and Leave confirm in the same
// sheet with the details screen's words. Loaded on the first long press or
// right-click; every action needs the network.
import { uiIcon } from "../ui-icons-more.js";
import { ensureSafetyStylesheet } from "../safety/stylesheet.js";

// SF Symbols envelope.open, envelope.badge, bell, bell.slash, flag.fill,
// hand.raised.fill, trash, rectangle.portrait.and.arrow.right.
const ICONS = {
    read: uiIcon("mail-open", "report-glyph"),
    unread: uiIcon("mail-badge", "report-glyph"),
    bell: uiIcon("bell", "report-glyph"),
    "bell-slash": uiIcon("bell-slash", "report-glyph"),
    flag: uiIcon("flag-filled", "report-glyph"),
    block: uiIcon("hand-filled", "report-glyph"),
    trash: uiIcon("trash", "report-glyph"),
    leave: uiIcon("leave", "report-glyph"),
};

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

// ChatInboxRowMenu.leaveTitle / leaveMessage / leaveRow: Chat details' words.
export function leaveTitle(isGroup) {
    return isGroup ? "Leave this group?" : "Leave & delete this chat?";
}

export function leaveMessage(isGroup) {
    return isGroup
        ? "It leaves your Chats and you stop getting its messages. Everyone else stays in it."
        : "This removes the chat from your Chats. Other people keep their copy.";
}

export function leaveLabel(isGroup) {
    return isGroup ? "Leave Group" : "Leave & Delete";
}

/** The rows, in iOS's order. `person`: a 1:1's other member, else null. */
export function rowMenuActions({ isGroup, showsUnread, muted, person }) {
    return [
        showsUnread ? { value: "read", label: "Mark as read", icon: "read" } : { value: "unread", label: "Mark as unread", icon: "unread" },
        muted ? { value: "unmute", label: "Unmute", icon: "bell" } : { value: "mute", label: "Mute", icon: "bell-slash" },
        { value: "report", label: "Report", icon: "flag" },
        ...(person ? [{ value: "block", label: "Block", icon: "block", destructive: true }] : []),
        { value: "leave", label: isGroup ? "Leave group" : "Delete chat", icon: isGroup ? "leave" : "trash", destructive: true },
    ];
}

/**
 * One Valid action sheet: a title, an optional message, the rows and Cancel.
 * Resolves the chosen row's value, or null.
 */
export async function chooseFromSheet({ title, message = "", actions }) {
    await ensureSafetyStylesheet();
    const previousFocus = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.className = "ui-sheet safety-action-sheet chat-row-menu";
    dialog.setAttribute("aria-labelledby", "chatRowMenuTitle");
    dialog.innerHTML = `<div class="safety-action-content">
        <header class="safety-action-header">
            <h2 id="chatRowMenuTitle" tabindex="-1">${escapeHTML(title)}</h2>
            ${message ? `<p class="safety-action-message">${escapeHTML(message)}</p>` : ""}
        </header>
        <ul class="safety-action-list" role="list">${actions.map((action) => `<li><button class="safety-action-row${action.destructive ? " is-destructive" : ""}" type="button" data-sheet-action="${escapeHTML(action.value)}">
            ${ICONS[action.icon] ? `<span class="safety-action-icon">${ICONS[action.icon]}</span>` : ""}<span class="safety-action-label">${escapeHTML(action.label)}</span>
        </button></li>`).join("")}</ul>
        <button class="secondary-button safety-action-cancel" type="button" data-sheet-cancel>Cancel</button>
    </div>`;
    return new Promise((resolve) => {
        let choice = null;
        dialog.addEventListener("click", (event) => {
            const row = event.target.closest("[data-sheet-action]");
            if (row) { choice = row.dataset.sheetAction; dialog.close(); return; }
            if (event.target.closest("[data-sheet-cancel]")) return void dialog.close();
            if (event.target === dialog) {
                const box = dialog.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
            }
        });
        dialog.addEventListener("close", () => {
            dialog.remove();
            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
            resolve(choice);
        }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector("#chatRowMenuTitle")?.focus({ preventScroll: true });
    });
}

