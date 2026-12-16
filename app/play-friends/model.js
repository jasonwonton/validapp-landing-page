// Friends in Play on the web (six7 docs/play-friends-weighting.md), ported
// from the iOS app. Pure logic, node-tested (scripts/tests/play-friends.test.mjs).
//
// Sources (six7 repo):
// - ios/Six7/Six7/ViewModels/PlayViewModel/PlayViewModel+Friends.swift
//   (fetch and cache, applyingPlayFriends, voteSource)
// - ios/Six7/Six7/ViewModels/PlayViewModel/PlayFriendsSelectionRules.swift
// - ios/Six7/Six7/Services/Config/AppConfigValues.swift:314-316, 375-393
//   (/config fallbacks and clamps)
// - ios/Packages/Six7Core/Sources/Six7Core/Models/PlayFriendModels.swift
//   (response decoding)
// - ios/Six7/Six7/ViewModels/PlayViewModel/PlayViewModel.swift:68-72 (tag rule)
// - server: app/api/friends.py play_friends, app/services/play_friends.py,
//   app/models/question_schemas.py:183-203 (vote fields)
//
// The card pick itself (Friends round, per-card cap, friend weight) lives in
// play-choices.js selectPlayCard, which takes the rules built here.
//
// Safety: the server decides who is in the list (under-13 and graduated
// accounts left out, school/grade nulled where the viewer may not see them).
// Nothing here adds a person the server did not send or fills a withheld field.

/** iOS copy, word for word. */
export const COPY = Object.freeze({
    // ios/Six7/Six7/Views/Play/PlayGameView.swift:241,254
    friendsTag: "Friends",
    friendsTagAccessibility: "Friends round",
});

/** PlayViewModel.playFriendsRefreshInterval: a list is reused this long per account. */
export const PLAY_FRIENDS_REFRESH_MS = 300_000;

export const ARM_FRIENDS = "friends";
export const ARM_CONTROL = "control";

/** PlayFriendsResponse.disabled */
export const DISABLED_RESPONSE = Object.freeze({ enabled: false, arm: null, friends: Object.freeze([]), truncated: false });

/** PlayVoteSource raw values (server app/services/play_friends.py SOURCE_CODES). */
export const VOTE_SOURCES = Object.freeze({
    crossSchoolFriend: "cross_school_friend",
    friend: "friend",
    boost: "boost",
    nonMember: "non_member",
    contactClassmate: "contact_classmate",
    classmate: "classmate",
    contact: "contact",
});

/** /config play_friends_weighting_enabled (false when absent). */
export function friendsSwitchOn(config) {
    return config?.play_friends_weighting_enabled === true;
}

