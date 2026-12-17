// The bell's server calls, by path (app/feature-request.js). Shapes:
// six7 app/models/activity_schemas.py and people_schemas.py.

/** GET /api/v1/users/{user_id}/activity/summary → ActivitySummary */
export function getActivitySummary(request, userId) {
    return request(`/users/${encodeURIComponent(userId)}/activity/summary`);
}

/** GET /api/v1/users/{user_id}/activity?limit=30[&cursor=] → ActivityPage {enabled, items, next_cursor} */
export function getActivityPage(request, userId, cursor = null) {
    const params = new URLSearchParams({ limit: "30" });
    if (cursor) params.set("cursor", cursor);
    return request(`/users/${encodeURIComponent(userId)}/activity?${params}`);
}

/**
 * POST /api/v1/users/{user_id}/activity/read {through, ids} → ActivitySummary.
 * The bell never sends `inbox_read_through` (the Feed Inbox's).
 */
export function markActivityRead(request, userId, { through, ids }) {
    return request(`/users/${encodeURIComponent(userId)}/activity/read`, {
        method: "POST",
        body: JSON.stringify({ through, ids }),
    });
}

/** GET /api/v1/users/{user_id}/friends?limit=30 → FriendsResponse {friends, total, next_cursor} (newest friendship first) */
export function getRecentFriends(request, userId) {
    return request(`/users/${encodeURIComponent(userId)}/friends?limit=30`);
}
