// Localhost demo (?demo=1) fixtures for app/asks/: answers the same paths as
// the server, with its shapes, and keeps state across calls. The received
// questions and legacy answers are DemoAPI's own (`api.anonymousInbox`, which
// its open / answer / delete / report methods change), so both stay one inbox.
// People are DemoAPI's classmates (Maya, Noah, Ava, Eli).
//
// URL params:
//   ?asks=            (none) DemoAPI's inbox; Sent holds Maya's reply only
//   ?asks=mixed       received + sent mixed: Maya replied (her reply arrived
//                     after the newer ask to Noah, so it sorts first), Noah and
//                     Ava unanswered, one "Account unavailable", Eli replied
//                     through the legacy answers list only
//   ?asks=empty-received  no received questions (Sent as in mixed)
//   ?asks=empty-sent      no sent asks and no replies (Received as default)
//   ?asks=empty       nothing received, nothing sent
//   ?asks=paged       a full first page of 50 sent asks, then a second page
//                     (the page-2 call must carry the sent cursor)
//   ?askers=1         Settings > Blocked > Hidden askers: one that can be
//                     unblocked, one "Blocked after a report", one with no
//                     message text (can be unblocked)
//   ?askers=off       the blocked-senders list answers 404 (no section)
//   ?unblock=404      with askers=1: the first unblock answers 404 and the
//                     list re-fetched without that row (it became a safety case)
//   ?unblock=429      every unblock answers 429 people_rate_limited
//   ?unblock=403      every unblock answers a read-only account's 403
//   ?asks=stale       as mixed, plus Ava's ask "ask-sent-late" still unanswered in
//                     the page while its reply exists (it arrived after the load):
//                     the reply push must fetch it
//   ?asks=markup      names, usernames, questions and a reply made of HTML
//                     markup (must render as text)
//   ?askcard=fail     the Ask Me card's switch fails (500)
//   ?askcard=nolink   the Ask Me card's link read fails (no switch)
// Test hooks (tests/asks.spec.js), read on every inbox call:
//   window.__asksDemoNextAccount = { hold: Promise }  answer as a different
//                     account with nothing in Ask Me, after `hold` settles (a
//                     slow load for the account that signs in next)
// The reply push (?notification=inbox&anonymous_question_id=X&anonymous_answer_id=X)
// finds X = "ask-sent-maya" (mixed) or "answer-demo-1" (default) in the page;
// "ask-sent-late" is answered only through GET anonymous-question-answers/{id}.
// Every call is logged to window.__asksDemoRequests ("GET /users/…") for the tests.

import { demoError } from "../feature-request.js";

const MINUTE = 60_000;
const ago = (minutes) => new Date(Date.now() - minutes * MINUTE).toISOString();
const PHOTO = {
    "classmate-1": "../assets/app/anonymous.webp",
    "classmate-2": "../assets/app/lock.webp",
    "classmate-3": "../assets/app/pencil-clipboard.webp",
    "classmate-4": "../assets/AppIconV2.png",
};

function sentAsk(id, userId, name, username, question, createdMinutes, reply = null, answeredMinutes = null) {
    return {
        id,
        recipient_user_id: userId,
        recipient_available: true,
        question_body: question,
        recipient_display_name: name,
        recipient_username: username,
        recipient_profile_picture_url: PHOTO[userId] || "",
        created_at: ago(createdMinutes),
        answer_text: reply,
        answered_at: reply ? ago(answeredMinutes) : null,
    };
}

function asAnswer(ask) {
    return {
        id: ask.id,
        recipient_user_id: ask.recipient_user_id,
        question_body: ask.question_body,
        answer_text: ask.answer_text,
        recipient_display_name: ask.recipient_display_name,
        recipient_username: ask.recipient_username,
        recipient_profile_picture_url: ask.recipient_profile_picture_url,
        answered_at: ask.answered_at,
    };
}

function mixedSent() {
    return [
        sentAsk("ask-sent-noah", "classmate-2", "Noah", "noahw", "What song do you have on repeat right now?", 30),
        // Asked before Noah, answered after: the reply moves it to the top.
        sentAsk("ask-sent-maya", "classmate-1", "Maya", "maya_c", "What always makes you laugh in class?", 300, "Your impressions of our history teacher 😂", 8),
        {
            id: "ask-sent-gone",
            recipient_user_id: "00000000-0000-4000-8000-00000000dead",
            recipient_available: false,
            question_body: "Who do you sit with at lunch?",
            recipient_display_name: "Account unavailable",
            recipient_username: "",
            recipient_profile_picture_url: "",
            created_at: ago(900),
            answer_text: null,
            answered_at: null,
        },
        sentAsk("ask-sent-ava", "classmate-3", "Ava", "avap", "Best study spot on campus?", 2_880),
    ];
}

