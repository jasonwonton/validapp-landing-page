import { optimisticReactionState } from "../reaction-state.js";
import { CHAT_REACTIONS, escapeChatHTML as esc, safeMediaURL } from "./models.js";
import { ensureReactionStyles, reactionMark } from "./reaction-marks.js";

// Reacting to a chat message with your own sticker. The server keeps it as a
// "love" with a sticker attached, so `love` in the summary counts both, and
// reaction_stickers says which of them are stickers.
//
// A choice is one of the six types, { sticker_id, image_url } or null.

const NEWEST = 3;
const ROW_STICKERS = 3;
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

/** The viewer's own stickers a row leads with: their latest three, and the one
 *  already on this message, so a second tap can always take it off. */
export function rowStickers(own, mine) {
    const row = own.slice(0, ROW_STICKERS);
    if (!mine || row.some((sticker) => sticker.sticker_id === mine.sticker_id)) return row;
    return [mine, ...row].slice(0, ROW_STICKERS);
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
        for (const image of document.querySelectorAll("[data-sticker-picture]")) image.remove();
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
        if (!session()) return reactionMark("love", size);
        const id = String(sticker.sticker_id);
        const url = safeMediaURL(sticker.image_url, api);
        if (url) urls.set(id, url);
        return reactionMark("love", size).replace("<img ", `<img data-sticker-picture="${esc(id)}" `);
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
        for (const image of root.querySelectorAll("[data-sticker-picture]")) {
            const id = image.dataset.stickerPicture, url = pictures.get(id)?.url;
            if (url && image.getAttribute("src") !== url) {
                image.src = url;
                image.alt = "Sticker";
                delete image.dataset.mark;
            } else if (!url) void load(id);
        }
        // Hearts standing in for pictures never make a second heart.
        for (const cluster of root.querySelectorAll(".chat-reaction-cluster:has([data-sticker-picture])")) {
            let heart = Boolean(cluster.querySelector('[data-mark="love"]:not([data-sticker-picture])'));
            for (const image of cluster.querySelectorAll("[data-sticker-picture]")) {
                const waiting = image.dataset.mark === "love";
                image.parentElement.hidden = waiting && heart;
                heart ||= waiting;
            }
        }
    }

    const clusterMarkup = (row) => reactionMarks(row).map((mark) => `<span>${mark.sticker_id ? stickerMark(mark, 22) : reactionMark(mark, 22)}</span>`).join("");
    /** ReactionSummaryPill's label. */
    function pillLabel(row, count) {
        const choice = currentChoice(row);
        const mine = choice ? `, including your ${choice.sticker_id ? "sticker" : `${choice.replace("_", " ")} reaction`}` : "";
        return `${count} ${count === 1 ? "reaction" : "reactions"}${mine}`;
    }
    const personMark = (person) => person.sticker?.sticker_id ? stickerMark(person.sticker, 32) : reactionMark(person.reaction_type, 32);

    function setOwn(stickers) {
        if (!session()) return;
        own = (stickers || []).map((sticker) => ({ sticker_id: String(sticker.id), image_url: sticker.image_url })).filter((sticker) => safeMediaURL(sticker.image_url, api));
        ownAt = Date.now();
    }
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

    function fillRow(dialog, id) {
        const picker = dialog.querySelector(".chat-reaction-picker");
        const row = picker && message(id);
        if (!row || !enabled()) return;
        const focused = document.activeElement;
        // A row that slides can take the focus itself; its first tile should have it.
        const wasFirst = focused === picker || focused === picker.querySelector("button");
        picker.querySelectorAll("[data-own-reaction]").forEach((button) => button.remove());
        const mine = stickersOf(row).mine;
        const target = esc(id);
        picker.insertAdjacentHTML("afterbegin", rowStickers(own || [], row.current_user_reaction === "love" ? mine : null).map((sticker) => {
            const active = row.current_user_reaction === "love" && mine?.sticker_id === sticker.sticker_id;
            return `<button type="button" data-own-reaction data-react-message="${target}" data-reaction-sticker="${esc(sticker.sticker_id)}" aria-label="React with a sticker" aria-pressed="${active}" class="${active ? "active" : ""}">${stickerMark(sticker, 36)}</button>`;
        }).join(""));
        picker.insertAdjacentHTML("beforeend", `<button type="button" class="chat-reaction-more" data-own-reaction data-more-reactions="${target}" aria-label="My Stickers">${emptyIcon}</button>`);
        picker.classList.add("slides");
        picker.scrollLeft = 0;
        if (wasFirst || !focused?.isConnected) picker.querySelector("button").focus({ preventScroll: true });
        paint(picker);
    }

    /** ChatReactionRow with the viewer's own stickers first and a "+" last. */
    function openRow(dialog) {
        const id = dialog.closest("[data-message-id]")?.dataset.messageId;
        if (!id || !enabled()) return;
        session();
        const first = !own;
        fillRow(dialog, id);
        // Later reads wait for the next hold: tiles never move under a finger.
        void readOwn().then(() => { if (first && own?.length && dialog.open && dialog.isConnected) fillRow(dialog, id); });
    }
    /** The sticker a tapped tile stands for. */
    const sticker = (id) => ({ sticker_id: String(id), image_url: urls.get(String(id)) || own?.find((item) => item.sticker_id === String(id))?.image_url || "" });

    return { clusterMarkup, pillLabel, personMark, paint, setOwn, prepare, openRow, sticker };
}
