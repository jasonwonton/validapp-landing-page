// Friends in Play: the one server read, by path through feature-request.js.

/**
 * GET /users/{user_id}/play/friends (six7 app/api/friends.py play_friends):
 * `{ enabled, arm: "friends" | "control" | null, friends: [...], truncated }`.
 * The control arm and a switched-off server answer with no friends.
 */
export function getPlayFriends(request, userId) {
    return request(`/users/${encodeURIComponent(userId)}/play/friends`);
}
