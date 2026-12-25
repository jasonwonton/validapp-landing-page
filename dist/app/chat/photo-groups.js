import { mergedStickers } from "./sticker-reactions.js";
import { escapeChatHTML, safeMediaURL } from "./models.js";
import { mediaImageMarkup } from "../media-url.js";
import { thumbHashDataURL } from "./thumbhash.js";
import { uiIcon } from "../ui-icons-more.js";

// Photos sent together (ChatPhotoGroup on iPhone): 2 to 8 photo messages that
// share photo_group_id. The room draws them as one block and acts on them as
// one message. Everything here only reads messages; picking and sending live
// in ./photo-group-send.js, which loads on first use.
export const MAX_GROUP_PHOTOS = 8;
const MAX_TILES = 4;

/** Whether this account may send photos together (/config, live per account). */
export const photoGroupsEnabled = (config) => config?.chat_photo_groups_enabled === true;

const inGroup = (message) => ["photo", "tombstone"].includes(message?.kind) && message.photo_group_id && Number(message.photo_count) > 1;
const byIndex = (left, right) => Number(left.photo_index || 0) - Number(right.photo_index || 0);

// One send state for the block: failed when any photo failed, sending while
// any is still going.
function deliveryOf(photos) {
    return photos.find((photo) => photo.delivery_state === "failed")
        || photos.find((photo) => photo.delivery_state === "sending") || photos[0];
}

function blockRow(groupId, photos) {
    const first = photos[0];
    const row = {
        ...first, group_photos: photos, row_key: `photos:${groupId}`,
        last_sequence: Math.max(...photos.map((photo) => Number(photo.room_sequence) || 0)),
    };
    // Unsend and a moderator's removal take the whole block: one line for it.
    const removed = photos.find((photo) => photo.kind === "tombstone" || photo.status !== "active");
    if (removed) return { ...row, kind: "tombstone", status: removed.status, group_photos: null, removed_photos: photos };
    const { delivery_state, error_message } = deliveryOf(photos);
    return Object.assign(row, { delivery_state, error_message });
}

const rowsOf = new WeakMap();

/**
 * The room's rows: every message, with each block collapsed into its first
 * photo. A block whose other photos have left is an ordinary photo again.
 * The store hands out a new array for each change, so one read is one pass.
 */
export function roomRows(messages) {
    const known = rowsOf.get(messages);
    if (known) return known;
    const groups = new Map();
    for (const message of messages) {
        if (!inGroup(message)) continue;
        const photos = groups.get(message.photo_group_id);
        if (photos) photos.push(message); else groups.set(message.photo_group_id, [message]);
    }
    let rows = messages;
    if ([...groups.values()].some((photos) => photos.length > 1)) {
        rows = [];
        for (const message of messages) {
            const photos = inGroup(message) ? groups.get(message.photo_group_id) : null;
            if (!photos || photos.length < 2) { rows.push(message); continue; }
            // The block stands where its first loaded message does.
            if (photos[0] === message) rows.push(blockRow(message.photo_group_id, [...photos].sort(byIndex)));
        }
    }
    rowsOf.set(messages, rows);
    return rows;
}

/** The key its row has in the timeline; a block keeps one from sending to sent. */
export const rowKey = (row) => row.row_key || row.id;

/** The room sequence a row is read through: a block's last photo. */
export const rowSequence = (row) => Number(row.last_sequence ?? row.room_sequence);

/** The row that draws a message, found by its key, its id or any photo's id. */
export function rowFor(messages, id) {
    const wanted = String(id ?? "");
    if (!wanted) return null;
    return roomRows(messages).find((row) => rowKey(row) === wanted || String(row.id) === wanted
        || (row.group_photos || row.removed_photos)?.some((photo) => String(photo.id) === wanted)) || null;
}

/** Every loaded photo an action on this message covers, or just the message. */
export function groupOf(messages, id) {
    const message = messages.find((item) => item.id === id);
    if (!message) return [];
    if (!inGroup(message)) return [message];
    return messages.filter((item) => item.photo_group_id === message.photo_group_id).sort(byIndex);
}

