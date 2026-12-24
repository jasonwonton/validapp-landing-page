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

// Privacy → Texts (iOS TextSettingsCopy word for word; server /users/{id}/text-settings, migration 0872).
// Both switches are off until the account turns them on. Recorded only: nothing texts by them yet.
export const TEXT_SETTINGS_COPY = Object.freeze({
    header: "Give Valid permission to…",
    pickTitle: "Text people I pick",
    pickSubtitle: "If they haven’t joined Valid, we may text them about your poll pick without naming you.",
    meTitle: "Text me about votes",
    meSubtitle: "We’ll text your number when you have votes you haven’t opened yet.",
    meTerms: "These texts are automated. Message frequency varies. Msg & data rates may apply. Reply STOP to opt out.",
    saveFailed: "Couldn’t save your change. Try again.",
});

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
    try {
        if (ids.size) storage()?.setItem(POLLS_OFF_STORAGE_KEY, JSON.stringify([...ids].sort()));
        else storage()?.removeItem(POLLS_OFF_STORAGE_KEY);
    } catch { /* the server still decides */ }
}

/** Sign-out: the device keeps no account's polls-off memory. */
export function forgetPollParticipation() {
    try { storage()?.removeItem(POLLS_OFF_STORAGE_KEY); } catch { /* nothing kept */ }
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
        // The response was lost but the re-read shows the change: it saved.
        if (settings && (settings.in_polls !== false) === inPolls) return { settings, error: "" };
        return { settings, error: code === "polls_off_unavailable" ? POLL_PARTICIPATION_COPY.unavailable : POLL_PARTICIPATION_COPY.saveFailed };
    }
}

/** PollParticipation.load: the server's answer, remembered. Unavailable means polls can't be off. */
export async function loadPollParticipation(api, userId) {
    const settings = await api.getPollParticipation(userId).catch(() => null);
    if (settings) recordPollParticipation(userId, !settings.available || settings.in_polls !== false);
    return settings;
}

// Settings > Privacy (PrivacySettingsView, FriendRequestsCopy). ----------------

export const PRIVACY_COPY = Object.freeze({
    title: "Privacy",
    whoCan: "Who can…",
    addTitle: "Add me",
    addSheetTitle: "Who can add me",
    messageTitle: "Message me",
    messageSheetTitle: "Who can message me",
    postsTitle: "See my posts and stories",
    postsSheetTitle: "Who can see my posts and stories",
    commentsTitle: "Comment on my posts",
    commentsSheetTitle: "Who can comment on my posts",
    under13: "Required under 13",
    setByParent: "Set by your parent",
    saving: "Saving…",
    saveFailed: "Couldn’t save your change. Try again.",
    done: "Done",
    // Add me
    contactsFooter: "This includes anyone who has your number saved, at any age.",
    addsBothWaysFooter: "You can only add people at your school, in your contacts, or who have your number, too.",
    friendsStayFooter: "Changing this won’t remove any friends.",
    under13AddFooter: "School & contacts is required under 13.",
    // Message me
    messageFriendsFooter: "Anyone who isn’t your friend waits until you accept their friend request.",
    messageSchoolContactsFooter: "Everyone else waits until you accept their friend request. School & contacts also counts people who share a friend with you or have chatted with you.",
    messageEveryoneFooter: "Someone you don’t know can send up to 3 texts with their friend request, no photos or videos, until you accept. Adults you don’t know still wait.",
    requestMessagesFooter: "Read request messages without them knowing. They never show on your lock screen.",
    blockedFooter: "Blocked people can’t message you.",
    // See my posts and stories
    postsAppliesFooter: "Your Story follows this. Each post can have a smaller audience, down to Only me. If eligible, you can also choose Everyone for an individual post. Changing this setting to a smaller audience can limit existing posts.",
    under13PostsFooter: "Everyone isn’t available under 13.",
    postsFollowersFooter: "Everyone also lets anyone follow you. Otherwise, people who add you are friend requests.",
    everyoneConfirmTitle: "Post to Everyone?",
    everyoneConfirmMessage: "Anyone on Valid can see your posts and stories, and anyone can follow you. Followers see what you post publicly. Who can message you doesn’t change.",
    everyoneConfirmAction: "Post to Everyone",
    // Comment on my posts
    commentsEveryoneDetail: "Anyone who can see the post",
    commentsAppliesFooter: "This applies to every post, old ones too. Comments already posted stay. You can still turn comments off on any post, and delete any comment on your posts.",
    // The screen
    schoolSeesYouFooter: "Your school always sees your name and photo, and can pick you in polls unless you turn them off.",
    adultsFooter: "Adults you don’t know can only send a friend request. They can’t message you until you accept.",
    // Activity status (ActivityStatusSection)
    activityTitle: "Show when I’m active",
    activityOn: "People in your chats can see when you’re active",
    activityOff: "No one can see when you’re active",
    activityInfoTitle: "Activity status",
    activityInfo: "Shows people in your chats when you’re on Valid. Never which chat you’re in. Blocked people can’t see it.",
    activityLoadFailed: "Couldn’t load activity status. Try again.",
    loading: "Loading…",
    tryAgain: "Try again",
    blockedTitle: "Blocked",
    blockedSubtitle: "See and unblock people",
    // PrivacySettingsView.swift: shown while For You profiles are on.
    forYouBlocksTitle: "Blocked For You profiles",
    forYouBlocksSubtitle: "See and unblock For You profiles",
});

