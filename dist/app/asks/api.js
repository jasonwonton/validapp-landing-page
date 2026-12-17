// Ask Me server calls, by path (app/feature-request.js). Each names its
// six7 route; `request` is the feature's request function.

import { firstPageQuery, nextPageQuery } from "./model.js";

const user = (userId) => `/users/${encodeURIComponent(userId)}`;

/** GET /api/v1/users/{user_id}/anonymous-inbox?limit=50&offset=0&include_sent=true */
export function loadInbox(request, userId) {
    return request(`${user(userId)}/anonymous-inbox?${firstPageQuery()}`);
}

/** The same route with the next offset and the three keyset cursors. */
export function loadInboxPage(request, userId, inbox, offset) {
    return request(`${user(userId)}/anonymous-inbox?${nextPageQuery(inbox, offset)}`);
}

/** GET /api/v1/users/{user_id}/anonymous-question-answers/{question_id} (a reply push). */
export function loadReply(request, userId, questionId) {
    return request(`${user(userId)}/anonymous-question-answers/${encodeURIComponent(questionId)}`);
}

/** GET /api/v1/users/{user_id}/anonymous-asks/blocked-senders */
export function loadHiddenAskers(request, userId) {
    return request(`${user(userId)}/anonymous-asks/blocked-senders`);
}

/** DELETE /api/v1/users/{user_id}/anonymous-asks/blocked-senders/{handle} (no body, 204). */
export function unblockHiddenAsker(request, userId, handle) {
    return request(`${user(userId)}/anonymous-asks/blocked-senders/${encodeURIComponent(handle)}`, { method: "DELETE" });
}
