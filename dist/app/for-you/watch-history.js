// Watch history (six7 ios Views/Settings/WatchHistoryScreen.swift,
// ViewModels/Settings/WatchHistoryModel.swift, Services/Networking/
// WatchHistoryAPI.swift): Settings → Your activity → Watch history. The
// posts watched in For You, newest first, grouped by day ("Today",
// "Yesterday", a weekday this week, then "Nov 3"), each opening the feed's
// player; Clear asks first. The web reads the server's copy only (the phone
// also keeps one of its own). Words are the iPhone's.
//
// Server dependency: `GET /users/{u}/watched-posts` must hand a browser
// playable media (the backend's PR E); until then this screen stays off.

import { confirmSheet } from "../ui-dialogs.js";
import { COPY } from "./model.js";
import { ICONS, esc } from "./view.js";
import { createPostPlayer } from "./controller.js";
import { screenElement, whenHidden } from "./profile.js";
import { replyTiles } from "./reply-tiles.js";

export const WATCH_COPY = Object.freeze({
    title: "Watch history",
    rowSubtitle: "Videos and photos you watched in For You",
    onlyYou: "Only you can see your watch history",
    emptyTitle: "No watch history yet",
    emptyMessage: (days) => `Videos and photos you watch in For You show up here for ${days} days. Only you can see them.`,
    clear: "Clear",
    confirmTitle: "Clear watch history?",
    confirmMessage: "This removes the list. It doesn't change what For You shows you.",
    confirmAction: "Clear watch history",
    loadFailed: "Couldn't load older history.",
    loading: "Loading watch history",
    loadingOlder: "Loading older history",
});
const DEFAULT_DAYS = 180;

