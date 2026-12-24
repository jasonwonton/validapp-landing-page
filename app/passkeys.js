import { authError, checkPasskeyEnvironment, requestAuthChallenge, passkeySecurityFailure, completePasskeySignInSafely, retryPasskeySetup } from './auth-reliability.js';

export const PASSKEY_SETUP_NOT_COMPLETED_MESSAGE = "Passkey setup was canceled or timed out. Try again when you’re ready.";

function normalizeBase64(value) {
    const standard = value.replace(/-/g, "+").replace(/_/g, "/");
    return standard + "=".repeat((4 - (standard.length % 4)) % 4);
}

function base64ToBytes(value) {
    const binary = atob(normalizeBase64(value));
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function bytesToBase64(value) {
    if (!value) return null;
    const bytes = new Uint8Array(value);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
}

// The passkey sheet, timed. Its diagnostics tell a cancel (quick), a timeout
// (the whole timeout) and a sheet that never opened (instant, often after the
// tap's user activation ran out) apart: the DOMException name, how long the
// sheet was up, and whether the page still had the tap's activation.
async function runPasskeySheet(stage, call) {
    const activation = navigator.userActivation ? (navigator.userActivation.isActive ? "active" : "lost") : "unknown";
    const startedAt = performance.now();
    try {
        return await call();
    } catch (error) {
        const sheet = {
            name: /^[A-Za-z]{1,40}$/.test(String(error?.name || "")) ? error.name : "other",
            elapsedMs: Math.max(0, Math.round(performance.now() - startedAt)),
            activation,
        };
        if (error?.name === "NotAllowedError" || error?.name === "SecurityError") throw Object.assign(error, { passkeySheet: sheet });
        // Any other browser failure (InvalidStateError, NotReadableError,
        // UnknownError...) is reported as this step's, not as "request_failed";
        // the person sees the same words as before.
        throw Object.assign(error ?? new Error("Passkey failed"), { stage, passkeySheet: { ...sheet, code: "passkey_failed" } });
    }
}

// A sign-in challenge fetched before the tap (when the signed-out screen or
// the sign-in sheet opens), so "Sign in" goes straight to the browser's
// passkey sheet: Safari refuses the sheet once the tap's user activation has
// passed, and a challenge fetch on a slow network can outlast it. Sign-in
// only: a sign-up challenge is the funnel's "Started a passkey" step and the
// held-passkey reuse counts from when it was issued.
// The server keeps a challenge 300 s; the sheet can take 60 s more, so an
// early one is used only within 3.5 minutes of the server's answer.
const EARLY_CHALLENGE_MAX_AGE_MS = 210 * 1000;
let earlyChallenge = null;

function earlyChallengeFresh(entry) {
    return entry.answeredAt === null || Date.now() - entry.answeredAt < EARLY_CHALLENGE_MAX_AGE_MS;
}

export function prefetchSignInChallenge(api) {
    if (earlyChallenge && !earlyChallenge.failed && earlyChallengeFresh(earlyChallenge)) return;
    const entry = { answeredAt: null, failed: false };
    entry.promise = api.getPasskeyChallenge({ quietDiagnostics: true }).then((challenge) => {
        entry.answeredAt = Date.now();
        if (challenge?.challenge) return challenge;
        entry.failed = true;
        return null;
    }, () => {
        entry.failed = true;
        return null;
    });
    earlyChallenge = entry;
}

// Signed in, signed out or another account: an early challenge is not carried over.
export function clearEarlyChallenge() {
    earlyChallenge = null;
}

async function takeEarlySignInChallenge() {
    const entry = earlyChallenge;
    earlyChallenge = null;
    if (!entry) return null;
    const challenge = await entry.promise;
    return challenge && earlyChallengeFresh(entry) ? challenge : null;
}

export function passkeysSupported() {
    return Boolean(window.PublicKeyCredential && navigator.credentials);
}

async function createRegistrationCredential(options) {
    await checkPasskeyEnvironment(options.rpId);
    let credential;
    try {
        credential = await runPasskeySheet("credential_create", () => navigator.credentials.create({
            publicKey: {
                challenge: base64ToBytes(options.challenge),
                rp: { id: options.rpId, name: options.rpName },
                user: {
                    id: new TextEncoder().encode(options.userId),
                    name: options.userName,
                    displayName: options.userName,
                },
                pubKeyCredParams: [
                    { type: "public-key", alg: -7 },
                    { type: "public-key", alg: -257 },
                ],
                authenticatorSelection: {
                    residentKey: "required",
                    requireResidentKey: true,
                    userVerification: "required",
                },
                timeout: 60_000,
                attestation: "none",
            },
        }));
    } catch (error) {
        const sheet = { passkeySheet: error?.passkeySheet };
        if (error?.name === "NotAllowedError") throw Object.assign(authError("passkey_not_completed", PASSKEY_SETUP_NOT_COMPLETED_MESSAGE, "credential_create"), sheet);
        if (error?.name === "SecurityError") throw Object.assign(await passkeySecurityFailure(options.rpId, 'credential_create'), sheet);
        throw error;
    }
    if (!credential?.response) throw new Error("The browser did not create a passkey.");
    return {
        userId: options.userId,
        credentialId: bytesToBase64(credential.rawId),
        publicKey: bytesToBase64(credential.response.getPublicKey?.()) || "",
        attestationObject: bytesToBase64(credential.response.attestationObject),
        clientDataJSON: bytesToBase64(credential.response.clientDataJSON),
    };
}

export async function signInWithPasskey(api, complete = action => action(), sharedComputer = () => false) {
    return retryPasskeySetup(() => signInWithPasskeyOnce(api, complete, sharedComputer));
}

async function signInWithPasskeyOnce(api, complete, sharedComputer) {
    await checkPasskeyEnvironment();
    if (!passkeysSupported()) {
        throw new Error("This browser does not support passkeys. Try Chrome or Safari on a recent device.");
    }

    const challenge = await takeEarlySignInChallenge()
        || await requestAuthChallenge(() => api.getPasskeyChallenge(), 'signin_challenge');
    await checkPasskeyEnvironment(challenge.rpId);
    const allowCredentials = challenge.allowCredentials?.map((credentialId) => ({
        id: base64ToBytes(credentialId),
        type: "public-key",
        transports: ["internal", "hybrid"],
    }));

    let credential;
    try {
        credential = await runPasskeySheet("credential_get", () => navigator.credentials.get({
            publicKey: {
                challenge: base64ToBytes(challenge.challenge),
                rpId: challenge.rpId,
                allowCredentials: allowCredentials || [],
                timeout: challenge.timeout || 60_000,
                userVerification: "required",
            },
        }));
    } catch (error) {
        const sheet = { passkeySheet: error?.passkeySheet };
        if (error?.name === "NotAllowedError") {
            throw Object.assign(authError("passkey_not_completed", "Passkey sign-in was canceled, timed out, or no matching passkey was available. Try again and choose the device or password manager where you saved it.", "credential_get"), sheet);
        }
        if (error?.name === "SecurityError") {
            const localLoopback = ["127.0.0.1", "localhost"].includes(window.location.hostname);
            if (localLoopback) {
                throw new Error("Valid passkeys belong to six7.lol and cannot be used from 127.0.0.1. Open https://six7.lol:8443/app/ on your phone.");
            }
            throw Object.assign(await passkeySecurityFailure(challenge.rpId, 'credential_get'), sheet);
        }
        throw error;
    }

    if (!credential?.response) {
        throw new Error("The browser did not return a passkey response.");
    }

    return complete(() => completePasskeySignInSafely(api, {
        credentialId: bytesToBase64(credential.rawId),
        authenticatorData: bytesToBase64(credential.response.authenticatorData),
        signature: bytesToBase64(credential.response.signature),
        clientDataJSON: bytesToBase64(credential.response.clientDataJSON),
        userHandle: bytesToBase64(credential.response.userHandle),
        correlationId: challenge.correlationId || null,
        ...(sharedComputer() && { shared_computer: true }),
        ...(credential.authenticatorAttachment === "cross-platform" && { from_phone: true }),
    }, credential.response.userHandle ? new TextDecoder().decode(credential.response.userHandle) : null));
}

export async function createSignupPasskey(api, username) {
    await checkPasskeyEnvironment();
    if (!passkeysSupported()) {
        throw new Error("This browser does not support passkeys. Try current Chrome, Safari, or Edge.");
    }
    return retryPasskeySetup(async () => {
        const options = await requestAuthChallenge(() => api.getWebSignupChallenge(username), 'signup_challenge');
        return createRegistrationCredential(options);
    });
}

export async function createAdditionalPasskey(api, userId) {
    if (!passkeysSupported()) {
        throw new Error("This browser does not support passkeys. Try current Chrome, Safari, or Edge.");
    }
    const options = await requestAuthChallenge(() => api.getPasskeyRegistrationChallenge(userId), 'register_challenge');
    const registration = await createRegistrationCredential(options);
    await api.registerPasskey(registration);
    return registration;
}
