// For You on the web (validapp.lol/app): the Feed tab's "For You" page, as
// on the iPhone (six7 ios Views/Feed/ForYou/FeedModeSwitch.swift,
// ForYouScreen.swift, ForYouPostPage.swift), and the For You profiles opened
// from it. app.js loads this on demand, only while the server's switch is on
// (contract.js); with it off nothing here runs and the Feed tab is as before.

import { BLOCK_CHANGE_EVENT } from "../api.js";
import { alertSheet, confirmSheet } from "../ui-dialogs.js";
import { showToast } from "../toast.js";
import { setRuntimeStyles } from "../runtime-style.js";
import { installModePager } from "./mode-pager.js";
import { createOpeningPage } from "./opening-page.js";
import { createForYouAPI } from "./api.js";
import { createMediaKeys, forYouEnabled, isOffAnswer, isWebOff, needsMediaKey, pickVideo } from "./contract.js";
import { ProfileDwell, Visits } from "./measure.js";
import { COPY, FeedList, isAltOwner, isVideoPost, ownerLine, watchOnlyLine } from "./model.js";
import { shareSheet } from "./share.js";
import { createHearts } from "./hearts.js";
import { createReposts } from "./reposts.js";
import { createOutbox } from "./outbox.js";
import { createFeedRows } from "./feed-rows.js";
import { holdReply, onReplyAccess } from "./reply-access.js";
import { createPostPlayer } from "./controller.js";
import { connectProfileGate, profileRequired, profilesChanged, requireForYouProfile, resetProfileGate } from "./profile-gate.js";
import { reportSheet, reportThanksSheet } from "./sheets.js";
import { listenForSupportPrompts } from "./support.js";
import { createForYouSettings } from "./settings.js";
import { clearPhotos, photoAnswered, photoProfiles } from "./photos.js";
import { ICONS, headerRowMarkup, stateMarkup } from "./view.js";

const MODE_KEY = "valid:forYou.mode";
const LOCAL_HOST = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const NEAR_END = 4;
const EMPTY_PAGE_BUDGET = 3; // ForYouFeedModel.emptyPageBudget

function ensureStylesheet() {
    const existing = document.querySelector("link[data-for-you-styles]");
    if (existing) return existing.sheet ? Promise.resolve() : new Promise((resolve) => existing.addEventListener("load", resolve, { once: true }));
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.forYouStyles = "";
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
    });
    document.head.append(link);
    return loaded;
}

/**
 * @param {object} context
 * @param {() => object} context.getAPI ValidAPI or DemoAPI
 * @param {() => string|null} context.getUserId
 * @param {() => object|null} context.getConfig the signed-in /config
 * @param {HTMLElement} context.switchHost where the For You / Feed switch goes (the Feed tab)
 * @param {() => boolean} context.feedTabActive
 * @param {(screen: HTMLElement) => void} context.openScreen app.js openDetailScreen
 * @param {(screen: HTMLElement) => void} context.closeScreen app.js closeDetailScreen
 * @param {() => number} [context.feedUnread] the Feed tab's count (FeedTabBadge)
 * @param {() => void} [context.feedPageChanged] the Feed page came on screen, or left it
 * @param {(userId: string) => void} [context.onAccountBlocked]
 */
