import { uiIcon } from "../ui-icons-more.js";
export const CHAT_REACTIONS = [
    ["love", "❤️"], ["funny", "😂"], ["eyes", "👀"],
    ["fire", "🔥"], ["surprised", "😮"], ["thumbs_down", "👎"],
];

export function normalizeChat(chat = {}) {
    return {
        ...chat,
        id: String(chat.id || ""),
        display_name: chat.display_name || chat.name || chat.pair_display_name || "Chat",
        membership_status: chat.membership_status || "accepted",
        accepted_count: Number(chat.accepted_count || 0),
        pending_count: Number(chat.pending_count || 0),
        unread_count: Number(chat.unread_count || 0),
        regular_unread_count: Number(chat.regular_unread_count ?? chat.unread_count ?? 0),
        last_room_sequence: Number(chat.last_room_sequence || 0),
        last_read_sequence: Number(chat.last_read_sequence || 0),
        today_memento_count: Number(chat.today_memento_count || 0),
        today_memento_eligible_count: Number(chat.today_memento_eligible_count || 0),
        member_previews: Array.isArray(chat.member_previews) ? chat.member_previews : [],
    };
}

// Native Recent means recent conversations, not a claim about anyone's presence.
export function recentConversations(chats) {
    const activity = chat => Math.max(...[chat.last_message_at, chat.unacknowledged_missed_call_at, chat.updated_at]
        .map(value => Date.parse(value) || 0));
    return chats.filter(chat => chat.membership_status === 'accepted' && chat.status === 'active'
        && (chat.last_message_at || Number(chat.last_room_sequence) > 0))
        .sort((a, b) => activity(b) - activity(a) || String(a.id).localeCompare(String(b.id)))
        .slice(0, 12);
}

export function normalizeMessage(message = {}) {
    return {
        ...message,
        id: String(message.id || message.client_request_id || crypto.randomUUID()),
        client_request_id: message.client_request_id ? String(message.client_request_id) : null,
        chat_id: String(message.chat_id || ""),
        room_sequence: Number(message.room_sequence || 0),
        kind: message.kind || "text",
        status: message.status || "active",
        reaction_count: Number(message.reaction_count || 0),
        reaction_summary: message.reaction_summary && typeof message.reaction_summary === "object" ? message.reaction_summary : {},
        delivery_state: message.delivery_state || "sent",
    };
}

export function chatNeedsMemento(chat, dailyLedgerEnabled) {
    return Boolean(dailyLedgerEnabled
        && chat?.membership_status === "accepted"
        && Number(chat?.accepted_count || 0) >= 2
        && !chat?.has_posted_today_memento);
}

// Matches ChatSummary.inboxAttentionPriority. Skipping unlocks reading, but an
// unposted Memento still belongs in the Memento attention tier on iOS.
export function chatAttentionPriority(chat, { dailyLedgerEnabled = false, callsEnabled = false } = {}) {
    if (callsEnabled && chat.unacknowledged_missed_call_id) return 3;
    if (chat.membership_status === 'invited' || Number(chat.regular_unread_count ?? chat.unread_count ?? 0) > 0
        || (Number(chat.unopened_view_once_count) > 0 && chat.next_view_once_room_sequence != null)) return 2;
    if (dailyLedgerEnabled && chat.membership_status === 'accepted' && Number(chat.accepted_count) >= 2 && !chat.has_posted_today_memento) return 1;
    return 0;
}

// ChatSummary.isGroup: a named chat or three or more people.
export function isGroupChatSummary(chat) {
    return chat?.name != null || Number(chat?.accepted_count || 0) + Number(chat?.pending_count || 0) >= 3;
}

// ChatSummary.invitedByDisplayName.
export function invitedByDisplayName(chat) {
    const name = [chat?.invited_by_first_name, chat?.invited_by_last_name].filter(Boolean).join(" ").trim();
    if (name) return name;
    return chat?.invited_by_username ? `@${chat.invited_by_username}` : "Someone";
}

// SayHiModel.wave: the opener a Say hi card sends.
export const SAY_HI_WAVE = "\u{1F44B}";

// ChatInvitationReviewModel.friendOpener: a friend's 1:1 opener (the server
// sends invitation_preview only between mutual contacts).
export function friendInvitationOpener(chat) {
    if (isGroupChatSummary(chat) || chat?.invitation_story_context || chat?.has_viewer_blocked_member === true) return null;
    return chat?.invitation_preview || null;
}

