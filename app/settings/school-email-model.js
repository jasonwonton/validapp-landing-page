// Verify your school email, without the DOM: the iPhone's words, address
// checks, who sees the entry points, and one run of the sheet
// (SchoolEmailVerificationModel.swift, SchoolEmailAddress.swift,
// SchoolEmailAPI.swift; server: six7 app/api/school_email.py).
// The address and the code live only here, in memory, and leave only in a
// request body: never in a path, a log or browser storage.

const DEFAULT_SENDER = "no-reply@verify.validapp.lol";
const sender = (address) => {
    const trimmed = typeof address === "string" ? address.trim() : "";
    return trimmed.includes("@") ? trimmed : DEFAULT_SENDER;
};

export const COPY = Object.freeze({
    // The profile row and its badge.
    verify: "Verify school email",
    verifyLabel: "Verify school email, optional",
    hint: "Tap to verify",
    dismissHint: "Dismiss hint",
    badge: "School email verified",
    badgeLabel: "School email verified, more information",
    explanation: "This account confirmed access to an eligible school email address. It does not verify identity, age, or which school the person attends.",
    explanationOptional: "School email verification is optional.",
    done: "Done",
    close: "Close",
    // Settings.
    settingsTitle: "School email",
    settingsVerify: "Optional: verify your school email",
    settingsVerified: "Verified · tap to remove",
    removeTitle: "Remove school email verification?",
    removeMessage: "Your School email verified badge goes away. You can verify again later.",
    remove: "Remove verification",
    cancel: "Cancel",
    removeFailed: "Couldn't remove it",
    removeFailedDetail: "Try again in a moment.",
    ok: "OK",
    // The sheet.
    emailTitle: "Verify your school email",
    emailDetail: "Verify with your school email.",
    emailPlaceholder: "you@school.org",
    emailLabel: "School email",
    emailPrivate: "Your email won't be shown to other users.",
    send: "Send code",
    notNow: "Not now",
    noSchoolEmail: "Don't have a school email?",
    requestSchool: "Request my school",
    requestedSchool: "Thanks, we'll look into it.",
    codeTitle: "Enter your code",
    codeDetail: (length, maskedEmail) => `We sent a ${length}-digit code to ${maskedEmail}.`,
    codePlaceholder: "Code",
    codeLabel: "Verification code",
    spamHint: (address) => `Don't see it? Check your spam or junk folder. It comes from ${sender(address)}.`,
    didntGetIt: "Didn't get it?",
    didntGetItBody: (address) => `Check your Spam or Junk folder, and Quarantine, for an email from ${sender(address)}. `
        + "Some schools block email from outside the school. If yours does, the code won't arrive. "
        + "You can still use Valid without the badge.",
    verifyCode: "Verify",
    resend: "Resend code",
    resendIn: (seconds) => `Resend code in ${seconds}s`,
    changeEmail: "Change email",
    useDifferentEmail: "Use a different email",
    verified: "School email verified!",
    noneTitle: "No school email?",
    noneBody: "You can still use everything on Valid. School email verification is completely optional. We're exploring more ways to verify schools.",
    // What went wrong.
    personal: "Please use your school email. Personal email addresses can't be used for verification.",
    invalid: "Enter your full school email address.",
    unsupported: "We can't verify this school email yet. Check the address and try again.",
    noMailbox: "That email address can't get mail. Check it for typos.",
    contactSupport: "We couldn't verify this email. Contact support for help.",
    incorrect: "That code isn't right. Try again.",
    expired: "That code expired. Send a new one.",
    tooManyAttempts: "Too many tries. Send a new code.",
    deliveryFailed: "We couldn't send the code. Try again.",
    rateLimited: "Too many tries for now. Try again later.",
    unavailable: "School email verification isn't available right now.",
    connection: "Check your connection and try again.",
    other: "Something went wrong. Try again.",
});

// MARK: - The address (SchoolEmailAddress)

