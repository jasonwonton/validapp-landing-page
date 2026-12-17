// Ask a classmate (the directory and the in-app composer): the pure rules
// (no DOM, no network), node-tested in scripts/tests/asks-classmates.test.mjs.
// iOS: ViewModels/Ask/AskClassmatesModel.swift, ViewModels/Ask/AskComposerModel.swift,
// Views/Ask/AskClassmatesDirectory.swift, Views/Ask/AskClassmatesEntry.swift,
// Views/Ask/AnonymousAskComposerView.swift, Views/Settings/ClassmatesUnlockView.swift,
// Six7Core ClassmatesUnlockProgress and APIClient+Contacts (the X-Classmates-* headers).
//
// Anonymity: nothing here (or in classmates.js) records who asked whom. The
// sender's own grade and gender are drawn only on the sender's own screen.

/** iOS strings, word for word (curly apostrophes only where the Swift has them). */
export const COPY = Object.freeze({
    // AskClassmatesEntry.swift:63-66, 113-114
    askClassmate: "Ask a classmate",
    askClassmatesLabel: "Ask classmates",
    previewTitle: "Ask your classmates",
    seeAll: "See all",
    askAnonymously: (firstName) => `Ask ${firstName} anonymously`,
    // AskClassmatesDirectory.swift
    directoryTitle: "Ask classmates",
    done: "Done",
    search: "Find a classmate",
    friends: "Friends",
    classmates: "Classmates",
    finding: "Finding classmates…",
    loadFailed: "Couldn’t load classmates",
    tryAgain: "Try again",
    noLinks: "No Ask Me links yet",
    noLinksDetail: "Classmates with Ask Me turned on show up here.",
    noMatches: "No matches",
    ask: "Ask",
    openFailedTitle: "Couldn't open Ask Me",
    ok: "OK",
    // AskClassmatesModel.linkOffMessage
    linkOff: "Their Ask link is off right now.",
    // ClassmatesUnlockView.swift
    unlockSoon: "Classmates unlock soon",
    moreNeeded: "More classmates needed",
    unlockVote: "Unlocks when you finish voting.",
    // ClassmatesUnlockView.swift:30 (the emoji is the iPhone string's, escaped).
    unlockInvite: "Invite friends to see who else is here \u{1F440}",
    unlockReady: "Classmates are ready.",
    votesCast: (cast, required) => `${Math.min(cast, required)} / ${required} votes cast`,
    voteNow: "Vote now",
    // AnonymousAskComposerView.swift
    close: "Close",
    brand: "Valid",
    opening: "Opening ask link…",
    unavailableTitle: "Ask link unavailable",
    unavailableDetail: "This link may have been reset or paused.",
    messageTo: (name) => `Message ${name}`,
    username: (username) => `@${username}`,
    placeholder: "Write something…",
    counter: (count, max) => `${count}/${max}`,
    disclosure: "Your gender and grade will be shown, never your name.",
    rules: "Be kind. Threats, harassment, sexual content, and contact information are filtered.",
    send: "Send",
    sendFailedTitle: "Couldn't send",
    sent: "Message sent",
    accessRemoved: "Ask Me access removed",
    accessPaused: "Ask Me access paused",
    accessFallback: "You cannot use Ask Me right now.",
    anonymous: "ANONYMOUS",
    member: "A Valid member",
});

/** AskClassmatesModel.friendsLimit. */
export const FRIENDS_LIMIT = 200;

const id = (value) => String(value ?? "");

/** The people a row draws: friends (PersonCard) and classmates share these fields. */
export function person(entry) {
    return {
        userId: id(entry.user_id),
        firstName: String(entry.first_name || ""),
        lastName: String(entry.last_name || ""),
        username: entry.username ? String(entry.username) : "",
        photo: entry.profile_picture_url || entry.profile_picture_url_medium || "",
        askLinkActive: entry.ask_link_active === true,
    };
}

/**
 * APIClient.getUserClassmatesWithMetadata: the unlock state rides in
 * headers; a missing X-Classmates-Unlocked header means unlocked.
 */
