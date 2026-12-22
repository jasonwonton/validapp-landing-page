// Discover, tag pages and sound pages, as the iPhone has them (six7 ios
// Views/Feed/ForYou/DiscoverScreen.swift, DiscoverSearchResultsView.swift,
// PostListScreens.swift, SoundPageScreen.swift, ForYouDiscoverParts.swift):
// - Discover: the search field, Recent, Challenges this week, Trending at
//   <school> / Trending on Valid, Trending sounds, Popular sounds;
// - typing: search v2 (Top, Videos, Accounts, Tags, Sounds), the support
//   card for a self-harm search, and each tap reported (search/tap);
// - a tag's page (Top / Recent, At <school> / Everywhere) and a sound's
//   page (Save sound), each a grid that opens the feed's own player.
// Not here: Try it and Use this sound (they start a post: posting).
//
// The tag, sound, Discover and search posts are read under the feed's web
// contract (browser-playable media, 404 for_you_web_off): see the server's
// docs/for-you-web.md. The words are the iPhone's.

import { COPY, formatShort } from "./model.js";
import { ICONS, avatarMarkup, esc } from "./view.js";
import { createPostPlayer } from "./controller.js";
import { isWebOff } from "./contract.js";
import { screenElement, whenHidden } from "./profile.js";
import { supportPrompt } from "./support.js";

export const DISCOVER_COPY = Object.freeze({
    search: "Search",
    placeholder: (profiles) => (profiles ? "Search For You profiles, tags and sounds" : "Search tags and sounds"),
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
    soundFailed: "Couldn't load this sound",
    soundGone: "This sound isn't available",
    noSoundPosts: "No posts with this sound yet",
    processing: "Processing…",
    saveSound: "Save sound",
    saved: "Saved",
    originalSound: "original sound",
    sound: "Sound",
    loadMore: "Load more",
    gridFailed: "Couldn't load these posts",
});

const RECENTS_MAX = 10;
const countLine = (count, one, many) => `${formatShort(count)} ${Number(count) === 1 ? one : many}`;
export const soundDetail = (sound) => {
    const posts = countLine(sound.posts_count || 0, "post", "posts");
    return sound.owner_username ? `@${sound.owner_username} · ${posts}` : posts;
};
export const trendingSoundLine = (sound) => {
    const uses = `${formatShort(sound.week_uses || 0)} ${Number(sound.week_uses) === 1 ? "use" : "uses"} this week`;
    return sound.owner_username ? `@${sound.owner_username} · ${uses}` : uses;
};
const soundTitle = (sound) => (String(sound.title || "").trim() || DISCOVER_COPY.originalSound);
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

const ICON_CLOCK = '<svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v3.8h3.8M12 8v4.5l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_UP = '<svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 6 20 18H4Z" fill="currentColor"/></svg>';
const ICON_PAUSE = '<svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>';

function trendMark(trend) {
    if (trend === "up") return `<span class="fy-trend" role="img" aria-label="${DISCOVER_COPY.rising}">${ICON_UP}</span>`;
    if (trend === "new") return `<span class="fy-trend" role="img" aria-label="${DISCOVER_COPY.new}">new</span>`;
    return "";
}

function tileMarkup(post, index) {
    const media = post.media?.[0] || {};
    const image = media.thumbnail_url || (post.kind === "carousel" ? media.url : null);
    const views = Number(post.counts?.views) || 0;
    return `<button class="fy-tile" type="button" data-fy-list-tile="${index}" aria-label="${esc(`Post by @${post.owner?.username || ""}, ${views} views`)}">
        ${image ? `<img src="${esc(image)}" alt="" decoding="async" loading="lazy" width="240" height="320">` : ""}
        <span class="fy-tile-views">${ICONS.play}${formatShort(views)}</span>
    </button>`;
}

/**
 * @param {object} options the For You context the screens need
 */
