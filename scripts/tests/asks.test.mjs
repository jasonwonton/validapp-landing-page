import assert from "node:assert/strict";
import { test } from "node:test";
import {
    COPY, PAGE_SIZE, appendPage, blockedLabel, emptyMessage, firstPageQuery, hiddenAskerBlocks, hiddenAskerRow,
    nextPageQuery, normalizeInbox, pageHasMore, sentDetail, sentItems, sentRow, sortSent, upsertAnswer,
} from "../../app/asks/model.js";
import { loadHiddenAskers, loadInbox, loadInboxPage, loadReply, unblockHiddenAsker } from "../../app/asks/api.js";

const sent = (overrides = {}) => ({
    id: "s1", recipient_user_id: "u1", recipient_available: true, question_body: "Q?",
    recipient_display_name: "Maya", recipient_username: "maya_c", recipient_profile_picture_url: "/p.jpg",
    created_at: "2026-12-10T10:00:00.123456Z", answer_text: null, answered_at: null, ...overrides,
});
const answer = (overrides = {}) => ({
    id: "s1", recipient_user_id: "u1", question_body: "Q?", answer_text: "A!", recipient_display_name: "Maya",
    recipient_username: "maya_c", recipient_profile_picture_url: "/p.jpg", answered_at: "2026-12-12T10:00:00Z", ...overrides,
});

test("sent and legacy answers merge into one row per ask (AskSentTimeline)", () => {
    const items = sentItems({
        sent: [sent(), sent({ id: "s2", recipient_display_name: "Noah" })],
        answers: [answer(), answer({ id: "legacy", recipient_user_id: null, recipient_display_name: "Eli" })],
    });
    assert.equal(items.length, 3);
    const maya = items.find((item) => item.id === "s1");
    assert.equal(maya.answer, "A!");
    assert.equal(maya.answeredAt, "2026-12-12T10:00:00Z");
    assert.equal(maya.createdAt, "2026-12-10T10:00:00.123456Z");
    assert.equal(maya.recipientUserId, "u1");
    assert.equal(items.find((item) => item.id === "s2").answer, null);
    const legacy = items.find((item) => item.id === "legacy");
    assert.equal(legacy.answer, "A!");
    assert.equal(legacy.recipientUserId, null);
});

test("a sent row's newer reply wins over an older answers entry; unavailable never shows a reply", () => {
    const [newer] = sentItems({
        sent: [sent({ answer_text: "Edited", answered_at: "2026-12-13T00:00:00Z" })],
        answers: [answer({ answer_text: "Old", answered_at: "2026-12-12T00:00:00Z" })],
    });
    assert.equal(newer.answer, "Edited");
    const [gone] = sentItems({
        sent: [sent({ recipient_available: false, recipient_display_name: "Account unavailable", recipient_username: "", answer_text: "x", answered_at: "2026-12-12T00:00:00Z" })],
        answers: [answer()],
    });
    assert.equal(gone.available, false);
    assert.equal(gone.answer, null);
    assert.equal(gone.recipientUserId, null);
});

test("sorting uses answered_at ?? created_at, newest first, so a reply moves its ask up", () => {
    const items = sortSent(sentItems({
        sent: [
            sent({ id: "newer-ask", created_at: "2026-12-15T00:00:00Z" }),
            sent({ id: "old-ask", created_at: "2026-12-01T00:00:00Z", answer_text: "late", answered_at: "2026-12-16T00:00:00Z" }),
            sent({ id: "oldest", created_at: "2026-11-01T00:00:00Z" }),
        ],
        answers: [],
    }));
    assert.deepEqual(items.map((item) => item.id), ["old-ask", "newer-ask", "oldest"]);
});

