// Friends and Add: the Friends page (FriendsView) and the friends list
// (MyFollowsScreen on Friends). Both are .detail-screen sections drawn from
// the shared store; a change anywhere redraws whichever is open.

import {
    COPY, displayName, isSearching, listFailureMessage, looksLikeUsername, matchesQuery, normalizeUsername, rowPill, sameId,
} from "./model.js";
import {
    contactsSlotMarkup, emptyCardMarkup, followContentMarkup, followRowMarkup, followTabsMarkup, inlineFriendsMarkup, listFrameMarkup, noticesMarkup,
    pageFrameMarkup, requestRowMarkup, requestsSectionMarkup, searchResultsMarkup, suggestionsSectionMarkup, sentSectionMarkup, spinnerMarkup, suggestionRowMarkup,
} from "./view.js";
import {
    FOLLOWS_COPY, actionLabel, emptyCopy, explainer, filterRows, followTabs, followerReason, followerRows, followingCount,
    followingRows, shownTab, tabTitle,
} from "./follows.js";

import { schoolPeople } from "../classmate-directory.js";
import { userMessage } from "../user-message.js";

const SEARCH_BATCH = 50;
// Search can bring the whole roster into the store. Render a page at a
// time on return, even when no further network reads are needed.
const INLINE_BATCH = 100;
const LOOKUP_DEBOUNCE_MS = 400;

// Keep each unchanged request in place through a refresh. Replacing a pressed
// button loses the click. Changed identities, warnings and actions must redraw.
// A section stays the same element while others come and go around it, and
// what contacts/ drew in its slot is never touched.
function updateRows(container, incoming) {
    let current = container.firstElementChild;
    for (const row of Array.from(incoming.children)) {
        if (row.matches(".friends-section, [data-friends-contacts]")) {
            let same = current;
            while (same && same.className !== row.className) same = same.nextElementSibling;
            if (!same) { container.insertBefore(row, current); continue; }
            while (current !== same) {
                const gone = current;
                current = current.nextElementSibling;
                gone.remove();
            }
            if (!same.matches("[data-friends-contacts]")) updateRows(same, row);
            current = same.nextElementSibling;
            continue;
        }
        const next = current?.nextElementSibling;
        if (!current) container.append(row);
        else if (!current.isEqualNode(row)) current.replaceWith(row);
        current = next;
    }
    while (current) {
        const next = current.nextElementSibling;
        current.remove();
        current = next;
    }
}

function makeScreen(id, label) {
    const screen = document.createElement("section");
    screen.id = id;
    screen.className = "detail-screen friends-screen hidden";
    screen.setAttribute("role", "dialog");
    screen.setAttribute("aria-modal", "true");
    screen.setAttribute("aria-label", label);
    // Under the profile screen in the page's order, so a profile opened from
    // here draws on top of it.
    const profile = document.getElementById("classmateProfileDialog");
    if (profile) profile.before(screen);
    else document.body.append(screen);
    return screen;
}

const isOpen = (screen) => Boolean(screen && !screen.classList.contains("hidden"));

/**
 * @param {object} options
 * @param {ReturnType<import("./store.js").createFriendsStore>} options.store
 * @param {ReturnType<import("./flows.js").createFlows>} options.flows
 */
