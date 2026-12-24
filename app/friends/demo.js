// Friends and Add: the localhost demo's fixture router (never in production).
// It answers the same paths as the server with the server's shapes
// (app/models/people_schemas.py), keeps state across calls (Add → Requested,
// Follow back → a friend with a chat) and refuses with the server's codes.
//
// States, by URL parameter (with /app/?demo=1&signin=1&recap=off):
//   (none)               2 incoming requests (Chris: an adult college student
//                        the viewer doesn't know, with the warning; Ava: from
//                        the group "Bio 101" with a message), 4 friends (Maya
//                        without a chat), 2 sent requests (Eli, Jordan), 8
//                        suggestions across the reasons (Ben asks "Do you
//                        know…"), lookups: @lena.o and every person's
//                        username hit, @dana_f is someone the viewer blocked
//                        (can_add false), anything else is 404
//   friends=empty        no requests, friends, sent requests or suggestions
//   friends=nosuggest    suggestions off on the server (no Suggested chip)
//   friends=many         7 incoming requests ("See all 7")
//   friends=limit        today's adds used up: add-quota 0 and a 429
//                        people_daily_limit (resets in 3 hours) on Add
//   friends=ratelimited  Add answers 429 people_rate_limited
//   friends=under13      can_add_people false (under 13, or a parent's switch):
//                        no lookup or quota (403), Add outside reach is 404
//   friends=off          /config friends_enabled off (read in index.js)
//   friends=fail         the first friends read fails (503), Try again answers
//   friends=paged        12 friends, 5 a page (the list's next pages)
//   friends=adultlookup  @max_k (18+) and @cole_u (college) asked the viewer but
//                        are not in the incoming list: only their lookup says so
// The Wave toast (wave.js): an Add answers Requested with the request's room
// and request_messages on_accept, except for someone held (person-omar: no
// room, so no toast; person-ben: a held pair, "Requested" without Wave).
//   wave=fail            the first 👋 fails (503); the retry sends
// Add me links (add-link/, by URL parameter addlink=):
//   (none)               the viewer's link is on (@demo_user); a link opened
//                        resolves any username the lookup finds, else 404
//                        add_link_not_found
//   addlink=off          the viewer's link is off (Share turns it on)
//   addlink=unavailable  no link for this account (available false) and
//                        resolve answers 403 people_adding_unavailable
//   addlink=fail         the first resolve fails (503); Try again answers
//   addlink=ratelimited  resolve answers 429 people_rate_limited
// Followers | Following | Friends (follows=):
//   (none)               a private account: Followers are its friends; it
//                        follows no public account
//   follows=public       posts to Everyone: Followers = friends + adds
//                        waiting + 3 fan adds (Tess, Nina, Leo; 2 a page);
//                        it follows one public account (Zoe)
//   follows=old          an older server: /people/followers and /following 404
// "People you know on Valid" after sign-up: nobody, unless mutuals=<ids>
// lists them (mutuals=person-lena,person-sam).
// Always: @kai.t's lookup and Add answer 404 (found only by people who know
// him, out of reach), and his card has no school.

import { BLOCK_CHANGE_EVENT } from "../api.js";
import { demoError } from "../feature-request.js";

const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const connection = (overrides = {}) => ({ known: true, known_outside_school: true, in_contacts: false, same_school: true, mutual_count: 0, ...overrides });

const OTHER_SCHOOL = "Lincoln High School";
const SCHOOL = "Westview High School";

