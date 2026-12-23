// What a failed Play vote means, as the iPhone decides it
// (six7 ios Services/Play/VoteSubmitRetryPolicy.swift, RetryDelayPolicy).
//
// Resent at once, on its own: at most 3 attempts, only when the request can't
// have reached the vote handler (no connection, 429, 503 with Retry-After),
// after Retry-After plus a jittered 0.5 s then 1 s; a Retry-After over 10 s
// fails now. A 409 means an earlier attempt (or device) stored it. The
// refusals below end the vote. Anything else keeps it waiting (sender.js).

export const VOTE_LIFETIME_MS = 24 * 60 * 60 * 1000;
export const MAX_ATTEMPTS = 3;
const RETRY_BASE_S = 0.5;
const RETRY_CAP_S = 2;
const MAX_RETRY_AFTER_S = 10;

// Another pick on the same card can succeed: the card is answerable again.
const PICK_ANOTHER = "pickAnother";
// No pick on this card can: it counts as skipped, without using a skip.
const CARD_UNAVAILABLE = "cardUnavailable";
const REFUSALS = [
    [400, "You cannot vote for yourself", PICK_ANOTHER],
    [400, "Selected contact is not available for polls", PICK_ANOTHER],
    [400, "Selected contact user not found", PICK_ANOTHER],
    [400, "Contact phone number could not be determined", PICK_ANOTHER],
    [400, "Selected contact has graduated and is no longer available for voting", PICK_ANOTHER],
    [400, "Nominated person must be in your contacts or same school", PICK_ANOTHER],
    [400, "Contact phone numbers must have 10 digits", PICK_ANOTHER],
    [400, "One or more presented contacts are not available for polls; refresh choices", CARD_UNAVAILABLE],
    [400, "You cannot appear as an option in your own poll; refresh choices", CARD_UNAVAILABLE],
    [403, "Polls are off for your account", CARD_UNAVAILABLE],
    [404, "User not found", CARD_UNAVAILABLE],
    [410, "Question is no longer active", CARD_UNAVAILABLE],
];
const INSUFFICIENT_AURA = "Insufficient aura for nomination.";

const statusOf = (error) => Number(error?.status) || 0;

export const alreadyRecorded = (error) => statusOf(error) === 409;

/** "pickAnother", "cardUnavailable", or null when the vote was not refused for good. */
export function refusalFor(error) {
    const status = statusOf(error);
    if (status === 422) return CARD_UNAVAILABLE;
    const detail = typeof error?.detail === "string" ? error.detail.trim() : "";
    if (status === 400 && detail.startsWith(INSUFFICIENT_AURA)) return PICK_ANOTHER;
    return REFUSALS.find(([code, text]) => code === status && text === detail)?.[2] || null;
}

/** Whether "Try again" is offered: no connection, a timeout, 408, 429, 5xx. */
export function canRetryLater(error) {
    const status = statusOf(error);
    if (!status) return error?.name !== "AbortError";
    return status === 408 || status === 429 || status >= 500;
}

const hasRetryAfter = (error) => error?.retryAfterSeconds != null && Number.isFinite(Number(error.retryAfterSeconds));

/** Milliseconds before attempt `attempt + 1`, or null when the failure stands. */
export function retryDelay(error, attempt, random = Math.random) {
    const status = statusOf(error);
    const neverHandled = status ? status === 429 || (status === 503 && hasRetryAfter(error)) : error?.name !== "AbortError";
    if (attempt >= MAX_ATTEMPTS || !neverHandled) return null;
    const floor = hasRetryAfter(error) ? Math.max(0, Number(error.retryAfterSeconds)) : 0;
    if (floor > MAX_RETRY_AFTER_S) return null;
    return Math.round((floor + random() * Math.min(RETRY_BASE_S * 2 ** (attempt - 1), RETRY_CAP_S)) * 1000);
}
