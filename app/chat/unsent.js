// What a chat holds that hasn't been sent yet.

/** The bubble of a saved photo, video, voice note or Memento (its outbox record). */
export const pendingMediaId = (record) => record.kind === "memento" ? `pending:memento:${record.request_id}` : `pending:${record.send_request_id}`;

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