/** People who are not DemoAPI classmates (other schools, contacts). */
const OUTSIDERS = [
    { user_id: "person-chris", first_name: "Chris", last_name: "", username: null, school_name: null, grade: null, profile_picture_url: "../assets/app/lock.webp" },
    { user_id: "person-jordan", first_name: "Jordan", last_name: "Reyes", username: "jordan_r", school_name: OTHER_SCHOOL, grade: "Junior", profile_picture_url: "../assets/app/aura.webp" },
    { user_id: "person-lena", first_name: "Lena", last_name: "Ortiz", username: "lena.o", school_name: OTHER_SCHOOL, grade: "Senior", profile_picture_url: "../assets/app/pencil-clipboard.webp" },
    { user_id: "person-omar", first_name: "Omar", last_name: "Haddad", username: "omarh", school_name: null, grade: null, profile_picture_url: null },
    { user_id: "person-priya", first_name: "Priya", last_name: "Nair", username: "priya_n", school_name: SCHOOL, grade: "Junior", profile_picture_url: "../assets/AppIconV2.png" },
    { user_id: "person-ben", first_name: "Ben", last_name: "Carter", username: "benc", school_name: SCHOOL, grade: "Sophomore", profile_picture_url: null },
    { user_id: "person-zoe", first_name: "Zoe", last_name: "Martin", username: "zoem", school_name: OTHER_SCHOOL, grade: "Senior", profile_picture_url: "../assets/app/anonymous.webp" },
    { user_id: "person-kai", first_name: "Kai", last_name: "Turner", username: "kai.t", school_name: null, grade: null, profile_picture_url: null },
    { user_id: "person-iris", first_name: "Iris", last_name: "Chen", username: "irisc", school_name: SCHOOL, grade: "Senior", profile_picture_url: "../assets/valid_logo.png" },
    { user_id: "person-dana", first_name: "Dana", last_name: "Fox", username: "dana_f", school_name: null, grade: null, profile_picture_url: null },
    { user_id: "person-sam", first_name: "Sam", last_name: "Lopez", username: "saml", school_name: SCHOOL, grade: "Junior", profile_picture_url: null },
    { user_id: "person-tess", first_name: "Tess", last_name: "Wu", username: "tessw", school_name: SCHOOL, grade: "Freshman", profile_picture_url: null },
    { user_id: "person-nina", first_name: "Nina", last_name: "Ali", username: "ninaa", school_name: OTHER_SCHOOL, grade: "Senior", profile_picture_url: null },
    { user_id: "person-leo", first_name: "Leo", last_name: "Grant", username: "leog", school_name: SCHOOL, grade: "Junior", profile_picture_url: null },
    { user_id: "person-max", first_name: "Max", last_name: "Kerr", username: "max_k", school_name: null, grade: null, profile_picture_url: null },
    { user_id: "person-cole", first_name: "Cole", last_name: "Underwood", username: "cole_u", school_name: null, grade: null, profile_picture_url: null },
    { user_id: "person-ivy", first_name: "Ivy", last_name: "Stone", username: "ivys", school_name: OTHER_SCHOOL, grade: "Sophomore", profile_picture_url: null },
];

