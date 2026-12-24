import assert from "node:assert/strict";
import { test } from "node:test";
import {
    COPY, acceptCheckMessage, addCheckMessage, asksBeforeAdding, badgeText, cardName, checkTitle, classify,
    dailyLimitMessage, failureMessage, headerLabel, isSearching, looksLikeUsername, matchesQuery, mutualFriends,
    profileAction, profileLabel, profileTitle, quickAddCards, quickAddHidden, hideQuickAdd, quickAddLines,
    quickAddPlacement, reasonText, requestDetails, requestPreview, requestsLayout, rowPill, sourceContext,
    warningLines, friendsTitle, listFailureMessage,
} from "../../app/friends/model.js";
import * as API from "../../app/friends/api.js";
import { createFriendsStore } from "../../app/friends/store.js";
import { createFlows } from "../../app/friends/flows.js";

const apiError = (status, detail, extra = {}) => Object.assign(new Error(typeof detail === "string" ? detail : detail?.message || "x"), { name: "APIError", status, detail, ...extra });

// MARK: - Wording: one-page Friends, with Follow kept for public profiles

test("row pills follow FriendAddButton: Add, Requested / Following, Add back, Friends, Unavailable", () => {
    assert.deepEqual(rowPill({ relation: "none", name: "Maya Chen" }), { kind: "follow", label: "Add", ariaLabel: "Add Maya Chen", disabled: false, ariaValue: null });
    assert.equal(rowPill({ relation: "none", addPaused: true, name: "M" }).disabled, true);
    assert.equal(rowPill({ relation: "none", addPaused: true, name: "M" }).ariaValue, "Daily limit reached");
    assert.equal(rowPill({ relation: "requested" }).label, "Requested");
    assert.equal(rowPill({ relation: "requested", isPublic: true }).label, "Following");
    assert.deepEqual(rowPill({ relation: "added_you", name: "Ava" }), { kind: "follow_back", label: "Add back", ariaLabel: "Add back Ava" });
    assert.equal(rowPill({ relation: "added" }).kind, "none");
    assert.equal(rowPill({ relation: "added", showsFriendsLabel: true }).label, "Friends");
    assert.equal(rowPill({ relation: "none", canAdd: false }).label, "Unavailable");
    assert.equal(rowPill({ relation: null }).kind, "none");
    assert.equal(rowPill({ relation: "self" }).kind, "none");
});

test("the profile's action and words follow release/1.6072-2: Add, Add back, Requested, Friends", () => {
    const base = { resolved: true, canAdd: true, canAddPeople: true, friendsEnabled: true };
    assert.equal(profileAction({ ...base, relation: "none" }), "add");
    assert.equal(profileAction({ ...base, relation: "none", resolved: false }), "loading");
    assert.equal(profileAction({ ...base, relation: null, resolved: false }), "loading");
    assert.equal(profileAction({ ...base, relation: "requested" }), "requested");
    assert.equal(profileAction({ ...base, relation: "requested", isPublic: true }), "following");
    assert.equal(profileAction({ ...base, relation: "added_you" }), "accept");
    assert.equal(profileAction({ ...base, relation: "added" }), "friends");
    assert.equal(profileAction({ ...base, relation: "none", canAdd: false }), "unavailable");
    // Their block wins over every relation: Unblock in place of Add and Chat.
    for (const relation of ["none", "added", "requested", "added_you"]) assert.equal(profileAction({ ...base, relation, blockedByViewer: true }), "unblock");
    assert.equal(profileAction({ ...base, relation: "self", blockedByViewer: true }), "none");
    assert.equal(profileAction({ ...base, relation: "self" }), "none");
    // Under 13 with Friends on: Add and Add back still show (mayAnswer).
    assert.equal(profileAction({ ...base, relation: "none", canAddPeople: false }), "add");
    assert.equal(profileAction({ ...base, relation: "added_you", canAddPeople: false }), "accept");
    assert.equal(profileTitle("add"), "Add");
    assert.equal(profileTitle("add", { isPublic: true }), "Follow");
    assert.equal(profileTitle("accept"), "Add back");
    assert.equal(profileTitle("requested"), "Requested");
    assert.equal(profileTitle("following"), "Following");
    assert.equal(profileTitle("unavailable"), "Unavailable");
    assert.equal(profileLabel("add", "Eli Brooks"), "Add Eli Brooks");
    assert.equal(profileLabel("add", "Eli Brooks", { isPublic: true }), "Follow Eli Brooks");
    assert.equal(profileLabel("accept", "Ava Patel"), "Add back Ava Patel");
    assert.equal(COPY.add, "Add");
    assert.equal(COPY.addBack, "Add back");
    assert.equal(COPY.follow, "Follow");
    assert.equal(COPY.followBack, "Follow back");
});

