// Followers | Following | Friends (iOS Views/Profile/MyFollowsScreen.swift and
// ViewModels/Settings/MyFollowsModel.swift), the pure part: which tabs show,
// the rows of each, their counts and words. The list screen (page.js) draws
// them from the store's lists and the follows reads below.
//
// The server counts followers as friends plus every add still waiting; for an
// account that doesn't post to Everyone the Followers tab is its friends only
// (adds wait in Requests, #911). Following is friends plus every add you sent
// that still waits; an add to a public account reads Following. With For You
// profiles on (`posting_identities_enabled`) the main list has Friends and
// Sent only (follows live on For You profiles).

import { sameId } from "./model.js";

export const FOLLOWS_COPY = Object.freeze({
    tabs: { followers: "Followers", following: "Following", friends: "Friends", sent: "Sent" },
    followBack: "Follow back",
    cancelRequest: "Cancel request",
    cancelMessage: "They won’t be told.",
    cancelTitle: (name) => `Cancel your request to ${name}?`,
    unfollowFailed: "Couldn’t unfollow them. Try again.",
    cancelFailed: "Couldn't cancel. Try again.",
    loadFailed: "Couldn't load your followers.",
    noMatches: (query) => `No one matches “${String(query).trim()}”.`,
});

/** The tabs, in order: For You profiles on → Friends and Sent. */
export function followTabs({ postingIdentitiesEnabled }) {
    return postingIdentitiesEnabled ? ["friends", "sent"] : ["followers", "following", "friends"];
}

/** A tab that isn't shown opens as the one that is. */
export function shownTab(tab, tabs) {
    if (tabs.includes(tab)) return tab;
    if (tab === "followers") return "friends";
    if (tab === "following") return "sent";
    return tabs[0];
}

/** "Followers", or "12 Followers" once the count is known (never a guessed 0). */
export function tabTitle(tab, count) {
    const title = FOLLOWS_COPY.tabs[tab];
    return Number.isFinite(count) ? `${Number(count).toLocaleString("en-US")} ${title}` : title;
}

/** MyFollowsCopy.explainer: what the tab is, under the switch. */
export function explainer(tab, isPublic = true) {
    if (tab === "followers") return isPublic ? "People who follow you. Follow back to be friends." : "People who follow you. New requests wait in Requests.";
    if (tab === "following") return "People you follow, and requests waiting for an answer.";
    if (tab === "friends") return "People you follow who follow you back.";
    return "Friend requests you sent that are waiting for an answer.";
}

/** MyFollowsCopy.empty: { icon, title, detail } (icons: the web's look-alikes). */
export function emptyCopy(tab, isPublic = true) {
    if (tab === "followers") {
        return isPublic
            ? { icon: "group", title: "No followers yet", detail: "When people follow you, they show up here." }
            : { icon: "group", title: "No followers yet", detail: "When you follow each other, they show up here. New requests wait in Requests." };
    }
    if (tab === "following") return { icon: "person", title: "You're not following anyone yet", detail: "People you follow show up here." };
    if (tab === "friends") return { icon: "group", title: "No friends yet", detail: "Friends are people you follow who follow you back." };
    return { icon: "paperplane", title: "No requests waiting", detail: "Requests you send show up here until they're answered." };
}

/** MyFollowsCopy.action: the row's one button. */
export function actionLabel(kind, tab) {
    if (kind === "friend" && (tab === "following" || tab === "friends")) return "Friends";
    if (kind === "following") return "Following";
    if (kind === "requested") return "Requested";
    return "Remove";
}

const mutualFriends = (count) => (count === 1 ? "1 mutual friend" : count > 1 ? `${count} mutual friends` : null);

/**
 * MyFollowsCopy.reason: why someone is in Followers, in the school line's
 * place: where the add came from, then at most two ways you're connected.
 */
export function followerReason(card) {
    const group = String(card?.source_chat_name || "").trim();
    const origin = {
        video: "Added you from your video",
        profile: "Added you from your profile",
        link: "Used your add link",
        qr: "Scanned your QR code",
        group: group ? `Added you from ${group}` : "Added you from a group chat",
    }[card?.source] || null;
    const connection = card?.connection || {};
    const known = [];
    if (connection.in_contacts === true) known.push("In your contacts");
    if (connection.same_school === true) known.push("Goes to your school");
    const mutual = mutualFriends(Number(connection.mutual_count || 0));
    if (mutual) known.push(mutual);
    const parts = [origin, ...known.slice(0, 2)].filter(Boolean);
    return parts.length ? parts.join(" · ") : "No mutual friends";
}

const unique = (people) => {
    const seen = new Set();
    return people.filter((person) => {
        const id = String(person.user_id).toLowerCase();
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
    });
};

/**
 * MyFollowLists.followers: adds waiting on you (newest first), then fan
 * adds, then friends; one row per person (a friend is a friend). Friends
 * wait until every fan page is in, so more fans never land above them.
 */
export function followerRows({ waiting = [], fans = [], fansComplete = true, friends = [] }) {
    const seen = new Set(friends.map((person) => String(person.user_id).toLowerCase()));
    const take = (card) => {
        const id = String(card.user_id).toLowerCase();
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
    };
    const rows = [
        ...waiting.filter(take).map((card) => ({ person: card, kind: "waiting", card })),
        ...fans.filter(take).map((card) => ({ person: card, kind: "fan", card })),
    ];
    if (!fansComplete) return rows;
    return [...rows, ...unique(friends).map((person) => ({ person, kind: "friend" }))];
}

/** MyFollowLists.following: your adds waiting (Following for a public account), then friends. */
export function followingRows({ requested = [], publicFollowing = [], friends = [] }) {
    const seen = new Set(friends.map((person) => String(person.user_id).toLowerCase()));
    const followed = new Set(publicFollowing.map((person) => String(person.user_id).toLowerCase()));
    const pending = [...requested, ...publicFollowing].filter((person) => {
        const id = String(person.user_id).toLowerCase();
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
    }).map((person) => ({ person, kind: followed.has(String(person.user_id).toLowerCase()) ? "following" : "requested" }));
    return [...pending, ...unique(friends).map((person) => ({ person, kind: "friend" }))];
}

/** Rows whose name or @username holds the query (any case, accents ignored; spaces and a leading @ dropped). */
export function filterRows(rows, query) {
    const needle = normalize(String(query || "").trim().replace(/^@+/, ""));
    if (!needle) return rows;
    return rows.filter(({ person }) => {
        const name = [person.first_name, person.last_name].filter(Boolean).join(" ") || person.name || "";
        return normalize(name).includes(needle) || normalize(person.username || "").includes(needle);
    });
}

const normalize = (text) => String(text).normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Friends plus your adds still waiting; null until both are known. */
export function followingCount(friends, requested) {
    if (!Number.isFinite(friends) || !Number.isFinite(requested)) return null;
    return Math.max(0, friends) + Math.max(0, requested);
}

export const hasRow = (rows, personId) => rows.some((row) => sameId(row.person.user_id, personId));