export function createFriendsPages({
    store, flows, faceURL, getUserId, getAPI, openScreen, closeScreen, openProfile, leaveForChat, chatsOn,
    offerWave = (_, result) => result, postingIdentities = () => false, openRequest, reviewOutsideChats,
    schoolEmailBadges = () => false,
}) {
    let page = null;
    let list = null;
    const view = {
        allSuggestions: false,
        inlineLimit: INLINE_BATCH,
        expanded: false,
        moreFailed: false,
        paging: null,
        observer: null,
        query: "",
        lookupTimer: null,
        lookupKey: null,
        lookupState: null, // "searching" | "found" | "notFound" | "failed"
        lookupPerson: null,
        classmates: null,
        directory: null,
        directoryFailed: false,
        limit: SEARCH_BATCH,
        error: null,
        openingId: null,
        landing: null, // the section to show first, until the lists have loaded or someone moves the page
        returnTo: null, // where the page was when it was left for a chat or a request
        onClosed: null, // whoever opened the page and waits for it to be left (the camera)
    };
    let schoolMark = null;
    let contactsSlot = null;
    // Chats' own list of what waits (chat/requests.js), once Chats has run: with it the page
    // also shows group invitations, and an answer here leaves Chats too. Without it, the add
    // requests alone.
    let requestSource = null;
    let chatRequests = null;
    // A public account's new followers: one row above, then their own list (chat/request-fans.js).
    let fansModule = null;
    let fans = null;
    const listView = { tab: "friends", query: "", error: null, moreFailed: false, loadingMore: false, observer: null };

    const faceOf = (person) => (person?.profile_picture_url ? faceURL(person.profile_picture_url) : null);
    const busyOf = (person) => store.isBusy(person.user_id);

    // MARK: - Friends page

    function ensurePage() {
        if (page) return page;
        page = makeScreen("friendsScreen", COPY.title);
        page.innerHTML = pageFrameMarkup();
        contactsSlot = document.createElement("div");
        contactsSlot.innerHTML = contactsSlotMarkup();
        contactsSlot = contactsSlot.firstElementChild;
        page.addEventListener("click", onPageClick);
        // Back restores the mounted page without open(). A request may have
        // been answered or its sender blocked while this page was hidden.
        window.addEventListener("popstate", event => {
            // Closed by Back, the page's or the browser's.
            if (!isOpen(page)) closed({ left: false });
            if (event.state?.detail !== page.id || !isOpen(page)) return;
            render();
            // Hidden, the page lost its place; reopening it starts at the top.
            if (view.returnTo != null) page.scrollTop = view.returnTo;
            view.returnTo = null;
        });
        for (const type of ["pointerdown", "wheel", "keydown"]) page.addEventListener(type, () => { view.landing = null; }, { passive: true });
        page.querySelector("[data-friends-search]").addEventListener("input", (event) => onSearch(event.target.value));
        return page;
    }

    /**
     * Opens the page at the top: Added you, then Find friends (Chats, a push,
     * Notifications), with every suggestion after Quick Add's See all.
     * `section: "friends"` shows "Friends · 4" first (your profile's Friends).
     * `onClosed` runs once: `left` when the page went for a chat or a request.
     */
    function open({ opensAllSuggestions = false, section = null, onClosed = null } = {}) {
        ensurePage();
        view.onClosed = onClosed;
        clearDirectory();
        view.allSuggestions = opensAllSuggestions;
        view.inlineLimit = INLINE_BATCH;
        view.moreFailed = false;
        view.expanded = false;
        view.error = null;
        view.landing = section;
        view.returnTo = null;
        setQuery("");
        page.querySelector("[data-friends-search]").value = "";
        render();
        openScreen(page);
        void loadChatRequests();
        land();
        void store.loadPage().then(() => {
            render();
            view.landing = null;
        });
    }

    async function loadChatRequests() {
        if (!requestSource || !chatsOn()) return;
        chatRequests = await requestSource.load().catch(() => null) || chatRequests;
        refresh();
    }

    const waitingInChats = () => (chatsOn() ? chatRequests : null);

    /** PeopleFansRow's place: drawn once its module is here (nobody without a public account loads it). */
    function fansMarkup() {
        const waiting = store.state.requests;
        if (!(waiting?.fan_count > 0)) return "";
        if (fansModule) return `<section class="friends-section friends-fans">${fansModule.fansRowMarkup(waiting)}</section>`;
        void import("../chat/request-fans.js").then((module) => { fansModule = module; refresh(); }, () => null);
        return "";
    }

    function openFansList() {
        fans ||= fansModule.createRequestFans({
            store, flows, faceURL, openProfile, openScreen, userMessage,
            closeScreen: (screen, { fromHistory = false } = {}) => closeScreen(screen, { leaving: fromHistory }),
            currentSession() {
                const api = getAPI(), viewer = getUserId(), revision = api.sessionRevision;
                return () => getAPI() === api && getUserId() === viewer && api.sessionRevision === revision;
            },
            onAnswered: (chatId, accepted) => requestSource?.answered(chatId, accepted),
            feedback: (kind) => requestSource?.feedback(kind),
        });
        fans.open();
    }

    /** A chat invitation's own screen, on top of this page: Back and an answer come back here. */
    function openInvitation(chat) {
        if (!chat || !isOpen(page)) return;
        if (requestSource.open(chat)) return closeAll({ leaving: true });
        leaveForChat(chat.id, { overFriends: true });
    }

    function land() {
        if (view.landing === "friends") page.querySelector(".friends-inline")?.scrollIntoView({ block: "start" });
    }

    function closed(how) {
        const { onClosed } = view;
        view.onClosed = null;
        onClosed?.(how);
    }

    function close() {
        if (isOpen(page)) closeScreen(page);
    }

    function setQuery(value) {
        view.query = value;
        view.limit = SEARCH_BATCH;
        clearTimeout(view.lookupTimer);
        view.lookupKey = null;
        view.lookupState = null;
        view.lookupPerson = null;
    }

    function clearDirectory() {
        view.directory?.abort();
        view.directory = null;
        view.classmates = null;
        view.directoryFailed = false;
    }

    async function readDirectory() {
        if (view.directory || view.classmates) return;
        const api = getAPI(), viewer = getUserId(), revision = api.sessionRevision;
        const read = view.directory = new AbortController();
        const current = () => !read.signal.aborted && getAPI() === api && getUserId() === viewer && api.sessionRevision === revision;
        view.directoryFailed = false;
        try {
            const [people, blocks] = await Promise.all([schoolPeople(api, viewer, read.signal), api.getBlockedUsers(viewer)]);
            if (!current()) return;
            if (!Array.isArray(blocks) || blocks.some(person => !person?.user_id)) throw new Error("Block list unavailable");
            const hidden = new Set(blocks.map(person => String(person.user_id)));
            view.classmates = people.filter(person => person?.user_id && !hidden.has(String(person.user_id)));
        } catch {
            if (current()) view.directoryFailed = true;
        } finally {
            if (view.directory === read) view.directory = null;
            if (current()) render();
        }
    }

    function onSearch(value) {
        setQuery(value);
        if (isSearching(value)) {
            view.inlineLimit = INLINE_BATCH;
            void store.loadAllFriends();
            void readDirectory();
            // The exact username (13+ only), after a 0.4 s pause.
            if (store.canAddPeople() && looksLikeUsername(value)) {
                const key = normalizeUsername(value);
                view.lookupKey = key;
                view.lookupState = "searching";
                view.lookupTimer = setTimeout(async () => {
                    try {
                        const found = await store.lookup(key);
                        if (view.lookupKey !== key) return;
                        view.lookupPerson = found && !sameId(found.user_id, getUserId()) ? found : null;
                        view.lookupState = view.lookupPerson ? "found" : "notFound";
                    } catch (error) {
                        if (view.lookupKey !== key) return;
                        view.lookupState = error?.status === 404 ? "notFound" : "failed";
                    }
                    render();
                }, LOOKUP_DEBOUNCE_MS);
            }
        }
        render();
    }

    function showResult(result) {
        if (result?.message) {
            view.error = result.message;
            render();
        }
    }

    function personById(id) {
        const pools = [store.incoming(), store.outgoing(), store.friendItems(), store.state.suggestions?.items || [], view.classmates || [], view.lookupPerson ? [view.lookupPerson] : []];
        for (const pool of pools) {
            const found = pool.find((person) => sameId(person.user_id, id));
            if (found) return found;
        }
        return null;
    }

    async function onPageClick(event) {
        const action = event.target.closest("[data-friends-action]")?.dataset.friendsAction;
        if (action === "close") return close();
        if (action === "more-matches") { view.limit += SEARCH_BATCH; return render(); }
        if (action === "retry-directory") { void readDirectory(); return render(); }
        if (action === "dismiss-error") { view.error = null; return render(); }
        if (action === "clear-search") {
            const input = page.querySelector("[data-friends-search]");
            input.value = "";
            onSearch("");
            return input.focus();
        }
        if (action === "open-list") return openList();
        if (action === "see-all") { view.expanded = true; return render(); }
        if (action === "retry") { void store.loadPage().then(render); return render(); }
        if (action === "see-suggestions") { view.allSuggestions = true; return render(); }
        if (action === "more-friends") return loadNextFriends();
        if (event.target.closest("[data-open-fans]")) return openFansList();
        const waiting = waitingInChats() && event.target.closest(".friends-requests button");
        if (waiting?.disabled) return;
        if (waiting?.dataset.requestOpen) return openInvitation(chatRequests.chatOf(waiting.dataset.requestOpen));
        if (waiting && !waiting.dataset.friendsPerson) {
            view.error = null;
            return chatRequests.act(waiting, (message) => showResult({ message }));
        }
        const button = event.target.closest("[data-friends-act]");
        if (button && !button.disabled) {
            const person = personById(button.dataset.personId);
            if (!person) return;
            const act = button.dataset.friendsAct;
            view.error = null;
            if (act === "follow") {
                const suggested = Boolean(button.closest(".friends-suggestion"));
                // Suggested offers the Wave toast (FriendsView.swift:380); a search row doesn't.
                const result = suggested ? offerWave(person, await flows.follow(person)) : await flows.follow(person);
                // Suggested says when nothing went (FriendsModel.add); a search row is silent as iOS.
                return showResult(suggested ? { message: listFailureMessage(result) } : result);
            }
            if (act === "follow-back") return showResult(await flows.followBack(person));
            if (act === "remove-request") return showResult(await flows.removeRequest(person));
            if (act === "more") return showResult(await flows.personMenu(person));
            if (act === "dismiss") return showResult(await store.dismiss(person));
            if (act === "chat") return chat(person);
            return;
        }
        const open = event.target.closest("[data-friends-person]");
        if (open) {
            const person = personById(open.dataset.friendsPerson);
            if (!person) return;
            if (open.closest("[data-friends-request]")) {
                if (!isOpen(page) || !sameId(store.state.userId, getUserId()) || store.isForgotten(person.user_id) || busyOf(person)) return;
                if (store.relation(person.user_id) === "added_you") {
                    if (openRequest?.(person)) return closeAll({ leaving: true });
                    if (person.chat_id && store.canAddPeople() && reviewOutsideChats) return reviewDirect(person);
                }
            }
            openProfile(person);
        }
    }

    function navigationIntent() {
        const api = getAPI(), revision = api.sessionRevision, viewer = getUserId();
        const intent = new AbortController();
        for (const type of ["pointerdown", "keydown", "click", "popstate", "pagehide"]) {
            window.addEventListener(type, () => intent.abort(), { capture: true, signal: intent.signal });
        }
        const current = () => !intent.signal.aborted && getAPI() === api && api.sessionRevision === revision &&
            getUserId() === viewer && isOpen(page) && sameId(store.state.userId, viewer);
        return { intent, current };
    }

    // The inbox may not have loaded yet when Friends was opened from Profile.
    // A second choice, Back or an account change cancels the pending navigation.
    async function reviewDirect(person) {
        const { intent, current: onPage } = navigationIntent();
        const current = () => onPage() &&
            store.canAddPeople() && !store.isForgotten(person.user_id) && !busyOf(person) && store.relation(person.user_id) === "added_you" &&
            store.incoming().some(row => row.user_id === person.user_id && row.chat_id === person.chat_id);
        try {
            if (await reviewOutsideChats(person, current)) closeAll({ leaving: true });
            else if (current()) openProfile(personById(person.user_id));
        } finally {
            intent.abort();
        }
    }

    async function chat(person) {
        const id = person.user_id;
        const eligible = () => chatsOn() && !busyOf(person) && !store.isForgotten(id) && store.relation(id) === "added";
        if (!eligible() || view.openingId) return;
        const { intent, current } = navigationIntent();
        view.openingId = id;
        intent.signal.addEventListener("abort", () => {
            view.openingId = null;
            if (isOpen(page)) render();
        }, { once: true });
        render();
        try {
            const result = await flows.chatRoom(person);
            if (!current() || !eligible()) return;
            if (result.ok) return leaveForChat(result.chatId, { overFriends: true });
            showResult(result);
        } finally { intent.abort(); }
    }

    async function loadNextFriends() {
        const friends = store.state.friends;
        if (!isOpen(page) || isSearching(view.query) || view.paging || !friends) return;
        if (friends.items.length > view.inlineLimit) {
            view.inlineLimit += INLINE_BATCH;
            return render();
        }
        if (!friends.nextCursor) return;
        view.paging = friends;
        view.moreFailed = false;
        render();
        try { await store.loadMoreFriends(); }
        catch { if (friends === store.state.friends) view.moreFailed = true; }
        finally {
            if (view.paging === friends) {
                view.paging = null;
                if (isOpen(page)) render();
            }
        }
    }

    function render() {
        if (!page) return;
        view.observer?.disconnect();
        page.querySelector("[data-friends-action='clear-search']").hidden = !page.querySelector("[data-friends-search]").value;
        page.querySelector("[data-friends-notices]").innerHTML = noticesMarkup({ limit: store.addLimitMessage(), error: view.error });
        const content = page.querySelector("[data-friends-content]");
        content.setAttribute("aria-busy", String(!store.state.requests && !store.state.requestsError));
        const incoming = document.createElement("template");
        incoming.innerHTML = isSearching(view.query) ? searchMarkup() : friendsMarkup();
        updateRows(content, incoming.content);
        // The one slot, with whatever contacts/ drew, comes back after a search.
        const slot = content.querySelector("[data-friends-contacts]");
        if (slot && slot !== contactsSlot) slot.replaceWith(contactsSlot);
        if (isOpen(page)) land();
        const more = content.querySelector("[data-friends-more]");
        if (more) {
            view.observer ??= new IntersectionObserver(entries => {
                if (entries.some(entry => entry.isIntersecting && content.contains(entry.target))) void loadNextFriends();
            }, { root: page, rootMargin: "160px" });
            view.observer.observe(more);
        }
    }

    /** The School email verified mark after a request's name (ChatRequestRow), when the server shows badges. */
    function badgeOf(card) {
        if (card.school_email_verified !== true || !schoolEmailBadges()) return "";
        if (schoolMark) return schoolMark();
        void import("../settings/school-email-badge.js").then(async (badge) => {
            await badge.ensureBadgeStyles();
            schoolMark = badge.markMarkup;
            refresh();
        }).catch(() => { /* The name stands alone. */ });
        return "";
    }

    function friendsMarkup() {
        const s = store.state;
        const waiting = waitingInChats()?.rows();
        const now = new Date();
        let html = fansMarkup() + requestsSectionMarkup({
            rows: waiting ? waiting.map((entry) => entry.draw)
                : store.incoming().map((card) => () => requestRowMarkup(card, { face: faceOf(card), busy: busyOf(card), now, badge: badgeOf(card) })),
            mixed: waiting?.some((entry) => entry.invitation), expanded: view.expanded,
        }) + contactsSlotMarkup();
        const friends = store.friendItems();
        const suggestions = s.friends || s.friendsError ? suggestedMarkup(friends.length > 0) : "";
        html += suggestions;
        if (!s.friends && !s.friendsError) html += spinnerMarkup();
        else if (s.friendsError && !friends.length) html += emptyCardMarkup({ icon: "person", title: COPY.loadFailed, retry: true });
        else if (friends.length) html += inlineFriendsMarkup({
            friends: friends.slice(0, view.inlineLimit), total: s.friends.total ?? friends.length, faceOf, busyOf, openingId: view.openingId, chatAvailable: chatsOn(),
            more: friends.length > view.inlineLimit || s.friends.nextCursor, failed: view.moreFailed,
            // With For You profiles on there are only Friends and Sent, and both are here.
            opensList: !postingIdentities(),
        });
        else if (!suggestions) html += emptyCardMarkup({ icon: "group", title: COPY.noFriends, detail: COPY.noFriendsDetail });
        // Sent requests still waiting (a follow of a public account waits on no one).
        if (s.friends || s.friendsError) {
            const sent = store.outgoing().filter((person) => person.is_public !== true && store.relation(person.user_id) === "requested");
            html += sentSectionMarkup({ people: sent, faceOf });
        }
        return html;
    }

    function suggestedMarkup(hasFriends) {
        const s = store.state;
        if (!s.suggestions?.enabled) return "";
        // Followed (or friends now): the row leaves at once; it comes back if the request didn't go.
        const items = (s.suggestions?.items || []).filter((item) => !["requested", "added"].includes(store.relation(item.user_id)));
        if (!items.length) return "";
        const collapsed = hasFriends && !view.allSuggestions && items.length > 3;
        const paused = Boolean(store.addLimitMessage());
        const rows = (collapsed ? items.slice(0, 3) : items).map((suggestion) => {
            const relation = store.relation(suggestion.user_id) || "none";
            return suggestionRowMarkup(suggestion, {
                face: faceOf(suggestion),
                // Suggested never passes isPublic: always "Requested" (FriendsView.swift:653).
                pill: rowPill({ relation, showsFriendsLabel: true, addPaused: paused, name: displayName(suggestion) }),
                busy: store.isBusy(suggestion.user_id),
            });
        }).join("");
        return suggestionsSectionMarkup(rows, collapsed ? items.length : null);
    }

    function searchMarkup() {
        const query = view.query;
        const friends = store.friendItems().filter((friend) => matchesQuery(friend, query));
        const listed = new Set(friends.map((friend) => String(friend.user_id).toLowerCase()));
        const viewer = String(getUserId() || "").toLowerCase();
        const people = [];
        const addPerson = (person) => {
            const id = String(person.user_id).toLowerCase();
            if (listed.has(id) || id === viewer || store.relation(person.user_id) === "added" || store.isForgotten(person.user_id)) return;
            listed.add(id);
            people.push(person);
        };
        if (view.lookupState === "found" && view.lookupPerson) addPerson(view.lookupPerson);
        for (const classmate of view.classmates || []) {
            if (people.length > view.limit) break;
            if (matchesQuery(classmate, query)) addPerson(classmate);
        }
        const paused = Boolean(store.addLimitMessage());
        const loading = view.lookupState === "searching" || !view.classmates || (!store.state.friendsComplete && Boolean(store.state.friends?.nextCursor));
        return searchResultsMarkup({
            friends: friends.slice(0, view.limit), people: people.slice(0, view.limit), loading, query,
            hasMore: friends.length > view.limit || people.length > view.limit,
            directoryFailed: view.directoryFailed,
            usernameNotFound: view.lookupState === "notFound" && looksLikeUsername(query) ? normalizeUsername(query) : null,
            faceOf, busyOf, openingId: view.openingId, chatAvailable: chatsOn(),
            pillOf: (person) => {
                const card = store.card(person.user_id);
                const relation = store.relation(person.user_id) || (store.isResolved(person.user_id) ? "none" : null);
                return rowPill({ relation, canAdd: card?.can_add !== false && person.can_add !== false, isPublic: store.isPublic(person.user_id), addPaused: paused, name: displayName(person) });
            },
        });
    }

    // MARK: - Followers | Following | Friends (MyFollowsScreen)

    const tabsShown = () => followTabs({ postingIdentitiesEnabled: postingIdentities() });

    function ensureList() {
        if (list) return list;
        list = makeScreen("friendsListScreen", COPY.title);
        list.innerHTML = listFrameMarkup();
        list.addEventListener("click", onListClick);
        list.querySelector("[data-friends-list-search]").addEventListener("input", (event) => {
            listView.query = event.target.value;
            if (isSearching(listView.query)) void loadAllForSearch();
            renderList();
        });
        return list;
    }

    /** Opened on `tab` (Friends from the Friends page). */
    function openList({ tab = "friends" } = {}) {
        ensureList();
        listView.tab = shownTab(tab, tabsShown());
        listView.query = "";
        listView.error = null;
        listView.moreFailed = false;
        list.querySelector("[data-friends-list-search]").value = "";
        renderList();
        openScreen(list);
        void store.loadFollows();
    }

    function closeList() {
        if (isOpen(list)) closeScreen(list);
    }

    /** A search reads every friend (and fan) first: the server has no search. */
    async function loadAllForSearch() {
        try {
            for (let pages = 0; pages < 20 && store.state.follows?.fansNext; pages++) await store.loadFans();
            await store.loadAllFriends();
        } catch (_) {
            // A failed page stops here; "Try again" (or the next search) asks again.
            listView.moreFailed = true;
        }
        renderList();
    }

    // MARK: Rows

    /** Adds waiting on you (Requests), as the Friends page lists them. */
    const waiting = () => store.incoming().filter((card) => store.relation(card.user_id) === "added_you");

    /** Fan adds not answered on their profile since. */
    function openFans() {
        return (store.state.follows?.fans || []).filter((card) => {
            const relation = store.relation(card.user_id);
            return relation !== "added" && relation !== "none";
        });
    }

    const friendPeople = () => store.friendItems().filter((friend) => store.relation(friend.user_id) === "added");
    const pendingOutgoing = () => store.outgoing().filter((person) => store.relation(person.user_id) === "requested");

    function rowsFor(tab) {
        const follows = store.state.follows;
        const isPublic = follows?.isPublic === true;
        if (tab === "followers") {
            if (!isPublic) return followerRows({ friends: friendPeople() });
            return followerRows({ waiting: waiting(), fans: openFans(), fansComplete: follows?.fansComplete !== false, friends: friendPeople() });
        }
        const following = followingRows({ requested: pendingOutgoing(), publicFollowing: follows?.publicFollowing || [], friends: friendPeople() });
        if (tab === "following") return following;
        if (tab === "sent") return following.filter((row) => row.kind === "requested");
        return followerRows({ friends: friendPeople() });
    }

    function counts() {
        const s = store.state;
        const friends = s.friends ? Math.max(0, Number(s.friends.total || 0)) : null;
        const requested = s.requests ? pendingOutgoing().length : null;
        const isPublic = s.follows?.isPublic === true;
        return {
            friends,
            followers: isPublic ? s.follows?.followersTotal ?? null : friends,
            following: followingCount(friends, requested),
            sent: requested,
        };
    }

    function renderList() {
        if (!list) return;
        const s = store.state;
        const tabs = tabsShown();
        listView.tab = shownTab(listView.tab, tabs);
        const tab = listView.tab;
        const isPublic = s.follows?.isPublic === true;
        const count = counts();
        const tabsElement = list.querySelector("[data-friends-list-tabs]");
        tabsElement.hidden = false;
        tabsElement.innerHTML = followTabsMarkup({ tabs: tabs.map((value) => ({ tab: value, title: tabTitle(value, count[value]) })), selected: tab });
        list.querySelector("[data-friends-list-explainer]").textContent = explainer(tab, isPublic);
        list.querySelector("[data-friends-list-notices]").innerHTML = noticesMarkup({ limit: null, error: listView.error });
        const phase = !s.friends ? (s.friendsError ? "failed" : "loading") : "loaded";
        const query = isSearching(listView.query) ? listView.query.trim() : "";
        const rows = filterRows(rowsFor(tab), query);
        const hasMore = Boolean(s.friends?.nextCursor) || (tab === "followers" && isPublic && Boolean(s.follows?.fansNext));
        list.querySelector("[data-friends-list-content]").innerHTML = followContentMarkup({
            phase, rows, query,
            empty: emptyCopy(tab, isPublic),
            failedText: tab === "friends" ? COPY.loadFailed : FOLLOWS_COPY.loadFailed,
            noMatchesText: FOLLOWS_COPY.noMatches(query),
            hasMore, moreFailed: listView.moreFailed, loadingMore: listView.loadingMore,
            rowOf: (row) => followRowMarkup(row, {
                face: faceOf(row.person),
                detail: row.card ? followerReason(row.card) : null,
                label: row.card && !store.canAddPeople() ? null : actionLabel(row.kind, tab),
                busy: busyOf(row.person),
                followBack: Boolean(row.card) && store.canAddPeople(),
            }),
        });
        observeSentinel();
    }

    // MARK: Actions

    function rowById(personId) {
        return rowsFor(listView.tab).find((row) => sameId(row.person.user_id, personId)) || null;
    }

    async function onListClick(event) {
        const action = event.target.closest("[data-friends-list-action]")?.dataset.friendsListAction;
        if (action === "close") return closeList();
        if (action === "retry") { void store.loadFollows({ force: true }); return renderList(); }
        if (action === "more") { listView.moreFailed = false; return loadMore(); }
        if (event.target.closest("[data-friends-action='dismiss-error']")) { listView.error = null; return renderList(); }
        const tabButton = event.target.closest("[data-friends-list-tab]");
        if (tabButton) {
            if (tabButton.dataset.friendsListTab !== listView.tab) { listView.tab = tabButton.dataset.friendsListTab; renderList(); }
            return;
        }
        const act = event.target.closest("[data-friends-list-act]");
        if (act && !act.disabled) {
            const row = rowById(act.dataset.personId);
            if (!row) return;
            listView.error = null;
            const result = act.dataset.friendsListAct === "follow-back" ? await followBack(row) : await answer(row);
            if (result?.message) { listView.error = result.message; renderList(); }
            return;
        }
        const open = event.target.closest("[data-friends-person]");
        if (open) {
            const row = rowById(open.dataset.friendsPerson);
            if (row) openProfile(row.person);
        }
    }

    /** "· Follow back": a request with a warning asks "Do you know them?" first, as Requests. */
    async function followBack(row) {
        const result = await flows.followBack(row.card, { confirmLabel: FOLLOWS_COPY.followBack });
        if (result?.ok && row.kind === "fan") store.dropFan(row.person.user_id);
        return result;
    }

    /** The row's one action, asked first: Remove (a follower), Remove friend, Unfollow, or cancel a request. */
    async function answer(row) {
        const person = row.person;
        if (row.kind === "waiting" || row.kind === "fan") {
            // "Remove {name}?" / "They won’t be told…" (FollowersCopy, the same words as Requests' Remove).
            const result = await flows.removeRequest(person);
            if (result?.ok) {
                if (row.kind === "fan") store.dropFan(person.user_id);
                store.noteFollowerGone();
            }
            return result;
        }
        if (row.kind === "friend") {
            const result = await flows.unfriend(person);
            if (result?.ok) store.noteFollowerGone();
            return result;
        }
        if (row.kind === "following") {
            const result = await flows.unfollow(person);
            if (result?.ok) store.dropFollowing(person.user_id);
            else if (result?.message) return { ...result, message: FOLLOWS_COPY.unfollowFailed };
            return result;
        }
        const result = await flows.cancelRequest(person);
        if (!result?.ok && result?.message) return { ...result, message: FOLLOWS_COPY.cancelFailed };
        return result;
    }

    async function loadMore() {
        if (listView.loadingMore) return;
        listView.loadingMore = true;
        renderList();
        try {
            // Fan adds before friends.
            if (listView.tab === "followers" && store.state.follows?.isPublic && store.state.follows.fansNext) await store.loadFans();
            else await store.loadMoreFriends();
        } catch (_) { listView.moreFailed = true; }
        listView.loadingMore = false;
        renderList();
    }

    /** The next page when the list's end scrolls into view (MyFollowsModel paging). */
    function observeSentinel() {
        listView.observer?.disconnect();
        const sentinel = list?.querySelector("[data-friends-list-sentinel]");
        if (!sentinel || typeof IntersectionObserver !== "function") return;
        listView.observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) void loadMore();
        }, { root: list, rootMargin: "200px" });
        listView.observer.observe(sentinel);
    }

    // MARK: - Shared

    function refresh() {
        if (isOpen(page)) render();
        if (isOpen(list)) renderList();
    }

    function closeAll({ leaving = false } = {}) {
        if (isOpen(list)) closeScreen(list, { leaving });
        if (!isOpen(page)) return;
        view.returnTo = leaving ? page.scrollTop : null;
        closeScreen(page, { leaving });
        if (leaving) closed({ left: true });
    }

    function reset() {
        clearDirectory();
        clearTimeout(view.lookupTimer);
        listView.observer?.disconnect();
        closeAll({ leaving: true });
        fans?.reset();
        view.observer?.disconnect();
        contactsSlot?.replaceChildren(); // the last account's
        Object.assign(view, { paging: null, moreFailed: false, allSuggestions: false, expanded: false, query: "", lookupKey: null, lookupState: null, lookupPerson: null, classmates: null, error: null, openingId: null, landing: null, returnTo: null });
        Object.assign(listView, { tab: "friends", query: "", error: null, moreFailed: false, loadingMore: false });
    }

    return {
        open, close, openList, refresh, closeAll, reset,
        setRequestSource(source) { requestSource = source; chatRequests = null; },
        get screen() { return page; },
        get listScreen() { return list; },
        get contactsSlot() { return ensurePage() && contactsSlot; },
        isOpen: () => isOpen(page) || isOpen(list),
    };
}
