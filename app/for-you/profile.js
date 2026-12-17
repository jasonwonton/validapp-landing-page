// For You profiles (six7 ios Views/Profile/AltPostProfileScreen.swift,
// ForYouProfileComponents.swift, ForYouDiscoverParts.swift): the header, the
// follow button, Block, and the 3-column grid whose posts open in the same
// player as the feed. Loaded the first time a profile opens.

import { alertSheet, confirmSheet } from "../ui-dialogs.js";
import { isOffAnswer, isWebOff } from "./contract.js";
import { COPY, canFollow, formatShort, isVideoPost, profileFollowButton, profileStats, watchOnlyLine } from "./model.js";
import { forYouConfig, forYouSetupAPI } from "./profile-gate.js";
import { hasForYouProfile } from "./setup-model.js";
import { createPostPlayer } from "./controller.js";
import { ICONS, avatarMarkup, esc } from "./view.js";

let screenSerial = 0;

function screenElement(className, label) {
    const screen = document.createElement("section");
    screen.id = `forYouScreen${++screenSerial}`;
    screen.className = `detail-screen fy-screen ${className} hidden`;
    screen.setAttribute("role", "dialog");
    screen.setAttribute("aria-modal", "true");
    screen.setAttribute("aria-label", label);
    document.body.append(screen);
    return screen;
}

/** Resolves when app.js hides the screen (its Back button, history, or ours). */
function whenHidden(screen) {
    return new Promise((resolve) => {
        const observer = new MutationObserver(() => {
            if (!screen.classList.contains("hidden")) return;
            observer.disconnect();
            resolve();
        });
        observer.observe(screen, { attributes: true, attributeFilter: ["class"] });
    });
}

function tileMarkup(post, index, handle, privateRepost = false) {
    const media = post.media?.[0] || {};
    const image = isVideoPost(post) ? media.thumbnail_url : (media.thumbnail_url || media.url);
    const views = Number(post.counts?.views) || 0;
    // ForYouPostGridView.spoken: the post's own author (a repost's isn't this profile).
    const by = post.owner?.username ? `@${post.owner.username}` : handle;
    const label = `Post by ${by}, ${views} views${post.pinned ? ", pinned" : privateRepost ? ", only you can see this repost" : ""}`;
    return `<button class="fy-tile" type="button" data-fy-tile="${index}" aria-label="${esc(label)}">
        ${image ? `<img src="${esc(image)}" alt="" decoding="async" loading="lazy" width="240" height="320">` : ""}
        ${post.pinned ? `<span class="fy-tile-pinned">${COPY.pinned}</span>` : privateRepost ? `<span class="fy-tile-lock">${ICONS.lock}</span>` : ""}
        ${post.kind === "carousel" && (post.media || []).length > 1 ? `<span class="fy-tile-stack">${ICONS.stack}</span>` : ""}
        <span class="fy-tile-views">${ICONS.play}${formatShort(views)}</span>
    </button>`;
}

