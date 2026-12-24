// Friends and Add: one account's people state and every action on it, so the
// header count, the Friends page, the friends list, Quick Add and the profile
// button always agree (iOS AddPeopleModel + FriendsModel + the
// friendshipDidChange notification). Surfaces listen for "change".
//
// Optimistic updates and their rollbacks follow iOS (research 2d "Actions").

import * as API from "./api.js";
import { COPY, QUICK_ADD, asksBeforeAdding, failureMessage, resetsAtOf, sameId } from "./model.js";

const REQUESTS_MAX_AGE_MS = 60_000;
const GRAPH_MAX_AGE_MS = 10 * 60_000; // FriendGraphCache.ttl
const GRAPH_PAGES = 4;
const FRIENDS_PAGE = 100;
const FRIENDS_SEARCH_PAGE = 500;
const FRIENDS_MAX_PAGES = 40;

function freshState() {
    return {
        userId: null,
        requests: null, // { can_add_people, incoming[], outgoing[] }
        requestsAt: 0,
        requestsError: null,
        friends: null, // { items[], total, nextCursor }
        friendsError: null,
        friendsComplete: false,
        suggestions: null, // { enabled, items[] }
        suggestionsError: null,
        quickAddPool: null,
        quickAddAt: 0,
        addLimitResetsAt: null,
        addsRemaining: null,
        // Per person: the server's lookup card (or { notFound: true } / { failed: true }).
        cards: new Map(),
        // Per person: what this session's own actions made the relation.
        relations: new Map(),
        chatIds: new Map(),
        busy: new Set(),
        // Blocked or reported here: kept out of every list this session shows (search's classmates too).
        forgotten: new Set(),
        // Followers | Following (MyFollowsModel): whether the account posts to Everyone and its
        // Followers; the public accounts it follows; a public account's fan adds, a page at a time.
        follows: null, // { isPublic, followersTotal, publicFollowing[], fans[], fansNext, fansComplete }
        followsError: null,
    };
}

/**
 * @param {object} options
 * @param {Function} options.request the feature request (app/feature-request.js)
 * @param {() => string|null} options.getUserId
 * @param {(error: unknown, fallback: string) => string} options.userMessage
 */
