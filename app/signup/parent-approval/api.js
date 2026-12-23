// The open parent-approval routes (six7 app/api/parent_approval.py), by path
// through app/feature-request.js. No account or cookie is involved: the
// request is named by the capability header
// X-Parent-Approval-Token ("pa_" + 64 hex made on this device). ValidAPI.request
// passes custom headers and a Blob body through unchanged, so no separate
// fetch is needed.

const TOKEN_HEADER = "X-Parent-Approval-Token";

const withToken = (token, extra = {}) => ({ [TOKEN_HEADER]: token, ...extra });

/** GET /api/v1/parent-approvals/policy → the notice plus `enabled`. */
export function fetchPolicy(request) {
    return request("/parent-approvals/policy", { auth: false });
}

/** POST /api/v1/parent-approvals/request {age, device_installation_id, notice_version, consent} → status. */
export function startApproval(request, token, { age, deviceInstallationId, noticeVersion }) {
    return request("/parent-approvals/request", {
        method: "POST", auth: false, headers: withToken(token),
        body: JSON.stringify({ age, device_installation_id: deviceInstallationId, notice_version: noticeVersion, consent: true }),
    });
}

/** POST /api/v1/parent-approvals/phone/request {phone_number, turnstile_token?} → a verification session (resend time, attempts). */
export function requestParentCode(request, token, phoneNumber, turnstileToken = null) {
    return request("/parent-approvals/phone/request", {
        method: "POST", auth: false, headers: withToken(token),
        body: JSON.stringify({ phone_number: phoneNumber, ...(turnstileToken ? { turnstile_token: turnstileToken } : {}) }),
    });
}

/** POST /api/v1/parent-approvals/phone/confirm {phone_number, code} → status, monitoring: true. */
export function confirmParentCode(request, token, phoneNumber, code) {
    return request("/parent-approvals/phone/confirm", {
        method: "POST", auth: false, headers: withToken(token),
        body: JSON.stringify({ phone_number: phoneNumber, code }),
    });
}

/** POST /api/v1/parent-approvals/photo, raw JPEG bytes (≤ 2 MB) → status + check, needs_parent_code. */
export function uploadApprovalPhoto(request, token, jpeg) {
    return request("/parent-approvals/photo", {
        method: "POST", auth: false, headers: withToken(token, { "Content-Type": "image/jpeg" }),
        body: jpeg,
        // The server answers within 12 s once it has the bytes.
        timeoutMs: 30_000,
    });
}

/** GET /api/v1/parent-approvals/status → status. */
export function fetchApprovalStatus(request, token) {
    return request("/parent-approvals/status", { auth: false, headers: withToken(token) });
}
