// The open parent-approval routes (six7 app/api/parent_approval.py), by path
// through app/feature-request.js. No account or cookie is involved: the
// request is named by the capability header
// X-Parent-Approval-Token ("pa_" + 64 hex made on this device). ValidAPI.request
// passes custom headers and a Blob body through unchanged, so no separate
// fetch is needed.

const TOKEN_HEADER = "X-Parent-Approval-Token";

const withToken = (token, extra = {}) => ({ [TOKEN_HEADER]: token, ...extra });
/** The bot check of a request whose body has no place for it (six7 parent_approval_web.py). */
const withCheck = (token, check, extra = {}) => withToken(token, { ...extra, ...(check ? { "X-Turnstile-Token": check } : {}) });

/** GET /api/v1/parent-approvals/policy → the notice plus `enabled` and `web_signup_enabled`. */
export function fetchPolicy(request) {
    return request("/parent-approvals/policy", { auth: false });
}

/** POST /api/v1/parent-approvals/request {age, device_installation_id, notice_version, consent} → status. */
export function startApproval(request, token, { age, deviceInstallationId, noticeVersion }, turnstileToken = null) {
    return request("/parent-approvals/request", {
        method: "POST", auth: false, headers: withCheck(token, turnstileToken),
        body: JSON.stringify({ age, device_installation_id: deviceInstallationId, notice_version: noticeVersion, consent: true }),
    });
}

/**
 * A text code for one of the three numbers: the parent's while the request is
 * open (`phone`), the child's own once it is approved (`child-phone`), and the
 * parent's for the read-only view once the account exists (`parent-view`).
 */
const numberRoutes = (name) => ({
    /** POST …/request {phone_number, turnstile_token} → a verification session (resend time, attempts). */
    request: (request, token, phoneNumber, turnstileToken = null) => request(`/parent-approvals/${name}/request`, {
        method: "POST", auth: false, headers: withToken(token),
        body: JSON.stringify({ phone_number: phoneNumber, ...(turnstileToken ? { turnstile_token: turnstileToken } : {}) }),
    }),
    /** POST …/confirm {phone_number, code} → status. */
    confirm: (request, token, phoneNumber, code) => request(`/parent-approvals/${name}/confirm`, {
        method: "POST", auth: false, headers: withToken(token),
        body: JSON.stringify({ phone_number: phoneNumber, code }),
    }),
});

export const parentNumber = numberRoutes("phone");
export const childNumber = numberRoutes("child-phone");
export const viewNumber = numberRoutes("parent-view");

/** POST /api/v1/parent-approvals/photo, raw JPEG bytes (≤ 2 MB) → status + check, needs_parent_code. */
export function uploadApprovalPhoto(request, token, jpeg, turnstileToken = null) {
    return request("/parent-approvals/photo", {
        method: "POST", auth: false,
        headers: withCheck(token, turnstileToken, { "Content-Type": "image/jpeg" }),
        body: jpeg,
        // The server answers within 12 s once it has the bytes.
        timeoutMs: 30_000,
    });
}

/** GET /api/v1/parent-approvals/status → status. */
export function fetchApprovalStatus(request, token) {
    return request("/parent-approvals/status", { auth: false, headers: withToken(token) });
}

/** POST /api/v1/parent-approvals/cancel → 204: an approval with no account yet is over. */
export function cancelApproval(request, token) {
    return request("/parent-approvals/cancel", { method: "POST", auth: false, headers: withToken(token) });
}