/** Used until the server's list (`school_email_personal_providers`) arrives. */
export const FALLBACK_PERSONAL_PROVIDERS = [
    "gmail.com", "googlemail.com", "yahoo.com", "outlook.com", "hotmail.com", "live.com",
    "msn.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com",
];

/** The address as it is sent: trimmed, its domain lowercased, no trailing dot. Null when it isn't one. */
export function normalizedAddress(raw) {
    const trimmed = String(raw ?? "").trim();
    const at = trimmed.lastIndexOf("@");
    if (at < 1 || /[\s\p{Cc}\p{Cf}]/u.test(trimmed)) return null;
    const local = trimmed.slice(0, at);
    const domain = trimmed.slice(at + 1).toLowerCase().replace(/\.$/, "");
    if (local.includes("@") || /[^\x00-\x7f]/.test(local)) return null;
    const labels = domain.split(".");
    if (labels.length < 2 || labels.some((label) => !label || label.startsWith("-") || label.endsWith("-"))) return null;
    return `${local}@${domain}`;
}

/** "invalid", "personal", or null when it may be sent. A provider matches exactly or as a parent domain. */
export function addressProblem(raw, personalProviders) {
    const address = normalizedAddress(raw);
    if (!address) return "invalid";
    const domain = address.slice(address.lastIndexOf("@") + 1);
    const providers = Array.isArray(personalProviders) && personalProviders.length ? personalProviders : FALLBACK_PERSONAL_PROVIDERS;
    return providers.some((provider) => {
        const name = String(provider).toLowerCase();
        return domain === name || domain.endsWith(`.${name}`);
    }) ? "personal" : null;
}

// MARK: - Who sees what (SchoolEmailOwnerState, SchoolEmailSettingsRow)

/** 13 and up; an unknown birth date leaves it to the server. */
export function ageAllowsVerification(dateOfBirth, today = new Date()) {
    const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateOfBirth ?? "")) || [];
    if (!year) return true;
    const hadBirthday = today.getMonth() + 1 > Number(month) || (today.getMonth() + 1 === Number(month) && today.getDate() >= Number(day));
    return today.getFullYear() - Number(year) - (hadBirthday ? 0 : 1) >= 13;
}

/**
 * The entry points for the signed-in account.
 * @param {boolean} unavailable the server said this account can't verify
 * @returns {{ profile: "hidden"|"verify"|"verified", settings: "hidden"|"verify"|"verified" }}
 */
export function entryPoints({ config, profile, unavailable = false, today }) {
    const verified = profile?.school_email_verified === true;
    const mayVerify = Boolean(profile) && !verified && !unavailable && config?.school_email_verification_enabled === true
        && ageAllowsVerification(profile.date_of_birth, today);
    const open = mayVerify ? "verify" : "hidden";
    return {
        profile: verified && config?.school_email_badge_enabled === true ? "verified" : open,
        // Removing works with every switch off.
        settings: verified ? "verified" : open,
    };
}

// MARK: - The server (SchoolEmailAPI)

function readChallenge(value) {
    const expiresAt = Date.parse(value?.code_expires_at);
    const resendAt = Date.parse(value?.resend_available_at);
    if (!value?.challenge_id || typeof value.masked_email !== "string" || !Number.isFinite(expiresAt) || !Number.isFinite(resendAt)) return null;
    return {
        id: String(value.challenge_id), maskedEmail: value.masked_email, expiresAt, resendAt,
        codeLength: Number.isInteger(value.code_length) && value.code_length > 0 ? value.code_length : 6,
        senderAddress: value.sender_address,
    };
}

