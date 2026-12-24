// Save to Photos in the chat viewer (iOS ChatPhotoExport, ChatVideoExport and
// ChatPhotoNoticeOutbox), loaded on the first tap. Only a copy that was saved
// tells the chat, and that notice is kept until the server has it.
import { extensionFor, mediaBlob, saveFiles, withCaptions } from "../media-save.js";
import { safeMediaURL } from "./models.js";

export const NOTICES_KEY = "valid:chat-save-notices";

function readNotices(storage) {
    try { return JSON.parse(storage.getItem(NOTICES_KEY)) || []; } catch (_) { return []; }
}

function writeNotices(storage, notices) {
    try {
        if (notices.length) storage.setItem(NOTICES_KEY, JSON.stringify(notices));
        else storage.removeItem(NOTICES_KEY);
    } catch (_) { /* Storage is full or off: the notice was still sent once. */ }
}

let sending = null;
/** Sends this account's waiting notices. A refusal drops its notice; anything else waits for the next try. */
export function sendNotices({ api, storage = localStorage }) {
    const owner = String(api.user?.id || "");
    return sending ||= (async () => {
        for (const notice of readNotices(storage).filter((entry) => entry.owner === owner)) {
            if (String(api.user?.id || "") !== owner) return;
            try {
                await api.recordChatCapture(owner, notice.chatId, {
                    capture_kind: notice.kind, target_message_id: notice.messageId, client_request_id: notice.requestId,
                });
            } catch (error) {
                const refused = error?.status >= 400 && error.status < 500 && ![401, 408, 429].includes(error.status);
                if (!refused) return;
            }
            writeNotices(storage, readNotices(storage).filter((entry) => entry.requestId !== notice.requestId));
        }
    })().finally(() => { sending = null; });
}

/**
 * Saves one kept photo or video. False when the person closed the share sheet;
 * throws when it failed. `find` gives the message as it is now; `refresh` gets
 * it a new link, for one that ran out while the viewer stood open.
 */
export async function saveToPhone({ api, find, refresh, storage = localStorage }) {
    const owner = String(api.user.id), message = find(), video = message.kind === "video";
    const read = ({ video_url, photo_image_url }) => mediaBlob(safeMediaURL(video ? video_url : photo_image_url, api));
    const blob = await read(message).catch(async (error) => {
        if (error?.status !== 403 || !await refresh()) throw error;
        return read(find());
    });
    const type = blob.type || (video ? "video/mp4" : "image/jpeg");
    let file = new File([blob], `valid-${String(message.created_at || "").slice(0, 10) || "chat"}.${extensionFor(type)}`, { type });
    const overlay = message.media_text_overlay;
    if (!video && overlay?.text) file = await withCaptions(file, overlay.overlays || [overlay]);
    try {
        if (!await saveFiles([file], { video })) return false;
    } catch (error) {
        if (error?.name === "AbortError") return false;
        throw error;
    }
    // Your own video says nothing; a photo always does, as on the iPhone.
    if (!video || String(message.sender_user_id) !== owner) {
        writeNotices(storage, [...readNotices(storage), {
            owner, chatId: message.chat_id, messageId: message.id, requestId: crypto.randomUUID(), kind: video ? "video_save" : "photo_save",
        }]);
        void sendNotices({ api, storage });
    }
    return true;
}
