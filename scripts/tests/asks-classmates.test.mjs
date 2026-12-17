import assert from "node:assert/strict";
import { test } from "node:test";
import {
    COPY, NONCE_KEY, askerBadge, characterCount, clampDraft, contextPath, directory, formattedGrade, matches, person,
    restrictedNotice, sendDisabled, senderNonce, submitBody, targetOutcome, unlockCard, unlockProgress,
} from "../../app/asks/classmates-model.js";

const entry = (userId, overrides = {}) => ({ user_id: userId, first_name: userId, last_name: "L", username: `${userId}_u`, ask_link_active: true, ...overrides });
const unlocked = { isUnlocked: true, lockReasons: [] };

test("who appears: friends with Ask Me on first, then unlocked classmates; never the viewer, the blocked, or a friend twice", () => {
    const result = directory({
        viewerId: "me",
        friends: [entry("maya"), entry("theo"), entry("zoe", { ask_link_active: false }), entry("maya"), entry("me"), entry("eli")],
        roster: { classmates: [entry("maya"), entry("noah"), entry("sofia", { ask_link_active: false }), entry("me"), entry("eli")], progress: unlocked },
        blocked: { ids: ["eli"] },
    });
    assert.deepEqual(result.friends.map((row) => row.userId), ["maya", "theo"]);
    assert.deepEqual(result.people.map((row) => row.userId), ["noah"]);
    assert.equal(result.error, null);
});

test("without the block list nobody is offered; a roster failure keeps friends", () => {
    const blockFail = directory({ viewerId: "me", friends: [entry("maya")], roster: { classmates: [entry("noah")], progress: unlocked }, blocked: { error: "no" } });
    assert.deepEqual([blockFail.friends, blockFail.people, blockFail.error], [[], [], "no"]);
    const rosterFail = directory({ viewerId: "me", friends: [entry("maya")], roster: { error: "down" }, blocked: { ids: [] } });
    assert.deepEqual(rosterFail.friends.map((row) => row.userId), ["maya"]);
    assert.equal(rosterFail.error, "down");
});

test("a locked roster offers no classmates (the Classmates gate), friends still show", () => {
    const progress = { isUnlocked: false, lockReasons: ["votes"], votesCast: 2, requiredVotes: 5 };
    const result = directory({ viewerId: "me", friends: [entry("maya")], roster: { classmates: [entry("noah")], progress }, blocked: { ids: [] } });
    assert.deepEqual(result.people, []);
    assert.equal(result.friends.length, 1);
});

test("unlock headers parse like APIClient; a missing header is unlocked", () => {
    const headers = new Headers({
        "X-Classmates-Unlocked": "false", "X-Classmates-Lock-Reasons": " votes , joined_users ",
        "X-Classmates-Votes-Cast": "2", "X-Classmates-Required-Votes": "5", "X-Classmates-Joined-Users": "1", "X-Classmates-Required-Joined-Users": "8",
    });
    assert.deepEqual(unlockProgress(headers), { isUnlocked: false, lockReasons: ["votes", "joined_users"], joinedUsers: 1, requiredJoinedUsers: 8, votesCast: 2, requiredVotes: 5 });
    assert.equal(unlockProgress(new Headers()).isUnlocked, true);
    assert.equal(unlockProgress(new Headers({ "X-Classmates-Unlocked": "1" })).isUnlocked, true);
});

test("the unlock card's words per step (ClassmatesUnlockView)", () => {
    const vote = unlockCard({ isUnlocked: false, lockReasons: ["votes", "joined_users"], votesCast: 7, requiredVotes: 5 + 5, joinedUsers: 1, requiredJoinedUsers: 8 });
    assert.deepEqual(vote, { step: "vote", title: "Classmates unlock soon", body: "Unlocks when you finish voting.", votes: "7 / 10 votes cast", voteNow: true });
    const invite = unlockCard({ isUnlocked: false, lockReasons: ["joined_users"], joinedUsers: 1, requiredJoinedUsers: 8 });
    assert.deepEqual(invite, { step: "joinedUsers", title: "More classmates needed", body: "Invite friends to see who else is here 👀", votes: null, voteNow: false });
});