// ChatInboxMessageType: the status line's per-type icon and noun.
const INBOX_MESSAGE_TYPES = { memento: "memento", photo: "photo", video: "video", text: "text", sticker: "sticker", audio: "voice", story: "story" };
const INBOX_NOUNS = { memento: "Memento", photo: "photo", video: "video", text: "message", sticker: "sticker", voice: "voice note", story: "Story" };
export function inboxMessageType(kind) { return INBOX_MESSAGE_TYPES[kind] || null; }
export function inboxMessageNoun(type) { return INBOX_NOUNS[type] || "message"; }

// ChatPhotoGroupCopy.sent: "4 photos", "3 videos", "4 photos and videos", or
// "a photo" for one. An answer without the video count says so by its kind.
function sentMedia(kind, count, videoCount) {
    const all = Number(count) || 1, videos = Number(videoCount ?? (kind === "video" ? 1 : 0));
    if (all < 2) return videos ? "a video" : "a photo";
    return `${all} ${!videos ? "photos" : videos >= all ? "videos" : "photos and videos"}`;
}

// ChatInboxRowModel.messagePreview: old copy for rows the status line does not describe.
function inboxMessagePreview(chat, regularUnreadCount) {
    const separated = chat.regular_unread_count != null && chat.last_regular_message_kind !== undefined;
    const mine = separated ? chat.last_regular_message_is_mine === true : chat.last_message_is_mine === true;
    if (regularUnreadCount > 0 && mine) return regularUnreadCount === 1 ? "1 unread message" : `${regularUnreadCount} unread messages`;
    const sender = mine ? "You" : ((separated ? chat.last_regular_message_sender_first_name : chat.last_message_sender_first_name) || "Someone");
    const kind = separated ? chat.last_regular_message_kind : chat.last_message_kind;
    const body = separated ? chat.last_regular_message_body : chat.last_message_body;
    const media = separated ? sentMedia(kind, chat.last_regular_message_photo_count, chat.last_regular_message_video_count)
        : sentMedia(kind, chat.last_message_photo_count, chat.last_message_video_count);
    const nouns = { photo: media, video: media, audio: "a voice message", memento: "a Memento", story: "a Story", sticker: "a sticker" };
    let detail;
    if (nouns[kind]) detail = `${sender} sent ${nouns[kind]}`;
    else if (body) detail = kind === "text" ? `${sender}: ${body}` : body;
    else if (Number(chat.unopened_view_once_count) > 0 && chat.next_view_once_room_sequence != null) detail = "No unread messages";
    else detail = "No messages yet";
    return regularUnreadCount > 0 ? `${regularUnreadCount} unread · ${detail}` : detail;
}

