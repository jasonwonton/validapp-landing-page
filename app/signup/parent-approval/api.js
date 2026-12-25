// The open parent-approval routes (six7 app/api/parent_approval.py and
// parent_approval_view.py), by path through app/feature-request.js. No account
// or cookie is involved: the request is named by the capability header
// X-Parent-Approval-Token ("pa_" + 64 hex made on this device). ValidAPI.request
// passes custom headers and a Blob body through unchanged, so no separate
// fetch is needed.

const TOKEN_HEADER = "X-Parent-Approval-Token";

const withToken = (token, extra = {}) => ({ [TOKEN_HEADER]: token, ...extra });
/** The bot check of a request whose body has no place for it (six7 parent_approval_web.py). */
const withCheck = (token, check, extra = {}) => withToken(token, { ...extra, ...(check ? { "X-Turnstile-Token": check } : {}) });

/** GET /api/v1/parent-approvals/policy → the notice plus `enabled`, `web_signup_enabled` and `parent_view_last`. */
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

/** POST /api/v1/parent-approvals/photo, raw JPEG bytes (≤ 2 MB) → status + check, reason. */
export function uploadApprovalPhoto(request, token, jpeg, turnstileToken = null) {
    return request("/parent-approvals/photo", {
        method: "POST", auth: false,
        headers: withCheck(token, turnstileToken, { "Content-Type": "image/jpeg" }),
        body: jpeg,
        // The server answers within 12 s once it has the bytes.
        timeoutMs: 30_000,
    });
}

/**
 * GET /api/v1/parent-approvals/status → status. A request deleted after its
 * seven days is over: the server says so, or 400 (this route's only one).
 */
export async function fetchApprovalStatus(request, token) {
    try {
        return await request("/parent-approvals/status", { auth: false, headers: withToken(token) });
    } catch (error) {
        if (Number(error?.status) === 400) return { status: "expired", reason: null };
        throw error;
    }
}

/**
 * Once the account is made: a code to the parent's own number.
 * POST …/parent-view/request {phone_number, turnstile_token} → a verification
 * session (resend time, attempts), or { is_approved: true } for a number
 * confirmed before.
 */
export function requestViewCode(request, token, phoneNumber, turnstileToken = null) {
    return request("/parent-approvals/parent-view/request", {
        method: "POST", auth: false, headers: withToken(token),
        body: JSON.stringify({ phone_number: phoneNumber, ...(turnstileToken ? { turnstile_token: turnstileToken } : {}) }),
    });
}

/** POST …/parent-view/confirm {phone_number, code} → status. */
export function confirmViewCode(request, token, phoneNumber, code) {
    return request("/parent-approvals/parent-view/confirm", {
        method: "POST", auth: false, headers: withToken(token),
        body: JSON.stringify({ phone_number: phoneNumber, code }),
    });
}