/** The routes for one account. `request(path, options)` is ValidAPI.request, or the demo's. */
export function schoolEmailRoutes(request, userId) {
    const base = `/users/${encodeURIComponent(userId)}/school-email`;
    const post = (path, body) => request(`${base}${path}`, { method: "POST", ...(body && { body: JSON.stringify(body) }) });
    const challenge = (id) => `/challenges/${encodeURIComponent(id)}`;
    return {
        status: () => request(base, { cache: "no-store" }),
        start: (email, requestId) => post("/challenges", { email, request_id: requestId }),
        resend: (id) => post(`${challenge(id)}/resend`),
        verify: (id, code) => post(`${challenge(id)}/verify`, { code }),
        remove: () => request(base, { method: "DELETE" }),
        /** Aggregate counts only. Fire and forget. */
        record: (event, email) => Promise.resolve(post("/events", { event, ...(email && { email }) })).then(() => null, () => null),
    };
}

// `keeps`: the retry is the same submit, so a lost answer never sends a second email.
const OUTCOMES = {
    school_email_not_eligible: { unavailable: true },
    school_email_invalid_address: { message: COPY.invalid },
    school_email_personal_provider: { message: COPY.personal },
    school_email_unsupported_domain: { message: COPY.unsupported, offersRequest: true },
    school_email_no_mailbox: { message: COPY.noMailbox },
    school_email_rate_limited: { message: COPY.rateLimited },
    school_email_resend_cooldown: { message: COPY.rateLimited },
    school_email_too_many_attempts: { message: COPY.tooManyAttempts },
    school_email_code_incorrect: { message: COPY.incorrect },
    school_email_code_expired: { message: COPY.expired },
    school_email_challenge_inactive: { message: COPY.expired },
    school_email_contact_support: { message: COPY.contactSupport },
    school_email_delivery_failed: { message: COPY.deliveryFailed, keeps: true },
    school_email_unavailable: { message: COPY.unavailable, keeps: true },
};

/** What a failed request means for the sheet. Never the raw error. */
export function outcomeOf(error) {
    const detail = error?.detail && typeof error.detail === "object" ? error.detail : {};
    if (Object.hasOwn(OUTCOMES, detail.code ?? "")) return OUTCOMES[detail.code];
    switch (error?.status) {
    case 404: return { unavailable: true };
    case 429: return { message: COPY.rateLimited };
    case 503: return { message: COPY.unavailable, keeps: true };
    // ValidAPI: 0 is no connection, 408 its own time-out.
    case undefined: case 0: case 408: return { message: COPY.connection, keeps: true };
    default: return { message: typeof detail.message === "string" && detail.message ? detail.message : COPY.other, keeps: true };
    }
}

// MARK: - One run of the sheet (SchoolEmailVerificationModel)

/** After a send with no code typed, before "Didn't get it?" shows. */
export const DIDNT_GET_IT_MS = 45_000;
const SERVER_RESEND_COOLDOWN_MS = 60_000;

/**
 * @param {object} options
 * @param {() => boolean} options.alive the account this run belongs to is still signed in; once
 *   false, no answer changes anything
 * @param {() => void} options.onChange the sheet redraws
 * @param {(how: { justNow: boolean }) => void} options.onVerified the server says verified: by this
 *   code just now, or already (elsewhere) when the sheet opened
 */