export async function createForYou(context) {
    await ensureStylesheet();
    const { getAPI, getUserId, getConfig, switchHost } = context;
    // Discover, tags and sounds now use the server's web feed and media checks.
    const discoverOn = () => (getConfig()?.enable_web_for_you === true && getConfig()?.for_you_enabled === true)
        || (LOCAL_HOST && /[?&]foryoudiscover=/.test(location.search));
    const historyOn = () => getConfig()?.for_you_watch_history_enabled === true
        || (LOCAL_HOST && /[?&]foryouwatch=1/.test(location.search));
    const demo = typeof getAPI()?.demoLogin === "function"
        ? await import("./demo.js").then(({ createDemoBackend }) => createDemoBackend({ getUserId }))
        : null;
    const api = createForYouAPI({ getAPI, getUserId, getConfig, demo });
    photoProfiles(id => api.profile(id, { prefetch: true }));
    listenForSupportPrompts();
    // Settings' For You feed switch and Refresh your For You (settings.js).
    const settings = createForYouSettings({
        host: document.getElementById("forYouSettings"), activityHost: document.getElementById("forYouActivity"), api, getUserId,
        onFeedChanged: (on) => { if (on) { off = false; renderSwitch(); sync(); } else turnOff(); },
        onRefreshed: () => { if (shown) void loadFirst("feed"); else resetFeed(); },
        openWatchHistory: historyOn() ? () => void openWatchHistory() : null,
    });
    const mediaKeys = createMediaKeys();
    const now = () => performance.now();

    let mode = readMode();
    let off = false;
    let settingsFor = null;
    let postRoute = null;
    let discover = null;
    let watchHistory = null;
    let shown = false;
    let list = new FeedList();
    let loading = null;
    let loadFailed = false;
    let failures = 0;
    let retryAt = 0;
    let pausedAtEmptyPages = false;
    let selection;
    let selectionRead;
    let selectionDirty = false;
    let channel;
    try { channel = new BroadcastChannel("valid:forYou.selection"); } catch (_) { /* Foreground events still revalidate. */ }
    let outbox = null;
    let visits = new Visits();
    let profiles = null;

    // One sound state for every player. As on the iPhone, posts play with
    // sound; only when the browser refuses it (no tap on the page yet) do they
    // play muted, with the iPhone's "Sound couldn't play. Tap to retry".
    const sound = {
        on: true,
        set(on) {
            this.on = on;
            document.body.classList.toggle("fy-sound-off", !on);
            for (const player of players()) player.pager.setMuted(!on);
        },
    };

    // ---- DOM -------------------------------------------------------------------
    const switchElement = document.createElement("div");
    switchElement.className = "fy-switch-host";
    const layer = document.createElement("section");
    layer.className = "fy-layer";
    layer.hidden = true;
    layer.setAttribute("aria-label", COPY.forYou);
    layer.innerHTML = `<header class="fy-header">${headerRowMarkup("for-you")}</header>
        <div class="fy-pager" data-fy-pager role="feed" aria-label="${COPY.forYou}" aria-busy="false" tabindex="-1"></div>
        <div class="fy-state-host" data-fy-state></div>`;
    document.body.append(layer);
    const pagerRoot = layer.querySelector("[data-fy-pager]");
    const stateHost = layer.querySelector("[data-fy-state]");
    const popular = document.createElement("div");
    popular.className = "fy-popular-pill";
    popular.textContent = "Nothing new from your school yet · Here's what's popular";
    let popularTimer;
    function dismissPopular() {
        list.popularPill = false;
        clearTimeout(popularTimer);
        popular.remove();
    }
    pagerRoot.addEventListener("scroll", () => {
        if (list.popularPill && pagerRoot.scrollTop > pagerRoot.clientHeight / 2) dismissPopular();
    }, { passive: true });
    stateHost.addEventListener("click", (event) => {
        if (event.target.closest("[data-fy-action=reload]")) retryFeed();
    });
    // Posting (post.js): the header's + "Post to For You", its queue and pill.
    const posting = import("./post.js").then((module) => module.connectPosting({ layer, context, ensureSelection: () => ensureSelection() }));

    const reposts = createReposts({
        api, ensureSelection, actorCheck, config: () => enabled() ? getConfig() : null, selection: () => selection, turnOff,
        onChange(id, state) {
            profiles?.repostsChanged(id, state);
            discover?.repostsChanged(id, state);
        },
    });
    let school;
    const hearts = createHearts({
        api, selection: () => selection, actorCheck, enabled,
        onChange(id, state, changed) {
            school?.heart(id, state);
            for (const player of players()) {
                const copy = player.posts.find(item => item.id === id);
                if (!copy) continue;
                hearts.apply(copy, state);
                player.paintLike(copy);
            }
            if (changed) {
                profiles?.likeChanged(id, state, selection?.identity_id);
                discover?.likeChanged(id, state);
            }
        },
    });
    const hooks = {
        postShown: () => opening.postShown(),
        hearts, reposts, actorCheck, refreshActor: () => recheckSelection(true),
        // The browser's notification permission, for the bell.
        notifications: () => context.notifications?.() || null,
        // Posting (post.js), for the comments' Reply with video.
        loadPostFlow: () => import("./post.js"),
        resumePosting: () => void posting.then((post) => post.shown()).catch(() => null),
        openPost,
        denies: post => list.denies(post),
        removePost,
        ownerChanged(post, change) {
            if (change.deleted) {
                for (const player of postRoute?.players() || []) {
                    if (player.posts.length === 1 && player.posts[0].id === post.id) context.closeScreen(player.screen);
                }
                return removePost(post.id);
            }
            Object.assign(post, change);
            for (const player of players()) {
                const copy = player.posts.find(item => item.id === post.id);
                if (copy) Object.assign(copy, change);
            }
            profiles?.ownerChanged(post, change);
        },
        blockOwner,
        follow,
        report,
        turnOff,
        openProfile: (post) => openProfile(post, feed),
        openFriend: context.openFriend,
        friendBlocked: id => list.blockedAccounts.has(id) || context.friendBlocked?.(id),
        sendGameVideo: () => context.sendGameVideo?.() || null,
        /** The app's `wearFilter({ id, name })`: the camera with that filter on. A promise it returns settles once the camera has closed. */
        wearFilter: () => context.wearFilter || null,
        gamesAPI: getAPI,
        playLiveGame: async (gameId, forYou) => (await import("./challenge-tag.js")).playLiveGame(gameId, { api: getAPI(), config: getConfig(), send: context.sendGameVideo?.() || null, forYou }),
        openProfileById: (options) => openProfileById(options),
        // While Discover is off, tags and sounds draw as plain text and these resolve at once.
        discoverOn: discoverOn(),
        openTag: (tag) => openTag(tag),
        openSound: async (post, active) => {
            if (!discoverOn()) return;
            const pages = await ensureDiscover();
            if (active()) return pages.openSound(post.sound.id, post);
        },
        // A comment's author (comments.js): their profile, reached through the comment.
        openCommenter: (owner, commentId) => ensureProfiles().then((screens) => screens.open({ owner, sourceCommentId: commentId })),
        config: () => getConfig(),
        /**
         * A push's comment (`open=for_you_post&post_id&comment_id&root_comment_id`): once
         * `openPost` shows the post, its comments open on that comment, its thread open.
         */
        openCommentsFor: (post, { commentId = null, rootCommentId = null } = {}) => {
            // The one on screen first: the feed under it may have the same post.
            const having = players().filter((item) => item.posts.some((shown) => String(shown.id) === String(post?.id)));
            const player = having.find((item) => item.isShown()) || having[0] || feed;
            return player.openComments(post, { commentId, rootCommentId });
        },
        nearEnd: (index, total) => { if (index >= total - NEAR_END) void loadPages(); },
        retryEnd: retryFeed,
    };
    const feed = createPostPlayer({
        root: pagerRoot, feedCards: () => suggest?.cards(list.cards) || list.cards, api, mediaKeys, outbox: () => outbox, selection: () => selection, visits, hooks, sound,
        openFeed: () => setMode("feed"),
    });
    // People to follow after the first post (follow-suggest.js), loaded only
    // once /config offers it and For You is on screen.
    let suggest = null, suggestLoad = null;
    const suggestOn = () => shown && enabled() && getConfig()?.for_you_follow_suggest_enabled === true;
    function syncSuggest() {
        if (suggest) return suggest.sync();
        if (suggestLoad || !suggestOn()) return;
        suggestLoad = import("./follow-suggest.js").then(({ createFollowSuggest }) => {
            suggest = createFollowSuggest({
                api, player: feed, root: pagerRoot, posts: () => list.posts, selection: () => selection, on: suggestOn, followed: followChanged,
            });
            suggest.sync();
        }).catch(() => { suggestLoad = null; });
    }
    let pickedFromFeed, pickedEntry;
    const rows = createFeedRows({
        player: feed, viewer: getUserId, config: getConfig,
        active: () => enabled() && mode === "feed" && context.feedTabActive() && !document.hidden,
        open(id) { pickedFromFeed = id; setMode("for-you"); },
    });
    onReplyAccess(() => rows.render());
    const players = () => [feed, ...(profiles?.players() || []), ...(postRoute?.players() || []), ...(discover?.players() || []), ...(watchHistory?.players() || [])];

    // ---- mode and visibility --------------------------------------------------
    function readMode() {
        try { return sessionStorage.getItem(MODE_KEY) === "feed" ? "feed" : "for-you"; } catch (_) { return "for-you"; }
    }

    let chat;
    const chatEnabled = () => enabled() && getConfig()?.for_you_chat_enabled === true;
    async function canChat() {
        if (!chatEnabled()) return false;
        const mine = await ensureSelection();
        return Boolean(chatEnabled() && mine?.for_you_mode === "profile" && mine.identity_id);
    }
    async function openChat(options = {}) {
        const account = getUserId();
        // A push opens as the profile it was sent to, whichever is selected.
        if (options.push ? !chatEnabled() : !await canChat()) return false;
        const actor = options.push ? options.identityId : selection?.identity_id;
        if (!actor) return false;
        chat = await import("../for-you-chat/index.js");
        if (!chatEnabled() || account !== getUserId() || (!options.push && actor !== selection?.identity_id)) return false;
        return chat.openForYouChat({ identityId: actor, ...options });
    }

    function enabled() {
        return !off && Boolean(getUserId()) && forYouEnabled(getConfig());
    }

    function renderSwitch() {
        const on = enabled();
        if (on && switchElement.parentElement !== switchHost) switchHost.prepend(switchElement);
        if (!on) switchElement.remove();
        switchElement.innerHTML = on ? headerRowMarkup("feed", { slots: false }) : "";
        document.body.classList.toggle("fy-enabled", on);
        paintFeedBadge();
    }

    // FeedModeSwitch's CountBadge, on the Feed label of both headers.
    const feedUnread = () => context.feedUnread?.() || 0;
    function paintFeedBadge() {
        const count = feedUnread();
        for (const badge of document.querySelectorAll("[data-fy-feed-badge]")) {
            badge.textContent = count || "";
            if (count) badge.setAttribute("aria-label", `${count} new`);
            else badge.removeAttribute("aria-label");
        }
    }

    // The page the tab opens on (opening-page.js). The demo's Inbox is always
    // new, so there it runs only with ?fyopening=1.
    let launched = Boolean(demo) && !/[?&]fyopening=1/.test(location.search);
    const opensByItself = !launched;
    const opening = createOpeningPage({
        unread: feedUnread, userId: getUserId, openFeed: () => setMode("feed", { remember: false }),
        atRest: () => enabled() && mode === "for-you" && context.feedTabActive() && !feed.covered()
            && !document.body.classList.contains("detail-screen-open") && !document.querySelector("dialog[open]"),
    });

    /** Call when the Feed tab shows or hides, config changes, or the app returns. */
    function sync() {
        // Once /config itself says off, a later "on" is the server's word again.
        if (off && !forYouEnabled(getConfig())) off = false;
        if (!chatEnabled()) {
            chat?.resetForYouChat();
            document.querySelectorAll("[data-fy-message]").forEach(button => button.remove());
        }
        reposts.sync();
        if (getUserId() && settingsFor !== getUserId() && forYouEnabled(getConfig())) { settingsFor = getUserId(); void settings.load(); }
        renderSwitch();
        if (!enabled() || !context.feedTabActive()) modePager.reset();
        const want = enabled() && mode === "for-you" && context.feedTabActive();
        if (want && !shown) show();
        else if (!want && shown) hide();
        rows.render();
        const feedShown = context.feedTabActive() && !document.hidden && (!enabled() || mode === "feed");
        if (opening.feedShown(feedShown)) context.feedPageChanged?.();
        if (launched || !enabled() || !context.feedTabActive()) return;
        launched = true;
        // A link or a notification is opening something of its own.
        if (!new URLSearchParams(location.search).has("open")) opening.launched();
    }

    const modePager = installModePager({
        layer, panel: switchHost, current: () => mode, active: () => enabled() && context.feedTabActive(), commit: setMode,
    });

    function setMode(next, { remember = true } = {}) {
        modePager.reset();
        opening.cancel();
        if (mode === next) return;
        mode = next;
        if (remember) try { sessionStorage.setItem(MODE_KEY, mode); } catch (_) { /* memory only */ }
        sync();
    }

    // The layer ends where the tab bar starts, whatever its height.
    const nav = document.getElementById("bottomNav");
    const fitToNav = () => setRuntimeStyles(layer, { "--fy-nav": `${Math.round(nav?.getBoundingClientRect().height || 64)}px` });
    if (nav && "ResizeObserver" in window) new ResizeObserver(fitToNav).observe(nav);

    function show() {
        shown = true;
        layer.hidden = false;
        fitToNav();
        document.body.classList.add("fy-showing");
        if (pickedFromFeed) feed.pager.selectWhileHidden(pickedFromFeed);
        pickedFromFeed = null;
        const entry = pickedEntry || "feed";
        pickedEntry = null;
        outbox ||= outboxFor(getUserId());
        void posting.then((post) => post.shown()).catch(() => null);
        if (document.hidden) return;
        const fresh = visits.playing(now(), entry);
        if (!list.loadedOnce || (fresh && !list.posts.length && !loading)) void loadFirst("feed");
        else feed.show();
        pagerRoot.focus({ preventScroll: true });
        syncSuggest();
    }

    function hide() {
        feed.hide();
        suggest?.leave();
        visits.stopped(now());
        shown = false;
        layer.hidden = true;
        document.body.classList.remove("fy-showing");
    }

    function pausePlayers() {
        for (const player of players()) {
            if (!player.isShown()) continue;
            player.hide({ leftApp: true });
            player.wasShown = true;
        }
        visits.stopped(now());
        discover?.stopPreview();
        profiles?.pause();
        flushOutbox();
    }

    function onVisibility() {
        suggest?.visibility(document.hidden);
        rows.render();
        recheckSelection(document.hidden);
        if (document.hidden) {
            opening.left();
            opening.feedShown(false);
            return pausePlayers();
        }
        if (opensByItself) opening.returned();
        // Resume the list that owned playback, never the feed underneath it.
        const resumed = players().filter(player => player.wasShown);
        for (const player of resumed) {
            player.wasShown = false;
            // A friend profile or sound page keeps the pager paused until it closes.
            if (player !== feed || player.covered()) player.show();
        }
        if (shown && !profiles?.isOpen() && !document.body.classList.contains("detail-screen-open")) {
            visits.playing(now(), "other");
            if (list.loadedOnce) feed.show();
            else if (!loading) void loadFirst("other");
        }
        profiles?.resume();
        sync();
        syncSuggest();
    }

    function onPageHide() {
        pausePlayers();
        for (const player of players()) player.pager.suspend();
    }

    // Another screen of the app over For You (a detail screen, the recap):
    // the video pauses and nothing is counted until it closes.
    new MutationObserver(() => {
        // The originating player preserves a manual pause under profiles and sounds.
        if (!shown || document.hidden || profiles?.isOpen() || feed.covered()) return;
        const covered = document.body.classList.contains("detail-screen-open");
        if (covered && feed.isShown()) feed.hide();
        else if (!covered && !feed.isShown()) {
            if (list.loadedOnce) feed.show();
            // The first request may have been invalidated by a profile
            // change under Discover. Leave actual failures for Try again.
            else if (!loading && !loadFailed && enabled()) void loadFirst("feed");
        }
    }).observe(document.body, { attributes: true, attributeFilter: ["class"] });

    // A person blocked anywhere in the app (a chat, a profile, the Feed, a
    // report): their posts leave For You at once (api.js announces each block).
    addEventListener(BLOCK_CHANGE_EVENT, (event) => {
        const { viewerId, personId, blocked } = event.detail || {};
        if (blocked && personId && viewerId && viewerId === String(getUserId())) blockOwner(personId, { alt: false });
    });
    addEventListener("valid:blocked-people-updated", () => {
        for (const player of players()) player.filterFriends();
    });
    document.addEventListener("visibilitychange", onVisibility);
    addEventListener("pagehide", onPageHide);
    addEventListener("pageshow", event => { if (event.persisted) onVisibility(); });
    channel?.addEventListener("message", () => recheckSelection(true));
    document.addEventListener("click", (event) => {
        const button = event.target.closest("[data-fy-mode]");
        if (button) modePager.tap(button.dataset.fyMode);
    });

    // ---- the signed-in account -----------------------------------------------------
    // Everything a load or a queue does is for the account it started with: a
    // result that lands after a sign-out (or a sign-in as someone else) is
    // dropped, and an outbox only ever sends to its own account's route.
    const sameAccount = (owner) => Boolean(owner) && getUserId() === owner;
    function outboxFor(owner) {
        const refuse = () => Promise.reject(Object.assign(new Error("signed out"), { status: 0 }));
        const box = createOutbox({
            send: (body) => (sameAccount(owner) ? api.postEvents(body) : refuse()),
            storageKey: `valid:forYou.outbox.${String(owner).toLowerCase()}`,
        });
        box.owner = owner;
        return box;
    }
    const flushOutbox = () => {
        const box = outbox;
        if (!box) return;
        // Its account has left (a log out on its way): drop it, never store it again.
        if (!sameAccount(box.owner)) return void box.clear();
        box.flushOnHide((body) => api.postEvents(body, { keepalive: true }));
    };

    // ---- loading -----------------------------------------------------------------
    // The For You profile gate (profile-gate.js): setup before a like, a
    // follow or a comment when the viewer has no For You profile.
    let setupAPI = null;
    connectProfileGate({
        ensureSelection: () => ensureSelection(),
        setSelection: (next) => {
            if (acceptSelection(next)) channel?.postMessage(null);
        },
        setupAPI: async () => (setupAPI ||= await import("./setup-api.js").then(({ createSetupAPI }) => createSetupAPI({ forYouAPI: api, getAPI, getUserId }))),
        // The main profile (username, bio, photo), as the iPhone's userProfile.
        getUser: async () => {
            const account = getAPI();
            try { return { ...account?.user, ...(await account.getProfile(getUserId())) }; } catch (_) { return account?.user || null; }
        },
        getAPI,
        getConfig,
        screens: {
            api, getAPI, chatEnabled, openChat, blockOwner, turnOff, openDestination,
            activityEnabled: () => chatEnabled() && getConfig()?.activity_log_enabled === true,
            followChanged,
            importVideos: async (identity, current) => {
                const { importTikTok } = await import("./tiktok-import.js");
                if (current()) return importTikTok({ api, identity, current });
            },
            openProfile: async (owner, fromChat) => (await ensureProfiles()).open({ owner, sourcePost: null, dwell: null, fromChat }),
            openScreen: context.openScreen, closeScreen: context.closeScreen, mediaKeys,
            enabled, blocked: id => list.blockedProfiles.has(id),
            // A viewer visit can suspend several dialogs while the profile
            // module loads. Check access again before adding a history entry.
            openViewer: async (owner, current) => {
                const screens = await ensureProfiles();
                if (current() && !list.blockedProfiles.has(owner.user_id)) {
                    return screens.open({ owner, sourcePost: null, dwell: null });
                }
            },
        },
    });
    // Your For You profile in the header (the profile slot before Search).
    void import("./profile-switcher.js").then(({ mountHeaderProfile }) => mountHeaderProfile(layer, api, enabled)).catch(() => null);
    function acceptSelection(next) {
        const previous = selection;
        selectionRead = null;
        selectionDirty = false;
        if (previous?.identity_id === next?.identity_id && previous?.for_you_mode === next?.for_you_mode
            && (previous?.for_you_mode_reason ?? null) === (next?.for_you_mode_reason ?? null)) return false;
        // Chats use the main account, but access to the shared post may change with the profile.
        if (previous) document.querySelectorAll("dialog.fy-share-sheet[open]").forEach(dialog => dialog.close());
        if (previous) rows.reset();
        hearts.reset();
        selection = next;
        if (previous) school?.refresh();
        postRoute?.recheckReplies();
        profiles?.selectionChanged();
        discover?.selectionChanged();
        watchHistory?.selectionChanged();
        reposts.sync();
        for (const player of players()) player.selectionChanged(previous);
        syncSuggest();
        // Already rendered hearts are rechecked above. A page still in
        // flight belongs to the former profile and must be read again.
        if (loading && previous) {
            cancelFeedRead();
            if (shown && !document.hidden && !document.body.classList.contains("detail-screen-open")) retryFeed();
            else if (list.loadedOnce) render();
        }
        return true;
    }

    // The server attributes hearts and public reposts to its current selection.
    // Other tabs send only an invalidation. Read our own session before writing.
    function recheckSelection(invalidateRead = false) {
        if (!enabled() || (!selection && !selectionRead && !selectionDirty)) return;
        if (invalidateRead) selectionRead = null;
        selectionDirty = true;
        if (!document.hidden) void ensureSelection();
    }

    function actorCheck(fresh = false) {
        // A foreground read begun before the returned card can still
        // describe the previous profile. Only a newer read can confirm it.
        if (fresh) {
            selectionRead = null;
            selectionDirty = true;
        }
        if (!selectionDirty) return;
        const before = selection;
        return ensureSelection({ followNewer: true }).then(next => Boolean(next && next === before && !selectionDirty));
    }

    async function ensureSelection({ followNewer = false } = {}) {
        if (!selectionDirty && selection !== undefined) return selection;
        const owner = getUserId();
        const session = getAPI(), revision = session?.sessionRevision;
        // Feed, header and Settings share one read. A late response must
        // never overwrite an explicit selection or cross a session reset.
        const pending = selectionRead ||= api.profileSelection().catch(() => null);
        const read = await pending;
        if (!sameAccount(owner) || session !== getAPI() || revision !== session?.sessionRevision) {
            if (selectionRead === pending) selectionRead = null;
            return null;
        }
        if (selectionRead === pending) {
            selectionRead = null;
            if (read) {
                if (selectionDirty) {
                    if (acceptSelection(read)) profilesChanged();
                } else selection = read;
            }
        } else if (followNewer && selectionDirty && selectionRead) {
            // Two posts can lose their replies together. A later profile
            // check covers both cards. Join it without starting another read.
            return ensureSelection({ followNewer });
        }
        return selectionDirty ? null : selection ?? null;
    }

    let waitingForWorker;
    async function waitForWorker() {
        const worker = navigator.serviceWorker;
        if (mediaKeys.controlled() || !worker) return mediaKeys.controlled();
        // One listener even when multiple lists open on a cold install. A
        // browser without a controller might never fire controllerchange.
        dispatchEvent(new Event("valid:worker-needed"));
        waitingForWorker ||= new Promise(resolve => {
            function finish() {
                clearTimeout(timer);
                worker.removeEventListener("controllerchange", finish);
                waitingForWorker = null;
                resolve();
            }
            const timer = setTimeout(finish, 3000);
            worker.addEventListener("controllerchange", finish);
        });
        await waitingForWorker;
        return mediaKeys.controlled();
    }

    /** Posts this browser can show: profile media needs a controlling worker (§3). */
    async function playable(page, signal) {
        const owner = getUserId();
        for (const post of page?.posts || []) photoAnswered(post.owner);
        const keyed = (page?.posts || []).filter(needsMediaKey);
        if (keyed.length && await waitForWorker() && !signal?.aborted && sameAccount(owner)) {
            for (const post of keyed) mediaKeys.hand(post);
            await mediaKeys.ready();
        }
        return (post) => {
            const shows = Boolean(post?.media?.length)
                && (!isVideoPost(post) || Boolean(pickVideo(post.media[0])))
                && (!needsMediaKey(post) || (sameAccount(owner) && mediaKeys.controlled()));
            // Even one dropped here: a chat card still says whose it is.
            holdReply(post);
            return shows;
        };
    }

    function turnOff() {
        modePager.reset();
        chat?.resetForYouChat();
        off = true;
        mode = "feed";
        rows.reset();
        if (shown) hide();
        profiles?.closeAll();
        renderSwitch();
        context.onOff?.();
    }

    function retryFeed() {
        // An expired cursor is discarded. A filtered page still has a usable
        // continuation, even when nothing has reached the screen yet.
        if (list.hasMore) void loadPages({ retry: true });
        else void loadFirst("feed");
    }

    function cancelFeedRead() {
        loading?.abort();
        loading = null;
        pagerRoot.setAttribute("aria-busy", "false");
    }

    function resetFeed() {
        dismissPopular();
        cancelFeedRead();
        loadFailed = false;
        pausedAtEmptyPages = false;
        list = new FeedList();
        rows.reset();
        suggest?.leave();
        feed.reset();
        // A fast replacement can arrive before WebKit or Firefox lays out
        // the empty pager, leaving the old end card's scroll position intact.
        pagerRoot.scrollTop = 0;
        failures = 0;
        retryAt = 0;
    }

    function loadFirst(entry) {
        resetFeed();
        return loadPages({ entry });
    }

    async function loadPages({ entry = null, retry = false } = {}) {
        if (!entry && (loading || !list.hasMore)) return;
        if (!entry && !retry && (pausedAtEmptyPages || (loadFailed && Date.now() < retryAt))) return;
        const generation = (loading = new AbortController());
        const owner = getUserId();
        const current = () => loading === generation && sameAccount(owner) && enabled();
        const empty = !list.posts.length;
        loadFailed = false;
        pausedAtEmptyPages = false;
        if (empty) {
            stateHost.innerHTML = stateMarkup("loading");
            pagerRoot.setAttribute("aria-busy", "true");
        } else feed.renderEnd({ hasMore: true, loading: true });
        try {
            await outbox?.settle(300);
            if (!current()) return;
            // One request at a time. Count actual additions after deduplication,
            // safety removals and browser playback checks, as the iOS feed does.
            for (let n = 0; n < EMPTY_PAGE_BUDGET; n++) {
                const cursor = list.cursor;
                const [page] = await Promise.all([
                    api.page({ cursor, entry: cursor ? null : entry, signal: generation.signal }),
                    cursor ? null : ensureSelection(),
                ]);
                if (!current()) return;
                if (page?.for_you_off) return turnOff();
                const keep = await playable(page, generation.signal);
                if (!current()) return;
                const added = list.append(page, { playable: keep });
                rows.added(added);
                failures = 0;
                retryAt = 0;
                if (added.length || !list.hasMore) break;
                // Settling the pager also asks for more. Do not let it restart
                // an exhausted batch until the viewer taps Try again.
                if (n + 1 === EMPTY_PAGE_BUDGET) {
                    pausedAtEmptyPages = true;
                    break;
                }
                if (!shown || document.hidden || document.body.classList.contains("detail-screen-open")) break;
            }
        } catch (error) {
            if (!current()) return;
            if (isOffAnswer(error)) return turnOff();
            if (error?.status === 400) list.cursor = null;
            loadFailed = true;
            failures += 1;
            const waitMs = Number(error?.retryAfterSeconds) > 0 ? Math.min(3600, Number(error.retryAfterSeconds)) * 1000 : Math.min(120_000, 2000 * 2 ** (failures - 1));
            retryAt = Date.now() + waitMs;
        } finally {
            if (loading === generation) {
                loading = null;
                pagerRoot.setAttribute("aria-busy", "false");
            }
        }
        render();
        if (empty && shown && !document.hidden && !document.body.classList.contains("detail-screen-open")) feed.show();
        if (empty && list.posts.length && !mediaKeys.controlled() && list.posts.every(needsMediaKey)) turnOff();
        syncSuggest();
    }

    function render() {
        if (!list.posts.length) {
            feed.setPosts([], { end: null });
            const state = loading ? "loading" : loadFailed ? "failed" : list.hasMore ? "pending" : "empty";
            stateHost.innerHTML = stateMarkup(state, { watchOnly: Boolean(watchOnlyLine(selection)) });
            return;
        }
        stateHost.innerHTML = "";
        if (list.popularPill && !popular.isConnected) {
            layer.querySelector(".fy-header").append(popular);
            popularTimer = setTimeout(dismissPopular, 4400);
        }
        feed.setPosts(list.posts, { end: { failed: loadFailed, hasMore: list.hasMore, loading: Boolean(loading) } });
        if (!shown) rows.render();
    }

    // ---- what reaches every list on screen ------------------------------------
    function removePost(id) {
        list.removePost(id);
        school?.removed(id);
        postRoute?.recheckReplies();
        discover?.applyRemovals();
        for (const player of players()) player.remove((post) => post.id === id);
        watchHistory?.applyRemovals();
        profiles?.postRemoved(id);
        rows.render();
        if (!list.posts.length && list.loadedOnce) render();
    }

    function blockOwner(ownerId, { alt = true } = {}) {
        // Chat can also be loaded directly from the inbox.
        list.blockOwner(ownerId, { alt });
        window.dispatchEvent(new CustomEvent("valid:for-you-owner-blocked", { detail: { profileId: alt ? ownerId : null } }));
        postRoute?.recheckReplies();
        discover?.applyRemovals();
        const owned = (post) => post.owner?.user_id === ownerId && (alt ? isAltOwner(post) : !isAltOwner(post));
        for (const player of players()) {
            player.remove(owned);
            if (!alt) player.filterFriends();
        }
        watchHistory?.applyRemovals();
        profiles?.ownerBlocked(ownerId);
        rows.render();
        if (!list.posts.length && list.loadedOnce) render();
    }

    function followChanged(identityId, next) {
        for (const player of players()) player.followChanged(identityId, next);
        profiles?.followChanged(identityId, next);
        discover?.followChanged(identityId, next);
    }

    /**
     * §5: following needs a selected For You profile. As on the iPhone
     * (ForYouProfileGate), Follow with none opens setup first and follows
     * once a profile exists; a 403 "profile required" asks the same way and
     * tries again. The web never makes a profile by itself.
     */
    async function follow(identityId, { sourcePostId = null, unfollow = false, expectedActor = null } = {}) {
        if (!unfollow && !(await requireForYouProfile("follow"))) return null;
        try {
            let mine = (await ensureSelection())?.identity_id;
            if (!mine || mine !== selection?.identity_id || (expectedActor && mine !== expectedActor)) return null;
            let state;
            if (unfollow) state = await api.unfollow(identityId, { followerIdentityId: mine });
            else {
                try {
                    state = await api.follow(identityId, { sourcePostId, followerIdentityId: mine });
                } catch (error) {
                    const code = error?.detail?.code || error?.detail?.detail?.code;
                    if (mine !== selection?.identity_id) return null;
                    if (code !== "for_you_profile_required") throw error;
                    if (!(await profileRequired("follow"))) return null;
                    mine = (await ensureSelection())?.identity_id;
                    if (!mine || mine !== selection?.identity_id || (expectedActor && mine !== expectedActor)) return null;
                    state = await api.follow(identityId, { sourcePostId, followerIdentityId: mine });
                }
            }
            if (mine !== selection?.identity_id) return null;
            const next = { following: Boolean(state?.following), requested: Boolean(state?.requested) };
            followChanged(identityId, next);
            if (!unfollow && next.following) window.ValidPreferences?.haptic?.("success");
            return next;
        } catch (error) {
            if (isWebOff(error)) turnOff();
            await alertSheet({ title: COPY.followErrorTitle, message: COPY.followErrorMessage, confirmLabel: COPY.ok });
            return null;
        }
    }

    /** ForYouReportSheet, then "Thanks. We'll review it." (with the main account's block). */
    async function report(post) {
        const reason = await reportSheet({
            submit: async (value, details) => {
                try {
                    await api.report(post, value, details);
                } catch (error) {
                    if (error?.status === 404) return;
                    throw Object.assign(new Error("report failed"), { userMessage: error?.status === 429 ? error.message : COPY.reportFailed });
                }
            },
        });
        if (!reason) return;
        removePost(post.id);
        const name = ownerLine(post.owner);
        const main = !isAltOwner(post) && !post.owner?.is_mine && name;
        const choice = await reportThanksSheet({ reason, blockLabel: main ? `Block ${name}` : null });
        if (choice !== "block") return;
        const ok = await confirmSheet({ title: `Block ${name}?`, message: COPY.personBlockMessage, confirmLabel: COPY.block, cancelLabel: COPY.cancel, destructive: true });
        if (!ok) return;
        try {
            await api.blockAccount(post.owner.user_id);
            blockOwner(post.owner.user_id, { alt: false });
            context.onAccountBlocked?.(post.owner.user_id);
        } catch (error) {
            showToast(error?.message || COPY.blockFailed);
        }
    }

    async function ensureProfiles() {
        profiles ||= await import("./profile.js").then(({ createProfileScreens }) => createProfileScreens({
            api, mediaKeys, sound, hooks, selection: () => selection, outbox: () => outbox,
            openScreen: context.openScreen, closeScreen: context.closeScreen, playable, config: getConfig,
        }));
        return profiles;
    }

    /**
     * A For You profile opened from outside a post: a comment's author
     * (`commentId`, with "Report comment" in ⋯ when `onReportComment` is
     * given), a link or a list (public). The feed pauses under it.
     */
    async function openProfileById({ identityId, commentId = null, onReportComment = null, current } = {}) {
        if (!identityId || !enabled()) return;
        await ensureSelection();
        await ensureProfiles();
        if (current && !current()) return;
        const wasShown = feed.isShown();
        if (wasShown) feed.hide();
        try {
            await profiles.open({ owner: { user_id: identityId, identity_kind: "alt" }, sourceComment: commentId ? { id: commentId } : null, onReportComment });
        } finally {
            if (wasShown && !document.hidden && shown) feed.show();
        }
    }

    /**
     * One post on its own (ForYouPostRouteScreen): a link, a notification, a
     * shared post. A comment's notification also carries its comment
     * (`commentId`, `rootCommentId`): `hooks.openCommentsFor` (the comments
     * module) opens them on the post once it shows.
     */
    async function openPost(postId, { commentId = null, rootCommentId = null, comments = false, current, reply } = {}) {
        if (!postId || !enabled()) return;
        await ensureSelection();
        const { createPostRoute } = await import("./post-route.js");
        if ((current && !current()) || (reply && !reply.current())) return;
        postRoute ||= createPostRoute({
            api, mediaKeys, outbox: () => outbox, selection: () => selection, sound, hooks, playable, getUserId,
            openScreen: context.openScreen, closeScreen: context.closeScreen,
        });
        const wasShown = feed.isShown();
        if (wasShown) feed.hide();
        try {
            await postRoute.open(postId, { reply, onShown: (post) => { if ((comments || commentId) && (!current || current())) hooks.openCommentsFor?.(post, { commentId, rootCommentId }); } });
        } finally { if (wasShown && !document.hidden && shown) feed.show(); }
    }

    /** Discover, tag and sound pages (discover.js), loaded the first time one opens. */
    async function ensureDiscover() {
        if (discover) return discover;
        await ensureSelection();
        const { createDiscover } = await import("./discover.js");
        discover ||= createDiscover({
            denies: post => list.denies(post), blocked: id => list.blockedProfiles.has(id),
            api, getUserId, getSchoolName: () => context.getSchoolName?.() || null, selection: () => selection, sound, mediaKeys,
            outbox: () => outbox, hooks, playable, openScreen: context.openScreen, closeScreen: context.closeScreen,
            profilesEnabled: () => selection?.for_you_mode !== "watch_only",
        });
        return discover;
    }
    async function underFeed(open) {
        const wasShown = feed.isShown();
        if (wasShown) feed.hide();
        try { await open(); } finally { if (wasShown && !document.hidden && shown) feed.show(); }
    }
    const openDiscover = async () => (discoverOn() ? underFeed(async () => (await ensureDiscover()).open()) : undefined);
    const openTag = async (tag) => (discoverOn() ? underFeed(async () => (await ensureDiscover()).openTag(tag)) : undefined);
    const openSound = async (soundId) => (discoverOn() ? underFeed(async () => (await ensureDiscover()).openSound(soundId)) : undefined);
    // Search: the last of the header's right-hand pair (FeedModeSwitch.swift), in the header's own slot.
    const headerEnd = layer.querySelector("[data-fy-header-end]");
    if (headerEnd && discoverOn()) {
        headerEnd.insertAdjacentHTML("beforeend", `<button class="fy-header-button" type="button" data-fy-discover aria-label="Search">${ICONS.search}</button>`);
        headerEnd.lastElementChild.addEventListener("click", () => void openDiscover());
    }

    /** Settings → Your activity → Watch history (watch-history.js). */
    async function openWatchHistory() {
        if (!enabled() || !historyOn()) return;
        await ensureSelection();
        const { createWatchHistory } = await import("./watch-history.js");
        watchHistory ||= createWatchHistory({ api, getUserId, denies: post => list.denies(post), mediaKeys, outbox: () => outbox, selection: () => selection, sound, hooks, playable, openScreen: context.openScreen, closeScreen: context.closeScreen });
        return watchHistory.open();
    }

    /** An Activity row's For You destination (ActivityModels.swift: post, for_you_profile). */
    async function openDestination(destination = {}, valid, signal) {
        const owner = getUserId(), session = getAPI(), revision = session?.sessionRevision;
        const current = () => enabled() && !document.hidden && sameAccount(owner) && session === getAPI()
            && revision === session?.sessionRevision && (!valid || valid());
        if (!current()) return;
        if (destination.route === "post" && destination.post_id) {
            // Replies in Activity may name only the thread root.
            return openPost(destination.post_id, { commentId: destination.comment_id || destination.root_comment_id || null,
                rootCommentId: destination.root_comment_id || null, current });
        }
        const identityId = destination.identity_id;
        if (!identityId) return;
        if (destination.route === "for_you_profile") return openProfileById({ identityId, current });
        if (destination.route === "for_you_follow_requests") {
            return openFromLink(destination.route, new URLSearchParams({ identity_id: identityId }), current, signal);
        }
    }

    /**
     * A push's destination (routes/push-links.js, after it checked
     * the link is this account's): `for_you_profile` opens that profile,
     * `for_you_follow_requests` your private profile's requests (the
     * iPhone's ForYouFollowRequestsSheet, with Done), and `for_you_post`
     * opens the post on its own (openPost), with its comment when the link
     * names one.
     */
    async function openFromLink(open, params, current, signal) {
        const identityId = params.get("identity_id");
        if (open === "for_you_post") {
            const postId = params.get("post_id");
            if (!postId || !/^[A-Za-z0-9_-]{1,64}$/.test(postId)) return undefined;
            return openPost(postId, { current, commentId: params.get("comment_id") || null, rootCommentId: params.get("root_comment_id") || null });
        }
        if (!identityId || !/^[0-9a-f-]{36}$/i.test(identityId)) return undefined;
        const { createSetupAPI } = await import("./setup-api.js");
        setupAPI ||= createSetupAPI({ forYouAPI: api, getAPI, getUserId });
        if (current && !current()) return;
        const list = await setupAPI.profiles().catch(() => null);
        if (current && !current()) return;
        const mine = (Array.isArray(list) ? list : list?.identities || []).find((item) => item.id === identityId) || null;
        if (open === "for_you_profile") {
            const owner = { user_id: identityId, identity_kind: "alt", username: mine?.username || "", is_mine: Boolean(mine) };
            const view = await ensureProfiles();
            if (current && !current()) return;
            return view.open({ owner, sourcePost: null, dwell: null });
        }
        if (open === "for_you_follow_requests") {
            // Only one of this account's own profiles has requests to answer.
            if (!mine) return undefined;
            const { openFollowRequests } = await import("./follow-requests.js");
            return openFollowRequests({
                identityId, setupAPI, mediaKeys, openScreen: context.openScreen, closeScreen: context.closeScreen, fromPush: true, current, signal,
                openProfile: async (owner) => (await ensureProfiles()).open({ owner, sourcePost: null, dwell: null }),
            });
        }
        return undefined;
    }

    async function openProfile(post, from) {
        if (!isAltOwner(post)) return;
        // Yours opens as yours (Edit profile, your lists); it isn't a profile visit.
        const mine = Boolean(post.owner?.is_mine);
        if (!mine) from.intent(post, "profile_open");
        const dwell = !mine && post.recommendation?.token ? new ProfileDwell(now()) : null;
        await ensureProfiles();
        const wasShown = from.isShown();
        if (wasShown) from.hide();
        try {
            await profiles.open({ owner: post.owner, sourcePost: post, dwell });
        } finally {
            // As iOS sends it: the post, its token and the four measures only.
            if (dwell) from.record({ post_id: post.id, type: "profile_dwell", impression_token: post.recommendation.token, ...dwell.values(now()) });
            if (wasShown && !document.hidden && (from !== feed || shown)) from.show();
        }
    }

    renderSwitch();

    const instance = {
        canChat, openChat,
        // School is a second surface for the same posts and selected profile.
        connectSchool(observer) {
            school = observer;
            return {
                apply: post => hearts.apply(post),
                async like(post, current) {
                    await ensureSelection({ followNewer: true });
                    if (!current() || !enabled()) return;
                    const limited = watchOnlyLine(selection);
                    if (limited) return showToast(limited);
                    await hearts.toggle(post, !post.liked_by_me, () => {}, error => {
                        if (isWebOff(error)) return turnOff();
                        if (current()) showToast("Couldn't update your like. Try again.");
                    });
                },
                async share(post, current) {
                    const choice = await shareSheet({ post, api, chatsEnabled: api.chatsEnabled() });
                    if (current() && choice === "report") await report(post);
                },
                removePost,
            };
        },
        // A saved picker choice must still be the server's actor. Use
        // the shared read so newer picks and new sessions always win.
        refreshChatSelection() {
            if (!chatEnabled()) return null;
            recheckSelection(true);
            return ensureSelection({ followNewer: true });
        },
        sync,
        renderFeedRows: rows.render,
        /** The Feed tab's count changed (app.js renderTabBadges). */
        unreadChanged() { paintFeedBadge(); opening.unreadChanged(); },
        enabled,
        isShown: () => shown,
        showFeed: () => setMode("feed"),
        /** Play's end card: three posts this tab already holds, or null (server switch FOR_YOU_PLAY_END_CARD). */
        async playCard() {
            const owner = getUserId();
            if (!enabled() || rows.playPicks().length < 3) return null;
            const answer = await api.feedSettings({ playEndCard: true });
            if (!enabled() || !sameAccount(owner) || answer?.play_end_card !== true || answer.enabled !== true || answer.locked_by_parent !== false) return null;
            const previews = rows.playPicks();
            return { previews, until: Math.min(...previews.map((post) => post.until)), valid: () => enabled() && previews.every((post) => rows.playable(post.id)) };
        },
        /** The end card's post, on the Feed tab the caller opens next. */
        watchFromPlay(id) { pickedFromFeed = id; pickedEntry = "play_end_card"; setMode("for-you"); },
        async mountProfileSwitch(slot) {
            if (!enabled()) return;
            const { mountProfileSwitch } = await import("./profile-switcher.js");
            if (slot?.isConnected && enabled()) await mountProfileSwitch(slot, enabled);
        },
        openFromLink,
        activityActor: (id, writing) => enabled() && !list.blockedProfiles.has(id) && (!writing || !watchOnlyLine(selection)),
        activityBlocked: id => list.blockedProfiles.has(id),
        activityPhoto: path => api.raw(path),
        /** A main account blocked elsewhere in the app: its posts go at once. */
        accountBlocked(userId) { blockOwner(userId, { alt: false }); },
        /**
         * What a post or profile link's card in chat shows (chat/link-cards.js):
         * null when it can't be seen. Reading it is not a view.
         */
        async linkPreview(kind, id) {
            const owner = getUserId();
            try {
                if (kind === "post") {
                    const post = await api.post(id);
                    if (!post?.id || list.denies(post)) return null;
                    return { post, shows: (await playable({ posts: [post] }))(post) };
                }
                if (list.blockedProfiles.has(id)) return null;
                const profile = await api.profile(id, { prefetch: true });
                const keyed = { owner: profile };
                if (needsMediaKey(keyed) && await waitForWorker() && sameAccount(owner)) {
                    mediaKeys.hand(keyed);
                    await mediaKeys.ready();
                }
                return { profile, shows: !needsMediaKey(keyed) || mediaKeys.controlled() };
            } catch (error) {
                if ([404, 410].includes(error?.status)) return null;
                throw error;
            }
        },
        /** Opens a For You profile by id (a comment's author, a link, a list). */
        openProfile: openProfileById,
        /** Opens one post by id (the link route `open=for_you_post&post_id=…` calls this). */
        openPost,
        openDestination,
        /** Settings → Privacy → Blocked For You profiles: Manage profiles' screen (profiles-manage.js). */
        openBlocks: () => import("./profiles-manage.js").then((module) => module.openBlockedForYouProfiles()),
        openWatchHistory,
        openDiscover,
        openTag,
        openSound,
        /** Sign-out: stop, send what is queued, forget everything. */
        reset() {
            modePager.reset();
            opening.reset();
            launched = !opensByItself;
            if (shown) hide();
            profiles?.closeAll();
            discover?.stopPreview();
            // Setup, Edit profile, and every For You sheet still open (Share,
            // Report, comments, a list's confirmation) close with the account.
            chat?.resetForYouChat();
            resetProfileGate();
            // Follow lists and requests opened from a push have no profile screen under them.
            for (const screen of document.querySelectorAll(".fy-screen:not(.hidden)")) context.closeScreen(screen);
            // Stop the old account's reads before the next one can start.
            resetFeed();
            // Its queued events go with it: never sent under another account.
            hearts.reset();
            reposts.reset();
            outbox?.clear();
            outbox = null;
            selectionRead = null;
            selection = undefined;
            selectionDirty = false;
            off = false;
            sound.set(true);
            Object.assign(visits, new Visits());
            clearPhotos();
            mediaKeys.reset();
            navigator.serviceWorker?.controller?.postMessage({ type: "VALID_CLEAR_MEDIA_KEYS" });
            // A For You sheet still open (Share, Report, comments) closes with its account.
            document.querySelectorAll("dialog.fy-sheet[open]").forEach((dialog) => dialog.close());
            settings.reset();
            settingsFor = null;
            stateHost.innerHTML = "";
            void posting.then((post) => post.reset()).catch(() => null);
            switchElement.remove();
            document.body.classList.remove("fy-enabled", "fy-showing");
        },
        /** Demo-only test hook: the link glue's `hooks.openCommentsFor`. */
        openCommentsFor: demo ? hooks.openCommentsFor : undefined,
        /** Demo-only test hook. */
        debug: demo ? () => ({
            posts: list.posts.map((post) => post.id), owners: list.posts.map((post) => post.owner?.user_id), current: feed.current()?.id || null, soundOn: sound.on,
            pending: outbox?.pending() || [], sent: demo.sentEvents(), shares: demo.shares(), requests: demo.requests().map((request) => (request.body instanceof FormData ? { ...request, body: "form" } : request)),
            uploads: demo.setup.uploads(), identities: demo.setup.identities(), selection,
        }) : null,
        /** Demo-only: the server's switch goes off with this tab open. */
        switchOff: demo ? () => demo.switchOff() : null,
        /** Demo-only: send what is queued now. */
        flush: demo ? () => outbox?.flush() : null,
    };
    if (demo) window.__validForYou = instance;
    return instance;
}