/** Your own profile's tabs (ForYouOwnProfileTab) and its lines (OwnForYouProfileScreen). */
const tabIcon = (body) => `<svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
const OWN_TABS = {
    posts: { title: "Posts", icon: ICONS.grid },
    reposts: { title: "Reposts", icon: tabIcon('<path d="M7 7h10l-2.5-2.5M17 17H7l2.5 2.5M17 7v5M7 17v-5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>') },
    liked: { title: "Liked", icon: tabIcon('<path d="M12 20.5 10.6 19.3C5.6 14.8 2.5 12 2.5 8.4 2.5 5.6 4.7 3.5 7.4 3.5c1.7 0 3.4.8 4.6 2.1 1.2-1.3 2.9-2.1 4.6-2.1 2.7 0 4.9 2.1 4.9 4.9 0 3.6-3.1 6.4-8.1 10.9L12 20.5Z" fill="none" stroke="currentColor" stroke-width="2"/>') },
};
const OWN_ICONS = {
    eye: tabIcon('<path d="M12 5.5c4.6 0 8.3 3.3 9.5 6.5-1.2 3.2-4.9 6.5-9.5 6.5S3.7 15.2 2.5 12C3.7 8.8 7.4 5.5 12 5.5Z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/>'),
};
const OWN_COPY = {
    onlyYouLiked: "Only you can see what you liked",
    onlyYouReposts: "Only you can see reposts with a lock",
    empty: { posts: "No posts yet.", reposts: "Posts you repost show up here.", liked: "Posts you like show up here." },
};

function newTab() {
    return { posts: [], cursor: null, loading: false, loadedOnce: false, failed: false, privateIds: new Set() };
}

export function createProfileScreens({ api, mediaKeys, sound, hooks, selection, outbox, openScreen, closeScreen, playable }) {
    const open = new Set();
    const listPlayers = new Set();

    function players() { return [...listPlayers]; }

    async function openProfile({ owner, sourcePost, sourceCommentId = null, dwell }) {
        const identityId = owner.user_id;
        // A push names only the profile: its handle shows once it loads.
        const handle = owner.username ? `@${owner.username}` : "";
        const screen = screenElement("fy-profile-screen", handle);
        const visit = { screen, identityId, profile: null, tabs: { posts: newTab() }, tab: "posts", dwell, sourcePostId: sourcePost?.id || null, sourceCommentId, isMine: Boolean(owner.is_mine), actingHandle: null, fromHeader: Boolean(owner.fromHeader) };
        // The grid code reads the tab on screen (your own profile: Posts, Reposts, Liked).
        Object.defineProperties(visit, {
            posts: { get() { return this.tabs[this.tab].posts; }, set(value) { this.tabs[this.tab].posts = value; } },
            cursor: { get() { return this.tabs[this.tab].cursor; }, set(value) { this.tabs[this.tab].cursor = value; } },
            loadingPosts: { get() { return this.tabs[this.tab].loading; }, set(value) { this.tabs[this.tab].loading = value; } },
        });
        open.add(visit);
        screen.innerHTML = `<header class="fy-screen-bar">
                <button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.back}">${ICONS.back}</button>
                <strong data-fy-title>${esc(handle)}</strong>
                <span class="fy-bar-end"><button class="fy-icon-button" type="button" data-fy-profile-menu aria-label="${COPY.profileOptions}" hidden>${ICONS.more}</button><button class="fy-views-button" type="button" data-fy-views hidden></button></span>
            </header>
            <div class="fy-profile-body" data-fy-profile-body>
                <div class="fy-profile-header">
                    ${avatarMarkup(owner, { size: "profile" })}
                    <h2 class="fy-profile-handle">${esc(handle)}</h2>
                    <div class="fy-profile-stats">${["Posts", "Followers", "Following"].map((label) => `<span><strong>0</strong><small>${label}</small></span>`).join("")}</div>
                </div>
                <div class="fy-profile-grid-host" data-fy-grid-host><span class="fy-spinner fy-spinner-dark" role="status" aria-label="${COPY.loadingProfile}"></span></div>
            </div>`;
        bindProfile(visit);
        openScreen(screen);
        const closed = whenHidden(screen);
        void loadProfile(visit);
        await closed;
        open.delete(visit);
        dwell?.settle(performance.now());
        screen.remove();
    }

    async function loadProfile(visit) {
        const { screen, identityId } = visit;
        try {
            const profile = await api.profile(identityId, { sourcePostId: visit.sourcePostId, sourceCommentId: visit.sourceCommentId });
            visit.profile = profile;
            if (profile?.avatar_url) mediaKeys.handHeaders(profile.avatar_url, profile.avatar_request_headers);
            renderHeader(visit);
            void loadActing(visit);
            if (visit.isMine) await setUpOwn(visit);
            if (profile?.is_private && !profile.can_view_posts && !profile.is_following) renderPrivate(visit);
            else void loadPosts(visit, true);
        } catch (error) {
            if (isWebOff(error)) return hooks.turnOff();
            screen.querySelector("[data-fy-profile-body]").innerHTML = `<div class="fy-notice">
                <p>${COPY.profileUnavailable}</p>
                <button class="fy-state-button fy-state-button-dark" type="button" data-fy-retry-profile>${COPY.tryAgain}</button>
            </div>`;
        }
    }

    /** "Follow as @you": your selected profile's handle (AltProfileLoadModel's followerIdentityId). */
    async function loadActing(visit) {
        const mine = selection();
        if (visit.isMine || !hasForYouProfile(mine)) return;
        try {
            const setupAPI = await forYouSetupAPI();
            const list = await setupAPI?.profiles();
            const acting = (Array.isArray(list) ? list : list?.identities || []).find((item) => item.id === mine.identity_id);
            if (!acting || visit.actingHandle === acting.username) return;
            visit.actingHandle = acting.username;
            visit.actingIdentityId = acting.id;
            if (visit.profile) renderHeader(visit);
        } catch (_) { /* the plain title */ }
    }

    /** Followers and Following open the lists: yours always; others' while the server has them and you use For You as a profile. */
    const listsOpen = (visit) => visit.isMine || (forYouConfig().for_you_follow_lists_enabled === true && canFollow(selection()));

    function followMarkup(visit) {
        const { profile } = visit;
        const handle = `@${profile.username}`;
        const mineSelected = selection();
        // With no For You profile yet the server can't say can_follow: Follow asks for one first.
        const hasProfile = hasForYouProfile(mineSelected);
        const button = profileFollowButton({ ...profile, can_follow: true });
        const follows = button.action === "follow";
        const title = follows && visit.actingHandle && hasProfile ? `${button.label} as @${visit.actingHandle}` : button.label;
        const label = button.label === COPY.followBack ? `${COPY.followBack} ${handle}` : title;
        const hint = { follow: profile.follows_you ? "Follow this profile back" : "Follow this profile", unfollow: "Unfollow", cancel: "Cancel your follow request" }[button.action];
        const disabled = follows && profile.can_follow === false && hasProfile;
        return `<button class="fy-follow-button${button.primary ? " is-primary" : ""}" type="button" data-fy-follow-action="${button.action}" aria-label="${esc(label)}" aria-description="${esc(hint)}"${disabled ? " disabled" : ""}>${esc(title)}</button>
            ${disabled ? `<p class="fy-profile-note">${COPY.followUnavailable}</p>` : ""}`;
    }

    function renderHeader(visit) {
        const { profile, screen } = visit;
        const handle = `@${profile.username}`;
        screen.setAttribute("aria-label", handle);
        const title = screen.querySelector("[data-fy-title]");
        if (visit.fromHeader) {
            // ForYouMyProfileScreen: its title switches profiles (ProfileAccountTitle).
            title.innerHTML = `<button class="fy-title-switch" type="button" data-fy-switcher aria-label="${esc(`For You, ${handle}`)}" aria-description="Switches accounts"><span>${esc(handle)}</span><svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg></button>`;
        } else {
            title.textContent = handle;
        }
        screen.querySelector("[data-fy-profile-menu]").hidden = visit.isMine;
        const stats = profileStats(profile);
        const watchOnly = watchOnlyLine(selection());
        const tappable = listsOpen(visit);
        const stat = (item) => {
            const list = item.label === "Following" ? "following" : /^Followers?$/.test(item.label) ? "followers" : null;
            const inner = `<dt>${esc(item.label)}</dt><dd>${esc(item.value)}</dd>`;
            return list && tappable
                ? `<div><button class="fy-profile-stat-button" type="button" data-fy-follow-list="${list}" aria-description="Shows the list">${inner}</button></div>`
                : `<div>${inner}</div>`;
        };
        let actions;
        if (visit.isMine) actions = `<button class="fy-follow-button" type="button" data-fy-edit-profile>${esc("Edit profile")}</button>`;
        else if (watchOnly) actions = `<p class="fy-profile-note">${esc(watchOnly)}</p>`;
        else actions = followMarkup(visit);
        const header = `<div class="fy-profile-header">
            ${avatarMarkup(profile, { size: "profile" })}
            <h2 class="fy-profile-handle"><span>${esc(handle)}</span>${profile.creator_badge ? `<span class="fy-creator-star" role="img" aria-label="Verified">${ICONS.seal}</span>` : ""}</h2>
            ${profile.is_mutual_follow ? `<span class="fy-pill-label">${COPY.mutuals}</span>` : ""}
            ${stats.length ? `<dl class="fy-profile-stats">${stats.map(stat).join("")}</dl>` : ""}
            ${profile.bio ? `<p class="fy-profile-bio">${esc(profile.bio)}</p>` : ""}
            ${actions}
        </div>`;
        const body = screen.querySelector("[data-fy-profile-body]");
        const existing = body.querySelector(".fy-profile-header");
        const template = document.createElement("template");
        template.innerHTML = header.trim();
        existing.replaceWith(template.content.firstElementChild);
    }

    async function openLists(visit, list) {
        const setupAPI = await forYouSetupAPI();
        if (!setupAPI || !visit.profile) return;
        const { openFollowLists } = await import("./follow-lists.js");
        const hasProfile = hasForYouProfile(selection());
        await openFollowLists({
            identityId: visit.identityId, handle: visit.profile.username, list, own: visit.isMine, isPrivate: Boolean(visit.profile.is_private),
            actingIdentityId: visit.isMine || !canFollow(selection()) || !hasProfile ? null : selection().identity_id,
            setupAPI, mediaKeys, openScreen, closeScreen,
            openProfile: (owner) => openProfile({ owner, sourcePost: null, dwell: null }),
            onBlocked: (identityId) => hooks.blockOwner(identityId, { alt: true }),
            onFollowChanged: (identityId, state) => {
                for (const each of open) {
                    if (each.identityId !== identityId || !each.profile) continue;
                    Object.assign(each.profile, { is_following: state.following, requested: state.requested });
                    renderHeader(each);
                }
            },
            blockMessage: `${COPY.blockProfileMessage}${hasProfile ? " You can undo this in For You profiles." : ""}`,
        });
    }

    async function editProfile(visit) {
        const setupAPI = await forYouSetupAPI();
        if (!setupAPI) return;
        let identity;
        try {
            const list = await setupAPI.profiles();
            identity = (Array.isArray(list) ? list : list?.identities || []).find((item) => item.id === visit.identityId);
        } catch (_) { identity = null; }
        if (!identity) return alertSheet({ title: COPY.profileUnavailable, confirmLabel: COPY.ok });
        const { openProfileEditor } = await import("./profile-edit.js");
        const saved = await openProfileEditor({ identity, setupAPI });
        if (saved) void loadProfile(visit);
        return undefined;
    }

    function renderPrivate(visit) {
        visit.screen.querySelector("[data-fy-grid-host]").innerHTML = `<div class="fy-private-card">${ICONS.lock}<strong>${COPY.privateTitle}</strong><span>${COPY.privateMessage}</span></div>`;
    }

    /** One page of a tab: someone else's posts (public routes), or your own Posts, Reposts and Liked. */
    async function fetchTab(visit, tab, cursor) {
        if (!visit.isMine || !visit.own) return api.profilePosts(visit.identityId, { sourcePostId: visit.sourcePostId, sourceCommentId: visit.sourceCommentId, cursor });
        const setupAPI = await forYouSetupAPI();
        if (tab === "liked") return setupAPI.likedPosts(visit.identityId, { cursor });
        if (tab === "reposts") return visit.own.repostsPublic ? setupAPI.ownPosts(visit.identityId, { cursor, tab: "reposts" }) : setupAPI.savedPosts({ cursor });
        return setupAPI.ownPosts(visit.identityId, { cursor });
    }

    async function loadPosts(visit, first = false) {
        const name = visit.tab;
        const tab = visit.tabs[name];
        if (tab.loading || (!first && !tab.cursor)) return;
        tab.loading = true;
        const host = visit.screen.querySelector("[data-fy-grid-host]");
        try {
            const page = await fetchTab(visit, name, first ? null : tab.cursor);
            const keep = await playable(page);
            if (first) { tab.posts = []; tab.privateIds = new Set(); }
            for (const id of page?.private_repost_ids || []) tab.privateIds.add(id);
            const fresh = (page?.posts || []).filter(keep).filter((post) => !tab.posts.some((item) => item.id === post.id));
            tab.posts.push(...fresh);
            tab.cursor = page?.next_cursor || null;
            tab.loadedOnce = true;
            tab.failed = false;
            if (visit.tab !== name) return;
            if (first) redrawGrid(visit); else renderGrid(visit);
            for (const player of listPlayers) if (player.visit === visit && player.tab === name) player.setPosts(tab.posts.slice(), { end: null });
        } catch (error) {
            const code = error?.detail?.code || error?.detail?.detail?.code;
            tab.failed = first;
            if (isWebOff(error)) hooks.turnOff();
            else if (visit.tab !== name) return;
            else if (code === "for_you_profile_private") renderPrivate(visit);
            else if (first) host.innerHTML = `<div class="fy-notice"><p>${COPY.gridFailed}</p><button class="fy-state-button fy-state-button-dark" type="button" data-fy-retry-grid>${COPY.tryAgain}</button></div>`;
        } finally {
            tab.loading = false;
        }
    }

    // ---- your own profile (OwnForYouProfileScreen) -------------------------------
    /** Posts, and with saves on Reposts and Liked; the counts and views from your own profile. */
    async function setUpOwn(visit) {
        const config = forYouConfig();
        const saves = config.for_you_saves_enabled === true;
        visit.own = { saves, repostsPublic: config.for_you_reposts_public === true, identity: null, stats: null };
        if (saves) Object.assign(visit.tabs, { reposts: newTab(), liked: newTab() });
        const setupAPI = await forYouSetupAPI();
        const [list, stats] = await Promise.all([
            setupAPI?.profiles().catch(() => null), setupAPI?.stats(visit.identityId).catch(() => null),
        ]);
        visit.own.identity = (Array.isArray(list) ? list : list?.identities || []).find((item) => item.id === visit.identityId) || null;
        visit.own.stats = stats;
        if (visit.profile && stats) Object.assign(visit.profile, { posts: stats.posts, followers: stats.followers, following: stats.following, likes: stats.likes ?? visit.profile.likes });
        renderHeader(visit);
        renderTabs(visit);
        renderViews(visit);
    }

    /**
     * The eye and the 7-day count at the top right of your own profile
     * (ForYouProfileViewsButton): only with saves on and once someone looked.
     * A tap says what it counts ("12 profile views in the last 7 days.").
     */
    function renderViews(visit) {
        const button = visit.screen.querySelector("[data-fy-views]");
        const count = Number(visit.own?.identity?.profile_views_7d) || 0;
        const shown = visit.own?.saves && count > 0;
        button.hidden = !shown;
        if (!shown) return;
        const spoken = `${count.toLocaleString("en-US")} ${count === 1 ? "profile view" : "profile views"} in the last 7 days`;
        button.setAttribute("aria-label", spoken);
        button.dataset.note = `${spoken}.`;
        button.innerHTML = `${OWN_ICONS.eye}<span>${formatShort(count)}</span>`;
    }

    function toggleViewsNote(visit) {
        const button = visit.screen.querySelector("[data-fy-views]");
        let note = visit.screen.querySelector("[data-fy-views-note]");
        if (note) { note.remove(); button.setAttribute("aria-expanded", "false"); return; }
        note = document.createElement("p");
        note.className = "fy-views-note";
        note.dataset.fyViewsNote = "";
        note.setAttribute("role", "status");
        note.textContent = button.dataset.note;
        button.after(note);
        button.setAttribute("aria-expanded", "true");
    }

    function renderTabs(visit) {
        const names = Object.keys(visit.tabs);
        const body = visit.screen.querySelector("[data-fy-profile-body]");
        let bar = body.querySelector("[data-fy-own-tabs]");
        if (names.length < 2) { bar?.remove(); return; }
        if (!bar) {
            bar = document.createElement("div");
            bar.className = "fy-own-tabs";
            bar.setAttribute("role", "tablist");
            bar.dataset.fyOwnTabs = "";
            body.querySelector("[data-fy-grid-host]").before(bar);
        }
        bar.innerHTML = names.map((name) => `<button class="fy-own-tab${visit.tab === name ? " is-selected" : ""}" type="button" role="tab" aria-selected="${visit.tab === name}" aria-label="${OWN_TABS[name].title}" data-fy-own-tab="${name}">${OWN_TABS[name].icon}</button>`).join("");
    }

    function showTab(visit, name) {
        if (!visit.tabs[name] || visit.tab === name) return;
        visit.tab = name;
        renderTabs(visit);
        const tab = visit.tabs[name];
        if (!tab.loadedOnce && !tab.loading) {
            visit.screen.querySelector("[data-fy-grid-host]").innerHTML = `<span class="fy-spinner fy-spinner-dark" role="status" aria-label="${COPY.loadingProfile}"></span>`;
            void loadPosts(visit, true);
        } else {
            redrawGrid(visit);
        }
    }

    function renderGrid(visit) {
        const host = visit.screen.querySelector("[data-fy-grid-host]");
        const handle = `@${visit.profile?.username || ""}`;
        const own = visit.isMine && visit.own;
        const tab = visit.tabs[visit.tab];
        // "Only you can see …" over your Liked, and over Reposts holding a locked one.
        const note = !own ? null : visit.tab === "liked" ? OWN_COPY.onlyYouLiked
            : visit.tab === "reposts" && tab.posts.some((post) => tab.privateIds.has(post.id)) ? OWN_COPY.onlyYouReposts : null;
        if (!visit.posts.length) {
            visit.tileObserver?.disconnect();
            const empty = own ? OWN_COPY.empty[visit.tab] : COPY.gridEmpty;
            host.innerHTML = `${note ? `<p class="fy-only-you">${ICONS.lock}<span>${esc(note)}</span></p>` : ""}${empty ? `<p class="fy-grid-empty">${esc(empty)}</p>` : ""}`;
            return;
        }
        let grid = host.querySelector("[data-fy-grid]");
        if (!grid) {
            visit.tileObserver?.disconnect();
            host.innerHTML = `${own && Object.keys(visit.tabs).length > 1 ? "" : `<div class="fy-grid-tabs" aria-hidden="true">${ICONS.grid}</div>`}${note ? `<p class="fy-only-you">${ICONS.lock}<span>${esc(note)}</span></p>` : ""}<div class="fy-grid" data-fy-grid role="list"></div><div class="fy-grid-sentinel" data-fy-grid-sentinel></div>`;
            grid = host.querySelector("[data-fy-grid]");
            visit.tileObserver = new IntersectionObserver((entries) => {
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue;
                    if (entry.target.matches("[data-fy-grid-sentinel]")) void loadPosts(visit);
                    else visit.dwell?.sawTile(Number(entry.target.dataset.fyTile));
                }
            }, { root: visit.screen, rootMargin: "0px 0px 400px 0px" });
            visit.tileObserver.observe(host.querySelector("[data-fy-grid-sentinel]"));
        }
        const have = grid.childElementCount;
        grid.insertAdjacentHTML("beforeend", visit.posts.slice(have).map((post, offset) => tileMarkup(post, have + offset, handle, Boolean(own) && visit.tab === "reposts" && tab.privateIds.has(post.id))).join(""));
        [...grid.children].slice(have).forEach((tile) => visit.tileObserver.observe(tile));
    }

    function redrawGrid(visit) {
        visit.tileObserver?.disconnect();
        visit.screen.querySelector("[data-fy-grid-host]").innerHTML = "";
        renderGrid(visit);
    }

    function bindProfile(visit) {
        const { screen } = visit;
        screen.addEventListener("click", async (event) => {
            if (event.target.closest("[data-fy-close]")) return closeScreen(screen);
            if (event.target.closest("[data-fy-retry-profile]")) return loadProfile(visit);
            if (event.target.closest("[data-fy-retry-grid]")) return loadPosts(visit, true);
            if (event.target.closest("[data-fy-profile-menu]")) return profileMenu(visit);
            if (event.target.closest("[data-fy-views]")) return toggleViewsNote(visit);
            if (!event.target.closest("[data-fy-views-note]")) visit.screen.querySelector("[data-fy-views-note]")?.remove();
            const follow = event.target.closest("[data-fy-follow-action]");
            if (follow) return followAction(visit, follow);
            const list = event.target.closest("[data-fy-follow-list]");
            if (list) return openLists(visit, list.dataset.fyFollowList);
            if (event.target.closest("[data-fy-edit-profile]")) return editProfile(visit);
            const ownTab = event.target.closest("[data-fy-own-tab]");
            if (ownTab) return showTab(visit, ownTab.dataset.fyOwnTab);
            if (event.target.closest("[data-fy-switcher]")) {
                // A switch shows the new profile here (ForYouMyProfileScreen follows the gate).
                return import("./profile-switcher.js").then(async ({ openSwitcher, switcherStore }) => {
                    await openSwitcher();
                    await switcherStore().load();
                    const active = switcherStore().active();
                    if (!active || active.id === visit.identityId || visit.screen.classList.contains("hidden")) return;
                    // The same page, now the new profile (iOS redraws it in place: .id(active.id)).
                    visit.identityId = active.id;
                    visit.profile = null;
                    visit.actingHandle = null;
                    visit.tabs = { posts: newTab() };
                    visit.tab = "posts";
                    visit.own = null;
                    visit.screen.querySelector("[data-fy-own-tabs]")?.remove();
                    visit.tileObserver?.disconnect();
                    visit.screen.querySelector("[data-fy-grid-host]").innerHTML = `<span class="fy-spinner fy-spinner-dark" role="status" aria-label="${COPY.loadingProfile}"></span>`;
                    void loadProfile(visit);
                });
            }
            const tile = event.target.closest("[data-fy-tile]");
            if (tile) return openList(visit, Number(tile.dataset.fyTile));
        });
    }

    async function followAction(visit, button) {
        const { profile } = visit;
        const handle = `@${profile.username}`;
        const action = button.dataset.fyFollowAction;
        if (action === "unfollow") {
            const ok = await confirmSheet({
                title: `Unfollow ${handle}?`,
                message: profile.is_private ? `If you change your mind, you’ll have to request to follow ${handle} again.` : COPY.unfollowPublic,
                confirmLabel: COPY.unfollow, cancelLabel: COPY.cancel, destructive: true,
            });
            if (!ok) return;
        } else if (action === "cancel") {
            const ok = await confirmSheet({ title: `Cancel your request to follow ${handle}?`, message: COPY.unfollowPublic, confirmLabel: COPY.cancelRequest, cancelLabel: COPY.cancel, destructive: true });
            if (!ok) return;
        }
        button.disabled = true;
        const state = await hooks.follow(visit.identityId, {
            sourcePostId: visit.sourcePostId, unfollow: action !== "follow",
        });
        button.disabled = false;
        // Setup may have just made the profile it follows as.
        if (!visit.actingHandle) void loadActing(visit);
        if (!state) return;
        const wasFollowing = profile.is_following;
        Object.assign(profile, { is_following: state.following, requested: state.requested });
        if (Number.isFinite(profile.followers) && wasFollowing !== state.following) profile.followers += state.following ? 1 : -1;
        renderHeader(visit);
        if (state.following && profile.is_private && !visit.posts.length) void loadPosts(visit, true);
    }

    async function profileMenu(visit) {
        const choice = await new Promise((resolve) => {
            const dialog = document.createElement("dialog");
            dialog.className = "ui-sheet fy-sheet fy-options-sheet";
            dialog.setAttribute("aria-label", COPY.profileOptions);
            dialog.innerHTML = `<div class="fy-sheet-body"><span class="fy-grabber" aria-hidden="true"></span>
                <button class="fy-sheet-row is-destructive" type="button" data-fy-choice="block">${ICONS.hand}<span>${COPY.block}</span></button>
                <button class="secondary-button fy-sheet-cancel" type="button" data-fy-choice="">${COPY.cancel}</button></div>`;
            let result = null;
            dialog.addEventListener("click", (event) => {
                const button = event.target.closest("[data-fy-choice]");
                if (button) { result = button.dataset.fyChoice || null; dialog.close(); }
                else if (event.target === dialog) dialog.close();
            });
            dialog.addEventListener("close", () => { dialog.remove(); resolve(result); }, { once: true });
            document.body.append(dialog);
            dialog.showModal();
            dialog.tabIndex = -1;
            dialog.focus({ preventScroll: true });
        });
        if (choice !== "block") return;
        const hasProfile = Boolean(selection()?.identity_id);
        const ok = await confirmSheet({
            title: COPY.blockProfileTitle,
            message: `${COPY.blockProfileMessage}${hasProfile ? " You can undo this in For You profiles." : ""}`,
            confirmLabel: COPY.block, cancelLabel: COPY.cancel, destructive: true,
        });
        if (!ok) return;
        try {
            await api.blockProfile(visit.identityId, { sourcePostId: visit.sourcePostId, sourceCommentId: visit.sourceCommentId });
        } catch (error) {
            if (isOffAnswer(error) && error?.status === 403) return hooks.turnOff();
            return alertSheet({ title: COPY.blockFailed, confirmLabel: COPY.ok });
        }
        hooks.blockOwner(visit.identityId, { alt: true });
    }

    /** A grid post opened: the list player over the profile (ForYouPostRouteScreen). */
    async function openList(visit, index) {
        const handle = `@${visit.profile?.username || ""}`;
        const screen = screenElement("fy-list-screen", handle);
        screen.innerHTML = `<div class="fy-pager" data-fy-pager role="feed" aria-label="${esc(handle)}" tabindex="-1"></div>
            <header class="fy-list-bar">
                <button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.back}">${ICONS.back}</button>
                <strong>${esc(handle)}</strong>
                <span></span>
            </header>`;
        const root = screen.querySelector("[data-fy-pager]");
        const player = createPostPlayer({
            root, api, mediaKeys, outbox, selection, visits: null, sound,
            hooks: {
                ...hooks,
                // The author of every post here is this profile: back to it.
                openProfile: () => closeScreen(screen),
                nearEnd: (at, total) => { if (at >= total - 4) void loadPosts(visit); },
                retryEnd: () => null,
            },
        });
        player.visit = visit;
        player.tab = visit.tab;
        player.screen = screen;
        listPlayers.add(player);
        screen.addEventListener("click", (event) => { if (event.target.closest("[data-fy-close]")) closeScreen(screen); });
        openScreen(screen);
        visit.dwell?.move("postViewer", performance.now());
        visit.dwell?.openedPost();
        player.setPosts(visit.posts.slice(), { end: null });
        requestAnimationFrame(() => {
            player.pager.scrollToIndex(index, { smooth: false });
            requestAnimationFrame(() => { if (!document.hidden) player.show(); root.focus({ preventScroll: true }); });
        });
        await whenHidden(screen);
        player.destroy();
        listPlayers.delete(player);
        visit.dwell?.move("profile", performance.now());
        screen.remove();
    }

    return {
        open: openProfile,
        players,
        isOpen: () => open.size > 0,
        resume() {
            for (const player of listPlayers) if (player.wasShown) { player.wasShown = false; player.show(); }
            for (const visit of open) visit.dwell?.setActive(true, performance.now());
        },
        ownerBlocked(identityId) {
            for (const visit of [...open]) {
                if (visit.identityId === identityId) {
                    for (const player of listPlayers) if (player.visit === visit) closeScreen(player.screen);
                    closeScreen(visit.screen);
                } else {
                    for (const tab of Object.values(visit.tabs)) tab.posts = tab.posts.filter((post) => post.owner?.user_id !== identityId);
                    redrawGrid(visit);
                }
            }
        },
        pause() {
            for (const visit of open) visit.dwell?.setActive(false, performance.now());
        },
        postRemoved(postId) {
            for (const visit of open) {
                const tabs = Object.values(visit.tabs).filter((tab) => tab.posts.some((post) => post.id === postId));
                if (!tabs.length) continue;
                for (const tab of tabs) tab.posts = tab.posts.filter((post) => post.id !== postId);
                redrawGrid(visit);
            }
        },
        followChanged(identityId, state) {
            for (const visit of open) {
                if (visit.identityId !== identityId || !visit.profile) continue;
                Object.assign(visit.profile, { is_following: state.following, requested: state.requested });
                renderHeader(visit);
            }
        },
        closeAll() {
            for (const screen of document.querySelectorAll(".fy-screen:not(.hidden)")) closeScreen(screen);
        },
    };
}
