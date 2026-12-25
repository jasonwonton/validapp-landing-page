// Localhost demo fixtures for the parent-approval routes, with the server's
// exact shapes and refusals (six7 app/api/parent_approval.py,
// parent_approval_child_phone.py, app/services/parent_photo_check.py). Only
// reachable on the demo with ?under13=1 (the switch is off everywhere else).
// Requests are kept for this tab, so a reload finds them as on the server.
//
// URL params (all optional):
//   u13Policy=disabled   GET /policy answers enabled: false ("My parent is here" stays off)
//   u13Photo=approved    (default) the first photo approves
//   u13Photo=retake      the first photo is a retake with the server's reason; the next approves
//   u13Photo=noface      a retake with no reason (the app's fallback words); the next approves
//   u13Photo=parentcode  photos are "teen/unsure": retake + needs_parent_code until a parent
//                        code is confirmed, then the next photo approves (as the server does)
//   u13Photo=unavailable every photo answers 503 "We couldn't check the photo just now. Please try again."
//   u13Rate=1            every photo answers 429 "Too many photos for now. Please wait a bit and try again."
//   u13Expired=1         the request has expired: a photo answers 400 and /status says "expired"
//   u13SendLimit=1       a code request answers 429 "Too many verification attempts. Try again in a little while."
//   u13Slow=1            the photo check takes 5 s
//   u13Linked=1          the last step answers 400 "A parent is already linked to this account"
// Codes: 123456 confirms; 111111 was used already (400, never 404); any other
// code answers 400 "Invalid or expired code". A number already confirmed on
// the approval answers { is_approved: true }, and no text is sent.
// Any 10-digit number works except 5555550100 for a parent (400 "Use a real
// phone number for parent access." at confirm) and one ending in 5550100 for
// the child (409: it already has an account).

import { demoError } from "../../feature-request.js";

const NOTICE = {
    version: "parent-approval-2026-10-23a",
    title: "Your child wants to join Valid",
    account: "Name, age, phone number, school, and grade.",
    sharing: "Votes, messages, photos, and videos. Contacts too, if they allow it. Friends can see what they share and could screenshot it.",
    connections: "Under 13, they can only add classmates, people in their contacts, or people who have their number saved. Only those people can add them, too. Username search, add links, and QR codes are unavailable. This limit can’t be turned off.",
    privacy: "Stored securely with the providers that run our servers, texts, and notifications. We never sell it.",
    choices: "Read their chats and polls, change what they can do, or delete their account, all from your phone.",
    privacy_url: "https://validapp.lol/privacy-policy.html",
    statement: "I'm their parent or guardian, and I agree.",
};

const STORED = "valid:demo:parent-approvals";
const SAME_NUMBER = "Use your own phone number, not your parent's.";
const NOT_OPEN = "This approval request cannot be changed";
const NUMBER = { "phone": "draft", "child-phone": "approved", "parent-view": "approved" };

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

    /** The three numbers' code routes. */
    function number(found, which, confirming, body) {
        const phone = digits(body?.phone_number);
        const held = which === "child-phone" ? found.childPhone : which === "parent-view" ? found.parentPhone : null;
        if (held && held === phone && found.status === "approved") return confirming ? serialize(found) : { status: "approved", is_approved: true };
        if (which === "parent-view" && params.get("u13Linked") === "1") throw demoError(400, "A parent is already linked to this account");
        if (serialize(found).status !== NUMBER[which]) throw demoError(which === "phone" && !confirming ? 409 : 400, NOT_OPEN);
        if (which === "child-phone" && phone === found.parentPhone && !confirming) throw demoError(400, SAME_NUMBER);
        if (which === "child-phone" && found.childPhone && found.childPhone !== phone) throw demoError(400, "Use the number you confirmed.");
        if (!confirming) {
            if (which === "child-phone" && phone.endsWith("5550100")) throw demoError(409, "An account already exists for this phone number. Use Log In instead.");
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
        if (which !== "child-phone" && phone === "5555550100") throw demoError(400, "Use a real phone number for parent access.");
        found[which === "child-phone" ? "childPhone" : "parentPhone"] = phone;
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
            return { ...NOTICE, enabled, web_signup_enabled: enabled, child_phone_code: true };
        }
        if (!token || !/^pa_[0-9a-f]{64}$/.test(token)) throw demoError(401, "Invalid approval request");
        if (path === "/parent-approvals/request" && method === "POST") {
            if (!body?.consent || body.notice_version !== NOTICE.version) throw demoError(422, "Read the current parent notice and give permission to continue");
            if (!(body.age >= 1 && body.age <= 12) || String(body.device_installation_id || "").length < 8) throw demoError(422, "Validation error");
            const found = { id: crypto.randomUUID(), status: "draft", reason: null, parentPhone: null, childPhone: null, photoDeleted: false, expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() };
            requests.set(token, found);
            return serialize(found);
        }
        const [, which, step] = path.match(/^\/parent-approvals\/(phone|child-phone|parent-view)\/(request|confirm)$/) || [];
        if (which && method === "POST") return number(row(token), which, step === "confirm", body);
        if (path === "/parent-approvals/cancel" && method === "POST") {
            const found = row(token);
            if (!["approved", "withdrawn"].includes(found.status)) throw demoError(400, NOT_OPEN);
            found.status = "withdrawn";
            return null;
        }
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
            const retake = (reason, needsParentCode = false) => ({ ...serialize(found), reason, check: "retake", needs_parent_code: needsParentCode });
            if (photoMode === "parentcode" && !found.parentPhone) {
                return retake("We couldn't confirm this is a parent. Ask your parent to take it, or confirm with their phone.", true);
            }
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
