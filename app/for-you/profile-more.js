// Someone else's For You profile, the parts beyond the header and grid
// (six7 ios Views/Profile/AltPostProfileScreen.swift and its pieces):
// - the bell, "Notify me when @x posts" (ForYouPostBellButton, ForYouPostBell);
// - Share profile (the Share sheet with the profile's link);
// - the photo full screen (ForYouProfilePhotoFullScreen);
// - the bio's @mentions, which open that profile (ForYouBioText);
// - the favorite song card (ForYouFavoriteSongCard);
// - Followers | Following (ForYouPublicFollowListsScreen, ForYouFollowListParts,
//   ForYouPublicFollowListModel, PostingIdentityFollowsAPI);
// - "Couldn't load profile" (ProfileLoadErrorCard).
// The words are the iPhone's.

import { confirmSheet } from "../ui-dialogs.js";
import { COPY, formatShort } from "./model.js";
import { ICONS, avatarMarkup, esc } from "./view.js";
import { openSheet } from "./sheets.js";

export const PROFILE_MORE_COPY = Object.freeze({
    shareProfile: "Share profile",
    bellOn: (handle) => `You’ll get a notification when @${handle} posts.`,
    bellOff: (handle) => `You won’t get notifications for @${handle}’s posts.`,
    bellLabel: (handle) => `Post notifications for @${handle}`,
    loadFailedTitle: "Couldn't load profile",
    loadFailedDetail: "Check your connection, then try again.",
    tryAgain: "Try again",
    followers: "Followers",
    following: "Following",
    peopleYouKnow: "People you know",
    everyoneElse: "Everyone else",
    search: "Search",
    clearSearch: "Clear search",
    sortBy: "Sort by",
    sorts: { default: "Default", newest: "Date followed: Newest", oldest: "Date followed: Oldest" },
    listFailed: "Couldn’t load this list.",
    noMatches: "No one matches.",
    noFollowers: "No followers to show.",
    noFollowing: "Not following anyone to show.",
    hidden: (handle) => `@${handle} keeps this private.`,
    privateProfile: "This profile is private. Follow it to see who follows it.",
    unavailable: "This list isn’t available.",
    known: { friend: "Friend", follows_you: "Follows you", following: "Following" },
    mutual: "Mutual",
    you: "You",
    follow: "Follow",
    requested: "Requested",
    unfollow: "Unfollow",
    block: "Block",
    blockTitle: "Block their For You profiles?",
    close: "Close",
    moreFor: (handle) => `More options for @${handle}`,
});

export function knownLine(page) {
    const count = Number(page?.known_count || 0);
    const names = (page?.known_preview || []).slice(0, 2).map((name) => `@${name}`);
    if (!count || !names.length) return null;
    const others = count - names.length;
    const word = others === 1 ? "other" : "others";
    if (names.length === 1) return others ? `Followed by ${names[0]} and ${others} ${word} you know` : `Followed by ${names[0]}`;
    return others ? `Followed by ${names[0]}, ${names[1]} and ${others} ${word} you know` : `Followed by ${names[0]} and ${names[1]}`;
}

export function newPostsLabel(count) {
    const value = Number(count || 0);
    if (value <= 0) return null;
    if (value === 1) return "1 new post";
    return value >= 9 ? "9+ new posts" : `${value} new posts`;
}

/** Splits a bio into text and the server's @mentions (by handle), as ForYouBioText links them. */
export function bioMarkup(bio, mentions = []) {
    const byHandle = new Map((mentions || []).filter((item) => item?.username && item.identity_id)
        .map((item) => [String(item.username).toLowerCase(), item.identity_id]));
    return String(bio || "").split(/(@[A-Za-z0-9._]{0,29}[A-Za-z0-9_])/g).map((part) => {
        const id = part.startsWith("@") ? byHandle.get(part.slice(1).toLowerCase()) : null;
        return id ? `<button class="fy-bio-mention" type="button" data-fy-mention="${esc(id)}">${esc(part)}</button>` : esc(part);
    }).join("");
}