function number(value, fallback) {
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/**
 * PlayFriendsSelectionRules from /config, with AppConfigValues' fallbacks and
 * clamps: weight 6 (min 0), per-card max 2 (min 0), round rate 0.2 (0-1),
 * round min friends 8 (min 4), round cooldown 8 (min 0).
 */
export function friendsRulesFromConfig(config) {
    return {
        friendWeight: Math.max(Math.trunc(number(config?.play_friend_weight, 6)), 0),
        perCardMax: Math.max(Math.trunc(number(config?.play_friends_per_card_max, 2)), 0),
        roundRate: Math.max(0, Math.min(1, number(config?.play_friends_round_rate, 0.2))),
        roundMinFriends: Math.max(Math.trunc(number(config?.play_friends_round_min_friends, 8)), 4),
        roundCooldown: Math.max(Math.trunc(number(config?.play_friends_round_cooldown, 8)), 0),
    };
}

function optionalString(value) {
    return typeof value === "string" ? value : null;
}

/** One friend row as PlayFriend decodes it; null for a malformed row (dropped alone). */
export function normalizeFriend(row) {
    if (!row || typeof row !== "object") return null;
    const userId = typeof row.user_id === "string" && row.user_id ? row.user_id : null;
    if (!userId) return null;
    const firstName = optionalString(row.first_name) || "";
    const lastName = optionalString(row.last_name) || "";
    const name = optionalString(row.name) || [firstName, lastName].filter(Boolean).join(" ");
    return {
        user_id: userId,
        name,
        first_name: firstName,
        last_name: lastName,
        profile_picture_url: optionalString(row.profile_picture_url),
        school_id: Number.isInteger(row.school_id) ? row.school_id : null,
        grade: optionalString(row.grade),
        gender: optionalString(row.gender),
        major: optionalString(row.major),
        is_cross_school: row.is_cross_school === true,
    };
}

/** GET /users/{id}/play/friends as PlayFriendsResponse decodes it. */
export function normalizeFriendsResponse(raw) {
    if (!raw || typeof raw !== "object") return DISABLED_RESPONSE;
    return {
        enabled: raw.enabled === true,
        arm: typeof raw.arm === "string" ? raw.arm : null,
        friends: Array.isArray(raw.friends) ? raw.friends.map(normalizeFriend).filter(Boolean) : [],
        truncated: raw.truncated === true,
    };
}

/** PlayFriendsResponse.weightsFriends: only the friends arm weights friends. */
export function weightsFriends(response) {
    return response?.enabled === true && response.arm === ARM_FRIENDS;
}

/**
 * applyingPlayFriends: a friend already in the pool (by user id) is flagged on
 * that one entry, never duplicated, and is never cross-school when they are in
 * the school roster; any other friend is appended, voted for by account id
 * (no phone). Self and blocked users are never added.
 */
export function mergePlayFriends(pool, friends, { selfUserId = null, blockedUserIds = [] } = {}) {
    if (!Array.isArray(friends) || !friends.length) return pool;
    const self = selfUserId ? String(selfUserId) : "";
    const blocked = new Set([...blockedUserIds].map(String));
    const remaining = new Map();
    for (const friend of friends) {
        if (friend.user_id !== self) remaining.set(friend.user_id, friend);
    }
    const result = (pool || []).map((choice) => {
        const friend = choice.user_id ? remaining.get(String(choice.user_id)) : null;
        if (!friend) return choice;
        remaining.delete(friend.user_id);
        return { ...choice, is_friend: true, is_cross_school_friend: friend.is_cross_school && !choice.is_classmate };
    });
    for (const friend of friends) {
        if (!remaining.has(friend.user_id)) continue;
        remaining.delete(friend.user_id);
        // Blocks apply to friends too (iOS removes blocked users after the merge).
        if (blocked.has(friend.user_id)) continue;
        const crossSchool = friend.is_cross_school;
        result.push({
            id: friend.user_id,
            user_id: friend.user_id,
            phone: "",
            name: friend.name,
            first_name: friend.first_name,
            last_name: friend.last_name,
            profile_picture_url: friend.profile_picture_url,
            is_six7_user: true,
            // Same school, just not in the loaded roster: a classmate.
            is_classmate: !crossSchool,
            is_contact_matched_classmate: false,
            grade: friend.grade,
            gender: friend.gender,
            school_id: friend.school_id,
            major: crossSchool ? null : friend.major,
            visibility_boosts: [],
            mutual_strength: 0,
            weekly_vote_count: 0,
            vote_count: 0,
            invite_suggested: false,
            is_friend: true,
            is_cross_school_friend: crossSchool,
            // Web only: the Nominate sheet lists contacts and classmates as iOS
            // does (NominationSearchView), not friends added here.
            added_from_friends: true,
        });
    }
    return result;
}

function hasActiveBoost(choice, viewerId) {
    return (choice.visibility_boosts || []).some((boost) => Number(boost?.remaining_uses || 0) > 0
        && (boost.boost_type === "global" || (boost.boost_type === "targeted" && viewerId && String(boost.target_user_id) === String(viewerId))));
}

/** PlayViewModel.voteSource: what the chosen option was weighted as. */
export function voteSource(choice, viewerId) {
    if (choice?.is_cross_school_friend) return VOTE_SOURCES.crossSchoolFriend;
    if (choice?.is_friend) return VOTE_SOURCES.friend;
    if (hasActiveBoost(choice || {}, viewerId)) return VOTE_SOURCES.boost;
    if (!choice?.user_id) return VOTE_SOURCES.nonMember;
    if (choice.is_contact_matched_classmate) return VOTE_SOURCES.contactClassmate;
    if (choice.is_classmate) return VOTE_SOURCES.classmate;
    return VOTE_SOURCES.contact;
}

/**
 * The vote's Friends fields for answerPayload: both arms while /config's
 * switch is on (for the A/B readout), nothing with it off
 * (PlayViewModel+Answering.swift:54-68). Nominations never carry them.
 */
export function voteFields(config, choice, { viewerId = null, friendsRound = false } = {}) {
    if (!friendsSwitchOn(config)) return {};
    return { selectedSource: voteSource(choice, viewerId), friendsRound: friendsRound === true };
}

/** PlayViewModel.showsFriendsRoundTag: a dealt Friends round, never one a shuffle landed on. */
export function showsFriendsTag(card, shuffled) {
    return card?.friendsRound === true && !shuffled;
}

/**
 * refreshPlayFriendsIfNeeded's memory cache: one list per account, reused for
 * PLAY_FRIENDS_REFRESH_MS; switch off forgets it; another account starts
 * over; a failed read keeps this account's last list; an answer that lands
 * after a sign-out or account change is dropped.
 */
export function createPlayFriendsCache({ read, currentUserId, now = Date.now }) {
    let response = DISABLED_RESPONSE;
    let accountId = null;
    let fetchedAt = null;
    let inflight = null;
    let generation = 0;
    const forget = () => {
        response = DISABLED_RESPONSE;
        accountId = null;
        fetchedAt = null;
    };
    return {
        async refresh(userId, { enabled, force = false } = {}) {
            const id = userId ? String(userId) : "";
            if (!enabled || !id) {
                forget();
                return;
            }
            if (accountId !== id) forget();
            if (!force && fetchedAt !== null && now() - fetchedAt < PLAY_FRIENDS_REFRESH_MS) return;
            if (inflight?.id === id && inflight.generation === generation) return inflight.promise;
            const started = generation;
            const promise = (async () => {
                try {
                    const answer = await read(id);
                    if (started !== generation || String(currentUserId() || "") !== id) return;
                    response = normalizeFriendsResponse(answer);
                    accountId = id;
                    fetchedAt = now();
                } catch (_) {
                    // Play keeps this account's last list (or none) and goes on.
                } finally {
                    if (inflight?.promise === promise) inflight = null;
                }
            })();
            inflight = { id, generation, promise };
            return promise;
        },
        /** This account's weighted friends; empty unless it is in the friends arm. */
        friendsFor(userId) {
            return this.weightsFor(userId) ? response.friends : [];
        },
        weightsFor(userId) {
            return Boolean(userId) && accountId === String(userId) && weightsFriends(response);
        },
        response() {
            return response;
        },
        reset() {
            generation += 1;
            inflight = null;
            forget();
        },
    };
}