test("the header button's label and badge (ChatsTopBar, capped at 99)", () => {
    assert.equal(headerLabel(0), "Add friends");
    assert.equal(headerLabel(3), "Add friends, 3 requests");
    assert.equal(badgeText(0), "");
    assert.equal(badgeText(7), "7");
    assert.equal(badgeText(120), "99+");
});

// MARK: - Safety lines (PeopleRequestWarning; the web can't check contacts)

test("request warnings: no connection outside school, then the adult / college line", () => {
    const stranger = { first_name: "Chris", connection: { known: false, known_outside_school: false, mutual_count: 0 }, requester_is_adult: true, requester_is_college: true };
    assert.deepEqual(warningLines(stranger), [
        "⚠️ Valid can't check your contacts, and you and Chris don't have friends in common. Only follow back if you know them in real life.",
        "They go to college. Are you sure you know them? Don't talk to strangers.",
    ]);
    assert.deepEqual(warningLines({ ...stranger, requester_is_college: false, connection: { known_outside_school: true } }), [
        "They're 18 or older. Are you sure you know them? Don't talk to strangers.",
    ]);
    // known_outside_school missing: `known` decides.
    assert.deepEqual(warningLines({ first_name: "A", connection: { known: true } }), []);
    assert.equal(warningLines({ first_name: "", connection: { known: false } })[0],
        "⚠️ Valid can't check your contacts, and you don't have friends in common. Only follow back if you know them in real life.");
    // No connection on the card: nothing known, nothing said.
    assert.deepEqual(warningLines({ first_name: "A" }), []);
    assert.equal(acceptCheckMessage(warningLines(stranger)),
        "Valid can't check your contacts, and you and Chris don't have friends in common. Only follow back if you know them in real life.\n\nThey go to college. Are you sure you know them? Don't talk to strangers.");
});

test("the Do you know check: title, message and when it asks", () => {
    assert.equal(checkTitle("Ben"), "Do you know Ben?");
    assert.equal(checkTitle(" "), "Do you know this person?");
    assert.equal(addCheckMessage("Ben"), "Valid can't check your contacts, and you and Ben don't have friends in common. Only follow people you know in real life.");
    assert.equal(asksBeforeAdding({ server: true }), true);
    assert.equal(asksBeforeAdding({ server: false, connection: { known_outside_school: false } }), false);
    assert.equal(asksBeforeAdding({ connection: { known_outside_school: false } }), true);
    assert.equal(asksBeforeAdding({ connection: { known: true } }), false);
    assert.equal(asksBeforeAdding({ readFailed: true }), true);
    assert.equal(asksBeforeAdding({}), false);
});

test("an adult requester's card draws minimal: first name, no detail lines", () => {
    const card = { first_name: "Chris", last_name: "Ng", name: "Chris Ng", username: "cng", school_name: "State U", requester_is_adult: true, connection: { mutual_count: 2 } };
    assert.equal(cardName(card), "Chris");
    assert.deepEqual(requestDetails(card), []);
    assert.deepEqual(requestDetails({ ...card, requester_is_adult: false, source: "group", source_chat_name: "Bio 101" }),
        ["From your group Bio 101", "@cng", "State U", "2 mutual friends"]);
});

