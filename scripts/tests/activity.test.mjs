import assert from "node:assert/strict";
import { test } from "node:test";
import {
    COPY, abbreviatedTime, actionBadge, bellCount, compactTime, createLiveRefresh, destinationAction, faceLetter,
    faces, merge, newFriendCount, newFriendName, profileLine, readRequest, sectionOf, sections, sentence, shownCount, symbol, who,
} from "../../app/activity/model.js";
import { getActivityPage, getActivitySummary, getRecentFriends, markActivityRead } from "../../app/activity/api.js";

const person = (first_name, extra = {}) => ({ user_id: `id-${first_name}`, first_name, profile_picture_url: null, identity_kind: "main", ...extra });
const base = (kind, extra = {}) => ({
    id: 1, kind, family: "reactions", text: "server text", actors: [], actor_count: 0, event_count: 1, anonymous: false,
    detail: null, destination: { route: "poll" }, profile: null, post_kind: null, created_at: "2026-12-16T10:00:00Z",
    latest_at: "2026-12-16T10:00:00Z", unread: false, ...extra,
});
const words = (item) => sentence(item).plain;

test("who: Someone, N people, one, two, A and N others, A, B and N others", () => {
    const plain = (item) => who(item).map((part) => part.text).join("");
    assert.equal(plain(base("x", { actor_count: 1 })), "Someone");
    assert.equal(who(base("x", { actor_count: 1 }))[0].bold, false);
    assert.equal(plain(base("x", { actor_count: 3 })), "3 people");
    assert.equal(who(base("x", { actor_count: 3 }))[0].bold, true);
    assert.equal(plain(base("x", { actors: [person("Maya")], actor_count: 1 })), "Maya");
    assert.equal(plain(base("x", { actors: [person("Maya"), person("Noah")], actor_count: 2 })), "Maya and Noah");
    assert.equal(plain(base("x", { actors: [person("Maya")], actor_count: 2 })), "Maya and 1 other");
    assert.equal(plain(base("x", { actors: [person("Maya")], actor_count: 4 })), "Maya and 3 others");
    assert.equal(plain(base("x", { actors: [person("Maya"), person("Noah")], actor_count: 5 })), "Maya, Noah and 3 others");
    assert.equal(plain(base("x", { actors: [person("Maya"), person("Noah")], actor_count: 3 })), "Maya, Noah and 1 other");
    // A random For You handle is never named; a real one shows without the @.
    const alt = (username, auto_named = null) => ({ user_id: username, first_name: null, username, identity_kind: "alt", auto_named });
    assert.equal(plain(base("x", { actors: [alt("user1234567890")], actor_count: 1 })), "Someone");
    assert.equal(plain(base("x", { actors: [alt("afterclass", true)], actor_count: 1 })), "Someone");
    assert.equal(plain(base("x", { actors: [alt("afterclass", false)], actor_count: 1 })), "afterclass");
});

