import { optimisticReactionState } from "../reaction-state.js";
import { CHAT_REACTIONS, escapeChatHTML as esc, safeMediaURL } from "./models.js";
import { ensureReactionStyles, reactionMark } from "./reaction-marks.js";

// Reacting to a chat message with your own sticker. The server keeps it as a
// "love" with a sticker attached, so `love` in the summary counts both, and
// reaction_stickers says which of them are stickers.
//
// A choice is one of the six types, { sticker_id, image_url } or null.

const NEWEST = 3;
// ChatOwnReactionStickers.limit: plenty to slide through; "+" has all of them.
const ROW_STICKERS = 8;
// ChatStickerReactionRow.Layout: the space between tiles, the narrowest tile and a sliding one.
const TILE_GAP = 4, TILE_MIN = 35, TILE_SLIDING = 44;
const MAX_PICTURES = 200;
const MAX_BYTES = 4 * 1024 * 1024;

export const choiceKey = (choice) => choice?.sticker_id ? `sticker:${choice.sticker_id}` : choice || null;
export const choiceType = (choice) => choice?.sticker_id ? "love" : choice || null;
export const currentChoice = (message) => (message?.current_user_reaction === "love" && message.reaction_stickers?.mine)
    || message?.current_user_reaction || null;

function stickersOf(message) {
    const { count, newest, mine } = message?.reaction_stickers || {};
    return { count: Math.max(0, Number(count) || 0), newest: Array.isArray(newest) ? newest : [], mine: mine || null };
}

/** The hearts that are only hearts. */
export const plainHearts = (message) => Math.max(0, Number(message?.reaction_summary?.love || 0) - stickersOf(message).count);

/** The message as it looks once the server takes this choice. */
export function withChoice(message, choice) {
    let { count, newest, mine } = stickersOf(message);
    if (mine) {
        count = Math.max(0, count - 1);
        newest = newest.filter((sticker) => sticker.sticker_id !== mine.sticker_id);
        mine = null;
    }
    if (choice?.sticker_id) {
        mine = { sticker_id: choice.sticker_id, image_url: choice.image_url };
        count += 1;
        newest = [mine, ...newest].slice(0, NEWEST);
    }
    return { ...message, ...optimisticReactionState(message, choiceType(choice)), reaction_stickers: count ? { count, newest, mine } : null };
}

/** The server's word on a message's reactions, and nothing else of the answer.
 *  No reaction_stickers in it means no heart is a sticker any more. */
export function withServerReactions(message, { reaction_count, reaction_summary, current_user_reaction, reaction_stickers }) {
    return { ...message, reaction_count, reaction_summary, current_user_reaction, reaction_stickers: reaction_stickers ?? null };
}

/** A block of photos shows every photo's stickers together. */
export function mergedStickers(photos, target) {
    const all = photos.map(stickersOf);
    const count = all.reduce((sum, item) => sum + item.count, 0);
    return count ? { count, newest: all.flatMap((item) => item.newest).slice(0, NEWEST), mine: stickersOf(target).mine } : null;
}

/** What the pill draws, at most three: the newest stickers, then the kinds. */
export function reactionMarks(message) {
    const { count, newest } = stickersOf(message);
    const hearts = plainHearts(message);
    const kinds = Object.entries({ ...message.reaction_summary, love: hearts || (count && !newest.length ? count : 0) })
        .filter(([type, total]) => Number(total) > 0 && CHAT_REACTIONS.some(([key]) => key === type))
        .sort(([a, x], [b, y]) => Number(y) - Number(x) || a.localeCompare(b)).map(([type]) => type);
    return [...newest.slice(0, count), ...kinds].slice(0, NEWEST);
}

/** The viewer's own stickers a row leads with, newest first. The one already on
 *  this message comes before them, so a second tap can always take it off. */
export function rowStickers(own, mine) {
    const row = own.slice(0, ROW_STICKERS);
    return mine ? [mine, ...row.filter((sticker) => sticker.sticker_id !== mine.sticker_id)] : row;
}

/** How wide a tile is: all side by side when they fit, else as many as fit and
 *  half of the next, so it is plain that the row slides. */
export function rowLayout(width, count) {
    const even = (width - TILE_GAP * (count - 1)) / count;
    if (even >= TILE_MIN) return { tile: even, slides: false };
    const whole = Math.max(1, Math.floor(width / (TILE_SLIDING + TILE_GAP) - .5));
    return { tile: (width - TILE_GAP * whole) / (whole + .5), slides: true };
}

