// Inbox search over all history (iOS FeedSearchState.submit / loadMore and
// FeedCoordinator.openSearchResult). Loaded on the first Enter in the Feed's
// search field. The results draw inside the Feed list (routes/feed.js), from
// state.inboxSearch, which belongs to the signed-in account (app.js resets it).

import * as model from "./model.js";
import { ENTER_AT_LEAST_TWO, SEARCH_FAILED, appendPage, moreFailed, requestBody, resultRoute, searchScope } from "./model.js";

/**
 * @param {object} options
 * @param {object} options.api ValidAPI (searchContent)
 * @param {object} options.state the app's state (feedSearch, feedType, personalInboxFilter, inboxSearch)
 * @param {() => void} options.render redraws the Feed list
 * @param {(href: string) => Promise<void>} options.route the app's in-app router
 * @param {(options: { title: string, message: string }) => Promise<void>} options.alert
 */
export function createInboxSearch({ api, state, render, route, alert, loadAnonymousInbox }) {
    let generation = 0;
    const timezone = () => {
        try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch (_) { return "UTC"; }
    };

    function current() {
        const query = String(state.feedSearch || "").trim().split(/\s+/).join(" ");
        return { query, ...searchScope(state.feedType, state.personalInboxFilter) };
    }

    /** Enter: search the complete history for what is typed. */
    async function submit() {
        const userId = api.user?.id;
        const { query, scope, types } = current();
        if (!userId || !query) return;
        if (query.length < 2) {
            state.inboxSearch = { query, scope, types, userId, response: null, loading: false, error: ENTER_AT_LEAST_TWO, submitted: false, loadingMore: [], failedMore: [] };
            render();
            return;
        }
        const previous = state.inboxSearch;
        const duplicate = previous && previous.userId === userId && previous.query === query && previous.scope === scope && previous.types.join() === types.join();
        if (duplicate && (previous.loading || (previous.response && !previous.error))) return;
        const started = ++generation;
        state.inboxSearch = { query, scope, types, userId, response: null, loading: true, error: null, submitted: true, loadingMore: [], failedMore: [] };
        render();
        try {
            const response = await api.searchContent(userId, requestBody({ query, scope, types, timezone: timezone() }));
            if (started !== generation || api.user?.id !== userId) return;
            state.inboxSearch = { ...state.inboxSearch, response, loading: false };
        } catch (_) {
            if (started !== generation || api.user?.id !== userId) return;
            state.inboxSearch = { ...state.inboxSearch, loading: false, error: SEARCH_FAILED };
        }
        render();
    }

    /** The next page of one category, when the list's end comes into view. */
    async function loadMore(category) {
        const search = state.inboxSearch;
        const cursor = search?.response?.[category]?.next_cursor;
        // A category whose last page failed waits for the next Enter (FeedSearchState.loadMore).
        if (!search?.submitted || !cursor || search.loadingMore.includes(category) || search.failedMore?.includes(category) || search.userId !== api.user?.id) return;
        state.inboxSearch = { ...search, loadingMore: [...search.loadingMore, category] };
        render();
        const started = generation;
        try {
            const page = await api.searchContent(search.userId, requestBody({ query: search.query, scope: search.scope, types: [category], cursorType: category, cursor, timezone: timezone() }));
            if (started !== generation || state.inboxSearch?.query !== search.query || state.inboxSearch?.userId !== search.userId) return;
            const latest = state.inboxSearch;
            const loadingMore = latest.loadingMore.filter((item) => item !== category);
            // A page that hands back the cursor it was asked with would be asked for forever: stop until Enter.
            if (page?.[category]?.next_cursor && page[category].next_cursor === cursor) {
                state.inboxSearch = { ...latest, response: appendPage(latest.response, { [category]: { items: page[category].items || [], next_cursor: null } }, category), loadingMore, failedMore: [...(latest.failedMore || []), category] };
            } else {
                state.inboxSearch = { ...latest, response: appendPage(latest.response, page, category), loadingMore };
            }
        } catch (_) {
            if (started !== generation || state.inboxSearch?.query !== search.query || state.inboxSearch?.userId !== search.userId) return;
            const latest = state.inboxSearch;
            state.inboxSearch = { ...latest, error: moreFailed(category), loadingMore: latest.loadingMore.filter((item) => item !== category), failedMore: [...(latest.failedMore || []), category] };
        }
        render();
    }

    /** An edit drops a submitted search at once (FeedSearchState.dropSubmittedSearch). */
    function drop() {
        generation += 1;
        if (state.inboxSearch) state.inboxSearch = null;
    }

    // A submitted search's next pages: its own pager row, one request per category each time it comes into view.
    let searchPagerObserver = null;
    let observedSearchPager = null;
    // UnifiedSearchResultsView's pager task re-runs when the rows change: a new page
    // that leaves the pager in view asks for the next one.
    function observeSearchPager(element) {
        const signature = element ? `${element.dataset.searchMore}|${element.parentElement?.childElementCount}|${element.textContent}` : "";
        if (element === observedSearchPager?.element && signature === observedSearchPager?.signature) return;
        searchPagerObserver?.disconnect();
        searchPagerObserver = null;
        observedSearchPager = element ? { element, signature } : null;
        if (!element || !("IntersectionObserver" in window)) return;
        searchPagerObserver = new IntersectionObserver((entries) => {
            if (!entries.some((entry) => entry.isIntersecting) || state.activePanel !== "feed") return;
            const categories = String(element.dataset.searchMore || "").split(",").filter(Boolean);
            for (const category of categories) void loadMore(category);
        }, { rootMargin: "0px 0px 600px 0px" });
        searchPagerObserver.observe(element);
    }

    // An Ask Me search result: from the loaded inbox, else read by id (opening it); false when it's gone.
    async function openAsk(questionId) {
        const userId = api.user?.id;
        if (!userId) return false;
        const revision = api.sessionRevision;
        if (!state.anonymousInbox) await loadAnonymousInbox();
        const current = () => api.user?.id === userId && revision === api.sessionRevision;
        if (!current()) return false;
        const loaded = () => state.anonymousInbox?.questions?.some((question) => String(question.id) === String(questionId));
        if (!loaded()) {
            const question = await api.openAnonymousQuestion(userId, questionId).catch(() => null);
            if (String(question?.id) !== String(questionId) || !current() || !state.anonymousInbox) return false;
            state.anonymousInbox.questions = [question, ...(state.anonymousInbox.questions || [])];
        }
        await route(`/app/?${new URLSearchParams({ tab: "feed", notification: "inbox", anonymous_question_id: questionId })}`);
        return true;
    }

    /** A result row's tap. Polls open their detail; the rest go where the iPhone opens them. */
    async function open(kind, key) {
        const search = state.inboxSearch;
        if (!search?.response) return;
        if (kind === "poll") {
            await route(`/app/?${new URLSearchParams({ tab: "feed", notification: "feed_item", question_answer_id: key })}`);
            return;
        }
        const item = ["chats", "messages", "asks", "tbhs"].flatMap((type) => search.response[type]?.items || [])
            .find((candidate) => `${candidate.result_type}:${candidate.id}` === key);
        // An Ask Me is read by id when the loaded inbox doesn't hold it (openSearchResult's openAnonymousQuestion).
        if (item?.result_type === "ask_received" && loadAnonymousInbox) {
            if (!await openAsk(item.id)) void alert({ title: "Error", message: "This search result is no longer available." });
            return;
        }
        const href = resultRoute(item);
        if (href) await route(href);
        else void alert({ title: "Error", message: "This search result is no longer available." });
    }

    return { submit, loadMore, drop, open, observeSearchPager, model };
}
