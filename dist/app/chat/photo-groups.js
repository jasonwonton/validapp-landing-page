import { mergedStickers } from "./sticker-reactions.js";
import { escapeChatHTML, safeMediaURL, videoPlaybackState } from "./models.js";
import { mediaImageMarkup } from "../media-url.js";
import { thumbHashDataURL } from "./thumbhash.js";
import { uiIcon } from "../ui-icons-more.js";

// Photos and videos sent together (ChatPhotoGroup on iPhone): 2 to 8 of them
// that share photo_group_id, each its own message. A video over 15 seconds is
// several, its clips, which share one photo_index. The room draws them as one
// block and acts on them as one message. Everything here only reads messages;
// picking and sending live in ./photo-group-send.js, which loads on first use.
export const MAX_GROUP_PHOTOS = 8;
const MAX_TILES = 4;

/** Whether this account may send photos together (/config, live per account). */
export const photoGroupsEnabled = (config) => config?.chat_photo_groups_enabled === true;

/** Whether videos may go in it too, as one message with the photos. */
export const mediaGroupsEnabled = (config) => config?.chat_media_groups_enabled === true;

const inGroup = (message) => ["photo", "video", "tombstone"].includes(message?.kind) && message.photo_group_id && Number(message.photo_count) > 1;
const byIndex = (left, right) => Number(left.photo_index || 0) - Number(right.photo_index || 0) || Number(left.clip_index || 0) - Number(right.clip_index || 0);