/**
 * The pictures and the row. A sticker's image_url is short-lived, so its picture
 * is kept by sticker_id, in memory, for the account that loaded it.
 */
export function createStickerReactions({ api, userId, enabled, message, emptyIcon }) {
    let owner = null, own = null, reading = null, ownAt = 0;
    const urls = new Map(); // sticker_id -> the latest image_url
    const pictures = new Map(); // sticker_id -> { url } once loaded, { failed } for a link that did not

    function clear() {
        for (const picture of pictures.values()) if (picture.url) URL.revokeObjectURL(picture.url);
        pictures.clear(); urls.clear();
        own = reading = null;
        ownAt = 0;
        for (const mark of document.querySelectorAll("[data-sticker-picture]")) mark.remove();
    }
    function session() {
        const now = userId() ? `${userId()}:${api.sessionRevision}` : null;
        if (now !== owner) { if (owner) clear(); owner = now; }
        return now;
    }
    for (const name of ["valid:signed-out", "valid:session-expired"]) window.addEventListener(name, () => { clear(); owner = null; });
    ensureReactionStyles();

    // Drawn as the heart it is stored as until its picture is here.
    function stickerMark(sticker, size) {
        if (!session()) return reactionMark("love");
        const id = String(sticker.sticker_id);
        const url = safeMediaURL(sticker.image_url, api);
        if (url) urls.set(id, url);
        return reactionMark("love").replace("<span ", `<span data-sticker-picture="${esc(id)}" data-size="${size}" `);
    }

    async function load(id) {
        const from = session(), url = urls.get(id), known = pictures.get(id);
        if (!from || !url || known?.url || known?.loading || known?.failed === url) return;
        const picture = { loading: true };
        pictures.set(id, picture);
        try {
            const signal = AbortSignal.timeout(15_000);
            const read = (cache) => fetch(url, { credentials: "omit", cache, signal });
            // The copy My Stickers' <img> left in the cache can be one a fetch may not read.
            const response = await read("default").catch(() => read("reload"));
            const blob = response.ok ? await response.blob() : null;
            if (!blob?.type.startsWith("image/") || blob.size > MAX_BYTES) throw new Error();
            if (from !== session() || pictures.get(id) !== picture) return;
            pictures.set(id, { url: URL.createObjectURL(blob) });
            if (pictures.size > MAX_PICTURES) {
                const [oldest, old] = pictures.entries().next().value;
                if (old.url) URL.revokeObjectURL(old.url);
                pictures.delete(oldest);
            }
        } catch (_) {
            if (pictures.get(id) === picture) pictures.set(id, { failed: url });
        }
        paint();
    }

    /** Puts the pictures on what was just drawn. The markup never changes with
     *  them, so a row is not rebuilt (and an open menu not closed) for one. */
    function paint(root = document) {
        for (const mark of root.querySelectorAll("[data-sticker-picture]")) {
            const id = mark.dataset.stickerPicture, url = pictures.get(id)?.url;
            if (url && mark.firstElementChild?.getAttribute("src") !== url) {
                const image = new Image(mark.dataset.size, mark.dataset.size);
                Object.assign(image, { className: "chat-reaction-mark", src: url, alt: "Sticker", draggable: false });
                mark.replaceChildren(image);
                delete mark.dataset.mark;
            } else if (!url) void load(id);
        }
        // Hearts standing in for pictures never make a second heart.
        for (const cluster of root.querySelectorAll(".chat-reaction-cluster")) {
            if (!cluster.querySelector("[data-sticker-picture]")) continue;
            let heart = Boolean(cluster.querySelector('[data-mark="love"]:not([data-sticker-picture])'));
            for (const mark of cluster.querySelectorAll("[data-sticker-picture]")) {
                const waiting = mark.dataset.mark === "love";
                mark.parentElement.hidden = waiting && heart;
                heart ||= waiting;
            }
        }
    }

    const clusterMarkup = (row) => reactionMarks(row).map((mark) => `<span>${mark.sticker_id ? stickerMark(mark, 22) : reactionMark(mark)}</span>`).join("");
    /** ReactionSummaryPill's label. */
    function pillLabel(row, count) {
        const choice = currentChoice(row);
        const mine = choice ? `, including your ${choice.sticker_id ? "sticker" : `${choice.replace("_", " ")} reaction`}` : "";
        return `${count} ${count === 1 ? "reaction" : "reactions"}${mine}`;
    }
    const personMark = (person) => person.sticker?.sticker_id ? stickerMark(person.sticker, 32) : reactionMark(person.reaction_type);

    function setOwn(stickers) {
        if (!session()) return;
        own = (stickers || []).map((sticker) => ({ sticker_id: String(sticker.id), image_url: sticker.image_url })).filter((sticker) => safeMediaURL(sticker.image_url, api));
        ownAt = Date.now();
        for (const { sticker_id, image_url } of own.slice(0, ROW_STICKERS)) {
            urls.set(sticker_id, safeMediaURL(image_url, api));
            void load(sticker_id);
        }
    }
    /** What a row can offer now: only stickers whose picture is here. */
    const ready = () => (own || []).slice(0, ROW_STICKERS).filter((sticker) => pictures.get(sticker.sticker_id)?.url);
    /** Read once a room is drawn, so the first hold finds the row complete. */
    const prepare = () => { if (!own) void readOwn(); };
    async function readOwn() {
        const from = session();
        if (!from || !enabled() || reading || Date.now() - ownAt < 60_000) return;
        ownAt = Date.now();
        const read = reading = api.getStickers();
        try {
            const { stickers } = await read;
            if (from === session() && reading === read) setOwn(stickers);
        } catch (_) { /* The six are there; the next hold asks again. */ }
        finally { if (reading === read) reading = null; }
    }

    // ChatStickerReactionRow: theirs, then the six, in a row that slides, and "+"
    // beside it, always in reach. With stickers of theirs, the reaction already on
    // the message comes first: it could be one that takes sliding to find.
    function fillRow(dialog, id) {
        const picker = dialog.querySelector(".chat-reaction-picker");
        const row = picker && message(id);
        if (!row || !enabled()) return;
        let slide = picker.querySelector(".chat-reaction-slide");
        // A row that slides can take the focus itself; its first tile should have it.
        const focused = document.activeElement, wasFirst = focused === slide || focused === picker.querySelector("button");
        if (!slide) {
            slide = document.createElement("div");
            slide.className = "chat-reaction-slide";
            slide.append(...picker.children);
            picker.append(slide);
            picker.insertAdjacentHTML("beforeend", `<button type="button" class="chat-reaction-more" data-more-reactions="${esc(id)}" aria-label="All your stickers">${emptyIcon}</button>`);
            picker.classList.add("slides");
        }
        const selected = row.current_user_reaction, mine = (selected === "love" && stickersOf(row).mine) || null;
        const offered = ready(), newest = offered.map((sticker) => sticker.sticker_id);
        slide.querySelectorAll("[data-own-reaction]").forEach((button) => button.remove());
        const six = CHAT_REACTIONS.map(([type]) => slide.querySelector(`[data-reaction="${type}"]`)).filter(Boolean);
        slide.insertAdjacentHTML("afterbegin", rowStickers(offered, mine).map((sticker) => {
            const active = mine?.sticker_id === sticker.sticker_id, place = newest.indexOf(sticker.sticker_id) + 1;
            const label = active ? "Remove your sticker" : `React with your sticker${newest.length > 1 && place ? ` ${place} of ${newest.length}` : ""}`;
            return `<button type="button" data-own-reaction data-react-message="${esc(id)}" data-reaction-sticker="${esc(sticker.sticker_id)}" aria-label="${label}" aria-pressed="${active}" class="${active ? "active" : ""}">${stickerMark(sticker, 36)}</button>`;
        }).join(""));
        const first = !mine && newest.length ? six.find((button) => button.dataset.reaction === selected) : null;
        if (first) slide.prepend(first);
        slide.append(...six.filter((button) => button !== first));
        const { tile, slides } = rowLayout(slide.clientWidth, slide.childElementCount);
        slide.classList.toggle("is-sliding", slides);
        slide.style.setProperty("--reaction-tile", `${tile}px`);
        slide.scrollLeft = 0;
        if (wasFirst || !dialog.contains(document.activeElement)) slide.querySelector("button").focus({ preventScroll: true });
        paint(slide);
    }

    /** The row as a message's menu opens. It takes what is ready, and later reads
     *  are for the next hold: tiles never move under a finger. */
    function openRow(dialog) {
        const id = dialog.closest("[data-message-id]")?.dataset.messageId;
        if (!id || !enabled()) return;
        session();
        fillRow(dialog, id);
        void readOwn();
    }
    /** The sticker a tapped tile stands for. */
    const sticker = (id) => ({ sticker_id: String(id), image_url: urls.get(String(id)) || own?.find((item) => item.sticker_id === String(id))?.image_url || "" });

    return { clusterMarkup, pillLabel, personMark, paint, setOwn, prepare, openRow, sticker };
}
