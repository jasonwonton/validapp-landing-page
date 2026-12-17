// Pokes' server calls, by path (app/feature-request.js). Shapes and
// refusals: six7 app/api/pokes.py and app/models/poke_schemas.py. Never
// retried by themselves: a repeated poke answers 409 and reads as a failure.

const base = (userId) => `/users/${encodeURIComponent(userId)}/pokes`;

/** GET /api/v1/users/{user_id}/pokes → PokeListResponse {pokes: PokeItem[]} (open pokes, newest first, at most 50) */
export function getPokes(request, userId, { signal } = {}) {
    return request(base(userId), signal ? { signal } : {});
}

/** GET /api/v1/users/{user_id}/pokes/state/{other_user_id} → PokeState {can_poke, waiting, incoming_poke_id} */
export function getPokeState(request, userId, otherUserId, { signal } = {}) {
    return request(`${base(userId)}/state/${encodeURIComponent(otherUserId)}`, signal ? { signal } : {});
}

/** POST /api/v1/users/{user_id}/pokes {recipient_user_id}: a poke from their profile → PokeSendResponse */
export function sendPoke(request, userId, recipientUserId) {
    return request(base(userId), { method: "POST", body: JSON.stringify({ recipient_user_id: String(recipientUserId) }) });
}

/** POST /api/v1/users/{user_id}/pokes {poke_id}: a poke back from the list → PokeSendResponse */
export function sendPokeBack(request, userId, pokeId) {
    return request(base(userId), { method: "POST", body: JSON.stringify({ poke_id: String(pokeId) }) });
}