test("row titles and captions are the iOS strings", () => {
    const [asked, replied, gone] = sentItems({
        sent: [
            sent({ id: "a" }),
            sent({ id: "b", answer_text: "Yes", answered_at: "2026-12-12T00:00:00Z" }),
            sent({ id: "c", recipient_available: false, recipient_display_name: "Account unavailable" }),
        ],
        answers: [],
    });
    assert.deepEqual(sentRow(asked), {
        title: "You asked Maya", text: "Q?", caption: "Sent anonymously", timestamp: "2026-12-10T10:00:00.123456Z",
        profileUserId: "u1", avatarLabel: "Open Maya’s profile",
    });
    assert.equal(sentRow(replied).title, "Maya replied to you");
    assert.equal(sentRow(replied).text, "Yes");
    assert.equal(sentRow(replied).caption, "Your message: Q?");
    assert.equal(sentRow(replied).timestamp, "2026-12-12T00:00:00Z");
    assert.equal(sentRow(gone).title, "Account unavailable");
    assert.equal(sentRow(gone).caption, "Sent anonymously");
    assert.equal(sentRow(gone).profileUserId, null);
});

test("details: Reply with both cards, or You asked with the privacy line", () => {
    const [asked, replied, gone] = sentItems({
        sent: [
            sent({ id: "a" }),
            sent({ id: "b", answer_text: "Yes", answered_at: "2026-12-12T00:00:00Z" }),
            sent({ id: "c", recipient_available: false, recipient_display_name: "Account unavailable", recipient_username: "" }),
        ],
        answers: [],
    });
    assert.deepEqual(sentDetail(replied), {
        kind: "reply", navTitle: "Reply", title: "Maya replied to you", username: "@maya_c",
        question: "Q?", answer: "Yes", profileUserId: "u1",
    });
    assert.deepEqual(sentDetail(asked), {
        kind: "asked", navTitle: "", title: "You asked Maya", question: "Q?",
        note: "Sent anonymously. Your name stays private.", profileUserId: "u1",
    });
    assert.equal(sentDetail(gone).title, "Account unavailable");
    assert.equal(sentDetail(gone).profileUserId, null);
});

test("copy is iOS word for word, with no sender identity labels", () => {
    assert.equal(COPY.segmentLabel, "Ask Me messages");
    assert.equal(COPY.emptyTitle, "No Ask Me yet");
    assert.equal(emptyMessage("received"), "Share your Ask Me link, and anonymous questions show up here.");
    assert.equal(emptyMessage("sent"), "Questions you ask classmates show up here, with their replies.");
    assert.equal(COPY.loadingMore, "Loading more...");
    assert.equal(COPY.unblockMessage, "They'll be able to send you anonymous messages again. You still won't see who they are, and anything they sent while blocked stays hidden.");
    assert.equal(COPY.unblockFailedTitle, "Couldn’t update blocked people");
    const words = JSON.stringify(Object.values(COPY).map((value) => typeof value === "function" ? value("X") : value));
    assert.doesNotMatch(words, /\bAI\b|Asker \d|we read/i);
});

test("paging: first call, then offset + every cursor pair from the last items, echoed verbatim", () => {
    assert.equal(firstPageQuery().toString(), "limit=50&offset=0&include_sent=true");
    const inbox = {
        questions: [{ id: "q1", created_at: "2026-12-10T10:00:00.123456Z" }, { id: "q2", created_at: "2026-12-09T10:00:00.5Z" }],
        answers: [{ id: "a1", answered_at: "2026-12-08T10:00:00Z" }],
        sent: [{ id: "s9", created_at: "2026-12-07T10:00:00+00:00" }],
    };
    const query = nextPageQuery(inbox, 50);
    assert.equal(query.get("limit"), "50");
    assert.equal(query.get("offset"), "50");
    assert.equal(query.get("include_sent"), "true");
    assert.equal(query.get("question_before_created_at"), "2026-12-09T10:00:00.5Z");
    assert.equal(query.get("question_before_id"), "q2");
    assert.equal(query.get("answer_before_answered_at"), "2026-12-08T10:00:00Z");
    assert.equal(query.get("answer_before_id"), "a1");
    assert.equal(query.get("sent_before_created_at"), "2026-12-07T10:00:00+00:00");
    assert.equal(query.get("sent_before_id"), "s9");
    const empty = nextPageQuery({ questions: [], answers: [], sent: [] }, 100);
    assert.equal(empty.toString(), "limit=50&offset=100&include_sent=true");
});

