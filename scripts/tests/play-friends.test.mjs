import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { answerPayload, buildChoicePool, playChoiceWeight, playFriendsVoteFields, playVoteSource, presentedOption, selectPlayCard, selectPlayChoices } from "../../app/play-choices.js";
import { getPlayFriends, PLAY_FRIENDS_READ_TIMEOUT_MS } from "../../app/play-friends/api.js";
import {
    COPY, createPlayFriendsCache, friendsRulesFromConfig, mergePlayFriends, normalizeFriendsResponse,
    PLAY_FRIENDS_REFRESH_MS, showsFriendsTag, voteFields, voteSource, weightsFriends,
} from "../../app/play-friends/model.js";

const SELF = "00000000-0000-0000-0000-00000000000a";
const RULES = friendsRulesFromConfig({});
const hash = (seed) => String(seed).repeat(64).slice(0, 64);

function seeded(seed = 7) {
    let value = seed;
    return () => {
        value = (value * 1103515245 + 12345) % 2147483648;
        return value / 2147483648;
    };
}

const classmate = (id, first, extra = {}) => ({ user_id: id, first_name: first, last_name: "Student", grade: "Junior", gender: null, weekly_vote_count: 5, ...extra });
const friend = (id, first, extra = {}) => ({ user_id: id, name: `${first} Friend`, first_name: first, last_name: "Friend", profile_picture_url: null, school_id: 1, grade: "Junior", gender: null, major: null, is_cross_school: false, ...extra });
const crossFriend = (id, first, extra = {}) => friend(id, first, { school_id: null, grade: null, is_cross_school: true, ...extra });

// ---------------------------------------------------------------- control is today

// The scenario and its fingerprint were taken from play-choices.js before Friends
// in Play (b24e7f6): 4 tunings x 60 seeded cards, pity, single-gender polls,
// boosts, contacts and the cooldown included. Any change in a pick changes it.
const BEFORE_FRIENDS = "ece5e8c29d21eeb92b5431fa3d660a58d0d1c246953a72c09b726a44753e81b6";
const GRADES = ["Freshman", "Sophomore", "Junior", "Senior"];
const GENDERS = ["male", "female", null];

function scenarioPool() {
    const classmates = Array.from({ length: 12 }, (_, index) => ({
        user_id: `cm-${index}`, first_name: `Name${index}`, last_name: "Student",
        grade: GRADES[index % 4], gender: GENDERS[index % 3], weekly_vote_count: (index * 7) % 11,
        visibility_boosts: index === 2 ? [{ boost_type: "global", remaining_uses: 3 }] : index === 5 ? [{ boost_type: "targeted", remaining_uses: 1, target_user_id: SELF }] : [],
    }));
    const contacts = [
        ...[1, 2, 3, 4].map((seed) => ({ phone_number: hash(seed), name: `Contact ${"ABCD"[seed - 1]}`, is_six7_user: false, user_id: null, recommendation_strength: seed - 1, vote_count: 0, visibility_boosts: [] })),
        { phone_number: hash(5), name: "Name3 Student", is_six7_user: true, user_id: "cm-3", recommendation_strength: 2, vote_count: 0, visibility_boosts: [] },
        { phone_number: hash(6), name: "Elsewhere Pal", is_six7_user: true, user_id: "out-1", recommendation_strength: 1, vote_count: 0, weekly_vote_count: 4, visibility_boosts: [] },
    ];
    return buildChoicePool({ contacts, classmates, selfUserId: SELF, blockedUserIds: ["cm-11"] });
}

function fingerprint(select, pool) {
    const runs = [null, { pity_screen_chance: 0.6 }, { single_gender_poll_chance: 0.9 }, { enable_recent_choice_cooldown: false }].map((tuning, index) => {
        const history = [];
        const random = seeded(17 + index);
        const cards = [];
        for (let card = 0; card < 60; card += 1) {
            cards.push(select(pool, { viewer: { grade: "Junior", gender: "male" }, viewerUserId: SELF, tuning, history, random }).map((choice) => choice.id));
        }
        return { cards, history };
    });
    return createHash("sha256").update(JSON.stringify(runs)).digest("hex");
}

