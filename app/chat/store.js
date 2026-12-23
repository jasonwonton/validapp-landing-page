import { normalizeChat, normalizeMessage } from "./models.js";

export const MAX_MESSAGES_PER_CHAT = 500;

// ChatInboxOrder: most recent activity only (latest message or missed call).
// Unread, invites and Mementos highlight a row; they never move it.
export function chatActivityAt(chat) {
    const times = [chat.last_message_at, chat.unacknowledged_missed_call_at].map(value => Date.parse(value || '')).filter(Number.isFinite);
    return times.length ? Math.max(...times) : Date.parse(chat.updated_at || '') || 0;
}

// The buffer keeps or drops a block of photos (photo_group_id) whole.
function bounded(items, fromStart) {
    if (items.length <= MAX_MESSAGES_PER_CHAT) return items;
    const cuts = (edge) => edge > 0 && edge < items.length && items[edge].photo_group_id && items[edge].photo_group_id === items[edge - 1].photo_group_id;
    let edge = fromStart ? MAX_MESSAGES_PER_CHAT : items.length - MAX_MESSAGES_PER_CHAT;
    while (cuts(edge)) edge += fromStart ? -1 : 1;
    return fromStart ? items.slice(0, edge) : items.slice(edge);
}

export function createChatStore() {
    let activityById = new Map();
    const state = {
        chats: [],
        activeChatId: null,
        detail: null,
        messagesByChat: new Map(),
        messagePageByChat: new Map(),
        dailyRow: null,
        displayedDailyRow: null,
        dailyRowsByDate: new Map(),
        typingUserIds: new Set(),
        replyToMessageId: null,
        loadingList: false,
        loadingRoom: false,
        lastEventId: null,
    };

    function replaceChats(items) {
        const chats = [...new Map((items || []).map(normalizeChat)
            .filter(chat => ['accepted', 'invited'].includes(chat.membership_status)).map(chat => [chat.id, chat])).values()];
        const byId = new Map(chats.map(chat => [chat.id, chat]));
        // An older snapshot never moves a row back down.
        const next = new Map(chats.map(chat => [chat.id, Math.max(chatActivityAt(chat), activityById.get(chat.id) || 0)]));
        activityById = next; // Bounded to visible membership, never historical rooms.
        const order = [...next.keys()].sort((a, b) => next.get(b) - next.get(a) || (a < b ? -1 : a > b ? 1 : 0));
        state.chats = order.map(id => byId.get(id));
        return state.chats;
    }

    function upsertChat(chat) {
        const normalized = normalizeChat(chat);
        replaceChats([normalized, ...state.chats.filter((item) => item.id !== normalized.id)]);
        return normalized;
    }

    function messages(chatId = state.activeChatId) {
        return state.messagesByChat.get(String(chatId)) || [];
    }

    function replaceMessages(chatId, items, page = {}) {
        const normalized = (items || []).map(normalizeMessage);
        const unique = new Map();
        for (const message of normalized) unique.set(message.id, message);
        const ordered = bounded([...unique.values()].sort((left, right) => left.room_sequence - right.room_sequence));
        state.messagesByChat.set(String(chatId), ordered);
        state.messagePageByChat.set(String(chatId), page);
        return ordered;
    }

    function mergeMessages(chatId, items, { prepend = false } = {}) {
        const existing = messages(chatId);
        const next = prepend ? [...items, ...existing] : [...existing, ...items];
        const byClientRequest = new Map();
        const byServerId = new Map();
        for (const raw of next.map(normalizeMessage)) {
            if (!raw.client_request_id) {
                byServerId.set(raw.id, raw);
                continue;
            }
            const prior = byClientRequest.get(raw.client_request_id);
            const rawIsOptimistic = String(raw.id).startsWith("pending:");
            const priorIsOptimistic = String(prior?.id || "").startsWith("pending:");
            if (!prior || priorIsOptimistic || !rawIsOptimistic) {
                byClientRequest.set(raw.client_request_id, raw);
            }
        }
        const seen = new Set();
        const resolved = [];
        for (const message of [...byServerId.values(), ...byClientRequest.values()]) {
            if (seen.has(message.id)) continue;
            seen.add(message.id);
            resolved.push(message);
        }
        resolved.sort((left, right) => left.room_sequence - right.room_sequence || String(left.created_at).localeCompare(String(right.created_at)));
        // History is a rolling buffer, not a hard stop after 500 messages.
        const kept = bounded(resolved, prepend);
        state.messagesByChat.set(String(chatId), kept);
        return kept;
    }

    function updateMessage(chatId, message) {
        const normalized = normalizeMessage(message);
        const next = messages(chatId).filter((item) => item.id !== normalized.id && (!normalized.client_request_id || item.client_request_id !== normalized.client_request_id));
        return replaceMessages(chatId, [...next, normalized], state.messagePageByChat.get(String(chatId)) || {});
    }

    return { state, replaceChats, upsertChat, messages, replaceMessages, mergeMessages, updateMessage };
}

// Hide chat (ChatHistoryRetention.hide): kept on this device for the account,
// through the room's latest sequence. The chat leaves the list until someone
// else sends something newer (reconcileInbox) or search opens it again.
const HIDDEN_KEY = (userId) => `valid.chat.hidden.v1.${userId}`;
export function createHiddenChats(storage = globalThis.localStorage) {
    const read = (userId) => {
        try { return JSON.parse(storage?.getItem(HIDDEN_KEY(userId)) || "{}") || {}; } catch (_) { return {}; }
    };
    const write = (userId, value) => {
        try { storage?.setItem(HIDDEN_KEY(userId), JSON.stringify(value)); return true; } catch (_) { return false; }
    };
    return {
        hide(userId, chatId, through) {
            if (!userId || !chatId) return false;
            const all = read(userId);
            all[String(chatId)] = { through: Number(through) || 0, at: Date.now() };
            return write(userId, all);
        },
        unhide(userId, chatId) {
            const all = read(userId);
            if (!all[String(chatId)]) return;
            delete all[String(chatId)];
            write(userId, all);
        },
        isHidden: (userId, chatId) => Boolean(userId && read(userId)[String(chatId)]),
        /** Someone else sent something after it was hidden: it comes back. */
        reconcile(userId, chats) {
            if (!userId) return;
            const all = read(userId);
            let changed = false;
            for (const chat of chats) {
                const hidden = all[String(chat.id)];
                if (!hidden || chat.last_message_is_mine) continue;
                const sentAt = Date.parse(chat.last_message_at || "");
                if (Number.isFinite(sentAt) && sentAt > hidden.at && Number(chat.last_room_sequence || 0) > hidden.through) {
                    delete all[String(chat.id)];
                    changed = true;
                }
            }
            if (changed) write(userId, all);
        },
    };
}