export function createDiscover({ api, getUserId, getSchoolName = () => null, selection, sound, mediaKeys, outbox, hooks, playable, openScreen, closeScreen, profilesEnabled = () => true }) {
    const audio = new Audio();
    let playingSound = null;
    audio.addEventListener("ended", () => { playingSound = null; document.querySelectorAll("[data-fy-sound-play]").forEach(paintPlay); });

    function paintPlay(button) {
        const on = button.dataset.fySoundPlay === playingSound;
        button.innerHTML = on ? ICON_PAUSE : ICONS.play;
        button.setAttribute("aria-label", `${on ? "Pause" : "Play"} ${button.dataset.fySoundTitle}`);
    }

    async function togglePreview(soundId, title) {
        if (playingSound === soundId) { audio.pause(); playingSound = null; }
        else {
            try {
                const detail = await api.sound(soundId);
                if (!detail?.audio_url) return;
                if (detail.audio_request_headers) mediaKeys.handHeaders(detail.audio_url, detail.audio_request_headers);
                audio.src = detail.audio_url;
                playingSound = soundId;
                await audio.play();
            } catch (_) { playingSound = null; }
        }
        document.querySelectorAll("[data-fy-sound-play]").forEach(paintPlay);
    }

    function soundRow(item, { trending = false } = {}) {
        const title = soundTitle(item);
        return `<div class="fy-discover-row">
            <button class="fy-discover-row-main" type="button" data-fy-open-sound="${esc(item.id)}">
                <span class="fy-sound-art">${item.artwork_url || item.avatar_url ? `<img src="${esc(item.artwork_url || item.avatar_url)}" alt="" decoding="async">` : ICONS.music}</span>
                <span class="fy-discover-row-text"><strong>${esc(title)}</strong><small>${esc(trending ? trendingSoundLine(item) : soundDetail(item))}</small></span>
                ${trending ? trendMark(item.trend) : ""}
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

    function accountRow(item) {
        return `<button class="fy-discover-row fy-discover-row-main" type="button" data-fy-open-account="${esc(item.id)}">
            ${avatarMarkup({ ...item, user_id: item.id, identity_kind: "alt" }, { size: "row" })}
            <span class="fy-discover-row-text"><strong>@${esc(item.username)}</strong>${item.bio ? `<small>${esc(item.bio)}</small>` : ""}</span>
        </button>`;
    }

    // ---- a grid's posts in the feed's player --------------------------------------------
    async function openPlayer(title, posts, index, more = null) {
        const screen = screenElement("fy-list-screen", title);
        screen.innerHTML = `<div class="fy-pager" data-fy-pager role="feed" aria-label="${esc(title)}" tabindex="-1"></div>
            <header class="fy-list-bar"><button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.back}">${ICONS.back}</button><strong>${esc(title)}</strong><span></span></header>`;
        const root = screen.querySelector("[data-fy-pager]");
        const player = createPostPlayer({
            root, api, mediaKeys, outbox, selection, visits: null, sound,
            hooks: { ...hooks, nearEnd: (at, total) => { if (more && at >= total - 4) void more().then((next) => next && player.setPosts(next.slice(), { end: null })); }, retryEnd: () => null },
        });
        screen.addEventListener("click", (event) => { if (event.target.closest("[data-fy-close]")) closeScreen(screen); });
        openScreen(screen);
        player.setPosts(posts.slice(), { end: null });
        requestAnimationFrame(() => {
            player.pager.scrollToIndex(index, { smooth: false });
            requestAnimationFrame(() => { if (!document.hidden) player.show(); root.focus({ preventScroll: true }); });
        });
        await whenHidden(screen);
        player.destroy();
        screen.remove();
    }

    /** A grid read page by page (tag, sound, search videos), its tiles opening the player. */
    function gridController(host, title, fetchPage, emptyText) {
        const state = { posts: [], cursor: null, loading: false, failed: false, loaded: false };
        // A sort or scope change starts a new list: an answer for the old one is dropped.
        let generation = 0;
        async function more() {
            if (state.loading || (state.loaded && !state.cursor)) return null;
            state.loading = true;
            const mine = generation;
            render();
            try {
                const owner = getUserId();
                const page = await fetchPage(state.cursor);
                if (getUserId() !== owner || mine !== generation) return null;
                const keep = await playable(page);
                if (mine !== generation) return null;
                const seen = new Set(state.posts.map((post) => post.id));
                state.posts.push(...(page?.posts || []).filter(keep).filter((post) => !seen.has(post.id)));
                state.cursor = page?.next_cursor || null;
                state.loaded = true;
                state.failed = false;
            } catch (error) {
                if (isWebOff(error)) { hooks.turnOff(); return null; }
                state.failed = true;
            } finally {
                if (mine === generation) { state.loading = false; render(); }
            }
            return state.posts;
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
        }
        host.addEventListener("click", (event) => {
            if (event.target.closest("[data-fy-grid-retry]") || event.target.closest("[data-fy-grid-more]")) return void more();
            const tile = event.target.closest("[data-fy-list-tile]");
            if (tile) void openPlayer(title, state.posts, Number(tile.dataset.fyListTile), more);
        });
        return { more, reset() { generation += 1; Object.assign(state, { posts: [], cursor: null, loading: false, failed: false, loaded: false }); render(); } };
    }

    // ---- a tag's page ----------------------------------------------------------------
    async function openTag(tag) {
        const school = getSchoolName();
        const screen = screenElement("fy-screen fy-tag-screen", `#${tag}`);
        let sort = "top";
        let scope = "everywhere";
        screen.innerHTML = `<header class="fy-screen-bar"><button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.back}">${ICONS.back}</button><strong>#${esc(tag)}</strong><span></span></header>
            <div class="fy-discover-body">
                <div class="fy-tag-header" data-fy-tag-header><h2>#${esc(tag)}</h2></div>
                <div class="fy-segments" role="group">${["top", "recent"].map((value) => `<button type="button" data-fy-sort="${value}" aria-pressed="${value === sort}">${value === "top" ? DISCOVER_COPY.top : DISCOVER_COPY.recentSort}</button>`).join("")}</div>
                <div class="fy-segments" role="group">${["school", "everywhere"].map((value) => `<button type="button" data-fy-scope="${value}" aria-pressed="${value === scope}">${esc(value === "school" ? DISCOVER_COPY.atSchool(school) : DISCOVER_COPY.everywhere)}</button>`).join("")}</div>
                <div data-fy-tag-grid></div>
            </div>`;
        const grid = gridController(screen.querySelector("[data-fy-tag-grid]"), `#${tag}`,
            (cursor) => api.tagPosts(tag, { sort, scope, cursor }),
            () => (scope === "school" ? DISCOVER_COPY.noPostsAt(school) : DISCOVER_COPY.noPosts));
        screen.addEventListener("click", (event) => {
            if (event.target.closest("[data-fy-close]")) return closeScreen(screen);
            const sortButton = event.target.closest("[data-fy-sort]");
            const scopeButton = event.target.closest("[data-fy-scope]");
            if (!sortButton && !scopeButton) return;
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
            host.innerHTML = `<h2>#${esc(header.tag || tag)}</h2>
                <p class="fy-tag-count">${esc(countLine(header.posts_count || 0, "post", "posts"))}</p>
                ${header.challenge ? `<p class="fy-tag-challenge">${esc(`${header.challenge.emoji} ${header.challenge.title}`)}</p>` : ""}`;
        }).catch((error) => {
            if (isWebOff(error)) { hooks.turnOff(); closeScreen(screen); return; }
            const host = screen.querySelector("[data-fy-tag-grid]");
            if (host && error?.status !== 404) host.innerHTML = `<div class="fy-notice"><p>${DISCOVER_COPY.tagFailed}</p></div>`;
        });
        void grid.more();
        await whenHidden(screen);
        screen.remove();
    }

    // ---- a sound's page --------------------------------------------------------------
    async function openSound(soundId) {
        const screen = screenElement("fy-screen fy-sound-screen", DISCOVER_COPY.sound);
        screen.innerHTML = `<header class="fy-screen-bar"><button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.back}">${ICONS.back}</button><strong>${DISCOVER_COPY.sound}</strong><span></span></header>
            <div class="fy-discover-body"><div data-fy-sound-header><span class="fy-spinner fy-spinner-dark fy-more-spinner" role="status"></span></div><div data-fy-sound-grid></div></div>`;
        let detail = null;
        const grid = gridController(screen.querySelector("[data-fy-sound-grid]"), DISCOVER_COPY.sound, (cursor) => api.soundPosts(soundId, { cursor }), () => DISCOVER_COPY.noSoundPosts);
        function renderHeader() {
            const host = screen.querySelector("[data-fy-sound-header]");
            const title = soundTitle(detail);
            host.innerHTML = `<div class="fy-sound-header">
                <span class="fy-sound-art fy-sound-art-large">${detail.artwork_url || detail.avatar_url ? `<img src="${esc(detail.artwork_url || detail.avatar_url)}" alt="" decoding="async">` : ICONS.music}</span>
                <h2>${esc(title)}</h2>
                ${detail.owner_username ? `<button class="fy-bio-mention" type="button" data-fy-sound-owner>@${esc(detail.owner_username)}</button>` : ""}
                <p class="fy-tag-count">${detail.status === "processing" ? DISCOVER_COPY.processing : esc(countLine(detail.posts_count || 0, "post", "posts"))}</p>
                <div class="fy-sound-actions">
                    <button class="fy-icon-button fy-sound-play" type="button" data-fy-sound-play="${esc(detail.id)}" data-fy-sound-title="${esc(title)}" aria-label="Play ${esc(title)}">${ICONS.play}</button>
                    <button class="fy-share-profile-button fy-sound-save" type="button" data-fy-save-sound aria-pressed="${detail.saved === true}">${detail.saved ? DISCOVER_COPY.saved : DISCOVER_COPY.saveSound}</button>
                </div>
            </div>`;
        }
        screen.addEventListener("click", async (event) => {
            if (event.target.closest("[data-fy-close]")) return closeScreen(screen);
            const play = event.target.closest("[data-fy-sound-play]");
            if (play) return void togglePreview(play.dataset.fySoundPlay, play.dataset.fySoundTitle);
            if (event.target.closest("[data-fy-sound-owner]") && detail?.owner_identity_id) return void hooks.openProfileById?.({ identityId: detail.owner_identity_id });
            if (event.target.closest("[data-fy-save-sound]") && detail) {
                const next = !detail.saved;
                try { await api.saveSound(soundId, next); detail.saved = next; renderHeader(); } catch (_) { /* stays as it was */ }
            }
        });
        openScreen(screen);
        try {
            detail = await api.sound(soundId);
            renderHeader();
            void grid.more();
        } catch (error) {
            if (isWebOff(error)) { hooks.turnOff(); closeScreen(screen); }
            else screen.querySelector("[data-fy-sound-header]").innerHTML = `<div class="fy-notice"><p>${error?.status === 404 ? DISCOVER_COPY.soundGone : DISCOVER_COPY.soundFailed}</p></div>`;
        }
        await whenHidden(screen);
        if (playingSound === soundId) { audio.pause(); playingSound = null; }
        screen.remove();
    }

    // ---- Discover ----------------------------------------------------------------------
    async function open() {
        const owner = getUserId();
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
                <label class="fy-share-search-field">${ICONS.search}<input type="search" data-fy-discover-query placeholder="${esc(DISCOVER_COPY.placeholder(profilesEnabled()))}" aria-label="${DISCOVER_COPY.search}" autocomplete="off" enterkeyhint="search"><button class="fy-search-clear" type="button" data-fy-discover-clear aria-label="${DISCOVER_COPY.clearSearch}" hidden>${ICONS.close}</button></label>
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
            if (challenges.length) parts.push(section(DISCOVER_COPY.challenges, `<div class="fy-challenges">${challenges.map((item) => `<button class="fy-challenge" type="button" data-fy-open-tag="${esc(item.tag)}">
                    <span class="fy-challenge-emoji" aria-hidden="true">${esc(item.emoji)}</span><strong>${esc(item.title)}</strong><small>#${esc(item.tag)}</small>
                    <small>${esc(countLine(item.posts_count || 0, "post", "posts"))}</small></button>`).join("")}</div>`));
            const atSchool = tags.filter((item) => item.scope !== "everywhere");
            const everywhere = tags.filter((item) => item.scope === "everywhere");
            if (atSchool.length) parts.push(section(DISCOVER_COPY.trendingAt(school), `<div class="fy-discover-list">${atSchool.map((item) => tagRow(item, { week: true })).join("")}</div>`));
            if (everywhere.length) parts.push(section(DISCOVER_COPY.trendingOnValid, `<div class="fy-discover-list">${everywhere.map((item) => tagRow(item, { week: true })).join("")}</div>`));
            if (trendingSounds.length) parts.push(section(DISCOVER_COPY.trendingSounds, `<div class="fy-discover-list">${trendingSounds.map((item) => soundRow(item, { trending: true })).join("")}</div>`));
            if (popular.length) parts.push(section(DISCOVER_COPY.popularSounds, `<div class="fy-discover-list">${popular.map((item) => soundRow(item)).join("")}</div>`));
            if (!challenges.length && !tags.length && !trendingSounds.length && !popular.length) parts.push(`<div class="fy-notice fy-discover-message"><strong>${DISCOVER_COPY.nothingTitle}</strong><p>${DISCOVER_COPY.nothingDetail}</p></div>`);
            body.innerHTML = parts.join("");
            body.querySelectorAll("[data-fy-sound-play]").forEach(paintPlay);
        }

        async function loadHome() {
            homeFailed = false;
            renderHome();
            try {
                const answer = await api.discover();
                if (getUserId() !== owner) return;
                home = answer || {};
            } catch (error) {
                if (isWebOff(error)) { hooks.turnOff(); closeScreen(screen); return; }
                homeFailed = true;
            }
            if (!query) renderHome();
        }

        function renderResults() {
            const tabs = Object.entries(DISCOVER_COPY.tabs);
            const bar = `<div class="fy-search-tabs" role="tablist">${tabs.map(([value, label]) => `<button type="button" role="tab" data-fy-search-tab="${value}" aria-selected="${value === tab}">${label}</button>`).join("")}</div>`;
            if (!results) { body.innerHTML = `${bar}<span class="fy-spinner fy-spinner-dark fy-discover-loading" role="status" aria-label="${DISCOVER_COPY.searching}"></span>`; return; }
            if (results.failed) { body.innerHTML = `${bar}<div class="fy-notice"><p>${DISCOVER_COPY.someFailed}</p><button class="fy-state-button fy-state-button-dark" type="button" data-fy-search-retry>${DISCOVER_COPY.tryAgain}</button></div>`; return; }
            const top = results.top || {};
            const accounts = top.accounts || [];
            const tagsFound = top.tags || [];
            const sounds = top.sounds || [];
            const videos = results.videos || [];
            const q = results.query || query;
            let inner = "";
            if (tab === "all") {
                const parts = [];
                const seeAll = (name, label) => `<button class="fy-sheet-text-button" type="button" data-fy-search-tab="${name}" aria-label="See all ${label.toLowerCase()}">${DISCOVER_COPY.seeAll}</button>`;
                if (accounts.length) parts.push(section(DISCOVER_COPY.tabs.accounts, `<div class="fy-discover-list">${accounts.slice(0, 3).map(accountRow).join("")}</div>`, seeAll("accounts", DISCOVER_COPY.tabs.accounts)));
                if (tagsFound.length) parts.push(section(DISCOVER_COPY.tabs.tags, `<div class="fy-discover-list">${tagsFound.slice(0, 3).map((item) => tagRow(item)).join("")}</div>`, seeAll("tags", DISCOVER_COPY.tabs.tags)));
                if (sounds.length) parts.push(section(DISCOVER_COPY.tabs.sounds, `<div class="fy-discover-list">${sounds.slice(0, 3).map((item) => soundRow(item)).join("")}</div>`, seeAll("sounds", DISCOVER_COPY.tabs.sounds)));
                if (videos.length) parts.push(section(DISCOVER_COPY.tabs.videos, `<div class="fy-grid" role="list">${videos.slice(0, 6).map(tileMarkup).join("")}</div>`, seeAll("videos", DISCOVER_COPY.tabs.videos)));
                inner = parts.length ? parts.join("") : `<p class="fy-grid-empty">${esc(DISCOVER_COPY.noResults(q))}</p>`;
            } else {
                const list = tab === "accounts" ? accounts.map(accountRow) : tab === "tags" ? tagsFound.map((item) => tagRow(item)) : tab === "sounds" ? sounds.map((item) => soundRow(item)) : null;
                if (list) inner = list.length ? `<div class="fy-discover-list">${list.join("")}</div>` : `<p class="fy-grid-empty">${esc(DISCOVER_COPY.noTab(DISCOVER_COPY.tabs[tab], q))}</p>`;
                else inner = videos.length ? `<div class="fy-grid" role="list">${videos.map(tileMarkup).join("")}</div>` : `<p class="fy-grid-empty">${esc(DISCOVER_COPY.noTab(DISCOVER_COPY.tabs.videos, q))}</p>`;
            }
            body.innerHTML = `${bar}${inner}`;
            body.querySelectorAll("[data-fy-sound-play]").forEach(paintPlay);
        }

        async function search(source = "typed") {
            const serial = ++searchSerial;
            const text = query.trim();
            if (!text) { results = null; renderHome(); return; }
            results = null;
            renderResults();
            try {
                const answer = await api.search(text, { scope: "all", source });
                if (serial !== searchSerial || getUserId() !== owner) return;
                // A self-harm search: the support card, and nothing else.
                if (answer?.support) { supportPrompt(answer); results = { query: text, top: {}, videos: [] }; }
                else {
                    const keep = await playable({ posts: answer?.videos || [] });
                    if (serial !== searchSerial || getUserId() !== owner) return;
                    results = { ...answer, videos: (answer?.videos || []).filter(keep) };
                }
            } catch (error) {
                if (isWebOff(error)) { hooks.turnOff(); closeScreen(screen); return; }
                if (serial !== searchSerial) return;
                results = { failed: true };
            }
            renderResults();
        }

        function reportTap(section, rank, targetId) {
            if (results?.search_id) void api.searchTap({ search_id: results.search_id, section, rank, target_id: String(targetId) }).catch(() => null);
        }

        input.addEventListener("input", () => {
            query = input.value;
            screen.querySelector("[data-fy-discover-clear]").hidden = !query;
            clearTimeout(searchTimer);
            if (!query.trim()) { searchSerial += 1; results = null; return renderHome(); }
            searchTimer = setTimeout(() => void search("typed"), 300);
        });
        input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") { recents = rememberRecent(owner, query); clearTimeout(searchTimer); void search("typed"); }
        });
        screen.addEventListener("click", (event) => {
            if (event.target.closest("[data-fy-close]")) return closeScreen(screen);
            if (event.target.closest("[data-fy-discover-clear]")) { input.value = ""; input.dispatchEvent(new Event("input")); input.focus(); return; }
            if (event.target.closest("[data-fy-discover-retry]")) return void loadHome();
            if (event.target.closest("[data-fy-search-retry]")) return void search();
            if (event.target.closest("[data-fy-recents-clear]")) { forgetRecents(owner); recents = []; return renderHome(); }
            const recent = event.target.closest("[data-fy-recent]");
            if (recent) { query = recent.dataset.fyRecent; input.value = query; screen.querySelector("[data-fy-discover-clear]").hidden = false; return void search("recent"); }
            const tabButton = event.target.closest("[data-fy-search-tab]");
            if (tabButton) { tab = tabButton.dataset.fySearchTab; return renderResults(); }
            const play = event.target.closest("[data-fy-sound-play]");
            if (play) return void togglePreview(play.dataset.fySoundPlay, play.dataset.fySoundTitle);
            const rankOf = (element) => [...element.parentElement.children].indexOf(element);
            const tagButton = event.target.closest("[data-fy-open-tag]");
            if (tagButton) { if (query) { reportTap("tag", rankOf(tagButton), tagButton.dataset.fyOpenTag); recents = rememberRecent(owner, query); } return void openTag(tagButton.dataset.fyOpenTag); }
            const soundButton = event.target.closest("[data-fy-open-sound]");
            if (soundButton) { if (query) { reportTap("sound", rankOf(soundButton.closest(".fy-discover-row")), soundButton.dataset.fyOpenSound); recents = rememberRecent(owner, query); } return void openSound(soundButton.dataset.fyOpenSound); }
            const account = event.target.closest("[data-fy-open-account]");
            if (account) { reportTap("account", rankOf(account), account.dataset.fyOpenAccount); recents = rememberRecent(owner, query); return void hooks.openProfileById?.({ identityId: account.dataset.fyOpenAccount }); }
            const tile = event.target.closest("[data-fy-list-tile]");
            if (tile && results?.videos?.length) { const index = Number(tile.dataset.fyListTile); reportTap("video", index, results.videos[index]?.id); recents = rememberRecent(owner, query); void openPlayer(DISCOVER_COPY.tabs.videos, results.videos, index); }
        });
        openScreen(screen);
        void loadHome();
        input.focus({ preventScroll: true });
        await whenHidden(screen);
        audio.pause();
        playingSound = null;
        screen.remove();
    }

    return {
        open, openTag, openSound,
        /** Search in the For You header (FeedModeSwitch: the right-hand pair's last). */
        searchButtonMarkup: () => `<button class="fy-header-button" type="button" data-fy-discover aria-label="${DISCOVER_COPY.search}">${ICONS.search}</button>`,
        reset() { audio.pause(); playingSound = null; },
    };
}