test("request card lines: source, preview and held messages", () => {
    assert.equal(sourceContext({ source: "group" }), "From a group you're in");
    assert.equal(sourceContext({ source: "group", source_chat_name: " Bio " }), "From your group Bio");
    assert.equal(sourceContext({ source: "link" }), null);
    assert.equal(requestPreview({ latest_message_kind: "text", latest_message_body: "hi\nthere", messages_held: false }), "hi there");
    assert.equal(requestPreview({ latest_message_kind: "photo", messages_held: false }), "📷 Photo");
    assert.equal(requestPreview({ latest_message_kind: "story", latest_message_story_context: "reply" }), "Replied to your Story");
    assert.equal(requestPreview({ latest_message_kind: "text", latest_message_body: "x", messages_held: true }), null);
    assert.equal(requestPreview({ held: true, latest_message_kind: "text", latest_message_body: "x" }), null);
    // A server that counts and found none: nothing since asking.
    assert.equal(requestPreview({ request_message_count: 0, first_message_body: "old" }), null);
    assert.equal(requestPreview({ first_message_kind: "audio" }), "Sent a voice message");
});

test("suggestion reasons, mutual friends and Quick Add's two lines", () => {
    assert.equal(reasonText({ reason_label: " Your grade ", label: "Your grade · 2 mutual" }), "Your grade");
    assert.equal(reasonText({ reason: "mutual", label: "3 mutual friends", reason_label: null }), "");
    assert.equal(reasonText({ reason: "grade", label: "Your grade · 2 mutual", reason_label: null }), "Your grade");
    assert.equal(mutualFriends(0), null);
    assert.equal(mutualFriends(1), "1 mutual friend");
    assert.equal(mutualFriends(4), "4 mutual friends");
    assert.equal(friendsTitle(1), "Friends · 1");
    assert.equal(friendsTitle(23), "Friends · 23");
    assert.deepEqual(quickAddLines({ reason: "mutual", label: "3 mutual friends", reason_label: null, mutual_count: 3 }), ["3 mutual friends", " "]);
    assert.deepEqual(quickAddLines({ reason_label: "Your year", mutual_count: 2 }), ["Your year", "2 mutual friends"]);
    assert.deepEqual(quickAddLines({ reason_label: "Classmate", mutual_count: 0 }), ["Classmate", " "]);
});

// MARK: - Errors (AddPeopleModel+Errors)

test("every people refusal becomes iOS's words, never a code", () => {
    const say = (error, action = "add", options = {}) => failureMessage(error, { action, fallbackMessage: (e, fallback) => fallback, ...options });
    // A 404 on Add (AddPeopleModel.swift:717-724): silent for 13+, "Couldn't follow…" under 13 / can_add_people false.
    assert.equal(say(apiError(404, { code: "people_not_found", message: "We couldn't find that person." })), null);
    assert.equal(say(apiError(404, { code: "people_not_found" }), "add", { canAddPeople: false }), "Couldn't add them right now.");
    assert.equal(say(apiError(404, { code: "people_not_found" }), "lookup"), "No one with that username");
    assert.equal(say(apiError(403, { code: "people_adding_unavailable" })), "Adding people isn't available on your account");
    assert.equal(say(apiError(403, { code: "people_parent_session_read_only" })), "Adding people isn't available on your account");
    assert.equal(say(apiError(409, { code: "people_request_unavailable" }), "accept"), "This request can't be accepted right now.");
    assert.equal(say(apiError(429, { code: "people_rate_limited" })), "Too many tries. Wait a moment and try again.");
    assert.equal(say(apiError(429, { code: "people_too_many_requests" })), "You have a lot of pending adds. Cancel some before adding more.");
    assert.equal(say(apiError(503, { code: "people_unavailable" })), "Adding people isn't available right now. Try again soon.");
    assert.equal(say(apiError(404, { code: "friends_unavailable" }), "unfriend"), "Couldn't unfriend. Try again.");
    assert.equal(say(apiError(500, "boom"), "dismiss"), "Couldn't hide that. Try again.");
    assert.equal(say(apiError(500, "boom"), "cancel"), "Couldn't update that. Try again.");
    // Under 13, only a 404 says nothing was sent; anything else gets the action's words.
    assert.equal(say(apiError(400, "x"), "add", { canAddPeople: false }), "Couldn't update that. Try again.");
    // A server sentence (a suspended account, a parent's pause) goes through the app's userMessage.
    assert.equal(failureMessage(apiError(403, "Your parent paused your account."), { action: "add", fallbackMessage: (error) => error.message }), "Your parent paused your account.");
    assert.equal(classify(apiError(429, null)), "rateLimited");
    assert.equal(classify(apiError(409, null)), "requestUnavailable");
    assert.equal(classify(apiError(500, null)), "other");
});

