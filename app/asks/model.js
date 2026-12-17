// Ask Me Received / Sent and Hidden askers: the pure rules (no DOM, no
// network), node-tested in scripts/tests/asks.test.mjs. Server contract:
// six7 app/api/anonymous_asks.py (anonymous-inbox) and
// app/api/anonymous_asks_blocked_senders.py (hidden askers).

/** iOS strings, word for word (straight apostrophes unless the Swift has curly ones). */
export const COPY = Object.freeze({
    // Six7Core/Models/AskSentItem.swift:60; Views/Ask/AskClassmatesEntry.swift:82
    received: "Received",
    sent: "Sent",
    segmentLabel: "Ask Me messages",
    // Views/Ask/AskClassmatesEntry.swift:63-66 (the Ask Me card's last line)
    askClassmate: "Ask a classmate",
    askClassmatesLabel: "Ask classmates",
    // Views/Feed/FeedView/FeedView+PersonalInbox.swift:64 ("No \(title) yet")
    emptyTitle: "No Ask Me yet",
    // Views/Feed/FeedView/PersonalInboxFilter+EmptyMessage.swift:16-17
    emptyReceived: "Share your Ask Me link, and anonymous questions show up here.",
    emptySent: "Questions you ask classmates show up here, with their replies.",
    // Views/Feed/FeedView/FeedCardListRow.swift:31
    loadingMore: "Loading more...",
    // Views/Feed/FeedItemRow.swift:99
    tag: "ASK ME",
    // Views/Ask/AnonymousQuestionInboxSection.swift:77-232
    repliedToYou: (name) => `${name} replied to you`,
    youAsked: (name) => `You asked ${name}`,
    accountUnavailable: "Account unavailable",
    yourMessageCaption: (question) => `Your message: ${question}`,
    sentAnonymously: "Sent anonymously",
    sentAnonymouslyDetail: "Sent anonymously. Your name stays private.",
    openProfile: (name) => `Open ${name}’s profile`,
    openMessage: "Open message",
    done: "Done",
    replyTitle: "Reply",
    username: (username) => `@${username}`,
    yourMessage: "Your message",
    theirReply: "Their reply",
    // ViewModels/Settings/HiddenAskersModel.swift:7-22 ("Drafts until the owner approves them.")
    hiddenAskers: "Hidden askers",
    anonymousMessage: "Anonymous message",
    unblock: "Unblock",
    unblockTitle: "Unblock this asker?",
    unblockMessage: "They'll be able to send you anonymous messages again. You still won't see who they are, and anything they sent while blocked stays hidden.",
    blockedAfterReport: "Blocked after a report",
    blockedOn: (date) => `Blocked ${date}`,
    // Views/Settings/BlockedUsersView.swift:60-61; Views/Components/ValidConfirmation.swift:45
    unblockFailedTitle: "Couldn’t update blocked people",
    tryAgain: "Please try again.",
    cancel: "Cancel",
});

/** FeedCoordinator.anonymousInboxPageSize. */
export const PAGE_SIZE = 50;
export const SEGMENTS = Object.freeze(["received", "sent"]);

const time = (value) => Date.parse(value || "") || 0;
const text = (value) => String(value ?? "");

/** One sent ask in one shape, whether the row came from `sent` or the legacy `answers`. */
function fromSent(item) {
    const available = item.recipient_available !== false;
    // AskSentItem.answer: a reply shows only while the recipient is available.
    const answered = available && item.answer_text != null && item.answered_at != null;
    return {
        id: text(item.id),
        recipientUserId: available && item.recipient_user_id ? text(item.recipient_user_id) : null,
        available,
        name: text(item.recipient_display_name),
        username: text(item.recipient_username),
        photo: text(item.recipient_profile_picture_url),
        question: text(item.question_body),
        createdAt: item.created_at || null,
        answer: answered ? text(item.answer_text) : null,
        answeredAt: answered ? item.answered_at : null,
    };
}

function fromAnswer(answer, createdAt = null) {
    return {
        id: text(answer.id),
        recipientUserId: answer.recipient_user_id ? text(answer.recipient_user_id) : null,
        available: true,
        name: text(answer.recipient_display_name),
        username: text(answer.recipient_username),
        photo: text(answer.recipient_profile_picture_url),
        question: text(answer.question_body),
        createdAt,
        answer: text(answer.answer_text),
        answeredAt: answer.answered_at || null,
    };
}

/**
 * AskSentTimeline.entries: one row per ask. A reply from `answers` wins over
 * the sent row unless the sent row's own reply is newer (a push can load a
 * reply the sent page has not caught up with); an unavailable recipient
 * always keeps the plain sent row; answers without a sent row still show.
 */
export function sentItems(inbox) {
    const sent = Array.isArray(inbox?.sent) ? inbox.sent : [];
    const answers = Array.isArray(inbox?.answers) ? inbox.answers : [];
    const replies = new Map();
    for (const answer of answers) replies.set(text(answer.id), answer);
    const ids = new Set(sent.map((item) => text(item.id)));
    const items = sent.map((raw) => {
        const item = fromSent(raw);
        if (!item.available) return item;
        const reply = replies.get(item.id);
        if (reply && (raw.answered_at == null || time(raw.answered_at) <= time(reply.answered_at))) {
            const merged = fromAnswer(reply, item.createdAt);
            merged.recipientUserId ||= item.recipientUserId;
            return merged;
        }
        return item;
    });
    for (const answer of answers) if (!ids.has(text(answer.id))) items.push(fromAnswer(answer));
    return items;
}

