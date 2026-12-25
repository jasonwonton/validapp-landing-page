// Discover, tag pages and sound pages, as the iPhone has them (six7 ios
// Views/Feed/ForYou/DiscoverScreen.swift, DiscoverSearchResultsView.swift,
// PostListScreens.swift, SoundPageScreen.swift, ForYouDiscoverParts.swift):
// - Discover: the search field, Recent, Challenges this week (each with Try
//   it), Trending at <school> / Trending on Valid, Trending sounds, Popular
//   sounds;
// - typing: search v2 (Top, Videos, Accounts, Tags, Sounds), the support
//   card for a self-harm search, and each tap reported (search/tap);
// - a tag's page (Top / Recent, At <school> / Everywhere) and a sound's
//   page (Save sound; naming your own), each a grid that opens the feed's own player.
// Use this sound opens the recorder with it (post.js useThisSound). So does a
// challenge's Try it, on its card and its tag's page, with the tag in the
// caption and its top video's sound (post.js tryChallenge); a challenge that is
// a live game opens the game (challenge-tag.js playLiveGame).
//
// The tag, sound, Discover and search posts are read under the feed's web
// contract (browser-playable media, 404 for_you_web_off): see the server's
// docs/for-you-web.md. The words are the iPhone's.

import { uiIcon } from "../ui-icons-more.js";
import { COPY, formatShort } from "./model.js";
import { createSearchAccounts } from "./discover-accounts.js";
import { ICONS, esc } from "./view.js";
import { createPostPlayer } from "./controller.js";
import { isWebOff, linkExpiry, setVideoSource } from "./contract.js";
import { screenElement, whenHidden } from "./profile.js";
import { replyTiles } from "./reply-tiles.js";
import { createSoundHero, soundDuration, soundVideo } from "./sound-hero.js";
import { NAME_FAILED, nameMarkup, nameSheet, soundTitle } from "./sound-name.js";
import { supportPrompt } from "./support.js";
import { alertSheet } from "../ui-dialogs.js";
import { userMessage } from "../user-message.js";
import { setRuntimeStyles } from "../runtime-style.js";

export const DISCOVER_COPY = Object.freeze({
    search: "Search",
    // DiscoverSearchQuery.placeholder: videos too once a search has found them.
    placeholder: (profiles, videos) => (videos ? (profiles ? "Search profiles, tags and videos" : "Search tags and videos")
        : profiles ? "Search For You profiles, tags and sounds" : "Search tags and sounds"),
    clearSearch: "Clear search",
    recent: "Recent",
    clear: "Clear",
    challenges: "Challenges this week",
    trendingAt: (school) => `Trending at ${school || "your school"}`,
    trendingOnValid: "Trending on Valid",
    trendingSounds: "Trending sounds",
    popularSounds: "Popular sounds",
    nothingTitle: "Nothing trending yet",
    nothingDetail: "Be the first: post with a #tag.",
    failedTitle: "Couldn't load Discover",
    failedDetail: "Check your connection and try again.",
    tryAgain: "Try again",
    loading: "Loading Discover",
    rising: "Rising",
    new: "New",
    tabs: { all: "Top", videos: "Videos", accounts: "Accounts", tags: "Tags", sounds: "Sounds" },
    searching: "Searching",
    noResults: (query) => `No results for “${query}”`,
    noTab: (tab, query) => `No ${tab.toLowerCase()} for “${query}”`,
    seeAll: "See all",
    someFailed: "Some results couldn't load.",
    loadingPosts: "Loading posts",
    tagFailed: "Couldn't load this tag",
    noPosts: "No posts yet",
    noPostsAt: (school) => `No posts at ${school || "your school"} yet`,
    top: "Top",
    recentSort: "Recent",
    atSchool: (school) => `At ${school || "your school"}`,
    everywhere: "Everywhere",
    tryIt: "Try it",
    // ForYouSoundLauncher.swift tryChallenge, ForYouChallengeGameView.swift.
    exampleFailed: "Couldn't load the challenge example. Try again.",
    gameUnavailable: "This challenge's camera game isn't available right now. Please try again later.",
    soundFailed: "Couldn't load this sound",
    soundGone: "This sound isn't available",
    noSoundPosts: "No posts with this sound yet",
    processing: "Processing…",
    // SoundPageScreen.swift.
    useSound: "Use this sound",
    useSoundFailed: "Couldn't use this sound",
    save: "Save",
    saveSound: "Save sound",
    saved: "Saved",
    savedRemove: "Saved. Remove from saved sounds",
    sound: "Sound",
    loadMore: "Load more",
    gridFailed: "Couldn't load these posts",
});

const TOP_LIMIT = 5;
const RECENTS_MAX = 10;
// HashtagChallenge.triedLine: "128 tried", "128 tried · 9 at <school>".
const triedLine = (challenge, school) => `${formatShort(challenge.posts_count || 0)} tried${school && challenge.school_posts_count > 0 ? ` · ${formatShort(challenge.school_posts_count)} at ${school}` : ""}`;
const countLine = (count, one, many) => `${formatShort(count)} ${Number(count) === 1 ? one : many}`;
export const soundDetail = (sound) => {
    const posts = countLine(sound.posts_count || 0, "post", "posts");
    return sound.owner_username ? `@${sound.owner_username} · ${posts}` : posts;
};
export const trendingSoundLine = (sound) => {
    const uses = `${formatShort(sound.week_uses || 0)} ${Number(sound.week_uses) === 1 ? "use" : "uses"} this week`;
    return sound.owner_username ? `@${sound.owner_username} · ${uses}` : uses;
};
const recentsKey = (userId) => `valid:forYou.recentSearches.${String(userId).toLowerCase()}`;

export function readRecents(userId, storage = globalThis.localStorage) {
    try { const value = JSON.parse(storage?.getItem(recentsKey(userId)) || "[]"); return Array.isArray(value) ? value.filter((item) => typeof item === "string").slice(0, RECENTS_MAX) : []; } catch (_) { return []; }
}
export function rememberRecent(userId, query, storage = globalThis.localStorage) {
    const text = String(query || "").trim();
    if (!text) return readRecents(userId, storage);
    const next = [text, ...readRecents(userId, storage).filter((item) => item.toLowerCase() !== text.toLowerCase())].slice(0, RECENTS_MAX);
    try { storage?.setItem(recentsKey(userId), JSON.stringify(next)); } catch (_) { /* memory only */ }
    return next;
}
export function forgetRecents(userId, storage = globalThis.localStorage) {
    try { storage?.removeItem(recentsKey(userId)); } catch (_) { /* nothing kept */ }
}

const ICON_CLOCK = uiIcon("clock-back", "fy-icon");
const ICON_UP = uiIcon("triangle-up", "fy-icon");
const ICON_PAUSE = uiIcon("pause", "fy-icon");

// ChallengeCard's own colour, with dark text on a light one and white on a dark one.
function tintChallenge(card, color) {
    const parts = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color || "")?.slice(1).map((part) => parseInt(part, 16) / 255);
    if (parts) setRuntimeStyles(card, { "--tint": color, "--on-tint": .2126 * parts[0] + .7152 * parts[1] + .0722 * parts[2] > .6 ? "#000" : "#fff" });
}

