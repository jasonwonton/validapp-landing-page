// For You profiles (six7 ios Views/Profile/AltPostProfileScreen.swift,
// ForYouProfileComponents.swift, ForYouDiscoverParts.swift): the header, the
// follow button, Block, and the 3-column grid whose posts open in the same
// player as the feed. Loaded the first time a profile opens.

import { clearRuntimeStyles, setRuntimeStyles } from "../runtime-style.js";
import { alertSheet, confirmSheet } from "../ui-dialogs.js";
import { isOffAnswer, isWebOff } from "./contract.js";
import { COPY, canFollow, formatShort, isVideoPost, profileFollowButton, profileStats, watchOnlyLine } from "./model.js";
import { forYouScreens, forYouConfig, forYouSetupAPI, profilesChanged } from "./profile-gate.js";
import { hasForYouProfile } from "./setup-model.js";
import { createPostPlayer } from "./controller.js";
import { announce } from "./reply-access.js";
import { replyTiles } from "./reply-tiles.js";
import { CREATOR_MARK, ICONS, SCHOOL_MARK, avatarMarkup, esc } from "./view.js";
import { shareSheet } from "./share.js";
import { waitingTiles } from "./waiting-tiles.js";
import { PROFILE_MORE_COPY, bellAlerts, bellMarkup, bioMarkup, favoriteSongMarkup, loadFailedMarkup, openPhoto, setBell } from "./profile-more.js";

// ProfileLoadErrorCard: a read that fails, or runs past 8 s, says so.
const PROFILE_LOAD_BUDGET_MS = 8000;

let screenSerial = 0;

