// The bell (six7 docs/activity-inbox.md): what its rows say, how its list is
// grouped, its count, the one read request a visit and where a row goes.
// Kept free of the DOM so node can test it. Every user-facing string is the
// iOS app's, word for word (file references beside each group).

export const COPY = Object.freeze({
    // NotificationsScreen.swift:61, :82; NotificationsList.swift:49
    title: "Notifications",
    emptyTitle: "No notifications yet",
    emptyMessage: "Likes, comments and follows show up here.",
    // NotificationsList.swift:71-73
    sections: Object.freeze({ today: "Today", thisWeek: "This week", earlier: "Earlier" }),
    // NotificationsScreen.swift:248, ActivityInboxRow.swift:64
    unread: "Unread",
    // ChatsTopBar.swift:135
    bellLabel: (count) => (count > 0 ? `Notifications, ${count} unread` : "Notifications"),
    // NotificationsScreen.swift:333 (new friendship), emoji fallback :335
    newFriend: (name) => `You and ${name} are now friends`,
    newFriendSymbol: "🤝",
    // ActivityInboxRow.swift:140
    profileLine: (username) => `on @${username}`,
    // PeopleModels.swift:122 (PersonCard.displayName with no name and no username)
    someoneOnValid: "Someone on Valid",
    // ActivityRowParts.swift:303 (the system back button's words)
    back: "Back",
});

// MARK: - Who (ActivityRowCopy.swift:40-88)

/** A For You profile (`identity_kind: "alt"`) rather than a person. */
export function isForYouProfile(actor) {
    return actor?.identity_kind === "alt";
}

/** The server says so (`auto_named`); else the handle's shape (`user` + 10 digits). */
export function isRandomHandle(actor) {
    if (typeof actor?.auto_named === "boolean") return actor.auto_named;
    return typeof actor?.username === "string" && /^user[0-9]{10}$/.test(actor.username);
}

/** A person's first name, a profile's handle without the @, or null. */
export function actorName(actor) {
    if (!actor) return null;
    if (isForYouProfile(actor)) {
        const handle = actor.username;
        if (!handle || isRandomHandle(actor)) return null;
        return handle;
    }
    const first = typeof actor.first_name === "string" ? actor.first_name.trim() : "";
    return first || null;
}

function others(count) {
    return count === 1 ? "1 other" : `${count} others`;
}

/**
 * "Maya", "Maya and Noah", "Maya, Noah and 3 others", "Maya and 2 others",
 * "Someone", "3 people": parts, each emphasised (`bold`) or not.
 */
export function who(item) {
    const actors = !item?.anonymous && Array.isArray(item?.actors) ? item.actors : [];
    const named = [];
    for (const actor of actors) {
        const name = actorName(actor);
        if (name && !named.includes(name)) named.push(name);
    }
    const count = Math.max(Number(item?.actor_count) || 0, actors.length, 1);
    const shown = named.slice(0, count >= 3 ? 2 : count);
    const rest = count - shown.length;
    const bold = (text) => ({ text, bold: true });
    const plain = (text) => ({ text, bold: false });
    if (shown.length === 0) return count === 1 ? [plain("Someone")] : [bold(`${count} people`)];
    if (shown.length === 1 && rest === 0) return [bold(shown[0])];
    if (shown.length === 1) return [bold(shown[0]), plain(" and "), bold(others(rest))];
    if (rest === 0) return [bold(shown[0]), plain(" and "), bold(shown[1])];
    return [bold(shown[0]), plain(", "), bold(shown[1]), plain(" and "), bold(others(rest))];
}

// MARK: - What (ActivityRowCopy.swift:91-131)

const REACTION_EMOJI = Object.freeze({
    love: "❤️", funny: "😂", eyes: "👀", fire: "🔥",
    surprised: "😮", thumbs_down: "👎", legacy_agree: "👍",
});

