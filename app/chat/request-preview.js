import { uiIcon } from "../ui-icons.js";
import { chatSeparatorBefore, escapeChatHTML, isGroupChatSummary } from "./models.js";

// A preview never enters the room store or its message renderer. Even a future
// response with media URLs must stay inert until the invitation is accepted.
function lockedMedia({ kind, story_share_context }) {
    let icon = "photo", title = "Photo";
    switch (kind) {
        case "video": icon = "video"; title = "Video"; break;
        case "audio": icon = "mic"; title = "Voice note"; break;
        case "sticker": icon = "smile"; title = "Sticker"; break;
        case "memento": icon = "camera"; title = "Memento"; break;
        case "story": icon = "play"; title = story_share_context === "reply" ? "Replied to your Story" : "Story"; break;
    }
    const compact = kind === "audio" || kind === "sticker";
    return `<div class="chat-request-locked${compact ? " compact" : ""}">${uiIcon(icon)}<span><strong>${title}</strong><small>${kind === "audio" ? "Accept to listen" : "Accept to view"}</small></span></div>`;
}

function previewRow(message, index, rows) {
    const separator = chatSeparatorBefore(message, rows[index - 1]);
    const date = separator ? `<div class="chat-day-separator"><time datetime="${separator.at}"><strong>${escapeChatHTML(separator.day)}</strong> ${escapeChatHTML(separator.time)}</time></div>` : "";
    return date + (message.kind === "text"
        ? `<div class="chat-request-bubble" dir="auto">${escapeChatHTML(message.body)}</div>`
        : lockedMedia(message));
}

export async function readRequestPreview({ api, viewer, chat, card, current }) {
    const empty = { html: "", count: 0 };
    const sender = chat?.owner_user_id;
    const room = chat?.id;
    // "held" can mean an unknown sender whose messages are allowed by privacy settings.
    const eligible = () => current() && viewer && sender && viewer !== sender && room
        && chat.id === room && chat.owner_user_id === sender
        && chat.membership_status === "invited" && !chat.has_viewer_blocked_member && !isGroupChatSummary(chat)
        && (chat.friend_request === "incoming" || chat.people_request === "added_you")
        && (!card || (card.user_id === sender && (!card.chat_id || card.chat_id === room)))
        && !(card?.messages_held ?? card?.held ?? chat.people_request_messages_held)
        && (card?.request_message_count == null || card.request_message_count > 0);
    if (!eligible()) return empty;
    const path = `/users/${encodeURIComponent(viewer)}/people/requests/${encodeURIComponent(sender)}/messages`;
    let page;
    try {
        page = await api.request(path, { cache: "no-store" });
    } catch (error) {
        // A typed 404 (people_not_found) can mean blocked, ignored or no longer pending.
        if (eligible() && error?.status === 404 && (error.detail == null || error.detail === "Not Found")) return null;
        return empty;
    }
    if (!eligible() || page?.held !== false || page.chat_id !== room || !Array.isArray(page.messages)) return empty;
    const rows = page.messages.filter(row => row?.sender_user_id === sender && Number.isSafeInteger(row.room_sequence)
        && typeof row.created_at === "string" && Number.isFinite(Date.parse(row.created_at))
        && typeof row.kind === "string" && (row.kind !== "text" || typeof row.body === "string"))
        .sort((a, b) => a.room_sequence - b.room_sequence);
    return { html: rows.map(previewRow).join(""), count: rows.length };
}
