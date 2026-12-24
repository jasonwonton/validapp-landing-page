// What a chat holds that hasn't been sent yet.

/**
 * The bubble of a saved photo, video, voice note or Memento (its outbox
 * record). A block of photos has a bubble for each photo, which
 * ./photo-group-send.js looks after: this names the block and none of them.
 */
export const pendingMediaId = (record) => record.kind === "memento" ? `pending:memento:${record.request_id}`
    : record.kind === "chat_photo_group" ? `pending:photos:${record.photo_group_id}` : `pending:${record.send_request_id}`;

// The sign-out sheet is up (settings/sign-out-sheet.js): it lists what hasn't
// gone out, so a send the server refuses stays saved as "didn't send", as on
// iPhone, instead of going without a word.
let keepsRefused = false;
export const keepRefusedSends = (on) => { keepsRefused = on; };
export const refusedSendsStay = () => keepsRefused;

const isUnsent = (message) => String(message?.id || "").startsWith("pending:");

/** The newest sequence the server gave this room. An unsent bubble's own is only its place on screen. */
export const latestSequence = (messages) => messages.reduce((latest, message) => isUnsent(message) ? latest : Math.max(latest, Number(message.room_sequence) || 0), 0);

/** Where the next unsent bubble goes: after every other one, and before the server's next message. */
export const unsentPlace = (messages) => messages.reduce((place, message) => isUnsent(message) ? Math.max(place, message.room_sequence + 0.001) : place, latestSequence(messages) + 0.5);

/**
 * A page of the room read again, plus this viewer's own unsent bubbles, which
 * no page can have. One the server has by now is left out: by its request id,
 * or for a camera Memento (no id on its bubble) by its day.
 */
export function withUnsent(items, current, viewer) {
    const own = (message) => String(message.sender_user_id) === String(viewer);
    const sent = new Set(items.map((message) => message.client_request_id && String(message.client_request_id)));
    const mementoDays = new Set(items.filter((message) => message.kind === "memento" && own(message)).map((message) => message.memento_ledger_date));
    const rows = [...items];
    const first = items.reduce((lowest, message) => Math.min(lowest, Number(message.room_sequence)), Infinity);
    for (const message of current) {
        if (!isUnsent(message) || !own(message) || !["sending", "failed"].includes(message.delivery_state)) continue;
        if (message.client_request_id ? sent.has(message.client_request_id) : mementoDays.has(message.memento_ledger_date)) continue;
        // From before this page: it goes below what is loaded now.
        rows.push(message.room_sequence > first ? message : { ...message, room_sequence: unsentPlace(rows) });
    }
    return rows;
}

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
