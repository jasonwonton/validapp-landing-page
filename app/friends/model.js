// Friends and Add: the words, the relation rules and the small pure helpers,
// kept free of the DOM so node can test them. Every user-facing string is the
// iOS app's, word for word (curly and straight apostrophes as in the Swift).
// Lists (row pills, Requests rows, Quick Add, the friends list) follow the
// reference iOS tree; the profile's own button follows release/1.6072-2
// ("Add" / "Add back", PR #2246). File references are relative to
// ios/Six7/Six7/ in the six7 repo unless they name Six7Core.

export const COPY = Object.freeze({
    // ViewModels/People/FriendsModel.swift (FriendsCopy)
    unfriendMessage: "Your chat stays. If either of you sends a message, it asks the other to be friends again.",
    noFriends: "No friends yet",
    noFriendsDetail: "Friends can message you without a request. Find people you know in Suggested.",
    noSuggestions: "No suggestions right now",
    requestNotSent: "Couldn't follow them right now.",
    noMatches: "No matches",
    sentRequestsTitle: "Sent requests",
    loadMoreFailed: "Couldn't load more friends.",
    unfriendTitle: (name) => `Remove ${name} as a friend?`,
    removeFriend: "Remove friend",
    remove: "Remove",
    followBack: "Follow back",
    follow: "Follow",
    following: "Following",
    requested: "Requested",
    friendsSegment: "Friends",
    requestsTitle: "Requests",
    suggestedSegment: "Suggested",
    loadFailed: "Couldn't load your friends.",
    unfriendFailed: "Couldn't unfriend. Try again.",
    hideFailed: "Couldn't hide that. Try again.",
    noFriendsMatch: (query) => `No friends match “${String(query).trim()}”.`,
    usernameNotFound: (username) => `No one found for @${username}. They may only let people who know them find them by username. Ask them to add you instead.`,
    // release/1.6072-2 FriendsModel.swift:51-52 (the main profile only)
    add: "Add",
    addBack: "Add back",

    // Views/People/FriendsView.swift
    title: "Friends",
    searchPrompt: "Search people by name or @username",
    friendsSection: "Friends",
    peopleSection: "People",
    requestsLabel: (count) => `Requests, ${count}`,
    seeAll: (count) => `See all ${count}`,
    openProfile: "Open profile",
    yourFriends: "Your friends",
    yourFriendsLabel: (countText) => `Your friends, ${countText}`,
    opensFriendsList: "Opens your friends list",
    moreFor: (name) => `More for ${name}`,
    hideSuggestion: (name) => `Hide ${name}`,
    dismissesMessage: "Dismisses the message",
    friendsBadge: "Friends",

    // Views/People/FriendAddButton.swift
    followLabel: (name) => `Follow ${name}`,
    dailyLimitValue: "Daily limit reached",
    followBackLabel: (name) => `Follow back ${name}`,
    friendsPill: "Friends",
    unavailable: "Unavailable",
    chat: "Chat",
    chatWith: (name) => `Chat with ${name}`,

    // Views/People/QuickAddStrip.swift
    quickAdd: "Quick Add",
    hide: "Hide",
    hideQuickAdd: "Hide Quick Add",
    hidesForAWeek: "Hides it for a week",
    seeAllShort: "See all",
    seeAllSuggestions: "See all suggestions",
    opensTheirProfile: "Opens their profile",

    // Views/TopBar/ChatsTopBar.swift:77-82
    addFriends: "Add friends",
    addFriendsWithRequests: (count) => `Add friends, ${count} requests`,
    addFriendsHint: "Search people, answer requests, see suggestions",

    // release/1.6072-2 Views/People/ProfileFriendActions.swift
    loading: "Loading",
    cancelYourRequest: "Cancel your request",
    removeLabel: (name) => `Remove ${name}`,
    addLabel: (name) => `Add ${name}`,
    addBackLabel: (name) => `Add back ${name}`,
    unfollow: "Unfollow",
    unfollowMessage: "Their posts stop showing up for you as Following. They won’t be told.",
    unfollowTitle: (handleOrName) => `Unfollow ${handleOrName}?`,

    // Views/Profile/MyFollowsScreen.swift (MyFollowsCopy)
    listSearchPrompt: "Search by name or @username",
    tryAgain: "Try again",
    cancelRequest: "Cancel request",
    cancelMessage: "They won’t be told.",
    cancelTitle: (name) => `Cancel your request to ${name}?`,
    friendsExplainer: "People you follow who follow you back.",
    friendsEmptyDetail: "Friends are people you follow who follow you back.",
    noOneMatches: (query) => `No one matches “${String(query).trim()}”.`,

    // ViewModels/People/FollowersCopy.swift (an add waiting on you)
    removeRequestTitle: (name) => `Remove ${name}?`,
    removeRequestMessage: "They won’t be told. Their add goes away, and they won’t count as a follower.",

    // Views/Components/ValidConfirmation.swift
    cancel: "Cancel",

    // ViewModels/People/AddPeopleModel+Errors.swift
    notFound: "No one with that username",
    addingUnavailable: "Adding people isn't available on your account",
    requestUnavailable: "This request can't be accepted right now.",
    rateLimited: "Too many tries. Wait a moment and try again.",
    tooManyPending: "You have a lot of pending adds. Cancel some before adding more.",
    serviceUnavailable: "Adding people isn't available right now. Try again soon.",
    dailyLimitTomorrow: "Daily add limit reached. Try again tomorrow.",
    dailyLimitAt: (when) => `Daily add limit reached — resets ${when}`,

    // ViewModels/People/AddPeopleModel.swift
    lookupFailed: "Couldn't look that up. Try again.",
    chatFailed: "Couldn't open the chat. Try again.",
    updateFailed: "Couldn't update that. Try again.",
});

