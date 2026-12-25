import { photoPipeline } from "./media.js";
import { uiIcon } from "../ui-icons-more.js";
import { MAX_GROUP_PHOTOS } from "./photo-groups.js";
import {
    MAX_MEDIA_AUTOMATIC_ATTEMPTS, chatTextSendIsRetryable, deliveringMediaRecords, listChatMediaOutbox,
    markChatMediaOutboxAttempt, patchChatMediaOutbox, putChatMediaOutbox, putChatTextOutbox, removeChatMediaOutbox,
} from "./outbox.js";
import { unsentPlace } from "./unsent.js";

// Choosing several photos and sending them as one block (iPhone
// ChatComposerPhotoStrip + ChatPhotoGroupSend). Loaded only for accounts whose
// /config sends chat_photo_groups_enabled; ./photo-groups.js draws the block.
export const PHOTO_GROUP_RECORD = "chat_photo_group";
// Seconds without progress before a block says it is still going.
const STALLED_MS = 10_000;

const sizedPhoto = ({ file, thumbnail, url, ...photo }) => ({ ...photo, size: file.size, thumbnail_size: thumbnail?.size || 0 });

/** A block is one saved upload: all of its photos' bytes in one, sizes beside them. */
export function packPhotos(photos) {
    return {
        file: new Blob(photos.flatMap((photo) => [photo.file, photo.thumbnail].filter(Boolean)), { type: "application/octet-stream" }),
        photos: photos.map(sizedPhoto),
    };
}

export function unpackPhotos(record) {
    let at = 0;
    const take = (size) => record.file.slice(at, at += size, "image/jpeg");
    return (record.photos || []).map((photo) => ({ ...photo, file: take(photo.size), thumbnail: photo.thumbnail_size ? take(photo.thumbnail_size) : null }));
}

const notice = (failed) => (failed === 1 ? "1 couldn't be added." : `${failed} couldn't be added.`);
const isPicture = (file) => String(file?.type || "").startsWith("image/") || (!file?.type && /\.(hei[cf]|jpe?g|png|webp)$/i.test(file?.name || ""));

/**
 * `room` is the chat room this belongs to: scope() returns a check for "still
 * this account, this visit, this open room"; the rest draw and refresh it.
 */
