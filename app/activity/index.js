// The bell on the web (six7 docs/activity-inbox.md), at parity with the iOS
// app's Chats header bell and its Notifications list (NotificationsScreen,
// ActivityStore, NotificationsHub): the red count, the merged list of
// Activity groups and new friendships in Today / This week / Earlier, the
// one read request a visit, and each row's way to the web's existing
// screens. Shows only what each item carries: an actor the server withheld
// is never looked up.

import { createFeatureRequest } from "../feature-request.js";
import { createActivityBanner } from "./banner.js";
import { chatRealtime } from "../chat/realtime.js";
import { getActivityPage, getActivitySummary, getRecentFriends, markActivityRead } from "./api.js";
import {
    COPY, abbreviatedTime, newFriendName, actorName, bellCount, compactTime, createLiveRefresh, destinationAction, faceLetter,
    faces, isForYouProfile, isNewFriendship, lastVisitKey, merge, newFriendCount, profileLine, readRequest,
    sections, sentence, shownCount,
} from "./model.js";
import { createActivityMedia } from "./media.js";
import { changeFollow, followButton } from "./follow.js";
import { createPeople, faceAction } from "./people.js";
import { alertSheet } from "../ui-dialogs.js";
import { bellMarkup, listMarkup, screenFrameMarkup } from "./view.js";

const SCREEN_ID = "activityScreen";
const SUMMARY_MAX_AGE_MS = 30_000;
const FRIENDS_MAX_AGE_MS = 30_000;
const LAUNCH_FRIENDS_DELAY_MS = 3_000;
const PAGE_NEAR_END = 5;
const MAX_EMPTY_PAGES_IN_A_ROW = 10;
// Route params a push link sets; a stale one must not ride along.
const ROUTE_PARAMS = ["tab", "chat", "message", "call", "answer", "story", "viewers", "notification", "question_answer_id",
    "comment_id", "tbh_response_id", "tbh_request_id", "activity_id", "submission_id", "boost_type", "target_user_id",
    "anonymous_question_id", "anonymous_answer_id", "manage"];

/** Loaded with this module, on demand, so neither joins the startup shell. */
export function ensureStylesheet() {
    const existing = document.querySelector("link[data-activity-styles]");
    if (existing) return existing.sheet ? Promise.resolve() : new Promise((resolve) => {
        existing.addEventListener("load", resolve, { once: true });
        existing.addEventListener("error", resolve, { once: true });
    });
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./styles.css", import.meta.url).href;
    link.dataset.activityStyles = "";
    const loaded = new Promise((resolve) => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", () => { link.remove(); resolve(); }, { once: true });
    });
    document.head.append(link);
    return loaded;
}

export const PROFILE_ACTIVITY_READ = "valid:profile-activity-read";

// The profile inbox already identifies the profile in its header.
export function activityEntry(item, id, index, api, at, isUnread, line, canOpen = () => false) {
    const words = sentence(item);
    const shape = faces(item);
    // For You photos arrive separately through the viewer's authorized media loader.
    const faceOf = (actor) => ({
        url: !isForYouProfile(actor) && actor.profile_picture_url ? api?.assetURL?.(actor.profile_picture_url) || null : null,
        letter: faceLetter(actor),
        name: actorName(actor),
    });
    const shaped = shape.kind === "one" ? { ...shape, face: { ...faceOf(shape.actor), size: "one" } }
        : shape.kind === "two" ? { ...shape, front: { ...faceOf(shape.front), size: "two" }, back: { ...faceOf(shape.back), size: "two" } }
            : shape;
    const action = faceAction(item, canOpen);
    const follow = item.follow_back && action && item.actors.length === 1 && canOpen(item.actors[0].user_id, true)
        ? followButton(item) : "";
    return {
        follow, thumbnail: !follow && Boolean(item.thumbnail?.url) && (!item.profile || canOpen()),
        type: "activity", id, index, isUnread, sentence: words, profileLine: line, faceAction: action,
        time: compactTime(item.latest_at, at), faces: shaped,
        label: [words.plain, line, abbreviatedTime(item.latest_at, at), isUnread ? COPY.unread : null].filter(Boolean).join(", "),
    };
}