export function createVerification({
    routes, personalProviders, alive = () => true, onChange = () => {}, onVerified = () => {},
    now = Date.now, later = (run, ms) => setTimeout(run, ms), cancel = (timer) => clearTimeout(timer), uuid = () => crypto.randomUUID(),
}) {
    // step: loading, email, code, verified or unavailable.
    const state = { step: "loading", challenge: null, working: false, error: "", offersRequest: false, requested: false, didntGetItDue: false, email: "", code: "" };
    let submit = null; // { email, id }: stable across retries of one address.
    let timer = null;
    let closed = false; // An answer after that still counts (a verified badge shows), but nothing waits on it.

    function showStep(step, challenge = null, sentAt = null) {
        cancel(timer);
        Object.assign(state, { step, challenge, didntGetItDue: false });
        if (!challenge || closed) return;
        const due = () => {
            state.didntGetItDue = true;
            if (alive()) onChange();
        };
        const wait = sentAt + DIDNT_GET_IT_MS - now();
        if (wait > 0) timer = later(due, wait);
        else state.didntGetItDue = true;
    }

    function fail(error) {
        const outcome = outcomeOf(error);
        if (outcome.unavailable) showStep("unavailable");
        else state.error = outcome.message;
        if (outcome.offersRequest) state.offersRequest = true;
        return outcome;
    }

    /** One request at a time; `apply` and `failed` run only for the same account. */
    async function work(send, apply, failed = fail) {
        state.error = "";
        state.working = true;
        onChange();
        let answer, error;
        try { answer = await send(); }
        catch (caught) { error = caught || {}; }
        if (!alive()) return;
        state.working = false;
        if (error) failed(error);
        else apply(answer);
        onChange();
    }

    function showNewCode(answer) {
        const challenge = readChallenge(answer);
        if (!challenge) { state.error = COPY.deliveryFailed; return; }
        state.code = "";
        showStep("code", challenge, now());
    }

    const resendWait = () => state.challenge ? Math.max(0, Math.ceil((state.challenge.resendAt - now()) / 1000)) : 0;
    const canSend = () => !state.working && Boolean(state.email.trim());
    const canVerify = () => state.step === "code" && !state.working && state.code.length === state.challenge.codeLength;

    return {
        state,
        resendWait, canSend, canVerify,
        showsDidntGetIt: () => state.step === "code" && state.didntGetItDue && state.code.length < state.challenge.codeLength,
        setEmail(value) { state.email = String(value); },
        /** Digits only, at most the code's length (a pasted "123 456" works). */
        setCode(value) { state.code = String(value).replace(/[^0-9]/g, "").slice(0, state.challenge?.codeLength ?? 0); },

        async load() {
            let status;
            try { status = await routes.status(); }
            catch (error) {
                // The email step works without the status.
                if (alive()) { showStep(outcomeOf(error).unavailable ? "unavailable" : "email"); onChange(); }
                return;
            }
            if (!alive()) return;
            const challenge = readChallenge(status?.challenge);
            if (status?.eligible === false) showStep("unavailable");
            else if (status?.state === "verified") { showStep("verified"); onVerified({ justNow: false }); }
            else if (status?.state === "pending" && challenge?.expiresAt > now()) {
                showStep("code", challenge, Math.min(now(), challenge.resendAt - SERVER_RESEND_COOLDOWN_MS));
            } else showStep("email");
            onChange();
        },

        /** A personal provider or a malformed address never reaches the network. */
        async sendCode() {
            if (!canSend()) return;
            Object.assign(state, { error: "", offersRequest: false, requested: false });
            const problem = addressProblem(state.email, personalProviders);
            if (problem) {
                state.error = COPY[problem];
                onChange();
                return;
            }
            const email = normalizedAddress(state.email);
            if (submit?.email !== email) submit = { email, id: uuid() };
            const { id } = submit;
            await work(() => routes.start(email, id), showNewCode, (error) => {
                if (!fail(error).keeps) submit = null;
            });
        },

        async verify() {
            if (!canVerify()) return;
            await work(() => routes.verify(state.challenge.id, state.code), (status) => {
                if (status?.state !== "verified") { state.error = COPY.incorrect; return; }
                submit = null;
                showStep("verified");
                onVerified({ justNow: true });
            });
        },

        async resend() {
            if (state.step !== "code" || state.working || resendWait() > 0) return;
            await work(() => routes.resend(state.challenge.id), showNewCode);
        },

        /** Back to the address, which is kept. */
        changeEmail() {
            Object.assign(state, { error: "", code: "" });
            showStep("email");
            onChange();
        },

        requestSchool() {
            const email = normalizedAddress(state.email);
            if (!state.offersRequest || state.requested || !email) return;
            state.requested = true;
            void routes.record("domain_requested", email);
            onChange();
        },

        /** The sheet closed: nothing typed is kept. */
        dispose() {
            closed = true;
            cancel(timer);
            Object.assign(state, { email: "", code: "" });
            submit = null;
        },
    };
}
