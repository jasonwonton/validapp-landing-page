// The For You profile setup's rules and words, word for word from the iPhone
// (six7 ios ViewModels/Profile/ForYouProfileSetupModel.swift,
// PostingIdentitiesModel.swift, Views/Profile/ForYouProfileSetupScreen.swift,
// ForYouProfileComponents.swift, ForYouProfilesWhy.swift,
// Views/Settings/BioSafetyHint.swift, Six7Core People/AddLinks.swift).
// No DOM here: the node tests read it directly.

export const SETUP_COPY = {
    title: "Your For You profile",
    notNow: "Not now",
    mainRole: "Main profile",
    mainRoleDetail: "friends, school, polls",
    forYouRole: "For You profile",
    forYouRoleDetail: "posts and followers",
    loadFailed: "Couldn't load your For You profiles.",
    loadFailedConnection: "Couldn't load your For You profiles. Check your connection and try again.",
    confirmFailed: "Couldn't confirm your For You profile. Try again.",
    choiceFailed: "Couldn't confirm your choice. Try again.",
    tryAgain: "Try again",
    handle: "Handle",
    handlePlaceholder: "handle",
    bio: "Bio",
    bioPlaceholder: "Add a bio",
    bioSafety: "For your safety, don't put your age, last name, school, phone number or where you live. No curse words, and leave out \"single\".",
    mainPhotoLabel: "Your main photo · people who see this profile see it",
    photoLabel: "Photo",
    mainPhotoFailed: "Couldn't load your main photo.",
    retry: "Retry",
    useThisPhoto: "Use this photo",
    chooseAnother: "Choose another",
    choosePhoto: "Choose a photo",
    noPhoto: "No photo",
    teenDefault: "Your profile is private. Only followers you approve see your posts.",
    sharedLogin: "Your profiles share one login.",
    createYourProfile: "Create your profile",
    pendingSaved: "Your request is saved. Retry to check whether it finished.",
    continueWithoutPhoto: "Continue without the photo",
    chooseTitle: "Choose your For You profile",
    use: "Use",
    createAnother: "Create another profile",
    invalidHandle: "Use 3–30 letters, numbers or underscores, with periods between characters.",
    photoTooLarge: "That photo is too large. Choose another.",
    bioTooLong: "Your bio can be up to 160 characters.",
    requestNotSaved: "Couldn't save your request on this phone. Try again.",
    photoUnreadable: "Couldn't read that photo. Choose another one.",
    photoUnprepared: "Couldn't prepare that photo. Choose another one.",
    cropTitle: "Choose your profile photo",
    cropInstructions: "Pinch to zoom and drag to frame your photo.",
    // ForYouProfileCopy
    ageRefusal: "For You profiles are for 13 and up. Your posts go to your friends.",
    audienceLocked: "A parent setting keeps this to followers.",
    audienceNotAllowed: "This profile can't post to that audience. Choose another.",
    parentOff: "A parent turned off For You profiles.",
    // ForYouProfilesWhyCopy
    whyLink: "Why separate?",
    whyTitle: "Why For You profiles are separate",
    whyPoints: [
        ["people", "Your main profile is for people you know. Friends, classmates, polls, Mementos and chats stay there."],
        ["globe", "For You can be public. Make it a spam account, keep it private, or use your full name. It's up to you."],
        ["personPlus", "Someone who follows your For You profile doesn't see your Stories."],
        ["stack", "You can make up to 5 For You profiles, each with its own name, photo, posts and followers."],
    ],
    gotIt: "Got it",
    // PostingIdentityCreateSheet (Create another, from Manage profiles).
    newProfileTitle: "New For You profile",
    cancel: "Cancel",
    finishFirst: (username) => `Finish creating @${username} before starting another profile.`,
};

export const MAX_PROFILES = 5;
export const MAX_BIO = 160;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
/** ForYouPrivacyDefaults.startsPrivate: no one (Jason, 2026-10-29). */
export const STARTS_PRIVATE = false;

/** ValidUsername.isValid: 3–30 of a-z 0-9 _, periods only between them. */
export function isValidHandle(text) {
    const value = String(text ?? "");
    if (value.length < 3 || value.length > 30) return false;
    return /^[a-z0-9_]+(\.[a-z0-9_]+)*$/.test(value);
}

/** ForYouFirstRunCard.normalizedHandle: trimmed, lowercased, no "@". */
export function normalizedHandle(text) {
    return String(text ?? "").trim().toLowerCase().replaceAll("@", "");
}

/** "Create @maya", or "Create your profile" with no handle. */
export function createTitle(handle) {
    const normalized = normalizedHandle(handle);
    return normalized ? `Create @${normalized}` : SETUP_COPY.createYourProfile;
}

