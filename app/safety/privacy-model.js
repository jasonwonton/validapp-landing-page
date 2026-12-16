// Privacy and its locked states, in the iPhone app's words, plus the
// per-account "polls are off" memory Play reads before it draws a card.
// No DOM here (node tests); precached, because Play reads it at once.
//
// iOS references (six7 ios/Six7/Six7):
//   ViewModels/Settings/PollParticipation.swift       PollParticipation + PollParticipationCopy
//   Views/Play/PlayPollsOffView.swift                  Play's "Polls are off"
//   Views/Settings/PrivacySettingsView.swift           the screen, Activity status, SettingsLockedByParentRow
//   Views/Settings/FriendRequestsPrivacySection.swift  FriendRequestsCopy, PrivacyAudienceCopy
//   Views/Settings/PrivacyAudienceSheet.swift          the four "Who can…" sheets
// Server: app/api/people.py (friend-reach, message-requests, content-audience,
// comment-audience, poll-participation), app/api/chat_presence.py (activity-status),
// app/api/questions.py:845 (a vote refused with "Polls are off for your account").

export const POLLS_OFF_STORAGE_KEY = "valid.privacy.pollsOffUserIds";

export const POLL_PARTICIPATION_COPY = Object.freeze({
    title: "Appear in polls",
    onSubtitle: "Classmates and friends can pick you in polls",
    offSubtitle: "You’re not in polls, and you don’t answer them",
    info: "When this is off, nobody can pick you in a poll or see you as an answer, and you won’t answer polls. Votes you already got stay. You can still watch, post and chat. Turn it back on any time.",
    confirmTitle: "Turn polls off?",
    confirmMessage: "You won’t show up in anyone’s polls, and you won’t answer polls. Votes you already got stay. You can turn this back on any time.",
    confirmAction: "Turn off",
    playTitle: "Polls are off",
    playMessage: "You’re not in anyone’s polls, and you don’t answer them. You can still watch, post and chat.",
    playAction: "Turn polls on",
    unavailable: "Polls can’t be turned off for this account.",
    saveFailed: "Couldn’t save your change. Try again.",
});

export const LOCKED_BY_PARENT = "Set by your parent.";

/** The vote refusal iOS matches (VoteSubmitRetryPolicy.isPollsOff): 403 with exactly this detail. */
export function isPollsOffRefusal(error) {
    return error?.status === 403 && typeof error.detail === "string" && error.detail.trim() === "Polls are off for your account";
}

function storage() {
    try { return globalThis.localStorage || null; } catch { return null; }
}

function readOffIds() {
    try { return new Set(JSON.parse(storage()?.getItem(POLLS_OFF_STORAGE_KEY) || "[]").map(String)); } catch { return new Set(); }
}

/** Whether this device last heard that the account's polls are off. */
export function pollsOff(userId) {
    return Boolean(userId) && readOffIds().has(String(userId));
}

/** Remembers the server's answer for this account. */
export function recordPollParticipation(userId, inPolls) {
    if (!userId) return;
    const ids = readOffIds();
    const had = ids.has(String(userId));
    if (inPolls) ids.delete(String(userId)); else ids.add(String(userId));
    if (had === !inPolls) return;
    try { storage()?.setItem(POLLS_OFF_STORAGE_KEY, JSON.stringify([...ids].sort())); } catch { /* the server still decides */ }
}

/**
 * PollParticipation.save: saves, or re-reads after a failure rather than
 * guessing what the server kept. A parent's lock shows as the lock, not as
 * an error. Resolves `{ settings, error }`.
 */
export async function savePollParticipation(api, userId, inPolls) {
    try {
        const settings = await api.setPollParticipation(userId, inPolls);
        recordPollParticipation(userId, settings.in_polls !== false);
        return { settings, error: "" };
    } catch (failure) {
        const code = failure?.detail?.code;
        const settings = await api.getPollParticipation(userId).catch(() => null);
        if (settings) recordPollParticipation(userId, settings.in_polls !== false);
        if (code === "polls_off_locked_by_parent") return { settings, error: "" };
        return { settings, error: code === "polls_off_unavailable" ? POLL_PARTICIPATION_COPY.unavailable : POLL_PARTICIPATION_COPY.saveFailed };
    }
}

/** PollParticipation.load: remembered only when the setting is available. */
export async function loadPollParticipation(api, userId) {
    const settings = await api.getPollParticipation(userId).catch(() => null);
    if (settings?.available) recordPollParticipation(userId, settings.in_polls !== false);
    return settings;
}