export function screenElement(className, label) {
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
export function whenHidden(screen) {
    return new Promise((resolve) => {
        const observer = new MutationObserver(() => {
            if (!screen.classList.contains("hidden")) return;
            observer.disconnect();
            // The screen under it is seen again: its video replies ask for a new minute.
            announce(true);
            resolve();
        });
        observer.observe(screen, { attributes: true, attributeFilter: ["class"] });
    });
}

/** Your own profile's tabs (ForYouOwnProfileTab) and lines (OwnForYouProfileScreen). */
const ownIcon = (body) => `<svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
const LIKED_ICON = ownIcon('<path d="M12 20.5 10.6 19.3C5.6 14.8 2.5 12 2.5 8.4 2.5 5.6 4.7 3.5 7.4 3.5c1.7 0 3.4.8 4.6 2.1 1.2-1.3 2.9-2.1 4.6-2.1 2.7 0 4.9 2.1 4.9 4.9 0 3.6-3.1 6.4-8.1 10.9L12 20.5Z" fill="none" stroke="currentColor" stroke-width="2"/>');
const EYE_ICON = ownIcon('<path d="M12 5.5c4.6 0 8.3 3.3 9.5 6.5-1.2 3.2-4.9 6.5-9.5 6.5S3.7 15.2 2.5 12C3.7 8.8 7.4 5.5 12 5.5Z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/>');
// SF Symbol bubble.left.fill (ForYouMessageProfileButton).
const BUBBLE = ownIcon('<path d="M12 3.5c5.5 0 9.5 3.3 9.5 7.7s-4 7.7-9.5 7.7c-.9 0-1.8-.1-2.6-.3L4.5 21.5l.9-4.3c-1.8-1.4-2.9-3.5-2.9-6C2.5 6.8 6.5 3.5 12 3.5Z" fill="currentColor"/>');
const OWN_COPY = {
    onlyYouLiked: "Only you can see what you liked",
    onlyYouReposts: "Only you can see reposts with a lock",
    empty: { posts: "No posts yet.", reposts: "Posts you repost show up here.", liked: "Posts you like show up here." },
};

function tileMarkup(post, index, handle, privateRepost = false) {
    const media = post.media?.[0] || {};
    const image = isVideoPost(post) ? media.thumbnail_url : (media.thumbnail_url || media.url);
    const views = Number(post.counts?.views) || 0;
    // ForYouPostGridView.spoken: the post's own author (a repost's isn't this profile).
    const by = post.owner?.username ? `@${post.owner.username}` : handle;
    const privatePost = post.audience === "only_me" && post.owner?.is_mine;
    const label = `Post by ${by}, ${views} views${privatePost ? ", only me" : ""}${post.pinned ? ", pinned" : privateRepost ? ", only you can see this repost" : ""}`;
    return `<button class="fy-tile" type="button" data-fy-tile="${index}" aria-label="${esc(label)}">
        ${image ? `<img src="${esc(image)}" alt="" decoding="async" loading="lazy" width="240" height="320">` : ""}
        ${post.pinned ? `<span class="fy-tile-pinned">${COPY.pinned}</span>` : privatePost || privateRepost ? `<span class="fy-tile-lock">${ICONS.lock}</span>` : ""}
        ${post.kind === "carousel" && (post.media || []).length > 1 ? `<span class="fy-tile-stack">${ICONS.stack}</span>` : ""}
        <span class="fy-tile-views">${ICONS.play}${formatShort(views)}</span>
    </button>`;
}

export function createProfileScreens({ api, mediaKeys, sound, hooks, selection, outbox, openScreen, closeScreen, playable, config = () => ({}) }) {
    const open = new Set();
    const listPlayers = new Set();

    function players() { return [...listPlayers]; }

    /**
     * `sourcePost` (opened from a post), `sourceComment` or `sourceCommentId`
     * (from a comment's author: with `onReportComment`, ⋯ has "Report
     * comment"), else public.
     */
    async function openProfile({ owner, sourcePost, sourceComment = null, sourceCommentId = null, onReportComment = null, dwell, fromChat }) {
        if (fromChat && !fromChat.current()) return;
        const identityId = owner.user_id;
        // A push names only the profile: its handle shows once it loads.
        const handle = owner.username ? `@${owner.username}` : "";
        const screen = screenElement("fy-profile-screen", handle);
        const commentId = sourcePost ? null : sourceCommentId || sourceComment?.id || null;
        const visit = {
            screen, identityId, fromChat, profile: null, posts: [], cursor: null, loadingPosts: null, loaded: false, dwell,
            removed: new Set(), blocked: new Set(),
            sourcePostId: sourcePost?.id || null, sourceCommentId: commentId, onReportComment,
            tab: "posts", byTab: {}, privateRepostIds: new Set(), own: null, bellNotice: null, isMine: Boolean(owner.is_mine), actingHandle: null, fromHeader: Boolean(owner.fromHeader),
        };
        open.add(visit);
        visit.replies = replyTiles({
            screen, api, mediaKeys, hooks,
            tiles: () => [...screen.querySelectorAll("[data-fy-tile]")].map((tile) => [tile, visit.posts[tile.dataset.fyTile]]),
            draw: (post, tile) => tileOf(visit, post, tile.dataset.fyTile),
        });
        if (visit.isMine) {
            // Posts kept from before a reload go on from here too, not only once For You shows.
            hooks.resumePosting?.();
            visit.waiting = waitingTiles({
                screen,
                // Before the header there is no grid to put one in.
                grid: () => ({ identityId: visit.identityId, posts: visit.posts, shown: visit.tab === "posts" && Boolean(visit.own) && Boolean(screen.querySelector("[data-fy-grid-host]")) }),
                draw: () => { if (visit.loaded || visit.waiting.posts().length) renderGrid(visit); },
                read: () => readForNewPost(visit),
                arrived: () => void refreshStats(visit),
            });
        }
        screen.innerHTML = `<header class="fy-screen-bar">
                <button class="fy-icon-button" type="button" data-fy-close aria-label="${COPY.back}">${ICONS.back}</button>
                <strong data-fy-title>${esc(handle)}</strong>
                <span class="fy-screen-bar-end"><button class="fy-views-button" type="button" data-fy-views hidden></button><span data-fy-bell-slot></span><button class="fy-icon-button" type="button" data-fy-profile-menu aria-label="${COPY.profileOptions}" hidden>${ICONS.more}</button></span>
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
        if (fromChat) screen.querySelector("[data-fy-close]").dataset.focusOnOpen = "";
        openScreen(screen);
        fromChat?.opened(screen);
        const closed = whenHidden(screen);
        let importsEnabled = config()?.for_you_tiktok_import_enabled === true;
        const syncImport = () => {
            const next = config()?.for_you_tiktok_import_enabled === true;
            if (importsEnabled === next) return;
            importsEnabled = next;
            if (!visit.profile || !visit.own) return;
            renderHeader(visit);
            if (visit.loaded && visit.tab === "posts" && !visit.posts.length) renderGrid(visit);
        };
        if (visit.isMine) window.addEventListener("valid:config-refreshed", syncImport);
        void loadProfile(visit);
        await closed;
        window.removeEventListener("valid:config-refreshed", syncImport);
        visit.loadingPosts = null;
        visit.read = null;
        visit.history?.close();
        visit.tileObserver?.disconnect();
        visit.replies.stop();
        visit.waiting?.stop();
        if (visit.cover) URL.revokeObjectURL(visit.cover);
        open.delete(visit);
        dwell?.settle(performance.now());
        screen.remove();
    }

    async function loadProfile(visit) {
        const { screen, identityId } = visit;
        const read = Symbol("profile");
        visit.read = read;
        const body = () => screen.querySelector("[data-fy-profile-body]");
        const late = setTimeout(() => { if (visit.read === read && !visit.profile) body().innerHTML = loadFailedMarkup(); }, PROFILE_LOAD_BUDGET_MS);
        try {
            const profile = await api.profile(identityId, { sourcePostId: visit.sourcePostId, sourceCommentId: visit.sourceCommentId });
            clearTimeout(late);
            if (visit.read !== read) return;
            if (!body().querySelector(".fy-profile-header")) body().innerHTML = `<div class="fy-profile-header"></div><div class="fy-profile-grid-host" data-fy-grid-host></div>`;
            visit.profile = profile;
            if (profile?.avatar_url) mediaKeys.handHeaders(profile.avatar_url, profile.avatar_request_headers);
            renderHeader(visit);
            void loadActing(visit);
            if (visit.isMine) {
                visit.ownReady = setUpOwn(visit, read);
                await visit.ownReady;
                if (visit.read === read) void loadPosts(visit, true);
            }
            else if (profile?.is_private && !profile.can_view_posts && !profile.is_following) renderPrivate(visit);
            else void loadPosts(visit, true);
        } catch (error) {
            clearTimeout(late);
            if (visit.read !== read || error?.staleAccount) return;
            if (isWebOff(error)) return hooks.turnOff();
            // Gone or not visible: the iPhone's unavailable line; anything else is a failed read.
            const gone = error?.status === 404 || error?.status === 410 || error?.status === 403;
            body().innerHTML = gone ? `<div class="fy-notice">
                <p>${COPY.profileUnavailable}</p>
                <button class="fy-state-button fy-state-button-dark" type="button" data-fy-retry-profile>${COPY.tryAgain}</button>
            </div>` : loadFailedMarkup();
        }
    }

    /** "Follow as @you": your selected profile's handle (AltProfileLoadModel's followerIdentityId). */
    async function loadActing(visit) {
        const mine = selection();
        if (visit.isMine || !hasForYouProfile(mine)) return;
        try {
            const setupAPI = await forYouSetupAPI();
            const list = await setupAPI?.profiles();
            const profiles = Array.isArray(list) ? list : list?.identities || [];
            const acting = profiles.find((item) => item.id === mine.identity_id);
            if (!acting || !open.has(visit) || visit.isMine || selection()?.identity_id !== acting.id) return;
            visit.actingHandle = acting.username;
            visit.actingIdentityId = acting.id;
            visit.canSwitch = profiles.length > 1;
            // A header rebuild between pointerdown and click discards the Message press.
            const link = visit.screen.querySelector("[data-fy-switch-profile]");
            if (link) link.hidden = !visit.canSwitch;
            const follow = visit.screen.querySelector('.fy-profile-header [data-fy-follow-action="follow"]');
            if (!follow || !visit.profile) return;
            const { title, label } = followButton(visit);
            follow.textContent = title;
            follow.setAttribute("aria-label", label);
        } catch (_) { /* the plain title */ }
    }

    /** Followers and Following open the lists: yours always; others' while the server has them and you use For You as a profile. */
    const listsOpen = (visit) => visit.isMine || (forYouConfig().for_you_follow_lists_enabled === true && canFollow(selection()));

    function followButton(visit) {
        const { profile } = visit;
        const handle = `@${profile.username}`;
        const mineSelected = selection();
        // With no For You profile yet the server can't say can_follow: Follow asks for one first.
        const hasProfile = hasForYouProfile(mineSelected);
        const button = profileFollowButton({ ...profile, can_follow: true });
        const follows = button.action === "follow";
        const title = follows && visit.actingHandle && hasProfile && visit.actingIdentityId === mineSelected.identity_id ? `${button.label} as @${visit.actingHandle}` : button.label;
        const label = button.label === COPY.followBack ? `${COPY.followBack} ${handle}` : title;
        return { title, label, button, disabled: follows && profile.can_follow === false && hasProfile };
    }

    function followMarkup(visit) {
        const { title, label, button, disabled } = followButton(visit);
        const hint = { follow: visit.profile.follows_you ? "Follow this profile back" : "Follow this profile", unfollow: "Unfollow", cancel: "Cancel your follow request" }[button.action];
        return `<button class="fy-follow-button${button.primary ? " is-primary" : ""}" type="button" data-fy-follow-action="${button.action}" aria-label="${esc(label)}" aria-description="${esc(hint)}"${disabled ? " disabled" : ""}>${esc(title)}</button>
            <button class="fy-switch-profile" type="button" data-fy-switch-profile${visit.canSwitch ? "" : " hidden"}>Switch profile</button>
            ${disabled ? `<p class="fy-profile-note">${COPY.followUnavailable}</p>` : ""}`;
    }

    /** Switch profile under Follow: pick another of your profiles to follow it as. */
    async function switchProfile(visit) {
        if (visit.switching) return;
        visit.switching = true;
        const before = selection()?.identity_id;
        try {
            const { openManageProfiles } = await import("./profiles-manage.js");
            if (!open.has(visit)) return;
            await openManageProfiles();
            if (!open.has(visit)) return;
            // Whether it is followed is the active profile's answer.
            if (selection()?.identity_id !== before) await loadProfile(visit);
            else await loadActing(visit);
        } catch {
            if (open.has(visit)) await alertSheet({ title: "Couldn’t load this. Try again.", confirmLabel: COPY.ok });
        } finally { visit.switching = false; }
    }

    function canImport(visit) {
        return visit.isMine && config()?.for_you_tiktok_import_enabled === true && hasForYouProfile(selection())
            && selection().identity_id === visit.identityId && visit.own?.identity?.id === visit.identityId;
    }

    async function importVideos(visit, editorIdentity = null) {
        if (!canImport(visit) || visit.importOpen || (editorIdentity && editorIdentity.id !== visit.identityId)) return;
        const owner = visit.own;
        const identity = owner.identity;
        const current = () => open.has(visit) && canImport(visit) && visit.own.identity === identity;
        // Two taps while the chunk is loading must not open stacked import sheets.
        visit.importOpen = true;
        try {
            const { importTikTok } = await import("./tiktok-import.js");
            if (!current()) return;
            const changed = await importTikTok({ api, identity: editorIdentity || identity, current });
            if (!changed || !current()) return;
        } catch {
            if (current()) await alertSheet({ title: "Couldn’t load your import. Try again.", confirmLabel: COPY.ok });
            return;
        } finally {
            visit.importOpen = false;
        }
        profilesChanged();
        // Both importing and undoing can change the profile and the grid.
        visit.tileObserver?.disconnect();
        Object.assign(visit, { loadingPosts: null, loaded: false, posts: [], cursor: null, tab: "posts", byTab: {}, privateRepostIds: new Set() });
        visit.screen.querySelector("[data-fy-grid-host]").replaceChildren();
        await loadProfile(visit);
        return { identity: open.has(visit) && canImport(visit) && visit.own !== owner ? visit.own.identity : null };
    }

    function renderHeader(visit) {
        const { profile, screen } = visit;
        const handle = `@${profile.username}`;
        screen.setAttribute("aria-label", handle);
        const title = screen.querySelector("[data-fy-title]");
        if (visit.fromHeader) {
            // ForYouMyProfileScreen: its title switches profiles (ProfileAccountTitle).
            // Late counts and avatar reads can repaint the header mid-tap.
            // Keep the actual pressed button while the handle is unchanged.
            if (title.querySelector("[data-fy-switcher]")?.getAttribute("aria-label") !== `For You, ${handle}`) {
                title.innerHTML = `<button class="fy-title-switch" type="button" data-fy-switcher data-haptic="selection" aria-haspopup="dialog" aria-label="${esc(`For You, ${handle}`)}" aria-description="Switches accounts"><span class="fy-title-tag" aria-hidden="true">For You</span><span>${esc(handle)}</span><svg class="fy-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg></button>`;
            }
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
                ? `<div><button class="fy-profile-stat-button" type="button" data-haptic="selection" data-fy-follow-list="${list}" aria-description="Shows the list">${inner}</button></div>`
                : `<div>${inner}</div>`;
        };
        screen.querySelector("[data-fy-bell-slot]").innerHTML = visit.isMine ? "" : bellMarkup(profile);
        const share = `<button class="fy-share-profile-button" type="button" data-fy-share-profile>${PROFILE_MORE_COPY.shareProfile}</button>`;
        const notice = visit.bellNotice ? `<p class="fy-profile-note" role="status">${esc(visit.bellNotice)}${visit.bellNotice === PROFILE_MORE_COPY.bellBlocked ? ` <button class="fy-note-button" type="button" data-fy-bell-help>${PROFILE_MORE_COPY.bellHelp}</button>` : ""}</p>` : "";
        let actions, message = "";
        if (visit.isMine) actions = `<div class="fy-own-actions"><button class="fy-follow-button" type="button" data-fy-edit-profile>Edit profile</button>${share}</div>
            ${canImport(visit) && visit.own.emptyPosts === false ? '<button type="button" class="fy-follow-button fy-import-button" data-fy-import><img alt="" decoding="async" src="../assets/app/tiktok-icon-black-square.webp">Import from TikTok</button>' : ""}`;
        else if (watchOnly) actions = `<p class="fy-profile-note">${esc(watchOnly)}</p>`;
        else {
            actions = followMarkup(visit) + notice;
            const mutual = profile.is_mutual_follow && profile.accepts_messages;
            if (forYouScreens()?.chatEnabled?.() && selection()?.for_you_mode === "profile" && selection().identity_id
                && (mutual || profile.messages_everyone)) {
                message = `<button type="button" data-fy-message="${esc(selection().identity_id)}" class="fy-follow-button${mutual ? " is-primary" : ""}">${BUBBLE}Message</button>`;
            }
        }
        const header = `<div class="fy-profile-header">
            ${profile.avatar_url ? `<button class="fy-photo-button" type="button" data-fy-photo aria-label="${esc(handle)}">${avatarMarkup(profile, { size: "profile" })}</button>` : avatarMarkup(profile, { size: "profile" })}
            <h2 class="fy-profile-handle"><span>${esc(handle)}</span>${profile.creator_badge ? CREATOR_MARK : ""}</h2>
            ${profile.is_mutual_follow ? `<span class="fy-pill-label">${COPY.mutuals}</span>` : ""}
            ${profile.school_email_verified ? `<button class="fy-school-pill" type="button" data-fy-school-email aria-haspopup="dialog" aria-label="School email verified, more information">${SCHOOL_MARK}<span>School email verified</span></button>` : ""}
            ${stats.length ? `<dl class="fy-profile-stats">${stats.map(stat).join("")}</dl>` : ""}
            ${profile.bio ? `<p class="fy-profile-bio">${bioMarkup(profile.bio, profile.bio_mentions)}</p>` : ""}
            ${favoriteSongMarkup(profile.favorite_song)}
            ${actions}
            ${visit.isMine ? notice : `<div class="fy-profile-pair">${message}${share}</div>`}
        </div>`;
        const body = screen.querySelector("[data-fy-profile-body]");
        const existing = body.querySelector(".fy-profile-header");
        const template = document.createElement("template");
        template.innerHTML = header.trim();
        const next = template.content.firstElementChild;
        const actionsRow = existing.querySelector(".fy-own-actions");
        const newRow = next.querySelector(".fy-own-actions");
        // Keep the actual buttons connected through avatar, song, bio and
        // stats reads. Removing one between pointerdown and click loses taps.
        if (actionsRow && newRow && existing.dataset.identity === visit.identityId) {
            const children = [...next.children];
            const split = children.indexOf(newRow);
            for (const child of [...existing.children]) if (child !== actionsRow) child.remove();
            actionsRow.before(...children.slice(0, split));
            actionsRow.after(...children.slice(split + 1));
        } else {
            next.dataset.identity = visit.identityId;
            existing.replaceWith(next);
        }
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
        // A fast tap can beat the profile read that verifies the import destination.
        if (config()?.for_you_tiktok_import_enabled === true) await visit.ownReady;
        if (!open.has(visit) || visit.identityId !== identity.id) return;
        const saved = await openProfileEditor({
            identity, setupAPI,
            onImport: fresh => importVideos(visit, fresh), canImport: () => canImport(visit),
        });
        if (saved) void loadProfile(visit);
        return undefined;
    }

    // ---- your own profile (OwnForYouProfileScreen) -------------------------------
    /** Your counts, your profile's views, and (with saves) Reposts and Liked. */
    async function setUpOwn(visit, read) {
        const { identityId } = visit;
        const config = forYouConfig();
        visit.own = { saves: config.for_you_saves_enabled === true, repostsPublic: config.for_you_reposts_public === true, identity: null };
        const setupAPI = await forYouSetupAPI();
        const [list, stats] = await Promise.all([
            setupAPI?.profiles().catch(() => null), setupAPI?.stats(identityId).catch(() => null),
        ]);
        if (visit.read !== read) return;
        visit.own.identity = (Array.isArray(list) ? list : list?.identities || []).find((item) => item.id === visit.identityId) || null;
        if (visit.profile && stats) Object.assign(visit.profile, { posts: stats.posts, followers: stats.followers, following: stats.following, likes: stats.likes ?? visit.profile.likes });
        if (visit.profile) renderHeader(visit);
        renderViews(visit);
        void refreshDrafts(visit);
    }

    async function refreshDrafts(visit) {
        const owner = api.userId();
        const read = visit.read;
        const { listDrafts } = await import("./post-drafts.js");
        const drafts = await listDrafts(owner).catch(() => []);
        if (!read || visit.read !== read || api.userId() !== owner) return;
        if (visit.cover) URL.revokeObjectURL(visit.cover);
        visit.cover = drafts[0]?.cover ? URL.createObjectURL(drafts[0].cover) : null;
        visit.draftCount = drafts.length;
        if (visit.tab === "posts" && visit.loaded) {
            visit.tileObserver?.disconnect();
            visit.screen.querySelector("[data-fy-grid-host]").replaceChildren();
            renderGrid(visit);
        }
    }

    async function showDrafts(visit) {
        const userId = api.userId();
        const { draftsSheet } = await import("./post-drafts.js");
        if (!open.has(visit) || api.userId() !== userId) return;
        const picked = await draftsSheet(userId);
        if (!open.has(visit) || api.userId() !== userId) return;
        if (picked) {
            const { openPostFlow } = await import("./post.js");
            await openPostFlow(null, { entry: { kind: "draft", userId, id: picked.id } });
        }
        if (open.has(visit) && api.userId() === userId) await refreshDrafts(visit);
    }

    /**
     * The eye and the 7-day count at the top right (ForYouProfileViewsButton):
     * older servers offer the count only. History stays reachable at zero.
     */
    function renderViews(visit) {
        const button = visit.screen.querySelector("[data-fy-views]");
        const count = Number(visit.own?.identity?.profile_views_7d) || 0;
        const shown = visit.own?.identity?.profile_view_history_available === true || (Boolean(visit.own?.saves) && count > 0);
        button.hidden = !shown;
        if (!shown) return;
        const spoken = `${count.toLocaleString("en-US")} ${count === 1 ? "profile view" : "profile views"} in the last 7 days`;
        button.setAttribute("aria-label", count ? spoken : "Profile views");
        button.dataset.note = `${spoken}.`;
        button.innerHTML = `${EYE_ICON}<span>${formatShort(count)}</span>`;
    }

    async function toggleViewsNote(visit) {
        const identity = visit.own?.identity;
        if (identity?.profile_view_history_available === true) {
            const [{ openViews }, setupAPI, { ensureSetupStyles }] = await Promise.all([
                import("./profile-views.js"), forYouSetupAPI(), import("./setup.js"),
            ]);
            await ensureSetupStyles();
            if (open.has(visit) && identity === visit.own?.identity && setupAPI && !visit.history?.open) {
                visit.history = openViews(identity, setupAPI);
            }
            return;
        }
        const button = visit.screen.querySelector("[data-fy-views]");
        let note = visit.screen.querySelector("[data-fy-views-note]");
        if (note) { note.remove(); button.setAttribute("aria-expanded", "false"); return; }
        note = document.createElement("p");
        note.className = "fy-views-note";
        note.dataset.fyViewsNote = "";
        note.setAttribute("role", "status");
        note.textContent = button.dataset.note;
        button.parentElement.append(note);
        button.setAttribute("aria-expanded", "true");
    }

    function renderPrivate(visit) {
        visit.screen.querySelector("[data-fy-grid-host]").innerHTML = `<div class="fy-private-card">${ICONS.lock}<strong>${COPY.privateTitle}</strong><span>${COPY.privateMessage}</span></div>`;
    }

    async function loadPosts(visit, first = false) {
        if (visit.loadingPosts || (!first && !visit.cursor)) return;
        // A GET can snapshot the grid before a write and arrive after its queue
        // has settled. Keep only changes overlapping this page, never the queue.
        const request = { likes: new Map(), reposts: new Map() };
        const sameSession = api.shareSession(api.account());
        const current = () => visit.loadingPosts === request && sameSession();
        visit.loadingPosts = request;
        const host = visit.screen.querySelector("[data-fy-grid-host]");
        host.querySelector(":scope > .fy-notice")?.remove();
        // A post on its way is there while the rest loads.
        if (first && visit.waiting?.posts().length) renderGrid(visit);
        try {
            const tab = visit.tab;
            const actor = selection();
            const askedAt = Date.now();
            const page = await fetchTab(visit, tab, first ? null : visit.cursor);
            if (!current()) return;
            for (const id of page?.private_repost_ids || []) visit.privateRepostIds.add(id);
            const keep = await playable(page);
            if (!current()) return;
            const fresh = (page?.posts || []).filter(keep).filter((post) => visible(visit, post)).filter((post) => !visit.posts.some((item) => item.id === post.id));
            if (canImport(visit) && tab === "posts" && !visit.posts.length && !fresh.length) {
                await import("./setup.js").then(({ ensureSetupStyles }) => ensureSetupStyles()).catch(() => {});
            }
            if (!current()) return;
            visit.loaded = true;
            const switched = actor !== selection();
            if (switched) fresh.forEach(hooks.hearts.invalidate);
            for (const post of fresh) {
                const heart = request.likes.get(post.id);
                if (heart && !switched) hooks.hearts.apply(post, heart);
                const repost = request.reposts.get(post.id);
                if (repost) hooks.reposts.apply(post, { saved: repost.saved_by_me, count: repost.counts.saves });
            }
            visit.posts.push(...fresh);
            visit.cursor = page?.next_cursor || null;
            renderGrid(visit);
            if (tab === "posts") visit.waiting?.listed((page?.posts || []).map((post) => post.id), { first, askedAt });
            for (const player of listPlayers) if (player.visit === visit) player.setPosts(visit.posts.slice(), { end: null });
        } catch (error) {
            if (!current()) return;
            const code = error?.detail?.code || error?.detail?.detail?.code;
            if (isWebOff(error)) hooks.turnOff();
            else if (code === "for_you_profile_private") renderPrivate(visit);
            else if (first) {
                const notice = `<div class="fy-notice"><p>${COPY.gridFailed}</p><button class="fy-state-button fy-state-button-dark" type="button" data-fy-retry-grid>${COPY.tryAgain}</button></div>`;
                if (visit.waiting?.posts().length) host.insertAdjacentHTML("beforeend", notice);
                else host.innerHTML = notice;
            }
        } finally {
            if (visit.loadingPosts === request) visit.loadingPosts = null;
        }
    }

    /**
     * The first page again for a post that just went out: what it adds goes in
     * after the post it follows, and nothing else moves (ForYouPostGrid.readForNewPost).
     */
    async function readForNewPost(visit) {
        // Not under a player: its posts keep their order until it closes.
        const ready = () => open.has(visit) && visit.tab === "posts" && !visit.loadingPosts && !players().some((player) => player.visit === visit);
        if (!ready()) return;
        if (!visit.loaded) return void await loadPosts(visit, true);
        const { identityId, posts } = visit;
        const sameSession = api.shareSession(api.account());
        const askedAt = Date.now();
        let page;
        try { page = await fetchTab(visit, "posts", null); } catch (error) {
            if (sameSession() && isWebOff(error)) hooks.turnOff();
            return;
        }
        const keep = await playable(page);
        if (!sameSession() || !ready() || visit.identityId !== identityId || visit.posts !== posts) return;
        let previous = -1;
        for (const post of (page?.posts || []).filter(keep).filter((item) => visible(visit, item))) {
            const known = posts.findIndex((item) => item.id === post.id);
            if (known < 0) posts.splice(previous + 1, 0, post);
            previous = known < 0 ? previous + 1 : known;
        }
        renderGrid(visit);
        visit.waiting.listed((page?.posts || []).map((post) => post.id), { first: true, askedAt });
    }

    /** The count over the grid is the server's: read again as a post arrives. */
    async function refreshStats(visit) {
        const { identityId, profile } = visit;
        const setupAPI = await forYouSetupAPI();
        const stats = await setupAPI?.stats(identityId).catch(() => null);
        if (!stats || !open.has(visit) || visit.profile !== profile || visit.identityId !== identityId) return;
        profile.posts = stats.posts;
        renderHeader(visit);
    }

    /** The tabs: yours (with saves) Posts · Reposts · Liked; someone else's Posts · Reposts while reposts are public. */
    function tabsFor(visit) {
        if (visit.isMine && visit.own?.saves) return [["posts", ICONS.grid, "Posts"], ["reposts", ICONS.repost, "Reposts"], ["liked", LIKED_ICON, "Liked"]];
        if (visit.isMine && visit.own) return [];
        return config()?.for_you_reposts_public === true ? [["posts", ICONS.grid, "Posts"], ["reposts", ICONS.repost, "Reposts"]] : [];
    }

    /** One page of the shown tab: someone else's through the public routes, yours through your own (OwnForYouProfileScreen.list). */
    async function fetchTab(visit, tab, cursor) {
        if (!visit.isMine || !visit.own) return api.profilePosts(visit.identityId, { sourcePostId: visit.sourcePostId, sourceCommentId: visit.sourceCommentId, cursor, tab });
        const setupAPI = await forYouSetupAPI();
        if (tab === "liked") return setupAPI.likedPosts(visit.identityId, { cursor });
        if (tab === "reposts") return visit.own.repostsPublic ? setupAPI.ownPosts(visit.identityId, { cursor, tab: "reposts" }) : setupAPI.savedPosts({ cursor });
        return setupAPI.ownPosts(visit.identityId, { cursor });
    }

    function tileOf(visit, post, index) {
        const own = visit.isMine && visit.own;
        return tileMarkup(post, index, `@${visit.profile?.username || ""}`, Boolean(own) && visit.tab === "reposts" && visit.privateRepostIds.has(post.id));
    }

    function renderGrid(visit) {
        const host = visit.screen.querySelector("[data-fy-grid-host]");
        const names = tabsFor(visit);
        const tabButtons = names.map(([name, icon, label]) => {
            const privacy = name === "liked" ? ` aria-description="${OWN_COPY.onlyYouLiked}"` : "";
            return `<button class="fy-grid-tab" type="button" role="tab" data-haptic="${visit.tab === name ? "manual" : "selection"}" data-fy-grid-tab="${name}" aria-label="${label}" aria-selected="${visit.tab === name}"${privacy}>
                ${icon}${name === "liked" ? ICONS.lock : ""}
            </button>`;
        });
        const tabs = names.length
            ? `<div class="fy-grid-tabs" role="tablist">${tabButtons.join("")}</div>`
            : `<div class="fy-grid-tabs" aria-hidden="true">${ICONS.grid}</div>`;
        const own = visit.isMine && visit.own;
        // "Only you can see …" over your Liked, and over Reposts holding a locked one.
        const note = !own ? null : visit.tab === "liked" ? OWN_COPY.onlyYouLiked
            : visit.tab === "reposts" && visit.posts.some((post) => visit.privateRepostIds.has(post.id)) ? OWN_COPY.onlyYouReposts : null;
        const noteMarkup = note ? `<p class="fy-only-you">${ICONS.lock}<span>${esc(note)}</span></p>` : "";
        const showDraftsTile = own && visit.tab === "posts" && visit.draftCount > 0;
        const waiting = visit.waiting?.posts().length > 0;
        // Keep the header stable across tabs. Empty profiles get the prompt on Posts instead.
        const emptyPosts = visit.posts.length === 0 && !waiting;
        if (own && visit.tab === "posts" && visit.loaded && own.emptyPosts !== emptyPosts) {
            own.emptyPosts = emptyPosts;
            if (canImport(visit)) renderHeader(visit);
        }
        const prompt = canImport(visit) && own.emptyPosts && visit.tab === "posts" ? `<div class="fy-setup-card fy-import-prompt">
            <h3>Have TikToks? Bring them here.</h3>
            <p class="fy-setup-detail">Your videos, name and photo, in one step.</p>
            <button type="button" class="fy-setup-primary fy-setup-medium" data-fy-import>Import from TikTok</button>
        </div>` : "";
        if (!visit.posts.length && !showDraftsTile && !waiting) {
            const empty = own ? OWN_COPY.empty[visit.tab] : visit.tab === "reposts" ? "No reposts yet." : COPY.gridEmpty;
            host.innerHTML = `${tabs}${noteMarkup}${prompt || `<p class="fy-grid-empty">${esc(empty)}</p>`}`;
            return;
        }
        let grid = host.querySelector("[data-fy-grid]");
        if (!grid) {
            host.innerHTML = `${tabs}${noteMarkup}<div class="fy-grid" data-fy-grid role="list"></div><div class="fy-grid-sentinel" data-fy-grid-sentinel></div>`;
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
        if (prompt && !host.querySelector(".fy-import-prompt")) grid.insertAdjacentHTML("beforebegin", prompt);
        if (!prompt) host.querySelector(".fy-import-prompt")?.remove();
        if (note && !host.querySelector(".fy-only-you")) grid.insertAdjacentHTML("beforebegin", noteMarkup);
        if (showDraftsTile && !grid.querySelector("[data-fy-drafts-tile]")) {
            grid.insertAdjacentHTML("afterbegin", `<button class="fy-tile" type="button" data-fy-drafts-tile>
                ${visit.cover ? `<img src="${esc(visit.cover)}" alt="">` : ""}
                <span class="fy-tile-views">Drafts: ${visit.draftCount}</span>
            </button>`);
        }
        // The tiles there keep their place; each post without one gets it where the list has it.
        const drawn = [...grid.querySelectorAll("[data-fy-tile]")];
        visit.posts.forEach((post, index) => {
            const tile = drawn[0];
            if (tile?.dataset.fyTilePost === post.id) { drawn.shift().dataset.fyTile = index; return; }
            const template = document.createElement("template");
            template.innerHTML = tileOf(visit, post, index).trim();
            let made = template.content.firstElementChild;
            made.dataset.fyTilePost = post.id;
            grid.insertBefore(made, tile || null);
            if (visit.waiting) made = visit.waiting.become(post.id, made);
            visit.tileObserver.observe(made);
        });
        visit.waiting?.place(grid);
        visit.replies.sync();
    }

    function visible(visit, post) {
        return !visit.removed.has(post.id) && !visit.blocked.has(post.owner?.user_id);
    }

    // A report or block also applies to cached tabs and any page already in flight.
    function purgeGrid(visit) {
        const keep = (post) => visible(visit, post);
        for (const tab of Object.values(visit.byTab)) tab.posts = tab.posts.filter(keep);
        if (visit.posts.every(keep)) return;
        visit.posts = visit.posts.filter(keep);
        visit.tileObserver?.disconnect();
        visit.screen.querySelector("[data-fy-grid-host]").replaceChildren();
        renderGrid(visit);
    }

    // ProfileTabSwipe.swift. Only a rendered neighbor is reachable, so a
    // private profile, a loading header or a single-tab grid stays inert.
    function bindTabSwipe(visit) {
        const { screen } = visit;
        const body = screen.querySelector("[data-fy-profile-body]");
        let pan = null;
        function reset() {
            if (pan?.next && pan.motion) {
                clearRuntimeStyles(pan.tab, "--fy-tab-shift");
                clearRuntimeStyles(pan.grid, "translate");
            }
            pan = null;
        }
        body.addEventListener("touchstart", (event) => {
            reset();
            const touch = event.touches[0];
            if (event.touches.length !== 1 || touch.clientX <= 44 || event.defaultPrevented) return;
            const tab = body.querySelector('[data-fy-grid-tab][aria-selected="true"]');
            if (!tab) return;
            pan = {
                tab, read: visit.read, grid: body.querySelector("[data-fy-grid]"),
                motion: !matchMedia("(prefers-reduced-motion: reduce)").matches,
                x: touch.clientX, y: touch.clientY, samples: [[touch.clientX, event.timeStamp]],
            };
        }, { passive: true });
        body.addEventListener("touchmove", (event) => {
            if (!pan) return;
            if (!event.cancelable || event.touches.length !== 1 || !pan.tab.isConnected) return reset();
            const { clientX: x, clientY: y } = event.touches[0];
            const dx = x - pan.x;
            if (!pan.next) {
                if (Math.max(Math.abs(dx), Math.abs(y - pan.y)) < 8) return;
                if (Math.abs(dx) <= Math.abs(y - pan.y)) return reset();
                pan.next = dx < 0 ? pan.tab.nextElementSibling : pan.tab.previousElementSibling;
                if (!pan.next?.matches("[data-fy-grid-tab]")) return reset();
                pan.step = dx < 0 ? 1 : -1;
                pan.width = body.clientWidth;
            }
            // Keep vertical scrolling, pinch zoom and the browser's edge
            // gesture native. A claimed swipe must not also open its tile.
            event.preventDefault();
            pan.samples = [...pan.samples.slice(-4), [x, event.timeStamp]];
            if (pan.motion) {
                const shift = Math.max(0, Math.min(1, -pan.step * dx / pan.width));
                setRuntimeStyles(pan.tab, { "--fy-tab-shift": `${pan.step * shift * pan.tab.clientWidth}px` });
                setRuntimeStyles(pan.grid, { translate: `${dx * 0.35}px` });
            }
        }, { passive: false });
        body.addEventListener("touchcancel", reset, { passive: true });
        body.addEventListener("touchend", (event) => {
            const drag = pan;
            reset();
            if (!drag?.next || event.touches.length || !drag.tab.isConnected || drag.read !== visit.read
                || screen.classList.contains("hidden") || visit.tab !== drag.tab.dataset.fyGridTab) return;
            const touch = event.changedTouches[0];
            const { step, samples } = drag;
            const distance = (drag.x - touch.clientX) * step;
            const [x, time] = samples[0];
            const speed = (x - touch.clientX) * step / Math.max(1, event.timeStamp - time);
            if (distance <= Math.abs(touch.clientY - drag.y) * 1.5 || !(distance > 60 || (distance > 24 && speed > 0.6))) return;
            const next = drag.next.dataset.fyGridTab;
            if (!tabsFor(visit).some(([name]) => name === next)) return;
            window.ValidPreferences?.haptic?.("selection");
            switchTab(visit, next);
            if (drag.motion) body.querySelector("[data-fy-grid]")?.animate(
                { translate: [`${step * drag.width * 0.25}px`, "0px"] }, { duration: 240, easing: "ease-out" });
        }, { passive: true });
    }

    function bindProfile(visit) {
        bindTabSwipe(visit);
        const { screen } = visit;
        screen.addEventListener("click", async (event) => {
            if (event.target.closest("[data-fy-close]")) return closeScreen(screen);
            if (event.target.closest("[data-fy-retry-profile]")) return loadProfile(visit);
            if (event.target.closest("[data-fy-retry-grid]")) return loadPosts(visit, true);
            const message = event.target.closest("[data-fy-message]");
            if (message) {
                // The room below already owns the draft and this profile’s conversation.
                if (visit.fromChat) return closeScreen(screen);
                message.disabled = true;
                try {
                    await forYouScreens()?.openChat({ identityId: message.dataset.fyMessage, peerId: visit.identityId,
                        opensAsRequest: !(visit.profile.is_mutual_follow && visit.profile.accepts_messages),
                        peerHandle: visit.profile.username, requestId: visit.messageId ||= crypto.randomUUID() });
                } catch (_) {
                    if (message.isConnected) await alertSheet({ title: "Couldn't open this chat." });
                } finally { message.disabled = false; }
                return;
            }
            if (event.target.closest("[data-fy-profile-menu]")) return profileMenu(visit);
            if (event.target.closest("[data-fy-drafts-tile]")) return showDrafts(visit);
            const waiting = event.target.closest("[data-fy-waiting]");
            if (waiting) return visit.waiting.tapped(waiting.dataset.fyWaiting);
            if (event.target.closest("[data-fy-views]")) return toggleViewsNote(visit);
            if (!event.target.closest("[data-fy-views-note]")) visit.screen.querySelector("[data-fy-views-note]")?.remove();
            if (event.target.closest("[data-fy-photo]")) return void openPhoto(visit.profile);
            if (event.target.closest("[data-fy-share-profile]")) return void shareSheet({ profile: { identityId: visit.identityId, handle: visit.profile?.username || "" }, api, chatsEnabled: api.chatsEnabled() });
            if (event.target.closest("[data-fy-school-email]")) return void import("../settings/school-email-badge.js").then(m => m.showSchoolEmailExplanation()).catch(() => null);
            if (event.target.closest("[data-fy-bell]")) return void toggleBell(visit);
            if (event.target.closest("[data-fy-bell-help]")) return void bellHelp(visit);
            const mention = event.target.closest("[data-fy-mention]");
            if (mention) {
                mention.dataset.haptic = "selection";
                return void openProfile({ owner: { user_id: mention.dataset.fyMention, identity_kind: "alt" } });
            }
            const gridTab = event.target.closest("[data-fy-grid-tab]");
            if (gridTab) return switchTab(visit, gridTab.dataset.fyGridTab);
            const follow = event.target.closest("[data-fy-follow-action]");
            if (follow) return followAction(visit, follow);
            const list = event.target.closest("[data-fy-follow-list]");
            if (list) return openLists(visit, list.dataset.fyFollowList);
            if (event.target.closest("[data-fy-switch-profile]")) return switchProfile(visit);
            if (event.target.closest("[data-fy-import]")) return importVideos(visit);
            if (event.target.closest("[data-fy-edit-profile]")) {
                if (visit.editing || visit.switching) return;
                visit.editing = true;
                try { return await editProfile(visit); } finally { visit.editing = false; }
            }
            if (event.target.closest("[data-fy-switcher]")) {
                if (visit.switching || visit.editing) return;
                visit.switching = true;
                // A switch shows the new profile here (ForYouMyProfileScreen follows the gate).
                return import("./profile-switcher.js").then(async ({ openSwitcher, switcherStore }) => {
                    if (!open.has(visit)) return;
                    await openSwitcher({ onImport: canImport(visit) ? (fresh) => importVideos(visit, fresh) : null });
                    if (!open.has(visit)) return;
                    await switcherStore().load();
                    const active = switcherStore().active();
                    if (!active || !open.has(visit) || screen.classList.contains("hidden")) return;
                    if (active.id === visit.identityId) {
                        // Edits from the switcher can change the visible account
                        // without selecting a different one. Dismissal alone
                        // must leave the current tab and scroll position intact.
                        const previous = visit.own?.identity;
                        if (previous && (previous.favorite_song?.track_id !== active.favorite_song?.track_id
                            || ["username", "bio", "avatar_version", "has_avatar", "is_private"]
                                .some(field => previous[field] !== active[field]))) void loadProfile(visit);
                        return;
                    }
                    // The same page, now the new profile (iOS redraws it in place: .id(active.id)).
                    visit.identityId = active.id;
                    visit.profile = null;
                    visit.actingHandle = null;
                    Object.assign(visit, { loadingPosts: null, loaded: false, posts: [], cursor: null, tab: "posts", byTab: {}, privateRepostIds: new Set(), own: null });
                    screen.querySelector("[data-fy-views-note]")?.remove();
                    screen.querySelector("[data-fy-views]").setAttribute("aria-expanded", "false");
                    renderViews(visit);
                    visit.tileObserver?.disconnect();
                    visit.screen.querySelector("[data-fy-grid-host]").innerHTML = `<span class="fy-spinner fy-spinner-dark" role="status" aria-label="${COPY.loadingProfile}"></span>`;
                    void loadProfile(visit);
                }).finally(() => { visit.switching = false; });
            }
            const tile = event.target.closest("[data-fy-tile]");
            if (tile) return openList(visit, Number(tile.dataset.fyTile));
        });
    }

    function switchTab(visit, tab, refresh = false) {
        if (tab === visit.tab && !refresh) return;
        if (!refresh) visit.byTab[visit.tab] = { posts: visit.posts, cursor: visit.cursor, loaded: visit.loaded };
        visit.loadingPosts = null;
        visit.tab = tab;
        const saved = visit.byTab[tab];
        visit.loaded = Boolean(saved?.loaded);
        visit.posts = saved?.posts || [];
        visit.cursor = saved?.cursor || null;
        visit.tileObserver?.disconnect();
        visit.screen.querySelector("[data-fy-grid-host]").innerHTML = "";
        if (saved?.loaded) renderGrid(visit);
        else { renderGrid(visit); void loadPosts(visit, true); }
    }

    /** The line under Follow. The iPhone shows what changed for 3 seconds; how to allow notifications stays. */
    function bellLine(visit, text, stays = false) {
        clearTimeout(visit.bellTimer);
        visit.bellNotice = text;
        renderHeader(visit);
        if (text && !stays) visit.bellTimer = setTimeout(() => { if (open.has(visit)) bellLine(visit, null); }, 3_000);
    }

    /** The bell (AltPostProfileScreen.setBell): a tap flips it for the selected profile's follow. */
    async function toggleBell(visit) {
        const { profile } = visit;
        const button = visit.screen.querySelector("[data-fy-bell]");
        if (!profile || button?.disabled) return;
        button.disabled = true;
        const alerts = profile.post_notifications === true ? null : bellAlerts(config(), hooks.notifications()).catch(() => "off");
        const { on, error } = await setBell(api, profile, selection()?.identity_id || null);
        if (button.isConnected) button.disabled = false;
        if (!open.has(visit) || visit.profile !== profile || error?.staleAccount) return;
        if (error) {
            // Not following any more (409), or switched off (404): the profile says whether to show the bell.
            if (error.status === 409 || error.status === 404) await loadProfile(visit);
            if (error.status !== 409 && open.has(visit) && visit.profile) bellLine(visit, PROFILE_MORE_COPY.bellFailed, true);
            return;
        }
        profile.post_notifications = on;
        bellLine(visit, on ? null : PROFILE_MORE_COPY.bellOff(profile.username));
        const alert = on ? await alerts : null;
        if (!alert || !open.has(visit) || visit.profile !== profile || profile.post_notifications !== true) return;
        if (alert === "on") bellLine(visit, PROFILE_MORE_COPY.bellOn(profile.username));
        else bellLine(visit, alert === "blocked" ? PROFILE_MORE_COPY.bellBlocked : PROFILE_MORE_COPY.bellNotEnabled, true);
    }

    /** The steps for this phone; the bell is already on, so once they are allowed it says so. */
    async function bellHelp(visit) {
        const { profile } = visit;
        const answer = await hooks.notifications()?.help?.();
        if (answer === "granted" && open.has(visit) && visit.profile === profile) bellLine(visit, PROFILE_MORE_COPY.bellOn(profile.username));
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
        if (!state.following) visit.bellNotice = null;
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
                ${visit.onReportComment ? `<button class="fy-sheet-row" type="button" data-fy-choice="report-comment">${ICONS.flag}<span>Report comment</span></button>` : ""}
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
        if (visit.fromChat && !open.has(visit)) return;
        if (choice === "report-comment") return void visit.onReportComment?.();
        if (choice !== "block") return;
        const hasProfile = Boolean(selection()?.identity_id);
        const ok = await confirmSheet({
            title: COPY.blockProfileTitle,
            message: `${COPY.blockProfileMessage}${hasProfile ? " You can undo this in For You profiles." : ""}`,
            confirmLabel: COPY.block, cancelLabel: COPY.cancel, destructive: true,
        });
        if (!ok || (visit.fromChat && !open.has(visit))) return;
        try {
            await api.blockProfile(visit.identityId, { sourcePostId: visit.sourcePostId, sourceCommentId: visit.sourceCommentId });
        } catch (error) {
            if (visit.fromChat && !open.has(visit)) return;
            if (isOffAnswer(error) && error?.status === 403) return hooks.turnOff();
            return alertSheet({ title: COPY.blockFailed, confirmLabel: COPY.ok });
        }
        // Back can remove this profile from ownerBlocked's open visits
        // while the confirmed block is in flight. Its room still needs to close.
        if (!open.has(visit)) visit.fromChat?.blocked();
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
                // Likes and reposts can belong to another author.
                openProfile: (post) => post.owner?.user_id === visit.identityId ? closeScreen(screen) : hooks.openProfile(post),
                nearEnd: (at, total) => { if (at >= total - 4) void loadPosts(visit); },
                retryEnd: () => null,
            },
        });
        player.visit = visit;
        player.screen = screen;
        listPlayers.add(player);
        screen.addEventListener("click", (event) => { if (event.target.closest("[data-fy-close]")) closeScreen(screen); });
        openScreen(screen);
        visit.dwell?.move("postViewer", performance.now());
        visit.dwell?.openedPost();
        player.setPosts(visit.posts.slice(), { end: null });
        requestAnimationFrame(() => {
            if (!listPlayers.has(player)) return;
            player.pager.scrollToIndex(index, { smooth: false });
            requestAnimationFrame(() => {
                if (!listPlayers.has(player)) return;
                player.show();
                root.focus({ preventScroll: true });
            });
        });
        await whenHidden(screen);
        player.destroy();
        listPlayers.delete(player);
        if (visit.postsDirty && open.has(visit)) refreshOwnPosts(visit);
        if (visit.repostsDirty && open.has(visit)) refreshReposts(visit);
        if (visit.likesDirty && open.has(visit)) refreshLikes(visit);
        if (open.has(visit)) visit.waiting?.readAgain();
        visit.dwell?.move("profile", performance.now());
        screen.remove();
    }

    // Page order, cursor and lock badges can all change after a pin or an
    // audience change. Refresh once on return, without moving the player.
    function refreshOwnPosts(visit) {
        delete visit.byTab.posts;
        visit.postsDirty = visit.tab === "posts" && players().some(player => player.visit === visit);
        if (visit.tab === "posts" && !visit.postsDirty) switchTab(visit, "posts", true);
    }

    function refreshLikes(visit) {
        delete visit.byTab.liked;
        visit.likesDirty = visit.tab === "liked" && players().some(player => player.visit === visit);
        if (visit.tab === "liked" && !visit.likesDirty) switchTab(visit, "liked", true);
    }

    function refreshReposts(visit) {
        delete visit.byTab.reposts;
        if (visit.tab !== "reposts") return;
        visit.repostsDirty = players().some((player) => player.visit === visit);
        if (visit.repostsDirty) return;
        visit.privateRepostIds.clear();
        switchTab(visit, "reposts", true);
    }

    return {
        open: openProfile,
        selectionChanged() {
            for (const visit of open) {
                visit.posts.forEach(hooks.hearts.invalidate);
                for (const grid of Object.values(visit.byTab)) grid.posts.forEach(hooks.hearts.invalidate);
            }
        },
        ownerChanged(post, change) {
            if (!("pinned" in change || "audience" in change)) return;
            for (const visit of open) {
                for (const grid of [visit, ...Object.values(visit.byTab)]) {
                    const copy = grid.posts.find(item => item.id === post.id);
                    if (copy) Object.assign(copy, change);
                }
                if (visit.isMine && visit.identityId === post.owner.user_id) refreshOwnPosts(visit);
            }
        },
        likeChanged(id, state, actor) {
            for (const visit of open) {
                visit.loadingPosts?.likes.set(id, { liked: state.liked, likes: state.likes });
                for (const grid of [visit, ...Object.values(visit.byTab)]) {
                    const copy = grid.posts.find(item => item.id === id);
                    if (copy) hooks.hearts.apply(copy, state);
                }
                if (visit.isMine && visit.identityId === actor) refreshLikes(visit);
            }
        },
        repostsChanged(id, state) {
            for (const visit of open) {
                if (visit.loadingPosts) {
                    // A PUT may publish a queued Undo as its preview. Let the
                    // queue correct this tiny copy too if that Undo is refused.
                    const copy = { id };
                    hooks.reposts.apply(copy, state);
                    visit.loadingPosts.reposts.set(id, copy);
                }
                for (const grid of [visit, ...Object.values(visit.byTab)]) {
                    const post = grid.posts.find((item) => item.id === id);
                    if (post) hooks.reposts.apply(post, state);
                }
                if (visit.isMine) refreshReposts(visit);
            }
        },
        players,
        isOpen: () => open.size > 0,
        resume() {
            for (const visit of open) visit.dwell?.setActive(true, performance.now());
        },
        ownerBlocked(identityId) {
            for (const visit of [...open]) {
                if (visit.identityId === identityId) {
                    for (const player of listPlayers) if (player.visit === visit) closeScreen(player.screen);
                    closeScreen(visit.screen);
                    visit.fromChat?.blocked();
                } else {
                    visit.blocked.add(identityId);
                    purgeGrid(visit);
                }
            }
        },
        pause() {
            for (const visit of open) visit.dwell?.setActive(false, performance.now());
        },
        postRemoved(postId) {
            for (const player of listPlayers) {
                if (!player.posts.length && player.visit.posts.some(item => item.id === postId)) closeScreen(player.screen);
            }
            for (const visit of open) {
                if (visit.isMine && visit.tab === "posts" && visit.posts.some(item => item.id === postId)
                    && visit.profile?.posts > 0) {
                    visit.profile.posts -= 1;
                    renderHeader(visit);
                }
                visit.removed.add(postId);
                purgeGrid(visit);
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