/**
 * @param {object} options
 * @param {() => object} options.getAPI ValidAPI or DemoAPI
 * @param {boolean} options.demoMode
 * @param {() => string|null} options.getUserId
 * @param {() => object|null} options.getConfig the /config answer
 * @param {(screen: HTMLElement) => void} options.openScreen
 * @param {(screen: HTMLElement, options?: { leaving?: boolean }) => void} options.closeScreen
 * @param {(url: string) => void} options.routeTo opens an in-app URL the way a web push does
 * @param {(chatId: string) => void} options.openChat
 * @param {(filter: "polls"|"tbhs"|"ask_me") => void} options.openInboxFilter the Feed Inbox on a filter
 * @param {(destination: object) => void} [options.openPokes] the Pokes list, once the web has one
 * @param {(destination: object) => void} [options.openForYou] For You screens
 * @param {(destination: object) => (void|false)} [options.openFilter] the camera with a filter you made on it; false where Make a Filter is off
 * @param {() => void} options.showChats
 * @param {() => {permission: string, categories: object}} options.notificationReach
 * @param {(destination: object) => boolean} options.bannerAllowed
 */
export function createActivityInbox({
    getAPI, demoMode = false, contactsHost, getUserId, getConfig, openScreen, closeScreen, routeTo, openChat, openInboxFilter,
    openPokes, openForYou, openFilter, getForYou, showChats, notificationReach, notifications, bannerAllowed, storage = globalThis.localStorage, now = () => new Date(),
}) {
    let people, forYou;
    const canOpen = (id, writing) => Boolean(forYou?.activityActor(id, writing));
    let demoConfig = null;
    let plans;
    const request = createFeatureRequest({ getAPI, demoMode, loadDemo: () => import("./demo.js") });
    const hooks = { openPokes, openForYou, openFilter };
    const bells = new Set();
    let screen = null;
    let list = null;
    let pager = null;
    let started = false;
    let realtimeOff = null;
    let launchFriendsTimer = null;
    let headerObserver = null;
    const live = createLiveRefresh(() => void refreshFromLive());
    const store = freshStore();

    function freshStore() {
        return {
            generation: 0,
            userId: null,
            summary: null,
            summaryLoadedAt: 0,
            summaryTask: null,
            readGeneration: 0,
            items: [],
            blockedProfiles: new Set(),
            nextCursor: null,
            hasLoadedFirstPage: false,
            isLoading: false,
            isLoadingMore: false,
            pagingStopped: false,
            emptyPagesInARow: 0,
            firstPageTask: null,
            newThisVisit: new Set(),
            friends: [],
            friendsLoadedAt: 0,
            isLoadingFriends: false,
            lastVisitAt: null,
            visit: null,
        };
    }

    // MARK: - Account and config

    const config = () => ({ ...(getConfig?.() || {}), ...(demoConfig || {}) });
    const activityEnabled = () => config().activity_log_enabled === true;
    const banner = createActivityBanner({
        notificationReach,
        allowed: destination => activityEnabled() && bannerAllowed?.(destination),
        open: openDestination,
    });
    const friendsEnabled = () => config().friends_enabled === true;

    async function ready() {
        await ensureStylesheet();
        if (demoMode && !demoConfig) demoConfig = (await import("./demo.js")).demoConfig();
    }

    /** The signed-in account, adopting it (and its last visit) on first sight. */
    function currentUser() {
        const userId = getUserId?.() || null;
        if (!userId) return null;
        if (store.userId !== userId) {
            Object.assign(store, freshStore(), { generation: store.generation + 1, userId });
            store.lastVisitAt = readLastVisit(userId);
        }
        return userId;
    }

    function readLastVisit(userId) {
        try {
            const value = Number(storage?.getItem(lastVisitKey(userId)));
            return Number.isFinite(value) && value > 0 ? value : null;
        } catch (_) { return null; }
    }

    function recordVisit() {
        const at = now().getTime();
        store.lastVisitAt = at;
        try { storage?.setItem(lastVisitKey(store.userId), String(at)); } catch (_) { /* Kept for this session only. */ }
    }

    // MARK: - The bell

    function badgeCount() {
        return bellCount({
            activityEnabled: activityEnabled(),
            summary: store.summary,
            loadedUnread: store.items.filter((item) => item.unread).length,
            newFriends: friendsEnabled() ? newFriendCount(store.friends, store.lastVisitAt, now()) : 0,
        });
    }

    function renderBells() {
        const shown = shownCount(badgeCount());
        for (const button of bells) {
            if (!button.isConnected) { bells.delete(button); continue; }
            button.setAttribute("aria-label", COPY.bellLabel(shown));
            const badge = button.querySelector("[data-activity-bell-badge]");
            badge.textContent = shown > 0 ? String(shown) : "";
            badge.classList.toggle("hidden", shown < 1);
        }
    }

    /**
     * Puts the bell in the Chats header's right side ([data-chat-header-actions]
     * inside `root`), once; waits for the header if Chats hasn't drawn it yet.
     */
    async function mountBell(root) {
        if (!root) return;
        await ready();
        const place = () => {
            const slot = root.querySelector("[data-chat-header-actions]");
            if (!slot) return false;
            let button = slot.querySelector("[data-open-notifications]");
            if (!button) {
                slot.insertAdjacentHTML("beforeend", bellMarkup({ label: COPY.bellLabel(0), shown: 0 }));
                button = slot.querySelector("[data-open-notifications]");
                button.addEventListener("click", () => void open());
            }
            bells.add(button);
            renderBells();
            return true;
        };
        headerObserver?.disconnect();
        headerObserver = null;
        if (place()) return;
        // At most one watcher, however often Chats activates while its header isn't drawn.
        const observer = new MutationObserver(() => {
            if (!place()) return;
            observer.disconnect();
            if (headerObserver === observer) headerObserver = null;
        });
        headerObserver = observer;
        observer.observe(root, { childList: true, subtree: true });
    }

    // MARK: - Loading

    /** The unread summary, at most every 30 s unless `force` (ActivityStore.refreshSummary). */
    async function refreshSummary({ force = false } = {}) {
        const userId = currentUser();
        if (!userId || !activityEnabled()) return renderBells();
        if (!force && store.summary && now().getTime() - store.summaryLoadedAt < SUMMARY_MAX_AGE_MS) return renderBells();
        if (store.summaryTask) return store.summaryTask;
        const { generation, readGeneration } = store;
        store.summaryTask = getActivitySummary(request, userId)
            .then((summary) => {
                // A read landed meanwhile: its own answer is newer.
                if (generation !== store.generation || readGeneration !== store.readGeneration) return;
                store.summary = summary;
                store.summaryLoadedAt = now().getTime();
            })
            .catch(() => null)
            .finally(() => {
                if (generation === store.generation) store.summaryTask = null;
                renderBells();
            });
        return store.summaryTask;
    }

    /** Recent friendships (one page), at most every 30 s unless `force`. */
    async function loadFriends({ force = false } = {}) {
        const userId = currentUser();
        if (!userId || !friendsEnabled()) return;
        if (!force && now().getTime() - store.friendsLoadedAt < FRIENDS_MAX_AGE_MS) return;
        const { generation } = store;
        store.friendsLoadedAt = now().getTime();
        store.isLoadingFriends = true;
        try {
            const page = await getRecentFriends(request, userId);
            if (generation !== store.generation) return;
            store.friends = Array.isArray(page?.friends) ? page.friends : [];
        } catch (_) {
            // A friends list that is off (404) or failed keeps what showed.
        } finally {
            if (generation === store.generation) {
                store.isLoadingFriends = false;
                renderBells();
                render();
            }
        }
    }

    // A feed refresh replaces its block list. Keep session blocks across
    // that reset, including when an older Activity page is still in flight.
    function allowedItem(item) {
        return item.anonymous || !item.actors?.some(actor => isForYouProfile(actor) &&
            (store.blockedProfiles.has(actor.user_id) || forYou?.activityBlocked(actor.user_id)));
    }

    async function loadFirstPage() {
        const userId = currentUser();
        if (!userId || !activityEnabled()) return;
        if (store.firstPageTask) return store.firstPageTask;
        const { generation } = store;
        store.isLoading = true;
        let done;
        store.firstPageTask = new Promise((resolve) => { done = resolve; });
        render();
        try {
            const page = await getActivityPage(request, userId);
            if (generation !== store.generation) return;
            store.items = Array.isArray(page?.items) ? page.items.filter(allowedItem) : [];
            people?.reconcile(store.items);
            store.nextCursor = page?.next_cursor || null;
            store.hasLoadedFirstPage = true;
            store.pagingStopped = false;
            store.emptyPagesInARow = store.items.length ? 0 : 1;
        } catch (_) {
            // No error UI, as iOS (a failed page is only logged there).
        } finally {
            if (generation === store.generation) {
                store.isLoading = false;
                store.firstPageTask = null;
                renderBells();
                render();
            }
            done();
        }
    }

    async function loadMore() {
        const userId = currentUser();
        if (!userId || !activityEnabled() || store.isLoadingMore || store.isLoading || !store.nextCursor || store.pagingStopped) return;
        const { generation } = store;
        store.isLoadingMore = true;
        try {
            const page = await getActivityPage(request, userId, store.nextCursor);
            if (generation !== store.generation) return;
            const known = new Set(store.items.map((item) => item.id));
            const fresh = (Array.isArray(page?.items) ? page.items : []).filter((item) => !known.has(item.id) && allowedItem(item));
            store.items.push(...fresh);
            store.nextCursor = page?.next_cursor || null;
            // The server filters after its limit: a page can be empty with more after it.
            store.emptyPagesInARow = fresh.length ? 0 : store.emptyPagesInARow + 1;
            if (store.emptyPagesInARow >= MAX_EMPTY_PAGES_IN_A_ROW) store.pagingStopped = true;
        } catch (_) {
            // Until the next open: a failing page is not asked for again and again.
            if (generation === store.generation) store.pagingStopped = true;
        } finally {
            if (generation === store.generation) {
                store.isLoadingMore = false;
                renderBells();
                render();
            }
        }
    }

    /**
     * On screen: everything loaded is read, in one request a visit
     * (ActivityStore.markVisitRead). Rows keep their dots for the visit;
     * the count drops at once.
     */
    async function markVisitRead() {
        const userId = currentUser();
        const body = readRequest(store.items);
        if (!userId || !body) return;
        const { generation } = store;
        store.readGeneration += 1;
        const unreadIds = store.items.filter((item) => item.unread).map((item) => item.id);
        for (const id of unreadIds) store.newThisVisit.add(id);
        for (const item of store.items) item.unread = false;
        if (store.summary) {
            store.summary = { ...store.summary, activity_unread: Math.max(0, Number(store.summary.activity_unread || 0) - unreadIds.length) };
        }
        renderBells();
        try {
            const fresh = await markActivityRead(request, userId, body);
            if (generation !== store.generation || !fresh) return;
            store.summary = fresh;
            store.summaryLoadedAt = now().getTime();
            renderBells();
        } catch (_) { /* The next summary read says what is still unread. */ }
    }

    async function refreshFromLive() {
        if (!currentUser()) return;
        await refreshSummary({ force: true });
        if (store.hasLoadedFirstPage) await loadFirstPage();
    }

    // MARK: - The screen

    function ensureScreen() {
        if (screen) return screen;
        screen = document.createElement("section");
        screen.id = SCREEN_ID;
        screen.className = "detail-screen activity-screen hidden";
        screen.setAttribute("role", "dialog");
        screen.setAttribute("aria-modal", "true");
        screen.setAttribute("aria-labelledby", "activityScreenTitle");
        screen.innerHTML = screenFrameMarkup({ copy: COPY });
        list = screen.querySelector("[data-activity-list]");
        screen.addEventListener("click", onScreenClick);
        // However it closes (Back, a route, the browser's back), the visit ends;
        // shown again by Back from a screen it opened, a new visit begins.
        new MutationObserver(() => {
            const hidden = screen.classList.contains("hidden");
            if (hidden && store.visit) endVisit();
            else if (!hidden && !store.visit && currentUser()) { beginVisit(); render(); }
        }).observe(screen, { attributes: true, attributeFilter: ["class"] });
        document.body.append(screen);
        return screen;
    }

    const isOpen = () => Boolean(screen && !screen.classList.contains("hidden"));

    /** The bell: open the list, read everything on it, mark it read. */
    async function open() {
        const userId = currentUser();
        if (!userId) return;
        await ready();
        if (getUserId?.() !== userId) return;
        ensureScreen();
        beginVisit();
        render();
        if (!isOpen()) openScreen(screen);
        const { generation, visit } = store;
        const friends = loadFriends();
        // No pull to refresh on a web detail screen: every open reads the first page.
        await loadFirstPage();
        // Closed (or signed out) while it loaded: nothing is marked read and the count stays.
        if (generation === store.generation && store.visit === visit && isOpen() && getUserId?.() === userId) {
            await markVisitRead();
        }
        await friends;
    }

    function close() {
        if (isOpen()) closeScreen(screen);
    }

    function refreshProfiles() {
        const visit = store.visit;
        if (!visit) return;
        const next = getForYou?.();
        if (!next || !activityEnabled()) {
            if (forYou || !activityEnabled()) people?.reset();
            forYou = null;
            return;
        }
        void next.then(fy => {
            if (store.visit !== visit || next !== getForYou?.() || !activityEnabled()) return;
            forYou = fy;
            render();
        }).catch(() => null);
    }

    /** NotificationsHub.beginVisit: the friends part of the count clears now; dots stay for the visit. */
    function beginVisit() {
        if (store.visit) return;
        const visit = store.visit = { seenThrough: store.lastVisitAt };
        const api = getAPI(), revision = api.sessionRevision, userId = store.userId;
        visit.current = () => store.visit === visit && isOpen() && activityEnabled() &&
            userId === getUserId() && api === getAPI() && revision === api.sessionRevision;
        const context = { api, owner:userId, current:visit.current, canOpen, request:path => forYou?.activityPhoto(path) };
        visit.media = createActivityMedia(context);
        people = createPeople({ ...context, openScreen, closeScreen, openDestination: openForYou });
        refreshProfiles();
        recordVisit();
        renderBells();
    }

    function endVisit() {
        people?.reset();
        store.visit?.media.reset();
        store.visit = null;
        store.newThisVisit = new Set();
        recordVisit();
        pager?.disconnect();
        renderBells();
    }

    function entryRows(entries) {
        const api = getAPI();
        const at = now();
        const seenThrough = store.visit ? store.visit.seenThrough : store.lastVisitAt;
        return entries.map((entry, index) => {
            if (entry.type === "friend") {
                const friend = entry.friend;
                const name = newFriendName(friend);
                const isUnread = isNewFriendship(friend, seenThrough);
                const title = COPY.newFriend(name);
                const detail = friend.username ? `@${friend.username}` : null;
                const time = abbreviatedTime(friend.since, at);
                return {
                    type: "friend", id: entry.id, index, isUnread, title, detail, time,
                    symbol: COPY.newFriendSymbol,
                    face: { url: api?.assetURL?.(friend.profile_picture_url) || null, letter: Array.from(name.replace(/^@/, ""))[0]?.toLocaleUpperCase() || "?" },
                    label: [title, detail, time, isUnread ? COPY.unread : null].filter(Boolean).join(", "),
                };
            }
            const { item, id } = entry;
            return activityEntry(item, id, index, api, at, item.unread === true || store.newThisVisit.has(item.id), profileLine(item), canOpen);
        });
    }

    function render() {
        if (!list || !isOpen() && !store.visit) return;
        const items = activityEnabled() ? store.items.filter(allowedItem) : [];
        const entries = merge(items, friendsEnabled() ? store.friends : [], now());
        const loading = store.isLoading || store.isLoadingFriends;
        const phase = entries.length ? "list" : loading ? "loading" : "empty";
        const rows = entryRows(entries);
        const grouped = sections(entries, now()).map((section) => ({
            key: section.key,
            title: section.title,
            rows: section.rows.map(({ index }) => rows[index]),
        }));
        list.setAttribute("aria-busy", String(phase === "loading"));
        store.visit?.media.clearRows();
        list.innerHTML = listMarkup({ copy: COPY, phase, sections: grouped, loadingMore: store.isLoadingMore });
        if (store.visit) for (const row of list.querySelectorAll("[data-activity-index]")) {
            const { item } = entries[Number(row.dataset.activityIndex)];
            if (item) store.visit.media.mount(row, item);
        }
        watchForPaging(entries.length);
    }

    /** Pages on when a row among the last five shows (and past empty pages). */
    function watchForPaging(count) {
        pager?.disconnect();
        if (!store.hasLoadedFirstPage || !store.nextCursor || store.pagingStopped || !activityEnabled()) return;
        if (count === 0) { void loadMore(); return; }
        if (typeof IntersectionObserver === "undefined") return;
        pager = new IntersectionObserver((observed) => {
            if (observed.some((record) => record.isIntersecting)) {
                pager?.disconnect();
                void loadMore();
            }
        }, { root: screen, rootMargin: "0px 0px 200px 0px" });
        for (const row of list.querySelectorAll("[data-activity-index]")) {
            if (Number(row.dataset.activityIndex) >= count - PAGE_NEAR_END) pager.observe(row);
        }
    }

    // MARK: - Taps

    function onScreenClick(event) {
        if (event.target.closest("[data-activity-action='close']")) return close();
        const row = event.target.closest("[data-activity-row]");
        if (!row) return;
        people?.cancelTap();
        const button = event.target.closest("[data-activity-follow]");
        if (button) {
            const visit = store.visit;
            const find = () => store.items.find(candidate => "activity-" + candidate.id === row.dataset.activityRow);
            const item = find();
            if (!item || !visit?.current()) return;
            visit.tap = null;
            // Confirming cancellation must never unfollow a newly approved request.
            const offered = item.follow_back;
            const current = () => {
                const newer = find();
                return visit.current() && newer?.follow_back === offered && Boolean(followButton(newer)) &&
                    newer.profile.id === item.profile.id && newer.actors[0].user_id === item.actors[0].user_id &&
                    canOpen(item.actors[0].user_id, true);
            };
            void changeFollow({ item, owner:store.userId, current, button }).then(state => {
                if (!state || button.isConnected || !(find() === item ? visit.current() : current())) return;
                find().follow_back = state;
                render();
            });
            return;
        }
        if (event.target.closest("[data-activity-faces]")) {
            const item = store.items.find(candidate => "activity-" + candidate.id === row.dataset.activityRow);
            if (item && store.visit) {
                store.visit.tap = null;
                void people.open(item);
            }
            return;
        }
        openRow(row.dataset.activityRow);
    }

    function leave() {
        if (isOpen()) closeScreen(screen, { leaving: true });
    }

    async function openPlan(planId, current) {
        const isCurrent = () => {
            const flags = getConfig();
            return Boolean(current() && flags?.plans_enabled === true && flags.enable_chats && flags.enable_web_chats);
        };
        if (!isCurrent()) return;
        try {
            const { createPlans } = await import("../plans/index.js");
            if (!isCurrent()) return;
            plans ||= createPlans({ getAPI, getUserId, getConfig, demoMode, contactsHost, openChat, closeScreen,
                openScreen: next => { leave(); openScreen(next); } });
            await plans.open({ activityPlanId: planId, isCurrent });
            // A session change while loading discards the read. Retire its loading screen too.
            plans.sync();
        } catch {
            if (isCurrent()) void alertSheet({ title: "Couldn’t load. Try again." });
        }
    }

    /** NotificationsScreen.open: the row's dot clears, then its route runs. */
    function openRow(id) {
        const visit = store.visit, api = getAPI(), revision = api?.sessionRevision;
        if (!visit || !api) return;
        // A late destination cannot cover a newer tap, even on the same row.
        const tap = visit.tap = {};
        const current = () => visit === store.visit && visit.tap === tap && isOpen() && store.userId &&
            store.userId === getUserId() && api === getAPI() && revision === api.sessionRevision;
        if (id.startsWith("new-friend-")) {
            const friend = store.friends.find((candidate) => `new-friend-${candidate.user_id}` === id);
            if (!friend) return;
            if (friend.chat_id) {
                leave();
                openChat?.(String(friend.chat_id));
                return;
            }
            // The Friends page, from the Chats header's Add friends (when the web has it).
            const friendsButton = document.querySelector("[data-open-friends]");
            if (!friendsButton) return;
            leave();
            friendsButton.click();
            return;
        }
        const item = store.items.find((candidate) => `activity-${candidate.id}` === id);
        if (!item) return;
        item.unread = false;
        store.newThisVisit.delete(item.id);
        renderBells();
        render();
        openDestination(item.destination, current);
    }

    function openDestination(destination, current) {
        const action = destinationAction(destination);
        if (action.type === "link") {
            routeTo?.(appURL(action.params));
        } else if (action.type === "inbox") {
            leave();
            openInboxFilter?.(action.filter);
        } else if (action.type === "chat") {
            leave();
            openChat?.(action.chatId);
        } else if (action.type === "plan") {
            void openPlan(action.planId, current);
        } else if (action.type === "hook") {
            const hook = hooks[action.name];
            // Until the web has that screen, the row stays put, as an unknown route.
            if (typeof hook === "function" && hook(destination, current) === false) openList();
        } else if (action.type === "none") openList();
        function openList() {
            if (isOpen() || !current()) return;
            // MainTabView.showInbox sends a removed post or a future
            // destination back to Activity, now in the Chats bell.
            showChats?.();
            void open();
        }
    }

    /** The in-app URL a web push would open; the localhost demo keeps its fixture params. */
    function appURL(params) {
        const base = new URL("./", location.href);
        const search = demoMode ? new URLSearchParams(location.search) : new URLSearchParams();
        for (const key of ROUTE_PARAMS) search.delete(key);
        for (const [key, value] of Object.entries(params)) search.set(key, value);
        return `${base.pathname}?${search}`;
    }

    // MARK: - Lifecycle

    function onVisibilityChange() {
        plans?.sync();
        if (document.hidden) banner.reset();
        if (document.hidden || !currentUser()) return;
        // Back in the foreground: the summary (30 s reuse) and recent friendships.
        void refreshSummary().then(offerReprompt);
        void loadFriends();
    }

    /** About weekly: what was missed while notifications can't reach them (./reprompt.js). */
    async function offerReprompt() {
        const { summary, userId, generation } = store;
        if (!summary || !notifications?.canShow()) return;
        const current = () => generation === store.generation && userId === getUserId?.();
        try { await (await import("./reprompt.js")).offerReprompt({ summary, userId, current, notifications }); } catch (_) { /* The next foreground tries again. */ }
    }

    /** Right after sign-in: the count, then the friendships 3 s later, and live updates. */
    async function start() {
        const user = currentUser(), api = getAPI(), revision = api?.sessionRevision, generation = store.generation;
        if (!user || !api) return;
        const current = () => user === getUserId() && api === getAPI() && revision === api.sessionRevision && generation === store.generation;
        await ready();
        if (!current()) return;
        if (!started) {
            started = true;
            document.addEventListener("visibilitychange", onVisibilityChange);
            window.addEventListener("valid:config-refreshed", () => { refreshProfiles(); if (store.visit) render(); });
            window.addEventListener("valid:for-you-owner-blocked", event => {
                if (!store.userId || store.userId !== getUserId()) return;
                if (event.detail?.profileId) store.blockedProfiles.add(event.detail.profileId);
                store.items = store.items.filter(allowedItem);
                people?.reconcile(store.items);
                if (store.visit) render();
            });
            window.addEventListener("pagehide", banner.reset);
            window.addEventListener("valid:session-expired", banner.reset);
            window.addEventListener(PROFILE_ACTIVITY_READ, () => {
                if (currentUser() && activityEnabled()) live.receive({ type: "activity_changed" });
            });
        }
        if (!realtimeOff) {
            try {
                const stream = chatRealtime({ api: getAPI(), getUser: () => ({ id: getUserId?.() }) });
                const unsubscribe = stream.subscribe(event => {
                    if (!current() || !activityEnabled() || !live.receive(event)) return;
                    // Ignore an old account's queued copy, even if the same
                    // browser signed back in before the stream reconnected.
                    if (typeof event.id === "string" && event.id.startsWith("activity:") && !event.id.startsWith(`activity:${user}:`)) return;
                    banner.receive(event, current);
                });
                // Calls may be off and Chats may not have opened yet. start()
                // is idempotent on this account's one shared connection.
                const sync = () => {
                    banner.reset();
                    if (current() && activityEnabled() && bannerAllowed?.()) stream.start();
                };
                window.addEventListener("valid:config-refreshed", sync);
                realtimeOff = () => {
                    unsubscribe();
                    window.removeEventListener("valid:config-refreshed", sync);
                    // Stop only on sign-out, never on muting Activity: the
                    // shared stream may still be carrying calls or chats.
                    if (!getUserId() || user === getUserId()) stream.stop();
                };
                sync();
            } catch (_) { /* No live stream: the foreground and 30 s rule still hold. */ }
        }
        void refreshSummary().then(offerReprompt);
        clearTimeout(launchFriendsTimer);
        launchFriendsTimer = setTimeout(() => void loadFriends(), LAUNCH_FRIENDS_DELAY_MS);
    }

    /** Signed out: nothing of the account stays. */
    function reset() {
        people?.reset();
        store.visit?.media.reset();
        forYou = null;
        banner.reset();
        plans?.reset();
        clearTimeout(launchFriendsTimer);
        headerObserver?.disconnect();
        headerObserver = null;
        live.stop();
        realtimeOff?.();
        realtimeOff = null;
        pager?.disconnect();
        if (isOpen()) closeScreen(screen, { leaving: true });
        const generation = store.generation + 1;
        Object.assign(store, freshStore(), { generation });
        if (list) list.innerHTML = "";
        renderBells();
    }

    return { mountBell, start, open, close, reset, refreshSummary, get screen() { return screen; } };
}
