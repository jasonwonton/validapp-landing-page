// Localhost demo fixtures for the parent-approval routes, with the server's
// exact shapes and refusals (six7 app/api/parent_approval.py,
// parent_approval_view.py, app/services/parent_photo_check.py). Only
// reachable on the demo with ?under13=1 (the switch is off everywhere else).
// Requests are kept for this tab, so a reload finds them as on the server.
//
// URL params (all optional):
//   u13Policy=disabled   GET /policy answers enabled: false ("My parent is here" stays off)
//   u13Photo=approved    (default) the first photo approves
//   u13Photo=retake      the first photo misses the thumbs-up; the next approves
//   u13Photo=unclear     the first two photos don't clearly show an adult; the third approves
//   u13Photo=noface      a retake with no reason (the app's fallback words); the next approves
//   u13Photo=unavailable every photo answers 503 "We couldn't check the photo just now. Please try again."
//   u13Rate=1            every photo answers 429 "Too many photos for now. Please wait a bit and try again."
//   u13Expired=1         the request has expired: a photo answers 400 and /status says "expired"
//   u13SendLimit=1       a code request answers 429 "Too many verification attempts. Try again in a little while."
//   u13Slow=1            the photo check takes 5 s
//   u13Linked=1          the last step answers 400 "A parent is already linked to this account"
// Codes: 123456 confirms; 111111 was used already (400, never 404); any other
// code answers 400 "Invalid or expired code". A number already confirmed on
// the approval answers { is_approved: true }, and no text is sent.
// Any 10-digit number works except 5555550100 (400 "Use a real phone number
// for parent access." at confirm).

import { demoError } from "../../feature-request.js";

const NOTICE = {
    version: "parent-approval-2026-12-24a",
    title: "Your child wants to join Valid",
    account: "Name, age, phone number, school, and grade.",
    sharing: "Votes, messages, photos, and videos. Contacts too, if they allow it. Friends can see what they share and could screenshot it.",
    connections: "Under 13, they can only add classmates, people in their contacts, or people who have their number saved. Only those people can add them, too. Username search, add links, and QR codes are unavailable. This limit can’t be turned off.",
    privacy: "Stored securely with the providers that run our servers, texts, and notifications. We never sell it.",
    choices: "Add your number at the end, and you can read their chats and polls, change what they can do, or delete their account.",
    privacy_url: "https://validapp.lol/privacy-policy.html",
    statement: "I'm their parent or guardian, and I agree.",
};

const STORED = "valid:demo:parent-approvals";
const NOT_CLEAR = "We couldn’t see you clearly. Face the light and take off hats or sunglasses.";
const STILL_NOT_CLEAR = "Still not working? Ask another parent or guardian to take the photo.";
const NOT_OPEN = "This approval request cannot be changed";