// ChatInboxRowModel.status (iOS 1.6033 status line), highest precedence first.
// Returns { kind, type?, count?, text?, video?, firstName? }.
export function chatInboxStatus(chat, { callsEnabled = false, hasSendFailure = false, isSending = false, hidesHistoryPreview = false } = {}) {
    if (hasSendFailure) return { kind: "failed" };
    if (chat.membership_status === "invited") {
        if (isGroupChatSummary(chat)) {
            if (chat.has_viewer_blocked_member === true) return { kind: "plain", text: "Someone you blocked is in this group · Tap to review" };
            return { kind: "plain", text: `${invitedByDisplayName(chat)} invited you · ${Number(chat.accepted_count || 0) + Number(chat.pending_count || 0)} people` };
        }
        const preview = friendInvitationOpener(chat);
        if (preview) return { kind: "plain", text: preview === SAY_HI_WAVE ? `Said hi ${SAY_HI_WAVE} · Tap to wave back` : `${preview} · Tap to reply` };
        return { kind: "plain", text: `${invitedByDisplayName(chat)} invited you · Tap to review` };
    }
    // isAwaitingTheirAcceptance: a 1:1 the viewer asked for, not accepted yet.
    const waiting = Number(chat.accepted_count || 0) < 2 && Number(chat.pending_count || 0) > 0;
    if (!isGroupChatSummary(chat) && (waiting || chat.people_request === "requested")) {
        return { kind: "requested", firstName: String(chat.pair_display_name || chat.display_name || "").trim().split(/\s+/)[0] || "them" };
    }
    if (waiting) return { kind: "plain", text: "Waiting for them to accept" };
    if (callsEnabled && chat.unacknowledged_missed_call_id) return { kind: "missedCall", video: chat.unacknowledged_missed_call_media_type === "video" };
    const regularUnread = Math.max(0, Number(chat.regular_unread_count ?? chat.unread_count ?? 0));
    if (hidesHistoryPreview) return { kind: "plain", text: regularUnread > 0 ? `${regularUnread} unread · Open chat` : "History cleared" };
    const separated = chat.last_regular_message_kind !== undefined;
    const latestIsMine = separated ? chat.last_regular_message_is_mine === true : chat.last_message_is_mine === true;
    const latestKind = separated ? chat.last_regular_message_kind : chat.last_message_kind;
    const latestType = inboxMessageType(latestKind);
    const hasSnaps = Number(chat.unopened_view_once_count) > 0 && chat.next_view_once_room_sequence != null;
    const unopenedSnaps = hasSnaps ? Math.max(Number(chat.unopened_view_once_count) || 1, 1) : 0;
    const newCount = regularUnread + unopenedSnaps;
    if (newCount > 0) {
        const newest = regularUnread > 0
            ? (latestIsMine ? (inboxMessageType(chat.newest_unread_message_kind) || "text") : (latestType || "text"))
            : (inboxMessageType(chat.next_view_once_kind) || "photo");
        return newCount === 1 ? { kind: "new", type: newest } : { kind: "newCount", count: newCount, type: newest };
    }
    if (isSending) return { kind: "sending", type: latestType || "text" };
    if (!latestKind) return { kind: "plain", text: isGroupChatSummary(chat) ? "No messages yet" : `Say hi ${SAY_HI_WAVE}` };
    if (!latestType) return { kind: "plain", text: inboxMessagePreview(chat, regularUnread) };
    if (!latestIsMine) return { kind: "yourMove", type: latestType };
    const opened = chat.last_regular_message_opened_count;
    if (!separated || opened == null) return { kind: "sent", type: latestType };
    if (Number(opened) <= 0) return { kind: "delivered", type: latestType };
    if (!isGroupChatSummary(chat)) return { kind: "opened", type: latestType };
    const audience = Math.max(Number(chat.last_regular_message_audience_count ?? (Number(chat.accepted_count || 0) - 1)), 1);
    return Number(opened) >= audience ? { kind: "openedByEveryone", type: latestType } : { kind: "openedBy", count: Number(opened), type: latestType };
}

// When the status line's event happened; null for lines with no time.
export function chatInboxStatusDate(status, chat) {
    if (["failed", "plain", "requested"].includes(status.kind)) return null;
    if (status.kind === "missedCall") return chat.unacknowledged_missed_call_at || chat.last_message_at || chat.updated_at || null;
    return (chat.last_regular_message_kind !== undefined ? chat.last_regular_message_at : null) || chat.last_message_at || chat.updated_at || null;
}

// ChatInboxRowModel.compactTime: "now", "5m", "2h", "3d", "2w".
export function compactChatTime(value, now = Date.now()) {
    const at = Date.parse(value);
    if (!Number.isFinite(at)) return "";
    const seconds = Math.max(0, (now - at) / 1000);
    if (seconds < 60) return "now";
    if (seconds < 3_600) return `${Math.floor(seconds / 60)}m`;
    if (seconds < 86_400) return `${Math.floor(seconds / 3_600)}h`;
    if (seconds < 7 * 86_400) return `${Math.floor(seconds / 86_400)}d`;
    return `${Math.floor(seconds / (7 * 86_400))}w`;
}

// ChatInboxRowModel.accessibilityLabel.
export function chatInboxStatusLabel(status, { isGroup = false, time = "" } = {}) {
    const when = time ? `, ${time === "now" ? "just now" : `${time} ago`}` : "";
    const noun = inboxMessageNoun(status.type);
    switch (status.kind) {
    case "failed": return "A message didn't send. Open the chat to retry.";
    case "plain": return status.text;
    case "requested": return `Requested. Waiting for ${status.firstName} to accept.`;
    case "missedCall": return `Missed ${status.video ? "video" : "voice"} call${when}`;
    case "new": return `New ${noun}${when}`;
    case "newCount": return `${status.count} new, the newest a ${noun}${when}`;
    case "sending": return `Sending your ${noun}`;
    case "yourMove": return `Your move. Their ${noun}${when}`;
    case "delivered": return `Your ${noun}, delivered, ${isGroup ? "nobody has opened it yet" : "not opened yet"}${when}`;
    case "opened": return `Your ${noun}, opened${when}`;
    case "openedBy": return `Your ${noun}, opened by ${status.count} ${status.count === 1 ? "person" : "people"}${when}`;
    case "openedByEveryone": return `Your ${noun}, opened by everyone${when}`;
    default: return `You sent a ${noun}${when}`;
    }
}