test("control arm, switch off and an empty list pick exactly as before (seeded, byte for byte)", () => {
    const pool = scenarioPool();
    // Switch off / control arm / no module: no rules, pool untouched.
    assert.equal(fingerprint(selectPlayChoices, pool), BEFORE_FRIENDS);
    assert.equal(fingerprint((p, options) => selectPlayCard(p, { ...options, friendsRules: null }).choices, pool), BEFORE_FRIENDS);
    // Friends arm with an empty list: rules apply but nobody is flagged (iOS too).
    const merged = mergePlayFriends(pool, [], { selfUserId: SELF });
    assert.equal(merged, pool);
    assert.equal(fingerprint((p, options) => selectPlayCard(p, { ...options, friendsRules: RULES }).choices, merged), BEFORE_FRIENDS);
    // And no choice says friend, so no vote can say so either.
    assert.ok(merged.every((choice) => !choice.is_friend && !choice.is_cross_school_friend));
});

// ---------------------------------------------------------------- config

test("the five numbers: iOS fallbacks and clamps", () => {
    assert.deepEqual(friendsRulesFromConfig({}), { friendWeight: 6, perCardMax: 2, roundRate: 0.2, roundMinFriends: 8, roundCooldown: 8 });
    assert.deepEqual(friendsRulesFromConfig({
        play_friend_weight: -3, play_friends_per_card_max: -1, play_friends_round_rate: 4,
        play_friends_round_min_friends: 2, play_friends_round_cooldown: -5,
    }), { friendWeight: 0, perCardMax: 0, roundRate: 1, roundMinFriends: 4, roundCooldown: 0 });
    assert.equal(friendsRulesFromConfig({ play_friends_round_rate: -1 }).roundRate, 0);
    assert.deepEqual(friendsRulesFromConfig({ play_friend_weight: 9, play_friends_per_card_max: 3, play_friends_round_rate: 0.5, play_friends_round_min_friends: 10, play_friends_round_cooldown: 4 }),
        { friendWeight: 9, perCardMax: 3, roundRate: 0.5, roundMinFriends: 10, roundCooldown: 4 });
});

test("response decoding: arm, malformed rows dropped alone, name from first and last", () => {
    const response = normalizeFriendsResponse({ enabled: true, arm: "friends", friends: [{ user_id: "a", first_name: "Ann", last_name: "Lee" }, { name: "No id" }, null, friend("b", "Bo")], truncated: true });
    assert.equal(weightsFriends(response), true);
    assert.deepEqual(response.friends.map((row) => [row.user_id, row.name]), [["a", "Ann Lee"], ["b", "Bo Friend"]]);
    assert.equal(response.truncated, true);
    assert.equal(weightsFriends(normalizeFriendsResponse({ enabled: true, arm: "control", friends: [] })), false);
    assert.equal(weightsFriends(normalizeFriendsResponse({ enabled: false, arm: null, friends: [] })), false);
    assert.equal(weightsFriends(normalizeFriendsResponse(null)), false);
});

// ---------------------------------------------------------------- merge

test("merge: a friend already in the pool is flagged once; others are appended by account id", () => {
    const pool = buildChoicePool({
        contacts: [{ phone_number: hash(1), name: "Cal Contact", is_six7_user: true, user_id: "c1", recommendation_strength: 0, visibility_boosts: [] }],
        classmates: [classmate("m1", "Ana"), classmate("m2", "Ben")],
        selfUserId: SELF,
        blockedUserIds: ["blocked"],
    });
    const merged = mergePlayFriends(pool, [
        friend("m1", "Ana", { is_cross_school: true }), // in the roster: never cross-school
        crossFriend("c1", "Cal"), // a contact on Valid at another school
        friend("f1", "Jo"), // same school, not in the loaded roster
        crossFriend("x1", "Riley", { major: "Biology" }),
        friend(SELF, "Me"),
        friend("blocked", "Nope"),
    ], { selfUserId: SELF, blockedUserIds: ["blocked"] });
    assert.deepEqual(merged.map((choice) => choice.id), ["c1", "m1", "m2", "f1", "x1"]);
    const byId = Object.fromEntries(merged.map((choice) => [choice.id, choice]));
    assert.equal(byId.m1.is_friend, true);
    assert.equal(byId.m1.is_cross_school_friend, false);
    assert.equal(byId.m1.name, "Ana Student"); // the roster entry, untouched but for the flags
    assert.equal(byId.c1.is_friend, true);
    assert.equal(byId.c1.is_cross_school_friend, true);
    assert.equal(byId.c1.phone, hash(1));
    assert.equal(byId.m2.is_friend, undefined);
    assert.equal(byId.f1.is_classmate, true);
    assert.equal(byId.f1.is_cross_school_friend, false);
    assert.equal(byId.f1.phone, "");
    assert.equal(byId.f1.user_id, "f1");
    assert.equal(byId.f1.added_from_friends, true);
    assert.equal(byId.x1.is_classmate, false);
    assert.equal(byId.x1.is_cross_school_friend, true);
    assert.equal(byId.x1.major, null);
    assert.equal(byId.x1.grade, null); // withheld by the server stays withheld
    assert.equal(merged.filter((choice) => choice.user_id === "m1").length, 1);
});