export function createFriendsStore({ request, getUserId, userMessage, now = () => new Date() }) {
    let state = freshState();
    let generation = 0;
    let graphRead = null;
    // A fresh read replaces the whole list. Rollbacks only apply to the
    // version the user acted on, including pages appended to that version.
    let rosterRead = 0, suggestionsRead = 0, poolRead = 0;
    const events = new EventTarget();
    const tasks = { requests: null, friends: null, allFriends: null, suggestions: null };
    let limitTimer = null;

    /** `changed`: who the account's friends are may have changed. */
    const emit = (detail = {}) => {
        if (detail.changed) graphRead = null;
        events.dispatchEvent(new CustomEvent("change", { detail }));
    };
    const viewer = () => {
        const id = getUserId();
        if (!id) return null;
        if (!sameId(state.userId, id)) {
            reset();
            state.userId = id;
        }
        return id;
    };
    const alive = (userId, epoch) => epoch === generation && sameId(getUserId(), userId);

    // MARK: - Reading

    const incoming = () => state.requests?.incoming || [];
    const outgoing = () => state.requests?.outgoing || [];
    const friendItems = () => state.friends?.items || [];

    // A report or block can finish while a list is still in flight.
    function visiblePeople(items, previous = []) {
        const seen = new Set(previous.map(person => String(person.user_id).toLowerCase()));
        return (Array.isArray(items) ? items : []).filter(person => {
            const id = String(person?.user_id || "").toLowerCase();
            if (!id || state.forgotten.has(id) || seen.has(id)) return false;
            seen.add(id);
            return true;
        });
    }
    const find = (list, personId) => list.find((person) => sameId(person.user_id, personId));

    /** The server's own "can add people" (false: under 13, or a parent's switch); true until it says otherwise. */
    const canAddPeople = () => state.requests?.can_add_people !== false;

    /**
     * What the viewer is to them: from this session's actions, the lists,
     * then the lookup card; null when nothing says (never guessed).
     */
    function relation(personId) {
        const id = String(personId).toLowerCase();
        if (sameId(personId, state.userId)) return "self";
        if (state.relations.has(id)) return state.relations.get(id);
        if (find(incoming(), personId)) return "added_you";
        if (find(outgoing(), personId)) return "requested";
        if (find(friendItems(), personId)) return "added";
        const card = state.cards.get(id);
        if (card && !card.notFound && !card.failed && card.relation) return card.relation;
        return null;
    }

    /** Whether "none" is known: the lists are complete and say nothing, or a lookup answered. */
    function isResolved(personId) {
        const known = relation(personId);
        if (known) return true;
        const card = state.cards.get(String(personId).toLowerCase());
        if (card) return true;
        return Boolean(state.requests) && state.friendsComplete;
    }

    function card(personId) {
        return state.cards.get(String(personId).toLowerCase()) || null;
    }

    /** Whether it is a public account (an outgoing request's or a lookup's `is_public`). */
    function isPublic(personId) {
        const sent = find(outgoing(), personId);
        if (typeof sent?.is_public === "boolean") return sent.is_public;
        const looked = card(personId);
        return looked?.is_public === true;
    }

    function chatId(personId) {
        const id = String(personId).toLowerCase();
        return state.chatIds.get(id) || find(friendItems(), personId)?.chat_id || card(personId)?.chat_id || null;
    }

    const isBusy = (personId) => state.busy.has(String(personId).toLowerCase());

    function addLimitMessage() {
        if (!state.addLimitResetsAt) return null;
        if (new Date(state.addLimitResetsAt) <= now()) {
            state.addLimitResetsAt = null;
            return null;
        }
        return failureMessage({ detail: { code: "people_daily_limit", resets_at: state.addLimitResetsAt } }, { now: now() });
    }

    function noteAddLimit(resetsAt) {
        clearTimeout(limitTimer);
        if (!resetsAt || new Date(resetsAt) <= now()) {
            state.addLimitResetsAt = null;
            return;
        }
        state.addLimitResetsAt = resetsAt;
        const wait = Math.min(2_147_000_000, new Date(resetsAt).getTime() - now().getTime() + 1_000);
        limitTimer = setTimeout(() => {
            state.addLimitResetsAt = null;
            void loadAddQuota();
            emit({ kind: "limit" });
        }, wait);
        // Never keeps a process (node tests) alive.
        limitTimer?.unref?.();
    }

    // MARK: - Loading

    /** Incoming and outgoing requests; unforced reads coalesce to one a minute (iOS). */
    async function loadRequests({ force = false } = {}) {
        const userId = viewer();
        if (!userId) return null;
        if (!force && state.requests && now().getTime() - state.requestsAt < REQUESTS_MAX_AGE_MS) return state.requests;
        if (tasks.requests) return tasks.requests;
        const epoch = generation;
        tasks.requests = API.getRequests(request, userId)
            .then((answer) => {
                if (!alive(userId, epoch)) return null;
                const waited = [...incoming(), ...outgoing()];
                state.requests = {
                    can_add_people: answer?.can_add_people !== false,
                    outgoingKnown: Array.isArray(answer?.outgoing) && answer.outgoing.every(person => person?.user_id),
                    incoming: visiblePeople(answer?.incoming),
                    outgoing: visiblePeople(answer?.outgoing),
                    // A public account's fan adds (Followers reads them when there are any).
                    fan_count: Math.max(0, Number(answer?.fan_count || 0)),
                    fans_while_public: answer?.fans_while_public === true,
                };
                state.requestsAt = now().getTime();
                state.requestsError = null;
                // The lists are the server's answer now: this session's
                // relations for people they name are settled.
                for (const person of [...state.requests.incoming, ...state.requests.outgoing]) {
                    state.relations.delete(String(person.user_id).toLowerCase());
                }
                // Gone from both lists with no answer here: maybe a friend now
                // (accepted elsewhere), which a graph read before that can't say.
                const answered = waited.filter((person) => !relation(person.user_id)).map((person) => person.user_id);
                emit({ kind: "requests", answered, changed: answered.length > 0 });
                return state.requests;
            })
            .catch((error) => {
                if (alive(userId, epoch)) {
                    state.requestsError = failureMessage(error, { action: "load", fallbackMessage: userMessage });
                    emit({ kind: "requests" });
                }
                return null;
            })
            .finally(() => { if (epoch === generation) tasks.requests = null; });
        return tasks.requests;
    }

    /** The first friends page (100, newest first). */
    async function loadFriends() {
        const userId = viewer();
        if (!userId) return null;
        if (tasks.friends) return tasks.friends;
        const epoch = generation;
        tasks.friends = API.getFriends(request, userId, { limit: FRIENDS_PAGE })
            .then((answer) => {
                if (!alive(userId, epoch)) return null;
                rosterRead++;
                const items = visiblePeople(answer?.friends);
                state.friends = { items, total: Number.isFinite(answer?.total) ? answer.total : items.length, nextCursor: answer?.next_cursor || null };
                state.friendsComplete = !state.friends.nextCursor;
                state.friendsError = null;
                for (const person of items) state.relations.delete(String(person.user_id).toLowerCase());
                emit({ kind: "friends" });
                return state.friends;
            })
            .catch(() => {
                if (alive(userId, epoch)) {
                    state.friendsError = "load";
                    emit({ kind: "friends" });
                }
                return null;
            })
            .finally(() => { if (epoch === generation) tasks.friends = null; });
        return tasks.friends;
    }

    /** The next page (the friends list's paging); throws on failure. */
    async function loadMoreFriends() {
        const userId = viewer();
        const cursor = state.friends?.nextCursor;
        if (!userId || !cursor) return;
        const epoch = generation;
        const answer = await API.getFriends(request, userId, { limit: FRIENDS_PAGE, cursor });
        if (!alive(userId, epoch) || state.friends?.nextCursor !== cursor) return;
        mergeFriendsPage(answer);
        emit({ kind: "friends" });
    }

    function mergeFriendsPage(answer) {
        const fresh = visiblePeople(answer?.friends, friendItems());
        state.friends = {
            items: [...friendItems(), ...fresh],
            total: Number.isFinite(answer?.total) ? answer.total : (state.friends?.total ?? 0),
            nextCursor: answer?.next_cursor === state.friends.nextCursor ? null : answer?.next_cursor || null,
        };
        state.friendsComplete = !state.friends.nextCursor;
    }

    /** Every page (search, and a relation the viewer can't look up): 500 a page, at most 40 pages. */
    async function loadAllFriends() {
        const userId = viewer();
        if (!userId) return;
        if (!state.friends) await loadFriends();
        if (state.friendsComplete || !state.friends) return;
        if (tasks.allFriends) return tasks.allFriends;
        const epoch = generation;
        tasks.allFriends = (async () => {
            for (let page = 0; page < FRIENDS_MAX_PAGES && state.friends?.nextCursor; page++) {
                const cursor = state.friends.nextCursor;
                const answer = await API.getFriends(request, userId, { limit: FRIENDS_SEARCH_PAGE, cursor });
                if (!alive(userId, epoch)) return;
                if (state.friends?.nextCursor === cursor) mergeFriendsPage(answer);
                emit({ kind: "friends" });
            }
        })().catch(() => null).finally(() => { if (epoch === generation) tasks.allFriends = null; });
        return tasks.allFriends;
    }

    /**
     * Who the account's friends are, all at once (iOS FriendGraphCache): one
     * bounded read shared by every list with Add (rows.js) and the group
     * chip, kept ten minutes, dropped when a friendship changes (a request
     * sent or cancelled leaves the friends as they were). `complete` is false
     * past the pages it goes through: someone it doesn't name may still be a
     * friend. Null when it, or the requests beside it, can't be read.
     */
    async function friendGraph() {
        const userId = viewer(), epoch = generation;
        if (!userId) return null;
        const pending = await loadRequests();
        if (!alive(userId, epoch) || !pending?.outgoingKnown) return null;
        const at = now().getTime();
        if (graphRead && at - graphRead.at < GRAPH_MAX_AGE_MS) return graphRead.promise;
        const read = { at };
        graphRead = read;
        read.promise = (async () => {
            const ids = new Set();
            let cursor = null;
            for (let page = 0; page < GRAPH_PAGES; page++) {
                const data = await API.getFriends(request, userId, { limit: FRIENDS_SEARCH_PAGE, cursor });
                if (graphRead !== read || !alive(userId, epoch) || !Array.isArray(data?.friends) || data.friends.some(p => !p?.user_id)) return null;
                for (const person of data.friends) ids.add(person.user_id);
                if (data.next_cursor == null) return data.total === ids.size ? { ids, complete: true } : null;
                if (!data.next_cursor || cursor === data.next_cursor) return null;
                cursor = data.next_cursor;
            }
            return { ids, complete: false };
        })().catch(() => null);
        const graph = await read.promise;
        if (!graph && graphRead === read) graphRead = null;
        return graph;
    }

    /** GroupAddFriendsModel only offers a batch after a complete graph. */
    async function groupKnown() {
        const graph = await friendGraph();
        return graph?.complete ? graph.ids : null;
    }

    async function addGroupFriends(chatId, members) {
        const userId = viewer(), epoch = generation;
        if (!userId) return null;
        const people = new Map(members.map(person => [person.user_id, person]));
        const ids = [...people.keys()];
        if (ids.some(id => isBusy(id) || ["added", "requested", "self"].includes(relation(id)))) return null;
        const keys = ids.map(id => id.toLowerCase());
        for (const key of keys) state.busy.add(key);
        try {
            const answer = await API.addGroupFriends(request, userId, chatId, ids);
            if (!alive(userId, epoch)) return null;
            if (!Array.isArray(answer?.results)) throw new TypeError("Invalid group response");
            const results = answer.results.filter(item => people.has(item?.user_id) && !state.forgotten.has(item.user_id.toLowerCase()));
            for (const { user_id, status, chat_id } of results) {
                const person = people.get(user_id);
                if (status === "accepted" || status === "friends") markFriends(person, chat_id);
                if (status === "requested" && !find(outgoing(), user_id)) {
                    state.requests.outgoing.unshift({ ...person, source: "group", source_chat_id: chatId, chat_id });
                    if (chat_id) state.chatIds.set(user_id.toLowerCase(), chat_id);
                    state.relations.delete(user_id.toLowerCase());
                }
            }
            if (results.some(item => ["accepted", "friends", "requested"].includes(item.status))) {
                emit({ kind: "relation", personId: null, changed: true });
                // Replace provisional room cards with full People cards and authoritative totals.
                void loadRequests({ force: true });
                if (results.some(item => ["accepted", "friends"].includes(item.status))) void loadFriends();
            }
            return results;
        } finally {
            if (alive(userId, epoch)) {
                for (const key of keys) state.busy.delete(key);
                emit({ kind: "busy" });
            }
        }
    }

    async function loadSuggestions() {
        const userId = viewer();
        if (!userId) return null;
        if (tasks.suggestions) return tasks.suggestions;
        const epoch = generation;
        tasks.suggestions = API.getSuggestions(request, userId)
            .then((answer) => {
                if (!alive(userId, epoch)) return null;
                suggestionsRead++;
                state.suggestions = { enabled: answer?.enabled === true, items: visiblePeople(answer?.suggestions) };
                state.suggestionsError = null;
                emit({ kind: "suggestions" });
                return state.suggestions;
            })
            .catch(() => {
                if (alive(userId, epoch)) {
                    state.suggestionsError = "load";
                    emit({ kind: "suggestions" });
                }
                return null;
            })
            .finally(() => { if (epoch === generation) tasks.suggestions = null; });
        return tasks.suggestions;
    }

    /** "People you know on Valid" after sign-up; nobody when it is off or can't be read. */
    async function mutualContacts() {
        const userId = viewer(), epoch = generation;
        const answer = userId && await API.getMutualContacts(request, userId).catch(() => null);
        return answer?.enabled === true && alive(userId, epoch) ? visiblePeople(answer.people) : [];
    }

    /** Quick Add's pool: at most every 10 minutes unless forced (QuickAddModel). */
    async function loadQuickAdd({ force = false } = {}) {
        const userId = viewer();
        if (!userId) return null;
        if (!force && state.quickAddPool && now().getTime() - state.quickAddAt < QUICK_ADD.refreshMs) return state.quickAddPool;
        const answer = await loadSuggestions();
        if (!answer || !alive(userId, generation)) return state.quickAddPool;
        poolRead++;
        state.quickAddPool = answer.enabled ? answer.items.slice(0, QUICK_ADD.poolLimit) : [];
        state.quickAddAt = now().getTime();
        emit({ kind: "quickAdd" });
        return state.quickAddPool;
    }

    /** Today's adds (13+ only): a cap already reached greys Add out. */
    async function loadAddQuota() {
        const userId = viewer();
        if (!userId || !canAddPeople()) return;
        const epoch = generation;
        try {
            const quota = await API.getAddQuota(request, userId);
            if (!alive(userId, epoch)) return;
            state.addsRemaining = quota?.remaining_today ?? null;
            if (Number(quota?.remaining_today) > 0) noteAddLimit(null);
            else if (quota?.resets_at) noteAddLimit(quota.resets_at);
            emit({ kind: "limit" });
        } catch (_) { /* A failure leaves what is known. */ }
    }

    /**
     * Followers | Following (MyFollowsModel.load): the adds waiting (Requests),
     * the first page of friends, the public accounts followed, whether the
     * account is public (with its Followers), then its fan adds if any.
     */
    async function loadFollows({ force = false } = {}) {
        const userId = viewer();
        if (!userId) return;
        const epoch = generation;
        const read = async (call) => { try { return { ok: true, value: await call() }; } catch (error) { return { ok: false, error }; } };
        const [, , audience, following] = await Promise.all([
            loadRequests({ force }),
            force || !state.friends ? loadFriends().catch(() => null) : null,
            read(() => API.getFollowers(request, userId)),
            read(() => API.getFollowing(request, userId)),
        ]);
        if (!alive(userId, epoch)) return;
        const isPublic = audience.ok ? audience.value?.public === true : false;
        state.follows = {
            isPublic,
            // A public account's Followers (the server's); any other's Followers are its friends.
            followersTotal: audience.ok && isPublic ? Number(audience.value.total) : null,
            // An older server without the list: adds read Requested, as before.
            publicFollowing: following.ok ? following.value?.following || [] : [],
            fans: [], fansNext: null, fansComplete: true,
        };
        state.followsError = state.friends ? null : (audience.ok ? null : audience.error);
        if (isPublic && Number(state.requests?.fan_count || 0) > 0) await loadFans({ replacing: true });
        emit({ kind: "follows" });
    }

    /** A public account's fan adds, newest first, a page at a time. */
    async function loadFans({ replacing = false } = {}) {
        const userId = viewer();
        const follows = state.follows;
        if (!userId || !follows || (!replacing && !follows.fansNext)) return;
        const epoch = generation;
        try {
            const page = await API.getFans(request, userId, { before: replacing ? null : follows.fansNext });
            if (!alive(userId, epoch) || state.follows !== follows) return;
            const seen = new Set(follows.fans.map((card) => String(card.user_id).toLowerCase()));
            const fans = replacing ? page?.fans || [] : [...follows.fans, ...(page?.fans || []).filter((card) => !seen.has(String(card.user_id).toLowerCase()))];
            const next = page?.next_before && page.next_before !== follows.fansNext ? page.next_before : null;
            state.follows = { ...follows, fans, fansNext: next, fansComplete: !next };
        } catch (error) {
            // The first page: without fans the friends still show; the next open reads them again.
            if (replacing) {
                if (state.follows === follows) state.follows = { ...follows, fans: [], fansNext: null, fansComplete: true };
                emit({ kind: "follows" });
                return;
            }
            // A later page: the list says so and waits for Try again (never asked again on its own).
            throw error;
        }
        emit({ kind: "follows" });
    }

    /** A page of new followers for Requests' own list (PeopleFansView), apart from Followers' pages above. */
    async function fansPage(before = null) {
        const userId = viewer(), epoch = generation;
        const answer = await API.getFans(request, userId, { before });
        return alive(userId, epoch) ? { fans: visiblePeople(answer?.fans), next: answer?.next_before || null } : null;
    }

    function setFanCount(count) {
        if (!state.requests) return;
        state.requests = { ...state.requests, fan_count: Math.max(0, count) };
        emit({ kind: "requests" });
    }

    /** One new follower answered: one fewer in Requests' grouped line. */
    const answeredFan = () => setFanCount((state.requests?.fan_count || 0) - 1);

    /** Remove all, batch after batch (AddPeopleModel.ignoreAllFans). False when a batch failed. */
    async function ignoreAllFans() {
        const userId = viewer(), epoch = generation;
        for (let batch = 0; batch < 1000; batch++) {
            let answer;
            try { answer = await API.ignoreFans(request, userId); } catch (_) { return false; }
            if (!alive(userId, epoch)) return false;
            setFanCount(Number(answer?.remaining || 0));
            if (!answer?.remaining || !answer.ignored) return true;
        }
        return false;
    }

    /** A fan answered (followed back or removed): off the fans list. */
    function dropFan(personId) {
        if (!state.follows) return;
        state.follows = { ...state.follows, fans: state.follows.fans.filter((card) => !sameId(card.user_id, personId)) };
        emit({ kind: "follows" });
    }

    /** A follower removed here (an add ignored, a friend removed): the public account's Followers less one. */
    function noteFollowerGone() {
        const follows = state.follows;
        if (!follows || !Number.isFinite(follows.followersTotal)) return;
        state.follows = { ...follows, followersTotal: Math.max(0, follows.followersTotal - 1) };
        emit({ kind: "follows" });
    }

    /** Unfollowed: off the public accounts followed. */
    function dropFollowing(personId) {
        if (!state.follows) return;
        state.follows = { ...state.follows, publicFollowing: state.follows.publicFollowing.filter((card) => !sameId(card.user_id, personId)) };
        emit({ kind: "follows" });
    }

    /** The Friends page's first load, in parallel (FriendsModel.load). */
    async function loadPage() {
        const userId = viewer();
        if (!userId) return;
        await loadRequests({ force: true });
        await Promise.all([loadFriends(), loadSuggestions(), canAddPeople() ? loadAddQuota() : null]);
    }

    /**
     * Their card by username (13+ only): the relation, can_add, the block
     * flag and whether Add asks first. Null when not allowed or not found.
     */
    async function lookup(username, { personId = null } = {}) {
        const userId = viewer();
        if (!userId || !canAddPeople() || !username) return null;
        const epoch = generation;
        try {
            const found = await API.lookupUsername(request, userId, username);
            if (!alive(userId, epoch)) return null;
            if (found?.user_id) state.cards.set(String(found.user_id).toLowerCase(), found);
            if (found?.user_id && found.chat_id) state.chatIds.set(String(found.user_id).toLowerCase(), found.chat_id);
            // The username now names someone else (or an opaque token): never
            // file their relation or room under this person; an unread card.
            if (personId && !sameId(found?.user_id, personId)) state.cards.set(String(personId).toLowerCase(), { failed: true });
            emit({ kind: "card" });
            return found;
        } catch (error) {
            if (!alive(userId, epoch)) return null;
            if (error?.status === 403) state.requests = { ...(state.requests || { incoming: [], outgoing: [] }), can_add_people: false };
            if (personId) state.cards.set(String(personId).toLowerCase(), error?.status === 404 ? { notFound: true } : { failed: true });
            emit({ kind: "card" });
            throw error;
        }
    }

    /**
     * Their card before Add on a list (AddPeopleModel.loadCardFindingUsername):
     * read once, `findUsername` saying the username where the list doesn't.
     * Never throws: with the card unread, Add asks "Do you know them?" first.
     */
    async function readCard(person, findUsername) {
        const userId = viewer(), epoch = generation;
        const looked = card(person.user_id);
        if (!userId || !canAddPeople() || (looked && !looked.failed && !looked.notFound)) return;
        try {
            const username = person.username || await findUsername(person.user_id);
            if (!alive(userId, epoch)) return;
            if (!username) throw new Error("No username");
            await lookup(username, { personId: person.user_id });
        } catch (_) {
            const id = String(person.user_id).toLowerCase();
            if (alive(userId, epoch) && !state.cards.has(id)) state.cards.set(id, { failed: true });
        }
    }

    /**
     * An add link opened here (AddLinkProfileModel.load): the person's card,
     * kept like a lookup's. Throws the server's error (404
     * add_link_not_found, 403 people_adding_unavailable, 429).
     */
    async function resolveLink(username) {
        const userId = viewer();
        if (!userId) return null;
        const epoch = generation;
        const found = await API.resolveAddLink(request, userId, username);
        if (!alive(userId, epoch) || !found?.user_id) return null;
        const id = String(found.user_id).toLowerCase();
        state.cards.set(id, found);
        if (found.chat_id) state.chatIds.set(id, found.chat_id);
        emit({ kind: "card" });
        return found;
    }

    /** The account's own add link (GET makes it the first time); `enabled` given: PUT. */
    async function myLink({ enabled } = {}) {
        const userId = viewer();
        if (!userId) return null;
        const epoch = generation;
        const info = typeof enabled === "boolean"
            ? await API.setAddLinkEnabled(request, userId, enabled)
            : await API.getAddLink(request, userId);
        return alive(userId, epoch) ? info : null;
    }

    // MARK: - Actions

    function begin(personId) {
        const id = String(personId).toLowerCase();
        if (state.busy.has(id)) return null;
        state.busy.add(id);
        emit({ kind: "busy", personId });
        return id;
    }

    function end(id) {
        state.busy.delete(id);
        emit({ kind: "busy", personId: id });
    }

    const message = (error, action) => failureMessage(error, { action, canAddPeople: canAddPeople(), now: now(), fallbackMessage: userMessage });

    /** Whether Add asks "Do you know them?" first (a suggestion carries its own answer). */
    function asksBefore(person) {
        const looked = card(person.user_id);
        return asksBeforeAdding({
            server: typeof person.asks_before_adding === "boolean" ? person.asks_before_adding : looked?.asks_before_adding ?? null,
            connection: person.connection || looked?.connection || (typeof person.known_outside_school === "boolean" ? { known_outside_school: person.known_outside_school } : null),
            // Any lookup error, a 404 too, leaves the card unread: Add asks (AddPeopleModel.swift:172-177).
            readFailed: Boolean(looked?.failed || looked?.notFound),
        });
    }

    /**
     * Follow / Add: Requested at once; a crossed request comes back friends.
     * Resolves { ok, message }.
     */
    async function add(person, { source = null } = {}) {
        const userId = viewer();
        if (!userId) return { ok: false };
        if (relation(person.user_id) && relation(person.user_id) !== "none") return { ok: false };
        const limit = addLimitMessage();
        if (limit) {
            emit({ kind: "limit" });
            return { ok: false, message: limit };
        }
        const id = begin(person.user_id);
        if (!id) return { ok: false };
        const epoch = generation;
        state.relations.set(id, "requested");
        emit({ kind: "relation", personId: person.user_id });
        try {
            const outcome = await API.sendRequest(request, userId, person.user_id, { source });
            if (!alive(userId, epoch)) return { ok: false };
            if (outcome?.relation === "added") {
                markFriends(person, outcome.chat_id);
            } else if (outcome?.relation === "requested") {
                markRequested(person, outcome);
            } else {
                // Nothing was asked: never "Requested".
                state.relations.set(id, "none");
                emit({ kind: "relation", personId: person.user_id });
                return { ok: false, message: COPY.requestNotSent };
            }
            emit({ kind: "relation", personId: person.user_id, changed: outcome.relation === "added" });
            return { ok: true, relation: outcome.relation, outcome };
        } catch (error) {
            if (!alive(userId, epoch)) return { ok: false };
            state.relations.set(id, "none");
            const failure = message(error, "add");
            if (error?.detail?.code === "people_daily_limit") noteAddLimit(resetsAtOf(error));
            if (error?.detail?.code === "people_adding_unavailable" && state.requests) state.requests.can_add_people = false;
            emit({ kind: "relation", personId: person.user_id });
            return { ok: false, message: failure };
        } finally {
            end(id);
        }
    }

    function markRequested(person, outcome) {
        const id = String(person.user_id).toLowerCase();
        state.relations.set(id, "requested");
        if (!find(outgoing(), person.user_id)) {
            state.requests ||= { can_add_people: true, incoming: [], outgoing: [] };
            state.requests.outgoing = [{ ...person, is_public: outcome.relationship === "following", chat_id: outcome.chat_id || null }, ...outgoing()];
        }
        state.relations.delete(id);
        if (outcome.chat_id) state.chatIds.set(id, outcome.chat_id);
    }

    // The chat endpoint already wrote the relationship. Apply the same local
    // update as an Add without issuing another request or showing Wave.
    function noteChatSend(person, outcome) {
        const id = String(person.user_id).toLowerCase();
        if (!sameId(state.userId, getUserId()) || state.forgotten.has(id) || state.busy.has(id)) return;
        if (outcome.relation === "added") markFriends(person, outcome.chat_id);
        else if (outcome.relation === "requested" && relation(id) !== "added") markRequested(person, outcome);
        else return;
        emit({ kind: "relation", personId: person.user_id, changed: true });
    }

    function requestFromChat(userId, personId) {
        if (!sameId(userId, getUserId()) || !sameId(userId, state.userId) || !canAddPeople()) return null;
        return API.sendRequest(request, userId, personId);
    }

    function markFriends(person, roomId) {
        const id = String(person.user_id).toLowerCase();
        if (state.requests) {
            state.requests.incoming = incoming().filter((item) => !sameId(item.user_id, person.user_id));
            state.requests.outgoing = outgoing().filter((item) => !sameId(item.user_id, person.user_id));
        }
        state.friends ||= { items: [], total: 0, nextCursor: null };
        if (!find(friendItems(), person.user_id)) {
            const friend = { ...person, chat_id: roomId || person.chat_id || null, since: now().toISOString() };
            state.friends = { ...state.friends, items: [friend, ...friendItems()], total: (state.friends.total || 0) + 1 };
        }
        state.relations.delete(id);
        if (roomId) state.chatIds.set(id, roomId);
        const looked = state.cards.get(id);
        if (looked && !looked.notFound && !looked.failed) state.cards.set(id, { ...looked, relation: "added", relationship: "friends", chat_id: roomId || looked.chat_id });
    }

    // A confirmed chat invitation answer already performed the write. Settle
    // only the corresponding pending card, never a newer request from them.
    function noteRequestAnswer(chat, accepted) {
        if (!sameId(state.userId, getUserId())) return;
        const person = incoming().find(row => row.user_id === chat.owner_user_id && row.chat_id === chat.id);
        if (!person) return;
        if (accepted) markFriends(person, chat.id);
        else {
            state.requests.incoming = incoming().filter(item => item !== person);
            state.relations.set(String(person.user_id).toLowerCase(), "none");
        }
        emit({ kind: "relation", personId: person.user_id, changed: true });
    }

    /** Follow back / Add back: the friend goes to the top, with no re-read. */
    async function accept(person) {
        const userId = viewer();
        if (!userId) return { ok: false };
        const id = begin(person.user_id);
        if (!id) return { ok: false };
        const epoch = generation;
        try {
            const outcome = await API.acceptRequest(request, userId, person.user_id);
            if (!alive(userId, epoch)) return { ok: false };
            markFriends(person, outcome?.chat_id);
            emit({ kind: "relation", personId: person.user_id, changed: true });
            return { ok: true };
        } catch (error) {
            if (!alive(userId, epoch)) return { ok: false };
            if (error?.status === 404 && (!error?.detail?.code || error.detail.code === "people_not_found")) {
                // The request is gone (withdrawn, or they can't be added now).
                if (state.requests) state.requests.incoming = incoming().filter((item) => !sameId(item.user_id, person.user_id));
                state.relations.set(id, "none");
                emit({ kind: "relation", personId: person.user_id, changed: true });
                return { ok: true, gone: true };
            }
            return { ok: false, message: message(error, "accept") };
        } finally {
            end(id);
        }
    }

    /** Remove on a request (Ignore): the row goes at once; they aren't told. */
    async function ignore(person) {
        const userId = viewer();
        if (!userId) return { ok: false };
        const id = begin(person.user_id);
        if (!id) return { ok: false };
        const epoch = generation;
        const previous = incoming();
        if (state.requests) state.requests.incoming = previous.filter((item) => !sameId(item.user_id, person.user_id));
        state.relations.set(id, "none");
        emit({ kind: "relation", personId: person.user_id });
        try {
            await API.ignoreRequest(request, userId, person.user_id);
            if (alive(userId, epoch)) emit({ kind: "relation", personId: person.user_id });
            return { ok: true };
        } catch (error) {
            if (!alive(userId, epoch)) return { ok: false };
            if (error?.status === 404) return { ok: true };
            if (state.requests) state.requests.incoming = previous;
            state.relations.delete(id);
            emit({ kind: "relation", personId: person.user_id });
            return { ok: false, message: message(error, "ignore") };
        } finally {
            end(id);
        }
    }

    /** Requested (or Following), tapped: cancel. */
    async function cancel(person) {
        const userId = viewer();
        if (!userId) return { ok: false };
        const id = begin(person.user_id);
        if (!id) return { ok: false };
        const epoch = generation;
        const previous = outgoing();
        if (state.requests) state.requests.outgoing = previous.filter((item) => !sameId(item.user_id, person.user_id));
        state.relations.set(id, "none");
        emit({ kind: "relation", personId: person.user_id });
        try {
            await API.cancelRequest(request, userId, person.user_id);
            if (!alive(userId, epoch)) return { ok: false };
            state.chatIds.delete(id);
            const looked = state.cards.get(id);
            if (looked && !looked.notFound && !looked.failed) state.cards.set(id, { ...looked, relation: "none", relationship: "none" });
            emit({ kind: "relation", personId: person.user_id });
            return { ok: true };
        } catch (error) {
            if (!alive(userId, epoch)) return { ok: false };
            if (state.requests) state.requests.outgoing = previous;
            state.relations.delete(id);
            emit({ kind: "relation", personId: person.user_id });
            return { ok: false, message: message(error, "cancel") };
        } finally {
            end(id);
        }
    }

    // Restore only the failed row, beside a surviving neighbour. Other rows
    // may have been hidden, blocked, removed or paged in while we waited.
    function restoreRow(items, before, id) {
        if (!items || !before || state.forgotten.has(id) || find(items, id)) return items;
        const index = before.findIndex(item => sameId(item.user_id, id));
        if (index < 0) return items;
        const remaining = new Set(items);
        const next = before.find((item, i) => i > index && remaining.has(item));
        const prior = !next && before.findLast((item, i) => i < index && remaining.has(item));
        const position = next ? items.indexOf(next) : prior ? items.indexOf(prior) + 1 : 0;
        return [...items.slice(0, position), before[index], ...items.slice(position)];
    }

    /**
     * Unfriend: the row leaves at once; restored on failure. `via`:
     * "friends" (DELETE /friends/{id}, the Friends page and list) or
     * "links" (DELETE /people/links/{id}, the profile's Remove friend).
     */
    async function unfriend(person, { via = "friends" } = {}) {
        const userId = viewer();
        if (!userId) return { ok: false };
        const id = begin(person.user_id);
        if (!id) return { ok: false };
        const epoch = generation;
        const previous = state.friends, read = rosterRead;
        if (state.friends) {
            const items = friendItems().filter((item) => !sameId(item.user_id, person.user_id));
            state.friends = { ...state.friends, items, total: Math.max(0, (state.friends.total || 0) - (items.length < friendItems().length ? 1 : 0)) };
        }
        state.relations.set(id, "none");
        emit({ kind: "relation", personId: person.user_id });
        try {
            await (via === "links" ? API.removeLink : API.removeFriend)(request, userId, person.user_id);
            if (!alive(userId, epoch)) return { ok: false };
            const looked = state.cards.get(id);
            if (looked && !looked.notFound && !looked.failed) state.cards.set(id, { ...looked, relation: "none", relationship: "none" });
            emit({ kind: "relation", personId: person.user_id, changed: true });
            return { ok: true };
        } catch (error) {
            if (!alive(userId, epoch)) return { ok: false };
            if (previous && read === rosterRead) {
                const items = restoreRow(friendItems(), previous.items, id);
                if (items !== friendItems()) {
                    // A later page supplies its own total, including the failed removal.
                    const increment = state.friends.nextCursor === previous.nextCursor ? 1 : 0;
                    state.friends = { ...state.friends, items, total: Math.max(items.length, state.friends.total + increment) };
                }
            }
            if (state.relations.get(id) === "none") state.relations.delete(id);
            emit({ kind: "relation", personId: person.user_id });
            return { ok: false, message: message(error, "unfriend") };
        } finally {
            end(id);
        }
    }

    /** X on a suggestion: gone at once, hidden 30 days on the server; back on failure. */
    async function dismiss(suggestion) {
        const userId = viewer();
        if (!userId) return { ok: false };
        const epoch = generation;
        const previous = { suggestions: state.suggestions, pool: state.quickAddPool, suggestionsRead, poolRead };
        const without = (list) => list?.filter((item) => !sameId(item.user_id, suggestion.user_id));
        if (state.suggestions) state.suggestions = { ...state.suggestions, items: without(state.suggestions.items) };
        if (state.quickAddPool) state.quickAddPool = without(state.quickAddPool);
        emit({ kind: "suggestions" });
        try {
            await API.dismissSuggestion(request, userId, suggestion.user_id);
            return { ok: true };
        } catch (error) {
            if (!alive(userId, epoch)) return { ok: false };
            const id = String(suggestion.user_id).toLowerCase();
            if (state.suggestions && previous.suggestionsRead === suggestionsRead) {
                const items = restoreRow(state.suggestions.items, previous.suggestions?.items, id);
                state.suggestions = { ...state.suggestions, items };
            }
            if (previous.poolRead === poolRead) state.quickAddPool = restoreRow(state.quickAddPool, previous.pool, id);
            emit({ kind: "suggestions" });
            return { ok: false, message: message(error, "dismiss") };
        }
    }

    /** Someone the viewer blocked or reported (the safety pack): off every list here. */
    function forget(personId) {
        const without = (list) => (list || []).filter((item) => !sameId(item.user_id, personId));
        if (state.requests) state.requests = { ...state.requests, incoming: without(state.requests.incoming), outgoing: without(state.requests.outgoing) };
        if (state.friends) {
            const items = without(state.friends.items);
            state.friends = { ...state.friends, items, total: Math.max(0, state.friends.total - (state.friends.items.length - items.length)) };
        }
        if (state.suggestions) state.suggestions = { ...state.suggestions, items: without(state.suggestions.items) };
        if (state.quickAddPool) state.quickAddPool = without(state.quickAddPool);
        if (state.follows) {
            state.follows = {
                ...state.follows,
                fans: without(state.follows.fans),
                publicFollowing: without(state.follows.publicFollowing),
            };
        }
        state.cards.delete(String(personId).toLowerCase());
        state.relations.delete(String(personId).toLowerCase());
        state.forgotten.add(String(personId).toLowerCase());
        emit({ kind: "relation", personId, changed: true });
    }

    /** Unblocked: read afresh, as someone never looked up. */
    function restore(personId) {
        const id = String(personId).toLowerCase();
        state.cards.delete(id);
        state.forgotten.delete(id);
    }

    function reset() {
        generation++;
        graphRead = null;
        clearTimeout(limitTimer);
        for (const key of Object.keys(tasks)) tasks[key] = null;
        state = freshState();
        emit({ kind: "reset" });
    }

    return {
        events,
        get state() { return state; },
        relation, isResolved, card, isForgotten: (personId) => state.forgotten.has(String(personId).toLowerCase()), isPublic, chatId, isBusy, canAddPeople, addLimitMessage, asksBefore,
        incoming, outgoing, friendItems, friendGraph, groupKnown, addGroupFriends,
        loadRequests, loadFriends, loadMoreFriends, loadAllFriends, loadSuggestions, mutualContacts, loadQuickAdd, loadAddQuota, loadPage, lookup, readCard, resolveLink, myLink,
        loadFollows, loadFans, fansPage, answeredFan, ignoreAllFans, dropFan, dropFollowing, noteFollowerGone,
        add, accept, ignore, cancel, unfriend, dismiss, forget, restore, noteRequestAnswer, noteChatSend, requestFromChat, reset,
    };
}