// Memento streak (MementoStreakRiskBadge / MementoStreakDeadline).
export const STREAK_WARNING_WINDOW_MS = 4 * 60 * 60_000;
export const STREAK_FINAL_HOUR_MS = 60 * 60_000;

export function streakAtRisk(chat) {
    return chat?.moment_streak_at_risk === true && Number(chat?.moment_streak) > 0 && Number(chat?.accepted_count) >= 2;
}

export function streakBroken(chat) {
    return chat?.moment_streak_broken === true && Number(chat?.moment_streak) > 0 && Number(chat?.accepted_count) >= 2;
}

// The next local midnight: the end of the viewer's ledger day.
export function nextLocalMidnight(now = new Date()) {
    const end = new Date(now);
    end.setHours(24, 0, 0, 0);
    return end;
}

// Time left before an at-risk streak drops while the hourglass shows; null
// when it is safe or midnight is more than four hours away.
export function streakTimeLeft(atRisk, now = new Date()) {
    if (!atRisk) return null;
    const left = nextLocalMidnight(now) - now;
    return left > 0 && left <= STREAK_WARNING_WINDOW_MS ? left : null;
}

export function streakIsFinalHour(timeLeft) { return timeLeft < STREAK_FINAL_HOUR_MS; }

// "1h 48m", "38m", "<1m". Minutes round up; the red final hour never reads "1h 0m".
export function streakCountdown(timeLeft) {
    if (!Number.isFinite(timeLeft) || timeLeft <= 0) return "<1m";
    let minutes = Math.ceil(timeLeft / 60_000);
    if (streakIsFinalHour(timeLeft)) minutes = Math.min(minutes, 59);
    if (minutes < 1) return "<1m";
    if (minutes < 60) return `${minutes}m`;
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

// MementoStreakWording.accessibilityLabel.
export function streakAccessibilityLabel(streak, { broken = false, atRisk = false } = {}) {
    const base = `${streak} day Memento streak`;
    if (!broken) return base + (atRisk ? ", breaks tonight unless someone posts a Memento" : "");
    return `${base}, broken. Post a Memento${atRisk ? " by midnight" : ""} to restore it`;
}

// ChatMementoRevealPolicy.isHidden: someone else's Memento from the viewer's
// today (or later) waits until the viewer has posted to this chat today.
export function mementoIsHidden(message, { today, revealsToday }) {
    if (revealsToday || message?.kind !== "memento" || message.viewer_is_sender) return false;
    const date = String(message.memento_ledger_date || "").slice(0, 10);
    return Boolean(date) && date >= today;
}

export function chatPreview(chat) {
    if (chat.membership_status === "invited") return `${chat.invited_by_first_name || "Someone"} invited you`;
    if (chat.last_message_kind === "memento") return `${chat.last_message_sender_first_name || "Someone"} sent a Memento`;
    if (["photo", "video"].includes(chat.last_message_kind)) return `${chat.last_message_sender_first_name || "Someone"} sent ${sentMedia(chat.last_message_kind, chat.last_message_photo_count, chat.last_message_video_count)}`;
    if (chat.last_message_kind === "sticker") return `${chat.last_message_sender_first_name || "Someone"} sent a sticker`;
    if (chat.last_message_kind === "audio") return `${chat.last_message_sender_first_name || "Someone"} sent a voice message`;
    if (chat.last_message_kind === "story") return `${chat.last_message_sender_first_name || "Someone"} sent a Story`;
    return chat.last_message_body || "Start the conversation";
}

export function displayMember(member = {}) {
    return [member.first_name, member.last_name].filter(Boolean).join(" ").trim()
        || (member.username ? `@${member.username}` : "Student");
}

// Building an Intl.DateTimeFormat costs far more than formatting with one, and
// a chat render formats every row in the window (it was about half of the work
// for each incoming message). One formatter per option set, rebuilt when the
// browser language, the time zone offset or (checked at most once a minute,
// since reading it builds a formatter) the time zone's name changes.
const dateFormats = new Map();
let dateFormatsKey = "";
let timeZoneName = "";
let timeZoneCheckedAt = -Infinity;
function dateFormat(options) {
    if (Date.now() - timeZoneCheckedAt > 60_000) {
        timeZoneName = new Intl.DateTimeFormat().resolvedOptions().timeZone || "";
        timeZoneCheckedAt = Date.now();
    }
    const key = `${globalThis.navigator?.languages?.join(",") || globalThis.navigator?.language || ""}|${new Date().getTimezoneOffset()}|${timeZoneName}`;
    if (key !== dateFormatsKey) {
        dateFormats.clear();
        dateFormatsKey = key;
    }
    const optionsKey = JSON.stringify(options);
    let format = dateFormats.get(optionsKey);
    if (!format) dateFormats.set(optionsKey, format = new Intl.DateTimeFormat(undefined, options));
    return format;
}

export function messageTime(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    return dateFormat({ hour: "numeric", minute: "2-digit" }).format(date);
}

const DAY_MS = 86_400_000;

function localDayStart(value) {
    const date = new Date(value);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
}

// "Today", "Yesterday", a weekday this week, then "Sep 7" (with the year once it differs).
export function chatDayLabel(value, now = new Date(), weekday = "short") {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    const days = Math.round((localDayStart(now) - localDayStart(date)) / DAY_MS);
    if (days === 0) return "Today";
    if (days === 1) return "Yesterday";
    if (days > 1 && days < 7) return dateFormat({ weekday }).format(date);
    return dateFormat({
        month: "short", day: "numeric",
        ...(date.getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}),
    }).format(date);
}