function pagedSent() {
    const subjects = [["classmate-1", "Maya", "maya_c"], ["classmate-2", "Noah", "noahw"], ["classmate-3", "Ava", "avap"], ["classmate-4", "Eli", "elib"]];
    return Array.from({ length: 57 }, (_, index) => {
        const [userId, name, username] = subjects[index % subjects.length];
        const n = String(index + 1).padStart(2, "0");
        return sentAsk(`ask-sent-page-${n}`, userId, name, username, `Question number ${index + 1} for ${name}?`, 20 + index * 60);
    });
}

const byNewest = (field) => (a, b) => (Date.parse(b[field]) - Date.parse(a[field])) || (b.id < a.id ? -1 : b.id > a.id ? 1 : 0);

/** The server's page rule: keyset when both cursor halves are present, else offset. */
function page(list, field, params, timeKey, idKey, offset, limit) {
    const sorted = list.slice().sort(byNewest(field));
    const before = params.get(timeKey);
    const beforeId = params.get(idKey);
    if (before && beforeId) {
        const cursor = Date.parse(before);
        return sorted.filter((item) => {
            const at = Date.parse(item[field]);
            return at < cursor || (at === cursor && item.id < beforeId);
        }).slice(0, limit);
    }
    return sorted.slice(offset, offset + limit);
}

function hiddenAskers() {
    return [
        { handle: "5b0c1e9a-2f1d-4e7a-9c33-0d1f2a3b4c5d", blocked_at: "2026-12-03T18:20:00Z", message_text: "why do you always act like you're better than everyone", can_unblock: true },
        { handle: "x0f3a9c2d4e5b6a7980c1d2e3f4a5b6c", blocked_at: "2026-11-21T16:05:00Z", message_text: null, can_unblock: false },
        { handle: "9e8d7c6b-5a49-4382-a1b0-c9d8e7f6a5b4", blocked_at: "2026-10-30T22:40:00Z", message_text: "   ", can_unblock: true },
    ];
}