/** The photo a reaction goes on: one the viewer already reacted to, else the first. */
export const reactionTarget = (photos) => photos.find((photo) => photo.current_user_reaction) || photos[0];

const reactionTotal = (photo) => Number(photo.reaction_count || Object.values(photo.reaction_summary || {}).reduce((sum, count) => sum + Number(count || 0), 0));

/** The photo whose reactors "who reacted" lists. */
export const reactedPhoto = (photos) => photos.find((photo) => reactionTotal(photo) > 0) || photos[0];

/** The row with its reactions as drawn: a block shows every photo's together. */
export function displayRow(row, display) {
    if (!row.group_photos) return display(row);
    const photos = row.group_photos.map(display);
    const reaction_summary = {};
    for (const photo of photos) for (const [type, count] of Object.entries(photo.reaction_summary || {})) {
        reaction_summary[type] = (reaction_summary[type] || 0) + Number(count || 0);
    }
    return {
        ...row, group_photos: photos, reaction_summary,
        reaction_count: photos.reduce((sum, photo) => sum + reactionTotal(photo), 0),
        current_user_reaction: reactionTarget(photos).current_user_reaction ?? null,
        reaction_stickers: mergedStickers(photos, reactionTarget(photos)),
    };
}

// ChatPhotoBlockView: the size comes from the count alone, so the row's height
// is final before any photo loads (./styles.css, .chat-group-block).
export function groupMarkup(row, api) {
    const photos = row.group_photos;
    const more = Math.max(0, photos.length - MAX_TILES);
    const tiles = photos.slice(0, MAX_TILES).map((photo, index) => {
        const id = escapeChatHTML(photo.id);
        const full = safeMediaURL(photo.photo_image_url, api);
        const preview = safeMediaURL(photo.photo_thumbnail_url, api);
        const hash = thumbHashDataURL(photo.preview_hash);
        // The key outlives the pending id, so a photo already drawn from this
        // device stays as it is when the server answers.
        const image = full || preview ? mediaImageMarkup(preview && full && preview !== full ? [preview, full] : [preview || full], {
            alt: "", className: "chat-media-image", attributes: `data-message-media="${id}" data-media-key="${escapeChatHTML(`${row.row_key}:${photo.photo_index}`)}"`,
        }) : "";
        const label = more && index === MAX_TILES - 1 ? `<span class="chat-group-more" aria-hidden="true">+${more}</span>` : "";
        return `<button class="chat-group-tile" type="button" data-open-chat-media-message="${id}" aria-label="Photo ${index + 1} of ${photos.length}" aria-description="Opens this photo full screen">${hash ? `<img class="chat-media-hash" src="${escapeChatHTML(hash)}" alt="" aria-hidden="true" decoding="async">` : ""}${image}${label}</button>`;
    });
    return `<div class="chat-group-block tiles-${tiles.length}">${tiles.join("")}</div>`;
}

/**
 * The line under a block of the viewer's own that is not sent yet. Like the
 * iPhone, a send in flight looks sent; only one that has stopped moving for a
 * while says so (./photo-group-send.js). Its real progress is there for
 * assistive technology.
 */
export function groupStatusMarkup(row) {
    const group = escapeChatHTML(row.photo_group_id);
    if (row.delivery_state === "sending") {
        return `<small class="chat-group-status" data-group-progress="${group}" role="progressbar" aria-label="Sending photo…" aria-valuemin="0" aria-valuemax="100">${row.send_stalled ? "Still sending photo…" : ""}</small>`;
    }
    if (row.delivery_state !== "failed") return "";
    return `<div class="chat-send-failure"><button class="chat-retry" type="button" data-retry-photo-group="${group}" aria-label="Not sent. Tap to retry">${uiIcon("alert-circle-filled")}Not sent · Tap to retry</button><button class="chat-discard" type="button" data-discard-photo-group="${group}" aria-label="Remove unsent media">Delete</button></div>`;
}