function trendMark(trend) {
    if (trend === "up") return `<span class="fy-trend" role="img" aria-label="${DISCOVER_COPY.rising}">${ICON_UP}</span>`;
    if (trend === "new") return `<span class="fy-trend" role="img" aria-label="${DISCOVER_COPY.new}">${ICON_UP}new</span>`;
    return "";
}

function tileMarkup(post, index) {
    const media = post.media?.[0] || {};
    const image = media.thumbnail_url || (post.kind === "carousel" ? media.url : null);
    const views = Number(post.counts?.views) || 0;
    return `<button class="fy-tile" type="button" data-fy-list-tile="${index}" aria-label="${esc(`Post by @${post.owner?.username || ""}, ${views} views`)}">
        ${image ? `<img src="${esc(image)}" alt="" decoding="async" loading="lazy" width="240" height="320">` : ""}
        ${post.kind === "carousel" && (post.media || []).length > 1 ? `<span class="fy-tile-stack">${ICONS.stack}</span>` : ""}
        <span class="fy-tile-views">${ICONS.play}${formatShort(views)}</span>
    </button>`;
}

const tilesIn = (host, posts) => [...host?.querySelectorAll("[data-fy-list-tile]") || []].map((tile) => [tile, posts?.[tile.dataset.fyListTile]]);

/**
 * @param {object} options the For You context the screens need
 */
