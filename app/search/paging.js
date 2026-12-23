export const LIMIT_PER_TYPE = 8;

/** The request body (APIClient.searchUserContent). */
export function requestBody({ query, scope, types, cursorType = null, cursor = null, timezone }) {
    const body = { q: query, scope, types, limit_per_type: LIMIT_PER_TYPE, timezone: timezone || "UTC" };
    if (cursorType && cursor) Object.assign(body, { cursor_type: cursorType, cursor });
    return body;
}

/** UnifiedContentSearchResponse.appending(_:for:). */
export function appendPage(response, page, category) {
    const current = response?.[category] || { items: [] };
    const incoming = page?.[category] || { items: [] };
    const key = (item) => (category === "polls" ? String(item.question_answer_id) : `${item.result_type}:${item.id}`);
    const seen = new Set(current.items.map(key));
    return { ...response, [category]: { items: [...current.items, ...incoming.items.filter((item) => !seen.has(key(item)))], next_cursor: incoming.next_cursor || null } };
}