/** What happened, after the names; null for a kind whose server text is kept. */
export function predicate(item) {
    const noun = item?.post_kind === "video" ? "video" : "post";
    const single = Math.max(Number(item?.actor_count) || 0, item?.actors?.length || 0) <= 1;
    const emoji = single && item?.detail ? REACTION_EMOJI[item.detail] : undefined;
    const reacted = emoji ? `reacted ${emoji}` : "reacted";
    switch (item?.kind) {
    case "profile_post_liked": case "post_liked_by_profile": case "post_liked": return `liked your ${noun}`;
    case "profile_post_reposted": return `reposted your ${noun}`;
    case "profile_comment_video_replied": return "replied to your comment with a video";
    case "profile_post_video_replied": return `replied to your ${noun} with a video`;
    case "profile_post_commented": case "post_commented": return `commented on your ${noun}`;
    case "profile_comment_replied": case "post_comment_replied": return "replied to your comment";
    case "profile_followed": return "started following you";
    case "profile_follow_requested": return "requested to follow you";
    case "profile_follow_approved": return "accepted your follow request";
    case "profile_mentioned": return "mentioned you in a comment";
    case "post_tried": return `tried your ${noun}`;
    case "post_from_following": case "profile_posted": return `posted a new ${noun}`;
    case "vote_reacted": return `${reacted} to a vote you're in`;
    case "voted_for_reacted": return `${reacted} to a vote you got`;
    case "poll_comment_reacted": case "tbh_comment_reacted": return `${reacted} to your comment`;
    case "tbh_reacted": return `${reacted} to a TBH you're in`;
    case "poll_commented": return "commented on a poll you're in";
    case "tbh_commented": return "commented on a TBH";
    case "story_tagged": return "tagged you in their Story";
    case "story_capture": return item.detail === "screen_capture" ? "screen recorded your Story" : "screenshotted your Story";
    case "target_voted": return "voted for you. Your boost worked";
    case "plan_invite": return "sent you a plan";
    case "plan_accepted": return "is in for your plan";
    case "plan_hangout_added": return "added to the Hangout";
    case "plan_time_suggested": return "suggested a time for your plan";
    default: return null;
    }
}

/**
 * The row's sentence (ActivityRowCopy.init): the names then " {predicate}.",
 * or the server's `text` alone (kept verbatim) for a kind without a
 * predicate, or a nameless item that is no For You profile's.
 */
export function sentence(item) {
    const what = predicate(item);
    if ((item?.anonymous && !item?.profile) || !what) {
        const text = String(item?.text ?? "");
        return { parts: [{ text, bold: false }], tail: "", plain: text };
    }
    const parts = who(item);
    const tail = ` ${what}.`;
    return { parts, tail, plain: parts.map((part) => part.text).join("") + tail };
}

/** "on @afterclass" under a For You item, unless the sentence already says it. */
export function profileLine(item) {
    const username = item?.profile?.username;
    if (!username || sentence(item).plain.includes(`@${username}`)) return null;
    return COPY.profileLine(username);
}

// MARK: - Faces (ActivityModels.swift:262-281, ActivityRowParts.swift:13-56, 119-143)

/** The emoji the faces slot shows when nobody is named. */
export function symbol(item) {
    switch (item?.kind) {
    case "targeted_by_boost": return "💘";
    case "poke": case "poke_back": return "👉";
    case "identity_revealed": case "question_submitter_identity_revealed": case "free_week_reveal": return "👀";
    case "vote_upvoted": case "voted_for_upvoted": return "❤️";
    case "aura_gifted": return "🔥";
    case "boost_expired": case "target_voted": return "🚀";
    case "question_approved": return "🎉";
    case "camera_filter_ready": return "✨";
    case "story_tagged": case "story_capture": return "📸";
    case "profile_post_liked": return "❤️";
    case "profile_followed": case "profile_follow_approved": return "➕";
    case "profile_follow_requested": return "🔒";
    case "profile_mentioned": return "📣";
    case "plan_invite": case "plan_accepted": case "plan_time_suggested": return "📅";
    case "plan_hangout_added": return "📸";
    default: {
        const kind = String(item?.kind || "");
        return item?.family === "comments" || kind.startsWith("profile_comment") || kind === "profile_post_commented" ? "💬" : "✨";
    }
    }
}

