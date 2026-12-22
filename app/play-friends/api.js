// Friends in Play: the one server read, by path through feature-request.js.

/**
 * The read's whole budget, retries included, as on iPhone: APIClient.data gives
 * a request AppConfig.requestTimeout (15 s) x 2 = 30 s in all
 * (ios/Six7/Six7/Services/Networking/APIClient/APIClient.swift:415,
 * Utilities/AppConfig.swift:183-189). ValidAPI.request splits it over its two GET attempts.
 */
export const PLAY_FRIENDS_READ_TIMEOUT_MS = 30_000;

/**
 * GET /users/{user_id}/play/friends (six7 app/api/friends.py play_friends):
 * `{ enabled, arm: "friends" | "control" | null, friends: [...], truncated }`.
 * The control arm and a switched-off server answer with no friends.
 */
export function getPlayFriends(request, userId) {
    return request(`/users/${encodeURIComponent(userId)}/play/friends`, { timeoutMs: PLAY_FRIENDS_READ_TIMEOUT_MS });
}