test("search matches first, last and username, trimmed and case-insensitive", () => {
    const maya = person(entry("maya", { first_name: "Maya", last_name: "Chen", username: "maya_c" }));
    assert.equal(matches(maya, "  CHEN "), true);
    assert.equal(matches(maya, "maya_c"), true);
    assert.equal(matches(maya, "noah"), false);
    assert.equal(matches(maya, "   "), true);
});

test("a target's null token and an older server's 404 both mean the link is off", () => {
    assert.deepEqual(targetOutcome({ result: { public_token: "abc" } }), { target: { publicToken: "abc", shareToken: null } });
    assert.deepEqual(targetOutcome({ result: { public_token: null } }), { error: COPY.linkOff });
    assert.deepEqual(targetOutcome({ result: { public_token: "  " } }), { error: COPY.linkOff });
    assert.deepEqual(targetOutcome({ error: { status: 404 } }), { error: COPY.linkOff, failure: null });
    const failure = { status: 500 };
    assert.deepEqual(targetOutcome({ error: failure }), { error: null, failure });
    assert.equal(COPY.linkOff, "Their Ask link is off right now.");
});

test("Send is off while sending, after sending, for a restricted sender, a paused link, or an empty draft", () => {
    const base = { question: "hi", context: { is_active: true }, access: { status: "allowed" }, sending: false, sent: false };
    assert.equal(sendDisabled(base), false);
    assert.equal(sendDisabled({ ...base, question: "   " }), true);
    assert.equal(sendDisabled({ ...base, sending: true }), true);
    assert.equal(sendDisabled({ ...base, sent: true }), true);
    assert.equal(sendDisabled({ ...base, access: { status: "timed_out" } }), true);
    assert.equal(sendDisabled({ ...base, context: { is_active: false } }), true);
});

test("the draft stops at max_length and the counter counts what the person sees", () => {
    assert.equal(clampDraft("abcdef", 4), "abcd");
    assert.equal(clampDraft("😀😀😀", 2), "😀😀");
    assert.equal(characterCount("👩‍👩‍👧"), 1);
    assert.equal(characterCount("hi"), 2);
});

test("the sender's own badge (askerBadgeText) and grade words", () => {
    assert.equal(askerBadge({ grade: "Junior", gender: "female" }), "A Junior girl 👧💗");
    assert.equal(askerBadge({ grade: "8th Grade (2030)", gender: "male" }), "An 8th grade boy 👦💙");
    assert.equal(askerBadge({ grade: "11", gender: "nonbinary" }), "A Junior person 🧑💛");
    assert.equal(askerBadge({ grade: "", gender: "" }), "A Valid member");
    assert.equal(askerBadge(null), "ANONYMOUS");
    assert.equal(formattedGrade("grade 6"), "6th grade");
    assert.equal(formattedGrade("College"), "College");
});

test("the restricted notice: removed for a ban, paused otherwise, the server's words first", () => {
    assert.equal(restrictedNotice({ status: "allowed" }), null);
    assert.deepEqual(restrictedNotice({ status: "banned", message: null }), { title: "Ask Me access removed", message: "You cannot use Ask Me right now." });
    assert.deepEqual(restrictedNotice({ status: "timed_out", message: "Paused for 14 days." }), { title: "Ask Me access paused", message: "Paused for 14 days." });
});

test("the send body and context path match APIClient; the nonce is one per browser and never the account", () => {
    assert.deepEqual(submitBody({ question: "Q", nonce: "n-12345678" }), { body: "Q", sender_nonce: "n-12345678" });
    assert.deepEqual(submitBody({ question: "Q", nonce: "n", shareToken: "s1" }), { body: "Q", sender_nonce: "n", share_token: "s1" });
    assert.equal(contextPath({ publicToken: "a b" }), "/a/a%20b/context");
    assert.equal(contextPath({ publicToken: "t", shareToken: "s&1" }), "/a/t/context?s=s%261");
    const values = new Map();
    const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
    const first = senderNonce(storage, () => "11111111-aaaa");
    assert.equal(senderNonce(storage, () => "other-value-xx"), first);
    assert.equal(values.get(NONCE_KEY), first);
    assert.equal(senderNonce(null, () => "22222222-bbbb"), "22222222-bbbb");
});
