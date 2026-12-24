import { CHAT_REACTIONS } from "./models.js";

// ChatReactionMark: one of the six reactions, as its emoji (Jason, 12-23).
export function reactionMark(type) {
    const emoji = CHAT_REACTIONS.find(([key]) => key === type)?.[1];
    return emoji ? `<span class="chat-reaction-emoji" data-mark="${type}">${emoji}</span>` : "";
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
