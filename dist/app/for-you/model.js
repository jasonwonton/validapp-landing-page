// For You on the web: the pure parts (no DOM). Copy is the iPhone app's,
// word for word (six7 ios/Six7/Six7/Views/Feed/ForYou/*, Views/Profile/
// AltPostProfileScreen*, Models/ForYouPost.swift); apostrophes are kept
// straight or curly exactly as iOS writes them.

export const COPY = Object.freeze({
    forYou: "For You",
    feed: "Feed",
    loadingPosts: "Loading posts",
    loadingMore: "Loading more posts",
    emptyTitle: "Nothing here yet",
    emptyMessage: "Be the first to post a video or photo.",
    emptyMessageWatchOnly: "New videos and photos will show up here.",
    failedTitle: "Couldn't load For You",
    failedMessage: "Check your connection and try again.",
    pendingTitle: "More posts may be available",
    pendingMessage: "Try loading more posts.",
    endTitle: "That's all for now",
    endMessage: "Check back later or refresh to see what's available.",
    endFailedTitle: "Couldn't load more",
    tryAgain: "Try again",
    refresh: "Refresh",
    couldntPlay: "Couldn't play. Tap to retry",
    loadingPill: "Loading…",
    videoPaused: "Video paused",
    like: "Like",
    unlike: "Unlike",
    likes: "Likes",
    comments: "Comments",
    notInterested: "Not interested",
    report: "Report",
    repost: "Repost",
    removeRepost: "Remove repost",
    repostFailed: "Couldn’t repost",
    removeRepostFailed: "Couldn’t remove repost",
    retryRepost: "Retry",
    repostProfileChanged: "Profile changed. Tap Repost again.",
    share: "Share",
    close: "Close",
    // ForYouPageLabels.swift (ForYouCarouselSoundFailedLabel): the browser refused sound.
    soundFailed: "Sound couldn't play. Tap to retry",
    block: "Block",
    cancel: "Cancel",
    ok: "OK",
    showCaption: "Show full caption",
    collapseCaption: "Collapse caption",
    more: "more",
    less: "less",
    watchOnlyAge: "Your account can watch For You. Liking, commenting and following aren’t available.",
    watchOnlyParent: "A parent turned off For You profiles.",
    followErrorTitle: "Couldn't follow",
    followErrorMessage: "Couldn’t follow. Please try again.",
    // Report sheet (ForYouReportSheet.swift).
    reportTitle: "Report this post",
    reportSubtitle: "What's going on?",
    reportBack: "Back to reasons",
    reportDetailsPlaceholder: "Add details (optional)",
    reportSend: "Send report",
    reportFailed: "Your report didn't go through. Try again.",
    reportThanks: "Thanks. We'll review it.",
    reportSelfHarm: "If someone might be in danger right now, call 911. You can call or text 988 any time to talk to someone.",
    personBlockMessage: "They won't be able to message you or see your Story. They won't be told. You both stay in any groups you share.",
    // Comments (ForYouCommentsSheet.swift, ForYouCommentsListStatus.swift).
    closeComments: "Close comments",
    loadingComments: "Loading comments",
    commentsFailed: "Couldn't load comments",
    noComments: "No comments yet",
    creator: "Creator",
    // Profile (AltPostProfileScreen.swift, ForYouProfileComponents.swift).
    loadingProfile: "Loading profile",
    profileUnavailable: "This profile isn’t available.",
    profileOptions: "Profile options",
    privateTitle: "This profile is private",
    privateMessage: "Follow to see their posts.",
    gridEmpty: "No posts to show yet.",
    gridFailed: "Couldn't load these posts",
    loadMore: "Load more",
    pinned: "Pinned",
    mutuals: "Mutuals",
    follow: "Follow",
    followBack: "Follow back",
    requested: "Requested",
    unfollow: "Unfollow",
    followUpdateFailed: "Couldn’t update your follow. Please try again.",
    followUnavailable: "Following isn’t available for this profile right now.",
    unfollowPublic: "They won’t be told.",
    cancelRequest: "Cancel request",
    blockProfileTitle: "Block their For You profiles?",
    blockProfileMessage: "This hides this account's For You profiles from you and yours from them and removes your For You follows. It doesn't block their main account or change main-profile friendships or chats.",
    blockFailed: "Couldn't confirm the block. Please try again.",
    back: "Back",
});