test("the daily limit line says when it resets (today, tomorrow, or no time)", () => {
    const now = new Date(2026, 11, 16, 14, 0);
    assert.equal(dailyLimitMessage(null, now), "Daily add limit reached. Try again tomorrow.");
    assert.equal(dailyLimitMessage(new Date(2026, 11, 16, 15, 42).toISOString(), now, "en-US"), "Daily add limit reached — resets at 3:42 PM");
    assert.equal(dailyLimitMessage(new Date(2026, 11, 17, 9, 5).toISOString(), now, "en-US"), "Daily add limit reached — resets tomorrow at 9:05 AM");
    const error = apiError(429, { code: "people_daily_limit", resets_at: new Date(2026, 11, 16, 15, 42).toISOString(), limit: 100 });
    assert.equal(failureMessage(error, { now, locale: "en-US" }), "Daily add limit reached — resets at 3:42 PM");
});

// MARK: - Search and Quick Add rules

test("search: usernames, matching and the requests layout", () => {
    assert.equal(looksLikeUsername("@Lena.O"), true);
    assert.equal(looksLikeUsername("ab"), false);
    assert.equal(looksLikeUsername("a..b"), false);
    assert.equal(looksLikeUsername(".abc"), false);
    assert.equal(looksLikeUsername("maya chen"), false);
    assert.equal(isSearching("  @ "), false);
    assert.equal(isSearching("ma"), true);
    assert.equal(matchesQuery({ first_name: "Maya", last_name: "Chen", username: "maya_c" }, "@MAYA"), true);
    assert.equal(matchesQuery({ first_name: "Maya", last_name: "Chen" }, "noah"), false);
    assert.deepEqual(requestsLayout(0, false), { shown: 0, seeAll: null });
    assert.deepEqual(requestsLayout(3, false), { shown: 3, seeAll: null });
    assert.deepEqual(requestsLayout(7, false), { shown: 3, seeAll: 7 });
    assert.deepEqual(requestsLayout(7, true), { shown: 7, seeAll: null });
    assert.equal(COPY.usernameNotFound("zed"), "No one found for @zed. They may only let people who know them find them by username. Ask them to add you instead.");
    assert.equal(COPY.noFriendsMatch(" zz "), "No friends match “zz”.");
});

test("Quick Add: 10 of the pool, never someone asked or a friend, hidden a week, placed like iOS", () => {
    const pool = Array.from({ length: 20 }, (_, index) => ({ user_id: `p${index}` }));
    const relations = { p0: "requested", p1: "added", p2: "added_you" };
    const cards = quickAddCards(pool, (id) => relations[id] || "none");
    assert.equal(cards.length, 10);
    assert.equal(cards[0].user_id, "p2");
    const storage = new Map();
    const store = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
    const now = Date.UTC(2026, 11, 16);
    assert.equal(quickAddHidden(store, "U1", now), false);
    hideQuickAdd(store, "U1", now);
    assert.equal(quickAddHidden(store, "u1", now + 6 * 86_400_000), true);
    assert.equal(quickAddHidden(store, "u1", now + 7 * 86_400_000 + 1), false);
    assert.equal(quickAddHidden(store, "other", now), false);
    assert.equal(quickAddPlacement(2), "top");
    assert.equal(quickAddPlacement(3), "below");
});

// MARK: - Requests: paths and bodies

function recorder(answers = {}) {
    const calls = [];
    const request = async (path, options = {}) => {
        calls.push({ path, method: options.method || "GET", body: options.body ? JSON.parse(options.body) : null });
        const key = `${options.method || "GET"} ${path.split("?")[0]}`;
        const answer = answers[key];
        if (answer instanceof Error) throw answer;
        return typeof answer === "function" ? answer(path, options) : answer ?? null;
    };
    return { calls, request };
}