test("predicates read exactly as iOS's ActivityRowCopy", () => {
    const one = { actors: [person("Maya")], actor_count: 1 };
    assert.equal(words(base("vote_reacted", { ...one, detail: "fire" })), "Maya reacted 🔥 to a vote you're in.");
    assert.equal(words(base("vote_reacted", { ...one, detail: "mystery" })), "Maya reacted to a vote you're in.");
    assert.equal(words(base("vote_reacted", { actors: [person("Maya")], actor_count: 2, detail: "love" })), "Maya and 1 other reacted to a vote you're in.");
    assert.equal(words(base("voted_for_reacted", { ...one, detail: "funny" })), "Maya reacted 😂 to a vote you got.");
    assert.equal(words(base("poll_comment_reacted", { ...one, detail: "eyes" })), "Maya reacted 👀 to your comment.");
    assert.equal(words(base("tbh_comment_reacted", { ...one, detail: "surprised" })), "Maya reacted 😮 to your comment.");
    assert.equal(words(base("tbh_reacted", { ...one, detail: "thumbs_down" })), "Maya reacted 👎 to a TBH you're in.");
    assert.equal(words(base("tbh_reacted", { ...one, detail: "legacy_agree" })), "Maya reacted 👍 to a TBH you're in.");
    assert.equal(words(base("tbh_reacted", { ...one, detail: "love" })), "Maya reacted ❤️ to a TBH you're in.");
    assert.equal(words(base("poll_commented", { ...one, text: "Maya commented on a poll you're in · 3 comments" })), "Maya commented on a poll you're in.");
    assert.equal(words(base("tbh_commented", one)), "Maya commented on a TBH.");
    assert.equal(words(base("story_tagged", one)), "Maya tagged you in their Story.");
    assert.equal(words(base("story_capture", { ...one, detail: "screenshot" })), "Maya screenshotted your Story.");
    assert.equal(words(base("story_capture", { ...one, detail: "screen_capture" })), "Maya screen recorded your Story.");
    assert.equal(words(base("target_voted", one)), "Maya voted for you. Your boost worked.");
    assert.equal(words(base("plan_invite", one)), "Maya sent you a plan.");
    assert.equal(words(base("plan_accepted", one)), "Maya is in for your plan.");
    assert.equal(words(base("plan_time_suggested", one)), "Maya suggested a time for your plan.");
    assert.equal(words(base("plan_hangout_added", one)), "Maya added to the Hangout.");
    for (const [kind, expected] of [
        ["post_liked", "liked your post"], ["profile_post_liked", "liked your post"], ["post_liked_by_profile", "liked your post"],
        ["profile_post_reposted", "reposted your post"], ["post_commented", "commented on your post"],
        ["profile_post_commented", "commented on your post"], ["post_comment_replied", "replied to your comment"],
        ["profile_comment_replied", "replied to your comment"], ["profile_comment_video_replied", "replied to your comment with a video"],
        ["profile_post_video_replied", "replied to your post with a video"], ["profile_followed", "started following you"],
        ["profile_follow_requested", "requested to follow you"], ["profile_follow_approved", "accepted your follow request"],
        ["profile_mentioned", "mentioned you in a comment"], ["post_tried", "tried your post"],
        ["post_from_following", "posted a new post"], ["profile_posted", "posted a new post"],
    ]) assert.equal(words(base(kind, one)), `Maya ${expected}.`, kind);
    assert.equal(words(base("post_liked", { ...one, post_kind: "video" })), "Maya liked your video.");
    assert.equal(words(base("post_tried", { ...one, post_kind: "carousel" })), "Maya tried your post.");
});

test("server text is kept verbatim for kinds without a predicate, unknown kinds and anonymous rows", () => {
    for (const kind of ["vote_upvoted", "voted_for_upvoted", "identity_revealed", "question_submitter_identity_revealed",
        "targeted_by_boost", "aura_gifted", "boost_expired", "question_approved", "camera_filter_ready", "free_week_reveal",
        "post_milestone", "post_doing_great", "poke", "poke_back", "brand_new_kind"]) {
        const item = base(kind, { text: "Kept as is", actors: [person("Noah")], actor_count: 1 });
        assert.deepEqual(sentence(item), { parts: [{ text: "Kept as is", bold: false }], tail: "", plain: "Kept as is" }, kind);
    }
    // Anonymous without a For You profile: the server's words even with a predicate.
    assert.equal(words(base("vote_reacted", { anonymous: true, actor_count: 2, text: "2 people reacted" })), "2 people reacted");
    // A For You item with no one to name still reads "Someone …".
    assert.equal(words(base("profile_followed", { anonymous: true, actor_count: 1, profile: { id: "p", username: "me" } })), "Someone started following you.");
});

