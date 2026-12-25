import { isVideoFile, photoPipeline, prepareChatMedia } from "./media.js";
import { uiIcon } from "../ui-icons-more.js";
import { MAX_GROUP_PHOTOS, mediaGroupsEnabled, videoLength } from "./photo-groups.js";
import {
    MAX_MEDIA_AUTOMATIC_ATTEMPTS, chatTextSendIsRetryable, deliveringMediaRecords, listChatMediaOutbox,
    markChatMediaOutboxAttempt, patchChatMediaOutbox, putChatMediaOutbox, putChatTextOutbox, removeChatMediaOutbox,
} from "./outbox.js";
import { unsentPlace } from "./unsent.js";

// Choosing several photos and videos and sending them together (iPhone
// ChatComposerPhotoStrip + ChatPhotoGroupSend). Loaded only for accounts whose
// /config sends chat_photo_groups_enabled; ./photo-groups.js draws the block.
// `photos` are the things sent, in order; one with kind "video" is a video.
export const PHOTO_GROUP_RECORD = "chat_photo_group";
// Seconds without progress before a block says it is still going.
const STALLED_MS = 10_000;
// How long the strip says what it left out.
const NOTICE_MS = 8_000;
// The saved uploads' own limit (./outbox.js). A bigger block goes from memory.
const MAX_SAVED_BYTES = 120 * 1024 * 1024;
// A whole video of a full 15 s looks like the first clip of a longer one to
// released apps, so it is told as just short of that (ChatVideoClipGrouping).
const LONGEST_SEPARATE_MS = 14_899;

const isVideo = (photo) => photo.kind === "video";
const sizedPhoto = ({ file, thumbnail, url, clip, ...photo }) => ({ ...photo, size: file.size, thumbnail_size: thumbnail?.size || 0 });

/** A block is one saved upload: all of its photos' and videos' bytes in one, sizes beside them. */
export function packPhotos(photos) {
    return {
        file: new Blob(photos.flatMap((photo) => [photo.file, photo.thumbnail].filter(Boolean)), { type: "application/octet-stream" }),
        photos: photos.map(sizedPhoto),
    };
}

export function unpackPhotos(record) {
    let at = 0;
    const take = (size, type = "image/jpeg") => record.file.slice(at, at += size, type);
    return (record.photos || []).map((photo) => ({ ...photo, file: take(photo.size, photo.content_type), thumbnail: photo.thumbnail_size ? take(photo.thumbnail_size) : null }));
}

// Each video, and photos next to each other, for a server that doesn't take
// them as one message (iPhone ChatMediaSendPlan.separate).
function withRuns(photos) {
    let run = null;
    return photos.map((photo, index) => {
        if (isVideo(photo) || !index || isVideo(photos[index - 1])) run = crypto.randomUUID();
        return { ...photo, run_id: run };
    });
}

