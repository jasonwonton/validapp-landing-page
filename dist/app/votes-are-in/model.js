// "The votes are in" (six7 docs/votes-are-in.md): the words, the payload
// reading and the small rules, kept free of the DOM so node can test them.
// Every user-facing string is the iOS app's (VotesAreInModel.swift,
// VotesAreInCopy), word for word.

export const COPY = Object.freeze({
    entryTitle: (year) => `${year}: the votes are in`,
    entrySubtitle: "see what your school picked you for",
    entryExpiry: "here until jan 15",
    share: "share",

    cardTitle: "the votes are in",
    picked: "picked",
    times: "times",
    mostPickedFor: "most picked for",
    cardQuestion: "see your biggest fan",

    whoPicked: "who picked you the most?",
    openEnvelope: "open",
    done: "done",

    close: "Close",
    save: "save",
    saved: "saved",
    sharedNote: "shared",
    seeWhoPickedYou: "see who picked you the most",
    back: "Back",
    loadFailed: "couldn’t load your votes",
    notAvailable: "your votes aren’t ready right now",
    retry: "try again",
    shareFailed: "couldn’t share. try again.",
    revealFailed: "couldn’t open it. try again.",
    chatFailed: "couldn’t open the chat. try again.",
});

/** The voter's count shows from 3 picks (VotesAreInCopy.picksShownFrom). */
export const PICKS_SHOWN_FROM = 3;

export function pickedYou(picks, year) {
    return Number.isInteger(picks) && picks >= PICKS_SHOWN_FROM
        ? `picked you ${picks} times in ${year}`
        : `picked you the most in ${year}`;
}

export function pickedMe(picks, year) {
    return Number.isInteger(picks) && picks >= PICKS_SHOWN_FROM
        ? `picked me ${picks} times in ${year}`
        : `picked me the most in ${year}`;
}

/** "chat with Maya" from "Maya Chen". */
export function chatWith(fullName) {
    const name = String(fullName || "");
    const first = name.split(" ").find((part) => part.length) ?? name;
    return `chat with ${first}`;
}

/** At most two initials, as the reveal card draws them without a photo. */
export function initials(name) {
    return String(name || "").split(/\s+/).filter(Boolean).slice(0, 2)
        .map((part) => Array.from(part)[0].toLocaleUpperCase()).join("");
}

/**
 * What the card shows, or null. Present only when the server said
 * `available` and sent everything the card needs (VotesAreInRecap.card):
 * every other answer (ended, no picks, counts pending, no username, a
 * missing field) reads the same, so the reasons are never told apart.
 */
export function recapCard(payload) {
    if (!payload || payload.available !== true) return null;
    const username = typeof payload.username === "string" ? payload.username : "";
    if (!username || typeof payload.share_url !== "string" || !payload.share_url) return null;
    const total = Number.isInteger(payload.total_picks) && payload.total_picks > 0 ? payload.total_picks : null;
    const topPolls = (Array.isArray(payload.top_polls) ? payload.top_polls : [])
        .filter((poll) => typeof poll === "string" && poll.trim())
        .slice(0, 3)
        .map((poll) => poll.toLocaleLowerCase());
    return {
        year: Number.isInteger(payload.year) ? payload.year : 2026,
        username,
        totalPicks: total,
        topPolls,
        shareURL: payload.share_url,
    };
}

/** The server's reveal, normalised: an unknown state reads as unavailable. */
export function readReveal(reveal) {
    const state = ["available", "used", "unavailable"].includes(reveal?.state) ? reveal.state : "unavailable";
    const voter = reveal?.voter && typeof reveal.voter.full_name === "string" && reveal.voter.user_id
        ? { userId: String(reveal.voter.user_id), fullName: reveal.voter.full_name,
            profilePictureURL: reveal.voter.profile_picture_url || null }
        : null;
    const picks = Number.isInteger(reveal?.picks) ? reveal.picks : null;
    return { state, voter, picks };
}

/**
 * The envelope (VotesAreInModel.envelope): sealed while the reveal is
 * left, opened on the voter once used, hidden with no real voter.
 */
export function envelopeFace(reveal) {
    if (reveal?.state === "available") return { kind: "sealed" };
    if (reveal?.state === "used" && reveal.voter) return { kind: "opened", voter: reveal.voter, picks: reveal.picks };
    return { kind: "hidden" };
}

/** The reveal call's answer: `used` without a voter reads as no voter. */
export function revealAfterOpen(answer) {
    const reveal = readReveal(answer);
    return reveal.state === "used" && !reveal.voter ? { state: "unavailable", voter: null, picks: null } : reveal;
}

// MARK: - Once per account

/** The iOS key's shape (VotesAreInLaunchGate), per account. */
export function launchGateKey(userId) {
    return `valid:votesAreIn.autoShown.2026.${String(userId).toLowerCase()}`;
}

export function isAutoOpenDue(storage, userId) {
    if (!userId) return false;
    try { return storage.getItem(launchGateKey(userId)) !== "1"; }
    // Without storage it would open on every launch: don't open it at all.
    catch (_) { return false; }
}

export function markSeen(storage, userId) {
    if (!userId) return;
    try { storage.setItem(launchGateKey(userId), "1"); }
    catch (_) { /* Private mode: nothing to remember. */ }
}

// MARK: - Counting (POST /onboarding-events)

/** The server's allowlist (six7 app/services/onboarding_events.py). */
export const OPENED_STEPS = Object.freeze(["auto", "settings", "push", "link"]);
// "share": the browser's share sheet, which names no app (the iPhone sends the app it opened).
export const SHARE_STEPS = Object.freeze(["instagram", "snapchat", "tiktok", "messages", "save", "share"]);

/**
 * The request body (VotesAreInEventSender.body), or null for a step the
 * server would drop. A share through the browser's sheet is "share".
 */
export function eventBody(name, step, installId, date = new Date()) {
    const allowed = {
        "votes_are_in.opened": OPENED_STEPS,
        "votes_are_in.card_share": SHARE_STEPS,
        "votes_are_in.reveal_share": SHARE_STEPS,
        "votes_are_in.reveal_opened": [null],
        "votes_are_in.chat_opened": [null],
    }[name];
    if (!allowed || !allowed.includes(step ?? null) || !installId) return null;
    const event = { event: name, occurred_at: date.toISOString() };
    if (step) event.step = step;
    return { install_id: installId, events: [event] };
}

// MARK: - Sharing

/** What a browser can do with a card: the share sheet, or saving it. */
export function shareMethods(nav, file) {
    try {
        if (typeof nav?.share === "function" && nav.canShare?.({ files: [file] })) return ["share", "save"];
    } catch (_) { /* canShare throws on some browsers for unsupported types. */ }
    return ["save"];
}

/**
 * Hands the card to the share sheet ("shared", or "cancelled" when the
 * person closed it), else saves it ("saved"). A share the browser refuses
 * (no file support, the tap's activation spent) falls back to saving.
 * `text` goes with the card where the browser takes both.
 */
export async function shareCardFile(file, { nav = globalThis.navigator, save, method = "share", text = "" } = {}) {
    if (method === "share" && shareMethods(nav, file).includes("share")) {
        try {
            await nav.share(text && nav.canShare({ files: [file], text }) ? { files: [file], text } : { files: [file] });
            return "shared";
        } catch (error) {
            if (error?.name === "AbortError") return "cancelled";
            if (error?.name !== "NotAllowedError" && error?.name !== "TypeError") throw error;
        }
    }
    save(file);
    return "saved";
}
