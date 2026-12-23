import { CHAT_REACTIONS } from "./models.js";

// ChatReactionMark: Valid's six reactions, drawn as stickers in both kinds of
// chat. Only the picture changes; the server still gets the same six values.
// The emoji is the alt text, so it shows if the picture cannot load.
export function reactionMark(value, size) {
    const found = CHAT_REACTIONS.find(([type, emoji]) => type === value || emoji === value);
    return found ? `<img class="chat-reaction-mark" data-mark="${found[0]}" src="../assets/reaction-stickers/${found[0]}.svg" alt="${found[1]}" width="${size}" height="${size}" decoding="async" draggable="false">` : "";
}

let styled = false;
export function ensureReactionStyles() {
    if (styled) return;
    styled = true;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./sticker-reactions.css", import.meta.url).href;
    document.head.append(link);
}