export function errorCode(error) {
    const detail = error?.detail;
    return (detail && typeof detail === "object" ? detail.code || detail.detail?.code : null) || null;
}

/** The server's own words (APIError.detail on the iPhone). */
export function errorDetail(error) {
    const detail = error?.detail;
    if (typeof detail === "string" && detail.trim()) return detail.trim();
    if (detail && typeof detail === "object" && typeof detail.message === "string" && detail.message.trim()) return detail.message.trim();
    return typeof error?.message === "string" && error.message.trim() ? error.message.trim() : null;
}

/** ForYouProfileCopy.message(for:): a For You profile refusal, or null. */
export function refusalMessage(error) {
    return {
        for_you_profile_age: SETUP_COPY.ageRefusal,
        for_you_profile_audience_locked: SETUP_COPY.audienceLocked,
        for_you_profile_audience: SETUP_COPY.audienceNotAllowed,
        for_you_profile_parent_off: SETUP_COPY.parentOff,
    }[errorCode(error)] || null;
}

/**
 * PostingIdentitiesModel.send's failure: only refusals that prove nothing was
 * made clear the saved request; anything else keeps it for Retry.
 */
export function creationFailure(error, username) {
    const code = errorCode(error);
    const status = Number(error?.status) || 0;
    const final = (status === 409 && ["username_taken", "limit_reached"].includes(code))
        || (status === 400 && ["invalid_username", "invalid_bio"].includes(code))
        || (status === 403 && code === "for_you_profile_age");
    if (final) return { final: true, message: refusalMessage(error) || errorDetail(error) || SETUP_COPY.invalidHandle };
    return { final: false, message: `Couldn't finish creating @${username}. Retry to check the same request.` };
}

/** What a create is checked for before it is sent (PostingIdentitiesModel.create). */
export function checkDraft({ handle, bio, photoBytes = 0 }) {
    const username = String(handle ?? "").trim().toLowerCase();
    if (!isValidHandle(username)) return { ok: false, message: SETUP_COPY.invalidHandle };
    if (photoBytes > MAX_PHOTO_BYTES) return { ok: false, message: SETUP_COPY.photoTooLarge };
    const reviewed = String(bio ?? "").trim();
    if (reviewed.length > MAX_BIO) return { ok: false, message: SETUP_COPY.bioTooLong };
    return { ok: true, username, bio: reviewed || null };
}

/**
 * ForYouProfileSetupModel.load: where setup stands from the selection and
 * the account's profiles. Phases: create, choose, ready, friendsOnly,
 * unavailable.
 */
export function setupPhase(selection, profiles) {
    const mode = selection?.for_you_mode;
    if (mode === "watch_only" || mode === "friends_only") return { phase: "friendsOnly" };
    const sorted = [...(profiles || [])].sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
    if (selection?.identity_id) {
        const profile = sorted.find((item) => item.id === selection.identity_id);
        return profile ? { phase: "ready", profile, profiles: sorted } : { phase: "unavailable", message: SETUP_COPY.confirmFailed, profiles: sorted };
    }
    return { phase: sorted.length ? "choose" : "create", profiles: sorted };
}

/** A viewer who acts on For You as a profile (not watch only) and has one selected. */
export function hasForYouProfile(selection) {
    return Boolean(selection?.identity_id) && (!selection.for_you_mode || selection.for_you_mode === "profile");
}

export function isWatchOnly(selection) {
    return Boolean(selection?.for_you_mode) && selection.for_you_mode !== "profile";
}

/**
 * PostingIdentityCreationJournal: the create request kept on this device
 * until the server answers, so a lost response is retried with the same
 * client_request_id and never makes two profiles. The photo isn't kept
 * (a browser's storage is small): Retry finishes without it.
 */
export function createJournal(userId, storage = globalThis.localStorage) {
    const key = `valid:forYou.pendingProfile:${userId}`;
    return {
        load() {
            try {
                const value = JSON.parse(storage?.getItem(key) || "null");
                return value && typeof value.username === "string" && typeof value.requestId === "string" ? value : null;
            } catch (_) { return null; }
        },
        save(pending) {
            storage.setItem(key, JSON.stringify({ username: pending.username, requestId: pending.requestId, bio: pending.bio ?? null, hadPhoto: Boolean(pending.hadPhoto) }));
        },
        clear() {
            try { storage?.removeItem(key); } catch (_) { /* nothing kept */ }
        },
    };
}

export function newRequestId() {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** AppConfig.profilePhotoURL: the main photo, never the default picture. */
export function mainPhotoPath(user) {
    const path = String(user?.profile_picture_url || "").trim();
    return path && !path.toLowerCase().includes("default.png") ? path : null;
}