test("profile line, symbols, faces and badges", () => {
    const item = base("profile_followed", { actors: [person("Maya")], actor_count: 1, profile: { id: "p", username: "jules.makes" } });
    assert.equal(profileLine(item), COPY.profileLine("jules.makes"));
    assert.equal(profileLine(base("vote_reacted")), null);
    assert.equal(symbol(base("targeted_by_boost")), "💘");
    assert.equal(symbol(base("poke")), "👉");
    assert.equal(symbol(base("free_week_reveal")), "👀");
    assert.equal(symbol(base("vote_upvoted")), "❤️");
    assert.equal(symbol(base("aura_gifted")), "🔥");
    assert.equal(symbol(base("target_voted")), "🚀");
    assert.equal(symbol(base("question_approved")), "🎉");
    assert.equal(symbol(base("story_capture")), "📸");
    assert.equal(symbol(base("plan_invite")), "📅");
    assert.equal(symbol(base("profile_follow_requested")), "🔒");
    assert.equal(symbol(base("profile_mentioned")), "📣");
    assert.equal(symbol(base("something", { family: "comments" })), "💬");
    assert.equal(symbol(base("something", { family: "other" })), "✨");
    assert.deepEqual(faces(base("targeted_by_boost", { anonymous: true })), { kind: "symbol", symbol: "💘", pink: true });
    assert.equal(faces(base("vote_reacted", { actors: [person("A"), person("B")] })).kind, "two");
    assert.deepEqual(faces(base("post_liked", { actors: [person("A")] })).badge, { icon: "heart-filled", tone: "pink" });
    assert.equal(actionBadge("vote_reacted"), null);
    assert.equal(actionBadge("poke"), null);
    assert.equal(actionBadge("profile_post_reposted").icon, "repost");
    assert.equal(actionBadge("profile_mentioned").icon, "at");
    assert.equal(actionBadge("poll_commented").icon, "bubble-filled");
    assert.equal(faceLetter(person("maya")), "M");
    assert.equal(faceLetter({ identity_kind: "alt", username: "user1234567890" }), "?");
});

test("compact time: now, m, h, d, then the day", () => {
    const now = new Date("2026-12-16T12:00:00Z");
    const ago = (ms) => new Date(now.getTime() - ms).toISOString();
    assert.equal(compactTime(ago(30_000), now), "now");
    assert.equal(compactTime(ago(5 * 60_000), now), "5m");
    assert.equal(compactTime(ago(2 * 3_600_000), now), "2h");
    assert.equal(compactTime(ago(3 * 86_400_000), now), "3d");
    assert.match(compactTime("2026-11-06T12:00:00Z", now), /^Nov 6$/);
    assert.equal(abbreviatedTime(ago(5 * 60_000), now), "5 min. ago");
    assert.equal(abbreviatedTime(ago(2 * 3_600_000), now), "2 hr. ago");
    assert.equal(abbreviatedTime(ago(3 * 86_400_000), now), "3 days ago");
});

test("sections: Today since midnight, This week the six days before, then Earlier; empty ones left out", () => {
    const now = new Date(2026, 11, 16, 12, 0, 0);
    assert.equal(sectionOf(new Date(2026, 11, 16, 0, 0, 1).getTime(), now), "today");
    assert.equal(sectionOf(new Date(2026, 11, 15, 23, 59).getTime(), now), "thisWeek");
    assert.equal(sectionOf(new Date(2026, 11, 10, 0, 0).getTime(), now), "thisWeek");
    assert.equal(sectionOf(new Date(2026, 11, 9, 23, 59).getTime(), now), "earlier");
    const items = [
        base("a", { id: 1, latest_at: new Date(2026, 11, 16, 9).toISOString() }),
        base("b", { id: 2, latest_at: new Date(2026, 11, 1).toISOString() }),
    ];
    const friends = [
        { user_id: "f1", since: new Date(2026, 11, 14).toISOString() },
        { user_id: "f2", since: new Date(2026, 11, 1).toISOString() },
    ];
    const merged = merge(items, friends, now);
    assert.deepEqual(merged.map((entry) => entry.id), ["activity-1", "new-friend-f1", "activity-2"]);
    assert.deepEqual(sections(merged, now).map((section) => section.title), ["Today", "This week", "Earlier"]);
    assert.deepEqual(sections(merged.slice(0, 1), now).map((section) => section.title), ["Today"]);
});