export function createDiscover({ api, getUserId, getSchoolName = () => null, selection, sound, mediaKeys, outbox, hooks, playable, openScreen, closeScreen, profilesEnabled = () => true, denies = () => false, blocked = () => false }) {
    const players = new Set();
    const grids = new Map();
    const searches = new Set();
    const heroes = new Map();
    // A preview belongs to the screen that asked for it. A second page
    // for the same sound must not start or stop the first one's audio.
    let preview;
    function paintPlay(button) {
        const on = preview && button.dataset.fySoundPlay === preview.id && preview.screen.contains(button);
        const glyph = button.querySelector(".fy-sound-glyph") || button;
        glyph.innerHTML = on ? ICON_PAUSE : ICONS.play;
        button.classList.toggle("is-playing", Boolean(on));
        button.setAttribute("aria-label", `${on ? "Pause" : "Play"} ${button.dataset.fySoundTitle}`);
    }

    function stopPreview(owner) {
        if (!preview || (owner && preview.screen !== owner)) return;
        const { screen, audio, controller, expiry } = preview;
        clearTimeout(expiry);
        preview = null;
        controller.abort();
        heroes.get(screen)?.pause();
        if (audio) {
            audio.pause();
            audio.removeAttribute("src");
            audio.load();
        }
        screen.querySelectorAll("[data-fy-sound-play]").forEach(paintPlay);
    }

    const accessLost = error => [401, 403, 404, 410].includes(error?.status);

    async function togglePreview(screen, id) {
        const cancelling = preview?.screen === screen && preview.id === id;
        stopPreview();
        if (cancelling || document.hidden || screen.classList.contains("hidden")) return;
        const sameSession = api.shareSession(api.account());
        const request = preview = { id, screen, controller: new AbortController() };
        const { signal } = request.controller;
        const current = () => preview === request && sameSession() && !document.hidden
            && screen.isConnected && !screen.classList.contains("hidden");
        const finish = () => { if (preview === request) stopPreview(); };
        const hero = heroes.get(screen);
        screen.querySelectorAll("[data-fy-sound-play]").forEach(paintPlay);
        try {
            const detail = await api.sound(id, { signal, audioOnly: true });
            if (!current()) return finish();
            if (detail?.id !== id || detail.status !== "live" || !detail.audio_url) {
                hero?.revoke();
                return finish();
            }
            hero?.refreshOrigin(detail.origin_post_id);
            if (!current()) return finish();
            if (!mediaKeys.handHeaders(detail.audio_url, detail.audio_request_headers)) return finish();
            await mediaKeys.ready();
            if (!current()) return finish();
            const expires = linkExpiry(detail.audio_url);
            if (expires && expires <= Date.now()) return finish();
            if (expires) request.expiry = setTimeout(finish, Math.min(2147483647, expires - Date.now()));
            const audio = request.audio = new Audio();
            if (!hero) audio.addEventListener("ended", finish, { signal });
            audio.addEventListener("error", finish, { signal });
            setVideoSource(audio, detail.audio_url, { request_headers: detail.audio_request_headers });
            if (hero) await hero.play(audio);
            else await audio.play();
        } catch (error) {
            if (current() && isWebOff(error)) { closeScreen(screen); hooks.turnOff(); }
            else if (current() && accessLost(error)) hero?.revoke();
            finish();
        }
    }

    function soundRow(item, { trending = false } = {}) {
        const title = soundTitle(item);
        return `<div class="fy-discover-row">
            <button class="fy-discover-row-main" type="button" data-fy-open-sound="${esc(item.id)}">
                <span class="fy-sound-art">${item.artwork_url || item.avatar_url ? `<img src="${esc(item.artwork_url || item.avatar_url)}" alt="" decoding="async">` : ICONS.music}</span>
                <span class="fy-discover-row-text"><span class="fy-discover-row-title"><strong>${esc(title)}</strong>${trending ? trendMark(item.trend) : ""}</span><small>${esc(trending ? trendingSoundLine(item) : soundDetail(item))}</small></span>
            </button>
            <button class="fy-icon-button fy-sound-play" type="button" data-fy-sound-play="${esc(item.id)}" data-fy-sound-title="${esc(title)}" aria-label="Play ${esc(title)}">${ICONS.play}</button>
        </div>`;
    }

    function tagRow(item, { week = false } = {}) {
        const count = week ? `${countLine(item.posts_count || 0, "post", "posts")} this week` : countLine(item.posts_count || 0, "post", "posts");
        return `<button class="fy-discover-row fy-discover-row-main" type="button" data-fy-open-tag="${esc(item.tag)}">
            <span class="fy-tag-mark" aria-hidden="true">#</span>
            <span class="fy-discover-row-text"><strong>${esc(item.tag)}</strong><small>${esc(count)}</small></span>
            ${week ? trendMark(item.trend) : ""}
        </button>`;
    }

    // ---- a grid's posts in the feed's player --------------------------------------------
    async function openPlayer(title, posts, index, more = null, searchState = null) {
        if (searchState?.playerScreen) return;
        stopPreview();
        const screen = screenElement("fy-list-screen", title);
        screen.innerHTML = `<div class="fy-pager" data-fy-pager role="feed" aria-label="${esc(title)}" tabindex="-1"></div>
            <header class="fy-list-bar"><button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.back}">${ICONS.back}</button><strong>${esc(title)}</strong><span></span></header>`;
        const root = screen.querySelector("[data-fy-pager]");
        const player = createPostPlayer({
            root, api, mediaKeys, outbox, selection, visits: null, sound,
            hooks: { ...hooks, nearEnd: (at, total) => {
                if (!more || at < total - 4 || !players.has(player)) return;
                void more().then(next => {
                    if (players.has(player) && next?.length > player.posts.length) player.setPosts(next.filter(post => !denies(post)), { end: null });
                });
            }, retryEnd: () => null },
        });
        players.add(player);
        if (searchState) searchState.playerScreen = screen;
        screen.addEventListener("click", (event) => { if (event.target.closest("[data-fy-close]")) closeScreen(screen); });
        openScreen(screen);
        player.setPosts(posts.slice(), { end: null });
        requestAnimationFrame(() => {
            if (!players.has(player)) return;
            player.pager.scrollToIndex(index, { smooth: false });
            requestAnimationFrame(() => {
                if (!players.has(player)) return;
                player.show();
                root.focus({ preventScroll: true });
            });
        });
        await whenHidden(screen);
        players.delete(player);
        if (searchState) searchState.playerScreen = null;
        player.destroy();
        screen.remove();
    }

    // A grid read can predate a successful reaction but land afterwards.
    // Keep only overlapping changes, as on a creator grid, and release each
    // read on every exit including cancellation or a rejected cursor.
    const reads = new Set();
    function trackReactions(current) {
        const actor = selection();
        const read = { current, changes: new Map() };
        reads.add(read);
        return {
            apply(post) {
                const copy = read.changes.get(post.id);
                if (actor !== selection()) hooks.hearts.invalidate(post);
                else if (copy?.liked_by_me != null) {
                    hooks.hearts.apply(post, { liked: copy.liked_by_me, likes: copy.counts.likes });
                    if (hooks.hearts.stale.has(copy)) hooks.hearts.stale.add(post);
                }
                if (copy?.saved_by_me != null) hooks.reposts.apply(post, { saved: copy.saved_by_me, count: copy.counts.saves });
            },
            done() { reads.delete(read); },
        };
    }

    /** A grid read page by page (tag, sound, search videos), its tiles opening the player. */
    function gridController(host, title, fetchPage, emptyText) {
        const state = { posts: [], cursor: null, loading: false, failed: false, loaded: false };
        const sameSession = api.shareSession(api.account());
        const screen = host.closest(".fy-screen");
        const replies = replyTiles({ screen, api, mediaKeys, hooks, tiles: () => tilesIn(host, state.posts), draw: (post, tile) => tileMarkup(post, tile.dataset.fyListTile) });
        const live = () => sameSession() && host.isConnected && !screen.classList.contains("hidden");
        // A sort or scope change starts a new list: an answer for the old one is dropped.
        let generation = 0;
        async function more() {
            if (!live() || state.loading || (state.loaded && !state.cursor)) return null;
            state.loading = true;
            const mine = generation;
            const current = () => mine === generation && live();
            render();
            const reactions = trackReactions(current);
            try {
                const page = await fetchPage(state.cursor);
                if (!current()) return null;
                const keep = await playable(page);
                if (!current()) return null;
                const seen = new Set(state.posts.map((post) => post.id));
                const fresh = (page?.posts || []).filter(keep).filter((post) => !denies(post) && !seen.has(post.id));
                fresh.forEach(reactions.apply);
                state.posts.push(...fresh);
                state.cursor = page?.next_cursor || null;
                state.loaded = true;
                state.failed = false;
            } catch (error) {
                if (!current()) return null;
                if (isWebOff(error)) { hooks.turnOff(); return null; }
                state.failed = true;
            } finally {
                reactions.done();
                if (current()) { state.loading = false; render(); }
            }
            return state.failed ? null : state.posts;
        }
        function render() {
            if (!host.isConnected) return;
            if (!state.posts.length) {
                host.innerHTML = state.loading ? `<span class="fy-spinner fy-spinner-dark fy-more-spinner" role="status" aria-label="${DISCOVER_COPY.loadingPosts}"></span>`
                    : state.failed ? `<div class="fy-notice"><p>${DISCOVER_COPY.gridFailed}</p><button class="fy-state-button fy-state-button-dark" type="button" data-fy-grid-retry>${DISCOVER_COPY.tryAgain}</button></div>`
                    : state.loaded ? `<p class="fy-grid-empty">${esc(emptyText())}</p>` : "";
                return;
            }
            host.innerHTML = `<div class="fy-grid" role="list">${state.posts.map(tileMarkup).join("")}</div>
                ${state.failed ? `<div class="fy-notice"><p>${DISCOVER_COPY.gridFailed}</p><button class="fy-state-button fy-state-button-dark" type="button" data-fy-grid-retry>${DISCOVER_COPY.tryAgain}</button></div>`
                    : state.cursor ? `<button class="fy-state-button fy-state-button-dark fy-grid-more" type="button" data-fy-grid-more>${DISCOVER_COPY.loadMore}</button>` : ""}`;
            replies.sync();
        }
        host.addEventListener("click", (event) => {
            if (!live()) {
                event.stopPropagation();
                if (screen.isConnected && !screen.classList.contains("hidden")) closeScreen(screen);
                return;
            }
            if (event.target.closest("[data-fy-grid-retry]") || event.target.closest("[data-fy-grid-more]")) return void more();
            const tile = event.target.closest("[data-fy-list-tile]");
            if (!tile) return;
            const open = () => openPlayer(title, state.posts, Number(tile.dataset.fyListTile), more);
            const hero = heroes.get(host.closest(".fy-sound-screen"));
            if (hero) void hero.cover(open);
            else void open();
        });
        function prune() {
            if (!state.posts.some(denies)) return;
            state.posts = state.posts.filter(post => !denies(post));
            render();
        }
        grids.set(prune, () => live() ? state.posts : []);
        return { more, dispose() { generation++; grids.delete(prune); replies.stop(); }, reset() { generation += 1; Object.assign(state, { posts: [], cursor: null, loading: false, failed: false, loaded: false }); render(); } };
    }

    // ---- a challenge's Try it --------------------------------------------------------
    const tryButton = (attribute = "") => (selection()?.for_you_mode === "watch_only" ? "" : `<button class="fy-tag-try" type="button" data-fy-try${attribute}>${DISCOVER_COPY.tryIt}</button>`);

    // One at a time on a screen, whichever card (ForYouSoundLauncher's preparingId).
    const trying = new WeakSet();
    /** The camera (or the live game) for `challenge`, from its card or its tag's page; what couldn't open is said over `screen`. */
    async function tryIt(button, challenge, screen) {
        if (trying.has(screen)) return;
        trying.add(screen);
        button.disabled = true;
        stopPreview();
        const hidden = () => screen.classList.contains("hidden");
        async function start() {
            // HashtagCaption.captionPrefill, and the challenge the post answers.
            const forYou = { caption: `#${String(challenge.tag).toLowerCase().replace(/^[# ]+|[# ]+$/g, "")} `, challengeId: challenge.id };
            if (challenge.game_id) return (await hooks.playLiveGame(challenge.game_id, forYou)) ? null : DISCOVER_COPY.gameUnavailable;
            let example;
            try { example = ((await api.tagPosts(challenge.tag, {})).posts || []).find((post) => post.kind === "video" && post.sound); }
            catch (_) { return DISCOVER_COPY.exampleFailed; }
            const { tryChallenge } = await import("./post.js");
            return hidden() ? null : tryChallenge(forYou, example);
        }
        const problem = await start().catch((error) => userMessage(error));
        trying.delete(screen);
        button.disabled = false;
        if (problem && !hidden()) void alertSheet({ title: problem });
    }

    // ---- a tag's page ----------------------------------------------------------------
    async function openTag(tag) {
        stopPreview();
        const school = getSchoolName();
        const screen = screenElement("fy-screen fy-tag-screen", `#${tag}`);
        let sort = "top";
        let scope = "everywhere";
        screen.innerHTML = `<header class="fy-screen-bar"><button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.back}">${ICONS.back}</button><strong>#${esc(tag)}</strong><span></span></header>
            <div class="fy-discover-body">
                <div class="fy-tag-header" data-fy-tag-header><span class="fy-tag-mark" aria-hidden="true">#</span><h2>#${esc(tag)}</h2></div>
                <div class="fy-tag-switches"><div class="fy-segments" role="group">${["top", "recent"].map((value) => `<button type="button" data-fy-sort="${value}" aria-pressed="${value === sort}">${value === "top" ? DISCOVER_COPY.top : DISCOVER_COPY.recentSort}</button>`).join("")}</div>
                <div class="fy-segments" role="group">${["school", "everywhere"].map((value) => `<button type="button" data-fy-scope="${value}" aria-pressed="${value === scope}">${esc(value === "school" ? DISCOVER_COPY.atSchool(school) : DISCOVER_COPY.everywhere)}</button>`).join("")}</div></div>
                <div data-fy-tag-grid></div>
            </div>`;
        const grid = gridController(screen.querySelector("[data-fy-tag-grid]"), `#${tag}`,
            (cursor) => api.tagPosts(tag, { sort, scope, cursor }),
            () => (scope === "school" ? DISCOVER_COPY.noPostsAt(school) : DISCOVER_COPY.noPosts));
        let challenge = null;
        screen.addEventListener("click", (event) => {
            if (event.target.closest("[data-fy-close]")) return closeScreen(screen);
            const button = event.target.closest("[data-fy-try]");
            if (button) return void tryIt(button, challenge, screen);
            const sortButton = event.target.closest("[data-fy-sort]");
            const scopeButton = event.target.closest("[data-fy-scope]");
            const segment = sortButton || scopeButton;
            if (!segment) return;
            // Remember the old selection for the document's trusted-click
            // delegate since this control updates its pressed state in place.
            segment.dataset.haptic = segment.getAttribute("aria-pressed") === "true" ? "manual" : "selection";
            if (sortButton) sort = sortButton.dataset.fySort;
            if (scopeButton) scope = scopeButton.dataset.fyScope;
            screen.querySelectorAll("[data-fy-sort]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.fySort === sort)));
            screen.querySelectorAll("[data-fy-scope]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.fyScope === scope)));
            grid.reset();
            void grid.more();
        });
        openScreen(screen);
        void api.tag(tag).then((header) => {
            const host = screen.querySelector("[data-fy-tag-header]");
            if (!host || !header) return;
            challenge = header.challenge || null;
            host.innerHTML = `<span class="fy-tag-mark" aria-hidden="true">${esc(header.challenge?.emoji || "#")}</span><h2>#${esc(header.tag || tag)}</h2>
                <p class="fy-tag-count">${esc(countLine(header.posts_count || 0, "post", "posts"))}</p>
                ${challenge ? `<div class="fy-tag-challenge"><p>${esc(`${challenge.emoji} ${challenge.title}`)}</p>${challenge.description ? `<p>${esc(challenge.description)}</p>` : ""}</div>` : ""}
                ${challenge ? tryButton() : ""}`;
            if (challenge) tintChallenge(host.querySelector(".fy-tag-challenge"), challenge.color);
        }).catch((error) => {
            if (isWebOff(error)) { hooks.turnOff(); closeScreen(screen); return; }
            const host = screen.querySelector("[data-fy-tag-grid]");
            if (host && error?.status !== 404) host.innerHTML = `<div class="fy-notice"><p>${DISCOVER_COPY.tagFailed}</p></div>`;
        });
        void grid.more();
        await whenHidden(screen);
        grid.dispose();
        screen.remove();
    }

    // ---- a sound's page --------------------------------------------------------------
    async function openSound(soundId, from = null) {
        stopPreview();
        const screen = screenElement("fy-screen fy-sound-screen", DISCOVER_COPY.sound);
        screen.innerHTML = `<header class="fy-screen-bar"><button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.back}">${ICONS.back}</button><strong>${DISCOVER_COPY.sound}</strong><span></span></header>
            <div class="fy-discover-body"><div data-fy-sound-header><span class="fy-spinner fy-spinner-dark fy-more-spinner" role="status"></span></div><div data-fy-sound-grid></div></div>`;
        let detail = null;
        const grid = gridController(screen.querySelector("[data-fy-sound-grid]"), DISCOVER_COPY.sound, async cursor => {
            let page;
            try { page = await api.soundPosts(soundId, { cursor, signal: request.signal }); }
            catch (error) {
                if (current() && accessLost(error) && !isWebOff(error)) revoke();
                throw error;
            }
            if (!current()) return null;
            if (page?.for_you_off) { closeScreen(screen); hooks.turnOff(); return null; }
            return page;
        }, () => DISCOVER_COPY.noSoundPosts);
        function revoke() {
            // Discard the entire granted view, including any in-flight source
            // lookup. A fresh visit must ask the server for access again.
            request.abort();
            heroes.delete(screen);
            grid.dispose();
            screen.querySelector(".fy-discover-body").innerHTML = `<div class="fy-notice"><p>${DISCOVER_COPY.soundGone}</p></div>`;
        }
        let preparing = false;
        function paintUse() {
            const use = screen.querySelector("[data-fy-use-sound]");
            if (!use) return;
            use.disabled = detail.status !== "live" || preparing;
            use.setAttribute("aria-busy", String(preparing));
            use.innerHTML = preparing ? `<span class="fy-spinner fy-spinner-dark" aria-hidden="true"></span>`
                : detail.status === "processing" ? DISCOVER_COPY.processing : `${ICONS.music}<span>${DISCOVER_COPY.useSound}</span>`;
        }
        function paintSave(save) {
            const saved = detail.saved === true;
            save.setAttribute("aria-pressed", String(saved));
            save.setAttribute("aria-label", saved ? DISCOVER_COPY.savedRemove : DISCOVER_COPY.saveSound);
            save.innerHTML = `${uiIcon(saved ? "bookmark-filled" : "bookmark", "fy-icon")}<span>${saved ? DISCOVER_COPY.saved : DISCOVER_COPY.save}</span>`;
        }
        function paintName() {
            const host = screen.querySelector("[data-fy-sound-name]");
            const focused = host.contains(document.activeElement);
            host.innerHTML = nameMarkup(detail);
            if (focused) host.querySelector("button")?.focus({ preventScroll: true });
        }
        let naming = false;
        async function nameSound() {
            const title = await nameSheet(detail, request.signal);
            if (!title || naming || !current()) return;
            naming = true;
            try {
                const kept = await api.renameSound(soundId, title);
                if (!current()) return;
                detail.title = kept.title;
                paintName();
                const play = screen.querySelector("[data-fy-sound-play]");
                play.dataset.fySoundTitle = soundTitle(detail);
                paintPlay(play);
            } catch (error) {
                if (current() && isWebOff(error)) { closeScreen(screen); hooks.turnOff(); }
                else if (current() && accessLost(error)) revoke();
                else if (current()) void alertSheet({ title: DISCOVER_COPY.sound, message: userMessage(error, NAME_FAILED) });
            } finally { naming = false; }
        }
        function renderHeader() {
            const host = screen.querySelector("[data-fy-sound-header]");
            const title = soundTitle(detail);
            const length = soundDuration(detail.duration_ms);
            const stats = detail.status === "processing" ? DISCOVER_COPY.processing : countLine(detail.posts_count || 0, "post", "posts");
            const art = detail.artwork_url || detail.avatar_url;
            host.innerHTML = `<div class="fy-sound-header">
                <button class="fy-sound-hero" type="button" disabled data-haptic="light" data-fy-sound-play="${esc(detail.id)}" data-fy-sound-title="${esc(title)}">
                    <span class="fy-sound-artwork"><span class="fy-sound-disc-art">${art ? `<img src="${esc(art)}" alt="" decoding="async">` : ICONS.music}</span></span>
                    <span class="fy-sound-original" hidden>Original</span>
                    <span class="fy-sound-glyph"></span>
                </button>
                <div class="fy-sound-summary">
                    <div class="fy-sound-name" data-fy-sound-name></div>
                    ${detail.owner_username ? `<button class="fy-bio-mention" type="button" data-fy-sound-owner>@${esc(detail.owner_username)}</button>` : ""}
                    <p class="fy-tag-count">${esc(stats)}${length ? ` · ${length}` : ""}</p>
                </div>
                <div class="fy-sound-actions">
                    ${selection()?.for_you_mode === "watch_only" || detail.reusable === false ? "" : `<button class="fy-sound-use" type="button" data-fy-use-sound></button>`}
                    <button class="fy-sound-save" type="button" data-haptic="light" data-fy-save-sound></button>
                </div>
            </div>`;
            paintName();
            paintUse();
            paintSave(host.querySelector("[data-fy-save-sound]"));
            const button = host.querySelector("[data-fy-sound-play]");
            paintPlay(button);
            const hero = createSoundHero({ button, detail, signal: request.signal, current, denies, stopPreview: () => stopPreview(screen) });
            heroes.set(screen, {
                ...hero, revoke,
                recheck() {
                    if (blocked(detail.owner_identity_id)) revoke();
                    else hero.recheck();
                },
                refreshOrigin(id) {
                    const original = detail.origin_post_id;
                    if (!original || original === id) return;
                    // The sound outlives a deleted post. Keep the newly
                    // authorized track, but retire every copy of the clip.
                    detail.origin_post_id = null;
                    hero.dropOrigin(original);
                    hooks.removePost(original);
                },
            });
            return hero;
        }
        screen.addEventListener("click", async (event) => {
            if (event.target.closest("[data-fy-close]")) return closeScreen(screen);
            if (!current()) return;
            const play = event.target.closest("[data-fy-sound-play]");
            if (play) return void togglePreview(screen, play.dataset.fySoundPlay);
            if (event.target.closest("[data-fy-sound-owner]") && detail?.owner_identity_id) {
                return void heroes.get(screen)?.cover(() => hooks.openProfileById?.({ identityId: detail.owner_identity_id, current }));
            }
            if (event.target.closest("[data-fy-use-sound]") && detail && !preparing) {
                // The part heard here is the part recorded to.
                const startSeconds = heroes.get(screen)?.startSeconds() || 0;
                stopPreview(screen);
                preparing = true;
                paintUse();
                let problem = null;
                await heroes.get(screen)?.cover(async () => {
                    const { useThisSound } = await import("./post.js");
                    problem = await useThisSound(soundId, { startSeconds });
                }).catch(error => { problem = userMessage(error); });
                preparing = false;
                if (!current()) return;
                paintUse();
                if (problem) await alertSheet({ title: DISCOVER_COPY.useSoundFailed, message: problem });
                return;
            }
            if (event.target.closest("[data-fy-name-sound]") && detail) return void nameSound();
            if (event.target.closest("[data-fy-save-sound]") && detail) {
                const next = !detail.saved;
                const save = event.target.closest("[data-fy-save-sound]");
                save.disabled = true;
                try {
                    await api.saveSound(soundId, next);
                    if (!current()) return;
                    detail.saved = next;
                    paintSave(save);
                } catch (error) {
                    if (current() && isWebOff(error)) { closeScreen(screen); hooks.turnOff(); }
                    else if (current() && accessLost(error)) revoke();
                    else if (current()) void alertSheet({ title: DISCOVER_COPY.sound, message: userMessage(error) });
                } finally { save.disabled = false; }
            }
        });
        openScreen(screen);
        // Closing the page must return control immediately, even on a slow header.
        const request = new AbortController();
        const sameSession = api.shareSession(api.account());
        const current = () => !request.signal.aborted && sameSession() && screen.isConnected && !screen.classList.contains("hidden");
        void api.sound(soundId, { signal: request.signal }).then(async answer => {
            if (!current()) return;
            if (answer?.id !== soundId) return closeScreen(screen);
            if (blocked(answer.owner_identity_id)) return revoke();
            detail = answer;
            const hero = renderHeader();
            const posts = await grid.more();
            if (!current()) return;
            const video = posts && await soundVideo({ posts, detail, from, api, signal: request.signal, playable, denies, current });
            if (current()) hero.load(video);
        }).catch(error => {
            if (!current()) return;
            if (isWebOff(error)) { hooks.turnOff(); closeScreen(screen); }
            else screen.querySelector("[data-fy-sound-header]").innerHTML = `<div class="fy-notice"><p>${error?.status === 404 ? DISCOVER_COPY.soundGone : DISCOVER_COPY.soundFailed}</p></div>`;
        });
        await whenHidden(screen);
        request.abort();
        heroes.delete(screen);
        grid.dispose();
        stopPreview(screen);
        screen.remove();
    }

    // ---- Discover ----------------------------------------------------------------------
    let answered = false; // SearchV2Client.answered
    async function open() {
        const owner = getUserId();
        const sameSession = api.shareSession(owner);
        const school = getSchoolName();
        const screen = screenElement("fy-screen fy-discover-screen", DISCOVER_COPY.search);
        let query = "";
        let tab = "all";
        let searchTimer = null;
        let searchSerial = 0;
        let results = null;
        let home = null;
        let homeFailed = false;
        let recents = readRecents(owner);
        screen.innerHTML = `<header class="fy-screen-bar fy-discover-bar">
                <button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.back}">${ICONS.back}</button>
                <label class="fy-share-search-field">${ICONS.search}<input type="search" data-fy-discover-query placeholder="${esc(DISCOVER_COPY.placeholder(profilesEnabled(), answered))}" aria-label="${DISCOVER_COPY.search}" autocomplete="off" enterkeyhint="search"><button class="fy-search-clear" type="button" data-fy-discover-clear aria-label="${DISCOVER_COPY.clearSearch}" hidden>${ICONS.close}</button></label>
            </header>
            <div class="fy-discover-body" data-fy-discover-body></div>`;
        const body = screen.querySelector("[data-fy-discover-body]");
        const input = screen.querySelector("[data-fy-discover-query]");

        function section(title, inner, extra = "") {
            return `<section class="fy-discover-section"><div class="fy-section-title"><h2>${esc(title)}</h2>${extra}</div>${inner}</section>`;
        }

        function renderHome() {
            const parts = [];
            if (recents.length) parts.push(section(DISCOVER_COPY.recent, `<div class="fy-discover-list">${recents.map((item) => `<button class="fy-discover-row fy-discover-row-main" type="button" data-fy-recent="${esc(item)}">${ICON_CLOCK}<span class="fy-discover-row-text"><strong>${esc(item)}</strong></span></button>`).join("")}</div>`,
                `<button class="fy-sheet-text-button" type="button" data-fy-recents-clear>${DISCOVER_COPY.clear}</button>`));
            if (!home) {
                parts.push(homeFailed ? `<div class="fy-notice fy-discover-message"><strong>${DISCOVER_COPY.failedTitle}</strong><p>${DISCOVER_COPY.failedDetail}</p><button class="fy-state-button fy-state-button-dark" type="button" data-fy-discover-retry>${DISCOVER_COPY.tryAgain}</button></div>`
                    : `<span class="fy-spinner fy-spinner-dark fy-discover-loading" role="status" aria-label="${DISCOVER_COPY.loading}"></span>`);
                body.innerHTML = parts.join("");
                return;
            }
            const challenges = home.challenges || [];
            const tags = home.trending_tags || [];
            const trendingSounds = home.trending_sounds || [];
            const trendingIds = new Set(trendingSounds.map((item) => item.id));
            const popular = (home.sounds || []).filter((item) => !trendingIds.has(item.id));
            if (challenges.length) parts.push(section(DISCOVER_COPY.challenges, `<div class="fy-challenges">${challenges.map((item, index) => `<div class="fy-challenge"><button class="fy-challenge-open" type="button" data-fy-open-tag="${esc(item.tag)}">
                    <span class="fy-challenge-emoji" aria-hidden="true">${esc(item.emoji || "#")}</span><strong>${esc(item.title)}</strong>
                    <small>${esc(triedLine(item, school))}</small></button>${tryButton(`="${index}"`)}</div>`).join("")}</div>`));
            const atSchool = tags.filter((item) => item.scope !== "everywhere");
            const everywhere = tags.filter((item) => item.scope === "everywhere");
            if (atSchool.length) parts.push(section(DISCOVER_COPY.trendingAt(school), `<div class="fy-discover-list">${atSchool.map((item) => tagRow(item, { week: true })).join("")}</div>`));
            if (everywhere.length) parts.push(section(DISCOVER_COPY.trendingOnValid, `<div class="fy-discover-list">${everywhere.map((item) => tagRow(item, { week: true })).join("")}</div>`));
            if (trendingSounds.length) parts.push(section(DISCOVER_COPY.trendingSounds, `<div class="fy-discover-list">${trendingSounds.map((item) => soundRow(item, { trending: true })).join("")}</div>`));
            if (popular.length) parts.push(section(DISCOVER_COPY.popularSounds, `<div class="fy-discover-list">${popular.map((item) => soundRow(item)).join("")}</div>`));
            if (!challenges.length && !tags.length && !trendingSounds.length && !popular.length) parts.push(`<div class="fy-notice fy-discover-message"><strong>${DISCOVER_COPY.nothingTitle}</strong><p>${DISCOVER_COPY.nothingDetail}</p></div>`);
            body.innerHTML = parts.join("");
            body.querySelectorAll(".fy-challenge").forEach((card, index) => {
                tintChallenge(card, challenges[index].color);
                // More than its two lines: smaller, then cut short (minimumScaleFactor 0.8).
                const title = card.querySelector("strong");
                title.classList.toggle("is-tight", title.scrollHeight > title.clientHeight + 1);
            });
            body.querySelectorAll("[data-fy-sound-play]").forEach(paintPlay);
        }

        async function loadHome() {
            homeFailed = false;
            renderHome();
            try {
                const answer = await api.discover();
                if (!live()) return;
                home = answer || {};
            } catch (error) {
                if (!live()) return;
                if (isWebOff(error)) { hooks.turnOff(); closeScreen(screen); return; }
                homeFailed = true;
            }
            if (!query) renderHome();
        }

        const live = () => screen.isConnected && !screen.classList.contains("hidden") && sameSession();
        const videoGrid = '<div class="fy-grid" role="list" data-search-tiles></div><div data-search-footer></div>';
        const replies = replyTiles({
            screen, api, mediaKeys, hooks, draw: (post, tile) => tileMarkup(post, tile.dataset.fyListTile),
            tiles: () => tilesIn(body.querySelector("[data-search-tiles]"), results?.videos),
        });
        function paintVideos() {
            const grid = body.querySelector("[data-search-tiles]");
            if (!grid || !results?.videos) return;
            const offset = grid.childElementCount;
            const additions = results.videos.slice(offset);
            if (additions.length) grid.insertAdjacentHTML("beforeend", additions.map((post, i) => tileMarkup(post, offset + i)).join(""));
            replies.sync();
            const footer = body.querySelector("[data-search-footer]");
            footer.hidden = !results.cursor;
            footer.innerHTML = results.loading ? `<span class="fy-spinner fy-spinner-dark fy-more-spinner" role="status" aria-label="${DISCOVER_COPY.loadingPosts}"></span>`
                : results.pageFailed ? `<div class="fy-notice"><p>${DISCOVER_COPY.gridFailed}</p><button class="fy-state-button fy-state-button-dark" type="button" data-search-more>${DISCOVER_COPY.tryAgain}</button></div>`
                : results.cursor ? `<button class="fy-state-button fy-state-button-dark fy-grid-more" type="button" data-search-more>${DISCOVER_COPY.loadMore}</button>` : "";
        }

        // Top and Videos share the same paged grid. Each list tab has its
        // own search id and up to 20 results instead of Top’s five.
        function visibleList() {
            return results?.sections?.get(tab) || results;
        }

        async function loadSection(state, scope) {
            const current = () => live() && results === state;
            state.sections.set(scope, { loading: true });
            try {
                const answer = await api.search(state.text, { scope });
                if (!current()) return;
                if (answer?.support) return showSupport(answer);
                state.sections.set(scope, { top: answer.top, search_id: answer.search_id });
            } catch (error) {
                if (!current()) return;
                if (isWebOff(error)) {
                    if (state.playerScreen) closeScreen(state.playerScreen);
                    hooks.turnOff();
                    closeScreen(screen);
                    return;
                }
                state.sections.set(scope, { failed: true });
            }
            if (tab === scope) renderResults();
        }

        function renderResults() {
            const tabs = Object.entries(DISCOVER_COPY.tabs).filter(([key]) => key !== "accounts" || profilesEnabled());
            if (tab === "accounts" && !profilesEnabled()) tab = "all";
            const bar = `<div class="fy-search-tabs" role="tablist">${tabs.map(([value, label]) => `<button type="button" role="tab" data-haptic="${value === tab ? "manual" : "selection"}" data-fy-search-tab="${value}" aria-selected="${value === tab}">${label}</button>`).join("")}</div>`;
            function show(inner) {
                const focusTab = body.contains(document.activeElement) && document.activeElement.matches("[data-fy-search-tab], [data-fy-search-retry]");
                body.innerHTML = bar + inner;
                const selected = body.querySelector('[role="tab"][aria-selected="true"]');
                if (selected) selected.scrollIntoView({ block: "nearest", inline: "nearest" });
                if (focusTab) selected?.focus({ preventScroll: true });
            }
            if (results?.search_id && tab !== "all" && tab !== "videos" && !results.sections.has(tab)) {
                void loadSection(results, tab);
            }
            const answer = visibleList();
            if (!answer || answer.loading) return show(`<span class="fy-spinner fy-spinner-dark fy-discover-loading" role="status" aria-label="${DISCOVER_COPY.searching}"></span>`);
            if (answer.failed) return show(`<div class="fy-notice"><p>${DISCOVER_COPY.someFailed}</p><button class="fy-state-button fy-state-button-dark" type="button" data-fy-search-retry>${DISCOVER_COPY.tryAgain}</button></div>`);
            const top = answer.top || {};
            const accounts = profilesEnabled() ? (top.accounts || []).filter(item => !blocked(item.id)) : [];
            const tagsFound = top.tags || [];
            const sounds = top.sounds || [];
            const videos = results.videos || [];
            const q = results.query || query;
            let inner = "";
            if (tab === "all") {
                const parts = [];
                const seeAll = (name, label) => `<button class="fy-sheet-text-button" type="button" data-haptic="selection" data-fy-search-tab="${name}" aria-label="See all ${label.toLowerCase()}">${DISCOVER_COPY.seeAll}</button>`;
                if (accounts.length) parts.push(section(DISCOVER_COPY.tabs.accounts, `<div class="fy-discover-list">${accounts.slice(0, TOP_LIMIT).map(results.accounts.row).join("")}</div>`, seeAll("accounts", DISCOVER_COPY.tabs.accounts)));
                if (tagsFound.length) parts.push(section(DISCOVER_COPY.tabs.tags, `<div class="fy-discover-list">${tagsFound.slice(0, TOP_LIMIT).map((item) => tagRow(item)).join("")}</div>`, seeAll("tags", DISCOVER_COPY.tabs.tags)));
                if (sounds.length) parts.push(section(DISCOVER_COPY.tabs.sounds, `<div class="fy-discover-list">${sounds.slice(0, TOP_LIMIT).map((item) => soundRow(item)).join("")}</div>`, seeAll("sounds", DISCOVER_COPY.tabs.sounds)));
                if (videos.length || results.cursor) parts.push(section(DISCOVER_COPY.tabs.videos, videoGrid));
                inner = parts.length ? parts.join("") : `<p class="fy-grid-empty">${esc(DISCOVER_COPY.noResults(q))}</p>`;
            } else {
                const list = tab === "accounts" ? accounts.map(item => results.accounts.row(item)) : tab === "tags" ? tagsFound.map((item) => tagRow(item)) : tab === "sounds" ? sounds.map((item) => soundRow(item)) : null;
                if (list) inner = list.length ? `<div class="fy-discover-list">${list.join("")}</div>` : `<p class="fy-grid-empty">${esc(DISCOVER_COPY.noTab(DISCOVER_COPY.tabs[tab], q))}</p>`;
                else inner = videos.length || results.cursor ? videoGrid : `<p class="fy-grid-empty">${esc(DISCOVER_COPY.noTab(DISCOVER_COPY.tabs.videos, q))}</p>`;
            }
            show(inner);
            paintVideos();
            body.querySelectorAll("[data-fy-sound-play]").forEach(paintPlay);
        }

        // A tile reports its index in the combined grid and the search id of
        // the page that supplied it, even when two pages overlap (SearchModel).
        function appendVideos(state, answer, keep, reactions) {
            for (const post of answer.videos || []) {
                if (!post?.id || state.ids.has(post.id) || denies(post) || !keep(post)) continue;
                reactions.apply(post);
                state.ids.set(post.id, answer.search_id);
                state.videos.push(post);
            }
            const next = answer.videos_next_cursor;
            state.cursor = next && !state.seen.has(next) ? next : null;
        }

        function showSupport(answer) {
            const player = results?.playerScreen;
            const cleared = results = { query, top: {}, videos: [] };
            renderResults();
            // Back from the player would also pop a sheet opened in the same turn.
            if (player && history.state?.detail === player.id) {
                window.addEventListener("popstate", () => {
                    if (live() && results === cleared) supportPrompt(answer);
                }, { once: true });
                closeScreen(player);
            } else {
                if (player) closeScreen(player);
                supportPrompt(answer);
            }
        }

        // The player can reach the end while a Load more tap is in flight.
        function moreVideos(state, manual = false) {
            if (state.pending) return state.pending;
            const current = () => live() && results === state;
            if (!current() || !state.cursor || (state.pageFailed && !manual)) return Promise.resolve(null);
            state.pending = loadVideoPage(state, current).finally(() => { state.pending = null; });
            return state.pending;
        }

        async function loadVideoPage(state, current) {
            const cursor = state.cursor;
            state.loading = true;
            state.pageFailed = false;
            paintVideos();
            const reactions = trackReactions(current);
            try {
                let answer;
                try {
                    answer = await api.search(state.query, { cursor });
                } catch (error) {
                    // An expired cursor restarts at page one once per query.
                    if (!current() || state.restarted || error?.detail?.code !== "invalid_cursor") throw error;
                    state.restarted = true;
                    answer = await api.search(state.query);
                }
                if (!current()) return null;
                if (answer?.support) { showSupport(answer); return null; }
                const keep = await playable({ posts: answer.videos || [] });
                if (!current()) return null;
                state.seen.add(cursor);
                appendVideos(state, answer, keep, reactions);
                return state.videos;
            } catch (error) {
                if (!current()) return null;
                if (isWebOff(error)) {
                    if (state.playerScreen) closeScreen(state.playerScreen);
                    hooks.turnOff();
                    closeScreen(screen);
                    return null;
                }
                state.pageFailed = true;
                return null;
            } finally {
                reactions.done();
                state.loading = false;
                if (current()) {
                    if (!state.videos.length && !state.cursor) renderResults();
                    else paintVideos();
                }
            }
        }

        async function search(source = "typed") {
            const serial = ++searchSerial;
            const current = () => live() && serial === searchSerial;
            const text = query.trim();
            if (!text) { results = null; renderHome(); return; }
            results = null;
            renderResults();
            const reactions = trackReactions(current);
            try {
                const answer = await api.search(text, { scope: "all", source });
                if (!current()) return;
                if (answer?.support) return showSupport(answer);
                answered = true;
                input.placeholder = DISCOVER_COPY.placeholder(profilesEnabled(), true);
                const keep = await playable({ posts: answer.videos || [] });
                if (!current()) return;
                const accounts = createSearchAccounts({ selection, hooks, blocked, body,
                    current: () => live() && results?.accounts === accounts });
                results = {
                    accounts,
                    text, sections: new Map(), query: answer.query || text, top: answer.top, search_id: answer.search_id, videos: [], ids: new Map(), seen: new Set(),
                };
                appendVideos(results, answer, keep, reactions);
            } catch (error) {
                if (!current()) return;
                if (isWebOff(error)) { hooks.turnOff(); closeScreen(screen); return; }
                results = { failed: true };
            } finally { reactions.done(); }
            renderResults();
        }

        function reportTap(section, rank, targetId) {
            const id = section === "video" ? results?.ids?.get(targetId) : visibleList()?.search_id;
            if (id) void api.searchTap({ search_id: id, section, rank, target_id: String(targetId) }).catch(() => null);
        }

        function prune() {
            const hidden = visibleList()?.top?.accounts?.some(item => blocked(item.id));
            if (!hidden && !results?.videos?.some(denies)) return;
            results.videos = results.videos.filter(post => !denies(post));
            if (!results.videos.length && results.playerScreen) closeScreen(results.playerScreen);
            renderResults();
        }
        grids.set(prune, () => live() ? results?.videos || [] : []);
        const searchObserver = {
            changed: (id, state) => results?.accounts?.changed(id, state),
            reset() {
                input.value = "";
                input.dispatchEvent(new Event("input"));
            },
        };
        searches.add(searchObserver);

        input.addEventListener("input", () => {
            query = input.value;
            screen.querySelector("[data-fy-discover-clear]").hidden = !query;
            clearTimeout(searchTimer);
            searchSerial++;
            results = null;
            if (!query.trim()) { tab = "all"; return renderHome(); }
            if (!body.querySelector(".fy-search-tabs + .fy-discover-loading")) renderResults();
            searchTimer = setTimeout(() => void search("typed"), 300);
        });
        input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") { recents = rememberRecent(owner, query); clearTimeout(searchTimer); void search("typed"); }
        });
        screen.addEventListener("click", (event) => {
            if (!live() || event.target.closest("[data-fy-close]")) return closeScreen(screen);
            if (event.target.closest("[data-fy-discover-clear]")) { input.value = ""; input.dispatchEvent(new Event("input")); input.focus(); return; }
            if (event.target.closest("[data-fy-discover-retry]")) return void loadHome();
            if (event.target.closest("[data-fy-search-retry]")) {
                if (!results?.sections?.delete(tab)) return void search();
                return renderResults();
            }
            if (event.target.closest("[data-fy-recents-clear]")) { forgetRecents(owner); recents = []; return renderHome(); }
            const recent = event.target.closest("[data-fy-recent]");
            if (recent) { query = recent.dataset.fyRecent; input.value = query; screen.querySelector("[data-fy-discover-clear]").hidden = false; return void search("recent"); }
            if (event.target.closest("[data-search-more]") && results) return void moreVideos(results, true);
            const tabButton = event.target.closest("[data-fy-search-tab]");
            if (tabButton) {
                tab = tabButton.dataset.fySearchTab;
                screen.scrollTop = 0;
                return renderResults();
            }
            const play = event.target.closest("[data-fy-sound-play]");
            if (play) return void togglePreview(screen, play.dataset.fySoundPlay);
            const rankOf = (element) => [...element.parentElement.children].indexOf(element);
            const attempt = event.target.closest("[data-fy-try]");
            if (attempt) return void tryIt(attempt, home.challenges[attempt.dataset.fyTry], screen);
            const tagButton = event.target.closest("[data-fy-open-tag]");
            if (tagButton) { if (query) { reportTap("tag", rankOf(tagButton), tagButton.dataset.fyOpenTag); recents = rememberRecent(owner, query); } return void openTag(tagButton.dataset.fyOpenTag); }
            const soundButton = event.target.closest("[data-fy-open-sound]");
            if (soundButton) { if (query) { reportTap("sound", rankOf(soundButton.closest(".fy-discover-row")), soundButton.dataset.fyOpenSound); recents = rememberRecent(owner, query); } return void openSound(soundButton.dataset.fyOpenSound); }
            const follow = event.target.closest("[data-fy-search-follow]");
            if (follow && profilesEnabled() && live()) return void results?.accounts?.follow(follow.dataset.fySearchFollow);
            const account = event.target.closest("[data-fy-open-account]");
            if (account && profilesEnabled()) {
                stopPreview(screen);
                reportTap("account", rankOf(account.parentElement), account.dataset.fyOpenAccount);
                recents = rememberRecent(owner, query);
                return void hooks.openProfileById?.({ identityId: account.dataset.fyOpenAccount });
            }
            const tile = event.target.closest("[data-fy-list-tile]");
            if (tile && results?.videos?.length) {
                const index = Number(tile.dataset.fyListTile);
                const state = results;
                reportTap("video", index, state.videos[index].id);
                recents = rememberRecent(owner, query);
                void openPlayer(DISCOVER_COPY.tabs.videos, state.videos, index, () => moreVideos(state), state);
            }
        });
        openScreen(screen);
        void loadHome();
        input.focus({ preventScroll: true });
        await whenHidden(screen);
        clearTimeout(searchTimer);
        replies.stop();
        grids.delete(prune);
        searches.delete(searchObserver);
        stopPreview(screen);
        screen.remove();
    }

    // A creator profile can confirm a change while the search that opened
    // it still holds its own copy. Only update tiles still in those grids.
    function updateTiles(id, apply) {
        for (const read of reads) {
            if (!read.current()) continue;
            if (!read.changes.has(id)) read.changes.set(id, { id });
            apply(read.changes.get(id));
        }
        for (const posts of grids.values()) {
            const tile = posts().find(post => post.id === id);
            if (tile && !denies(tile)) apply(tile);
        }
    }

    return {
        open, openTag, openSound,
        players: () => [...players],
        likeChanged(id, state) {
            updateTiles(id, post => {
                hooks.hearts.apply(post, state);
                if (state.uncertain) hooks.hearts.stale.add(post);
            });
        },
        repostsChanged(id, state) {
            // Register the tile with the queue too, so a refused Undo rolls back.
            updateTiles(id, post => hooks.reposts.apply(post, state));
        },
        followChanged(id, state) { for (const search of searches) search.changed(id, state); },
        selectionChanged() {
            for (const posts of grids.values()) posts().forEach(hooks.hearts.invalidate);
            for (const search of searches) search.reset();
        },
        applyRemovals() {
            for (const prune of grids.keys()) prune();
            for (const hero of heroes.values()) hero.recheck();
        },
        /** Search in the For You header (FeedModeSwitch: the right-hand pair's last). */
        searchButtonMarkup: () => `<button class="fy-header-button" type="button" data-fy-discover aria-label="${DISCOVER_COPY.search}">${ICONS.search}</button>`,
        stopPreview,
    };
}