/** WatchHistoryModel.title: "Today", "Yesterday", a weekday this week, then "Nov 3" (year when not this year). */
export function dayTitle(day, now = new Date()) {
    const start = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const days = Math.round((start(now) - start(day)) / 86_400_000);
    if (days <= 0) return "Today";
    if (days === 1) return "Yesterday";
    if (days < 7) return day.toLocaleDateString("en-US", { weekday: "long" });
    const sameYear = day.getFullYear() === now.getFullYear();
    return day.toLocaleDateString("en-US", sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

function tileMarkup(post, index) {
    const media = post.media?.[0] || {};
    const image = media.thumbnail_url || (post.kind === "carousel" ? media.url : null);
    return `<button class="fy-tile" type="button" data-fy-watch-tile="${index}" aria-label="${esc(`Post by @${post.owner?.username || ""}`)}">${image ? `<img src="${esc(image)}" alt="" decoding="async" loading="lazy" width="240" height="320">` : ""}${post.kind === "carousel" && (post.media || []).length > 1 ? `<span class="fy-tile-stack">${ICONS.stack}</span>` : ""}</button>`;
}

export function createWatchHistory({ api, getUserId, mediaKeys, outbox, selection, sound, hooks, playable, openScreen, closeScreen, denies }) {
    const players = new Set();
    const grids = new Map();
    async function openPlayer(posts, index) {
        const screen = screenElement("fy-list-screen", WATCH_COPY.title);
        screen.innerHTML = `<div class="fy-pager" data-fy-pager role="feed" aria-label="${WATCH_COPY.title}" tabindex="-1"></div>
            <header class="fy-list-bar"><button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.back}">${ICONS.back}</button><strong>${WATCH_COPY.title}</strong><span></span></header>`;
        const root = screen.querySelector("[data-fy-pager]");
        const player = createPostPlayer({ root, api, mediaKeys, outbox, selection, visits: null, sound, hooks: { ...hooks, nearEnd: () => null, retryEnd: () => null } });
        screen.addEventListener("click", (event) => { if (event.target.closest("[data-fy-close]")) closeScreen(screen); });
        openScreen(screen);
        players.add(player);
        player.screen = screen;
        player.setPosts(posts.slice(), { end: null });
        requestAnimationFrame(() => {
            if (!players.has(player)) return;
            player.pager.scrollToIndex(index, { smooth: false });
            requestAnimationFrame(() => {
                if (players.has(player)) player.show();
            });
        });
        await whenHidden(screen);
        players.delete(player);
        player.destroy();
        screen.remove();
    }

    async function open() {
        const owner = getUserId();
        const screen = screenElement("fy-screen fy-watch-screen", WATCH_COPY.title);
        const state = { items: [], cursor: null, loaded: false, loading: false, failed: false, days: DEFAULT_DAYS };
        screen.innerHTML = `<header class="fy-screen-bar"><button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.back}">${ICONS.back}</button><strong>${WATCH_COPY.title}</strong>
            <span class="fy-screen-bar-end"><button class="fy-sheet-text-button" type="button" data-fy-watch-clear hidden>${WATCH_COPY.clear}</button></span></header>
            <div class="fy-watch-body" data-fy-watch></div>`;
        const host = screen.querySelector("[data-fy-watch]");
        let observer, generation = 0;
        const replies = replyTiles({
            screen, api, mediaKeys, hooks, draw: (post, tile) => tileMarkup(post, tile.dataset.fyWatchTile),
            tiles: () => [...host.querySelectorAll("[data-fy-watch-tile]")].map((tile) => [tile, state.items[tile.dataset.fyWatchTile]?.post]),
        });
        const current = () => owner === getUserId() && screen.isConnected && !screen.classList.contains("hidden");
        function prune() {
            if (!current()) return;
            state.items = state.items.filter(item => !denies(item.post));
            render();
        }
        function render() {
            observer?.disconnect();
            screen.querySelector("[data-fy-watch-clear]").hidden = !state.items.length;
            if (!state.items.length) {
                host.innerHTML = state.loaded && !state.failed
                    ? `<div class="fy-watch-empty">${ICONS.clock}<strong>${WATCH_COPY.emptyTitle}</strong><p>${esc(WATCH_COPY.emptyMessage(state.days))}</p></div>`
                    : state.failed ? `<button class="fy-sheet-text-button fy-watch-older" type="button" data-fy-watch-retry>${WATCH_COPY.loadFailed}</button>`
                    : `<span class="fy-spinner fy-spinner-dark fy-discover-loading" role="status" aria-label="${WATCH_COPY.loading}"></span>`;
                return;
            }
            const sections = [];
            for (const [index, item] of state.items.entries()) {
                const title = dayTitle(item.at);
                if (sections.at(-1)?.title !== title) sections.push({ title, tiles: [] });
                sections.at(-1).tiles.push(tileMarkup(item.post, index));
            }
            host.innerHTML = `<p class="fy-watch-only-you">${ICONS.lock}<span>${WATCH_COPY.onlyYou}</span></p>
                ${sections.map((section) => `<h2 class="fy-watch-day">${esc(section.title)}</h2><div class="fy-grid" role="list">${section.tiles.join("")}</div>`).join("")}
                ${state.loading ? `<span class="fy-spinner fy-spinner-dark fy-more-spinner" role="status" aria-label="${WATCH_COPY.loadingOlder}"></span>`
                    : state.failed ? `<button class="fy-sheet-text-button fy-watch-older" type="button" data-fy-watch-retry>${WATCH_COPY.loadFailed}</button>`
                    : state.cursor ? `<span class="fy-more-spinner" data-fy-watch-more></span>` : ""}`;
            replies.sync();
            const more = host.querySelector("[data-fy-watch-more]");
            if (more) {
                observer = new IntersectionObserver((entries, source) => {
                    if (source !== observer || !current() || !entries.some(entry => entry.isIntersecting)) return;
                    source.disconnect();
                    void load();
                }, { root: screen });
                observer.observe(more);
            }
        }
        async function load() {
            if (state.loading || (state.loaded && !state.cursor)) return;
            const read = generation;
            state.loading = true;
            state.failed = false;
            render();
            try {
                const actor = selection();
                const page = await api.watchedPosts(state.cursor);
                if (read !== generation || !current()) return;
                const keep = await playable(page);
                if (read !== generation || !current()) return;
                const times = page?.watched_at || {};
                const seen = new Set(state.items.map((item) => item.post.id));
                for (const post of (page?.posts || []).filter(keep)) {
                    const at = new Date(times[post.id] || Date.now());
                    if (seen.has(post.id) || denies(post) || Number.isNaN(at.getTime())) continue;
                    if (actor !== selection()) hooks.hearts.invalidate(post);
                    seen.add(post.id);
                    state.items.push({ post, at });
                }
                state.cursor = page?.next_cursor === state.cursor ? null : page?.next_cursor || null;
                if (Number(page?.retention_days) > 0) state.days = Number(page.retention_days);
                state.loaded = true;
            } catch (_) {
                if (read === generation) state.failed = true;
            } finally {
                state.loading = false;
                if (read === generation && current()) render();
            }
        }
        screen.addEventListener("click", async (event) => {
            if (event.target.closest("[data-fy-close]")) return closeScreen(screen);
            if (event.target.closest("[data-fy-watch-retry]")) return void load();
            const tile = event.target.closest("[data-fy-watch-tile]");
            if (tile) return void openPlayer(state.items.map((item) => item.post), Number(tile.dataset.fyWatchTile));
            if (event.target.closest("[data-fy-watch-clear]")) {
                const ok = await confirmSheet({ title: WATCH_COPY.confirmTitle, message: WATCH_COPY.confirmMessage, confirmLabel: WATCH_COPY.confirmAction, cancelLabel: COPY.cancel, destructive: true });
                if (!ok || !current()) return;
                try {
                    await api.clearWatchedPosts();
                    if (!current()) return;
                    generation++;
                    Object.assign(state, { items: [], cursor: null, loaded: true, failed: false });
                    render();
                } catch (_) { /* the list stays */ }
            }
        });
        openScreen(screen);
        grids.set(prune, state);
        void load();
        await whenHidden(screen);
        grids.delete(prune);
        replies.stop();
        observer?.disconnect();
        screen.remove();
    }
    return {
        open, players: () => [...players],
        selectionChanged() {
            for (const grid of grids.values()) for (const { post } of grid.items) hooks.hearts.invalidate(post);
        },
        applyRemovals() {
            for (const prune of grids.keys()) prune();
            for (const player of players) if (!player.posts.length) closeScreen(player.screen);
        },
    };
}
