// A Chats row's long-press menu, as iOS draws it (Views/Chats/ChatList/
// ChatInboxRowMenu.swift): a Valid action sheet titled with the chat's name,
// then Mark as unread / read, Mute / Unmute, Report, Block (a 1:1 only) and
// Delete chat (a group: Leave group). Delete and Leave confirm in the same
// sheet with the details screen's words. Loaded on the first long press or
// right-click; every action needs the network.
import { ensureSafetyStylesheet } from "../safety/stylesheet.js";

const glyph = (body) => `<svg class="report-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

// SF Symbols envelope.open, envelope.badge, bell, bell.slash, flag.fill,
// hand.raised.fill, trash, rectangle.portrait.and.arrow.right.
const ICONS = {
    read: glyph('<path d="M3 10.5 12 4l9 6.5V20H3Z"/><path d="m3 10.5 9 6 9-6"/>'),
    unread: glyph('<rect x="3" y="6" width="15" height="13" rx="2"/><path d="m3 8 7.5 5L18 8"/><circle cx="19.5" cy="5.5" r="2.5" fill="currentColor"/>'),
    bell: glyph('<path d="M12 3.2a6 6 0 0 1 6 6V14l1.7 2.5a.9.9 0 0 1-.75 1.4H5.05a.9.9 0 0 1-.75-1.4L6 14V9.2a6 6 0 0 1 6-6ZM9.7 20.5a2.4 2.4 0 0 0 4.6 0"/>'),
    "bell-slash": glyph('<path d="M3 3l18 18"/><path d="M8.4 4.6A6 6 0 0 1 18 9.2V14l.9 1.3M16 18H5.05a.9.9 0 0 1-.75-1.4L6 14V9.2c0-.6.1-1.2.3-1.8M9.7 20.5a2.4 2.4 0 0 0 4.6 0"/>'),
    flag: glyph('<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>'),
    block: glyph('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3 15a1.5 1.5 0 0 1 2.4-1.8L8 16"/>'),
    trash: glyph('<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>'),
    leave: glyph('<path d="M13 4H4v16h9M10 12h12m-4-4 4 4-4 4"/>'),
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

/** Closes an open row menu unanswered (sign-out, another account). */
export function closeRowMenus() {
    for (const dialog of document.querySelectorAll("dialog.chat-row-menu")) dialog.close();
}