test("api.js sends the server's paths and bodies", async () => {
    const { calls, request } = recorder();
    await API.getRequests(request, "u1");
    await API.getFriends(request, "u1", { limit: 500, cursor: "c 2" });
    await API.getSuggestions(request, "u1");
    await API.getAddQuota(request, "u1");
    await API.lookupUsername(request, "u1", "@Lena.O");
    await API.sendRequest(request, "u1", "p2");
    await API.cancelRequest(request, "u1", "p2");
    await API.acceptRequest(request, "u1", "p3");
    await API.ignoreRequest(request, "u1", "p3");
    await API.removeFriend(request, "u1", "p4");
    await API.removeLink(request, "u1", "p4");
    await API.dismissSuggestion(request, "u1", "p5");
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    assert.deepEqual(calls.map(({ method, path }) => `${method} ${path}`), [
        "GET /users/u1/people/requests",
        "GET /users/u1/friends?limit=500&cursor=c+2",
        "GET /users/u1/friends/suggestions",
        "GET /users/u1/people/add-quota",
        "GET /users/u1/people/lookup?username=Lena.O",
        "POST /users/u1/people/requests",
        "DELETE /users/u1/people/requests/p2",
        `POST /users/u1/people/requests/p3/accept?timezone=${encodeURIComponent(tz).replace(/%20/g, "+")}`,
        "POST /users/u1/people/requests/p3/ignore",
        "DELETE /users/u1/friends/p4",
        "DELETE /users/u1/people/links/p4",
        "POST /users/u1/friends/suggestions/p5/dismiss",
    ]);
    assert.deepEqual(calls[5].body, { user_id: "p2", timezone: tz });
});

// MARK: - The store: optimistic changes and their rollbacks

function storeWith(answers) {
    const { calls, request } = recorder(answers);
    const store = createFriendsStore({ request, getUserId: () => "u1", userMessage: (error, fallback) => fallback });
    return { store, calls };
}

const requestsAnswer = {
    can_add_people: true,
    incoming: [{ user_id: "a", first_name: "Ava", connection: { known_outside_school: true } }],
    outgoing: [{ user_id: "e", first_name: "Eli", is_public: false }],
};

test("relations come from the lists, then a lookup; unknown is never guessed", async () => {
    const { store } = storeWith({
        "GET /users/u1/people/requests": requestsAnswer,
        "GET /users/u1/friends": { friends: [{ user_id: "n", first_name: "Noah", chat_id: "chat-n" }], total: 1, next_cursor: null },
        "GET /users/u1/people/lookup": { user_id: "z", relation: "none", can_add: true, asks_before_adding: true },
    });
    assert.equal(store.relation("x"), null);
    assert.equal(store.isResolved("x"), false);
    await store.loadRequests({ force: true });
    await store.loadFriends();
    assert.equal(store.relation("a"), "added_you");
    assert.equal(store.relation("e"), "requested");
    assert.equal(store.relation("n"), "added");
    assert.equal(store.relation("u1"), "self");
    assert.equal(store.relation("x"), null);
    assert.equal(store.isResolved("x"), true); // every list loaded, none names them
    assert.equal(store.chatId("n"), "chat-n");
    await store.lookup("zed", { personId: "z" });
    assert.equal(store.relation("z"), "none");
    assert.equal(store.asksBefore({ user_id: "z" }), true);
});

test("Add goes Requested at once; a refusal rolls back with iOS's words and notes the daily limit", async () => {
    const resets = new Date(Date.now() + 3_600_000).toISOString();
    const { store, calls } = storeWith({
        "GET /users/u1/people/requests": requestsAnswer,
        "POST /users/u1/people/requests": (path, options) => {
            const body = JSON.parse(options.body);
            if (body.user_id === "limit") throw apiError(429, { code: "people_daily_limit", resets_at: resets });
            return { relation: "requested", relationship: "requested", chat_id: null };
        },
    });
    await store.loadRequests({ force: true });
    const pending = store.add({ user_id: "p", first_name: "Pat" });
    assert.equal(store.relation("p"), "requested");
    assert.equal(store.isBusy("p"), true);
    assert.deepEqual(await pending, { ok: true, relation: "requested", outcome: { relation: "requested", relationship: "requested", chat_id: null } });
    assert.equal(store.outgoing()[0].user_id, "p");
    const refused = await store.add({ user_id: "limit", first_name: "L" });
    assert.equal(refused.ok, false);
    assert.match(refused.message, /^Daily add limit reached — resets /);
    assert.equal(store.relation("limit"), "none");
    assert.ok(store.addLimitMessage());
    // While the cap holds nothing is sent.
    const before = calls.length;
    const paused = await store.add({ user_id: "q", first_name: "Q" });
    assert.equal(paused.ok, false);
    assert.equal(calls.length, before);
});