/**
 * The faces: `symbol` (nobody shown), `one` (a 44 pt face with the action
 * badge) or `two` (two 32 pt faces, `actors[0]` in front).
 */
export function faces(item) {
    const actors = Array.isArray(item?.actors) ? item.actors : [];
    if (item?.anonymous || actors.length === 0) return { kind: "symbol", symbol: symbol(item), pink: item?.kind === "targeted_by_boost" };
    if (actors.length >= 2) return { kind: "two", front: actors[0], back: actors[1] };
    return { kind: "one", actor: actors[0], badge: actionBadge(item?.kind) };
}

/** The small mark on a single face, as an `app/ui-icons.js` name and a tone (ActivityActionBadge). */
export function actionBadge(kind) {
    switch (kind) {
    case "profile_post_liked": case "post_liked_by_profile": case "post_liked": return { icon: "heart-filled", tone: "pink" };
    case "profile_post_commented": case "profile_comment_replied": case "post_commented": case "post_comment_replied":
    case "poll_commented": case "tbh_commented": return { icon: "bubble-filled", tone: "teal" };
    case "profile_followed": case "profile_follow_approved": return { icon: "person-plus-filled", tone: "accent" };
    case "profile_follow_requested": return { icon: "lock-filled", tone: "accent" };
    case "profile_post_reposted": return { icon: "repost", tone: "teal" };
    case "profile_comment_video_replied": case "profile_post_video_replied": return { icon: "video", tone: "teal" };
    case "profile_mentioned": return { icon: "at", tone: "accent" };
    case "profile_posted": return { icon: "bell-filled", tone: "accent" };
    default: return null;
    }
}

/** The letter a face shows without a photo ("?" for an unnamed For You profile). */
export function faceLetter(actor) {
    const name = actorName(actor) ?? (isForYouProfile(actor) ? "?" : (actor?.first_name || actor?.username || "?"));
    return Array.from(String(name).trim())[0]?.toLocaleUpperCase() || "?";
}

// MARK: - Time (RelativeTimeText.swift:22-29)