// MARK: - Names

export function displayName(person) {
    const name = String(person?.name || "").trim();
    if (name) return name;
    const joined = [person?.first_name, person?.last_name].filter(Boolean).join(" ").trim();
    return joined || (person?.username ? `@${person.username}` : "");
}

/** The first name, or the whole name when there is none (PeopleSafetyChecks.firstName). */
export function firstName(person) {
    const first = String(person?.first_name || "").trim();
    return first || displayName(person);
}

export function handle(person) {
    return person?.username ? `@${person.username}` : null;
}

export function sameId(a, b) {
    return a != null && b != null && String(a).toLowerCase() === String(b).toLowerCase();
}

// MARK: - Relations

/**
 * The server's relation values (`PeopleRelation`): "none" | "requested" |
 * "added_you" | "added" | "self". `null` means unknown: never guessed.
 */
export const RELATIONS = Object.freeze(["none", "requested", "added_you", "added", "self"]);

/**
 * A row's pill (PersonRowAction.resolve + FriendAddButton):
 * kind is "unavailable" | "follow" | "requested" | "following" | "follow_back" | "friends" | "none".
 * `showsFriendsLabel` (Suggested, Quick Add) draws a grey "Friends" for a friend.
 */
export function rowPill({ relation, canAdd = true, isPublic = false, showsFriendsLabel = false, addPaused = false, name = "" }) {
    if (canAdd === false) return { kind: "unavailable", label: COPY.unavailable, disabled: true };
    switch (relation) {
    case "none":
        return {
            kind: "follow", label: COPY.follow, ariaLabel: COPY.followLabel(name),
            disabled: addPaused, ariaValue: addPaused ? COPY.dailyLimitValue : null,
        };
    case "requested":
        return isPublic
            ? { kind: "following", label: COPY.following, disabled: true }
            : { kind: "requested", label: COPY.requested, disabled: true };
    case "added_you":
        return { kind: "follow_back", label: COPY.followBack, ariaLabel: COPY.followBackLabel(name) };
    case "added":
        return showsFriendsLabel ? { kind: "friends", label: COPY.friendsPill, disabled: true } : { kind: "none" };
    default:
        return { kind: "none" };
    }
}