test("Follow back makes a friend at once; a vanished request just leaves", async () => {
    const { store } = storeWith({
        "GET /users/u1/people/requests": requestsAnswer,
        "GET /users/u1/friends": { friends: [], total: 0, next_cursor: null },
        "POST /users/u1/people/requests/a/accept": { relation: "added", chat_id: "chat-a" },
    });
    await store.loadRequests({ force: true });
    await store.loadFriends();
    assert.deepEqual(await store.accept(requestsAnswer.incoming[0]), { ok: true });
    assert.equal(store.incoming().length, 0);
    assert.equal(store.friendItems()[0].user_id, "a");
    assert.equal(store.state.friends.total, 1);
    assert.equal(store.chatId("a"), "chat-a");
    assert.equal(store.relation("a"), "added");
    const { store: gone } = storeWith({
        "GET /users/u1/people/requests": requestsAnswer,
        "POST /users/u1/people/requests/a/accept": apiError(404, { code: "people_not_found" }),
    });
    await gone.loadRequests({ force: true });
    assert.deepEqual(await gone.accept(requestsAnswer.incoming[0]), { ok: true, gone: true });
    assert.equal(gone.relation("a"), "none");
});

test("Remove, Cancel, Unfriend and Hide roll back when the server refuses", async () => {
    const boom = apiError(500, "Internal");
    const { store } = storeWith({
        "GET /users/u1/people/requests": requestsAnswer,
        "GET /users/u1/friends": { friends: [{ user_id: "n" }], total: 1, next_cursor: null },
        "GET /users/u1/friends/suggestions": { enabled: true, suggestions: [{ user_id: "s" }] },
        "POST /users/u1/people/requests/a/ignore": boom,
        "DELETE /users/u1/people/requests/e": boom,
        "DELETE /users/u1/friends/n": boom,
        "POST /users/u1/friends/suggestions/s/dismiss": boom,
    });
    await store.loadRequests({ force: true });
    await store.loadFriends();
    await store.loadSuggestions();
    const ignored = await store.ignore({ user_id: "a" });
    assert.equal(ignored.message, "Couldn't update that. Try again.");
    assert.equal(store.relation("a"), "added_you");
    const cancelled = await store.cancel({ user_id: "e" });
    assert.equal(cancelled.ok, false);
    assert.equal(store.relation("e"), "requested");
    const unfriended = await store.unfriend({ user_id: "n" });
    assert.equal(unfriended.message, "Couldn't unfriend. Try again.");
    assert.equal(store.relation("n"), "added");
    assert.equal(store.state.friends.total, 1);
    const hidden = await store.dismiss({ user_id: "s" });
    assert.equal(hidden.message, "Couldn't hide that. Try again.");
    assert.equal(store.state.suggestions.items.length, 1);
});

test("the request count coalesces to one read a minute unless forced; a new account starts clean", async () => {
    let user = "u1";
    const { calls, request } = recorder({ "GET /users/u1/people/requests": requestsAnswer, "GET /users/u2/people/requests": { can_add_people: false, incoming: [], outgoing: [] } });
    const store = createFriendsStore({ request, getUserId: () => user, userMessage: (e, f) => f });
    await store.loadRequests();
    await store.loadRequests();
    assert.equal(calls.length, 1);
    await store.loadRequests({ force: true });
    assert.equal(calls.length, 2);
    user = "u2";
    assert.equal(store.incoming().length, 1); // not read yet for u2
    await store.loadRequests();
    assert.equal(store.incoming().length, 0);
    assert.equal(store.canAddPeople(), false);
    // Under 13: no lookup is sent.
    assert.equal(await store.lookup("someone"), null);
    assert.equal(calls.filter((call) => call.path.includes("lookup")).length, 0);
});

// MARK: - Review fixes (web PR #64)