// ---------------------------------------------------------------- weights

test("friend weight: the higher of the friend weight and the other tier, never stacked", () => {
    const tuning = {};
    const viewer = { grade: "Junior" };
    const pool = mergePlayFriends(buildChoicePool({
        contacts: [
            { phone_number: hash(1), name: "Mo Mutual", is_six7_user: true, user_id: "contact-friend", recommendation_strength: 3, visibility_boosts: [] },
            { phone_number: hash(2), name: "Matched Pal", is_six7_user: true, user_id: "m2", recommendation_strength: 0, visibility_boosts: [] },
        ],
        classmates: [classmate("m1", "Ana", { grade: "Junior" }), classmate("m2", "Matched", { grade: "Junior" }), classmate("m3", "Plain", { grade: "Junior" })],
        selfUserId: SELF,
    }), [crossFriend("x1", "Riley", { grade: "Junior" }), crossFriend("contact-friend", "Mo"), friend("m1", "Ana"), friend("m2", "Matched")], { selfUserId: SELF });
    const byId = Object.fromEntries(pool.map((choice) => [choice.id, choice]));
    const weight = (id, rules = RULES) => playChoiceWeight(byId[id], pool, { viewer, viewerUserId: SELF, tuning, friendsRules: rules });
    // A friend at another school: the friend weight, no grade multiplier (same grade as the viewer).
    assert.equal(weight("x1"), 6);
    assert.equal(weight("x1", { ...RULES, friendWeight: 40 }), 40);
    // A friend who is only a contact: max(friend 6, contact 4 x min(1 + 3 x 10, 50) = 124).
    assert.equal(weight("contact-friend"), 124);
    assert.equal(weight("contact-friend", { ...RULES, friendWeight: 500 }), 500);
    // A classmate friend: classmate 20 beats 6, then x1.6 same grade: same as a plain classmate.
    assert.equal(weight("m1"), weight("m3"));
    assert.equal(weight("m1"), Math.trunc(20 * 1.6));
    // A larger friend weight replaces the classmate base (100 x 1.6), it does not add to it.
    assert.equal(weight("m1", { ...RULES, friendWeight: 100 }), 160);
    // A contact-matched classmate friend: max(trunc(20 x adaptive), friend), then grade.
    const adaptive = 3 + 0.05 * pool.filter((choice) => choice.is_classmate).length;
    assert.equal(weight("m2"), Math.trunc(Math.trunc(20 * adaptive) * 1.6));
    assert.equal(weight("m2", { ...RULES, friendWeight: 1000 }), 1600);
    // Without rules nothing about friends counts.
    assert.equal(weight("m1", null), weight("m3", null));
    assert.equal(weight("contact-friend", null), 124);
});

function friendHeavyPool(friendCount, otherCount, { crossSchool = false } = {}) {
    const classmates = Array.from({ length: otherCount }, (_, index) => classmate(`m${index}`, `Mate${index}`, { weekly_vote_count: 50 + index }));
    const friends = Array.from({ length: friendCount }, (_, index) => (crossSchool ? crossFriend : friend)(`f${index}`, `Pal${index}`));
    return mergePlayFriends(buildChoicePool({ classmates, selfUserId: SELF }), friends, { selfUserId: SELF });
}