/**
 * The profile's friend action (release/1.6072-2 ProfileFriendAction.resolve,
 * the classic layout; no redesigned relation line):
 * "loading" | "add" | "requested" | "following" | "accept" | "friends" | "unavailable" | "none".
 */
export function profileAction({ relation, resolved, canAdd = true, blockedByViewer = false, canAddPeople = true, friendsEnabled = true, isPublic = false }) {
    if (relation === "self") return "none";
    // A block: the safety pack's own menu (Unblock lives there); nothing here.
    if (blockedByViewer) return "none";
    // As AddPeopleModel.add and .accept: with Friends on, an account that may
    // not add people (under 13) still adds inside its reach.
    const mayAnswer = canAddPeople || friendsEnabled;
    switch (relation) {
    case "added": return "friends";
    case "requested": return isPublic ? "following" : "requested";
    case "added_you": return mayAnswer ? "accept" : "none";
    case "none":
        if (!resolved) return "loading";
        if (canAdd === false) return "unavailable";
        return mayAnswer ? "add" : "none";
    default:
        return resolved ? "none" : "loading";
    }
}

/** The profile button's title (release wording; a public account still says Follow). */
export function profileTitle(action, { isPublic = false } = {}) {
    switch (action) {
    case "add": return isPublic ? COPY.follow : COPY.add;
    case "requested": return COPY.requested;
    case "following": return COPY.following;
    case "accept": return COPY.addBack;
    case "unavailable": return COPY.unavailable;
    default: return "";
    }
}

/** The profile button's accessibility label (ProfileFriendActions.swift:206, 252, 260). */
export function profileLabel(action, name, { isPublic = false } = {}) {
    if (action === "add") return isPublic ? COPY.followLabel(name) : COPY.addLabel(name);
    if (action === "accept") return COPY.addBackLabel(name);
    return profileTitle(action, { isPublic });
}

// MARK: - Safety lines (Six7Core PeopleRequestWarning.swift)

/** `known_outside_school`, else `known` (PersonConnection.knowsOutsideSchool). */
export function knowsOutsideSchool(connection) {
    if (!connection) return null;
    if (typeof connection.known_outside_school === "boolean") return connection.known_outside_school;
    return connection.known === true;
}

/**
 * The web can never read the viewer's contacts, so the warnings use iOS's
 * wording for contacts access that is off (`ContactsCheck.notShared`), never
 * "isn't in your contacts" about contacts it never saw.
 */
function notConnected(first) {
    const name = String(first || "").trim();
    return name
        ? `Valid can't check your contacts, and you and ${name} don't have friends in common.`
        : "Valid can't check your contacts, and you don't have friends in common.";
}

/** The warning lines on an incoming request (PeopleRequestWarning.lines). */
export function warningLines(card) {
    const connection = card?.connection;
    if (!connection) return [];
    const lines = [];
    if (!knowsOutsideSchool(connection)) lines.push(`⚠️ ${notConnected(firstName(card))} Only follow back if you know them in real life.`);
    if (card.requester_is_adult === true) {
        lines.push(card.requester_is_college === true
            ? "They go to college. Are you sure you know them? Don't talk to strangers."
            : "They're 18 or older. Are you sure you know them? Don't talk to strangers.");
    }
    return lines;
}

export function checkTitle(first) {
    const name = String(first || "").trim();
    return name ? `Do you know ${name}?` : "Do you know this person?";
}

/** "Do you know them?" before Follow / Add (addCheckMessage). */
export function addCheckMessage(first) {
    return `${notConnected(first)} Only follow people you know in real life.`;
}

