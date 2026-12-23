// What a chat holds that hasn't been sent yet.

/** The bubble of a saved photo, video, voice note or Memento (its outbox record). */
export const pendingMediaId = (record) => record.kind === "memento" ? `pending:memento:${record.request_id}` : `pending:${record.send_request_id}`;

const isUnsent = (message) => String(message?.id || "").startsWith("pending:");

/** The newest sequence the server gave this room. An unsent bubble's own is only its place on screen. */
export const latestSequence = (messages) => messages.reduce((latest, message) => isUnsent(message) ? latest : Math.max(latest, Number(message.room_sequence) || 0), 0);

/** Where the next unsent bubble goes: after every other one, and before the server's next message. */
export const unsentPlace = (messages) => messages.reduce((place, message) => isUnsent(message) ? Math.max(place, message.room_sequence + 0.001) : place, latestSequence(messages) + 0.5);

const DRAFTS_KEY = "valid:chat-drafts";

const sessionStore = () => { try { return globalThis.sessionStorage || null; } catch { return null; } };

/**
 * The open room's text and reply, for one account. They stay in this tab
 * (sessionStorage), so a reload or an app update keeps them. As on iPhone,
 * leaving the room forgets them (openDraft in ./index.js). Asking for another
 * account's draft removes this one.
 */
export function createDrafts(storage = sessionStore()) {
    let kept;

    function open(viewer) {
        if (kept === undefined) {
            try { kept = JSON.parse(storage?.getItem(DRAFTS_KEY) || "null"); } catch { kept = null; }
        }
        if (kept && kept.owner !== String(viewer)) { kept = null; forgetDrafts(storage); }
    }

    return {
        get(viewer, chatId) {
            if (!viewer) return null;
            open(viewer);
            return kept?.chatId === String(chatId) ? { text: kept.text, replyId: kept.replyId } : null;
        },
        set(viewer, chatId, { text = "", replyId = null } = {}) {
            if (!viewer || !chatId) return;
            open(viewer);
            const id = String(chatId), empty = !text.trim() && !replyId;
            if (empty && kept?.chatId !== id) return;
            if (!empty && kept?.chatId === id && kept.text === text && kept.replyId === replyId) return;
            kept = empty ? null : { owner: String(viewer), chatId: id, text, replyId };
            if (!kept) return forgetDrafts(storage);
            try { storage?.setItem(DRAFTS_KEY, JSON.stringify(kept)); } catch { /* This page still has it. */ }
        },
        clear() {
            kept = null;
            forgetDrafts(storage);
        },
    };
}

/** Sign-out, also when this page never opened Chats. */
export function forgetDrafts(storage = sessionStore()) {
    try { storage?.removeItem(DRAFTS_KEY); } catch { /* Nothing was kept. */ }
}