/** Friends and For You: Privacy's first row and what it opens, while For You profiles are on (ProfilePrivacyExplanation). */
export const PROFILE_PRIVACY_COPY = Object.freeze({
    title: "Friends and For You",
    subtitle: "How your profiles and followers work",
    info: [
        "Your main profile is for people you know, school, polls and Aura. Your privacy settings control who can add or message you and see your posts.",
        "Each For You profile has its own handle, posts and followers. Following helps you see that profile’s available posts in For You; each person chooses whom to follow.",
        "When two For You profiles follow each other, they’re mutuals. This doesn’t make their main profiles friends, add anyone to polls or give access to friends-only main-profile content.",
        "If you’re under 18, your school and grade aren’t shown on profiles or people lists. People may still infer your school from classmates and school-based features.",
    ],
    audienceNote: "Friends here means friends on your main profile. Mutuals on For You are separate.",
});

/** The Settings row's subtitle (SettingsPreferencesCard.privacySubtitle). */
export function privacyRowSubtitle({ showsActivityStatus }) {
    return showsActivityStatus ? "Posts, adds, messages, activity, blocked" : "Posts, adds, messages, blocked";
}

export const AUDIENCES = Object.freeze({
    friends: { title: "Friends", icon: "friends" },
    school_contacts: { title: "School & contacts", icon: "school" },
    everyone: { title: "Everyone", icon: "everyone" },
});

/** "about": exact under 100, then the nearest ten, then the nearest hundred (PrivacyAudienceCopy.about). */
export function aboutCount(count) {
    if (count < 100) return count;
    if (count < 1000) return Math.round(count / 10) * 10;
    return Math.round(count / 100) * 100;
}

/** Who each choice is, with the server's numbers (PrivacyAudienceCopy.detail). */
export function audienceDetail(audience, reach = {}) {
    if (audience === "friends") {
        const count = reach.friends_count;
        if (!Number.isFinite(count)) return "Only your friends";
        return count === 1 ? "Your 1 friend" : `Your ${count.toLocaleString("en-US")} friends`;
    }
    if (audience === "school_contacts") {
        const school = reach.school_name || "Your school";
        const base = `${school}, your friends and your contacts`;
        const count = reach.school_count;
        if (!Number.isFinite(count) || count <= 0) return base;
        return `${base} · about ${aboutCount(count).toLocaleString("en-US")} people`;
    }
    return "Anyone on Valid";
}

/** A row's subtitle: the choice, then why it can't change ("School & contacts · Set by your parent"). */
export function rowSubtitle(audience, { lockedByParent = false, under13 = false, saving = false } = {}) {
    if (saving) return PRIVACY_COPY.saving;
    const parts = [AUDIENCES[audience]?.title || AUDIENCES.school_contacts.title];
    if (under13) parts.push(PRIVACY_COPY.under13);
    else if (lockedByParent) parts.push(PRIVACY_COPY.setByParent);
    return parts.join(" · ");
}

/**
 * The four "Who can…" settings: where each lives, how its answer reads and
 * how a pick is sent. `locked` codes are a parent's lock (shown as the lock,
 * not as an error).
 */