/** The Follow back check: the request's lines without the ⚠️. */
export function acceptCheckMessage(lines) {
    return lines.map((line) => (line.startsWith("⚠️ ") ? line.slice("⚠️ ".length) : line)).join("\n\n");
}

/**
 * Whether Add asks first (AddPeopleModel.asksBeforeAdding): the server's
 * `asks_before_adding` when sent; else no connection outside school; a card
 * whose read failed asks; nothing known asks nothing.
 */
export function asksBeforeAdding({ server = null, connection = null, readFailed = false } = {}) {
    if (typeof server === "boolean") return server;
    if (connection) return knowsOutsideSchool(connection) === false;
    return readFailed === true;
}

/** "3 mutual friends"; null for none. */
export function mutualFriends(count) {
    const value = Number(count) || 0;
    if (value <= 0) return null;
    return value === 1 ? "1 mutual friend" : `${value} mutual friends`;
}

export function friendsCount(total) {
    const value = Math.max(0, Number(total) || 0);
    return value === 1 ? "1 friend" : `${value} friends`;
}

// MARK: - Request cards (Six7Core PeopleRequestCard.swift)

/** "From your group Bio 101" for a request sent from a group; null otherwise. */
export function sourceContext(card) {
    const name = String(card?.source_chat_name || "").trim();
    if (name) return `From your group ${name}`;
    return card?.source === "group" ? "From a group you're in" : null;
}

function firstMessagePreview(card) {
    const body = String(card?.first_message_body || "").trim();
    if (body) return body;
    switch (card?.first_message_kind) {
    case null: case undefined: case "text": return null;
    case "photo": return "Sent a photo";
    case "video": return "Sent a video";
    case "audio": return "Sent a voice message";
    case "memento": return "Sent a Memento";
    case "sticker": return "Sent a sticker";
    default: return "Sent a message";
    }
}

export function messagePreview(kind, body, storyContext) {
    const text = String(body || "").trim();
    if (kind === "text" && text) return text.split(/\r?\n/).join(" ");
    switch (kind) {
    case "photo": return "📷 Photo";
    case "video": return "🎥 Video";
    case "audio": return "🎤 Voice note";
    case "memento": return "📸 Memento";
    case "sticker": return "Sticker";
    case "story": return storyContext === "reply" ? "Replied to your Story" : "Sent a Story";
    default: return "Sent a message";
    }
}

/** Their newest message, one line; none while their messages are held. */
export function requestPreview(card) {
    const held = typeof card?.messages_held === "boolean" ? card.messages_held : card?.held === true;
    if (held) return null;
    if (!card?.latest_message_kind) return card?.request_message_count == null ? firstMessagePreview(card) : null;
    return messagePreview(card.latest_message_kind, card.latest_message_body, card.latest_message_story_context);
}

