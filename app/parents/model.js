// The small rules of parent access, free of the DOM so node can test them:
// what the child's Privacy row says, which settings a parent of this child
// has, what each save sends and keeps, and how the feed, chats and posts are
// shaped. From the iPhone's ParentApprovalClient.swift, ParentApprovalModel.swift
// (ParentAccessModel), ParentPrivacyCard.swift, ParentFeedAdapter.swift,
// ParentProfileView.swift and ProfilePostsAPI.swift.

import { LINK_COPY, PROFILE_COPY, SIGN_IN_COPY, UNREACHABLE } from "./copy.js";

// Errors --------------------------------------------------------------------

const STATUS_WORDS = {
    401: "You don't have access to that anymore.", 403: "You don't have access to that anymore.",
    404: "That's no longer available.",
    429: "Too many attempts. Please wait a moment and try again.",
    504: "That took too long. Please try again.",
};

function presentable(text) {
    const value = String(text ?? "").trim();
    return value && value.length <= 200 && !/[<{]/.test(value)
        && !/^(Failed to|Invalid response|Invalid URL|Server error)/.test(value) ? value : null;
}

/** UserFacingError.message: the server's sentence, else what its status means, else the screen's own line. */
export function errorText(error, fallback) {
    const status = Number(error?.status);
    if (status === 0 || status === 408) return UNREACHABLE;
    if (!status) return fallback;
    const detail = typeof error.detail === "string" ? error.detail : error.detail?.message;
    return presentable(detail) || STATUS_WORDS[status]
        || (status >= 500 ? "Valid is temporarily unavailable. Please try again shortly." : fallback);
}

/** The parent's session is over: 401, or the server's 403 that says so. */
export function isSessionOver(error) {
    return error?.status === 401 || (error?.status === 403 && error.detail === SIGN_IN_COPY.expired);
}

// Phone and code -------------------------------------------------------------

export function phoneDigits(value) {
    let digits = String(value || "").replace(/\D/g, "");
    if (digits.length > 10 && digits.startsWith("1")) digits = digits.slice(1);
    return digits.slice(0, 10);
}

export function formatPhone(value) {
    const digits = phoneDigits(value);
    if (digits.length < 4) return digits;
    if (digits.length < 7) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

/** Seconds until another code may be asked for (30 when the server didn't say). */
export function resendSeconds(session, now = Date.now(), sentAt = now) {
    const at = Date.parse(session?.resend_available_at || "");
    return Math.max(0, Math.ceil(((Number.isFinite(at) ? at : sentAt + 30_000) - now) / 1000));
}

// The child's side: my-status --------------------------------------------------

/** ChildParentStatus.showsParentAccess: a parent can be linked, one is, or an under-13 permission is on file. */
export function showsParentAccess(status) {
    return Boolean(status && (status.can_link || status.can_unlink || status.monitoring || status.permission_status));
}
export const isParentLinked = (status) => Boolean(status?.monitoring || status?.can_unlink);
export const awaitsUnlink = (status) => isParentLinked(status) && status.unlink_requested === true;
export const scopeOf = (value) => (value === "contacts" ? "contacts" : "full");
/** "Unlinking doesn’t remove your parent’s permission": only beside an optional link. */
export const unlinkKeepsPermission = (status) => status?.permission_status === "approved" && status.parent_link_kind !== "approval";
/** The row opens Link a parent, not the linked detail. */
export const opensLinking = (status) => !isParentLinked(status) && status?.can_link === true;

export function rowSubtitle(status) {
    if (opensLinking(status)) return LINK_COPY.linkSubtitle;
    if (!isParentLinked(status)) return LINK_COPY.permissionSubtitle;
    const linked = LINK_COPY.linkedSubtitle(status.phone_last4);
    return awaitsUnlink(status) ? `${linked} · ${LINK_COPY.unlinkRequested}` : linked;
}

// The parent's side: children and their settings --------------------------------

export const AUDIENCES = Object.freeze(["friends", "school_contacts", "everyone"]);
const audienceValue = (value) => (AUDIENCES.includes(value) ? value : null);
const flag = (value) => (typeof value === "boolean" ? value : null);

function messageAudience(child) {
    const anyone = flag(child.message_requests_from_anyone);
    if (anyone === null) return null;
    return anyone ? "everyone" : child.messages_friends_only === true ? "friends" : "school_contacts";
}

/**
 * ParentPrivacySetting, in the account's own order. `value` reads the child's
 * row (null: this server doesn't send it, so it isn't shown), `safe` is what
 * the parent's lock holds, `save` is the request and `kept` reads its answer.
 */
export const SETTINGS = Object.freeze({
    friendReach: {
        choice: true, value: (child) => (flag(child.school_contacts_only) === null ? null : child.school_contacts_only ? "school_contacts" : "everyone"),
        choices: () => ["school_contacts", "everyone"],
        apply: (value) => ({ school_contacts_only: value !== "everyone" }),
        save: (value) => ["friend-reach", { school_contacts_only: value !== "everyone" }],
        kept: (answer) => (answer.school_contacts_only ? "school_contacts" : "everyone"),
    },
    messageRequests: {
        choice: true, value: messageAudience,
        choices: (child) => (typeof child.messages_friends_only === "boolean" ? AUDIENCES : ["school_contacts", "everyone"]),
        apply: (value, child) => ({
            message_requests_from_anyone: value === "everyone",
            ...(typeof child.messages_friends_only === "boolean" ? { messages_friends_only: value === "friends" } : {}),
        }),
        // An older server has no Friends and takes the old switch.
        save: (value, child) => ["message-requests", typeof child.messages_friends_only === "boolean" ? { audience: value } : { from_anyone: value === "everyone" }],
        kept: (answer, value) => (typeof answer.from_anyone === "boolean" ? (answer.from_anyone ? "everyone" : "school_contacts") : audienceValue(answer.audience) || value),
    },
    contentAudience: {
        choice: true, value: (child) => audienceValue(child.content_audience), choices: () => AUDIENCES,
        apply: (value) => ({ content_audience: value }), save: (value) => ["content-audience", { audience: value }],
        kept: (answer, value) => audienceValue(answer.audience) || value,
    },
    commentAudience: {
        choice: true, value: (child) => audienceValue(child.comment_audience), choices: () => AUDIENCES,
        apply: (value) => ({ comment_audience: value }), save: (value) => ["comment-audience", { audience: value }],
        kept: (answer, value) => audienceValue(answer.audience) || value,
    },
    pollParticipation: {
        value: (child) => flag(child.in_polls), apply: (value) => ({ in_polls: value }),
        save: (value) => ["poll-participation", { in_polls: value }], kept: (answer) => answer.in_polls === true,
    },
    activityStatus: {
        value: (child) => flag(child.activity_status_enabled), apply: (value) => ({ activity_status_enabled: value }),
        save: (value) => ["activity-status", { enabled: value }], kept: (answer) => answer.enabled === true,
    },
    // Any linked parent has this one, under 13 too.
    forYouFeed: {
        anyScope: true, value: (child) => flag(child.for_you_feed_enabled), apply: (value) => ({ for_you_feed_enabled: value }),
        save: (value) => ["for-you-feed", { enabled: value }], kept: (answer) => answer.enabled === true,
    },
    usernameDiscovery: {
        own: true, value: (child) => (child.username_discovery == null ? null : child.username_discovery === "anyone" ? "anyone" : "known"),
        choices: () => ["anyone", "known"], apply: (value) => ({ username_discovery: value }),
        save: (value) => ["username-discovery", { setting: value }], kept: (answer) => (answer.setting === "anyone" ? "anyone" : "known"),
    },
    forYouProfiles: {
        own: true, value: (child) => flag(child.for_you_profiles_enabled), apply: (value) => ({ for_you_profiles_enabled: value }),
        save: (value) => ["for-you-profiles", { enabled: value }], kept: (answer) => answer.enabled === true,
    },
    forYouPrivate: {
        own: true, value: (child) => flag(child.for_you_profiles_private_locked), apply: (value) => ({ for_you_profiles_private_locked: value }),
        save: (value) => ["for-you-profiles", { private_locked: value }],
        kept: (answer, value) => flag(answer.for_you_profiles_private_locked) ?? flag(answer.private_locked) ?? value,
    },
});

/** Whether this parent has the setting: a 13–17 account's link and a server that sends its value. */
export function showsSetting(child, setting) {
    const spec = SETTINGS[setting];
    if (!child || spec.value(child) === null) return false;
    return spec.anyScope === true || child.scope === "contacts";
}

/** The account can't change it while linked: anything but Everyone, or a switch that is off. */
export function isLocked(child, setting) {
    const value = SETTINGS[setting].value(child);
    if (setting === "usernameDiscovery") return value === "known";
    return typeof value === "boolean" ? value === false : value !== null && value !== "everyone";
}

/** What the Settings tab's Privacy card draws for this child. */
export function privacyLayout(child, { profilesOn = false } = {}) {
    const all = Object.keys(SETTINGS);
    const choices = all.filter((key) => SETTINGS[key].choice && showsSetting(child, key));
    const username = showsSetting(child, "usernameDiscovery");
    const switches = all.filter((key) => !SETTINGS[key].choice && !SETTINGS[key].own && showsSetting(child, key));
    const forYouOff = showsSetting(child, "forYouFeed") && child.for_you_feed_enabled === false;
    const hasProfiles = showsSetting(child, "forYouProfiles");
    return {
        shown: choices.length > 0 || username || switches.length > 0 || hasProfiles,
        choices, username, switches,
        about: profilesOn && (choices.length > 0 || username),
        // All of For You off: its profiles are off with it (the server refuses them meanwhile).
        profiles: hasProfiles && !forYouOff,
        keepPrivate: hasProfiles && !forYouOff && child.for_you_profiles_enabled !== false && showsSetting(child, "forYouPrivate"),
        note: forYouOff ? "forYouOff" : child.for_you_profiles_enabled === false ? "profilesOff" : child.for_you_feed_child_off === true ? "childOff" : null,
    };
}

export const asksToUnlink = (child) => child?.unlink_requested === true;
/** Settings’ own Unlink: a 13–17 account; while the child asks, the request’s card has it. */
export const offersUnlink = (child) => child?.can_unlink === true && !asksToUnlink(child);
/** An under-13 permission is paused or active; an optional link has none ("linked"). */
export const managesPermission = (child) => Boolean(child) && child.permission_status !== "linked";
export const isPaused = (child) => child?.permission_status === "withdrawn";

/** The children list, its fields as text and booleans only (nothing else is kept). */
export function childList(answer) {
    return {
        children: (Array.isArray(answer?.children) ? answer.children : []).filter((child) => child?.user_id)
            .map((child) => ({ ...child, user_id: String(child.user_id), first_name: String(child.first_name || ""), last_name: String(child.last_name || ""), username: String(child.username || "") })),
        ended: (Array.isArray(answer?.ended_children) ? answer.ended_children : [])
            .map((child) => ({ first_name: String(child.first_name || ""), message: child.message || null })),
    };
}

// Feed ------------------------------------------------------------------------

const FEED_KINDS = new Set(["own_activity", "received_vote", "school_activity"]);

/** A page's cards the Feed would draw, in order, without any already shown. */
export function feedCards(page, shown = []) {
    const seen = new Set(shown.map((card) => String(card.question_answer_id)));
    return (Array.isArray(page?.items) ? page.items : []).filter((card) => {
        const id = String(card?.question_answer_id ?? "");
        if (!id || !FEED_KINDS.has(card.item_type) || seen.has(id)) return false;
        seen.add(id);
        return true;
    });
}

/** The card's "from …" line (feed-sender.js feedVoterLine): the child by name for their own vote, never a voter's name or letter. */
export function feedDetail(card, child, feedVoterLine) {
    const { current_user_voted, voter_gender, voter_grade } = card;
    return feedVoterLine({ current_user_voted, voter_gender, voter_grade }, {
        personal: true, currentName: `${child.first_name} ${child.last_name}`.trim(), safeGrade: true,
    });
}

/** ReactionSummaryCluster: up to three kinds, most first. */
export function topReactions(summary = {}) {
    return Object.entries(summary || {}).filter(([, count]) => Number(count) > 0)
        .sort(([a, left], [b, right]) => Number(right) - Number(left) || (a < b ? -1 : 1)).slice(0, 3).map(([type]) => type);
}

/** The web Feed's own times: "now", "5m", "3h", "2d", then the day. */
export function shortTime(value, now = Date.now()) {
    const time = Date.parse(value);
    if (!Number.isFinite(time)) return "";
    const elapsed = Math.max(0, (now - time) / 1000);
    if (elapsed < 60) return "now";
    if (elapsed < 3_600) return `${Math.floor(elapsed / 60)}m`;
    if (elapsed < 86_400) return `${Math.floor(elapsed / 3_600)}h`;
    if (elapsed < 604_800) return `${Math.floor(elapsed / 86_400)}d`;
    return new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// Chats -----------------------------------------------------------------------

/** An earlier page joined to what is shown, oldest first, each message once. */
export function mergeMessages(shown, page) {
    const known = new Set(shown.map((message) => message.id));
    return [...(Array.isArray(page?.messages) ? page.messages : []).filter((message) => message?.id && !known.has(message.id)), ...shown]
        .sort((left, right) => left.sequence - right.sequence);
}

// Profile and posts -------------------------------------------------------------

/** "Lincoln High · Sophomore", either half alone, or null. */
export function profileDetails(school, grade) {
    return [school, grade].filter((value) => String(value ?? "").trim()).join(" · ") || null;
}

export function audienceLine(child, { mainPosts = false } = {}) {
    if (child.scope === "full") return PROFILE_COPY.underThirteen;
    return PROFILE_COPY.audience(child.first_name, mainPosts ? "posts" : "Stories", child.content_audience);
}

const counted = (value, one, many) => `${Number(value || 0).toLocaleString("en-US")} ${Number(value || 0) === 1 ? one : many}`;
/** "12 posts · 40 followers · 3 following". */
export function countsLine(profile) {
    return [counted(profile.posts, "post", "posts"), counted(profile.followers, "follower", "followers"), counted(profile.following, "following", "following")].join(" · ");
}

/** MyProfileStatsRow.format: 312, 1.2K, 3M. */
export function compactCount(value) {
    return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(Number(value) || 0);
}

export const isVideoMedia = (media) => String(media?.content_type || "").startsWith("video/");
export const isCarousel = (post) => post?.kind === "carousel" && (post.media || []).length > 1;

/** The tile's picture: a video's poster frame, a carousel's first photo. */
export function gridImage(post) {
    const first = post?.media?.[0];
    if (!first) return null;
    const url = post.kind === "video" || isVideoMedia(first) ? first.thumbnail_url : first.url || first.thumbnail_url;
    return url ? { url, headers: first.request_headers || {} } : null;
}

export function newPosts(page, shown = []) {
    const known = new Set(shown.map((post) => post.id));
    return (Array.isArray(page?.posts) ? page.posts : []).filter((post) => post?.id && !known.has(post.id) && known.add(post.id));
}