export const WHO_CAN = Object.freeze({
    add: {
        get: "getFriendReach", set: "setFriendReach", lockedCode: "friend_reach_locked_by_parent",
        shows: (s) => Boolean(s && (s.available || s.forced)),
        audience: (s) => (s?.forced || s?.school_contacts_only ? "school_contacts" : "everyone"),
        choices: () => ["school_contacts", "everyone"],
        isLocked: (s) => Boolean(s?.forced || s?.locked_by_parent || !s?.available),
        lockedByParent: (s) => Boolean(s?.locked_by_parent && !s?.forced),
        under13: (s) => Boolean(s?.forced),
        payload: (audience) => audience === "school_contacts",
    },
    message: {
        get: "getMessageRequestSettings", set: "setMessageRequestAudience", lockedCode: "message_requests_locked_by_parent",
        shows: (s) => s?.available === true,
        audience: (s) => s?.audience || (s?.from_anyone ? "everyone" : "school_contacts"),
        choices: (s) => (s?.audience ? ["friends", "school_contacts", "everyone"] : ["school_contacts", "everyone"]),
        isLocked: (s) => Boolean(s?.locked_by_parent),
        lockedByParent: (s) => Boolean(s?.locked_by_parent),
        under13: () => false,
        payload: (audience) => audience,
    },
    posts: {
        get: "getContentAudience", set: "setContentAudience", lockedCode: "content_audience_locked_by_parent",
        shows: (s) => s?.available === true,
        audience: (s) => s?.audience || "school_contacts",
        choices: (s) => (s?.everyone_allowed ? ["friends", "school_contacts", "everyone"] : ["friends", "school_contacts"]),
        isLocked: (s) => Boolean(s?.locked_by_parent),
        lockedByParent: (s) => Boolean(s?.locked_by_parent),
        under13: () => false,
        payload: (audience) => audience,
    },
    comments: {
        get: "getCommentAudience", set: "setCommentAudience", lockedCode: "comment_audience_locked_by_parent",
        shows: (s) => s?.available === true,
        audience: (s) => s?.audience || "everyone",
        choices: () => ["friends", "school_contacts", "everyone"],
        isLocked: (s) => Boolean(s?.locked_by_parent),
        lockedByParent: (s) => Boolean(s?.locked_by_parent),
        under13: () => false,
        payload: (audience) => audience,
    },
});

/** The footers under each sheet's choices, for the current choice. */
export function whoCanFooters(kind, settings) {
    const spec = WHO_CAN[kind];
    const audience = spec.audience(settings);
    if (kind === "add") {
        const forced = Boolean(settings?.forced);
        const lines = [];
        if (forced || audience === "school_contacts") lines.push(PRIVACY_COPY.contactsFooter);
        if (forced) lines.push(PRIVACY_COPY.under13AddFooter);
        else {
            if (audience === "school_contacts") lines.push(PRIVACY_COPY.addsBothWaysFooter);
            lines.push(PRIVACY_COPY.friendsStayFooter);
        }
        return lines;
    }
    if (kind === "message") {
        const waits = { friends: PRIVACY_COPY.messageFriendsFooter, school_contacts: PRIVACY_COPY.messageSchoolContactsFooter, everyone: PRIVACY_COPY.messageEveryoneFooter }[audience];
        return [waits, PRIVACY_COPY.requestMessagesFooter, PRIVACY_COPY.blockedFooter];
    }
    if (kind === "posts") {
        return [PRIVACY_COPY.postsAppliesFooter, spec.choices(settings).includes("everyone") ? PRIVACY_COPY.postsFollowersFooter : PRIVACY_COPY.under13PostsFooter];
    }
    return [PRIVACY_COPY.commentsAppliesFooter];
}

/**
 * Saves a pick, or re-reads after a failure rather than guessing what the
 * server kept. Resolves `{ settings, error }`; a parent's lock is no error.
 */
export async function saveWhoCan(api, userId, kind, audience) {
    const spec = WHO_CAN[kind];
    try {
        return { settings: await api[spec.set](userId, spec.payload(audience)), error: "" };
    } catch (failure) {
        const settings = await api[spec.get](userId).catch(() => null);
        // A parent's lock is shown as the lock; a lost response whose change the re-read shows saved.
        const landed = settings && spec.audience(settings) === audience;
        return { settings, error: failure?.detail?.code === spec.lockedCode || landed ? "" : PRIVACY_COPY.saveFailed };
    }
}
