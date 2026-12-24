// The posts this phone is still sending, in your own For You profile's grid
// from the moment Post is tapped (six7 ios Views/Profile/ForYouOwnPostsGrid.swift,
// Views/Feed/ForYou/ForYouSendingTile.swift, ViewModels/Feed/ForYouGridRow.swift):
// the post's own cover, dimmed, under a spinner. It stays until the server's
// own list has the post; then the same tile turns into the real one. One that
// didn't go through has a retry sign, and a tap offers what the pill does.

import { bannerTitle } from "./post-model.js";
import { offerRetry, postTappedAt, postsListed, sendingPosts, tilesOnScreen, watchPosts } from "./post-queue.js";
import { ICONS, esc } from "./view.js";

/** Seconds between reads while a post that went out isn't listed yet, then every READS_EVERY. */
const READ_AGAIN_AFTER = [1, 2, 4, 8, 15];
const READS_EVERY = 30;
const FADE_MS = 250;
// arrow.clockwise
const RETRY = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12.8 4.6A7.8 7.8 0 1 0 19.8 12.4" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round"/><path d="m11.6 1 4.4 3.7-4.4 3.7" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const statusOf = (post) => ({ kind: { failed: "failed", limit: "dailyLimit" }[post.state] || "posting", count: 1, resetsAt: post.resetsAt ? new Date(post.resetsAt) : null });
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * @param {object} options
 * @param {HTMLElement} options.screen the profile's screen
 * @param {() => { identityId: string, posts: object[], shown: boolean }} options.grid the profile, its posts as
 *   the grid has them, and whether its Posts are what the screen shows
 * @param {() => void} options.draw draws the grid again (`place` is called with it)
 * @param {() => Promise<void>} options.read reads the first page again, quietly
 * @param {() => void} options.arrived one turned into the real post
 */