test("Suggested and Quick Add say Couldn't add them right now. when an Add didn't go; a cancelled check says nothing", () => {
    assert.equal(listFailureMessage({ ok: false, message: null }), "Couldn't add them right now.");
    assert.equal(listFailureMessage({ ok: false, message: "Too many tries. Wait a moment and try again." }), "Too many tries. Wait a moment and try again.");
    assert.equal(listFailureMessage({ ok: false, cancelled: true }), null);
    assert.equal(listFailureMessage({ ok: true }), null);
});

test("a 404 username lookup leaves the card unread, so Add asks Do you know first", async () => {
    const { store } = storeWith({
        "GET /users/u1/people/requests": requestsAnswer,
        "GET /users/u1/people/lookup": apiError(404, { code: "people_not_found" }),
    });
    await store.loadRequests({ force: true });
    await assert.rejects(store.lookup("kai.t", { personId: "k" }));
    assert.equal(store.asksBefore({ user_id: "k" }), true);
});

test("a lookup that names someone else is never filed under this profile", async () => {
    const { store } = storeWith({
        "GET /users/u1/people/requests": requestsAnswer,
        "GET /users/u1/people/lookup": { user_id: "other", relation: "added", chat_id: "chat-other", can_add: true },
    });
    await store.loadRequests({ force: true });
    await store.lookup("renamed", { personId: "p" });
    assert.equal(store.relation("p"), null);
    assert.equal(store.chatId("p"), null);
    assert.equal(store.relation("other"), "added");
    assert.equal(store.chatId("other"), "chat-other");
    // Unread: Add asks first.
    assert.equal(store.asksBefore({ user_id: "p" }), true);
});

test("an adult's request missing from the list still warns, from the lookup card's own flags", async () => {
    const { store } = storeWith({
        "GET /users/u1/people/requests": { can_add_people: true, incoming: [], outgoing: [] },
        "GET /users/u1/people/lookup": { user_id: "m", first_name: "Max", relation: "added_you", requester_is_adult: true, requester_is_college: false, connection: { known_outside_school: true } },
    });
    await store.loadRequests({ force: true });
    const card = await store.lookup("max_k", { personId: "m" });
    assert.equal(store.relation("m"), "added_you");
    assert.deepEqual(warningLines(card), ["They're 18 or older. Are you sure you know them? Don't talk to strangers."]);
    assert.deepEqual(warningLines({ ...card, requester_is_college: true }), ["They go to college. Are you sure you know them? Don't talk to strangers."]);
});

test("the row menu with the safety module unavailable (offline): no throw, nothing done", async () => {
    // app.js passes safetyFlows(), which shows its offline toast and answers null.
    const { store } = storeWith({});
    const flows = createFlows({ store, getAPI: () => ({}), getUserId: () => "u1", safety: async () => null, getConfig: () => ({}), userMessage: (e, f) => f });
    assert.deepEqual(await flows.personMenu({ user_id: "n", first_name: "Noah" }), { ok: false, cancelled: true });
});

test("a person blocked here stays out of search for the session", async () => {
    const { store } = storeWith({});
    store.forget("Noah-1");
    assert.equal(store.isForgotten("noah-1"), true);
    assert.equal(store.isForgotten("other"), false);
});

test("a late Friends continuation never restores a blocked person or loops a cursor", async () => {
    let finish;
    const { store } = storeWith({
        "GET /users/u1/friends": path => path.includes("cursor=")
            ? new Promise(resolve => { finish = resolve; })
            : { friends: [{ user_id: "one" }], total: 3, next_cursor: "next" },
    });
    await store.loadFriends();
    const loading = store.loadMoreFriends();
    store.forget("Two");
    finish({ friends: [{ user_id: "two" }, { user_id: "three" }, { user_id: "THREE" }], total: 3, next_cursor: "next" });
    await loading;
    assert.deepEqual(store.friendItems().map(p => p.user_id), ["one", "three"]);
    assert.equal(store.state.friends.nextCursor, null);
});

