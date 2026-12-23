// What a chat holds that hasn't been sent yet.

/** The bubble of a saved photo, video, voice note or Memento (its outbox record). */
export const pendingMediaId = (record) => record.kind === "memento" ? `pending:memento:${record.request_id}` : `pending:${record.send_request_id}`;

const isUnsent = (message) => String(message?.id || "").startsWith("pending:");

/** The newest sequence the server gave this room. An unsent bubble's own is only its place on screen. */
export const latestSequence = (messages) => messages.reduce((latest, message) => isUnsent(message) ? latest : Math.max(latest, Number(message.room_sequence) || 0), 0);

/** Where the next unsent bubble goes: after every other one, and before the server's next message. */
export const unsentPlace = (messages) => messages.reduce((place, message) => isUnsent(message) ? Math.max(place, message.room_sequence + 0.001) : place, latestSequence(messages) + 0.5);

const DRAFTS_KEY = "valid:chat-drafts";
const MAX_DRAFTS = 30;

const sessionStore = () => { try { return globalThis.sessionStorage || null; } catch { return null; } };

/**
 * The composer's text and reply for each room of one account. They stay in
 * this tab (sessionStorage), so a reload or an app update keeps them. Asking
 * for another account's drafts removes them.
 */
export function createDrafts(storage = sessionStore()) {
    let owner = null;
    let rooms = new Map();

    function open(viewer) {
        if (owner === String(viewer)) return;
        owner = String(viewer);
        rooms = new Map();
        try {
            const saved = JSON.parse(storage?.getItem(DRAFTS_KEY) || "null");
            if (saved?.owner === owner) rooms = new Map(saved.rooms);
            else if (saved) storage.removeItem(DRAFTS_KEY);
        } catch { /* Nothing readable was kept. */ }
    }

    return {
        get(viewer, chatId) {
            if (!viewer) return null;
            open(viewer);
            return rooms.get(String(chatId)) || null;
        },
        set(viewer, chatId, { text = "", replyId = null } = {}) {
            if (!viewer || !chatId) return;
            open(viewer);
            const id = String(chatId), prior = rooms.get(id), empty = !text.trim() && !replyId;
            if (empty ? !prior : prior?.text === text && prior.replyId === replyId) return;
            rooms.delete(id);
            if (!empty) rooms.set(id, { text, replyId });
            for (const oldest of rooms.keys()) if (rooms.size > MAX_DRAFTS) rooms.delete(oldest);
            try {
                if (rooms.size) storage?.setItem(DRAFTS_KEY, JSON.stringify({ owner, rooms: [...rooms] }));
                else storage?.removeItem(DRAFTS_KEY);
            } catch { /* This page still has them. */ }
        },
        clear() {
            owner = null;
            rooms = new Map();
            forgetDrafts(storage);
        },
    };
}

/** Sign-out, also when this page never opened Chats. */
export function forgetDrafts(storage = sessionStore()) {
    try { storage?.removeItem(DRAFTS_KEY); } catch { /* Nothing was kept. */ }
}