/** ForYouReportSheet's reasons, in order (label → `reason`; PostsAPI.swift). */
export const REPORT_REASONS = Object.freeze([
    { value: "nudity", label: "Nudity or sexual content", icon: "eye-slash" },
    { value: "bullying", label: "Bullying or harassment", icon: "chat-pair-alert" },
    { value: "violence", label: "Violence or dangerous acts", icon: "warning" },
    { value: "self_harm", label: "Self-harm", icon: "heart-square" },
    { value: "hate", label: "Hate", icon: "megaphone-line" },
    { value: "spam", label: "Spam or scam", icon: "mail-badge" },
    { value: "impersonation", label: "Pretending to be me or someone else", icon: "person-circle-question" },
    { value: "minor_safety", label: "Someone under 13 / a child's safety", icon: "child" },
    { value: "other", label: "Something else", icon: "ellipsis-circle" },
]);
export const REPORT_DETAILS_MAX = 500;

/** The comments page's refusal text (ForYouCommentsModel+Refusal.swift). */
export function refusalText(reason) {
    return {
        comments_off: "Comments are off for this post.",
        comments_known_only: "Only people they know can comment on this post.",
        comments_friends_only: "Only their friends can comment on this post.",
        comments_followers_only: "Only followers can comment. Follow this profile to comment.",
        commenting_restricted: "Your commenting is paused for now.",
    }[reason] || "You can't comment on this post.";
}

/** ForYouCountFormat.short: 999, 1.2K, 9.9K, 12K, 1M (floored; never "1.0K"). */
export function formatShort(value) {
    const n = Math.max(0, Math.floor(Number(value) || 0));
    if (n < 1000) return String(n);
    const [unit, suffix] = n < 1_000_000 ? [1000, "K"] : [1_000_000, "M"];
    const scaled = n / unit;
    if (scaled < 10) {
        const tenths = Math.floor(scaled * 10) / 10;
        return `${Number.isInteger(tenths) ? tenths.toFixed(0) : tenths.toFixed(1)}${suffix}`;
    }
    return `${Math.floor(scaled)}${suffix}`;
}

/** Profile stats (iOS compactName, 0–1 fraction digits); null shows "–". */
export function formatStat(value) {
    if (value === null || value === undefined) return "–";
    return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(Math.max(0, Number(value) || 0));
}

/** "1 like" / "1,204 likes" (the rail's spoken value). */
export function spokenCount(n, singular, plural = `${singular}s`) {
    const value = Math.max(0, Number(n) || 0);
    return `${value.toLocaleString("en-US")} ${value === 1 ? singular : plural}`;
}