test("per-card max: normal and pity cards hold at most perCardMax friends; the pity card never a friend at another school", () => {
    const rules = { ...RULES, friendWeight: 10_000, roundRate: 0 };
    const pool = friendHeavyPool(6, 6);
    for (const [index, tuning] of [{ pity_screen_chance: 0 }, { pity_screen_chance: 1 }].entries()) {
        const random = seeded(5 + index);
        const history = [];
        for (let card = 0; card < 200; card += 1) {
            const pick = selectPlayCard(pool, { viewerUserId: SELF, tuning, history, random, friendsRules: rules });
            assert.equal(pick.choices.length, 4);
            assert.equal(pick.isFriendsRound, false);
            assert.ok(pick.choices.filter((choice) => choice.is_friend).length <= 2, JSON.stringify(pick.choices.map((choice) => choice.id)));
        }
    }
    // With a huge weight, the cap is what holds friends to two: they always fill it.
    const random = seeded(9);
    const picks = Array.from({ length: 50 }, () => selectPlayCard(pool, { viewerUserId: SELF, tuning: { pity_screen_chance: 0, enable_recent_choice_cooldown: false }, history: [], random, friendsRules: rules }).choices);
    assert.ok(picks.every((choices) => choices.filter((choice) => choice.is_friend).length === 2));
    // perCardMax 0: no friend on a normal card while others can fill it.
    const none = selectPlayCard(pool, { viewerUserId: SELF, tuning: { pity_screen_chance: 0 }, history: [], random, friendsRules: { ...rules, perCardMax: 0 } });
    assert.equal(none.choices.filter((choice) => choice.is_friend).length, 0);
    // Pity card: friends sort first (no weekly votes known) but stop at the cap; cross-school never.
    const crossPool = friendHeavyPool(6, 6, { crossSchool: true });
    const pity = selectPlayCard(crossPool, { viewerUserId: SELF, tuning: { pity_screen_chance: 1 }, history: [], random, friendsRules: rules });
    assert.equal(pity.choices.filter((choice) => choice.is_cross_school_friend).length, 0);
    const samePity = selectPlayCard(pool, { viewerUserId: SELF, tuning: { pity_screen_chance: 1 }, history: [], random, friendsRules: rules });
    assert.deepEqual(samePity.choices.map((choice) => choice.id), ["f0", "f1", "m0", "m1"]);
});

test("the last-resort fill passes the cap rather than deal a short card", () => {
    const pool = friendHeavyPool(5, 1);
    const pick = selectPlayCard(pool, { viewerUserId: SELF, tuning: { pity_screen_chance: 0 }, history: [], random: seeded(3), friendsRules: { ...RULES, roundRate: 0 } });
    assert.equal(pick.choices.length, 4);
    assert.equal(pick.choices.filter((choice) => choice.is_friend).length, 3);
});

// ---------------------------------------------------------------- Friends round

test("Friends round: four friends when the roll hits and enough friends are in the pool", () => {
    const pool = friendHeavyPool(8, 6);
    const pick = selectPlayCard(pool, { viewerUserId: SELF, history: [], random: seeded(2), friendsRules: { ...RULES, roundRate: 1 } });
    assert.equal(pick.isFriendsRound, true);
    assert.equal(pick.choices.length, 4);
    assert.ok(pick.choices.every((choice) => choice.is_friend));
    // Below roundMinFriends (8): never, and the roll is not even taken.
    const seven = friendHeavyPool(7, 6);
    for (let card = 0; card < 20; card += 1) {
        assert.equal(selectPlayCard(seven, { viewerUserId: SELF, history: [], random: seeded(card), friendsRules: { ...RULES, roundRate: 1 } }).isFriendsRound, false);
    }
    // A min below 4 still needs four friends (the config clamp, and max(min, count)).
    const four = friendHeavyPool(4, 6);
    assert.equal(selectPlayCard(four, { viewerUserId: SELF, history: [], random: seeded(1), friendsRules: { ...RULES, roundRate: 1, roundMinFriends: 4 } }).isFriendsRound, true);
    assert.equal(selectPlayCard(friendHeavyPool(3, 6), { viewerUserId: SELF, history: [], random: seeded(1), friendsRules: { ...RULES, roundRate: 1, roundMinFriends: 0 } }).isFriendsRound, false);
    // Rate 0: never.
    assert.equal(selectPlayCard(pool, { viewerUserId: SELF, history: [], random: seeded(2), friendsRules: { ...RULES, roundRate: 0 } }).isFriendsRound, false);
    // Rate 0.2 lands near a fifth of cards (seeded).
    const random = seeded(11);
    let rounds = 0;
    for (let card = 0; card < 2000; card += 1) {
        if (selectPlayCard(pool, { viewerUserId: SELF, tuning: { enable_recent_choice_cooldown: false }, history: [], random, friendsRules: RULES }).isFriendsRound) rounds += 1;
    }
    assert.ok(rounds > 330 && rounds < 470, `${rounds} of 2000`);
});