/** "0:15" (ChatVideoBubble.durationText): the length on a video's tile. */
export function videoLength(milliseconds) {
    const seconds = Math.max(1, Math.ceil(Number(milliseconds) / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// Each photo and video once: a long video as its first clip, with the whole
// length, and not ready to play until every clip is.
function itemsOf(messages) {
    const items = [];
    for (const message of messages) {
        const last = items.at(-1);
        if (message.kind === "video" && last?.[0].kind === "video" && last[0].photo_index === message.photo_index) last.push(message);
        else items.push([message]);
    }
    return items.map((clips) => {
        if (clips.length < 2) return clips[0];
        const waiting = clips.find((clip) => videoPlaybackState(clip) !== "ready");
        return {
            ...clips[0], ...(waiting && { video_url: null, video_state: waiting.video_state }),
            video_duration_ms: clips.reduce((sum, clip) => sum + Math.max(0, Number(clip.video_duration_ms) || 0), 0),
        };
    });
}

// One send state for the block: failed when any part failed, sending while
// any is still going.
function deliveryOf(photos) {
    return photos.find((photo) => photo.delivery_state === "failed")
        || photos.find((photo) => photo.delivery_state === "sending") || photos[0];
}

// group_photos is every message of the block, which reads, reactions and saves
// go by; group_items is what it draws.
function blockRow(groupId, photos, items) {
    const row = {
        ...items[0], group_photos: photos, group_items: items, row_key: `photos:${groupId}`,
        last_sequence: Math.max(...photos.map((photo) => Number(photo.room_sequence) || 0)),
    };
    // Unsend and a moderator's removal take the whole block: one line for it.
    const removed = photos.find((photo) => photo.kind === "tombstone" || photo.status !== "active");
    if (removed) return { ...row, kind: "tombstone", status: removed.status, group_photos: null, group_items: null, removed_photos: photos };
    const { delivery_state, error_message } = deliveryOf(photos);
    return Object.assign(row, { delivery_state, error_message });
}

const rowsOf = new WeakMap();

/**
 * The room's rows: every message, with each block collapsed into its first
 * photo or video. One whose others have left is an ordinary message again.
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
    const blocks = new Map();
    for (const [groupId, photos] of groups) {
        const sorted = [...photos].sort(byIndex), items = itemsOf(sorted);
        if (items.length > 1) blocks.set(groupId, { first: photos[0], row: blockRow(groupId, sorted, items) });
    }
    if (blocks.size) {
        rows = [];
        for (const message of messages) {
            const block = inGroup(message) ? blocks.get(message.photo_group_id) : null;
            // The block stands where its first loaded message does.
            if (!block) rows.push(message);
            else if (block.first === message) rows.push(block.row);
        }
    }
    rowsOf.set(messages, rows);
    return rows;
}

/** The key its row has in the timeline; a block keeps one from sending to sent. */
export const rowKey = (row) => row.row_key || row.id;

/** The room sequence a row is read through: a block's last message. */
export const rowSequence = (row) => Number(row.last_sequence ?? row.room_sequence);

/** The row that draws a message, found by its key, its id or the id of any in its block. */
export function rowFor(messages, id) {
    const wanted = String(id ?? "");
    if (!wanted) return null;
    return roomRows(messages).find((row) => rowKey(row) === wanted || String(row.id) === wanted
        || (row.group_photos || row.removed_photos)?.some((photo) => String(photo.id) === wanted)) || null;
}

/** Every loaded message an action on this one covers, or just itself. */
export function groupOf(messages, id) {
    const message = messages.find((item) => item.id === id);
    if (!message) return [];
    if (!inGroup(message)) return [message];
    return messages.filter((item) => item.photo_group_id === message.photo_group_id).sort(byIndex);
}

/** Whether a message is a block's video, which the viewer pages to like a photo: a long one by its first clip. */
export const isGroupVideo = (message) => message?.kind === "video" && Boolean(inGroup(message)) && !(Number(message.clip_index) > 0);

/** What opening a message plays: a block's long video clip by clip, anything else as it is. */
export function clipsOf(messages, id) {
    const message = messages.find((item) => item.id === id);
    if (!isGroupVideo(message)) return message ? [message] : [];
    return groupOf(messages, id).filter((item) => item.kind === "video" && item.photo_index === message.photo_index);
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

// The marks on a video's tile: play and its length. Until the web can play it,
// what a single video says there.
function videoMarks(video) {
    const state = videoPlaybackState(video);
    if (state === "unavailable") return `<span class="chat-group-note" aria-hidden="true">Open in the app to watch</span>`;
    const mark = state === "processing" ? `<span class="chat-video-spinner"></span>` : uiIcon("play");
    return `<span class="chat-group-play" aria-hidden="true">${mark}</span>${video.video_duration_ms == null ? "" : `<span class="chat-group-length" aria-hidden="true">${videoLength(video.video_duration_ms)}</span>`}`;
}

// ChatPhotoBlockView: the size comes from the count alone, so the row's height
// is final before any photo loads (./styles.css, .chat-group-block).
export function groupMarkup(row, api) {
    const items = row.group_items;
    const more = Math.max(0, items.length - MAX_TILES);
    const tiles = items.slice(0, MAX_TILES).map((item, index) => {
        const id = escapeChatHTML(item.id), isVideo = item.kind === "video";
        const full = safeMediaURL(isVideo ? item.video_thumbnail_url : item.photo_image_url, api);
        const preview = isVideo ? "" : safeMediaURL(item.photo_thumbnail_url, api);
        const hash = thumbHashDataURL(item.preview_hash);
        // The key outlives the pending id, so a photo already drawn from this
        // device stays as it is when the server answers.
        const image = full || preview ? mediaImageMarkup(preview && full && preview !== full ? [preview, full] : [preview || full], {
            alt: "", className: "chat-media-image", attributes: `data-message-media="${id}" data-media-key="${escapeChatHTML(`${row.row_key}:${item.photo_index}`)}"`,
        }) : "";
        const label = more && index === MAX_TILES - 1 ? `<span class="chat-group-more" aria-hidden="true">+${more}</span>` : isVideo ? videoMarks(item) : "";
        const waiting = isVideo && { processing: "Processing…", unavailable: "Open in the app to watch" }[videoPlaybackState(item)];
        return `<button class="chat-group-tile" type="button" data-open-chat-media-message="${id}" aria-label="${isVideo ? "Video" : "Photo"} ${index + 1} of ${items.length}" aria-description="${waiting || `Opens this ${isVideo ? "video" : "photo"} full screen`}">${hash ? `<img class="chat-media-hash" src="${escapeChatHTML(hash)}" alt="" aria-hidden="true" decoding="async">` : ""}${image}${label}</button>`;
    });
    return `<div class="chat-group-block tiles-${tiles.length}">${tiles.join("")}</div>`;
}

// ChatPhotoGroupCopy.sending, for a block with videos in it.
function sendingWords(row) {
    const items = row.group_items || [], videos = items.filter((item) => item.kind === "video").length;
    return !videos ? "photo" : videos === items.length ? "videos" : "photos and videos";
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
        const words = sendingWords(row);
        return `<small class="chat-group-status" data-group-progress="${group}" role="progressbar" aria-label="Sending ${words}…" aria-valuemin="0" aria-valuemax="100">${row.send_stalled ? `Still sending ${words}…` : ""}</small>`;
    }
    if (row.delivery_state !== "failed") return "";
    return `<div class="chat-send-failure"><button class="chat-retry" type="button" data-retry-photo-group="${group}" aria-label="Not sent. Tap to retry">${uiIcon("alert-circle-filled")}Not sent · Tap to retry</button><button class="chat-discard" type="button" data-discard-photo-group="${group}" aria-label="Remove unsent media">Delete</button></div>`;
}