export function unlockProgress(headers) {
    const get = (name) => headers?.get?.(name) ?? null;
    const number = (name) => {
        const value = get(name);
        if (value == null || String(value).trim() === "") return null;
        const parsed = Number.parseInt(String(value).trim(), 10);
        return Number.isFinite(parsed) ? parsed : null;
    };
    const unlocked = get("X-Classmates-Unlocked");
    return {
        isUnlocked: unlocked == null ? true : ["true", "1"].includes(String(unlocked).trim().toLowerCase()),
        lockReasons: String(get("X-Classmates-Lock-Reasons") || "").split(",").map((reason) => reason.trim()).filter(Boolean),
        joinedUsers: number("X-Classmates-Joined-Users"),
        requiredJoinedUsers: number("X-Classmates-Required-Joined-Users"),
        votesCast: number("X-Classmates-Votes-Cast"),
        requiredVotes: number("X-Classmates-Required-Votes"),
    };
}

/** ClassmatesUnlockView's step: vote, then joined users, else unlocked. */
export function unlockStep(progress) {
    const missingVotes = Math.max((progress.requiredVotes ?? 0) - (progress.votesCast ?? 0), 0);
    const missingJoined = Math.max((progress.requiredJoinedUsers ?? 0) - (progress.joinedUsers ?? 0), 0);
    if (progress.lockReasons.includes("votes") && missingVotes > 0) return "vote";
    if (progress.lockReasons.includes("joined_users") && missingJoined > 0) return "joinedUsers";
    return "unlocked";
}

/** ClassmatesUnlockView: title, body and the votes line for a step. */
export function unlockCard(progress) {
    const step = unlockStep(progress);
    const required = progress.requiredVotes;
    return {
        step,
        title: step === "joinedUsers" ? COPY.moreNeeded : COPY.unlockSoon,
        body: step === "vote" ? COPY.unlockVote : step === "joinedUsers" ? COPY.unlockInvite : COPY.unlockReady,
        votes: step === "vote" && progress.votesCast != null && required != null && required > 0
            ? COPY.votesCast(progress.votesCast, required) : null,
        // onInvite is nil in the directory: only Vote now shows.
        voteNow: step === "vote",
    };
}

/**
 * AskClassmatesModel.load: friends with Ask Me on (never behind the unlock),
 * then classmates with Ask Me on, unlocked only, without the viewer, anyone
 * blocked, or anyone already a friend. Without the block list nobody shows.
 */
export function directory({ viewerId, friends, roster, blocked }) {
    if (blocked.error) return { friends: [], people: [], progress: null, error: blocked.error };
    const blockedIds = new Set((blocked.ids || []).map(id));
    const viewer = id(viewerId);
    const friendIds = new Set();
    const friendRows = (friends || []).map(person).filter((entry) => entry.askLinkActive && entry.userId !== viewer
        && !blockedIds.has(entry.userId) && !friendIds.has(entry.userId) && friendIds.add(entry.userId));
    if (roster.error) return { friends: friendRows, people: [], progress: null, error: roster.error };
    const progress = roster.progress;
    const people = progress.isUnlocked ? (roster.classmates || []).map(person).filter((entry) => entry.userId !== viewer
        && entry.askLinkActive && !blockedIds.has(entry.userId) && !friendIds.has(entry.userId)) : [];
    return { friends: friendRows, people, progress, error: null };
}

/** AskClassmatesModel.filtered*: "first last username", case-insensitive, trimmed. */
export function matches(entry, search) {
    const query = String(search || "").trim().toLocaleLowerCase();
    if (!query) return true;
    return `${entry.firstName} ${entry.lastName} ${entry.username}`.toLocaleLowerCase().includes(query);
}

/** AskClassmatesModel.open: a null token is "off"; so is an older server's 404. */
export function targetOutcome({ result, error }) {
    if (error) return { error: error.status === 404 ? COPY.linkOff : null, failure: error.status === 404 ? null : error };
    const token = typeof result?.public_token === "string" ? result.public_token.trim() : "";
    return token ? { target: { publicToken: token, shareToken: null } } : { error: COPY.linkOff };
}

/** AskComposerModel.isSendDisabled. */
export function sendDisabled({ question, context, access, sending, sent }) {
    return Boolean(sending || sent || access?.status && access.status !== "allowed" || context?.is_active === false
        || !String(question || "").trim());
}