test("Friends round cooldown: only the last roundCooldown people shown are skipped", () => {
    const pool = friendHeavyPool(8, 6);
    const rules = { ...RULES, roundRate: 1 };
    // Five of the eight friends shown on recent cards: three left, a normal card.
    const recent = ["f0", "f1", "f2", "f3", "f4"];
    const normal = selectPlayCard(pool, { viewerUserId: SELF, history: [...recent], random: seeded(4), friendsRules: rules });
    assert.equal(normal.isFriendsRound, false);
    // With a cooldown of 2 only f3 and f4 are skipped: a Friends round without them.
    const round = selectPlayCard(pool, { viewerUserId: SELF, history: [...recent], random: seeded(4), friendsRules: { ...rules, roundCooldown: 2 } });
    assert.equal(round.isFriendsRound, true);
    assert.ok(round.choices.every((choice) => !["f3", "f4"].includes(choice.id)));
    // Cooldown 0, or the recent-choice cooldown off: nobody skipped.
    assert.equal(selectPlayCard(pool, { viewerUserId: SELF, history: [...recent], random: seeded(4), friendsRules: { ...rules, roundCooldown: 0 } }).isFriendsRound, true);
    assert.equal(selectPlayCard(pool, { viewerUserId: SELF, tuning: { enable_recent_choice_cooldown: false }, history: [...recent], random: seeded(4), friendsRules: rules }).isFriendsRound, true);
    // A Friends round is recorded in the cooldown history like any card.
    const history = [];
    const pick = selectPlayCard(pool, { viewerUserId: SELF, history, random: seeded(8), friendsRules: rules });
    assert.deepEqual(history, pick.choices.map((choice) => choice.id));
});

test("a Friends round needs four distinct names, else a normal card", () => {
    const classmates = Array.from({ length: 6 }, (_, index) => classmate(`m${index}`, `Mate${index}`));
    const friends = Array.from({ length: 8 }, (_, index) => friend(`f${index}`, index < 6 ? "Same" : `Pal${index}`));
    const pool = mergePlayFriends(buildChoicePool({ classmates, selfUserId: SELF }), friends, { selfUserId: SELF });
    const pick = selectPlayCard(pool, { viewerUserId: SELF, history: [], random: seeded(6), friendsRules: { ...RULES, roundRate: 1 } });
    assert.equal(pick.isFriendsRound, false);
});

test("the Friends tag shows on a dealt Friends round only", () => {
    assert.equal(showsFriendsTag({ friendsRound: true }, false), true);
    assert.equal(showsFriendsTag({ friendsRound: true }, true), false);
    assert.equal(showsFriendsTag({ friendsRound: false }, false), false);
    assert.equal(showsFriendsTag(undefined, false), false);
    assert.equal(COPY.friendsTag, "Friends");
    assert.equal(COPY.friendsTagAccessibility, "Friends round");
});

// ---------------------------------------------------------------- vote body