export function waitingTiles({ screen, grid, draw, read, arrived }) {
    /** The tiles drawn, by post: kept through a redraw, so a cover never blinks. */
    const tiles = new Map();
    const covers = new Set();
    /** Tiles fading out: still in the grid, in nobody's way. */
    const leaving = new Set();
    const life = new AbortController();
    let reading = "";
    let timer = 0;

    /** Those the server's list hasn't brought yet, newest first. */
    function posts() {
        const { identityId, posts: listed, shown } = grid();
        if (!shown) return [];
        const here = new Set(listed.map((post) => post.id));
        return sendingPosts(identityId).filter((post) => !here.has(post.id));
    }

    function face(tile, post) {
        if (tile.dataset.state === post.state) return;
        tile.dataset.state = post.state;
        // While it sends there is no post to open yet, and nothing to decide.
        tile.disabled = post.state === "sending";
        tile.setAttribute("aria-label", bannerTitle(statusOf(post)));
        tile.querySelector(".fy-tile-waiting").innerHTML = `${post.stack ? `<span class="fy-tile-stack">${ICONS.stack}</span>` : ""}
            ${post.state === "sending" ? '<span class="fy-spinner" aria-hidden="true"></span>' : RETRY}`;
    }

    function make(post) {
        const tile = document.createElement("button");
        tile.type = "button";
        tile.className = "fy-tile";
        tile.dataset.fyWaiting = post.id;
        const blob = post.cover();
        const url = blob ? URL.createObjectURL(blob) : "";
        if (url) covers.add(url);
        tile.innerHTML = `${url ? `<img src="${esc(url)}" alt="" decoding="sync" data-fy-cover>` : ""}<span class="fy-tile-waiting"></span>`;
        return tile;
    }

    function dropCover(image) {
        if (!image) return;
        URL.revokeObjectURL(image.src);
        covers.delete(image.src);
        image.remove();
    }

    /**
     * Each waiting tile where its post lands (ForYouGridRow.rows): after the
     * pinned posts, before every other, except one that itself went out from
     * here later.
     */
    function place(host) {
        // Another tab's grid: these wait for Posts to show again.
        if (!grid().shown) return void measure();
        const next = posts();
        const keep = new Set(next.map((post) => post.id));
        for (const [id, tile] of tiles) if (!keep.has(id)) { dropCover(tile.querySelector("[data-fy-cover]")); tile.remove(); tiles.delete(id); }
        const real = [...host.querySelectorAll("[data-fy-tile]")];
        const spots = [];
        grid().posts.forEach((post, index) => {
            if (post.pinned || !real[index]) return;
            const tapped = postTappedAt(post.id);
            while (next.length && (tapped === undefined || next[0].createdAt > tapped)) spots.push([next.shift(), real[index]]);
        });
        spots.push(...next.map((post) => [post, null]));
        // From the last one up, so a tile already in its place is never moved (its spinner would start again).
        const after = (tile) => { let one = tile.nextElementSibling; while (leaving.has(one)) one = one.nextElementSibling; return one; };
        let below = null;
        spots.reverse().forEach(([post, before], index) => {
            if (index === 0 || spots[index - 1][1] !== before) below = before;
            let tile = tiles.get(post.id);
            if (!tile) tiles.set(post.id, tile = make(post));
            face(tile, post);
            if (tile.parentNode !== host || after(tile) !== below) host.insertBefore(tile, below);
            below = tile;
        });
        measure();
        void readUntilListed();
    }

    /**
     * The real tile drawn for a post whose waiting tile is here: the same
     * tile turns into it. The phone's own cover stays under the server's
     * picture until that has loaded, and the dimming fades off.
     */
    function become(id, real) {
        const tile = tiles.get(id);
        if (!tile) return real;
        tiles.delete(id);
        const veil = tile.querySelector(".fy-tile-waiting");
        const cover = tile.querySelector("[data-fy-cover]");
        const picture = real.querySelector("img");
        for (const name of ["data-fy-waiting", "data-state"]) tile.removeAttribute(name);
        for (const { name, value } of real.attributes) tile.setAttribute(name, value);
        tile.disabled = false;
        tile.append(...real.childNodes, veil);
        real.replaceWith(tile);
        if (picture) picture.addEventListener("load", () => dropCover(cover), { once: true });
        const fade = reduced() ? null : veil.animate({ opacity: [1, 0] }, { duration: FADE_MS, easing: "ease-in-out" });
        if (fade) fade.finished.catch(() => null).then(() => veil.remove()); else veil.remove();
        arrived();
        return tile;
    }

    /** The queue changed: new ones are simply there; one that left without arriving fades. */
    function changed() {
        const { identityId, posts: listed, shown } = grid();
        // In the grid already (a page read as its create was answered): nothing left to wait for.
        const here = new Set(listed.map((post) => post.id));
        const done = sendingPosts(identityId).filter((post) => post.sent && here.has(post.id)).map((post) => post.id);
        if (done.length) return postsListed(identityId, done);
        if (!shown || (!tiles.size && !posts().length)) return undefined;
        const keep = new Set(posts().map((post) => post.id));
        const gone = [...tiles].filter(([id]) => !keep.has(id));
        if (!gone.length || reduced()) return draw();
        for (const [id, tile] of gone) {
            tiles.delete(id);
            leaving.add(tile);
            tile.disabled = true;
            tile.animate({ opacity: [1, 0] }, { duration: FADE_MS, easing: "ease-in-out", fill: "forwards" }).finished.catch(() => null)
                .then(() => { dropCover(tile.querySelector("[data-fy-cover]")); tile.remove(); leaving.delete(tile); if (!life.signal.aborted && grid().shown) draw(); });
        }
        return measure();
    }

    /** What is on screen: two fifths of a tile still reads as there; none under another screen. */
    function measure() {
        const top = !screen.classList.contains("hidden") && ![...document.querySelectorAll(".detail-screen:not(.hidden)")]
            .some((other) => screen.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING);
        tilesOnScreen(tiles, !top ? [] : [...tiles].filter(([, tile]) => {
            const box = tile.getBoundingClientRect();
            return box.height > 0 && Math.min(box.bottom, innerHeight) - Math.max(box.top, 0) >= box.height * 0.4;
        }).map(([id]) => id));
    }

    /**
     * As soon as the server took a post its list is read again, then at
     * growing pauses until the post is there.
     */
    async function readUntilListed({ now = false } = {}) {
        const awaited = () => posts().filter((post) => post.sent).map((post) => post.id).join();
        const key = awaited();
        if (key === reading && !now) return;
        clearTimeout(timer);
        reading = key;
        const pauses = [...READ_AGAIN_AFTER];
        const again = async () => {
            if (life.signal.aborted || reading !== key || !key) return;
            await read().catch(() => null);
            if (life.signal.aborted || reading !== key) return;
            if (awaited() !== key) return void readUntilListed();
            timer = setTimeout(again, (pauses.shift() ?? READS_EVERY) * 1000);
        };
        await again();
    }

    const unwatch = watchPosts(changed);
    const { signal } = life;
    screen.addEventListener("scroll", () => { if (tiles.size) measure(); }, { passive: true, signal });
    window.addEventListener("resize", () => { if (tiles.size) measure(); }, { signal });
    // Another screen over this one, or gone from over it.
    window.addEventListener("valid:screens", () => { if (tiles.size) measure(); }, { signal });

    return {
        posts, place, become,
        /** The first page is worth asking for again now (a player over the grid closed). */
        readAgain() { void readUntilListed({ now: true }); },
        listed(ids, options) { postsListed(grid().identityId, ids, options); },
        tapped(id) {
            const post = posts().find((item) => item.id === id);
            if (post && post.state !== "sending") void offerRetry(statusOf(post), id);
        },
        stop() {
            life.abort();
            unwatch();
            clearTimeout(timer);
            tilesOnScreen(tiles, []);
            for (const url of covers) URL.revokeObjectURL(url);
        },
    };
}
