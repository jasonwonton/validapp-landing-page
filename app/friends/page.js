// Friends and Add: the Friends page (FriendsView) and the friends list
// (MyFollowsScreen on Friends). Both are .detail-screen sections drawn from
// the shared store; a change anywhere redraws whichever is open.

import {
    COPY, displayName, isSearching, listFailureMessage, looksLikeUsername, matchesQuery, normalizeUsername, rowPill, sameId,
} from "./model.js";
import {
    emptyCardMarkup, friendsLinkRowMarkup, listContentMarkup, listFrameMarkup, noticesMarkup, pageFrameMarkup,
    requestsSectionMarkup, searchResultsMarkup, segmentsMarkup, sentSectionMarkup, spinnerMarkup, suggestionRowMarkup,
} from "./view.js";

const LOOKUP_DEBOUNCE_MS = 400;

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
export function createFriendsPages({ store, flows, faceURL, getUserId, getClassmates, openScreen, closeScreen, openProfile, leaveForChat, offerWave = (_, result) => result }) {
    let page = null;
    let list = null;
    const view = {
        segment: "friends",
        expanded: false,
        query: "",
        lookupTimer: null,
        lookupKey: null,
        lookupState: null, // "searching" | "found" | "notFound" | "failed"
        lookupPerson: null,
        classmates: null,
        error: null,
        openingId: null,
    };
    const listView = { query: "", error: null, moreFailed: false, loadingMore: false, observer: null };

    const faceOf = (person) => (person?.profile_picture_url ? faceURL(person.profile_picture_url) : null);
    const busyOf = (person) => store.isBusy(person.user_id);

    // MARK: - Friends page

    function ensurePage() {
        if (page) return page;
        page = makeScreen("friendsScreen", COPY.title);
        page.innerHTML = pageFrameMarkup();
        page.addEventListener("click", onPageClick);
        page.querySelector("[data-friends-search]").addEventListener("input", (event) => onSearch(event.target.value));
        return page;
    }

    /** Opens the page (Chats header, or Quick Add's See all on Suggested). */
    function open({ segment = "friends" } = {}) {
        ensurePage();
        view.segment = segment;
        view.expanded = false;
        view.error = null;
        setQuery("");
        page.querySelector("[data-friends-search]").value = "";
        render();
        openScreen(page);
        void store.loadPage().then(render);
    }

    function close() {
        if (isOpen(page)) closeScreen(page);
    }

    function setQuery(value) {
        view.query = value;
        clearTimeout(view.lookupTimer);
        view.lookupKey = null;
        view.lookupState = null;
        view.lookupPerson = null;
    }

    function onSearch(value) {
        setQuery(value);
        if (isSearching(value)) {
            void store.loadAllFriends();
            if (!view.classmates) void Promise.resolve(getClassmates()).then((people) => { view.classmates = people || []; render(); }).catch(() => { view.classmates = []; });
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
        if (action === "dismiss-error") { view.error = null; return render(); }
        if (action === "open-list") return openList();
        if (action === "see-all") { view.expanded = true; return render(); }
        if (action === "retry") { void store.loadPage().then(render); return render(); }
        const segment = event.target.closest("[data-friends-segment]")?.dataset.friendsSegment;
        if (segment) {
            if (segment !== view.segment) { view.segment = segment; render(); }
            return;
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
            if (person) openProfile(person);
        }
    }

    async function chat(person) {
        if (view.openingId) return;
        view.openingId = person.user_id;
        render();
        const result = await flows.chatRoom(person);
        view.openingId = null;
        if (result.ok) return leaveForChat(result.chatId);
        showResult(result);
        render();
    }

    function suggestionsEnabled() {
        return store.state.suggestions?.enabled === true;
    }

    function render() {
        if (!page) return;
        const segment = suggestionsEnabled() ? view.segment : "friends";
        page.querySelector("[data-friends-segments]").innerHTML = segmentsMarkup({ segment, showsSuggested: suggestionsEnabled() });
        page.querySelector("[data-friends-notices]").innerHTML = noticesMarkup({ limit: store.addLimitMessage(), error: view.error });
        const content = page.querySelector("[data-friends-content]");
        content.setAttribute("aria-busy", String(!store.state.requests && !store.state.requestsError));
        if (isSearching(view.query)) content.innerHTML = searchMarkup();
        else if (segment === "suggested") content.innerHTML = suggestedMarkup();
        else content.innerHTML = friendsMarkup();
    }

    function friendsMarkup() {
        const s = store.state;
        let html = requestsSectionMarkup({
            cards: store.incoming(), expanded: view.expanded, faceOf, busyOf, now: new Date(),
        });
        const friends = store.friendItems();
        if (!s.friends && !s.friendsError) html += spinnerMarkup();
        else if (s.friendsError && !friends.length) html += emptyCardMarkup({ icon: "person", title: COPY.loadFailed, retry: true });
        else if (!friends.length) html += emptyCardMarkup({ icon: "group", title: COPY.noFriends, detail: COPY.noFriendsDetail });
        else html += friendsLinkRowMarkup({ total: s.friends.total ?? friends.length, faces: friends.slice(0, 3).map((person) => ({ person, url: faceOf(person) })) });
        // Sent requests still waiting (a follow of a public account waits on no one).
        if (s.friends || s.friendsError) {
            const sent = store.outgoing().filter((person) => person.is_public !== true && store.relation(person.user_id) === "requested");
            html += sentSectionMarkup({ people: sent, faceOf });
        }
        return html;
    }

    function suggestedMarkup() {
        const s = store.state;
        if (!s.suggestions && !s.suggestionsError) return spinnerMarkup();
        // Followed (or friends now): the row leaves at once; it comes back if the request didn't go.
        const items = (s.suggestions?.items || []).filter((item) => !["requested", "added"].includes(store.relation(item.user_id)));
        if (!items.length) return emptyCardMarkup({ icon: "person-badge-plus", title: COPY.noSuggestions });
        const paused = Boolean(store.addLimitMessage());
        return items.map((suggestion) => {
            const relation = store.relation(suggestion.user_id) || "none";
            return suggestionRowMarkup(suggestion, {
                face: faceOf(suggestion),
                // Suggested never passes isPublic: always "Requested" (FriendsView.swift:653).
                pill: rowPill({ relation, showsFriendsLabel: true, addPaused: paused, name: displayName(suggestion) }),
                busy: store.isBusy(suggestion.user_id),
            });
        }).join("");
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
        for (const classmate of view.classmates || []) if (matchesQuery(classmate, query)) addPerson(classmate);
        if (view.lookupState === "found" && view.lookupPerson) addPerson(view.lookupPerson);
        const paused = Boolean(store.addLimitMessage());
        const loading = view.lookupState === "searching" || !view.classmates || (!store.state.friendsComplete && Boolean(store.state.friends?.nextCursor));
        return searchResultsMarkup({
            friends, people, loading, query,
            usernameNotFound: view.lookupState === "notFound" && looksLikeUsername(query) ? normalizeUsername(query) : null,
            faceOf, busyOf, openingId: view.openingId,
            pillOf: (person) => {
                const card = store.card(person.user_id);
                const relation = store.relation(person.user_id) || (store.isResolved(person.user_id) ? "none" : null);
                return rowPill({ relation, canAdd: card?.can_add !== false && person.can_add !== false, isPublic: store.isPublic(person.user_id), addPaused: paused, name: displayName(person) });
            },
        });
    }

    // MARK: - Friends list

    function ensureList() {
        if (list) return list;
        list = makeScreen("friendsListScreen", COPY.title);
        list.innerHTML = listFrameMarkup();
        list.addEventListener("click", onListClick);
        list.querySelector("[data-friends-list-search]").addEventListener("input", (event) => {
            listView.query = event.target.value;
            if (isSearching(listView.query)) void store.loadAllFriends();
            renderList();
        });
        return list;
    }

    function openList() {
        ensureList();
        listView.query = "";
        listView.error = null;
        listView.moreFailed = false;
        list.querySelector("[data-friends-list-search]").value = "";
        renderList();
        openScreen(list);
        if (!store.state.friends) void store.loadFriends();
    }

    function closeList() {
        if (isOpen(list)) closeScreen(list);
    }

    async function onListClick(event) {
        const action = event.target.closest("[data-friends-list-action]")?.dataset.friendsListAction;
        if (action === "close") return closeList();
        if (action === "retry") { void store.loadFriends(); return renderList(); }
        if (action === "more") { listView.moreFailed = false; return loadMore(); }
        if (event.target.closest("[data-friends-action='dismiss-error']")) { listView.error = null; return renderList(); }
        const unfriend = event.target.closest("[data-friends-list-act='unfriend']");
        if (unfriend) {
            const person = store.friendItems().find((item) => sameId(item.user_id, unfriend.dataset.personId));
            if (!person) return;
            listView.error = null;
            const result = await flows.unfriend(person);
            if (result?.message) { listView.error = result.message; renderList(); }
            return;
        }
        const open = event.target.closest("[data-friends-person]");
        if (open) {
            const person = store.friendItems().find((item) => sameId(item.user_id, open.dataset.friendsPerson));
            if (person) openProfile(person);
        }
    }

    async function loadMore() {
        if (listView.loadingMore) return;
        listView.loadingMore = true;
        renderList();
        try { await store.loadMoreFriends(); } catch (_) { listView.moreFailed = true; }
        listView.loadingMore = false;
        renderList();
    }

    function renderList() {
        if (!list) return;
        const s = store.state;
        const phase = !s.friends ? (s.friendsError ? "failed" : "loading") : "loaded";
        const friends = store.friendItems().filter((friend) => matchesQuery(friend, listView.query));
        list.querySelector("[data-friends-list-notices]").innerHTML = noticesMarkup({ limit: null, error: listView.error });
        list.querySelector("[data-friends-list-content]").innerHTML = listContentMarkup({
            phase, friends, query: isSearching(listView.query) ? listView.query.trim() : "", faceOf, busyOf,
            hasMore: Boolean(s.friends?.nextCursor), moreFailed: listView.moreFailed, loadingMore: listView.loadingMore,
        });
        observeSentinel();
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
        if (isOpen(page)) closeScreen(page, { leaving });
    }

    function reset() {
        clearTimeout(view.lookupTimer);
        listView.observer?.disconnect();
        closeAll({ leaving: true });
        Object.assign(view, { segment: "friends", expanded: false, query: "", lookupKey: null, lookupState: null, lookupPerson: null, classmates: null, error: null, openingId: null });
        Object.assign(listView, { query: "", error: null, moreFailed: false, loadingMore: false });
    }

    return {
        open, close, openList, refresh, closeAll, reset,
        get screen() { return page; },
        get listScreen() { return list; },
        isOpen: () => isOpen(page) || isOpen(list),
    };
}