test("selected_source for every source, in iOS's order", () => {
    const boost = [{ boost_type: "global", remaining_uses: 1 }];
    assert.equal(voteSource({ user_id: "x", is_friend: true, is_cross_school_friend: true, visibility_boosts: boost }, SELF), "cross_school_friend");
    assert.equal(voteSource({ user_id: "x", is_friend: true, is_classmate: true, visibility_boosts: boost }, SELF), "friend");
    assert.equal(voteSource({ user_id: "x", is_classmate: true, visibility_boosts: boost }, SELF), "boost");
    assert.equal(voteSource({ user_id: "x", is_classmate: true, visibility_boosts: [{ boost_type: "targeted", remaining_uses: 1, target_user_id: SELF }] }, SELF), "boost");
    assert.equal(voteSource({ user_id: "x", is_classmate: true, visibility_boosts: [{ boost_type: "targeted", remaining_uses: 1, target_user_id: "someone-else" }] }, SELF), "classmate");
    assert.equal(voteSource({ user_id: "x", is_classmate: true, visibility_boosts: [{ boost_type: "global", remaining_uses: 0 }] }, SELF), "classmate");
    assert.equal(voteSource({ user_id: null, phone: hash(1), visibility_boosts: [] }, SELF), "non_member");
    assert.equal(voteSource({ user_id: "x", is_classmate: true, is_contact_matched_classmate: true }, SELF), "contact_classmate");
    assert.equal(voteSource({ user_id: "x", is_classmate: true }, SELF), "classmate");
    assert.equal(voteSource({ user_id: "x", is_classmate: false }, SELF), "contact");
});

test("vote fields follow /config's switch in both arms; off sends none", () => {
    const choice = { user_id: "m1", is_classmate: true };
    assert.deepEqual(voteFields({ play_friends_weighting_enabled: false }, choice, { viewerId: SELF, friendsRound: true }), {});
    assert.deepEqual(voteFields(null, choice, { viewerId: SELF }), {});
    assert.deepEqual(voteFields({ play_friends_weighting_enabled: true }, choice, { viewerId: SELF }), { selectedSource: "classmate", friendsRound: false });
    assert.deepEqual(voteFields({ play_friends_weighting_enabled: true }, { ...choice, is_friend: true }, { viewerId: SELF, friendsRound: true }), { selectedSource: "friend", friendsRound: true });
});

test("vote body: a friend voted for by account id, account_only only on friends at another school", () => {
    const pool = mergePlayFriends(buildChoicePool({ classmates: [classmate("m1", "Ana"), classmate("m2", "Ben")], selfUserId: SELF }),
        [friend("f1", "Jo"), crossFriend("x1", "Riley")], { selfUserId: SELF });
    const byId = Object.fromEntries(pool.map((choice) => [choice.id, choice]));
    const choices = [byId.m1, byId.m2, byId.f1, byId.x1];
    const cross = answerPayload({ questionId: 9, selected: byId.x1, choices, clientRequestId: "r1", ...voteFields({ play_friends_weighting_enabled: true }, byId.x1, { viewerId: SELF }) });
    assert.deepEqual(cross, {
        question_id: 9,
        selected_contact_name: "Riley Friend",
        presented_options: [
            { phone: "", name: "Ana Student", user_id: "m1" },
            { phone: "", name: "Ben Student", user_id: "m2" },
            { phone: "", name: "Jo Friend", user_id: "f1" },
            { phone: "", name: "Riley Friend", account_only: true, user_id: "x1" },
        ],
        is_nomination: false,
        selected_contact_user_id: "x1",
        client_request_id: "r1",
        selected_source: "cross_school_friend",
        friends_round: false,
    });
    const same = answerPayload({ questionId: 9, selected: byId.f1, choices, ...voteFields({ play_friends_weighting_enabled: true }, byId.f1, { viewerId: SELF, friendsRound: true }) });
    assert.equal(same.selected_source, "friend");
    assert.equal(same.friends_round, true);
    assert.equal(same.selected_contact_user_id, "f1");
    assert.equal("selected_contact_phone" in same, false);
    // A nomination carries account_only but never the Friends fields.
    const nomination = answerPayload({ questionId: 9, selected: byId.m1, choices, isNomination: true });
    assert.equal(nomination.presented_options[3].account_only, true);
    assert.equal("selected_source" in nomination || "friends_round" in nomination, false);
    // Switch off: the body is today's.
    const off = answerPayload({ questionId: 9, selected: byId.m1, choices: [byId.m1, byId.m2], ...voteFields({}, byId.m1, { viewerId: SELF }) });
    assert.deepEqual(Object.keys(off).sort(), ["is_nomination", "presented_options", "question_id", "selected_contact_name", "selected_contact_user_id"]);
});

// ---------------------------------------------------------------- read + cache

