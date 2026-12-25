// Calling a group while someone hasn't accepted it yet (six7 ios
// ChatPendingCallNoticePolicy, ChatPendingCallNoticeCard): the call button
// first says who won't be called, over the message bar. Loaded at that tap.

import { uiIcon } from "../ui-icons-more.js";
import { escapeChatHTML } from "./models.js";

/** The card's title for `count` people still invited, some of them named. */
export function pendingCallTitle(displayNames, count) {
    const names = displayNames.map((name) => String(name || "").trim().split(/\s+/)[0]).filter(Boolean);
    if (count === 1) return `${names[0] || "1 person"} hasn’t accepted this chat yet`;
    if (count === 2 && names.length >= 2) return `${names[0]} and ${names[1]} haven’t accepted yet`;
    if (names.length) return `${names[0]} and ${count - 1} ${count === 2 ? "other" : "others"} haven’t accepted yet`;
    return `${count} people haven’t accepted this chat yet`;
}

/** `call(mediaType)` starts it. The card belongs to one chat: `sync` with another, or with nobody waiting, takes it away. */
export function pendingCallCard({ host, call }) {
    let shown = null;
    function clear() {
        shown = null;
        host.hidden = true;
        host.replaceChildren();
    }
    function sync(chat, displayNames) {
        if (!shown) return;
        const count = Number(chat?.pending_count || 0);
        if (chat?.id !== shown.chatId || count <= 0) return clear();
        const title = pendingCallTitle(displayNames, count);
        const strong = host.querySelector("strong");
        if (strong) { strong.textContent = title; return; }
        host.innerHTML = `<section class="chat-notification-nudge" aria-label="${escapeChatHTML(title)}">
            <div class="chat-notification-nudge-row"><span class="chat-notification-nudge-icon" aria-hidden="true">${uiIcon("person-2-fill")}</span><div class="chat-notification-nudge-copy"><strong>${escapeChatHTML(title)}</strong><small>They won’t be notified about this call. You can still call everyone who has accepted.</small></div></div>
            <div class="chat-notification-nudge-actions"><button type="button" class="chat-notification-nudge-primary" data-pending-call="call">Call accepted members</button><button type="button" class="chat-notification-nudge-dismiss" data-pending-call="dismiss">Not now</button></div>
        </section>`;
        host.hidden = false;
    }
    host.addEventListener("click", (event) => {
        const choice = event.target.closest("[data-pending-call]")?.dataset.pendingCall;
        if (!choice || !shown) return;
        const { mediaType } = shown;
        clear();
        if (choice === "call") void call(mediaType);
    });
    return {
        ask(mediaType, chat, displayNames) {
            shown = { chatId: chat.id, mediaType };
            sync(chat, displayNames);
        },
        sync, clear,
    };
}