test("the bell: max(server, loaded unread) + new friends, off with the flag, shown at most 99", () => {
    const summary = { enabled: true, activity_unread: 3 };
    assert.equal(bellCount({ activityEnabled: true, summary, loadedUnread: 5, newFriends: 2 }), 7);
    assert.equal(bellCount({ activityEnabled: true, summary, loadedUnread: 1, newFriends: 0 }), 3);
    assert.equal(bellCount({ activityEnabled: false, summary, loadedUnread: 5, newFriends: 2 }), 2);
    assert.equal(bellCount({ activityEnabled: true, summary: { enabled: false, activity_unread: 9 }, loadedUnread: 0 }), 0);
    assert.equal(shownCount(140), 99);
    assert.equal(shownCount(0), 0);
    const now = new Date("2026-12-16T12:00:00Z");
    const friends = [
        { user_id: "a", since: "2026-12-16T11:00:00Z" },
        { user_id: "b", since: "2026-12-14T11:00:00Z" },
        { user_id: "c", since: "2026-12-01T11:00:00Z" },
    ];
    assert.equal(newFriendCount(friends, null, now), 2);
    assert.equal(newFriendCount(friends, new Date("2026-12-15T00:00:00Z").getTime(), now), 1);
});

test("the read request: newest unread latest_at verbatim, unread ids (≤ 200), none when nothing is unread", () => {
    assert.equal(readRequest([base("a", { unread: false })]), null);
    const items = [
        base("a", { id: 1, unread: true, latest_at: "2026-12-16T10:00:00.123456+00:00" }),
        base("b", { id: 2, unread: true, latest_at: "2026-12-16T11:30:00.654321+00:00" }),
        base("c", { id: 3, unread: false, latest_at: "2026-12-16T12:00:00+00:00" }),
    ];
    assert.deepEqual(readRequest(items), { through: "2026-12-16T11:30:00.654321+00:00", ids: [1, 2] });
    const many = Array.from({ length: 230 }, (_, index) => base("a", { id: index, unread: true }));
    assert.equal(readRequest(many).ids.length, 200);
    assert.equal("inbox_read_through" in readRequest(items), false);
});

test("destinations map to the web's existing screens, or stay put", () => {
    assert.deepEqual(destinationAction({ route: "poll", question_answer_id: 9 }), { type: "link", params: { notification: "feed_item", question_answer_id: "9" } });
    assert.deepEqual(destinationAction({ route: "poll", question_answer_id: 9, comment_id: "c" }).params, { notification: "feed_item", question_answer_id: "9", comment_id: "c" });
    assert.deepEqual(destinationAction({ route: "poll" }), { type: "inbox", filter: "polls" });
    assert.deepEqual(destinationAction({ route: "tbh", tbh_response_id: "t", comment_id: "c" }).params, { notification: "tbh_response", tbh_response_id: "t" });
    assert.deepEqual(destinationAction({ route: "tbh" }), { type: "inbox", filter: "tbhs" });
    assert.deepEqual(destinationAction({ route: "story", story_id: "s" }).params, { tab: "feed", story: "s" });
    assert.deepEqual(destinationAction({ route: "story_viewers", story_id: "s" }).params, { tab: "feed", story: "s", viewers: "1" });
    assert.deepEqual(destinationAction({ route: "story" }), { type: "none" });
    assert.deepEqual(destinationAction({ route: "my_questions" }).params, { notification: "question_submission" });
    assert.deepEqual(destinationAction({ route: "question_approved", question_id: 3 }).params, { notification: "question_submission" });
    assert.deepEqual(destinationAction({ route: "target_back" }).params, { notification: "targeted_by_boost" });
    assert.deepEqual(destinationAction({ route: "boost_again", boost_type: "targeted" }).params, { notification: "boost_expired", boost_type: "targeted" });
    assert.deepEqual(destinationAction({ route: "boost_again" }).params, { notification: "boost_expired", boost_type: "global" });
    assert.deepEqual(destinationAction({ route: "profile_aura", amount: 5 }).params, { notification: "aura_gifted" });
    assert.deepEqual(destinationAction({ route: "free_week_reveal" }), { type: "inbox", filter: "polls" });
    for (const filter of ["polls", "tbhs", "ask_me"]) assert.deepEqual(destinationAction({ route: "inbox", filter }), { type: "inbox", filter });
    assert.deepEqual(destinationAction({ route: "inbox", filter: "activity" }), { type: "none" });
    assert.deepEqual(destinationAction({ route: "plan", chat_id: "c" }), { type: "chat", chatId: "c" });
    assert.deepEqual(destinationAction({ route: "plan", plan_id: "p", chat_id: "c" }), { type: "chat", chatId: "c" });
    assert.deepEqual(destinationAction({ route: "plan", plan_id: "p" }), { type: "plan", planId: "p" });
    assert.deepEqual(destinationAction({ route: "plan" }), { type: "none" });
    assert.deepEqual(destinationAction({ route: "pokes" }), { type: "hook", name: "openPokes" });
    for (const route of ["post", "for_you_profile", "for_you_follow_requests"]) assert.deepEqual(destinationAction({ route }), { type: "hook", name: "openForYou" });
    assert.deepEqual(destinationAction({ route: "camera_filter", filter_id: "f" }), { type: "hook", name: "openFilter" });
    assert.deepEqual(destinationAction({ route: "camera_filter" }), { type: "none" });
    assert.deepEqual(destinationAction({ route: "who_knows" }), { type: "none" });
    assert.deepEqual(destinationAction(null), { type: "none" });
});

