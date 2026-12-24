// The follow lists' rules and words, word for word from the iPhone
// (ForYouPublicFollowListModel.swift, ForYouFollowListModel.swift,
// ForYouFollowListParts.swift, PostingIdentityFollowsAPI.swift). No DOM.

export const LIST_COPY = {
    followers: "Followers",
    following: "Following",
    search: "Search",
    clearSearch: "Clear search",
    sortBy: "Sort by",
    sorts: { default: "Default", newest: "Date followed: Newest", oldest: "Date followed: Oldest" },
    peopleYouKnow: "People you know",
    everyoneElse: "Everyone else",
    loadFailed: "Couldn’t load this list.",
    tryAgain: "Try again",
    noMatches: "No one matches.",
    noFollowersPublic: "No followers to show.",
    noFollowingPublic: "Not following anyone to show.",
    noFollowersOwn: "No followers yet.",
    noFollowingOwn: "Not following anyone yet.",
    closedPrivate: "This profile is private. Follow it to see who follows it.",
    closedUnavailable: "This list isn’t available.",
    follow: "Follow",
    followBack: "Follow back",
    followingButton: "Following",
    requested: "Requested",
    message: "Message",
    you: "You",
    mutual: "Mutual",
    known: { friend: "Friend", follows_you: "Follows you", following: "Following" },
    unfollow: "Unfollow",
    cancelRequest: "Cancel request",
    removeFollower: "Remove follower",
    remove: "Remove",
    block: "Block",
    blockTitle: "Block their For You profiles?",
};

export const closedHidden = (handle) => `@${handle} keeps this private.`;
export const newPostsLabel = (count) => (count <= 0 ? null : count === 1 ? "1 new post" : count >= 9 ? "9+ new posts" : `${count} new posts`);

/** "Followed by @a, @b and 3 others you know"; null with no one. */
export function knownLine(page) {
    const count = Number(page?.known_count) || 0;
    const preview = Array.isArray(page?.known_preview) ? page.known_preview : [];
    if (count <= 0 || !preview.length) return null;
    const names = preview.slice(0, 2).map((name) => `@${name}`);
    const others = count - names.length;
    const word = others === 1 ? "other" : "others";
    if (names.length === 1) return others <= 0 ? `Followed by ${names[0]}` : `Followed by ${names[0]} and ${others} ${word} you know`;
    return others <= 0 ? `Followed by ${names[0]} and ${names[1]}` : `Followed by ${names[0]}, ${names[1]} and ${others} ${word} you know`;
}

/** Why a list is closed (ForYouPublicFollowListModel.closedReason), or null. */
export function closedReason(error) {
    const code = error?.detail?.code || error?.detail?.detail?.code;
    if (code === "for_you_follow_lists_hidden") return "hidden";
    if (code === "for_you_profile_private") return "privateProfile";
    if (error?.status === 404 || error?.status === 410) return "unavailable";
    return null;
}

export function sortOptions(list, own) {
    return own && list === "followers" ? ["newest", "oldest"] : ["default", "newest", "oldest"];
}

export const initialSort = (list, own) => (own && list === "followers" ? "newest" : "default");

// The server checks the pair, including message requests and blocks. A mutual
// follow alone never grants chat, including on an older response without the bit.
const canMessage = (row, chat) => chat && row.can_message === true && !row.is_self;

/** ForYouFollowRowAction.others: nothing without a profile to act as. */
export function othersAction(row, showsFollow, chat = false) {
    if (!showsFollow) return null;
    if (!row.is_following) return row.is_requested ? "requested" : "follow";
    return canMessage(row, chat) ? "message" : "following";
}

/** ForYouFollowRowAction.own: Follow back and Requested take precedence. */
export function ownAction(row, list, chat = false) {
    if (list === "followers") {
        if (row.is_requested) return "requested";
        if (!row.is_mutual) return "followBack";
    }
    if (canMessage(row, chat)) return "message";
    return list === "following" ? "following" : null;
}

/** "People you know" over the first known row, "Everyone else" after them. */
export function sectionHeader(rows, index) {
    if (!rows[0]?.known_as) return null;
    if (index === 0) return LIST_COPY.peopleYouKnow;
    return !rows[index].known_as && rows[index - 1].known_as ? LIST_COPY.everyoneElse : null;
}

export const ACTION_TITLE = { follow: LIST_COPY.follow, followBack: LIST_COPY.followBack, following: LIST_COPY.followingButton, requested: LIST_COPY.requested, message: LIST_COPY.message };
