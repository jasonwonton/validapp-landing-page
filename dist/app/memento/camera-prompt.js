// What the Memento camera says at the top while a chat can still take
// today's (MementoCameraPrompt, MementoCameraPromptHeader): who posted, the
// chats still waiting, the streak it keeps, or how many classmates posted.
import { uiIcon } from "../ui-icons-more.js";

const MAX_NAME = 12, MAX_PAIR = 20, MAX_FACES = 3, MIN_CLASSMATES = 5;
const firstName = (name) => String(name || "").trim().split(/\s+/)[0];
const shortName = (name) => (name.length <= MAX_NAME ? name : `${name.slice(0, MAX_NAME - 1)}…`);

// A real name when there is one: "Ana posted today", "Ana and Ben posted", "Ana + 2 friends posted".
function postedHeadline(names, people) {
    const friends = (count) => `${count} ${count === 1 ? "friend" : "friends"}`;
    if (!names.length) return `${friends(people)} posted today`;
    const [first, second] = names.map(shortName);
    if (people === 1) return `${first} posted today`;
    if (people === 2 && second && first.length + second.length <= MAX_PAIR) return `${first} and ${second} posted`;
    return `${first} + ${friends(people - 1)} posted`;
}

/**
 * @param {object | null} feed GET /users/{id}/memento-widget-feed; null when it could not be read
 * @param {{ openChats: object[], hasPosted: boolean } | null} day which chats still wait (camera/memento-day.js)
 * @param {string} today the device's day, YYYY-MM-DD
 */
export function mementoCameraPrompt(feed, day, today) {
    const open = day && new Set(day.openChats.map((chat) => String(chat.id)));
    // A chat that already has the viewer's Memento shows its friends' to them.
    const waits = (chatId) => (open ? open.has(String(chatId)) : !feed.viewer_has_posted_today);
    const current = feed?.ledger_date === today ? feed : null;
    const entries = (current?.entries || []).filter((entry) => entry.ledger_date === today && waits(entry.chat_id))
        .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
    const locked = (current?.locked_chats || []).filter((chat) => waits(chat.chat_id));
    const names = [...new Set([...entries.map((entry) => entry.first_name), ...locked.flatMap((chat) => chat.author_names || [])]
        .map(firstName).filter(Boolean))];
    const people = names.length || locked.reduce((sum, chat) => sum + Number(chat.posted_count || 0), 0);
    const streak = Math.max(0, ...(day?.openChats || []).map((chat) => Number(chat.moment_streak) || 0));
    const prompt = (headline, detail, extra = {}) => ({ headline, detail, streak, posters: [], ...extra });
    if (people > 0) {
        // One face per person: a Memento sent to two of the viewer's chats arrives twice.
        const posters = [...new Map(entries.map((entry) => [entry.author_user_id, entry]).reverse()).values()].reverse()
            .slice(0, MAX_FACES).map((entry) => ({ name: firstName(entry.first_name), photo: entry.profile_picture_url }));
        return prompt(postedHeadline(names, people), `Send yours to see ${people === 1 ? "it" : "them"}`, { posters });
    }
    if (day?.hasPosted && day.openChats.length) {
        const chats = day.openChats;
        return prompt(chats.length === 1 ? `${chats[0].display_name} is still waiting` : `${chats.length} chats still waiting`,
            streak ? `Keep your ${streak}-day streak` : "Send them today's Memento");
    }
    if (streak) return prompt(`Keep your ${streak}-day streak`, "Send before midnight");
    const classmates = Number(current?.classmates_posted_today) || 0;
    if (classmates >= MIN_CLASSMATES) return prompt(`${classmates}+ classmates posted`, "Post yours", { classmates });
    return prompt("Be first today", "Friends see it once they post");
}

/** The header's markup; `photoURL` makes a face's address safe to load, or null. */
export function mementoPromptMarkup({ headline, detail, streak, posters, classmates }, { escape, photoURL }) {
    const faces = posters.map(({ name, photo }) => {
        const url = photoURL(photo);
        return `<i>${escape(name.charAt(0).toUpperCase() || "?")}${url ? `<img src="${escape(url)}" alt="" decoding="async">` : ""}</i>`;
    }).join("");
    // Two or more faces: the names are the hook and need the room.
    return `${faces ? `<span class="memento-prompt-faces" aria-hidden="true"><b>${uiIcon("lock-filled")}</b>${faces}</span>` : ""}
        ${classmates ? '<span class="memento-prompt-cards" aria-hidden="true"><b></b><b></b><b></b></span>' : ""}
        ${streak && posters.length < 2 ? `<span class="memento-prompt-streak" aria-hidden="true">${uiIcon("fire")}${streak}</span>` : ""}
        <span class="memento-prompt-words"><strong>${escape(headline)}</strong><small>${escape(detail)}</small></span>`;
}