export function createPhotoGroups({ api, store, userId, getUser, getConfig, composer, room, showToast }) {
    const input = composer.querySelector("textarea");
    const button = composer.querySelector(".chat-send-button");

    // ---- the photos about to go ---------------------------------------------
    const slot = document.createElement("div");
    slot.className = "chat-group-strip hidden";
    slot.innerHTML = `<ul></ul><small>Add a message or send it now</small>`;
    composer.prepend(slot);
    const list = slot.querySelector("ul");
    let strip = null;

    const active = () => Boolean(strip && (strip.photos.length || strip.preparing));

    function drawStrip() {
        const shown = active();
        slot.classList.toggle("hidden", !shown);
        if (!shown) { list.replaceChildren(); button.disabled = false; return; }
        const count = strip.photos.length + strip.preparing;
        // Kept elements, so a photo becoming ready redraws only itself.
        const tiles = strip.photos.map((photo, index) => {
            if (!photo.tile) {
                photo.tile = document.createElement("li");
                photo.tile.innerHTML = `<img alt="" decoding="async"><button type="button">${uiIcon("close")}</button>`;
                photo.tile.querySelector("img").src = photo.url;
                photo.tile.querySelector("button").addEventListener("click", () => remove(photo));
            }
            photo.tile.querySelector("img").alt = `Photo ${index + 1} of ${count}`;
            photo.tile.querySelector("button").setAttribute("aria-label", `Remove photo, Photo ${index + 1} of ${count}`);
            return photo.tile;
        });
        for (let index = 0; index < strip.preparing; index++) {
            const tile = document.createElement("li");
            tile.className = "is-preparing";
            tile.innerHTML = `<span role="status" aria-label="Preparing photo…"></span>`;
            tiles.push(tile);
        }
        list.replaceChildren(...tiles);
        button.disabled = strip.preparing > 0;
    }

    function clear() {
        if (!strip) return;
        for (const photo of strip.photos) URL.revokeObjectURL(photo.url);
        strip = null;
        drawStrip();
    }

    function remove(photo) {
        if (!strip?.photos.includes(photo)) return;
        const next = photo.tile.nextElementSibling || photo.tile.previousElementSibling;
        strip.photos = strip.photos.filter((item) => item !== photo);
        URL.revokeObjectURL(photo.url);
        drawStrip();
        (next?.querySelector("button") || input).focus({ preventScroll: true });
    }

    /** One at a time, in order, so at most one photo is open at once. */
    async function add(files) {
        const current = room.scope();
        if (!current()) return;
        if (!strip?.current()) clear();
        const target = strip ||= { current, photos: [], preparing: 0, work: Promise.resolve() };
        const pictures = [...files].filter(isPicture);
        const accepted = pictures.slice(0, Math.max(0, MAX_GROUP_PHOTOS - target.photos.length - target.preparing));
        let failed = files.length - accepted.length;
        const live = () => strip === target && target.current();
        target.preparing += accepted.length;
        drawStrip();
        target.work = target.work.then(async () => {
            for (const source of accepted) {
                if (!live()) break;
                let photo = null;
                try {
                    const pipeline = await photoPipeline();
                    const made = await pipeline.preparePhotoFile(source, pipeline.chatPhotoProfile(getConfig()));
                    photo = { file: made.file, thumbnail: made.preview || null, preview_hash: made.previewHash || null };
                } catch { failed += 1; }
                if (!live()) break;
                target.preparing -= 1;
                if (photo) target.photos.push({ ...photo, url: URL.createObjectURL(photo.thumbnail || photo.file) });
                drawStrip();
            }
            if (strip !== target) return;
            if (!target.current()) return clear();
            if (failed) showToast?.(notice(failed));
            if (!active()) clear();
        });
        await target.work;
    }

    // ---- blocks on their way ------------------------------------------------
    // By photo_group_id, for this account's session only.
    const sends = new Map();
    // Sent or deleted: a retry or restore still holding its record leaves it be.
    const settled = new Set();

    function session() {
        const owner = String(userId() || ""), revision = api.sessionRevision;
        return { owner, current: () => Boolean(owner) && String(userId() || "") === owner && api.sessionRevision === revision };
    }

    // Below everything the room has, until the server gives it its place.
    const nextPlace = (chatId) => unsentPlace(store.messages(chatId));

    function track(record, photos, account) {
        const send = { record, photos, account, state: "failed", stalled: false, timer: null, controller: null, base: nextPlace(record.chat_id) };
        for (const photo of photos) photo.url ||= URL.createObjectURL(photo.thumbnail || photo.file);
        sends.set(record.photo_group_id, send);
        return send;
    }

    const pendingId = (requestId) => `pending:${requestId}`;

    function messagesOf({ record, photos, state, stalled, base }) {
        const shared = {
            chat_id: record.chat_id, sender_user_id: record.user_id, sender_first_name: getUser()?.first_name, status: "active",
            viewer_is_sender: true, created_at: new Date(record.sent_at).toISOString(), delivery_state: state,
        };
        const messages = photos.map((photo, index) => ({
            ...shared, id: pendingId(photo.send_request_id), client_request_id: photo.send_request_id, room_sequence: base + index / 1000,
            kind: "photo", body: null, photo_image_url: photo.url, preview_hash: photo.preview_hash, view_once: false,
            reply_to_message_id: index ? null : record.reply_to_message_id, send_stalled: stalled,
            photo_group_id: record.photo_group_id, photo_index: index, photo_count: photos.length,
        }));
        // The words typed with the photos go after them, as their own message.
        if (record.caption) messages.push({
            ...shared, id: pendingId(record.caption.client_request_id), client_request_id: record.caption.client_request_id,
            room_sequence: base + photos.length / 1000, kind: "text", body: record.caption.body, follows_group: record.photo_group_id,
        });
        return messages;
    }

    const pendingIds = (send) => new Set([...send.photos.map((photo) => photo.send_request_id), send.record.caption?.client_request_id].filter(Boolean).map(pendingId));
    const isPending = (message) => String(message.id).startsWith("pending:");

    function drop(send) {
        const chatId = send.record.chat_id, ids = pendingIds(send);
        const kept = store.messages(chatId).filter((message) => !ids.has(message.id));
        if (kept.length !== store.messages(chatId).length) store.replaceMessages(chatId, kept, store.state.messagePageByChat.get(String(chatId)) || {});
    }

    /** Puts a block's current state in the room. A closed room gets it from keep(). */
    function show(send) {
        drop(send);
        if (store.state.activeChatId !== send.record.chat_id) return;
        store.mergeMessages(send.record.chat_id, messagesOf(send));
        room.render();
    }

    /**
     * Before each draw: a page read again (a resync, reopening the room) must
     * not lose a block still on its way, and the server's own photos, which can
     * arrive before its answer to the send, replace this device's.
     */
    function keep(chatId) {
        for (const send of sends.values()) {
            if (send.record.chat_id !== String(chatId) || !send.account.current()) continue;
            const messages = store.messages(chatId), have = new Set(messages.map((message) => message.id));
            const mine = messages.filter((message) => message.photo_group_id === send.record.photo_group_id);
            const arrived = mine.some((message) => !isPending(message));
            if (arrived && mine.some(isPending)) store.replaceMessages(chatId, messages.filter((message) => !mine.includes(message) || !isPending(message)), store.state.messagePageByChat.get(String(chatId)) || {});
            // Another page of the room is loaded now: go below it, or stay
            // where that read already put this block (withUnsent).
            const placed = arrived ? null : mine.find((message) => message.photo_index === 0);
            if (placed) send.base = placed.room_sequence;
            else if (send.base < Number(messages[0]?.room_sequence)) send.base = nextPlace(chatId);
            const missing = messagesOf(send).filter((message) => !have.has(message.id) && !(arrived && message.kind === "photo"));
            if (missing.length) store.mergeMessages(chatId, missing);
        }
    }

    function finish(send) {
        clearTimeout(send.timer);
        sends.delete(send.record.photo_group_id);
        // A drawn picture keeps its pixels; the address only has to outlive the handover.
        setTimeout(() => { for (const photo of send.photos) URL.revokeObjectURL(photo.url); }, 60_000);
    }

    function progressed(send, value = null) {
        clearTimeout(send.timer);
        if (send.stalled) { send.stalled = false; show(send); }
        if (value !== null) room.progress(send.record.photo_group_id, value);
        send.timer = setTimeout(() => { if (send.state === "sending") { send.stalled = true; show(send); } }, STALLED_MS);
    }

    async function deliver(send) {
        const { record, account } = send, chatId = record.chat_id;
        if (send.state === "sending" || !account.current()) return false;
        send.state = "sending";
        send.controller = new AbortController();
        deliveringMediaRecords.add(record.id);
        room.sending(chatId, 1);
        show(send);
        progressed(send);
        try {
            await send.saving;
            const { deliverPhotoGroup } = await import("../media-delivery.js");
            const sent = await deliverPhotoGroup(api, account.owner, { ...record, photos: send.photos }, {
                signal: send.controller.signal, onProgress: (value) => progressed(send, value),
                save: () => patchChatMediaOutbox(record.id, { photos: send.photos.map(sizedPhoto) }).catch(() => null),
            });
            // Saved as a text of its own before the block's record goes, so a
            // closed app still sends it.
            const caption = record.caption && {
                id: record.caption.client_request_id,
                saved: Boolean(await putChatTextOutbox({
                    userId: account.owner, chatId, clientRequestId: record.caption.client_request_id, body: record.caption.body, phoneNumberConfirmed: false,
                }).catch(() => null)),
            };
            settled.add(record.photo_group_id);
            await removeChatMediaOutbox(record.id).catch(() => null);
            finish(send);
            if (!account.current()) return true;
            if (store.messages(chatId).length) {
                const words = messagesOf(send).filter((message) => message.kind === "text").map((message) => ({ ...message, delivery_state: "sending", follows_group: null }));
                drop(send);
                store.mergeMessages(chatId, [...sent.map((message) => ({ ...message, delivery_state: "sent" })), ...words]);
            }
            await room.sent(chatId, caption);
            return true;
        } catch (error) {
            clearTimeout(send.timer);
            send.state = "failed";
            send.stalled = false;
            // Not before the server's own Retry-After (429).
            if (chatTextSendIsRetryable(error)) await markChatMediaOutboxAttempt(record.id, Date.now() + (error.retryAfterSeconds || 0) * 1000).catch(() => null);
            // The server said no: only the person's own tap tries it again.
            else await patchChatMediaOutbox(record.id, { attempts: MAX_MEDIA_AUTOMATIC_ATTEMPTS }).catch(() => null);
            if (account.current() && sends.get(record.photo_group_id) === send) { show(send); room.failed(chatId); }
            return false;
        } finally {
            deliveringMediaRecords.delete(record.id);
            room.sending(chatId, -1);
        }
    }

    /** Send, with photos in the strip. One photo left goes the ordinary way. */
    async function submit() {
        const draft = strip;
        if (!draft || draft.preparing || !draft.photos.length) return;
        if (!draft.current()) return clear();
        if (draft.photos.length === 1) {
            const { file, thumbnail, preview_hash } = draft.photos[0];
            clear();
            return room.sendOne({ file, thumbnail, previewHash: preview_hash }, draft.current);
        }
        const account = session(), chatId = String(store.state.activeChatId);
        const photos = draft.photos.map(({ tile, ...photo }) => ({ ...photo, upload_request_id: crypto.randomUUID(), send_request_id: crypto.randomUUID() }));
        const { body, replyId } = room.takeComposer();
        const groupId = crypto.randomUUID();
        const record = {
            id: `${account.owner}:chat-photos:${groupId}`, user_id: account.owner, kind: PHOTO_GROUP_RECORD, chat_id: chatId,
            photo_group_id: groupId, reply_to_message_id: replyId, sent_at: Date.now(),
            caption: body ? { body, client_request_id: crypto.randomUUID() } : null,
        };
        // The strip's pictures are already drawn: the block shows them at once.
        strip = null;
        drawStrip();
        const send = track(record, photos, account);
        const packed = packPhotos(photos);
        // Kept on this device for a retry. Where that is full it still goes now.
        send.saving = putChatMediaOutbox({ ...record, ...packed })
            .then(() => (account.current() ? null : removeChatMediaOutbox(record.id))).catch(() => null);
        const delivery = deliver(send);
        room.queued(chatId);
        await delivery;
    }

    /** Blocks this account could not send before the app closed, back in their room. */
    async function restore(chatId) {
        const account = session();
        const records = await listChatMediaOutbox(account.owner).catch(() => []);
        if (!account.current()) return;
        for (const record of records) {
            if (record.kind !== PHOTO_GROUP_RECORD || record.chat_id !== String(chatId) || sends.has(record.photo_group_id) || settled.has(record.photo_group_id)) continue;
            show(track(record, unpackPhotos(record), account));
        }
    }

    /** The outbox's own retry (back online, the next attempt is due). */
    async function resume(record) {
        // Listed for the last account, reached after this one signed in.
        if (String(record.user_id) !== String(userId()) || settled.has(record.photo_group_id)) return;
        const send = sends.get(record.photo_group_id) || track(record, unpackPhotos(record), session());
        return deliver(send);
    }

    function retry(groupId) {
        const send = sends.get(groupId);
        return send ? deliver(send) : undefined;
    }

    async function discard(groupId) {
        const send = sends.get(groupId);
        if (!send || send.state === "sending") return;
        settled.add(groupId);
        finish(send);
        drop(send);
        room.render();
        // The words were never sent: they go back to be sent or changed.
        if (send.record.caption) room.returnText(send.record.chat_id, send.record.caption.body);
        await removeChatMediaOutbox(send.record.id).catch(() => null);
    }

    /** Another account, or signed out: nothing of the last one stays or goes on. */
    function reset() {
        clear();
        for (const send of [...sends.values()]) { send.controller?.abort(); finish(send); }
    }

    return {
        add, active, clear, submit, keep, restore, resume, retry, discard, reset,
        revalidate: () => { if (strip && !strip.current()) clear(); },
        hasFailed: (chatId) => [...sends.values()].some((send) => send.state === "failed" && send.record.chat_id === String(chatId) && send.account.current()),
    };
}