/** The row's time: a reply moves the ask up (answered_at ?? created_at). */
export function sentTimestamp(item) {
    return item.answeredAt || item.createdAt;
}

/** Newest first, ties by id like the server (created_at DESC, id DESC). */
export function sortSent(items) {
    return items.slice().sort((a, b) => time(sentTimestamp(b)) - time(sentTimestamp(a)) || (b.id < a.id ? -1 : b.id > a.id ? 1 : 0));
}

/** AskSentFeedRow: what the row says. */
export function sentRow(item) {
    const answered = item.answer != null;
    return {
        title: !item.available ? COPY.accountUnavailable : answered ? COPY.repliedToYou(item.name) : COPY.youAsked(item.name),
        text: answered ? item.answer : item.question,
        caption: answered ? COPY.yourMessageCaption(item.question) : COPY.sentAnonymously,
        timestamp: sentTimestamp(item),
        // Photo and title open the profile only for an available recipient.
        profileUserId: item.available ? item.recipientUserId : null,
        avatarLabel: item.available && item.recipientUserId ? COPY.openProfile(item.name) : item.name,
    };
}

/** AskSentDetailView / AnonymousQuestionAnswerDetailView. */
export function sentDetail(item) {
    if (item.answer != null) {
        return {
            kind: "reply",
            navTitle: COPY.replyTitle,
            title: COPY.repliedToYou(item.name),
            username: item.username ? COPY.username(item.username) : "",
            question: item.question,
            answer: item.answer,
            profileUserId: item.recipientUserId,
        };
    }
    return {
        kind: "asked",
        navTitle: "",
        title: item.available ? COPY.youAsked(item.name) : COPY.accountUnavailable,
        question: item.question,
        note: COPY.sentAnonymouslyDetail,
        profileUserId: item.available ? item.recipientUserId : null,
    };
}

export function emptyMessage(segment) {
    return segment === "sent" ? COPY.emptySent : COPY.emptyReceived;
}

/** The first page: iOS's call (FeedCoordinator.loadAnonymousQuestions). */
export function firstPageQuery() {
    return new URLSearchParams({ limit: String(PAGE_SIZE), offset: "0", include_sent: "true" });
}

/**
 * Load more (FeedCoordinator.loadMoreAnonymousQuestions): the next offset
 * plus each list's keyset cursor from its last loaded item. Timestamps are
 * the server's own strings, echoed verbatim.
 */
export function nextPageQuery(inbox, offset) {
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset), include_sent: "true" });
    const pairs = [
        ["questions", "created_at", "question_before_created_at", "question_before_id"],
        ["answers", "answered_at", "answer_before_answered_at", "answer_before_id"],
        ["sent", "created_at", "sent_before_created_at", "sent_before_id"],
    ];
    for (const [list, field, timeKey, idKey] of pairs) {
        const last = Array.isArray(inbox?.[list]) ? inbox[list].at(-1) : null;
        if (last?.[field] && last.id != null) {
            params.set(timeKey, String(last[field]));
            params.set(idKey, String(last.id));
        }
    }
    return params;
}

/** More pages exist when any list came back full. */
export function pageHasMore(page) {
    return ["questions", "answers", "sent"].some((list) => Array.isArray(page?.[list]) && page[list].length === PAGE_SIZE);
}

/** Appends a page to the loaded inbox in place, skipping ids already there. */
export function appendPage(inbox, page) {
    for (const list of ["questions", "answers", "sent"]) {
        if (!Array.isArray(inbox[list])) inbox[list] = [];
        const ids = new Set(inbox[list].map((item) => text(item.id)));
        for (const item of Array.isArray(page?.[list]) ? page[list] : []) {
            if (ids.has(text(item.id))) continue;
            ids.add(text(item.id));
            inbox[list].push(item);
        }
    }
    return inbox;
}

/** A reply fetched on its own (a push) replaces any older copy in `answers`. */
export function upsertAnswer(inbox, reply) {
    if (!Array.isArray(inbox.answers)) inbox.answers = [];
    const index = inbox.answers.findIndex((item) => text(item.id) === text(reply.id));
    if (index >= 0) inbox.answers[index] = reply;
    else inbox.answers.unshift(reply);
    return inbox;
}

/** A response with every list present (older servers omit `sent`). */
export function normalizeInbox(response) {
    return {
        ...response,
        questions: Array.isArray(response?.questions) ? response.questions : [],
        answers: Array.isArray(response?.answers) ? response.answers : [],
        sent: Array.isArray(response?.sent) ? response.sent : [],
    };
}

// MARK: - Hidden askers

/** "Blocked Dec 3, 2026" (Date.FormatStyle(date: .abbreviated)). */
export function blockedLabel(blockedAt, { locale, timeZone } = {}) {
    const date = new Date(blockedAt);
    if (Number.isNaN(date.getTime())) return "";
    const formatted = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric", timeZone }).format(date);
    return COPY.blockedOn(formatted);
}

/** HiddenAskersSection.row: the words (or "Anonymous message"), the date, and Unblock or why not. */
export function hiddenAskerRow(block, options = {}) {
    const words = text(block?.message_text).trim();
    const canUnblock = block?.can_unblock === true;
    return {
        handle: text(block?.handle),
        title: words || COPY.anonymousMessage,
        blocked: blockedLabel(block?.blocked_at, options),
        canUnblock,
        reason: canUnblock ? "" : COPY.blockedAfterReport,
    };
}

/** The list's rows, or none for anything that is not the server's list. */
export function hiddenAskerBlocks(response) {
    return Array.isArray(response?.blocked_senders) ? response.blocked_senders.filter((block) => block && block.handle) : [];
}