test("live updates wait for 2 s of quiet and ignore other events", () => {
    const timers = [];
    let runs = 0;
    const live = createLiveRefresh(() => { runs += 1; }, {
        schedule: (fn, ms) => { const timer = { fn, ms, cancelled: false }; timers.push(timer); return timer; },
        cancel: (timer) => { if (timer) timer.cancelled = true; },
    });
    assert.equal(live.receive({ type: "message_created" }), false);
    assert.equal(live.receive({ type: "activity_changed" }), true);
    live.receive({ type: "activity_changed" });
    assert.equal(timers.length, 2);
    assert.equal(timers[0].cancelled, true);
    assert.equal(timers[1].ms, 2000);
    timers[1].fn();
    assert.equal(runs, 1);
});

test("api paths and bodies", async () => {
    const calls = [];
    const request = async (path, options) => { calls.push([path, options]); return {}; };
    await getActivitySummary(request, "u1");
    await getActivityPage(request, "u1");
    await getActivityPage(request, "u1", "abc");
    await markActivityRead(request, "u1", { through: "2026-12-16T10:00:00Z", ids: [1, 2] });
    await getRecentFriends(request, "u1");
    assert.deepEqual(calls.map(([path]) => path), [
        "/users/u1/activity/summary",
        "/users/u1/activity?limit=30",
        "/users/u1/activity?limit=30&cursor=abc",
        "/users/u1/activity/read",
        "/users/u1/friends?limit=30",
    ]);
    assert.equal(calls[3][1].method, "POST");
    assert.deepEqual(JSON.parse(calls[3][1].body), { through: "2026-12-16T10:00:00Z", ids: [1, 2] });
});

test("copy is iOS word for word", () => {
    assert.equal(COPY.title, "Notifications");
    assert.equal(COPY.emptyTitle, "No notifications yet");
    assert.equal(COPY.emptyMessage, "Likes, comments and follows show up here.");
    assert.equal(COPY.bellLabel(0), "Notifications");
    assert.equal(COPY.bellLabel(4), "Notifications, 4 unread");
    assert.equal(COPY.newFriend("Ava"), "You and Ava are now friends");
    assert.deepEqual({ ...COPY.sections }, { today: "Today", thisWeek: "This week", earlier: "Earlier" });
});

test("a new friend's name: first name, else iOS's displayName (full name, @username, Someone on Valid)", () => {
    assert.equal(newFriendName({ first_name: "Ava", name: "Ava Patel", username: "avap" }), "Ava");
    assert.equal(newFriendName({ first_name: "", name: "  Ava Patel ", username: "avap" }), "Ava Patel");
    assert.equal(newFriendName({ first_name: "", name: " ", username: "avap" }), "@avap");
    assert.equal(newFriendName({ first_name: "", name: "", username: null }), "Someone on Valid");
    assert.equal(COPY.newFriend(newFriendName({ first_name: "", name: "", username: "" })), "You and Someone on Valid are now friends");
});
