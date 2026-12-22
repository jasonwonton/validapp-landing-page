// Localhost demo fixtures for the parent-approval routes, with the server's
// exact shapes and refusals (six7 app/api/parent_approval.py,
// app/services/parent_photo_check.py). Only reachable on the demo with
// ?under13=1 (the switch is off everywhere else).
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
//   u13SendLimit=1       the parent code request answers 429 "Too many verification attempts. Try again in a little while."
// Parent codes: 123456 confirms; any other code answers 400 "Invalid or expired code".
// Any 10-digit number works except 5555550100 (400 "Use a real phone number for parent access." at confirm).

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

export function createDemo() {
    const params = new URLSearchParams(location.search);
    const photoMode = params.get("u13Photo") || "approved";
    const requests = new Map();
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
            monitoring: Boolean(found.parentVerified), photo_deleted: found.photoDeleted, expires_at: found.expiresAt,
        };
    }

    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    return {
        async request(path, options = {}) {
            const method = String(options.method || "GET").toUpperCase();
            const token = options.headers?.["X-Parent-Approval-Token"] || null;
            const body = typeof options.body === "string" ? JSON.parse(options.body) : null;
            await wait(200);
            if (path === "/parent-approvals/policy" && method === "GET") {
                return { ...NOTICE, enabled: params.get("u13Policy") !== "disabled" };
            }
            if (!token || !/^pa_[0-9a-f]{64}$/.test(token)) throw demoError(401, "Invalid approval request");
            if (path === "/parent-approvals/request" && method === "POST") {
                if (!body?.consent || body.notice_version !== NOTICE.version) throw demoError(422, "Read the current parent notice and give permission to continue");
                if (!(body.age >= 1 && body.age <= 12) || String(body.device_installation_id || "").length < 8) throw demoError(422, "Validation error");
                const found = { id: crypto.randomUUID(), status: "draft", reason: null, parentVerified: false, photoDeleted: false, device: body.device_installation_id, age: body.age, expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() };
                requests.set(token, found);
                return serialize(found);
            }
            if (path === "/parent-approvals/phone/request" && method === "POST") {
                const found = row(token);
                if (serialize(found).status !== "draft") throw demoError(409, "This approval request cannot be changed");
                if (params.get("u13SendLimit") === "1") throw demoError(429, "Too many verification attempts. Try again in a little while.");
                const now = Date.now();
                found.parentPhone = String(body?.phone_number || "").replace(/\D/g, "").slice(-10);
                return {
                    phone_number: found.parentPhone, channel: "sms", status: "pending", attempt_count: 1, check_count: 0,
                    last_sent_at: new Date(now).toISOString(), expires_at: new Date(now + 300_000).toISOString(),
                    resend_available_at: new Date(now + 60_000).toISOString(), attempt_window_expires_at: new Date(now + 3_600_000).toISOString(),
                    attempts_remaining: 4, is_approved: false, can_resend: false, max_attempts_per_window: 5, max_checks_per_session: 10,
                };
            }
            if (path === "/parent-approvals/phone/confirm" && method === "POST") {
                const found = row(token);
                if (!body?.code) throw demoError(422, "Enter the code sent to your phone");
                if (body.code !== "123456") throw demoError(400, "Invalid or expired code");
                if (String(body.phone_number).replace(/\D/g, "").endsWith("5555550100")) throw demoError(400, "Use a real phone number for parent access.");
                if (serialize(found).status !== "draft") throw demoError(400, "This approval request cannot be changed");
                found.parentVerified = true;
                return serialize(found);
            }
            if (path === "/parent-approvals/photo" && method === "POST") {
                const found = row(token);
                if (!(options.body instanceof Blob) || !options.body.size) throw demoError(422, "Take an approval photo first");
                if (options.body.size > 2 * 1024 * 1024) throw demoError(413, "Please use a photo smaller than 2 MB");
                if (params.get("u13Expired") === "1") throw demoError(400, "This approval request has expired. Please start again.");
                if (found.status !== "draft") throw demoError(400, "This approval request cannot accept a photo");
                if (params.get("u13Rate") === "1") throw demoError(429, "Too many photos for now. Please wait a bit and try again.");
                await wait(900);
                if (photoMode === "unavailable") throw demoError(503, "We couldn't check the photo just now. Please try again.");
                photos += 1;
                found.photoDeleted = true;
                const retake = (reason, needsParentCode = false) => ({ ...serialize(found), reason, check: "retake", needs_parent_code: needsParentCode });
                if (photoMode === "parentcode" && !found.parentVerified) {
                    return retake("We couldn't confirm this is a parent. Ask your parent to take it, or confirm with their phone.", true);
                }
                if (photoMode === "retake" && photos === 1) return retake("We can't see a thumbs-up. Hold it up next to your face.");
                if (photoMode === "noface" && photos === 1) return retake(null);
                found.status = "approved";
                found.reason = null;
                return { ...serialize(found), check: "passed", needs_parent_code: false };
            }
            if (path === "/parent-approvals/status" && method === "GET") return serialize(row(token));
            throw demoError(404, `No parent-approval demo route for ${method} ${path}`);
        },
    };
}