/** Whether a message sent at `later` is on a later local day than the one above it (ChatDayBreaks). */
export function startsNewDay(later, earlier) {
    const at = Date.parse(later), before = Date.parse(earlier);
    // Clocks that disagree can order two messages backwards, which is no new day.
    return at > before && localDayStart(at) > localDayStart(before);
}

/**
 * The header over a day's first message (ChatDayHeader): "Today", "Yesterday",
 * "Monday", then "Nov 3". The oldest message loaded has one only when nothing
 * older exists, so an older page can add a header but never take one away.
 */
export function dayHeaderMarkup(message, previous, startsHistory, key = "") {
    if (previous ? !startsNewDay(message.created_at, previous.created_at) : !startsHistory) return "";
    const day = chatDayLabel(message.created_at, new Date(), "long");
    return day && `<div class="chat-day-separator" role="presentation"${key ? ` data-list-key="${escapeChatHTML(key)}"` : ""}><time role="heading" aria-level="3" datetime="${escapeChatHTML(new Date(message.created_at).toISOString())}">${escapeChatHTML(day)}</time></div>`;
}

// What a quote shows of the message it answers (ChatMessage.replyPreviewText).
const REPLY_LABELS = { memento: "Memento", photo: "Photo", sticker: "Sticker", video: "Video", audio: "Voice message", story: "Story" };
export const quotePreview = (message) => (message.kind !== "tombstone" && message.status === "active"
    && (REPLY_LABELS[message.kind] || message.body?.trim())) || "Message unavailable";

// Long-press footer: "Today at 3:42 PM", "Mon at 9:10 AM", "Sep 7 at 2:00 PM".
export function messageDateTime(value, now = new Date()) {
    const day = chatDayLabel(value, now);
    const time = messageTime(value);
    return day && time ? `${day} at ${time}` : time;
}