/** The composer keeps at most `max_length` characters (iOS cuts the draft there). */
export function clampDraft(value, maxLength) {
    const characters = Array.from(String(value || ""));
    const max = Number(maxLength) > 0 ? Number(maxLength) : 500;
    return characters.length > max ? characters.slice(0, max).join("") : String(value || "");
}

/** Characters as Swift counts them (grapheme clusters), for the counter. */
export function characterCount(value) {
    const text = String(value || "");
    if (typeof Intl !== "undefined" && Intl.Segmenter) {
        let count = 0;
        for (const _ of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) count += 1;
        return count;
    }
    return Array.from(text).length;
}

/** AnonymousAskComposerView.formattedGrade. */
export function formattedGrade(rawValue) {
    const raw = String(rawValue || "");
    const cut = raw.indexOf(" (");
    const grade = (cut >= 0 ? raw.slice(0, cut) : raw).trim();
    const normalized = grade.toLowerCase();
    if (normalized.includes("6th") || normalized === "6" || normalized.startsWith("grade 6")) return "6th grade";
    if (normalized.includes("7th") || normalized === "7" || normalized.startsWith("grade 7")) return "7th grade";
    if (normalized.includes("8th") || normalized === "8" || normalized.startsWith("grade 8")) return "8th grade";
    if (normalized.includes("9th") || normalized.includes("freshman") || normalized === "9") return "Freshman";
    if (normalized.includes("10th") || normalized.includes("sophomore") || normalized === "10") return "Sophomore";
    if (normalized.includes("11th") || normalized.includes("junior") || normalized === "11") return "Junior";
    if (normalized.includes("12th") || normalized.includes("senior") || normalized === "12") return "Senior";
    return grade;
}

/** AnonymousAskComposerView.askerBadgeText, for the signed-in sender's own profile. */
export function askerBadge(profile) {
    if (!profile) return COPY.anonymous;
    const grade = formattedGrade(profile.grade);
    const gender = String(profile.gender || "").trim().toLowerCase();
    // AnonymousAskComposerView.swift:305-309, the iPhone's emoji escaped.
    const label = ["male", "boy"].includes(gender) ? "boy \u{1F466}\u{1F499}"
        : ["female", "girl"].includes(gender) ? "girl \u{1F467}\u{1F497}"
            : ["non-binary", "nonbinary"].includes(gender) ? "person \u{1F9D1}\u{1F49B}" : "";
    const descriptor = [grade, label].filter(Boolean).join(" ");
    if (!descriptor) return COPY.member;
    return `${grade.toLowerCase().startsWith("8") ? "An" : "A"} ${descriptor}`;
}

/** The composer's restricted notice (AnonymousAskComposerView.restrictedNotice). */
export function restrictedNotice(access) {
    if (!access || access.status === "allowed") return null;
    return {
        title: access.status === "banned" ? COPY.accessRemoved : COPY.accessPaused,
        message: access.message || COPY.accessFallback,
    };
}

/** APIClient.submitPublicAsk: the body, this browser's sender nonce, and the share token when there is one. */
export function submitBody({ question, nonce, shareToken = null }) {
    return { body: String(question), sender_nonce: nonce, ...(shareToken ? { share_token: shareToken } : {}) };
}

/** APIClient.getPublicAskContext: /a/{token}/context, with ?s= for a share token. */
export function contextPath({ publicToken, shareToken = null }) {
    return `/a/${encodeURIComponent(publicToken)}/context${shareToken ? `?s=${encodeURIComponent(shareToken)}` : ""}`;
}

/** The sender nonce iOS keeps in UserDefaults ("anonymousAskSenderNonce"): one per browser. */
export const NONCE_KEY = "anonymousAskSenderNonce";
export function senderNonce(storage, makeId = () => globalThis.crypto.randomUUID()) {
    let nonce = null;
    try { nonce = storage?.getItem(NONCE_KEY) || null; } catch (_) { nonce = null; }
    if (!nonce || nonce.length < 8) {
        nonce = makeId();
        try { storage?.setItem(NONCE_KEY, nonce); } catch (_) { /* This page only. */ }
    }
    return nonce;
}
