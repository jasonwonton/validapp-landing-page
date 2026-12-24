import { compactTime } from "../for-you/model.js";
import { avatarMarkup, esc, ICONS } from "../for-you/view.js";
import { uiIcon } from "../ui-icons-more.js";

// The inbox response is viewer-specific. Never infer a badge from another
// surface or fetch a profile for a private conversation.
export function inboxRowMarkup(room, handleId, now = Date.now()) {
    const handle = "@" + room.peer_username;
    const text = typeof room.last_message === "string" ? room.last_message.trim().replace(/[\r\n]+/g, " ") : "";
    const preview = text ? (room.last_message_from_me === true ? "You: " : "") + text : "Say hi to " + handle;
    const time = typeof room.last_message_at === "string" ? compactTime(room.last_message_at, now) : "";
    const unread = Number.isSafeInteger(room.unread_count) && room.unread_count > 0 ? room.unread_count : 0;
    return `${avatarMarkup({ avatar_url: room.peer_avatar_url })}
        <span class="dm-peer">
            <b id="${esc(handleId)}">${esc(handle)}</b>
            ${room.peer_school_email_verified === true ? `<span role="img" aria-label="School email verified">${uiIcon("shield-check")}</span>` : ""}
            ${room.muted ? `<span role="img" aria-label="Muted" class="dm-muted">${uiIcon("bell-slash-filled")}</span>` : ""}
            ${room.state === "request_sent" ? '<span class="dm-request-tag">Request</span>' : ""}
            ${room.can_send === false ? `<span role="img" aria-label="You can’t message right now">${ICONS.lock}</span>` : ""}
        </span>
        <span class="dm-preview">
            <small>${esc(preview)}</small>
            ${time ? `<time datetime="${esc(room.last_message_at)}">· ${time}</time>` : ""}
        </span>
        ${unread ? `<em role="img" aria-label="${unread} unread">${unread > 99 ? "99+" : unread}</em>` : ""}`;
}