function toDate(value) {
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

/** "now", "5m", "2h", "3d", then the day ("Nov 6"). */
export function compactTime(value, now = new Date()) {
    const date = toDate(value);
    if (!date) return "";
    const elapsed = Math.max(0, (now.getTime() - date.getTime()) / 1000);
    if (elapsed < 60) return "now";
    if (elapsed < 3_600) return `${Math.floor(elapsed / 60)}m`;
    if (elapsed < 86_400) return `${Math.floor(elapsed / 3_600)}h`;
    if (elapsed < 604_800) return `${Math.floor(elapsed / 86_400)}d`;
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/**
 * "5 min. ago", "2 hr. ago", "3 days ago": the abbreviated relative time
 * (Apple's RelativeDateTimeFormatter .abbreviated, on a new friend's row and
 * in a row's spoken label), from the browser's own formatter.
 */
export function abbreviatedTime(value, now = new Date()) {
    const date = toDate(value);
    if (!date) return "";
    const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
    const units = [["year", 31_536_000], ["month", 2_592_000], ["week", 604_800], ["day", 86_400], ["hour", 3_600], ["minute", 60]];
    const format = new Intl.RelativeTimeFormat("en-US", { style: "short", numeric: "always" });
    for (const [unit, size] of units) {
        if (Math.abs(seconds) >= size) return format.format(Math.trunc(seconds / size), unit);
    }
    return format.format(seconds, "second");
}

// MARK: - The list (NotificationsList.swift)

/** How long a new friendship stays in the list (and on the bell). */
export const NEW_FRIEND_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function timestampOf(entry) {
    const date = toDate(entry.type === "activity" ? entry.item.latest_at : entry.friend.since);
    return date ? date.getTime() : -Infinity;
}

/** A friendship from the last week (with a `since`). */
export function isRecentFriend(friend, now = new Date()) {
    const since = toDate(friend?.since);
    return Boolean(since) && now.getTime() - since.getTime() <= NEW_FRIEND_WINDOW_MS;
}

/**
 * The bell's rows, newest first: Activity's groups and friendships from the
 * last week, each once (the first wins), ties by id.
 */
export function merge(activity = [], friends = [], now = new Date()) {
    const entries = [
        ...activity.map((item) => ({ type: "activity", id: `activity-${item.id}`, item })),
        ...friends.filter((friend) => isRecentFriend(friend, now))
            .map((friend) => ({ type: "friend", id: `new-friend-${friend.user_id}`, friend })),
    ];
    const seen = new Set();
    return entries
        .filter((entry) => (seen.has(entry.id) ? false : (seen.add(entry.id), true)))
        .map((entry) => ({ ...entry, timestamp: timestampOf(entry) }))
        .sort((left, right) => (left.timestamp === right.timestamp
            ? (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
            : right.timestamp - left.timestamp));
}

/** "today" (since local midnight), "thisWeek" (the six days before), else "earlier". */
export function sectionOf(timestamp, now = new Date()) {
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekStart = new Date(startOfToday.getFullYear(), startOfToday.getMonth(), startOfToday.getDate() - 6);
    if (timestamp >= startOfToday.getTime()) return "today";
    if (timestamp >= weekStart.getTime()) return "thisWeek";
    return "earlier";
}

/** The merged rows in their sections (empty ones left out), each row with its place in the list. */
export function sections(entries, now = new Date()) {
    const grouped = new Map();
    entries.forEach((entry, index) => {
        const key = sectionOf(entry.timestamp, now);
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push({ index, entry });
    });
    return ["today", "thisWeek", "earlier"]
        .filter((key) => grouped.has(key))
        .map((key) => ({ key, title: COPY.sections[key], rows: grouped.get(key) }));
}

// MARK: - Read state and the count

/** Where this browser keeps when the list was last seen, per account (NotificationsHub.lastVisitKey). */
export function lastVisitKey(userId) {
    return `valid:notifications.lastVisitAt.${String(userId || "").toLowerCase()}`;
}

/** A friendship is new when it came after `seenThrough` (none yet: every one is). */
export function isNewFriendship(friend, seenThrough) {
    const since = toDate(friend?.since);
    if (!since) return false;
    return seenThrough == null ? true : since.getTime() > seenThrough;
}

/** Friendships from the last week newer than the last visit (the bell's friends part). */
export function newFriendCount(friends = [], lastVisitAt = null, now = new Date()) {
    return friends.filter((friend) => isRecentFriend(friend, now) && isNewFriendship(friend, lastVisitAt)).length;
}

/**
 * The bell's number (BellBadge.count, ActivityStore.badgeCount): Activity's
 * unread groups, at least the loaded unread rows, while `activity_log_enabled`
 * is on, plus the new friendships. Not capped here (see `shownCount`).
 */
export function bellCount({ activityEnabled = false, summary = null, loadedUnread = 0, newFriends = 0 } = {}) {
    const serverUnread = summary?.enabled ? Math.max(0, Number(summary.activity_unread) || 0) : 0;
    const activity = activityEnabled ? Math.max(serverUnread, Math.max(0, loadedUnread)) : 0;
    return activity + Math.max(0, newFriends);
}

/** At most 99, no "+" (TabBadgeCount); 0 hides the badge. */
export function shownCount(count) {
    return Math.min(Math.max(0, Math.floor(Number(count) || 0)), 99);
}

/**
 * The visit's one read request (BellVisitRead.request): `through` the newest
 * loaded unread row's `latest_at` (the server's own string) and those rows'
 * ids (at most 200). Null when nothing loaded is unread. Never the Feed
 * Inbox's `inbox_read_through`.
 */
export function readRequest(items = []) {
    const unread = items.filter((item) => item?.unread === true);
    if (!unread.length) return null;
    let newest = unread[0];
    for (const item of unread) {
        if ((toDate(item.latest_at)?.getTime() ?? -Infinity) > (toDate(newest.latest_at)?.getTime() ?? -Infinity)) newest = item;
    }
    return { through: newest.latest_at, ids: unread.map((item) => item.id).slice(0, 200) };
}

// MARK: - Where a row goes (ActivityModels.swift:611-675)

const INBOX_FILTERS = new Set(["polls", "tbhs", "ask_me"]);

function present(value) {
    return value !== null && value !== undefined && String(value) !== "";
}

/** A push-link URL query (web_push.py's own), opened by the app's notification routing. */
function link(entries) {
    return { type: "link", params: Object.fromEntries(entries.filter(([, value]) => present(value)).map(([key, value]) => [key, String(value)])) };
}

/**
 * What tapping a row opens, on the web's existing screens:
 * - `link`: the same in-app URL a web push opens (`params`);
 * - `inbox`: the Feed Inbox on `filter`;
 * - `chat`: a chat (`chatId`); `plan`: an invite before it has a chat;
 * - `hook`: a screen another module owns (`name`: `openPokes`, `openForYou`);
 * - `none`: stay on the list (iOS's rule for an unknown route).
 */
export function destinationAction(destination) {
    const d = destination || {};
    switch (d.route) {
    case "poll":
        if (!Number.isInteger(d.question_answer_id)) return { type: "inbox", filter: "polls" };
        return link([["notification", "feed_item"], ["question_answer_id", d.question_answer_id], ["comment_id", d.comment_id]]);
    case "tbh":
        // iOS ignores a row's comment_id here (ActivityModels.swift:618-620).
        if (!present(d.tbh_response_id)) return { type: "inbox", filter: "tbhs" };
        return link([["notification", "tbh_response"], ["tbh_response_id", d.tbh_response_id]]);
    case "story":
        if (!present(d.story_id)) return { type: "none" };
        return link([["tab", "feed"], ["story", d.story_id]]);
    case "story_viewers":
        if (!present(d.story_id)) return { type: "none" };
        return link([["tab", "feed"], ["story", d.story_id], ["viewers", "1"]]);
    case "my_questions": case "question_approved":
        return link([["notification", "question_submission"]]);
    case "target_back":
        return link([["notification", "targeted_by_boost"]]);
    case "boost_again":
        return link([["notification", "boost_expired"], ["boost_type", d.boost_type === "targeted" ? "targeted" : "global"]]);
    case "profile_aura":
        return link([["notification", "aura_gifted"]]);
    case "free_week_reveal":
        return { type: "inbox", filter: "polls" };
    case "inbox":
        return INBOX_FILTERS.has(d.filter) ? { type: "inbox", filter: d.filter } : { type: "none" };
    case "plan":
        // ActivityModels.swift:651: the chat after acceptance, otherwise the invite.
        if (present(d.chat_id)) return { type: "chat", chatId: String(d.chat_id) };
        return typeof d.plan_id === "string" && d.plan_id ? { type: "plan", planId: d.plan_id } : { type: "none" };
    case "pokes":
        return { type: "hook", name: "openPokes" };
    case "post": case "for_you_profile": case "for_you_follow_requests":
        return { type: "hook", name: "openForYou" };
    case "camera_filter":
        return present(d.filter_id) ? { type: "hook", name: "openFilter" } : { type: "none" };
    default:
        return { type: "none" };
    }
}

// MARK: - Live updates (ActivityStore.receiveLive)

/**
 * An `activity_changed` event: after 2 s of quiet, `run` once (a forced
 * summary read, and the first page again if it was loaded).
 */
export function createLiveRefresh(run, { delayMs = 2_000, schedule = setTimeout, cancel = clearTimeout } = {}) {
    let timer = null;
    return {
        receive(event) {
            if (event?.type !== "activity_changed") return false;
            cancel(timer);
            timer = schedule(() => { timer = null; run(); }, delayMs);
            return true;
        },
        stop() { cancel(timer); timer = null; },
    };
}

/**
 * The name in "You and {name} are now friends" (NotificationRowCopy.firstName):
 * the first name, else PersonCard.displayName: the trimmed full name, else
 * "@username", else "Someone on Valid".
 */
export function newFriendName(friend) {
    const first = typeof friend?.first_name === "string" ? friend.first_name : "";
    if (first !== "") return first;
    const full = String(friend?.name ?? "").trim();
    if (full) return full;
    if (friend?.username) return `@${friend.username}`;
    return COPY.someoneOnValid;
}
