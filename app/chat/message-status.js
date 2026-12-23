import { mediaImageMarkup } from "../media-url.js";
import { displayMember, escapeChatHTML as esc, safeMediaURL } from "./models.js";

// The line under a sent message (ChatMessageBubble+Status on iPhone): who saw
// it, or who opened view-once media and when. Its height is fixed in CSS, so
// neither a photo loading nor the clock moves the list.
const relativeTime = new Intl.RelativeTimeFormat("en", { style: "short", numeric: "always" });
const UNITS = [["year", 31_536_000], ["month", 2_592_000], ["week", 604_800], ["day", 86_400], ["hour", 3_600], ["minute", 60], ["second", 1]];

export function openedAgo(value, now = Date.now()) {
    const at = Date.parse(value);
    if (!Number.isFinite(at)) return "";
    const seconds = Math.max(0, Math.floor((now - at) / 1000));
    const [unit, size] = UNITS.find(([, length]) => seconds >= length) || UNITS.at(-1);
    return `Opened ${relativeTime.format(-Math.floor(seconds / size), unit)}`;
}

function avatars(people, more, messageId, api) {
    return `<span class="chat-status-avatars" aria-hidden="true">${people.map(person => {
        const initial = Array.from(displayMember(person))[0].toUpperCase();
        const image = safeMediaURL(person.profile_picture_url_thumb, api) || safeMediaURL(person.profile_picture_url, api);
        const key = esc(`status:${messageId}:${person.user_id}`);
        return `<span class="chat-status-avatar">${image ? mediaImageMarkup(image, { initials: initial, attributes: `data-media-key="${key}"` }) : esc(initial)}</span>`;
    }).join("")}${more > 0 ? `<b>+${more}</b>` : ""}</span>`;
}

export function readStatusMarkup(message, readers, api) {
    if (!readers.length) return "";
    const names = readers.map(displayMember);
    const label = names.length === 1 ? `Seen by ${names[0]}` : `Seen by ${names.length} people: ${names.join(", ")}`;
    return `<button type="button" class="chat-read-receipt" data-view-readers="${esc(message.id)}" aria-label="${esc(label)}" aria-description="Shows everyone who has seen this message">${avatars(readers.slice(0, 3), readers.length - 3, message.id, api)}</button>`;
}

// `allowed` drops blocked people; they are not counted in "+2" either.
export function openedStatusMarkup(message, allowed, api) {
    const listed = Array.isArray(message.view_once_opened_by) ? message.view_once_opened_by : [];
    const openers = listed.filter(allowed);
    if (!openers.length) return "";
    const shown = openers.slice(0, 3);
    const count = Math.max(Number(message.view_once_opened_count) || 0, listed.length) - (listed.length - openers.length);
    const names = shown.map(displayMember).join(", ");
    const label = count === 1 ? `Opened by ${names}` : `Opened by ${count} people, including ${names}`;
    // The time is filled in by bindOpenedTimes: in the markup, it would rebuild the row every minute.
    const time = message.view_once_opened_at ? `<time datetime="${esc(message.view_once_opened_at)}" data-opened-at></time>` : "";
    return `<div class="chat-opened-status" role="group" aria-label="${esc(label)}">${avatars(shown, count - shown.length, message.id, api)}${time}</div>`;
}

export function bindOpenedTimes(timeline) {
    const paint = () => {
        for (const time of timeline.querySelectorAll("[data-opened-at]")) {
            const text = openedAgo(time.dateTime);
            if (time.textContent !== text) time.textContent = text;
        }
    };
    new MutationObserver(paint).observe(timeline, { childList: true });
    setInterval(() => { if (!document.hidden) paint(); }, 60_000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) paint(); });
}

// ChatRoomController.applyViewOnceReceipts.
export function withViewOnceReceipts(message, receipts) {
    const opened = receipts.members.filter(member => member.opened);
    return {
        ...message,
        view_once_consumed: receipts.opened_count > 0,
        view_once_opened_count: receipts.opened_count,
        view_once_recipient_count: receipts.recipient_count,
        view_once_first_opener_first_name: opened[0]?.first_name || null,
        view_once_opened_at: opened.map(member => member.opened_at).filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) || null,
        view_once_opened_by: opened.slice(0, 3),
    };
}
