// Friends and Add: every server call, by path (app/feature-request.js), with
// the server route beside it. Routes are under /api/v1/users/{user_id}; the
// session cookie authenticates, and the browser's Origin header passes the
// cookie-write check. `request` answers null for a 204.

import { timeZone } from "./model.js";

const id = (value) => encodeURIComponent(String(value));
const json = (body) => JSON.stringify(body);

/** GET /people/requests → { can_add_people, incoming[], outgoing[], fan_count, fans_while_public } */
export function getRequests(request, userId) {
    return request(`/users/${id(userId)}/people/requests`);
}

/** GET /friends?limit=&cursor= → { friends[], total, next_cursor } */
export function getFriends(request, userId, { limit = 100, cursor = null } = {}) {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor) params.set("cursor", cursor);
    return request(`/users/${id(userId)}/friends?${params}`);
}

/** The server treats an empty list as everyone. Never broaden a stale selection. */
export function addGroupFriends(request, userId, chatId, ids) {
    if (!chatId || !ids.length || ids.length > 49) throw new RangeError("Invalid group selection");
    return request(`/users/${id(userId)}/chats/${id(chatId)}/add-friends`, {
        method: "POST", body: json({ timezone: timeZone(), user_ids: ids }),
    });
}

/** GET /friends/suggestions → { enabled, suggestions[] } */
export function getSuggestions(request, userId) {
    return request(`/users/${id(userId)}/friends/suggestions`);
}

/** GET /friends/mutual-contacts → { enabled, people[] }: in each other's contacts, not friends yet */
export function getMutualContacts(request, userId) {
    return request(`/users/${id(userId)}/friends/mutual-contacts`);
}

/** GET /people/add-quota → { daily_limit, remaining_today, resets_at, pending, pending_limit } (13+ only) */
export function getAddQuota(request, userId) {
    return request(`/users/${id(userId)}/people/add-quota`);
}

/** GET /people/lookup?username= → PeopleLookupResponse (13+ only; 404 people_not_found) */
export function lookupUsername(request, userId, username) {
    const params = new URLSearchParams({ username: String(username).replace(/^@+/, "") });
    return request(`/users/${id(userId)}/people/lookup?${params}`);
}

/** POST /people/requests {user_id, timezone, source?} → { relation, relationship, chat_id, request_messages } (source: "link" | "qr" from an add link) */
export function sendRequest(request, userId, targetUserId, { source = null } = {}) {
    const body = { user_id: String(targetUserId), timezone: timeZone() };
    if (source) body.source = source;
    return request(`/users/${id(userId)}/people/requests`, { method: "POST", body: json(body) });
}

/** DELETE /people/requests/{target} → 204 (cancel, or unfollow a public account) */
export function cancelRequest(request, userId, targetUserId) {
    return request(`/users/${id(userId)}/people/requests/${id(targetUserId)}`, { method: "DELETE" });
}

/** POST /people/requests/{requester}/accept?timezone= → { relation: "added", chat_id, chat_created } */
export function acceptRequest(request, userId, requesterUserId) {
    const params = new URLSearchParams({ timezone: timeZone() });
    return request(`/users/${id(userId)}/people/requests/${id(requesterUserId)}/accept?${params}`, { method: "POST" });
}

/** POST /people/requests/{requester}/ignore → 204 (silent: they still see Requested) */
export function ignoreRequest(request, userId, requesterUserId) {
    return request(`/users/${id(userId)}/people/requests/${id(requesterUserId)}/ignore`, { method: "POST" });
}

/** DELETE /friends/{other} → 204 (the Friends page's and list's Unfriend) */
export function removeFriend(request, userId, otherUserId) {
    return request(`/users/${id(userId)}/friends/${id(otherUserId)}`, { method: "DELETE" });
}

/** DELETE /people/links/{other} → 204 (the profile's "Remove friend") */
export function removeLink(request, userId, otherUserId) {
    return request(`/users/${id(userId)}/people/links/${id(otherUserId)}`, { method: "DELETE" });
}

/** POST /friends/suggestions/{other}/dismiss → 204 (hidden for 30 days) */
export function dismissSuggestion(request, userId, otherUserId) {
    return request(`/users/${id(userId)}/friends/suggestions/${id(otherUserId)}/dismiss`, { method: "POST" });
}

// Add me links (app/api/add_links.py, docs/add-links-api.md).

/** GET /add-link → { available, enabled, url, username } (made, switched on, the first time) */
export function getAddLink(request, userId) {
    return request(`/users/${id(userId)}/add-link`);
}

/** PUT /add-link {enabled} → { available, enabled, url, username } */
export function setAddLinkEnabled(request, userId, enabled) {
    return request(`/users/${id(userId)}/add-link`, { method: "PUT", body: json({ enabled: Boolean(enabled) }) });
}

/** GET /add-link/resolve?username= → PeopleLookupResponse (404 add_link_not_found for every miss) */
export function resolveAddLink(request, userId, username) {
    const params = new URLSearchParams({ username: String(username) });
    return request(`/users/${id(userId)}/add-link/resolve?${params}`);
}

// Followers | Following | Friends (PeopleFollowsAPI.swift; app/api/people.py).

const page = (before) => (before ? `?${new URLSearchParams({ before: String(before) })}` : "");

/** GET /people/followers?before= → { followers[], total, public, next_before } (own list only) */
export function getFollowers(request, userId, { before = null } = {}) {
    return request(`/users/${id(userId)}/people/followers${page(before)}`);
}

/** GET /people/following?before= → { following[], total, next_before }: public accounts you follow */
export function getFollowing(request, userId, { before = null } = {}) {
    return request(`/users/${id(userId)}/people/following${page(before)}`);
}

/** GET /people/fans?before= → { fans[], total, while_public, next_before }: a public account's fan adds */
export function getFans(request, userId, { before = null } = {}) {
    return request(`/users/${id(userId)}/people/fans${page(before)}`);
}

/** POST /people/fans/ignore → { ignored, remaining }: a batch of them, silently; ask again until none remain */
export function ignoreFans(request, userId) {
    return request(`/users/${id(userId)}/people/fans/ignore`, { method: "POST" });
}