/** "5m" beside the preview (ChatInboxRowModel.compactTime). */
export function compactTime(iso, now = new Date()) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    const minutes = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 60_000));
    if (minutes < 1) return "now";
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d`;
    return `${Math.floor(days / 7)}w`;
}

/** The request row's small lines: source, @handle, school, mutual friends. */
export function requestDetails(card) {
    if (card?.requester_is_adult === true) return [];
    return [
        sourceContext(card), handle(card), String(card?.school_name || "").trim() || null,
        mutualFriends(card?.connection?.mutual_count),
    ].filter(Boolean);
}

/**
 * A `requester_is_adult` card draws minimal: first name and photo only.
 */
export function cardName(card) {
    return card?.requester_is_adult === true ? firstName(card) : displayName(card);
}

// MARK: - Suggestions (Six7Core FriendsModels.swift reasonText)

export function reasonText(suggestion) {
    if (typeof suggestion?.reason_label === "string") return suggestion.reason_label.trim();
    if (suggestion?.reason === "mutual") return "";
    const parts = String(suggestion?.label || "").split(" · ");
    if (parts.length > 1 && /^\d+ mutual$/.test(parts[parts.length - 1].trim())) parts.pop();
    return parts.join(" · ").trim();
}

/** Quick Add's two small lines (QuickAddCard.detailLines; blank keeps the room). */
export function quickAddLines(suggestion) {
    const reason = reasonText(suggestion);
    const mutual = mutualFriends(suggestion?.mutual_count);
    if (!reason) return [mutual || " ", " "];
    return [reason, mutual || " "];
}

// MARK: - Search (AddPeopleModel+Username, FriendsModel.filter)

export function normalizeUsername(raw) {
    return String(raw || "").trim().replace(/^@+/, "").trim().toLowerCase();
}

/** 3–30 letters, digits, underscores and internal periods (ValidUsername). */
export function looksLikeUsername(raw) {
    const text = normalizeUsername(raw);
    return /^[a-z0-9_](?:[a-z0-9_.]{1,28})[a-z0-9_]$/.test(text) && !text.includes("..");
}

export function isSearching(query) {
    return String(query || "").trim().replace(/^@+|@+$/g, "").length > 0;
}

export function matchesQuery(person, query) {
    const needle = String(query || "").trim().replace(/^@+|@+$/g, "").toLowerCase();
    if (!needle) return true;
    return displayName(person).toLowerCase().includes(needle)
        || String(person?.username || "").toLowerCase().includes(needle);
}

// MARK: - Errors (AddPeopleModel+Errors.swift classify)

export function errorCode(error) {
    const detail = error?.detail;
    return detail && typeof detail === "object" && typeof detail.code === "string" ? detail.code : null;
}

/** "notFound" | "addingUnavailable" | "requestUnavailable" | "rateLimited" | "dailyLimit" | "tooManyPending" | "serviceUnavailable" | "other". */
export function classify(error) {
    switch (errorCode(error)) {
    case "people_not_found": return "notFound";
    case "people_adding_unavailable": case "people_parent_session_read_only": return "addingUnavailable";
    case "people_request_unavailable": return "requestUnavailable";
    case "people_unavailable": return "serviceUnavailable";
    case "people_daily_limit": return "dailyLimit";
    case "people_too_many_requests": return "tooManyPending";
    case "people_rate_limited": return "rateLimited";
    default: break;
    }
    switch (error?.status) {
    case 404: return "notFound";
    case 409: return "requestUnavailable";
    case 429: return "rateLimited";
    case 503: return "serviceUnavailable";
    default: return "other";
    }
}

/** "at 3:42 PM", or "tomorrow at 9:05 AM" when it frees on a later day. */
export function resetTime(date, now = new Date(), locale = undefined) {
    const time = date.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
    const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
    return sameDay || date < now ? `at ${time}` : `tomorrow at ${time}`;
}

export function dailyLimitMessage(resetsAt, now = new Date(), locale = undefined) {
    const date = resetsAt ? new Date(resetsAt) : null;
    if (!date || Number.isNaN(date.getTime())) return COPY.dailyLimitTomorrow;
    return COPY.dailyLimitAt(resetTime(date, now, locale));
}

/** `detail.resets_at` of a daily-limit refusal (ISO, UTC), or null. */
export function resetsAtOf(error) {
    const value = error?.detail && typeof error.detail === "object" ? error.detail.resets_at : null;
    return typeof value === "string" ? value : null;
}

/**
 * The words for a failed people action, in iOS's words (AddPeopleModel.handle).
 * `action`: "add" | "accept" | "ignore" | "cancel" | "unfriend" | "dismiss" | "lookup".
 * `fallbackMessage(error, fallback)` is the app's userMessage: it keeps a
 * server sentence (a suspended account's 403, "Your parent paused your
 * account.") and never shows a code or JSON.
 */
export function failureMessage(error, { action = "add", canAddPeople = true, now = new Date(), locale, fallbackMessage } = {}) {
    const failure = classify(error);
    const fallback = action === "unfriend" ? COPY.unfriendFailed
        : action === "dismiss" ? COPY.hideFailed
            : action === "lookup" ? COPY.lookupFailed
                : COPY.updateFailed;
    switch (failure) {
    case "notFound":
        if (action === "lookup") return COPY.notFound;
        // Add (AddPeopleModel.handle): an under-13 Add outside their reach says
        // nothing was sent; otherwise iOS stays silent (the button goes back to
        // Add). Suggested and Quick Add add their own line (listFailureMessage).
        if (action === "add") return canAddPeople ? null : COPY.requestNotSent;
        return fallback;
    case "addingUnavailable": return COPY.addingUnavailable;
    case "requestUnavailable": return COPY.requestUnavailable;
    case "rateLimited": return COPY.rateLimited;
    case "dailyLimit": return dailyLimitMessage(resetsAtOf(error), now, locale);
    case "tooManyPending": return COPY.tooManyPending;
    case "serviceUnavailable": return COPY.serviceUnavailable;
    default: {
        const text = fallbackMessage ? fallbackMessage(error, fallback) : fallback;
        // A status sentence of the app's own ("You don’t have permission…")
        // says less than the action's own fallback; a server sentence stays.
        return text || fallback;
    }
    }
}

/**
 * Suggested and Quick Add after an Add that didn't go: the model's words, or
 * "Couldn't follow them right now." (FriendsModel.add, QuickAddStrip's send).
 */
export function listFailureMessage(result) {
    if (!result || result.ok || result.cancelled) return null;
    return result.message || COPY.requestNotSent;
}

// MARK: - Requests section (FriendRequestsSection.layout)

export const REQUESTS_COLLAPSED_LIMIT = 3;

export function requestsLayout(count, expanded) {
    if (count <= 0) return { shown: 0, seeAll: null };
    if (expanded || count <= REQUESTS_COLLAPSED_LIMIT) return { shown: count, seeAll: null };
    return { shown: REQUESTS_COLLAPSED_LIMIT, seeAll: count };
}

/** The header button's badge: capped at 99, hidden at 0. */
export function badgeText(count) {
    const value = Math.max(0, Number(count) || 0);
    if (!value) return "";
    return value > 99 ? "99+" : String(value);
}

export function headerLabel(count) {
    return count > 0 ? COPY.addFriendsWithRequests(count) : COPY.addFriends;
}

// MARK: - Quick Add (QuickAddModel)

export const QUICK_ADD = Object.freeze({
    visibleLimit: 10,
    poolLimit: 20,
    refreshMs: 10 * 60_000,
    hideMs: 7 * 24 * 60 * 60_000,
    belowMinimum: 3,
});

export function quickAddHideKey(userId) {
    return `valid:friends.quickAdd.hiddenUntil.${String(userId || "").toLowerCase()}`;
}

/** Hidden for a week on this account (QuickAddModel.hide). */
export function quickAddHidden(storage, userId, now = Date.now()) {
    try {
        const until = Number(storage?.getItem(quickAddHideKey(userId)) || 0);
        return Number.isFinite(until) && until > now;
    } catch (_) { return false; }
}

export function hideQuickAdd(storage, userId, now = Date.now()) {
    try { storage?.setItem(quickAddHideKey(userId), String(now + QUICK_ADD.hideMs)); } catch (_) { /* per-device convenience */ }
}

/** Where the strip sits (QuickAddPlacement): under the top with fewer than 3 chats, else after them. */
export function quickAddPlacement(chatCount) {
    return chatCount < QUICK_ADD.belowMinimum ? "top" : "below";
}

/** The cards still worth an Add: not someone already asked or a friend. */
export function quickAddCards(pool, relationOf) {
    return pool.filter((suggestion) => !["requested", "added"].includes(relationOf(suggestion.user_id)))
        .slice(0, QUICK_ADD.visibleLimit);
}

/** The browser's time zone for the request bodies, "UTC" when unknown. */
export function timeZone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch (_) { return "UTC"; }
}