test("more exists when any list came back full; pages append without duplicates", () => {
    const full = Array.from({ length: PAGE_SIZE }, (_, index) => ({ id: `s${index}` }));
    assert.equal(pageHasMore({ questions: [], answers: [], sent: full }), true);
    assert.equal(pageHasMore({ questions: full.slice(1), answers: [], sent: [] }), false);
    const inbox = normalizeInbox({ questions: [{ id: "q1" }], answers: [] });
    assert.deepEqual(inbox.sent, []);
    appendPage(inbox, { questions: [{ id: "q1" }, { id: "q2" }], sent: [{ id: "s1" }, { id: "s1" }] });
    assert.deepEqual(inbox.questions.map((item) => item.id), ["q1", "q2"]);
    assert.deepEqual(inbox.sent.map((item) => item.id), ["s1"]);
});

test("hidden asker rows: words or Anonymous message, the date, Unblock or the report caption", () => {
    const options = { locale: "en-US", timeZone: "America/Los_Angeles" };
    assert.deepEqual(hiddenAskerRow({ handle: "h1", blocked_at: "2026-12-03T18:20:00Z", message_text: " hi there ", can_unblock: true }, options), {
        handle: "h1", title: "hi there", blocked: "Blocked Dec 3, 2026", canUnblock: true, reason: "",
    });
    const reported = hiddenAskerRow({ handle: "x1", blocked_at: "2026-11-21T16:05:00Z", message_text: null, can_unblock: false }, options);
    assert.equal(reported.title, "Anonymous message");
    assert.equal(reported.canUnblock, false);
    assert.equal(reported.reason, "Blocked after a report");
    assert.equal(hiddenAskerRow({ handle: "h2", blocked_at: "2026-10-30T22:40:00Z", message_text: "   ", can_unblock: true }, options).title, "Anonymous message");
    assert.equal(blockedLabel("not a date"), "");
    assert.deepEqual(hiddenAskerBlocks({ blocked_senders: [{ handle: "a" }, { handle: "" }, null] }), [{ handle: "a" }]);
    assert.deepEqual(hiddenAskerBlocks(null), []);
});

test("request paths and methods match the server routes", async () => {
    const calls = [];
    const request = async (path, options = {}) => { calls.push([path, options.method || "GET", options.body]); return {}; };
    await loadInbox(request, "u-1");
    await loadInboxPage(request, "u-1", { questions: [], answers: [], sent: [{ id: "s1", created_at: "2026-12-07T10:00:00Z" }] }, 50);
    await loadReply(request, "u-1", "q-9");
    await loadHiddenAskers(request, "u-1");
    await unblockHiddenAsker(request, "u-1", "x0f3/a");
    assert.deepEqual(calls, [
        ["/users/u-1/anonymous-inbox?limit=50&offset=0&include_sent=true", "GET", undefined],
        ["/users/u-1/anonymous-inbox?limit=50&offset=50&include_sent=true&sent_before_created_at=2026-12-07T10%3A00%3A00Z&sent_before_id=s1", "GET", undefined],
        ["/users/u-1/anonymous-question-answers/q-9", "GET", undefined],
        ["/users/u-1/anonymous-asks/blocked-senders", "GET", undefined],
        ["/users/u-1/anonymous-asks/blocked-senders/x0f3%2Fa", "DELETE", undefined],
    ]);
});

test("a pushed reply merges into a stale unanswered sent row, which then reads as replied", () => {
    const inbox = { sent: [sent()], answers: [answer({ answer_text: "older", answered_at: "2026-12-11T00:00:00Z" })] };
    upsertAnswer(inbox, answer({ answer_text: "newest", answered_at: "2026-12-14T00:00:00Z" }));
    assert.equal(inbox.answers.length, 1);
    const [row] = sentItems(inbox);
    assert.equal(sentRow(row).title, "Maya replied to you");
    assert.equal(row.answer, "newest");
    upsertAnswer(inbox, answer({ id: "new-id" }));
    assert.deepEqual(inbox.answers.map((item) => item.id), ["new-id", "s1"]);
});