/** ChatInboxRowModel.compactTime: now, 5m, 3h, 2d, 4w. */
export function compactTime(iso, now = Date.now()) {
    const then = Date.parse(iso);
    if (!Number.isFinite(then)) return "";
    const seconds = Math.max(0, (now - then) / 1000);
    if (seconds < 60) return "now";
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
    if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h`;
    if (seconds < 7 * 86_400) return `${Math.floor(seconds / 86_400)}d`;
    return `${Math.floor(seconds / (7 * 86_400))}w`;
}

export function commentsTitle(count) {
    const n = Math.max(0, Number(count) || 0);
    if (n === 0) return "Comments";
    if (n === 1) return "1 comment";
    return `${formatShort(n)} comments`;
}

export function repliesToggle(count, shown = 0) {
    const remaining = Math.max(0, count - shown);
    if (shown > 0) return `View ${remaining} more`;
    return remaining === 1 ? "View 1 reply" : `View ${remaining} replies`;
}

/** "@username", else the display name (post.ownerLine). */
export function ownerLine(owner = {}) {
    if (owner.username) return `@${owner.username}`;
    return [owner.first_name, owner.last_name].filter(Boolean).join(" ") || "";
}

/** ForYouRelationTag: friends → Friend, following → Following, else none. */
export function relationTag(feedSource) {
    return { friends: "Friend", following: "Following" }[feedSource] || null;
}

// Only the viewer-specific list can associate friends with a post. Never
// infer names from the total, or connect a main identity to an alt post.
export function friendsLiked(post, viewer, blocked) {
    const source = post.liked_by_friends;
    if (!viewer || post.owner?.identity_kind !== "main" || !Array.isArray(source) || !source.length) return null;
    const friends = [];
    const shown = source.slice(0, 3);
    for (const friend of shown) {
        const id = friend?.user_id;
        if (typeof id !== "string" || !id || id === viewer || id === post.owner.user_id || blocked(id)
            || friends.some(person => person.user_id === id)) continue;
        friends.push({
            user_id: id,
            first_name: typeof friend.first_name === "string" ? friend.first_name.trim() : "",
            username: typeof friend.username === "string" ? friend.username.trim() : "",
            profile_picture_url: typeof friend.profile_picture_url === "string" ? friend.profile_picture_url : null,
        });
    }
    if (!friends.length) return null;
    const count = post.liked_by_friends_count;
    const total = Number.isSafeInteger(count) ? Math.max(count - (shown.length - friends.length), friends.length) : friends.length;
    return { friends, total };
}

/** ForYouFriendsLiked: "Liked by Maya", "… and Leo", "… and 3 others". */
export function likedByLine(friends = [], total = friends.length, spoken = false) {
    if (!friends.length) return null;
    const name = (friend) => friend.first_name || friend.username || "A friend";
    const count = Math.max(total || 0, friends.length);
    if (count === 1) return `Liked by ${name(friends[0])}`;
    if (count === 2 && friends.length >= 2) return `Liked by ${name(friends[0])} and ${name(friends[1])}`;
    const others = count - 1;
    if (spoken) return `Liked by ${name(friends[0])} and ${others} other ${others === 1 ? "friend" : "friends"}`;
    return `Liked by ${name(friends[0])} and ${others} ${others === 1 ? "other" : "others"}`;
}

export function isVideoPost(post) {
    const first = post?.media?.[0];
    return post?.kind !== "carousel" && String(first?.content_type || "").startsWith("video/");
}

/** The rail's like count: never 0 once the viewer liked it. */
export function likeCount(post) {
    return Math.max(Number(post?.counts?.likes) || 0, post?.liked_by_me ? 1 : 0);
}

export function isAltOwner(post) {
    return post?.owner?.identity_kind === "alt";
}

/** The rail's follow badge (ForYouRail): a For You profile not followed yet. */
export function followBadge(post) {
    const follow = post?.owner?.follow;
    if (!isAltOwner(post) || !follow || follow.following || post.owner.is_mine) return null;
    if (!(follow.can_follow || follow.requested)) return null;
    const handle = ownerLine(post.owner);
    if (follow.requested) return { state: "requested", label: `Requested ${handle}` };
    if (follow.follows_you) return { state: "follow", label: `Follow back ${handle}` };
    if (follow.is_private) return { state: "follow", label: `Request to follow ${handle}` };
    return { state: "follow", label: `Follow ${handle}` };
}

/** The profile's follow button (ForYouPrivacyAPI.swift). */
export function profileFollowButton(profile) {
    if (!profile) return null;
    if (profile.is_following) return { label: COPY.unfollow, action: "unfollow", primary: false };
    if (profile.requested) return { label: COPY.requested, action: "cancel", primary: false };
    if (!profile.can_follow) return null;
    return { label: profile.follows_you ? COPY.followBack : COPY.follow, action: "follow", primary: true };
}

/** The profile's stats row; hidden when the server sends nulls (an under-18 owner). */
export function profileStats(profile) {
    if (!profile || profile.followers === null || profile.followers === undefined
        || profile.following === null || profile.following === undefined) return [];
    const word = (n, one, many) => (Number(n) === 1 ? one : many);
    return [
        { value: formatStat(profile.posts), label: word(profile.posts, "Post", "Posts") },
        { value: formatStat(profile.followers), label: word(profile.followers, "Follower", "Followers") },
        { value: formatStat(profile.following), label: "Following" },
        { value: formatStat(profile.likes), label: word(profile.likes, "Like", "Likes") },
    ];
}

/**
 * Whether Follow is offered: to anyone who isn't watch-only. With no For You
 * profile yet, a tap opens setup first and then follows (ForYouProfileGate,
 * profile-gate.js); the web never makes a profile silently.
 */
export function canFollow(selection) {
    return !selection?.for_you_mode || selection.for_you_mode === "profile";
}

/** The watch-only line (ForYouProfileSetupModel), or null when the viewer can interact. */
export function watchOnlyLine(selection) {
    if (!selection || selection.for_you_mode === "profile" || !selection.for_you_mode) return null;
    return selection.for_you_mode_reason === "parent" ? COPY.watchOnlyParent : COPY.watchOnlyAge;
}

/**
 * The posts the viewer has loaded, in order, with what the iPhone removes
 * client-side at once (ForYouPageRemovals): a Not-interested or reported
 * post, and every post of a blocked For You profile or blocked account. A
 * page that arrives later is filtered against the same removals.
 */
export class FeedList {
    constructor() {
        this.reset();
        this.removedPosts = new Set();
        this.blockedProfiles = new Set();
        this.blockedAccounts = new Set();
    }

    denies(post) {
        if (!post?.id || this.removedPosts.has(post.id)) return true;
        const owner = post.owner?.user_id;
        return isAltOwner(post) ? this.blockedProfiles.has(owner) : this.blockedAccounts.has(owner);
    }

    /** Appends a page; duplicates and removed posts are dropped. Returns the added posts. */
    append(page, { playable = () => true } = {}) {
        const seen = new Set(this.posts.map((post) => post.id));
        const added = [];
        for (const post of page?.posts || []) {
            if (seen.has(post.id) || this.denies(post) || !playable(post)) continue;
            seen.add(post.id);
            added.push(post);
        }
        // ForYouFeedPages.placeCards runs on the accepted posts only. These
        // boundaries are per feed visit, independent of how pages are split.
        let popular = false;
        for (const post of added) {
            const source = post.feed_source;
            if (["school", "friends", "following", "contacts"].includes(source)) this.sawLocal = true;
            const beyond = source === "global" || source === "nearby";
            if (beyond) popular = true;
            const kind = beyond && this.sawLocal ? "caught-up" : source === "replay" ? "replay" : null;
            if (kind && !this.shownCards.has(kind)) {
                this.shownCards.add(kind);
                this.cards.set(kind, post.id);
            }
        }
        if (!this.loadedOnce) this.popularPill = popular && !this.sawLocal;
        this.posts.push(...added);
        // ForYouFeedPages.receive treats a repeated cursor as the end,
        // even when this page added a post.
        const next = page?.next_cursor || null;
        this.cursor = next === this.cursor ? null : next;
        this.loadedOnce = true;
        return added;
    }

    get hasMore() { return Boolean(this.cursor); }

    // Removing a card's anchor moves it before the next remaining post.
    // No successor means retire it without another interruption later.
    moveCards() {
        for (const [kind, id] of this.cards) {
            const at = this.posts.findIndex(post => post.id === id);
            if (at < 0 || !this.denies(this.posts[at])) continue;
            const next = this.posts.slice(at + 1).find(post => !this.denies(post));
            if (next) this.cards.set(kind, next.id);
            else this.cards.delete(kind);
        }
    }

    /** Removes one post; returns its former index or -1. */
    removePost(id) {
        this.removedPosts.add(id);
        this.moveCards();
        const index = this.posts.findIndex((post) => post.id === id);
        if (index >= 0) this.posts.splice(index, 1);
        return index;
    }

    /** A blocked For You profile (`alt` identity id) or main account: every post goes. */
    blockOwner(ownerId, { alt = true } = {}) {
        (alt ? this.blockedProfiles : this.blockedAccounts).add(ownerId);
        this.moveCards();
        const removed = this.posts.filter((post) => this.denies(post)).map((post) => post.id);
        this.posts = this.posts.filter((post) => !this.denies(post));
        return removed;
    }

    update(id, change) {
        const post = this.posts.find((item) => item.id === id);
        if (post) change(post);
        return post;
    }

    reset() {
        this.posts = [];
        this.cursor = null;
        this.loadedOnce = false;
        this.sawLocal = false;
        this.popularPill = false;
        this.shownCards = new Set();
        this.cards = new Map();
    }
}