/** What a send is drawn as: one block, or its runs. Only what hasn't gone yet. */
function runsOf({ record, photos }) {
    const waiting = photos.filter((photo) => !photo.sent);
    if (record.together || !photos.some(isVideo)) return [{ id: record.photo_group_id, photos: waiting }];
    return [...new Set(waiting.map((photo) => photo.run_id))].map((id) => ({ id, photos: waiting.filter((photo) => photo.run_id === id) }));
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

    // ---- the photos and videos about to go ----------------------------------
    const slot = document.createElement("div");
    slot.className = "chat-group-strip hidden";
    slot.innerHTML = `<ul></ul><small aria-live="polite">Add a message or send it now</small>`;
    composer.prepend(slot);
    const list = slot.querySelector("ul"), line = slot.querySelector("small");
    let strip = null, noticeTimer = null;

    const active = () => Boolean(strip?.photos.length);
    const preparing = () => Boolean(strip?.photos.some((photo) => !photo.file));

    function tileOf(photo) {
        const tile = document.createElement("li"), picture = document.createElement("img");
        picture.decoding = "async";
        tile.innerHTML = `<span class="chat-strip-preparing" role="status" aria-label="Preparing ${photo.kind}…"></span><button type="button">${uiIcon("close")}</button>`;
        const button = tile.querySelector("button");
        button.addEventListener("click", () => remove(photo));
        return {
            tile,
            draw(position) {
                button.setAttribute("aria-label", `Remove ${photo.kind}, ${position}`);
                picture.alt = position;
                const spinner = tile.querySelector(".chat-strip-preparing");
                if (!photo.file || !spinner) return;
                spinner.remove();
                if (photo.url) { picture.src = photo.url; tile.prepend(picture); }
                if (isVideo(photo)) button.insertAdjacentHTML("beforebegin", `<span class="chat-strip-play" aria-hidden="true">${uiIcon("play")}</span>${photo.duration_ms ? `<span class="chat-strip-length" aria-hidden="true">${videoLength(photo.duration_ms)}</span>` : ""}`);
            },
        };
    }

    function drawStrip() {
        const photos = strip?.photos || [], said = strip?.notice || "";
        slot.classList.toggle("hidden", !photos.length && !said);
        line.textContent = said || "Add a message or send it now";
        line.classList.toggle("is-notice", Boolean(said));
        // Kept elements, so one becoming ready redraws only itself.
        for (const [index, photo] of photos.entries()) (photo.view ||= tileOf(photo)).draw(`${isVideo(photo) ? "Video" : "Photo"} ${index + 1} of ${photos.length}`);
        list.replaceChildren(...photos.map((photo) => photo.view.tile));
        button.disabled = preparing();
    }

    // What the last pick left out, and why. It shows even when nothing else is there.
    function say(target, text) {
        clearTimeout(noticeTimer);
        target.notice = text;
        if (text) noticeTimer = setTimeout(() => { if (strip === target) { target.notice = ""; drawStrip(); } }, NOTICE_MS);
    }

    function clear() {
        if (!strip) return;
        clearTimeout(noticeTimer);
        for (const photo of strip.photos) URL.revokeObjectURL(photo.url);
        strip = null;
        drawStrip();
    }

    function remove(photo) {
        if (!strip?.photos.includes(photo)) return;
        const next = photo.view.tile.nextElementSibling || photo.view.tile.previousElementSibling;
        strip.photos = strip.photos.filter((item) => item !== photo);
        URL.revokeObjectURL(photo.url);
        drawStrip();
        (next?.querySelector("button") || input).focus({ preventScroll: true });
    }

    // As one picked alone is prepared.
    async function prepare({ kind, source }) {
        if (kind === "video") {
            const made = await prepareChatMedia(source, { config: getConfig() });
            return { file: made.file, thumbnail: made.thumbnail || null, duration_ms: made.durationMs, ingest: made.ingest, content_type: made.contentType || made.file.type };
        }
        const pipeline = await photoPipeline();
        const made = await pipeline.preparePhotoFile(source, pipeline.chatPhotoProfile(getConfig()));
        return { file: made.file, thumbnail: made.preview || null, preview_hash: made.previewHash || null };
    }

    /** One at a time, in order, so at most one photo or video is open at once. */
    async function add(files) {
        const current = room.scope();
        if (!current()) return;
        if (!strip?.current()) clear();
        const target = strip ||= { current, photos: [], notice: "", work: Promise.resolve() };
        const picked = [...files].map((source) => ({ source, kind: isPicture(source) ? "photo" : isVideoFile(source) ? "video" : null })).filter((item) => item.kind);
        let failed = files.length - picked.length, tooLong = "";
        // `picked` keeps those there is no room for.
        const waiting = picked.splice(0, Math.max(0, MAX_GROUP_PHOTOS - target.photos.length));
        const live = () => strip === target && target.current();
        say(target, "");
        target.photos.push(...waiting);
        drawStrip();
        target.work = target.work.then(async () => {
            for (const photo of waiting) {
                if (!live()) break;
                if (!target.photos.includes(photo)) continue;
                let made = null, error = null;
                try { made = await prepare(photo); } catch (reason) { error = reason; }
                if (!live()) break;
                // Removed meanwhile.
                if (!target.photos.includes(photo)) continue;
                if (made) {
                    Object.assign(photo, made, { source: null });
                    if (photo.thumbnail || !isVideo(photo)) photo.url = URL.createObjectURL(photo.thumbnail || photo.file);
                } else {
                    failed += 1;
                    target.photos = target.photos.filter((item) => item !== photo);
                    // A video that is too long never takes another's place.
                    if (error?.tooLong) {
                        tooLong = ` ${error.message}`;
                        const next = target.photos.length < MAX_GROUP_PHOTOS && picked.shift();
                        if (next) { waiting.push(next); target.photos.push(next); }
                    }
                }
                drawStrip();
            }
            if (strip !== target) return;
            if (!target.current()) return clear();
            failed += picked.length;
            if (failed) say(target, notice(failed) + tooLong);
            drawStrip();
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
        for (const photo of photos) {
            if (photo.thumbnail || !isVideo(photo)) photo.url ||= URL.createObjectURL(photo.thumbnail || photo.file);
            if (isVideo(photo)) photo.clip = URL.createObjectURL(photo.file);
        }
        sends.set(record.photo_group_id, send);
        return send;
    }

    /** The send a row belongs to, by its block's id or its run's. */
    const sendOf = (id) => sends.get(id) || [...sends.values()].find((send) => send.photos.some((photo) => photo.run_id === id));

    const pendingId = (requestId) => `pending:${requestId}`;

    function messagesOf(send) {
        const { record, photos, state, stalled, base } = send;
        const shared = {
            chat_id: record.chat_id, sender_user_id: record.user_id, sender_first_name: getUser()?.first_name, status: "active",
            viewer_is_sender: true, created_at: new Date(record.sent_at).toISOString(), delivery_state: state, sending_since: send.since,
        };
        // One alone in its run is an ordinary photo or video (photo_count 1).
        const messages = runsOf(send).flatMap((run) => run.photos.map((photo, index) => ({
            ...shared, id: pendingId(photo.send_request_id), client_request_id: photo.send_request_id, room_sequence: base + photos.indexOf(photo) / 1000,
            ...(isVideo(photo) ? { kind: "video", video_url: photo.clip, video_thumbnail_url: photo.url || null, video_duration_ms: photo.duration_ms } : { kind: "photo", photo_image_url: photo.url }),
            body: null, preview_hash: photo.preview_hash, view_once: false,
            reply_to_message_id: photo === photos[0] ? record.reply_to_message_id : null, send_stalled: stalled,
            photo_group_id: run.id, photo_index: index, photo_count: run.photos.length,
        })));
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
            const arrived = new Set();
            for (const run of runsOf(send)) {
                const alone = run.photos.length === 1 && run.photos[0].send_request_id;
                if (messages.some((message) => !isPending(message) && (message.photo_group_id === run.id || (alone && message.client_request_id === alone)))) run.photos.forEach((photo) => arrived.add(pendingId(photo.send_request_id)));
            }
            if (messages.some((message) => arrived.has(message.id))) store.replaceMessages(chatId, messages.filter((message) => !arrived.has(message.id)), store.state.messagePageByChat.get(String(chatId)) || {});
            // Another page of the room is loaded now: go below it, or stay
            // where that read already put this block (withUnsent).
            const first = send.photos.findIndex((photo) => !photo.sent), firstId = first < 0 ? null : pendingId(send.photos[first].send_request_id);
            const placed = arrived.has(firstId) ? null : messages.find((message) => message.id === firstId);
            if (placed) send.base = placed.room_sequence - first / 1000;
            else if (send.base < Number(messages[0]?.room_sequence)) send.base = nextPlace(chatId);
            const missing = messagesOf(send).filter((message) => !have.has(message.id) && !arrived.has(message.id));
            if (missing.length) store.mergeMessages(chatId, missing);
        }
    }

    function finish(send) {
        clearTimeout(send.timer);
        sends.delete(send.record.photo_group_id);
        // A drawn picture keeps its pixels; the address only has to outlive the handover.
        setTimeout(() => { for (const photo of send.photos) { URL.revokeObjectURL(photo.url); URL.revokeObjectURL(photo.clip); } }, 60_000);
    }

    function progressed(send, value = null) {
        clearTimeout(send.timer);
        if (send.stalled) { send.stalled = false; show(send); }
        if (value !== null) for (const run of runsOf(send)) room.progress(run.id, value);
        send.timer = setTimeout(() => { if (send.state === "sending") { send.stalled = true; show(send); } }, STALLED_MS);
    }

    /** Part of a send that goes in parts is there: the rest waits below it. */
    async function partSent(send, messages) {
        const { record } = send, chatId = record.chat_id;
        record.together = false;
        await patchChatMediaOutbox(record.id, { together: false, photos: send.photos.map(sizedPhoto) }).catch(() => null);
        if (!send.account.current() || !store.messages(chatId).length) return;
        drop(send);
        store.mergeMessages(chatId, messages.map((message) => ({ ...message, delivery_state: "sent" })));
        send.base = nextPlace(chatId);
        show(send);
    }

    async function deliver(send) {
        const { record, account } = send, chatId = record.chat_id;
        if (send.state === "sending" || !account.current()) return false;
        send.state = "sending";
        send.since = Date.now();
        send.controller = new AbortController();
        deliveringMediaRecords.add(record.id);
        room.sending(chatId, 1);
        show(send);
        progressed(send);
        try {
            await send.saving;
            const { deliverPhotoGroup } = await import("../media-delivery.js");
            const sent = await deliverPhotoGroup(api, account.owner, { ...record, photos: send.photos }, {
                signal: send.controller.signal, onProgress: (value) => progressed(send, value), onSent: (messages) => partSent(send, messages),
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

    async function keepSaved({ record, photos }) {
        const packed = packPhotos(photos);
        return packed.file.size > MAX_SAVED_BYTES ? null : putChatMediaOutbox({ ...record, ...packed });
    }

    /** Send, with photos or videos in the strip. One left goes the ordinary way. */
    async function submit() {
        const draft = strip;
        if (!active() || preparing()) return;
        if (!draft.current()) return clear();
        const several = draft.photos.length > 1, mixed = draft.photos.some(isVideo);
        if (!several && !mixed) {
            const { file, thumbnail, preview_hash } = draft.photos[0];
            clear();
            return room.sendOne({ file, thumbnail, previewHash: preview_hash }, draft.current);
        }
        const account = session(), chatId = String(store.state.activeChatId);
        const picked = draft.photos.map(({ view, source, ...photo }) => ({
            ...photo, upload_request_id: crypto.randomUUID(), send_request_id: crypto.randomUUID(),
            ...(several && isVideo(photo) && !photo.ingest && { duration_ms: Math.min(photo.duration_ms, LONGEST_SEPARATE_MS) }),
        }));
        const photos = mixed ? withRuns(picked) : picked;
        const { body, replyId } = room.takeComposer();
        const groupId = crypto.randomUUID();
        const record = {
            id: `${account.owner}:chat-photos:${groupId}`, user_id: account.owner, kind: PHOTO_GROUP_RECORD, chat_id: chatId,
            photo_group_id: groupId, reply_to_message_id: replyId, sent_at: Date.now(),
            caption: body ? { body, client_request_id: crypto.randomUUID() } : null,
            ...(mixed && { together: several && mediaGroupsEnabled(getConfig()) }),
        };
        // The strip's pictures are already drawn: the block shows them at once.
        clearTimeout(noticeTimer);
        strip = null;
        drawStrip();
        const send = track(record, photos, account);
        // Kept on this device for a retry. Where that is full it still goes now.
        send.saving = keepSaved(send)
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
        const send = sendOf(groupId);
        return send ? deliver(send) : undefined;
    }

    async function discard(groupId) {
        const send = sendOf(groupId);
        if (!send || send.state === "sending") return;
        // One of several that go separately: the others stay.
        const others = groupId === send.record.photo_group_id ? [] : send.photos.filter((photo) => photo.run_id !== groupId);
        if (others.some((photo) => !photo.sent)) {
            drop(send);
            send.photos = others;
            show(send);
            return void await keepSaved(send).catch(() => null);
        }
        settled.add(send.record.photo_group_id);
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
