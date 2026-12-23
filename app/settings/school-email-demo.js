// Localhost demo fixtures for school email (loaded only with ?demo=1 on a
// local host, through feature-request.js). Answers the server's paths with its
// shapes and refusals (six7 app/api/school_email.py); nothing is ever sent.
//
// ?schoolemail=1           this account can verify. The code is 123456.
//             =pending     a code is already out
//             =verified    already verified
//             =ineligible  the server says this account can't verify
//             =gone        switched off since /config was read (404)
// &schoolemailhold=1       a verify waits for window.__validSchoolEmailDemo.release()
//
// Addresses: @unlisted.org not accepted yet, @nomail.org can't get mail,
// limited@ too many codes, flaky@ the first send fails, taken@ already used by
// another account (found only by the right code). Code 000000 has expired.
import { demoError } from "../feature-request.js";
import { addressProblem, normalizedAddress } from "./school-email-model.js";

const CODE = "123456";
const EXPIRED = "000000";
const MAX_CHECKS = 5;

const refuse = (status, code, message, extra = {}) => { throw demoError(status, { code: `school_email_${code}`, message, ...extra }); };

export function createDemo(api) {
    const query = new URLSearchParams(location.search);
    const mode = query.get("schoolemail");
    const requests = [];
    let held = null;
    globalThis.__validSchoolEmailDemo = { requests, release: () => held?.() };
    let challenge = mode === "pending" ? newChallenge("jules@westview.edu", null) : null;
    const failedOnce = new Set();

    function newChallenge(address, requestId) {
        return { id: crypto.randomUUID(), requestId, address, checks: 0, ended: false, sentAt: Date.now() };
    }
    function view() {
        const [local, domain] = challenge.address.split("@");
        return {
            challenge_id: challenge.id, masked_email: `${local[0]}***@${domain}`,
            code_expires_at: new Date(challenge.sentAt + 600_000).toISOString(),
            resend_available_at: new Date(challenge.sentAt + 60_000).toISOString(),
            checks_remaining: MAX_CHECKS - challenge.checks, code_length: CODE.length,
            sender_address: "no-reply@verify.validapp.lol",
        };
    }
    function status() {
        const eligible = mode !== "ineligible";
        if (api.profile.school_email_verified) return { state: "verified", eligible, verified_at: new Date().toISOString(), expires_at: null, domain: "westview.edu", challenge: null };
        if (challenge && !challenge.ended) return { state: "pending", eligible, challenge: view() };
        return { state: "not_verified", eligible, challenge: null };
    }

    function start({ email, request_id: requestId }) {
        const problem = addressProblem(email);
        if (problem === "invalid") refuse(422, "invalid_address", "Enter your full school email address.");
        if (problem === "personal") refuse(422, "personal_provider", "Please use your school email.");
        const address = normalizedAddress(email);
        const [local, domain] = address.split("@");
        if (domain === "unlisted.org") refuse(422, "unsupported_domain", "We can't verify this school email yet.");
        if (domain === "nomail.org") refuse(422, "no_mailbox", "That email address can't get mail. Check it for typos.");
        if (local === "limited") refuse(429, "rate_limited", "Too many codes requested. Try again later.", { retry_after_seconds: 1800 });
        if (local === "flaky" && !failedOnce.has(requestId)) {
            failedOnce.add(requestId);
            refuse(503, "delivery_failed", "We couldn't send the code. Try again.");
        }
        if (challenge?.requestId !== requestId) challenge = newChallenge(address, requestId);
        else if (challenge.ended) refuse(410, "challenge_inactive", "That code is no longer active. Send a new one.");
        return view();
    }

    function verify({ code }) {
        if (challenge.checks >= MAX_CHECKS) refuse(429, "too_many_attempts", "Too many tries. Send a new code.");
        if (code === EXPIRED) refuse(410, "code_expired", "That code expired. Send a new one.");
        challenge.checks += 1;
        if (code !== CODE) {
            if (challenge.checks < MAX_CHECKS) refuse(400, "code_incorrect", "That code isn't right. Try again.", { checks_remaining: MAX_CHECKS - challenge.checks });
            challenge.ended = true;
            refuse(429, "too_many_attempts", "Too many tries. Send a new code.");
        }
        if (challenge.address.startsWith("taken@")) refuse(409, "contact_support", "We couldn't verify this email. Contact support for help.");
        challenge = null;
        api.profile.school_email_verified = true;
        return status();
    }

    return {
        async request(path, options = {}) {
            const method = options.method || "GET";
            const body = options.body ? JSON.parse(options.body) : null;
            requests.push({ method, path, body });
            await new Promise((resolve) => setTimeout(resolve, 60));
            const [, route = ""] = /^\/users\/[^/]+\/school-email(\/.*)?$/.exec(path) || refuse(404, "unknown", "Not found");
            if (method === "DELETE") { api.profile.school_email_verified = false; challenge = null; return status(); }
            if (route === "/events") return null;
            if (mode === "gone") throw demoError(404, "Not found");
            if (method === "GET") return status();
            if (mode === "ineligible") refuse(403, "not_eligible", "School email verification isn't available for this account.");
            if (route === "/challenges") return start(body);
            const [, id, action] = /^\/challenges\/([^/]+)\/(resend|verify)$/.exec(route) || [];
            if (action === "verify" && query.has("schoolemailhold")) await new Promise((resolve) => { held = resolve; });
            if (id !== challenge?.id || (challenge.ended && action === "resend")) refuse(410, "challenge_inactive", "That code is no longer active. Send a new one.");
            if (action === "verify") return verify(body);
            if (Date.now() < challenge.sentAt + 60_000) refuse(429, "resend_cooldown", "Wait a moment before asking for another code.", { retry_after_seconds: 60 });
            Object.assign(challenge, { sentAt: Date.now() });
            return view();
        },
    };
}