export function createDemo(api) {
    const params = new URLSearchParams(location.search);
    const mode = params.get("friends") || "default";
    const linkMode = params.get("addlink") || "default";
    const followsMode = params.get("follows") || "default";
    const viewerId = () => api.user?.id || "demo-user";
    const people = new Map();
    for (const classmate of api.classmates || []) people.set(classmate.user_id, { ...classmate, school_name: classmate.school_name || SCHOOL });
    for (const person of OUTSIDERS) people.set(person.user_id, { ...person });
    const personCard = (id) => {
        const person = people.get(id);
        if (!person) return null;
        return {
            user_id: person.user_id, name: [person.first_name, person.last_name].filter(Boolean).join(" "),
            first_name: person.first_name, last_name: person.last_name || "", username: person.username || null,
            profile_picture_url: person.profile_picture_url || null,
            school_id: person.school_name ? 1 : null, school_name: person.school_name || null, grade: person.grade || null,
            major: null, major_area: null, major_label: null, major_emoji: null, school_email_verified: false,
        };
    };

    // MARK: - State

    const state = {
        canAddPeople: mode !== "under13",
        incoming: new Map(), // id → extra request fields
        outgoing: new Map(),
        friends: new Map(), // id → { chat_id, since, source }
        suggestions: [],
        dismissed: new Set(),
        blocked: new Set(["person-dana"]),
        // Asked the viewer, but left out of GET /people/requests (a fan add,
        // a list over 200, or one read before it came): only the lookup says so.
        unlisted: new Map(mode === "adultlookup" ? [
            ["person-max", { requester_is_adult: true, requester_is_college: false, connection: connection({ known: false, known_outside_school: false, same_school: false }) }],
            ["person-cole", { requester_is_adult: true, requester_is_college: true, connection: connection({ known: false, known_outside_school: true, same_school: false }) }],
        ] : []),
        // "Find me by username: people who know me" and out of reach: lookup and Add both 404.
        hiddenFromLookup: new Set(["person-kai"]),
        failuresLeft: mode === "fail" ? 1 : 0,
        waveFailuresLeft: params.get("wave") === "fail" ? 1 : 0,
        // A public account's fan adds (follows=public), newest first, and the public accounts it follows.
        fans: new Map(followsMode === "public" ? [
            ["person-tess", { requested_at: minutesAgo(10), source: "video", connection: connection({ known: false, same_school: true, mutual_count: 0 }) }],
            ["person-nina", { requested_at: minutesAgo(20), source: "link", connection: connection({ known: false, same_school: false, in_contacts: true, mutual_count: 2 }) }],
            ["person-leo", { requested_at: minutesAgo(30), source: null, connection: connection({ known: false, same_school: false, mutual_count: 0 }) }],
        ] : []),
        publicFollowing: new Set(followsMode === "public" ? ["person-zoe"] : []),
        // Tests set this: the next N later fan pages fail (503).
        fansPageFailures: 0,
        // Add me links: the viewer's own link (on unless addlink=off).
        linkEnabled: linkMode !== "off",
        linkReads: 0,
        linkFailuresLeft: linkMode === "fail" ? 1 : 0,
        // Every request ({ method, path, body }): tests read window.__validFriendsDemo.requests.
        requests: [],
    };
    globalThis.window && (window.__validFriendsDemo = state);

    if (mode !== "empty") {
        state.incoming.set("person-chris", {
            requester_is_adult: true, requester_is_college: true, requested_at: minutesAgo(40),
            connection: connection({ known: false, known_outside_school: false, same_school: false }),
            latest_message_kind: null, request_message_count: 0, messages_held: true, held: true, source: null,
        });
        state.incoming.set("classmate-3", {
            requested_at: minutesAgo(5), source: "group", source_chat_name: "Bio 101",
            connection: connection({ mutual_count: 2 }),
            latest_message_kind: "text", latest_message_body: "hey it's ava from bio 👋", latest_message_at: minutesAgo(5),
            request_message_count: 1, messages_held: false, chat_id: "chat-wave",
        });
        if (mode === "many") {
            ["person-sam", "person-tess", "person-nina", "person-leo", "person-ivy"].forEach((id, index) => {
                state.incoming.set(id, { requested_at: minutesAgo(60 * (index + 2)), connection: connection({ mutual_count: index }), request_message_count: 0, messages_held: false });
            });
        }
        state.friends.set("classmate-2", { chat_id: "chat-noah", since: minutesAgo(20_000), source: "contacts" });
        state.friends.set("classmate-6", { chat_id: "chat-mateo", since: minutesAgo(30_000), source: "chat" });
        state.friends.set("classmate-1", { chat_id: null, since: minutesAgo(40_000), source: "request" });
        state.friends.set("classmate-5", { chat_id: null, since: minutesAgo(50_000), source: "request" });
        if (mode === "paged") {
            ["person-sam", "person-tess", "person-nina", "person-leo", "person-ivy", "person-omar", "person-priya", "person-iris"]
                .forEach((id, index) => state.friends.set(id, { chat_id: null, since: minutesAgo(60_000 + index * 100), source: "request" }));
        }
        state.outgoing.set("classmate-4", { requested_at: minutesAgo(90), is_public: false });
        state.outgoing.set("person-jordan", { requested_at: minutesAgo(300), is_public: false });
        state.suggestions = [
            { id: "person-lena", reason: "contacts", label: "In your contacts", reason_label: "In your contacts", mutual_count: 0, known_outside_school: true, asks_before_adding: false },
            { id: "person-omar", reason: "has_number", label: "May know you", reason_label: "May know you", mutual_count: 0, known_outside_school: true, asks_before_adding: false },
            { id: "person-priya", reason: "grade", label: "Your grade · 2 mutual", reason_label: "Your grade", mutual_count: 2, known_outside_school: true, asks_before_adding: false },
            { id: "person-ben", reason: "classmate", label: "Classmate", reason_label: "Classmate", mutual_count: 0, known_outside_school: false, asks_before_adding: true },
            { id: "person-zoe", reason: "mutual", label: "3 mutual friends", reason_label: null, mutual_count: 3, known_outside_school: true, asks_before_adding: false },
            { id: "person-kai", reason: "may_know", label: "May know you", reason_label: "May know you", mutual_count: 1, known_outside_school: true, asks_before_adding: false },
            { id: "person-iris", reason: "major", label: "Your major", reason_label: "Your major", mutual_count: 0, known_outside_school: true, asks_before_adding: false },
            { id: "person-sam", reason: "classmate", label: "Classmate · 1 mutual", reason_label: "Classmate", mutual_count: 1, known_outside_school: true, asks_before_adding: false },
        ];
        if (mode === "paged") state.suggestions = state.suggestions.filter((item) => !state.friends.has(item.id));
    }

    // Profiles for people who are not DemoAPI classmates, and the block flags
    // the server adds to someone else's profile (profiles.py).
    // Looked up at call time, so a test's later patch of DemoAPI.prototype.getProfile still applies.
    const originalGetProfile = (userId) => Object.getPrototypeOf(api).getProfile.call(api, userId);
    api.getProfile = async (userId = viewerId()) => {
        if (userId === viewerId()) return originalGetProfile(userId);
        const person = people.get(userId);
        if (!person) return originalGetProfile(userId);
        const base = (api.classmates || []).some((item) => item.user_id === userId) ? await originalGetProfile(userId) : { ...person, vote_count: 0, tbh_unique_requester_count: 0 };
        const blocked = state.blocked.has(userId);
        return { ...base, can_add: !blocked, blocked_by_viewer: blocked };
    };

    window.addEventListener(BLOCK_CHANGE_EVENT, ({ detail }) => {
        if (detail.blocked === false) state.blocked.delete(detail.personId);
    });

    // MARK: - Shapes

    const relationOf = (id) => {
        if (id === viewerId()) return "self";
        if (state.friends.has(id)) return "added";
        if (state.incoming.has(id) || state.unlisted.has(id)) return "added_you";
        if (state.outgoing.has(id)) return "requested";
        return "none";
    };
    const relationshipOf = (id) => ({ added: "friends", added_you: "follows_you", requested: "requested", self: "self" })[relationOf(id)] || "none";

    function requestCard(id, extra) {
        const card = personCard(id);
        const base = {
            ...card, requester_is_adult: false, requester_is_college: false, requested_at: minutesAgo(1), chat_id: null,
            connection: null, is_public: null, first_message_kind: null, first_message_body: null, source: null,
            source_chat_id: null, source_chat_name: null, held: false, messages_held: false, latest_message_kind: null,
            latest_message_body: null, latest_message_at: null, latest_message_view_once: false, latest_message_story_context: null,
            request_message_count: 0,
        };
        const merged = { ...base, ...extra };
        // An adult the viewer doesn't know: the minimal card (first name only).
        if (merged.requester_is_adult) Object.assign(merged, { name: card.first_name, last_name: "", school_name: null, grade: null, username: null });
        return merged;
    }

    function lookupCard(id) {
        const card = personCard(id);
        const blocked = state.blocked.has(id);
        const inSuggestions = state.suggestions.find((item) => item.id === id);
        return {
            ...card, relation: relationOf(id), relationship: relationshipOf(id), is_public: false,
            asks_before_adding: inSuggestions ? inSuggestions.asks_before_adding : !card.school_name || card.school_name !== SCHOOL,
            chat_id: state.friends.get(id)?.chat_id || state.incoming.get(id)?.chat_id || null,
            connection: (state.incoming.get(id) || state.unlisted.get(id))?.connection || connection({ same_school: card.school_name === SCHOOL, known_outside_school: card.school_name !== SCHOOL ? false : true }),
            requester_is_adult: (state.incoming.get(id) || state.unlisted.get(id))?.requester_is_adult === true,
            requester_is_college: (state.incoming.get(id) || state.unlisted.get(id))?.requester_is_college === true,
            can_add: !blocked, blocked_by_viewer: blocked,
        };
    }

    function friendsPage(limit, cursor) {
        const all = [...state.friends.entries()].sort((a, b) => b[1].since.localeCompare(a[1].since));
        const pageSize = mode === "paged" ? 5 : limit;
        const start = cursor ? Number(cursor) : 0;
        const slice = all.slice(start, start + pageSize);
        const next = start + pageSize < all.length ? String(start + pageSize) : null;
        return {
            friends: slice.map(([id, friend]) => ({ ...personCard(id), source: friend.source, since: friend.since, chat_id: friend.chat_id, ask_link_active: false })),
            total: all.length, next_cursor: next,
        };
    }

    function ensureChat(id) {
        const friend = state.friends.get(id);
        if (friend?.chat_id) return friend.chat_id;
        // The 1:1 the server makes or reuses: DemoAPI's own chat when it has one.
        const existing = (api.chats || []).find((chat) => chat.membership_status === "accepted" && !chat.name && chat.member_previews?.[0]?.user_id === id);
        return existing?.id || null;
    }

    function maybeFail() {
        if (state.failuresLeft > 0) {
            state.failuresLeft--;
            throw demoError(503, "Valid is having trouble right now. Please try again in a moment.");
        }
    }

    // MARK: - Router

    async function request(path, options = {}) {
        await new Promise((resolve) => setTimeout(resolve, 120));
        const method = (options.method || "GET").toUpperCase();
        const url = new URL(path, "https://demo.invalid/api/v1/");
        const parts = url.pathname.replace(/^\/api\/v1\//, "").replace(/^\//, "").split("/").map(decodeURIComponent);
        // users/{id}/...
        const route = parts.slice(2);
        const body = options.body ? JSON.parse(options.body) : null;
        state.requests.push({ method, path, body });

        if (route[0] === "people" && route[1] === "requests" && route.length === 2 && method === "GET") {
            return {
                can_add_people: state.canAddPeople,
                incoming: [...state.incoming.entries()].sort((a, b) => b[1].requested_at.localeCompare(a[1].requested_at)).map(([id, extra]) => requestCard(id, extra)),
                outgoing: [...state.outgoing.entries()].map(([id, extra]) => requestCard(id, extra)),
                fan_count: state.fans.size, fans_while_public: false,
            };
        }
        if (route[0] === "friends" && route.length === 1 && method === "GET") {
            maybeFail();
            return friendsPage(Number(url.searchParams.get("limit") || 100), url.searchParams.get("cursor"));
        }
        if (route[0] === "friends" && route[1] === "suggestions" && route.length === 2 && method === "GET") {
            if (mode === "nosuggest") return { enabled: false, suggestions: [] };
            return {
                enabled: true,
                suggestions: state.suggestions
                    .filter((item) => !state.dismissed.has(item.id) && relationOf(item.id) === "none")
                    .map((item) => ({ ...personCard(item.id), reason: item.reason, label: item.label, reason_label: item.reason_label, mutual_count: item.mutual_count, known_outside_school: item.known_outside_school, asks_before_adding: item.asks_before_adding })),
            };
        }
        if (route[0] === "friends" && route[1] === "mutual-contacts") {
            return { enabled: true, people: (params.get("mutuals") || "").split(",").filter((id) => people.has(id) && relationOf(id) === "none").map(personCard) };
        }
        if (route[0] === "people" && route[1] === "add-quota") {
            if (!state.canAddPeople) throw demoError(403, { code: "people_adding_unavailable", message: "Adding people isn't available on this account." });
            if (mode === "limit") return { daily_limit: 100, remaining_today: 0, resets_at: new Date(Date.now() + 3 * 3_600_000).toISOString(), pending: 2, pending_limit: 200 };
            return { daily_limit: 100, remaining_today: 97, resets_at: null, pending: state.outgoing.size, pending_limit: 200 };
        }
        if (route[0] === "people" && route[1] === "lookup") {
            if (!state.canAddPeople) throw demoError(403, { code: "people_adding_unavailable", message: "Adding people isn't available on this account." });
            const username = String(url.searchParams.get("username") || "").replace(/^@+/, "").toLowerCase();
            const match = [...people.values()].find((person) => String(person.username || "").toLowerCase() === username);
            if (!match || state.hiddenFromLookup.has(match.user_id)) throw demoError(404, { code: "people_not_found", message: "We couldn't find that person." });
            return lookupCard(match.user_id);
        }
        if (method === "POST" && route[0] === "chats" && route[2] === "add-friends") {
            maybeFail();
            const results = body.user_ids.map(user_id => {
                if (mode === "limit") return { user_id, status: "rate_limited" };
                if (!people.has(user_id) || state.blocked.has(user_id)) return { user_id, status: "unavailable" };
                if (state.friends.has(user_id)) return { user_id, status: "friends" };
                if (state.incoming.delete(user_id)) {
                    const chat_id = ensureChat(user_id);
                    state.friends.set(user_id, { chat_id, since: new Date().toISOString(), source: "group" });
                    return { user_id, status: "accepted", chat_id };
                }
                state.outgoing.set(user_id, { requested_at: new Date().toISOString(), source: "group", source_chat_id: route[1] });
                return { user_id, status: "requested" };
            });
            return { results };
        }
        if (route[0] === "people" && route[1] === "requests" && route.length === 2 && method === "POST") {
            const id = String(body?.user_id || "");
            if (mode === "limit") throw demoError(429, { code: "people_daily_limit", message: "You've reached today's limit for adding people. You can add more in about 3 hours.", limit: 100, resets_at: new Date(Date.now() + 3 * 3_600_000).toISOString() });
            if (mode === "ratelimited") throw demoError(429, { code: "people_rate_limited", message: "Too many tries. Wait a moment and try again." }, { retryAfterSeconds: 30 });
            if (!people.has(id) || state.blocked.has(id) || state.hiddenFromLookup.has(id) || (!state.canAddPeople && people.get(id).school_name !== SCHOOL)) {
                throw demoError(404, { code: "people_not_found", message: "We couldn't find that person." });
            }
            if (state.incoming.has(id) || state.unlisted.has(id)) {
                state.incoming.delete(id);
                state.unlisted.delete(id);
                state.friends.set(id, { chat_id: ensureChat(id), since: new Date().toISOString(), source: "request" });
                return { relation: "added", relationship: "friends", chat_id: state.friends.get(id).chat_id, request_messages: null };
            }
            if (state.friends.has(id)) return { relation: "added", relationship: "friends", chat_id: state.friends.get(id).chat_id, request_messages: null };
            state.outgoing.set(id, { requested_at: new Date().toISOString(), is_public: false });
            // The request's 1:1 room (none for Omar); Ben's pair is held: a message wouldn't wait for him.
            const roomId = id === "person-omar" ? null : `chat-request-${id}`;
            return { relation: "requested", relationship: "requested", chat_id: roomId, request_messages: id === "person-ben" ? "held" : "on_accept" };
        }
        if (route[0] === "people" && route[1] === "requests" && route.length === 3 && method === "DELETE") {
            state.outgoing.delete(route[2]);
            return null;
        }
        if (route[0] === "people" && route[1] === "requests" && route[3] === "accept" && method === "POST") {
            const id = route[2];
            if (!state.incoming.has(id) && !state.unlisted.has(id) && !state.fans.has(id)) throw demoError(404, { code: "people_not_found", message: "We couldn't find that person." });
            state.incoming.delete(id);
            state.fans.delete(id);
            state.unlisted.delete(id);
            const chatId = ensureChat(id);
            state.friends.set(id, { chat_id: chatId, since: new Date().toISOString(), source: "request" });
            return { relation: "added", chat_id: chatId, chat_created: false };
        }
        if (route[0] === "people" && route[1] === "requests" && route[3] === "ignore" && method === "POST") {
            state.incoming.delete(route[2]);
            state.fans.delete(route[2]);
            return null;
        }
        if ((route[0] === "friends" && route.length === 2 && method === "DELETE") || (route[0] === "people" && route[1] === "links" && method === "DELETE")) {
            state.friends.delete(route[route.length - 1]);
            return null;
        }
        if (route[0] === "friends" && route[1] === "suggestions" && route[3] === "dismiss" && method === "POST") {
            state.dismissed.add(route[2]);
            return null;
        }
        if (route[0] === "chats" && route[2] === "messages" && method === "POST") {
            if (state.waveFailuresLeft > 0) {
                state.waveFailuresLeft--;
                throw demoError(503, "Valid is having trouble right now. Please try again in a moment.");
            }
            return { id: `msg-${state.requests.length}`, chat_id: route[1], body: body?.body, client_request_id: body?.client_request_id };
        }
        if (route[0] === "add-link" && route.length === 1) {
            if (linkMode === "unavailable") return { available: false, enabled: false, url: null, username: null };
            if (method === "PUT") state.linkEnabled = body?.enabled === true;
            state.linkReads++;
            const username = api.profile?.username || "demo_user";
            return { available: true, enabled: state.linkEnabled, url: `https://validapp.lol/add/${username}`, username };
        }
        if (route[0] === "add-link" && route[1] === "resolve") {
            if (linkMode === "unavailable") throw demoError(403, { code: "people_adding_unavailable", message: "Adding people isn't available on this account." });
            if (linkMode === "ratelimited") throw demoError(429, { code: "people_rate_limited", message: "Too many tries. Wait a moment and try again." }, { retryAfterSeconds: 30 });
            if (state.linkFailuresLeft > 0) {
                state.linkFailuresLeft--;
                throw demoError(503, "Valid is having trouble right now. Please try again in a moment.");
            }
            const username = String(url.searchParams.get("username") || "").toLowerCase();
            const match = [...people.values()].find((person) => String(person.username || "").toLowerCase() === username);
            if (!match || state.blocked.has(match.user_id) || state.hiddenFromLookup.has(match.user_id)) {
                throw demoError(404, { code: "add_link_not_found", message: "This link isn't active." });
            }
            return lookupCard(match.user_id);
        }
        if (route[0] === "people" && route[1] === "fans" && route[2] === "ignore" && method === "POST") {
            maybeFail();
            const ignored = state.fans.size;
            state.fans.clear();
            return { ignored, remaining: 0 };
        }
        if (route[0] === "people" && ["followers", "following", "fans"].includes(route[1]) && method === "GET") {
            if (followsMode === "old" && route[1] !== "fans") throw demoError(404, "Not Found");
            const isPublic = followsMode === "public";
            if (route[1] === "followers") {
                const total = state.friends.size + (isPublic ? state.incoming.size + state.fans.size : 0);
                return { followers: [], total, public: isPublic, next_before: null };
            }
            if (route[1] === "following") {
                const following = [...state.publicFollowing].map((id) => ({ ...personCard(id), followed_at: minutesAgo(60) }));
                return { following, total: following.length, next_before: null };
            }
            const all = [...state.fans.entries()].map(([id, extra]) => requestCard(id, extra));
            const start = url.searchParams.get("before") ? Number(url.searchParams.get("before")) : 0;
            if (start > 0 && state.fansPageFailures > 0) {
                state.fansPageFailures--;
                throw demoError(503, "Valid is having trouble right now. Please try again in a moment.");
            }
            const slice = all.slice(start, start + 2);
            return { fans: slice, total: all.length, while_public: false, next_before: start + 2 < all.length ? String(start + 2) : null };
        }
        throw demoError(404, "Not Found");
    }

    return { request, state };
}
