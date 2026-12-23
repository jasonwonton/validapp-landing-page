import { chatDayLabel, messageTime } from "../chat/models.js";

// ForYouChatRoomParts groups by elapsed time, even across midnight.
export function timeBreak(msg, previous, now = new Date()) {
    const stamp = Date.parse(msg.created_at);
    if (!Number.isFinite(stamp) || stamp - Date.parse(previous?.created_at) <= 30 * 60_000) return "";
    const day = chatDayLabel(stamp, now);
    return day + (/\d/.test(day) ? ", " : " ") + messageTime(stamp);
}

export function receipts(sorted, room, mine, pending) {
    const seen = room.state === "open" && room.peer_read_sequence > 0
        ? sorted.findLast(m => mine(m) && m.sequence <= room.peer_read_sequence) : undefined;
    const newest = sorted.at(-1);
    const sent = !pending && newest && newest !== seen && mine(newest) ? newest : undefined;
    return { seen, sent };
}