/** The favorite song card, only when the server says it is showable (`status: ok`). */
export function favoriteSongMarkup(song) {
    if (!song || (song.status && song.status !== "ok") || !song.title) return "";
    const provider = song.provider === "apple" ? "Apple Music" : "Spotify";
    const link = song.provider === "apple" ? song.link_url : (song.track_id ? `https://open.spotify.com/track/${encodeURIComponent(song.track_id)}` : song.link_url);
    if (!link || !/^https:\/\//.test(link)) return "";
    return `<a class="fy-song" href="${esc(link)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(`${song.title}${song.artist ? `, ${song.artist}` : ""}, ${provider}`)}">
        ${song.artwork_url ? `<img class="fy-song-art" src="${esc(song.artwork_url)}" alt="" width="48" height="48" decoding="async">` : `<span class="fy-song-art"></span>`}
        <span class="fy-song-text"><strong>${esc(song.title)}</strong>${song.artist ? `<small>${esc(song.artist)}</small>` : ""}</span>
        <span class="fy-song-provider">${provider}</span>
    </a>`;
}

/** The bell beside ⋯: shown while the profile is followed and the server offers it (ForYouPostBell.shows). */
export function bellMarkup(profile) {
    if (!profile?.is_following || profile.post_notifications == null) return "";
    const on = profile.post_notifications === true;
    return `<button class="fy-icon-button fy-bell${on ? " is-on" : ""}" type="button" data-fy-bell aria-label="${esc(PROFILE_MORE_COPY.bellLabel(profile.username))}" aria-pressed="${on}">${on ? ICONS.bellFill : ICONS.bell}</button>`;
}

/** ForYouProfilePhotoFullScreen: the photo large on black, closed by a tap or Close. */
export function openPhoto(profile) {
    if (!profile?.avatar_url) return Promise.resolve(null);
    return openSheet({
        className: "fy-photo-viewer",
        label: `@${profile.username}`,
        html: `<button class="fy-photo-viewer-close" type="button" data-fy-photo-close aria-label="${PROFILE_MORE_COPY.close}">${ICONS.close}</button>
            <img class="fy-photo-viewer-image" src="${esc(profile.avatar_url)}" alt="${esc(`@${profile.username}`)}" decoding="async">`,
        onReady: ({ dialog, done }) => dialog.addEventListener("click", () => done(null)),
    });
}

export function loadFailedMarkup() {
    return `<div class="fy-load-failed" role="alert">
        <span class="fy-load-failed-icon" aria-hidden="true">${ICONS.wifiOff}</span>
        <strong>${PROFILE_MORE_COPY.loadFailedTitle}</strong>
        <p>${PROFILE_MORE_COPY.loadFailedDetail}</p>
        <button class="fy-state-button fy-state-button-dark" type="button" data-fy-retry-profile>${PROFILE_MORE_COPY.tryAgain}</button>
    </div>`;
}

// ---- Followers | Following ----------------------------------------------------------

/**
 * ForYouPublicFollowListsScreen. `screens` opens and closes app screens;
 * `follow`/`block` are the profile module's own (Follow itself is shared
 * with every other Follow); `openProfile(id)` opens a row's profile.
 */
export function createFollowLists({ api, screenElement, openScreen, closeScreen, whenHidden, follow, blockProfile, openProfile, actingIdentityId }) {
    async function open({ identityId, handle, list }) {
        const screen = screenElement("fy-follows-screen", `@${handle}`);
        const lists = {
            followers: { rows: [], cursor: null, loaded: false, failed: false, closed: null, known: null, loading: false },
            following: { rows: [], cursor: null, loaded: false, failed: false, closed: null, known: null, loading: false },
        };
        let selected = list;
        let query = "";
        let sort = "default";
        let generation = 0;
        const working = new Set();
        screen.innerHTML = `<header class="fy-screen-bar">
                <button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.back}">${ICONS.back}</button>
                <strong></strong><span></span>
            </header>
            <div class="fy-follows-body">
                <h2 class="fy-follows-handle">@${esc(handle)}</h2>
                <div class="fy-follows-tabs" role="tablist">
                    ${["followers", "following"].map((name) => `<button class="fy-follows-tab" type="button" role="tab" data-fy-list="${name}">${PROFILE_MORE_COPY[name]}</button>`).join("")}
                </div>
                <div data-fy-follows-content></div>
            </div>`;
        const content = screen.querySelector("[data-fy-follows-content]");
        const current = () => lists[selected];

        function rowMarkup(row) {
            const known = PROFILE_MORE_COPY.known[row.known_as] || (row.is_mutual ? PROFILE_MORE_COPY.mutual : null);
            const fresh = newPostsLabel(row.new_posts);
            const self = row.is_self === true || row.id === actingIdentityId();
            const showsFollow = Boolean(actingIdentityId()) && !self;
            const action = !showsFollow ? null : row.is_following ? "following" : row.is_requested ? "requested" : "follow";
            return `<div class="fy-follow-row" data-fy-row="${esc(row.id)}">
                <button class="fy-follow-row-main" type="button" data-fy-open-row="${esc(row.id)}">
                    ${avatarMarkup({ ...row, user_id: row.id, identity_kind: "alt" }, { size: "row" })}
                    <span class="fy-follow-row-text">
                        <span class="fy-follow-row-handle">@${esc(row.username)}${row.creator_badge ? `<span class="fy-creator-star" role="img" aria-label="Verified">${ICONS.seal}</span>` : ""}</span>
                        ${known ? `<span class="fy-pill-label">${esc(known)}</span>` : ""}
                        ${fresh ? `<small>${esc(fresh)}</small>` : ""}
                        ${row.bio ? `<small class="fy-follow-row-bio">${esc(row.bio)}</small>` : ""}
                    </span>
                </button>
                ${action ? `<button class="fy-follow-row-button${action === "follow" ? " is-primary" : ""}" type="button" data-fy-row-follow="${action}" aria-label="${esc(`${PROFILE_MORE_COPY[action]} @${row.username}`)}"${working.has(row.id) ? " disabled" : ""}>${PROFILE_MORE_COPY[action]}</button>`
                    : self ? `<span class="fy-follow-row-you">${PROFILE_MORE_COPY.you}</span>` : ""}
                ${self ? `<span class="fy-follow-row-menu-space"></span>` : `<button class="fy-icon-button" type="button" data-fy-row-menu aria-label="${esc(PROFILE_MORE_COPY.moreFor(row.username))}">${ICONS.more}</button>`}
            </div>`;
        }

        function render() {
            for (const tab of screen.querySelectorAll("[data-fy-list]")) tab.setAttribute("aria-selected", String(tab.dataset.fyList === selected));
            const state = current();
            if (state.closed) {
                const text = state.closed === "hidden" ? PROFILE_MORE_COPY.hidden(handle) : state.closed === "private" ? PROFILE_MORE_COPY.privateProfile : PROFILE_MORE_COPY.unavailable;
                content.innerHTML = `<div class="fy-follows-closed">${ICONS.lock}<strong>${esc(text)}</strong></div>`;
                return;
            }
            const sorts = Object.entries(PROFILE_MORE_COPY.sorts);
            const rows = state.rows;
            const firstKnown = Boolean(rows[0]?.known_as);
            let markup = "";
            rows.forEach((row, index) => {
                if (firstKnown && index === 0) markup += `<h3 class="fy-follows-section">${PROFILE_MORE_COPY.peopleYouKnow}</h3>`;
                else if (firstKnown && !row.known_as && rows[index - 1]?.known_as) markup += `<h3 class="fy-follows-section">${PROFILE_MORE_COPY.everyoneElse}</h3>`;
                markup += rowMarkup(row);
            });
            const empty = state.loaded && !rows.length && !state.failed && !state.cursor;
            content.innerHTML = `<div class="fy-follows-controls">
                    <label class="fy-share-search-field">${ICONS.search}<input type="search" data-fy-follows-query value="${esc(query)}" placeholder="${PROFILE_MORE_COPY.search}" aria-label="${PROFILE_MORE_COPY.search}" autocomplete="off"></label>
                    <label class="fy-follows-sort"><span>${PROFILE_MORE_COPY.sortBy}</span><select data-fy-follows-sort aria-label="${PROFILE_MORE_COPY.sortBy}">${sorts.map(([value, label]) => `<option value="${value}"${value === sort ? " selected" : ""}>${esc(label)}</option>`).join("")}</select></label>
                </div>
                ${state.known && !query ? `<p class="fy-follows-known">${esc(state.known)}</p>` : ""}
                <div class="fy-follows-rows">${markup}</div>
                ${state.failed ? `<div class="fy-notice"><p>${PROFILE_MORE_COPY.listFailed}</p><button class="fy-state-button fy-state-button-dark" type="button" data-fy-follows-retry>${PROFILE_MORE_COPY.tryAgain}</button></div>`
                    : empty ? `<p class="fy-grid-empty">${query ? PROFILE_MORE_COPY.noMatches : selected === "followers" ? PROFILE_MORE_COPY.noFollowers : PROFILE_MORE_COPY.noFollowing}</p>`
                    : state.cursor || state.loading ? `<span class="fy-spinner fy-spinner-dark fy-follows-more" role="status" data-fy-follows-more></span>` : ""}`;
            const more = content.querySelector("[data-fy-follows-more]");
            if (more) new IntersectionObserver((entries, observer) => {
                if (entries.some((entry) => entry.isIntersecting)) { observer.disconnect(); void load(); }
            }, { root: screen }).observe(more);
        }

        async function load({ fresh = false } = {}) {
            const name = selected;
            const state = lists[name];
            if (state.loading || state.closed || (state.loaded && !state.cursor && !fresh)) return;
            if (fresh) Object.assign(state, { rows: [], cursor: null, loaded: false, failed: false, known: null });
            state.loading = true;
            const mine = ++generation;
            try {
                const page = await api.followList(identityId, name, { cursor: state.cursor, sort, query: query.trim() || null });
                if (mine !== generation && name === selected && state !== lists[name]) return;
                const seen = new Set(state.rows.map((row) => row.id));
                state.rows.push(...(page?.[name] || []).filter((row) => row?.id && !seen.has(row.id)));
                if (!state.cursor) state.known = knownLine(page);
                state.cursor = page?.next_cursor && page.next_cursor !== state.cursor ? page.next_cursor : null;
                state.loaded = true;
                state.failed = false;
            } catch (error) {
                const code = error?.detail?.code;
                if (code === "for_you_follow_lists_hidden") state.closed = "hidden";
                else if (code === "for_you_profile_private") state.closed = "private";
                else if (error?.status === 404 || error?.status === 410) state.closed = "unavailable";
                else state.failed = true;
            } finally {
                state.loading = false;
            }
            if (name === selected) render();
        }

        let searchTimer = null;
        screen.addEventListener("input", (event) => {
            if (!event.target.matches("[data-fy-follows-query]")) return;
            query = event.target.value;
            clearTimeout(searchTimer);
            searchTimer = setTimeout(async () => {
                const caret = event.target.selectionStart;
                await load({ fresh: true });
                const input = screen.querySelector("[data-fy-follows-query]");
                input?.focus();
                input?.setSelectionRange(caret, caret);
            }, 300);
        });
        screen.addEventListener("change", (event) => {
            if (!event.target.matches("[data-fy-follows-sort]")) return;
            sort = event.target.value;
            void load({ fresh: true });
        });
        screen.addEventListener("click", async (event) => {
            if (event.target.closest("[data-fy-close]")) return closeScreen(screen);
            const tab = event.target.closest("[data-fy-list]");
            if (tab) { selected = tab.dataset.fyList; render(); return void load(); }
            if (event.target.closest("[data-fy-follows-retry]")) { current().failed = false; return void load(); }
            const openRow = event.target.closest("[data-fy-open-row]");
            if (openRow) return openProfile(openRow.dataset.fyOpenRow);
            const rowElement = event.target.closest("[data-fy-row]");
            if (!rowElement) return;
            const row = current().rows.find((item) => item.id === rowElement.dataset.fyRow);
            if (!row) return;
            const followButton = event.target.closest("[data-fy-row-follow]");
            if (followButton) return void toggleFollow(row, followButton.dataset.fyRowFollow);
            if (event.target.closest("[data-fy-row-menu]")) return void rowMenu(row);
        });

        async function toggleFollow(row, action) {
            if (action !== "follow") {
                const ok = await confirmSheet(action === "requested"
                    ? { title: `Cancel your request to follow @${row.username}?`, message: COPY.unfollowPublic, confirmLabel: COPY.cancelRequest, cancelLabel: COPY.cancel, destructive: true }
                    : { title: `Unfollow @${row.username}?`, message: row.is_private ? `If you change your mind, you’ll have to request to follow @${row.username} again.` : COPY.unfollowPublic, confirmLabel: COPY.unfollow, cancelLabel: COPY.cancel, destructive: true });
                if (!ok) return;
            }
            working.add(row.id);
            render();
            const state = await follow(row.id, { unfollow: action !== "follow" });
            working.delete(row.id);
            if (state) Object.assign(row, { is_following: state.following, is_requested: state.requested });
            render();
        }

        async function rowMenu(row) {
            const choice = await new Promise((resolve) => {
                const dialog = document.createElement("dialog");
                dialog.className = "ui-sheet fy-sheet fy-options-sheet";
                dialog.setAttribute("aria-label", PROFILE_MORE_COPY.moreFor(row.username));
                const unfollow = Boolean(actingIdentityId()) && (row.is_following || row.is_requested);
                dialog.innerHTML = `<div class="fy-sheet-body"><span class="fy-grabber" aria-hidden="true"></span>
                    ${unfollow ? `<button class="fy-sheet-row is-destructive" type="button" data-fy-choice="unfollow">${ICONS.personMinus}<span>${PROFILE_MORE_COPY.unfollow}</span></button>` : ""}
                    <button class="fy-sheet-row is-destructive" type="button" data-fy-choice="block">${ICONS.hand}<span>${PROFILE_MORE_COPY.block}</span></button>
                    <button class="secondary-button fy-sheet-cancel" type="button" data-fy-choice="">${COPY.cancel}</button></div>`;
                let result = null;
                dialog.addEventListener("click", (clickEvent) => {
                    const button = clickEvent.target.closest("[data-fy-choice]");
                    if (button) { result = button.dataset.fyChoice || null; dialog.close(); } else if (clickEvent.target === dialog) dialog.close();
                });
                dialog.addEventListener("close", () => { dialog.remove(); resolve(result); }, { once: true });
                document.body.append(dialog);
                dialog.showModal();
            });
            if (choice === "unfollow") return toggleFollow(row, row.is_following ? "following" : "requested");
            if (choice !== "block") return;
            const ok = await confirmSheet({ title: PROFILE_MORE_COPY.blockTitle, message: COPY.blockProfileMessage, confirmLabel: PROFILE_MORE_COPY.block, cancelLabel: COPY.cancel, destructive: true });
            if (!ok) return;
            if (await blockProfile(row.id)) {
                for (const state of Object.values(lists)) state.rows = state.rows.filter((item) => item.id !== row.id);
                render();
            }
        }

        openScreen(screen);
        render();
        void load();
        await whenHidden(screen);
        screen.remove();
    }
    return { open };
}

/** The bell's change: `{ on }` from the server, or null when it refused. */
export async function setBell(api, profile, followerIdentityId) {
    const on = !(profile.post_notifications === true);
    try {
        const answer = await api.setPostBell(profile.id, { followerIdentityId, on });
        return { on: answer?.on === true };
    } catch (_) {
        return null;
    }
}

export const formatCount = formatShort;