test("a failed unfriend restores just that friend, keeping later pages, blocks and removals", async () => {
    const removal = Promise.withResolvers();
    const { store } = storeWith({
        "GET /users/u1/friends": path => path.includes("cursor=")
            ? { friends: [{ user_id: "later" }], total: 5, next_cursor: null }
            : { friends: ["before", "target", "blocked", "removed"].map(user_id => ({ user_id })), total: 5, next_cursor: "next" },
        "DELETE /users/u1/friends/target": () => removal.promise,
    });
    await store.loadFriends();
    const pending = store.unfriend({ user_id: "target" });
    await store.loadMoreFriends();
    store.forget("BLOCKED");
    assert.equal((await store.unfriend({ user_id: "removed" })).ok, true);
    removal.reject(apiError(503, "offline"));
    assert.equal((await pending).ok, false);
    assert.deepEqual(store.friendItems().map(p => p.user_id), ["before", "target", "later"]);
    assert.equal(store.state.friends.total, 3);
    assert.equal(store.state.friends.nextCursor, null);
});

test("a failed dismissal leaves later hides and blocks intact in suggestions and Quick Add", async () => {
    const dismissal = Promise.withResolvers();
    const { store } = storeWith({
        "GET /users/u1/friends/suggestions": { enabled: true, suggestions: ["blocked", "target", "hidden", "last"].map(user_id => ({ user_id })) },
        "POST /users/u1/friends/suggestions/target/dismiss": () => dismissal.promise,
    });
    await store.loadQuickAdd();
    const pending = store.dismiss({ user_id: "target" });
    store.forget("BLOCKED");
    assert.equal((await store.dismiss({ user_id: "hidden" })).ok, true);
    dismissal.reject(apiError(503, "offline"));
    assert.equal((await pending).ok, false);
    for (const items of [store.state.suggestions.items, store.state.quickAddPool]) {
        assert.deepEqual(items.map(p => p.user_id), ["target", "last"]);
    }
});

test("failed actions never restore a target blocked while the write was pending", async () => {
    const failure = Promise.withResolvers();
    const { store } = storeWith({
        "GET /users/u1/friends": { friends: [{ user_id: "friend" }], total: 1 },
        "GET /users/u1/friends/suggestions": { enabled: true, suggestions: [{ user_id: "suggestion" }] },
        "DELETE /users/u1/friends/friend": () => failure.promise,
        "POST /users/u1/friends/suggestions/suggestion/dismiss": () => failure.promise,
    });
    await store.loadFriends();
    await store.loadQuickAdd();
    const pending = [store.unfriend({ user_id: "friend" }), store.dismiss({ user_id: "suggestion" })];
    store.forget("FRIEND");
    store.forget("SUGGESTION");
    failure.reject(apiError(503, "offline"));
    await Promise.all(pending);
    assert.deepEqual(store.friendItems(), []);
    assert.equal(store.state.friends.total, 0);
    assert.deepEqual(store.state.suggestions.items, []);
    assert.deepEqual(store.state.quickAddPool, []);
});

test("filtering malformed outgoing rows does not mark the group add graph complete", async () => {
    const { store } = storeWith({
        "GET /users/u1/people/requests": { outgoing: [{}], incoming: [] },
        "GET /users/u1/friends": { friends: [], total: 0 },
    });
    assert.equal(await store.groupKnown(), null);
});

test("new first pages take precedence over failed actions on the previous lists", async () => {
    const failure = Promise.withResolvers();
    let refreshed = false;
    const { store } = storeWith({
        "GET /users/u1/friends": () => ({ friends: [{ user_id: refreshed ? "new" : "old" }], total: 1 }),
        "GET /users/u1/friends/suggestions": () => ({ enabled: true, suggestions: [{ user_id: refreshed ? "next" : "prior" }] }),
        "DELETE /users/u1/friends/old": () => failure.promise,
        "POST /users/u1/friends/suggestions/prior/dismiss": () => failure.promise,
    });
    await store.loadFriends();
    await store.loadQuickAdd();
    const pending = [store.unfriend({ user_id: "old" }), store.dismiss({ user_id: "prior" })];
    refreshed = true;
    await store.loadFriends();
    await store.loadQuickAdd({ force: true });
    failure.reject(apiError(503, "offline"));
    await Promise.all(pending);
    assert.deepEqual(store.friendItems(), [{ user_id: "new" }]);
    assert.deepEqual(store.state.suggestions.items, [{ user_id: "next" }]);
    assert.deepEqual(store.state.quickAddPool, [{ user_id: "next" }]);
});