export function createDemo() {
    const params = new URLSearchParams(location.search);
    const photoMode = params.get("u13Photo") || "approved";
    const requests = new Map(JSON.parse(sessionStorage.getItem(STORED) || "[]"));
    const save = () => sessionStorage.setItem(STORED, JSON.stringify([...requests]));
    const digits = (value) => String(value || "").replace(/\D/g, "").slice(-10);
    let photos = 0;

    function row(token) {
        const found = requests.get(token);
        if (!found) throw demoError(400, "Approval request not found");
        return found;
    }

    function serialize(found) {
        const expired = params.get("u13Expired") === "1";
        return {
            id: found.id, status: expired && found.status === "draft" ? "expired" : found.status, reason: found.reason,
            monitoring: Boolean(found.parentPhone), photo_deleted: found.photoDeleted, expires_at: found.expiresAt,
        };
    }

    /** The parent's own number, once the account is made. */
    function viewNumber(found, confirming, body) {
        const phone = digits(body?.phone_number);
        if (found.parentPhone && found.parentPhone === phone) return confirming ? serialize(found) : { status: "approved", is_approved: true };
        if (params.get("u13Linked") === "1") throw demoError(400, "A parent is already linked to this account");
        if (found.status !== "approved" || found.parentPhone) throw demoError(400, NOT_OPEN);
        if (!confirming) {
            if (params.get("u13SendLimit") === "1") throw demoError(429, "Too many verification attempts. Try again in a little while.");
            const now = Date.now();
            return {
                phone_number: phone, channel: "sms", status: "pending", attempt_count: 1, check_count: 0,
                last_sent_at: new Date(now).toISOString(), expires_at: new Date(now + 300_000).toISOString(),
                resend_available_at: new Date(now + 60_000).toISOString(), attempt_window_expires_at: new Date(now + 3_600_000).toISOString(),
                attempts_remaining: 4, is_approved: false, can_resend: false, max_attempts_per_window: 5, max_checks_per_session: 10,
            };
        }
        if (!body?.code) throw demoError(422, "Enter the code sent to your phone");
        if (body.code === "111111") throw demoError(400, "Verification code has expired. Request a new code.");
        if (body.code !== "123456") throw demoError(400, "Invalid or expired code");
        if (phone === "5555550100") throw demoError(400, "Use a real phone number for parent access.");
        found.parentPhone = phone;
        return serialize(found);
    }

    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    async function answer(path, options) {
        const method = String(options.method || "GET").toUpperCase();
        const token = options.headers?.["X-Parent-Approval-Token"] || null;
        const body = typeof options.body === "string" ? JSON.parse(options.body) : null;
        await wait(200);
        if (path === "/parent-approvals/policy" && method === "GET") {
            const enabled = params.get("u13Policy") !== "disabled";
            return { ...NOTICE, enabled, web_signup_enabled: enabled, parent_view_last: true };
        }
        if (!token || !/^pa_[0-9a-f]{64}$/.test(token)) throw demoError(401, "Invalid approval request");
        if (path === "/parent-approvals/request" && method === "POST") {
            if (!body?.consent || body.notice_version !== NOTICE.version) throw demoError(422, "Read the current parent notice and give permission to continue");
            if (!(body.age >= 1 && body.age <= 12) || String(body.device_installation_id || "").length < 8) throw demoError(422, "Validation error");
            const found = { id: crypto.randomUUID(), status: "draft", reason: null, parentPhone: null, photoDeleted: false, expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() };
            requests.set(token, found);
            return serialize(found);
        }
        const [, step] = path.match(/^\/parent-approvals\/parent-view\/(request|confirm)$/) || [];
        if (step && method === "POST") return viewNumber(row(token), step === "confirm", body);
        if (path === "/parent-approvals/photo" && method === "POST") {
            const found = row(token);
            if (!(options.body instanceof Blob) || !options.body.size) throw demoError(422, "Take an approval photo first");
            if (options.body.size > 2 * 1024 * 1024) throw demoError(413, "Please use a photo smaller than 2 MB");
            if (params.get("u13Expired") === "1") throw demoError(400, "This approval request has expired. Please start again.");
            if (found.status !== "draft") throw demoError(400, "This approval request cannot accept a photo");
            if (params.get("u13Rate") === "1") throw demoError(429, "Too many photos for now. Please wait a bit and try again.");
            await wait(params.get("u13Slow") === "1" ? 5000 : 900);
            if (photoMode === "unavailable") throw demoError(503, "We couldn't check the photo just now. Please try again.");
            photos += 1;
            found.photoDeleted = true;
            const retake = (reason) => ({ ...serialize(found), reason, check: "retake", needs_parent_code: false });
            if (photoMode === "unclear" && photos < 3) return retake(photos === 1 ? NOT_CLEAR : STILL_NOT_CLEAR);
            if (photoMode === "retake" && photos === 1) return retake("We can't see a thumbs-up. Hold it up next to your face.");
            if (photoMode === "noface" && photos === 1) return retake(null);
            found.status = "approved";
            found.reason = null;
            return { ...serialize(found), check: "passed", needs_parent_code: false };
        }
        if (path === "/parent-approvals/status" && method === "GET") {
            // Deleted after its seven days: the server says expired.
            return requests.has(token) ? serialize(row(token)) : { id: crypto.randomUUID(), status: "expired", reason: null, monitoring: false, photo_deleted: true, expires_at: null };
        }
        throw demoError(404, `No parent-approval demo route for ${method} ${path}`);
    }

    return {
        async request(path, options = {}) {
            try { return await answer(path, options); } finally { save(); }
        },
    };
}