const LINK_PATTERN = /\b(?:https?:\/\/|www\.|validapp\.lol(?=\/quiz(?:[\/?#]|\s|$)))[^\s<>"'`]+/gi;

function trimLinkTail(text) {
    let value = text;
    while (/[.,!?;:'"\]}>)]$/.test(value)) {
        if (value.endsWith(")") && value.split("(").length > value.split(")").length - 1) break;
        value = value.slice(0, -1);
    }
    return value;
}

// Escaped message text with http(s) links made tappable. Nothing else becomes markup.
export function linkifyChatText(text, renderCard) {
    let card = "";
    const value = String(text ?? "");
    let html = "";
    let last = 0;
    for (const match of value.matchAll(LINK_PATTERN)) {
        const raw = trimLinkTail(match[0]);
        const bareQuiz = /^validapp\.lol\/quiz/i.test(raw);
        if (bareQuiz && match.index && /[.@/-]/.test(value[match.index - 1])) continue;
        if (!raw || /^www\.$/i.test(raw)) continue;
        let href;
        try {
            const url = new URL(bareQuiz || /^www\./i.test(raw) ? `https://${raw}` : raw);
            if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) continue;
            href = url.href;
        } catch (_) { continue; }
        const preview = (!card || bareQuiz) && renderCard?.(href);
        if (bareQuiz && !preview) continue;
        html += escapeChatHTML(value.slice(last, match.index));
        const anchor = `href="${escapeChatHTML(href)}" target="_blank" rel="noopener noreferrer"`;
        if (!card && preview) card = `<a class="chat-valid-card" ${anchor}>${preview}</a>`;
        else html += `<a ${anchor}>${escapeChatHTML(raw)}</a>`;
        last = match.index + raw.length;
    }
    const remainder = html + escapeChatHTML(value.slice(last));
    return card ? remainder.trim() + card : remainder;
}

export const KNOWN_MESSAGE_KINDS = new Set(["text", "system", "tombstone", "memento", "photo", "video", "audio", "story", "sticker"]);

export function relativeChatTime(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    const minutes = Math.max(0, Math.round((Date.now() - date.getTime()) / 60_000));
    if (minutes < 1) return "now";
    if (minutes < 60) return `${minutes}m`;
    if (minutes < 1_440) return `${Math.floor(minutes / 60)}h`;
    if (minutes < 10_080) return `${Math.floor(minutes / 1_440)}d`;
    return dateFormat({ month: "short", day: "numeric" }).format(date);
}

export function escapeChatHTML(value) {
    return String(value ?? "").replace(/[&<>'"]/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
    })[character]);
}

export function safeMediaURL(value, api) {
    if (!value) return "";
    try {
        const url = new URL(api.assetURL(value));
        return ["http:", "https:", "blob:"].includes(url.protocol) ? url.href : "";
    } catch (_) {
        return "";
    }
}

// A browser is never handed the phone's HEVC master. While the H.264
// rendition is being made the server sends no video_url and says whether to
// wait ("processing") or send the viewer to the app ("unavailable").
export function videoPlaybackState(message = {}) {
    if (message.kind !== "video") return null;
    if (message.video_url) return "ready";
    if (message.video_state === "processing" || message.video_state === "unavailable") return message.video_state;
    return null;
}

export const VIDEO_REFRESH_DELAYS_MS = [3_000, 5_000, 8_000, 13_000, 20_000, 30_000];
export const VIDEO_REFRESH_GIVE_UP_MS = 4 * 60_000;

// Backoff for re-reading a processing video, or null once it is time to stop.
export function videoRefreshDelay(attempt, elapsedMs) {
    if (elapsedMs >= VIDEO_REFRESH_GIVE_UP_MS) return null;
    const delay = VIDEO_REFRESH_DELAYS_MS[Math.min(attempt, VIDEO_REFRESH_DELAYS_MS.length - 1)];
    return Math.min(delay, VIDEO_REFRESH_GIVE_UP_MS - elapsedMs);
}

export const VIDEO_UNAVAILABLE_MESSAGE = "This video can't play on the web. Open it in the Valid app.";
export const VIDEO_PROCESSING_MESSAGE = "This video is still processing. It will play in a moment.";

// Chat phone numbers: warn instead of hide, as iOS draws it
// (ios ViewModels/ChatRoom/ChatPhoneNumberWarningRules.swift and
// Views/Chats/ChatPhoneNumberWarning.swift; server
// app/services/chat_phone_warning.py).
//
// A text typed in the room goes out with `confirm_phone_number: false`. When
// it gives a phone number to someone the sender may not know, the server
// writes nothing and answers 409 `phone_number_warning`: the bubble goes, the
// text is back in the composer and this sheet asks Edit or Send anyway (a new
// send with `true`). 403 `phone_number_held`: the bubble says it is held and
// is never retried. Recipients of a number sent anyway see the notice line.

export const PHONE_WARNING_CODE = "phone_number_warning";
export const PHONE_HELD_CODE = "phone_number_held";

export const PHONE_WARNING_TITLE = "Only share your number with people you know";
export const PHONE_WARNING_MESSAGE = "Our automated system noticed a phone number in your message. "
    + "Only share your number with people you know in real life.";
// Under a held bubble, after "Can't send · ".
export const PHONE_HELD_REASON = "Held for review: it has a phone number";
export const PHONE_NOTICE_LINE = "Phone number shared. Only reply if you know this person.";

// SF Symbol exclamationmark.shield, drawn small.
const NOTICE_ICON = uiIcon("shield-alert");

function errorCode(error) {
    return error?.detail && typeof error.detail === "object" ? error.detail.code : error?.code;
}

export function isPhoneNumberWarning(error) {
    return error?.status === 409 && errorCode(error) === PHONE_WARNING_CODE;
}

export function isPhoneNumberHeld(error) {
    return errorCode(error) === PHONE_HELD_CODE;
}

// ChatMessage.showsPhoneNumberNotice: only the recipients see it, and only on
// a text still showing.
export function showsPhoneNumberNotice(message, mine) {
    return message?.notice === "phone_number" && !mine && message.status === "active"
        && (message.kind || "text") === "text";
}

// ChatPhoneNumberNoticeLine: part of the row's first layout, never animated in
// (docs/chat-scroll-learnings.md).
export function phoneNumberNoticeMarkup(message, mine) {
    if (!showsPhoneNumberNotice(message, mine)) return "";
    return `<small class="chat-phone-notice" data-phone-number-notice>${NOTICE_ICON}<span>${PHONE_NOTICE_LINE}</span></small>`;
}

// ---- Requests (ChatRequestsModel, ChatRequestsInboxRow) ----
const requestSameId = (a, b) => a != null && b != null && String(a).toLowerCase() === String(b).toLowerCase();
/**
 * ChatRequestsModel.entries: a request whose room is one of the invitations
 * is one entry; invitations keep the inbox's order, add requests the inbox
 * doesn't hold yet follow. An invitation from someone already added, or an
 * add request whose room is joined, was answered elsewhere.
 * @returns {{ key: string, card: object|null, chat: object|null }[]}
 */
export function requestEntries({ invitedChats = [], incoming = [], addedIds = new Set(), joinedChatIds = new Set() }) {
    const unused = incoming.filter((card) => !card.chat_id || !joinedChatIds.has(String(card.chat_id)));
    const entries = [];
    for (const chat of invitedChats) {
        if (chat.membership_status !== "invited") continue;
        if (!isGroupChatSummary(chat) && [...addedIds].some((id) => requestSameId(id, chat.owner_user_id))) continue;
        const index = unused.findIndex((card) => requestSameId(card.chat_id, chat.id)
            || (!card.chat_id && !isGroupChatSummary(chat) && requestSameId(card.user_id, chat.owner_user_id)));
        if (index >= 0) entries.push({ key: `person:${unused[index].user_id}`, card: unused.splice(index, 1)[0], chat });
        else entries.push({ key: `chat:${chat.id}`, card: null, chat });
    }
    for (const card of unused) entries.push({ key: `person:${card.user_id}`, card, chat: null });
    return entries;
}

/** A public account's new followers, in one line (FriendsCopy.fansRow). */
export function newFollowersLine(count, whilePublic = false) {
    if (whilePublic) return count === 1 ? "1 person added you while you were public" : `${count} people added you while you were public`;
    return count === 1 ? "1 new follower" : `${count} new followers`;
}

/** ChatRequestsInboxRow.subtitle: requests, not "people want to be friends". */
export function requestsRowSubtitle(count, friendsEnabled) {
    if (friendsEnabled) return count === 1 ? "1 request waiting" : `${count} requests waiting`;
    return count === 1 ? "1 person wants to chat" : `${count} people want to chat`;
}

/**
 * Closes an open warning sheet without an answer (the room closed, the
 * account changed or the session ended), or as `returnValue` ("edit" when a
 * newer warning replaces it).
 */
export function closePhoneNumberWarning(returnValue = "dismissed") {
    for (const dialog of document.querySelectorAll("dialog.chat-phone-warning")) {
        if (dialog.open) dialog.close(returnValue);
        else dialog.remove();
    }
}