export function createDemo(api) {
    const params = new URLSearchParams(globalThis.location?.search || "");
    const mode = params.get("asks") || "";
    const askersMode = params.get("askers") || "";
    const unblockMode = params.get("unblock") || "";
    const inbox = api.anonymousInbox || (api.anonymousInbox = { questions: [], answers: [] });
    let sent;
    let extraAnswers = [];
    if (mode === "mixed" || mode === "empty-received" || mode === "stale") {
        sent = mixedSent();
        // Eli's reply reaches the legacy list only (an older sent page).
        extraAnswers = [asAnswer(sentAsk("ask-sent-eli", "classmate-4", "Eli", "elib", "Who taught you to skate?", 4_000, "My older cousin, two summers ago.", 3_500))];
        inbox.answers = [...mixedSent().filter((item) => item.answer_text).map(asAnswer), ...extraAnswers];
    } else if (mode === "paged") {
        sent = pagedSent();
        inbox.answers = [];
    } else if (mode === "empty-sent" || mode === "empty") {
        sent = [];
        inbox.answers = [];
    } else {
        // DemoAPI's single reply, as the sent row it belongs to.
        sent = (inbox.answers || []).map((answer) => ({
            id: answer.id,
            recipient_user_id: answer.recipient_user_id || "classmate-1",
            recipient_available: true,
            question_body: answer.question_body,
            recipient_display_name: answer.recipient_display_name,
            recipient_username: answer.recipient_username,
            recipient_profile_picture_url: answer.recipient_profile_picture_url,
            created_at: ago(240),
            answer_text: answer.answer_text,
            answered_at: answer.answered_at,
        }));
    }
    if (mode === "empty-received" || mode === "empty") inbox.questions = [];
    if (mode === "stale") sent.push(sentAsk("ask-sent-late", "classmate-3", "Ava", "avap", "What are you doing this weekend?", 6_000));
    if (mode === "markup") {
        const img = '<img src="x" onerror="window.__asksMarkupRan = true">';
        sent = [
            { ...sentAsk("ask-sent-markup-reply", "classmate-1", `${img}<b>Maya</b>`, "<b>maya_c</b>", `<b>bold?</b>${img}`, 90, `${img}<b>reply</b>`, 5) },
            { ...sentAsk("ask-sent-markup-asked", "classmate-2", `<b>Noah</b>${img}`, "noahw", `<i>question</i>${img}`, 60) },
        ];
        inbox.answers = [];
    }
    // Answered only through the reply route (a push for a reply the page lacks).
    const lateReply = asAnswer(sentAsk("ask-sent-late", "classmate-3", "Ava", "avap", "What are you doing this weekend?", 6_000, "Finally finishing my art project!", 1));
    let askers = askersMode === "1" ? hiddenAskers() : [];
    let unblock404Served = false;

    function inboxPage(query) {
        const limit = Math.min(100, Math.max(1, Number(query.get("limit")) || 30));
        const offset = Math.max(0, Number(query.get("offset")) || 0);
        const body = {
            questions: page(inbox.questions || [], "created_at", query, "question_before_created_at", "question_before_id", offset, limit),
            answers: page(inbox.answers || [], "answered_at", query, "answer_before_answered_at", "answer_before_id", offset, limit),
        };
        // include_sent defaults to false on the server.
        body.sent = query.get("include_sent") === "true"
            ? page(sent, "created_at", query, "sent_before_created_at", "sent_before_id", offset, limit)
            : [];
        return structuredClone(body);
    }

    return {
        async request(path, options = {}) {
            const method = (options.method || "GET").toUpperCase();
            // Read by tests/asks.spec.js: which calls a journey made.
            (globalThis.__asksDemoRequests ||= []).push(`${method} ${path}`);
            const url = new URL(path, "https://demo.invalid");
            const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
            // /users/{id}/…
            if (parts[0] !== "users" || parts[1] !== String(api.user?.id ?? parts[1])) throw demoError(403, "Cannot access resources for another user.");
            const route = parts.slice(2);
            if (method === "GET" && route[0] === "anonymous-inbox" && route.length === 1) {
                const next = globalThis.__asksDemoNextAccount;
                if (next) {
                    await next.hold;
                    return { questions: [], answers: [], sent: [] };
                }
                return inboxPage(url.searchParams);
            }
            if (method === "GET" && route[0] === "anonymous-question-answers" && route.length === 2) {
                const known = [...(inbox.answers || []), lateReply].find((answer) => String(answer.id) === route[1]);
                if (!known) throw demoError(404, "Reply not found");
                return structuredClone(known);
            }
            // The Inbox's Ask Me card: DemoAPI's own link and access, so Settings agrees.
            if (route[0] === "ask-link" && route.length === 1) {
                if (method === "PATCH") {
                    if (new URLSearchParams(location.search).get("askcard") === "fail") throw demoError(500, "Something went wrong. Please try again.");
                    return api.setAskLinkActive(api.user.id, JSON.parse(options.body || "{}").is_active === true);
                }
                if (new URLSearchParams(location.search).get("askcard") === "nolink") throw demoError(404, "Not found");
                return api.getAskLink(api.user.id);
            }
            if (route[0] === "ask-sender-access" && route.length === 1) return api.getAnonymousAskAccess(api.user.id);
            if (route[0] === "anonymous-asks" && route[1] === "blocked-senders") {
                if (askersMode === "off") throw demoError(404, "Not found");
                if (method === "GET" && route.length === 2) return { blocked_senders: structuredClone(askers) };
                if (method === "DELETE" && route.length === 3) {
                    const handle = route[2];
                    if (unblockMode === "429") throw demoError(429, { code: "people_rate_limited", message: "Too many tries. Wait a moment and try again." }, { retryAfterSeconds: 60 });
                    if (unblockMode === "403") throw demoError(403, "Your Valid account is read-only until December 30 for breaking Valid's rules. You can still read. Questions? Email support@validapp.lol.");
                    const block = askers.find((entry) => entry.handle === handle);
                    if (unblockMode === "404" && !unblock404Served && block) {
                        // It became a safety case: listed but no longer removable.
                        unblock404Served = true;
                        askers = askers.map((entry) => entry.handle === handle ? { ...entry, can_unblock: false } : entry);
                        throw demoError(404, "Not found");
                    }
                    if (block && !block.can_unblock) throw demoError(404, "Not found");
                    askers = askers.filter((entry) => entry.handle !== handle);
                    return null;
                }
            }
            throw demoError(404, "Not found");
        },
    };
}