test("the read goes to GET /users/{id}/play/friends", async () => {
    const calls = [];
    await getPlayFriends(async (path, options) => { calls.push([path, options]); return {}; }, SELF);
    // The iPhone's whole budget for this read, retries included: 15 s x 2.
    assert.equal(PLAY_FRIENDS_READ_TIMEOUT_MS, 30_000);
    assert.deepEqual(calls, [[`/users/${SELF}/play/friends`, { timeoutMs: 30_000 }]]);
});

test("cache: 300 s per account; expiry, account change, switch off and failures as iOS", async () => {
    let clock = 1_000;
    let user = "u1";
    const reads = [];
    let fail = false;
    const cache = createPlayFriendsCache({
        read: async (id) => {
            reads.push(id);
            if (fail) throw Object.assign(new Error("down"), { status: 503 });
            return { enabled: true, arm: "friends", friends: [friend(`${id}-f`, "Pal")] };
        },
        currentUserId: () => user,
        now: () => clock,
    });
    await cache.refresh("u1", { enabled: true });
    assert.deepEqual(cache.friendsFor("u1").map((row) => row.user_id), ["u1-f"]);
    clock += PLAY_FRIENDS_REFRESH_MS - 1;
    await cache.refresh("u1", { enabled: true });
    assert.equal(reads.length, 1, "reused inside 300 s");
    clock += 1;
    fail = true;
    await cache.refresh("u1", { enabled: true });
    assert.equal(reads.length, 2, "read again at 300 s");
    assert.deepEqual(cache.friendsFor("u1").map((row) => row.user_id), ["u1-f"], "a failed read keeps the last list");
    fail = false;
    await cache.refresh("u1", { enabled: true });
    assert.equal(reads.length, 3, "a failed read leaves the list due for a re-read");
    // Never another account's list.
    assert.deepEqual(cache.friendsFor("u2"), []);
    user = "u2";
    fail = true;
    await cache.refresh("u2", { enabled: true });
    assert.deepEqual(cache.friendsFor("u1"), [], "another account starts over");
    assert.deepEqual(cache.friendsFor("u2"), []);
    // Switch off forgets.
    fail = false;
    await cache.refresh("u2", { enabled: true });
    assert.equal(cache.weightsFor("u2"), true);
    await cache.refresh("u2", { enabled: false });
    assert.equal(cache.weightsFor("u2"), false);
    // An answer that lands after sign-out (reset) is dropped.
    let release;
    const slow = createPlayFriendsCache({ read: () => new Promise((resolve) => { release = resolve; }), currentUserId: () => "u3", now: () => clock });
    const pending = slow.refresh("u3", { enabled: true });
    slow.reset();
    release({ enabled: true, arm: "friends", friends: [friend("late", "Late")] });
    await pending;
    assert.deepEqual(slow.friendsFor("u3"), []);
    // The control arm weights nobody.
    const control = createPlayFriendsCache({ read: async () => ({ enabled: true, arm: "control", friends: [] }), currentUserId: () => "u4", now: () => clock });
    await control.refresh("u4", { enabled: true });
    assert.equal(control.weightsFor("u4"), false);
});

test("one selected_source rule, in the startup shell; the module reuses it", () => {
    assert.equal(voteSource, playVoteSource);
    assert.equal(voteFields, playFriendsVoteFields);
});

test("presented options carry user_id for accounts on Valid only, as iOS decides it", () => {
    assert.deepEqual(presentedOption({ phone: hash(1), name: "Riley Stone", user_id: null, is_six7_user: false }), { phone: hash(1), name: "Riley Stone" });
    assert.deepEqual(presentedOption({ phone: hash(2), name: "Ana Brown", user_id: "u1", is_six7_user: true }), { phone: hash(2), name: "Ana Brown", user_id: "u1" });
    // A user id without is_six7_user is not sent (iOS: isSix7User ? userId : nil).
    assert.deepEqual(presentedOption({ phone: "", name: "Odd Row", user_id: "u9", is_six7_user: false }), { phone: "", name: "Odd Row" });
    assert.deepEqual(presentedOption({ phone: "", name: "Riley Friend", user_id: "x1", is_six7_user: true, is_cross_school_friend: true }), { phone: "", name: "Riley Friend", account_only: true, user_id: "x1" });
});
