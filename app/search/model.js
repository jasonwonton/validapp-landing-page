// Inbox search, the pure part (iOS FeedSearchState, UnifiedSearchResultsView,
// Six7Core SearchModels / FeedInboxEntries.searchScope). Typing filters what is
// loaded; Enter searches all history through POST /users/{id}/search.

export const ALL_CATEGORIES = Object.freeze(["polls", "chats", "messages", "asks", "tbhs"]);
export const LIMIT_PER_TYPE = 8;

/** The categories Enter searches: the Inbox filter's scope, or polls on School. */
export function searchScope(feedType, inboxFilter) {
    if (feedType !== "personal") return { scope: "school", types: ["polls"] };
    const types = { polls: ["polls"], tbhs: ["tbhs"], ask_me: ["asks"] }[inboxFilter] || [...ALL_CATEGORIES];
    return { scope: "personal", types };
}

const same = (types, wanted) => types.length === wanted.length && wanted.every((type) => types.includes(type));

/** UnifiedSearchResultsView.searchActionDescription. */
export function actionDescription(types) {
    if (same(types, ["chats", "messages"])) return "chats";
    if (same(types, ["polls"])) return "polls";
    if (same(types, ["asks"])) return "Ask Mes";
    if (same(types, ["tbhs"])) return "TBHs";
    return "inbox history";
}

/** UnifiedSearchResultsView.searchedCategoryDescription. */
export function categoryDescription(types) {
    const names = [];
    if (types.includes("chats") || types.includes("messages")) names.push("chats and messages");
    if (types.includes("polls")) names.push("polls");
    if (types.includes("asks")) names.push("Ask Mes");
    if (types.includes("tbhs")) names.push("TBHs");
    if (!names.length) return "your inbox";
    if (names.length === 1) return names[0];
    if (names.length === 2) return names.join(" and ");
    return `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`;
}

export const ENTER_AT_LEAST_TWO = "Enter at least two characters to search all.";
export const SEARCH_FAILED = "Couldn't search all history. Your loaded results are still shown.";
export const moreFailed = (category) => `Couldn't load more ${category}. Try again.`;

/** UnifiedSearchResultsView.searchFooter, under the results. */
export function footerText({ query, types, loading, error, submitted }) {
    const action = actionDescription(types);
    if (loading) return `Searching all ${action}…`;
    if (error) return `${error} Press Enter to retry.`;
    if (submitted) return `Showing all ${action}.`;
    if (query.length < 2) return `Type at least two characters, then press Enter to search all ${action}.`;
    return `Press Enter to search all ${action}.`;
}

/** UnifiedSearchResultsView.emptyStateMessage ("No results found" above it). */
export function emptyMessage({ query, types, submitted }) {
    if (submitted) return `No ${categoryDescription(types)} matched.`;
    if (query.length < 2) return `Type at least two characters, then press Enter to search all ${actionDescription(types)}.`;
    return `No loaded items match. Press Enter to search all ${actionDescription(types)}.`;
}

/** UnifiedSearchPresentationState.resolve. */
export function presentation({ hasResults, loading, error, submitted }) {
    if (hasResults) return "results";
    if (loading) return "loading";
    if (error) return "failed";
    return submitted ? "remoteEmpty" : "localEmpty";
}

/** The request body (APIClient.searchUserContent). */
export function requestBody({ query, scope, types, cursorType = null, cursor = null, timezone }) {
    const body = { q: query, scope, types, limit_per_type: LIMIT_PER_TYPE, timezone: timezone || "UTC" };
    if (cursorType && cursor) Object.assign(body, { cursor_type: cursorType, cursor });
    return body;
}

/** The categories a response still has pages of (not one whose last page failed: it waits for Enter). */
export function categoriesWithMore(response, types, failed = []) {
    return types.filter((type) => Boolean(response?.[type]?.next_cursor) && !failed.includes(type));
}

/** UnifiedContentSearchResponse.appending(_:for:). */
export function appendPage(response, page, category) {
    const current = response?.[category] || { items: [] };
    const incoming = page?.[category] || { items: [] };
    const key = (item) => (category === "polls" ? String(item.question_answer_id) : `${item.result_type}:${item.id}`);
    const seen = new Set(current.items.map(key));
    return { ...response, [category]: { items: [...current.items, ...incoming.items.filter((item) => !seen.has(key(item)))], next_cursor: incoming.next_cursor || null } };
}

/** Every row of a response, newest first (displayRows): polls and content results together. */
export function resultRows(response, types) {
    if (!response) return [];
    const rows = [];
    for (const type of types) {
        for (const item of response[type]?.items || []) {
            rows.push(type === "polls"
                ? { kind: "poll", key: `poll:${item.question_answer_id}`, at: Date.parse(item.timestamp) || 0, item }
                : { kind: "content", key: `content:${item.result_type}:${item.id}`, at: Date.parse(item.occurred_at) || 0, item });
        }
    }
    const unique = [...new Map(rows.map((row) => [row.key, row])).values()];
    return unique.sort((left, right) => right.at - left.at || (left.key < right.key ? -1 : 1));
}

/** Where a content result opens (FeedCoordinator.openSearchResult), as an in-app URL; null when it can't. */
export function resultRoute(item) {
    switch (item?.result_type) {
        case "chat":
        case "message": {
            if (!item.chat_id) return null;
            const params = new URLSearchParams({ tab: "chats", chat: item.chat_id });
            if (item.result_type === "message" && Number.isInteger(item.room_sequence)) params.set("message", String(item.room_sequence));
            return `/app/?${params}`;
        }
        case "ask_received":
            return `/app/?${new URLSearchParams({ tab: "feed", notification: "inbox", anonymous_question_id: item.id })}`;
        case "ask_answer":
            return `/app/?${new URLSearchParams({ tab: "feed", notification: "inbox", anonymous_answer_id: item.id })}`;
        case "tbh_received":
        case "tbh_sent":
            return `/app/?${new URLSearchParams({ tab: "feed", notification: "tbh_response", tbh_response_id: item.id })}`;
        default:
            return null;
    }
}
